import {
	classifyPanEntity,
	type PanCompanyEntitySuggestion,
	type PanWorkflowTrack,
} from "@shared/pan-entity-classifier";

export const CA_BULK_IMPORT_ENGINE_VERSION = "CA_BULK_IMPORT_V1.0";
export const CA_BULK_IMPORT_MAX_ROWS = 200;

export interface RawBulkClientRow {
	rowNumber?: number;
	pan: string;
	name: string;
	email?: string;
	mobile?: string;
	dateOfBirth?: string;
	registeredState?: string;
	cinOrLlpin?: string;
	tan?: string;
	entityType?: string;
	assessmentYear?: string;
	residentialStatus?: "RESIDENT" | "NRI" | "RNOR";
}

export type BulkRowValidationStatus =
	| "READY"
	| "DUPLICATE_IN_BATCH"
	| "DUPLICATE_IN_DB"
	| "INVALID";

export interface ValidatedBulkClientRow {
	rowNumber: number;
	normalizedPan: string;
	maskedPan: string;
	name: string;
	email?: string;
	mobile?: string;
	dateOfBirth?: string;
	registeredState?: string;
	cinOrLlpin?: string;
	tan?: string;
	entityType?: PanCompanyEntitySuggestion;
	assessmentYear?: string;
	residentialStatus?: "RESIDENT" | "NRI" | "RNOR";
	workflowTrack: PanWorkflowTrack | null;
	panEntityCode: string | null;
	entityLabel: string;
	shortLabel: string;
	defaultItrForm: string | null;
	taxpayerCategory?: "INDIVIDUAL" | "HUF";
	status: BulkRowValidationStatus;
	issues: string[];
}

export interface BulkEngineEnvelope<T> {
	engine_version: string;
	calculation_timestamp: string;
	inputs: Record<string, unknown>;
	formula: string;
	steps: string[];
	result: T;
}

const HEADER_ALIASES: Record<string, keyof RawBulkClientRow> = {
	pan: "pan",
	pan_number: "pan",
	panno: "pan",
	name: "name",
	full_name: "name",
	fullname: "name",
	legal_name: "name",
	legalname: "name",
	client_name: "name",
	email: "email",
	email_id: "email",
	mobile: "mobile",
	phone: "mobile",
	phone_number: "mobile",
	dob: "dateOfBirth",
	date_of_birth: "dateOfBirth",
	state: "registeredState",
	registered_state: "registeredState",
	cin: "cinOrLlpin",
	llpin: "cinOrLlpin",
	cin_or_llpin: "cinOrLlpin",
	tan: "tan",
	entity_type: "entityType",
	assessment_year: "assessmentYear",
	ay: "assessmentYear",
	residential_status: "residentialStatus",
};

const VALID_COMPANY_SUBTYPES = new Set<PanCompanyEntitySuggestion>([
	"LLP",
	"PRIVATE_LIMITED",
	"PUBLIC_LIMITED",
	"OPC",
	"PARTNERSHIP",
	"PROPRIETORSHIP",
	"TRUST",
	"AOP_BOI",
]);

function normalizeHeader(header: string): string {
	return header
		.replace(/^\uFEFF/, "")
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "");
}

/**
 * Splits a single CSV line respecting RFC-4180 double-quoted fields and escaped quotes (`""`).
 */
function splitCsvLine(line: string): string[] {
	const cells: string[] = [];
	let current = "";
	let inQuotes = false;

	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') {
			if (inQuotes && line[i + 1] === '"') {
				current += '"';
				i++;
			} else {
				inQuotes = !inQuotes;
			}
		} else if (ch === "," && !inQuotes) {
			cells.push(current.trim());
			current = "";
		} else {
			current += ch;
		}
	}
	cells.push(current.trim());
	return cells;
}

/**
 * Parses an RFC-4180 CSV string into structured bulk client rows using flexible header aliases.
 *
 * Purpose: Support bulk onboarding exports from Excel, CSV, offline tax utilities, and accounting software.
 * Inputs: csvText - raw CSV text content (max 200 data rows).
 * Outputs: BulkEngineEnvelope<RawBulkClientRow[]>.
 * Edge cases: Handles CRLF/LF, BOM prefix, quoted commas, and rejects batches > 200 rows.
 */
export function parseClientCsv(
	csvText: string,
): BulkEngineEnvelope<RawBulkClientRow[]> {
	const lines = (csvText || "")
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l.length > 0);

	if (lines.length < 2) {
		throw new Error(
			"CSV must contain a header row and at least one client data row.",
		);
	}

	const rawHeaders = splitCsvLine(lines[0]).map(normalizeHeader);
	const mappedHeaders = rawHeaders.map((h) => HEADER_ALIASES[h] || null);
	if (!mappedHeaders.includes("pan") || !mappedHeaders.includes("name")) {
		throw new Error(
			"CSV header must include both 'pan' and 'name' (or 'full_name' / 'legal_name') columns.",
		);
	}

	const dataLines = lines.slice(1);
	if (dataLines.length > CA_BULK_IMPORT_MAX_ROWS) {
		throw new Error(
			`Batch exceeds maximum limit of ${CA_BULK_IMPORT_MAX_ROWS} rows (received ${dataLines.length}). Split the file and retry.`,
		);
	}

	const rows: RawBulkClientRow[] = dataLines.map((line, idx) => {
		const cells = splitCsvLine(line);
		const record: RawBulkClientRow = {
			rowNumber: idx + 2,
			pan: "",
			name: "",
		};
		mappedHeaders.forEach((key, colIdx) => {
			if (!key) return;
			const val = (cells[colIdx] || "").trim();
			if (!val) return;
			if (key === "residentialStatus") {
				const upper = val.toUpperCase();
				if (upper === "RESIDENT" || upper === "NRI" || upper === "RNOR") {
					record.residentialStatus = upper;
				}
			} else if (key !== "rowNumber") {
				record[key] = val;
			}
		});
		return record;
	});

	return {
		engine_version: CA_BULK_IMPORT_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs: { rowCount: rows.length, headersDetected: rawHeaders },
		formula: "RFC4180_split + HEADER_ALIASES -> RawBulkClientRow[]",
		steps: [
			`Parsed ${rows.length} data rows from CSV.`,
			`Matched columns: ${mappedHeaders.filter(Boolean).join(", ")}.`,
		],
		result: rows,
	};
}

/**
 * Deterministically validates and PAN-classifies bulk client onboarding rows,
 * detecting invalid PANs, missing names, and intra-batch duplicate PANs.
 *
 * Purpose: Auto-route each imported row to Individual/HUF or Company Compliance
 *   without echoing raw PAN strings in error messages.
 * Inputs: rows - array of RawBulkClientRow (max 200).
 * Outputs: BulkEngineEnvelope with validated rows and summary counts.
 * Edge cases: Rejects >200 rows; flags duplicate PANs inside the same upload batch.
 */
export function validateBulkClientRows(rows: RawBulkClientRow[]): BulkEngineEnvelope<{
	rows: ValidatedBulkClientRow[];
	summary: {
		total: number;
		ready: number;
		invalid: number;
		duplicateInBatch: number;
		individualHufCount: number;
		companyComplianceCount: number;
	};
}> {
	if (rows.length > CA_BULK_IMPORT_MAX_ROWS) {
		throw new Error(
			`Batch exceeds maximum limit of ${CA_BULK_IMPORT_MAX_ROWS} rows (received ${rows.length}).`,
		);
	}

	const seenPans = new Set<string>();
	const validated: ValidatedBulkClientRow[] = [];
	let ready = 0;
	let invalid = 0;
	let duplicateInBatch = 0;
	let individualHufCount = 0;
	let companyComplianceCount = 0;

	rows.forEach((raw, idx) => {
		const rowNumber = raw.rowNumber ?? idx + 1;
		const cleanName = (raw.name || "").trim();
		const classification = classifyPanEntity(raw.pan || "");
		const issues: string[] = [];

		if (!classification.valid) {
			issues.push(classification.message);
		}
		if (cleanName.length < 2) {
			issues.push("Client/Legal name must be at least 2 characters.");
		}

		let status: BulkRowValidationStatus = "READY";
		if (issues.length > 0) {
			status = "INVALID";
			invalid++;
		} else if (seenPans.has(classification.normalizedPan)) {
			status = "DUPLICATE_IN_BATCH";
			issues.push(
				`Duplicate PAN (${classification.maskedPan}) appears earlier in this upload batch.`,
			);
			duplicateInBatch++;
		} else {
			seenPans.add(classification.normalizedPan);
			ready++;
			if (classification.workflowTrack === "INDIVIDUAL_HUF") {
				individualHufCount++;
			} else if (classification.workflowTrack === "COMPANY_COMPLIANCE") {
				companyComplianceCount++;
			}
		}

		let resolvedEntityType = classification.defaultCompanyEntityType || undefined;
		if (raw.entityType) {
			const candidate = raw.entityType.trim().toUpperCase() as PanCompanyEntitySuggestion;
			if (VALID_COMPANY_SUBTYPES.has(candidate)) {
				resolvedEntityType = candidate;
			}
		}

		validated.push({
			rowNumber,
			normalizedPan: classification.normalizedPan,
			maskedPan: classification.maskedPan,
			name: cleanName,
			email: raw.email?.trim() || undefined,
			mobile: raw.mobile?.trim() || undefined,
			dateOfBirth: raw.dateOfBirth?.trim() || undefined,
			registeredState: raw.registeredState?.trim() || undefined,
			cinOrLlpin: raw.cinOrLlpin?.trim().toUpperCase() || undefined,
			tan: raw.tan?.trim().toUpperCase() || undefined,
			entityType: resolvedEntityType,
			assessmentYear: raw.assessmentYear?.trim() || undefined,
			residentialStatus: raw.residentialStatus,
			workflowTrack: classification.workflowTrack,
			panEntityCode: classification.valid ? classification.entityCode : null,
			entityLabel: classification.entityLabel,
			shortLabel: classification.shortLabel,
			defaultItrForm: classification.defaultItrForm,
			taxpayerCategory: classification.taxpayerCategory,
			status,
			issues,
		});
	});

	return {
		engine_version: CA_BULK_IMPORT_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs: { rowCount: rows.length },
		formula: "classifyPanEntity(row.pan) + name/duplicate checks",
		steps: [
			`Validated ${rows.length} rows: ${ready} ready, ${duplicateInBatch} intra-batch duplicates, ${invalid} invalid.`,
			`Track split (ready rows): ${individualHufCount} Individual/HUF, ${companyComplianceCount} Non-Individual.`,
		],
		result: {
			rows: validated,
			summary: {
				total: rows.length,
				ready,
				invalid,
				duplicateInBatch,
				individualHufCount,
				companyComplianceCount,
			},
		},
	};
}
