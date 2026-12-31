import { and, desc, eq, gte, ilike, inArray, lte, or } from "drizzle-orm";
import { db } from "../db";
import {
	agentItrCases,
	capitalGainsReports,
	comprehensiveHoldings,
	goldenPrices,
	itrPrefilledForms,
	users,
} from "@shared/schema";
import { logger } from "../logger";
import {
	TAXLEGAL_ALLOWED_ROLES,
	assessmentYearToFinancialYear,
	buildDeterministicCapitalGainsExport,
	verifyFintekProPassword,
} from "../core/taxlegal-consent-bridge-engine";
import {
	FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION,
	synthesizeCbdtCompatiblePriorItrJson,
} from "../core/fintekpro-itr-prior-ay-sync-engine";

export interface BridgeServiceError {
	status: number;
	error_code: string;
	message: string;
	retryable: boolean;
}

export interface BridgePractitionerResult {
	ok: true;
	practitioner: {
		id: string;
		email: string | null;
		firstName: string | null;
		lastName: string | null;
		mobile: string | null;
		roles: string[];
	};
}

function hasAllowedRole(roles: string[]): boolean {
	const lower = roles.map((r) => String(r).toLowerCase());
	return lower.some((r) =>
		(TAXLEGAL_ALLOWED_ROLES as readonly string[]).includes(r),
	);
}

function parseFiniteAmount(val: unknown): number {
	const num = Number(val);
	return Number.isFinite(num) ? num : 0;
}

function extractGrandfatheredCost(obj: unknown): number {
	if (!obj || typeof obj !== "object") return 0;
	const rec = obj as Record<string, unknown>;
	const candidates = [
		rec.grandfatheredCostApplied,
		rec.grandfatheredCost,
		rec.grandfathered_cost_applied_inr,
		rec.fmvCostBasis,
	];
	for (const c of candidates) {
		const n = parseFiniteAmount(c);
		if (n > 0) return n;
	}
	if (rec.summary && typeof rec.summary === "object") {
		return extractGrandfatheredCost(rec.summary);
	}
	return 0;
}

async function withTransientRetry<T>(
	fn: () => Promise<T>,
	maxAttempts = 3,
): Promise<T> {
	let lastErr: unknown;
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		try {
			return await fn();
		} catch (err) {
			lastErr = err;
			if (attempt === maxAttempts) break;
			await new Promise((resolve) =>
				setTimeout(resolve, 100 * 2 ** (attempt - 1)),
			);
		}
	}
	throw lastErr;
}

/**
 * Purpose: Verify practitioner credentials against FintekPro `users` via Drizzle ORM for standalone TaxLegal login.
 * Inputs: identifier (email, mobile, or FintekPro userId), supplied plaintext password.
 * Outputs: Sanitized practitioner profile or structured `BridgeServiceError` (never leaks hash or account existence).
 * Edge cases: Fails closed for non-CA/CS/Advocate/Admin roles; retries transient DB errors up to 3 times.
 */
export async function verifyPractitionerForBridge(
	identifier: string,
	password: string,
): Promise<BridgePractitionerResult | ({ ok: false } & BridgeServiceError)> {
	const t0 = Date.now();
	const idValue = identifier.trim();
	try {
		const [user] = await withTransientRetry(() =>
			db
				.select({
					id: users.id,
					email: users.email,
					mobile: users.mobile,
					password: users.password,
					firstName: users.firstName,
					lastName: users.lastName,
					roles: users.roles,
				})
				.from(users)
				.where(
					or(
						ilike(users.email, idValue),
						eq(users.mobile, idValue),
						eq(users.userId, idValue),
					),
				)
				.limit(1),
		);

		if (
			!user?.password ||
			!(await verifyFintekProPassword(password, user.password))
		) {
			logger.warn("TAXLEGAL_BRIDGE_PRACTITIONER_DENIED", {
				event: "TAXLEGAL_BRIDGE_PRACTITIONER_DENIED",
				user_id: user?.id ?? null,
				latency_ms: Date.now() - t0,
				status: "denied",
			});
			return {
				ok: false,
				status: 401,
				error_code: "AUTH_FAILED",
				message: "Invalid credentials.",
				retryable: false,
			};
		}

		const roles = Array.isArray(user.roles) ? user.roles : [];
		if (!hasAllowedRole(roles)) {
			logger.warn("TAXLEGAL_BRIDGE_ROLE_DENIED", {
				event: "TAXLEGAL_BRIDGE_ROLE_DENIED",
				user_id: user.id,
				latency_ms: Date.now() - t0,
				status: "forbidden",
			});
			return {
				ok: false,
				status: 403,
				error_code: "ROLE_FORBIDDEN",
				message: "Only CA, CS, Advocate, and Admin roles may access TaxLegal.",
				retryable: false,
			};
		}

		logger.info("TAXLEGAL_BRIDGE_PRACTITIONER_VERIFIED", {
			event: "TAXLEGAL_BRIDGE_PRACTITIONER_VERIFIED",
			user_id: user.id,
			latency_ms: Date.now() - t0,
			status: "ok",
		});

		return {
			ok: true,
			practitioner: {
				id: user.id,
				email: user.email,
				firstName: user.firstName,
				lastName: user.lastName,
				mobile: user.mobile,
				roles,
			},
		};
	} catch (err) {
		logger.error("TAXLEGAL_BRIDGE_VERIFY_ERROR", {
			event: "TAXLEGAL_BRIDGE_VERIFY_ERROR",
			latency_ms: Date.now() - t0,
			status: "error",
			error: err instanceof Error ? err.message : String(err),
		});
		return {
			ok: false,
			status: 500,
			error_code: "BRIDGE_VERIFY_ERROR",
			message: "Could not verify practitioner credentials.",
			retryable: true,
		};
	}
}

/**
 * Purpose: Resolve a consenting FintekPro client's realized Capital Gains across Drizzle ORM tiers:
 *          Tier 1 `capitalGainsReports` → Tier 2 `itrPrefilledForms` → Tier 3 `agentItrCases` → zero fallback.
 * Inputs: userId, maskedPan, assessmentYear (`YYYY-YY`), practitionerId (for structured audit logs).
 * Outputs: Deterministic Capital Gains schedule envelope plus optional `warning` on fallback.
 * Edge cases: Self-heals on missing rows or partial DB data with explicit warning; retries transient DB errors (max 3).
 */
export async function resolveConsentedClientCapitalGains(input: {
	userId: string;
	maskedPan: string;
	assessmentYear: string;
	practitionerId: string;
}): Promise<{
	data: ReturnType<typeof buildDeterministicCapitalGainsExport>;
	warning?: string;
}> {
	const t0 = Date.now();
	const financialYear = assessmentYearToFinancialYear(input.assessmentYear);

	try {
		// Tier 1: Completed Registrar Capital Gains Reports (CAMS / KFintech / NSDL / CDSL / IRIS)
		const reports = await withTransientRetry(() =>
			db
				.select({
					source: capitalGainsReports.source,
					totalShortTermGains: capitalGainsReports.totalShortTermGains,
					totalLongTermGains: capitalGainsReports.totalLongTermGains,
					totalDividend: capitalGainsReports.totalDividend,
					totalTdsDeducted: capitalGainsReports.totalTdsDeducted,
					reportData: capitalGainsReports.reportData,
				})
				.from(capitalGainsReports)
				.where(
					and(
						eq(capitalGainsReports.userId, input.userId),
						eq(capitalGainsReports.financialYear, financialYear),
						eq(capitalGainsReports.status, "completed"),
					),
				),
		);

		if (reports.length > 0) {
			let stcg = 0;
			let ltcgGross = 0;
			let dividend = 0;
			let tds = 0;
			let gfCost = 0;
			const registrars: string[] = [];

			for (const r of reports) {
				stcg += parseFiniteAmount(r.totalShortTermGains);
				ltcgGross += parseFiniteAmount(r.totalLongTermGains);
				dividend += parseFiniteAmount(r.totalDividend);
				tds += parseFiniteAmount(r.totalTdsDeducted);
				gfCost += extractGrandfatheredCost(r.reportData);
				if (r.source) registrars.push(String(r.source));
			}

			const data = buildDeterministicCapitalGainsExport({
				maskedPan: input.maskedPan,
				assessmentYear: input.assessmentYear,
				stcg111aInr: stcg,
				ltcg112aGrossInr: ltcgGross,
				grandfatheredCostAppliedInr: gfCost,
				dividendInr: dividend,
				tdsDeductedInr: tds,
				dataSource: "capital_gains_reports",
				sourceRegistrars: registrars,
				recordCount: reports.length,
			});

			logger.info("TAXLEGAL_BRIDGE_CG_RESOLVED", {
				event: "TAXLEGAL_BRIDGE_CG_RESOLVED",
				user_id: input.userId,
				latency_ms: Date.now() - t0,
				status: "ok",
				data_source: "capital_gains_reports",
				record_count: reports.length,
				practitioner_id: input.practitionerId,
			});
			return { data };
		}

		// Tier 2: Latest Pre-Filled ITR Form JSON (`incomeFromCapitalGains` / `scheduleCG`)
		const [prefilled] = await withTransientRetry(() =>
			db
				.select({
					incomeFromCapitalGains: itrPrefilledForms.incomeFromCapitalGains,
					scheduleCG: itrPrefilledForms.scheduleCG,
				})
				.from(itrPrefilledForms)
				.where(
					and(
						eq(itrPrefilledForms.userId, input.userId),
						eq(itrPrefilledForms.assessmentYear, input.assessmentYear),
					),
				)
				.orderBy(desc(itrPrefilledForms.updatedAt))
				.limit(1),
		);

		if (prefilled) {
			const cg = (prefilled.incomeFromCapitalGains ??
				prefilled.scheduleCG ??
				{}) as Record<string, unknown>;
			const stcg = parseFiniteAmount(
				cg.stcg111A ?? cg.shortTermGains ?? cg.stcg ?? 0,
			);
			const ltcgGross = parseFiniteAmount(
				cg.ltcg112A ?? cg.longTermGains ?? cg.ltcg ?? 0,
			);
			const gfCost = extractGrandfatheredCost(cg);

			const data = buildDeterministicCapitalGainsExport({
				maskedPan: input.maskedPan,
				assessmentYear: input.assessmentYear,
				stcg111aInr: stcg,
				ltcg112aGrossInr: ltcgGross,
				grandfatheredCostAppliedInr: gfCost,
				dataSource: "itr_prefilled_forms",
				recordCount: 1,
			});

			logger.info("TAXLEGAL_BRIDGE_CG_RESOLVED", {
				event: "TAXLEGAL_BRIDGE_CG_RESOLVED",
				user_id: input.userId,
				latency_ms: Date.now() - t0,
				status: "ok",
				data_source: "itr_prefilled_forms",
				practitioner_id: input.practitionerId,
			});
			return { data };
		}

		// Tier 3: Latest Agent ITR Case summary columns
		const [itrCase] = await withTransientRetry(() =>
			db
				.select({
					capitalGainsStcg: agentItrCases.capitalGainsStcg,
					capitalGainsLtcg: agentItrCases.capitalGainsLtcg,
					dividendIncome: agentItrCases.dividendIncome,
					tdsPaid: agentItrCases.tdsPaid,
				})
				.from(agentItrCases)
				.where(
					and(
						eq(agentItrCases.clientId, input.userId),
						eq(agentItrCases.assessmentYear, input.assessmentYear),
					),
				)
				.orderBy(desc(agentItrCases.updatedAt))
				.limit(1),
		);

		if (itrCase) {
			const data = buildDeterministicCapitalGainsExport({
				maskedPan: input.maskedPan,
				assessmentYear: input.assessmentYear,
				stcg111aInr: parseFiniteAmount(itrCase.capitalGainsStcg),
				ltcg112aGrossInr: parseFiniteAmount(itrCase.capitalGainsLtcg),
				grandfatheredCostAppliedInr: 0,
				dividendInr: parseFiniteAmount(itrCase.dividendIncome),
				tdsDeductedInr: parseFiniteAmount(itrCase.tdsPaid),
				dataSource: "agent_itr_cases",
				recordCount: 1,
			});

			logger.info("TAXLEGAL_BRIDGE_CG_RESOLVED", {
				event: "TAXLEGAL_BRIDGE_CG_RESOLVED",
				user_id: input.userId,
				latency_ms: Date.now() - t0,
				status: "ok",
				data_source: "agent_itr_cases",
				practitioner_id: input.practitionerId,
			});
			return { data };
		}

		const empty = buildDeterministicCapitalGainsExport({
			maskedPan: input.maskedPan,
			assessmentYear: input.assessmentYear,
			stcg111aInr: 0,
			ltcg112aGrossInr: 0,
			grandfatheredCostAppliedInr: 0,
			dataSource: "none",
			recordCount: 0,
		});

		logger.info("TAXLEGAL_BRIDGE_CG_RESOLVED", {
			event: "TAXLEGAL_BRIDGE_CG_RESOLVED",
			user_id: input.userId,
			latency_ms: Date.now() - t0,
			status: "empty",
			data_source: "none",
			practitioner_id: input.practitionerId,
		});

		return {
			data: empty,
			warning:
				"No realized capital gains records found for client in the requested assessment year",
		};
	} catch (err) {
		logger.error("TAXLEGAL_BRIDGE_CG_RESOLVE_ERROR", {
			event: "TAXLEGAL_BRIDGE_CG_RESOLVE_ERROR",
			user_id: input.userId,
			latency_ms: Date.now() - t0,
			status: "error",
			error: err instanceof Error ? err.message : String(err),
		});
		const fallback = buildDeterministicCapitalGainsExport({
			maskedPan: input.maskedPan,
			assessmentYear: input.assessmentYear,
			stcg111aInr: 0,
			ltcg112aGrossInr: 0,
			grandfatheredCostAppliedInr: 0,
			dataSource: "none",
			recordCount: 0,
		});
		return {
			data: fallback,
			warning:
				"Temporary database lookup failure while hydrating capital gains; returned empty fallback snapshot.",
		};
	}
}

export interface BridgeCandidateUserRow {
	id: string;
	firstName: string | null;
	lastName: string | null;
	panNumber: string | null;
}

/**
 * Pure helper selecting authorized FintekPro candidate user rows for prior-ITR sync.
 * PAN matches always take priority; an explicit `fintekproUserId` is included only if
 * it exists and does not belong to a conflicting PAN.
 */
export function selectBridgeCandidateUsers(params: {
	normPan: string | null;
	panMatchedUsers: BridgeCandidateUserRow[];
	idMatchedUser: BridgeCandidateUserRow | null;
}): BridgeCandidateUserRow[] {
	const seen = new Set<string>();
	const result: BridgeCandidateUserRow[] = [];

	for (const u of params.panMatchedUsers) {
		if (!seen.has(u.id)) {
			seen.add(u.id);
			result.push(u);
		}
	}

	if (params.idMatchedUser && !seen.has(params.idMatchedUser.id)) {
		const idPan = params.idMatchedUser.panNumber?.trim().toUpperCase() || null;
		if (!params.normPan || !idPan || idPan === params.normPan) {
			seen.add(params.idMatchedUser.id);
			result.push(params.idMatchedUser);
		}
	}

	return result;
}

/**
 * Purpose: Export up to 8 prior-AY ITR snapshots (`itr_prefilled_forms` with Tier-2
 *          completed/filed `agent_itr_cases` fallback) for a consented FintekPro client
 *          over the signed HMAC bridge so TaxLegal can auto-sync previous-year ITRs
 *          with zero CA clicks.
 * Inputs: `{ pan?, fintekproUserId?, targetAy, practitionerId }`
 * Outputs: Synthesized CBDT-compatible prior ITR JSON records (Aadhaar-masked).
 * Edge cases: Resolves by PAN first so TaxLegal `WALK_IN` local UUIDs never block
 *             matching; rejects conflicting PANs on supplied `fintekproUserId`.
 */
export async function resolveConsentedClientPriorItrs(input: {
	pan?: string;
	fintekproUserId?: string;
	targetAy: string;
	practitionerId: string;
}) {
	const t0 = Date.now();
	const normPan = input.pan?.trim().toUpperCase() || null;

	const panMatchedUsers: BridgeCandidateUserRow[] = normPan
		? await withTransientRetry(() =>
				db
					.select({
						id: users.id,
						firstName: users.firstName,
						lastName: users.lastName,
						panNumber: users.panNumber,
					})
					.from(users)
					.where(ilike(users.panNumber, normPan))
					.limit(10),
			)
		: [];

	const suppliedId = input.fintekproUserId?.trim() || null;
	let idMatchedUser: BridgeCandidateUserRow | null = null;
	if (suppliedId && !panMatchedUsers.some((u) => u.id === suppliedId)) {
		const [u] = await withTransientRetry(() =>
			db
				.select({
					id: users.id,
					firstName: users.firstName,
					lastName: users.lastName,
					panNumber: users.panNumber,
				})
				.from(users)
				.where(eq(users.id, suppliedId))
				.limit(1),
		);
		idMatchedUser = u || null;
	}

	const candidateUsers = selectBridgeCandidateUsers({
		normPan,
		panMatchedUsers,
		idMatchedUser,
	});
	const candidateUserIds = Array.from(new Set(candidateUsers.map((u) => u.id)));
	const primaryUser = candidateUsers[0] || null;

	if (candidateUserIds.length === 0) {
		return {
			items: [] as Array<{
				assessmentYear: string;
				itrForm: string;
				filingStatus: string;
				acknowledgmentNumber: string | null;
				filedOn: string | null;
				fileName: string;
				cbdtJson: Record<string, unknown>;
			}>,
			sourceCount: 0,
			engine_version: FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}

	const fallbackName = [primaryUser?.firstName, primaryUser?.lastName]
		.filter(Boolean)
		.join(" ")
		.trim();
	const fallbackPan = normPan || primaryUser?.panNumber?.trim().toUpperCase() || "";

	// Tier 1: itr_prefilled_forms across all matched candidate accounts (dedup by AY)
	const prefilledRows = await withTransientRetry(() =>
		db
			.select()
			.from(itrPrefilledForms)
			.where(inArray(itrPrefilledForms.userId, candidateUserIds))
			.orderBy(desc(itrPrefilledForms.assessmentYear))
			.limit(16),
	);

	const coveredAys = new Set<string>();
	const items: Array<{
		assessmentYear: string;
		itrForm: string;
		filingStatus: string;
		acknowledgmentNumber: string | null;
		filedOn: string | null;
		fileName: string;
		cbdtJson: Record<string, unknown>;
	}> = [];

	for (const r of prefilledRows) {
		const ay = String(r.assessmentYear);
		if (ay >= input.targetAy || coveredAys.has(ay)) continue;
		coveredAys.add(ay);
		const rawPersonal =
			r.personalInfo && typeof r.personalInfo === "object"
				? (r.personalInfo as Record<string, unknown>)
				: {};
		const enrichedPersonal = {
			...rawPersonal,
			...(rawPersonal.pan ? {} : fallbackPan ? { pan: fallbackPan } : {}),
			...(rawPersonal.name || rawPersonal.fullName || rawPersonal.firstName
				? {}
				: fallbackName
					? { fullName: fallbackName }
					: {}),
		};
		const cbdtJson = synthesizeCbdtCompatiblePriorItrJson({
			assessmentYear: r.assessmentYear,
			itrForm: r.itrForm,
			filingStatus: r.filingStatus,
			acknowledgmentNumber: r.acknowledgmentNumber,
			filedAt: r.filedAt,
			personalInfo: enrichedPersonal,
			incomeFromSalary: r.incomeFromSalary,
			incomeFromHouseProperty: r.incomeFromHouseProperty,
			incomeFromCapitalGains: r.incomeFromCapitalGains,
			incomeFromBusinessProfession: r.incomeFromBusinessProfession,
			incomeFromOtherSources: r.incomeFromOtherSources,
			deductionsChapter6A: r.deductionsChapter6A,
			taxComputation: r.taxComputation,
			itrJsonData: r.itrJsonData,
		});
		const safeAy = ay.replace(/[^0-9-]/g, "");
		const safeForm = String(r.itrForm || "ITR1").replace(/[^A-Z0-9]/gi, "");
		items.push({
			assessmentYear: r.assessmentYear,
			itrForm: r.itrForm,
			filingStatus: r.filingStatus || "draft",
			acknowledgmentNumber: r.acknowledgmentNumber || null,
			filedOn: r.filedAt ? new Date(r.filedAt).toISOString().slice(0, 10) : null,
			fileName: `fintekpro_prior_${safeForm}_AY${safeAy}.json`,
			cbdtJson,
		});
	}

	// Tier 2: completed / filed / acknowledged agent_itr_cases for prior AYs not in Tier 1
	if (items.length < 8) {
		const caseRows = await withTransientRetry(() =>
			db
				.select()
				.from(agentItrCases)
				.where(inArray(agentItrCases.clientId, candidateUserIds))
				.orderBy(desc(agentItrCases.assessmentYear))
				.limit(16),
		);
		for (const c of caseRows) {
			if (items.length >= 8) break;
			const ay = String(c.assessmentYear);
			const statusLower = String(c.status || "").toLowerCase();
			if (
				ay >= input.targetAy ||
				coveredAys.has(ay) ||
				!["filed", "acknowledged", "completed"].includes(statusLower)
			) {
				continue;
			}
			coveredAys.add(ay);
			const stcg = parseFiniteAmount(c.capitalGainsStcg);
			const ltcg = parseFiniteAmount(c.capitalGainsLtcg);
			const interest = parseFiniteAmount(c.interestIncome);
			const dividend = parseFiniteAmount(c.dividendIncome);
			const other = parseFiniteAmount(c.otherIncome);
			const formLabel = c.itrFormType || "ITR-1";
			const cbdtJson = synthesizeCbdtCompatiblePriorItrJson({
				assessmentYear: c.assessmentYear,
				itrForm: formLabel,
				filingStatus: c.status,
				acknowledgmentNumber: c.itrAcknowledgementNo,
				filedAt: c.itrFiledDate,
				personalInfo: {
					pan: fallbackPan,
					firstName: primaryUser?.firstName || "",
					lastName: primaryUser?.lastName || "",
				},
				incomeFromSalary: { netSalary: parseFiniteAmount(c.salaryIncome) },
				incomeFromCapitalGains: {
					stcg,
					ltcg,
					totalCapitalGains: stcg + ltcg,
				},
				incomeFromBusinessProfession: {
					netProfit: parseFiniteAmount(c.businessIncome),
				},
				incomeFromOtherSources: {
					interestIncome: interest,
					dividendIncome: dividend,
					totalOtherSources: interest + dividend + other,
				},
				deductionsChapter6A: {
					section80C: parseFiniteAmount(c.section80c),
					section80D: parseFiniteAmount(c.section80d),
					totalDeductions: parseFiniteAmount(c.totalDeductions),
				},
				taxComputation: {
					grossTotalIncome: parseFiniteAmount(c.totalGrossIncome),
					totalTaxableIncome: parseFiniteAmount(c.taxableIncome),
					totalTaxLiability: parseFiniteAmount(c.taxPayable),
				},
			});
			const safeAy = ay.replace(/[^0-9-]/g, "");
			const safeForm = formLabel.replace(/[^A-Z0-9]/gi, "");
			items.push({
				assessmentYear: c.assessmentYear,
				itrForm: formLabel,
				filingStatus: c.status,
				acknowledgmentNumber: c.itrAcknowledgementNo || null,
				filedOn: c.itrFiledDate ? new Date(c.itrFiledDate).toISOString().slice(0, 10) : null,
				fileName: `fintekpro_prior_case_${safeForm}_AY${safeAy}.json`,
				cbdtJson,
			});
		}
	}

	const finalItems = items
		.sort((a, b) => b.assessmentYear.localeCompare(a.assessmentYear))
		.slice(0, 8);

	logger.info("TAXLEGAL_BRIDGE_PRIOR_ITR_EXPORTED", {
		event: "TAXLEGAL_BRIDGE_PRIOR_ITR_EXPORTED",
		user_id: primaryUser?.id || candidateUserIds[0],
		practitioner_id: input.practitionerId,
		exported_count: finalItems.length,
		candidate_user_count: candidateUserIds.length,
		latency_ms: Date.now() - t0,
		status: "ok",
	});

	return {
		items: finalItems,
		sourceCount: finalItems.length,
		engine_version: FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}

export const FINTEKPRO_HOLDINGS_BRIDGE_ENGINE_VERSION =
	"fintekpro-holdings-bridge-v1.0.0";

export type BridgedHoldingBucket =
	| "DOMESTIC_EQUITY"
	| "MUTUAL_FUND"
	| "FOREIGN_EQUITY"
	| "OTHER";

export interface BridgedClientHolding {
	id: string;
	symbol: string;
	isin: string | null;
	assetName: string;
	assetType: string;
	assetClass: string | null;
	bucket: BridgedHoldingBucket;
	units: number;
	avgPriceNative: number | null;
	currentPriceNative: number | null;
	investedValueNative: number | null;
	marketValueNative: number | null;
	currency: string;
	exchangeMic: string | null;
	isAdr: boolean;
	holdingDate: string;
	navDate: string | null;
	dataSource: string;
	maskedAccountRef: string | null;
}

/**
 * Purpose: Mask folio or demat account numbers so only the trailing 4 characters cross the bridge.
 * Inputs: raw - optional folio or demat account string.
 * Outputs: Masked string (`****1234`) or `null`.
 * Edge cases: Returns `null` for blank strings; masks strings shorter than 5 chars completely with `****`.
 */
export function maskAccountReference(raw?: string | null): string | null {
	const cleaned = String(raw || "").trim();
	if (!cleaned) return null;
	if (cleaned.length <= 4) return "****";
	return `****${cleaned.slice(-4)}`;
}

/**
 * Purpose: Deterministically classify a FintekPro `comprehensive_holdings` row into
 *          `FOREIGN_EQUITY`, `MUTUAL_FUND`, `DOMESTIC_EQUITY`, or `OTHER`.
 * Inputs: holding descriptor fields (`assetType`, `isin`, `currency`, `isAdr`, `exchangeMic`, `dataSource`).
 * Outputs: `BridgedHoldingBucket`.
 * Edge cases: Non-INR currencies, ADRs, global MICs, US brokers, and non-IN* ISINs always route to `FOREIGN_EQUITY`
 *             for Schedule FA Table A3 completeness.
 */
export function classifyHoldingBucket(row: {
	assetType?: string | null;
	isin?: string | null;
	currency?: string | null;
	isAdr?: boolean | null;
	exchangeMic?: string | null;
	dataSource?: string | null;
}): BridgedHoldingBucket {
	const currency = String(row.currency || "INR").trim().toUpperCase();
	const isin = String(row.isin || "").trim().toUpperCase();
	const assetType = String(row.assetType || "").trim().toLowerCase();
	const dataSource = String(row.dataSource || "").trim().toLowerCase();
	const exchangeMic = String(row.exchangeMic || "").trim().toUpperCase();

	if (
		(currency && currency !== "INR") ||
		row.isAdr === true ||
		/^(XNAS|XNYS|ARCX|BATS|XLON|XETR|XTSE|XHKG|XSES)$/.test(exchangeMic) ||
		/^(alpaca|vested|indmoney_us|ibkr|schwab|etrade)$/.test(dataSource) ||
		(isin.length === 12 &&
			!/^IN[EF]/.test(isin) &&
			/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin))
	) {
		return "FOREIGN_EQUITY";
	}

	if (
		assetType === "mutual_fund" ||
		/^INF[A-Z0-9]{9}$/.test(isin) ||
		/^(cams|kfintech|mfcentral)$/.test(dataSource)
	) {
		return "MUTUAL_FUND";
	}

	if (assetType === "equity" || /^INE[A-Z0-9]{9}$/.test(isin)) {
		return "DOMESTIC_EQUITY";
	}

	return "OTHER";
}

/**
 * Purpose: Deduplicate holding rows across snapshots by canonical security + account key,
 *          retaining the most recent entry and dropping fully closed zero-balance positions.
 * Inputs: rows - ordered newest-first list of `BridgedClientHolding` candidates.
 * Outputs: Deduplicated array of active `BridgedClientHolding`.
 * Edge cases: Preserves distinct folios/demat accounts for the same ISIN.
 */
export function deduplicateBridgedHoldings(
	rows: BridgedClientHolding[],
): BridgedClientHolding[] {
	const seen = new Set<string>();
	const out: BridgedClientHolding[] = [];
	for (const item of rows) {
		const mv = item.marketValueNative ?? 0;
		if (item.units <= 0 && mv <= 0) continue;
		const key = `${(item.isin || item.symbol).toUpperCase()}::${item.maskedAccountRef || item.dataSource.toUpperCase()}`;
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(item);
	}
	return out;
}

/**
 * Purpose: Export read-only deduplicated client holdings (`comprehensive_holdings`) across Domestic Equity,
 *          Mutual Funds, Foreign Equity, and Other assets for a consented FintekPro client over the HMAC bridge.
 * Inputs: `{ pan?, fintekproUserId?, practitionerId }`.
 * Outputs: Classified holdings payload with counts, `engine_version`, `calculation_timestamp`, and explainability.
 * Edge cases: Matches users by PAN first so TaxLegal `WALK_IN` local UUIDs never leak cross-client rows;
 *             masks folio/demat numbers and never returns or logs raw PAN.
 */
export async function resolveConsentedClientHoldings(input: {
	pan?: string;
	fintekproUserId?: string;
	practitionerId: string;
}) {
	const t0 = Date.now();
	const normPan = input.pan?.trim().toUpperCase() || null;

	const panMatchedUsers: BridgeCandidateUserRow[] = normPan
		? await withTransientRetry(() =>
				db
					.select({
						id: users.id,
						firstName: users.firstName,
						lastName: users.lastName,
						panNumber: users.panNumber,
					})
					.from(users)
					.where(ilike(users.panNumber, normPan))
					.limit(10),
			)
		: [];

	const suppliedId = input.fintekproUserId?.trim() || null;
	let idMatchedUser: BridgeCandidateUserRow | null = null;
	if (suppliedId && !panMatchedUsers.some((u) => u.id === suppliedId)) {
		const [u] = await withTransientRetry(() =>
			db
				.select({
					id: users.id,
					firstName: users.firstName,
					lastName: users.lastName,
					panNumber: users.panNumber,
				})
				.from(users)
				.where(eq(users.id, suppliedId))
				.limit(1),
		);
		idMatchedUser = u || null;
	}

	const candidateUsers = selectBridgeCandidateUsers({
		normPan,
		panMatchedUsers,
		idMatchedUser,
	});
	const candidateUserIds = Array.from(new Set(candidateUsers.map((u) => u.id)));
	const calculationTimestamp = new Date().toISOString();

	if (candidateUserIds.length === 0) {
		logger.info("BRIDGE_EXPORT_CLIENT_HOLDINGS", {
			event: "BRIDGE_EXPORT_CLIENT_HOLDINGS",
			user_id: input.practitionerId,
			latency_ms: Date.now() - t0,
			status: "ok",
			holdings_count: 0,
		});
		return {
			holdings: [] as BridgedClientHolding[],
			summary: {
				totalCount: 0,
				domesticEquityCount: 0,
				mutualFundCount: 0,
				foreignEquityCount: 0,
				otherCount: 0,
			},
			engine_version: FINTEKPRO_HOLDINGS_BRIDGE_ENGINE_VERSION,
			calculation_timestamp: calculationTimestamp,
			inputs_used: {
				matched_by: normPan ? "pan" : "fintekpro_user_id",
				candidate_user_count: 0,
			},
			formula_applied:
				"deduplicate(latest comprehensive_holdings by (ISIN||symbol, masked_account)) + bucket classification",
			intermediate_steps: ["No matching FintekPro account found for supplied identity."],
		};
	}

	const rawRows = await withTransientRetry(() =>
		db
			.select({
				id: comprehensiveHoldings.id,
				symbol: comprehensiveHoldings.symbol,
				isin: comprehensiveHoldings.isin,
				assetName: comprehensiveHoldings.assetName,
				assetType: comprehensiveHoldings.assetType,
				assetClass: comprehensiveHoldings.assetClass,
				quantity: comprehensiveHoldings.quantity,
				units: comprehensiveHoldings.units,
				avgPrice: comprehensiveHoldings.avgPrice,
				currentPrice: comprehensiveHoldings.currentPrice,
				investedValue: comprehensiveHoldings.investedValue,
				marketValue: comprehensiveHoldings.marketValue,
				currency: comprehensiveHoldings.currency,
				isAdr: comprehensiveHoldings.isAdr,
				exchangeMic: comprehensiveHoldings.exchangeMic,
				holdingDate: comprehensiveHoldings.holdingDate,
				navDate: comprehensiveHoldings.navDate,
				dataSource: comprehensiveHoldings.dataSource,
				folio: comprehensiveHoldings.folio,
				dematAccountNumber: comprehensiveHoldings.dematAccountNumber,
				sourceAccountNumber: comprehensiveHoldings.sourceAccountNumber,
			})
			.from(comprehensiveHoldings)
			.where(inArray(comprehensiveHoldings.userId, candidateUserIds))
			.orderBy(
				desc(comprehensiveHoldings.holdingDate),
				desc(comprehensiveHoldings.updatedAt),
			)
			.limit(500),
	);

	const mapped: BridgedClientHolding[] = rawRows.map((r) => {
		const rawUnits = parseFiniteAmount(r.units);
		const rawQty = parseFiniteAmount(r.quantity);
		const units = rawUnits > 0 ? rawUnits : rawQty;
		const avg = parseFiniteAmount(r.avgPrice);
		const cur = parseFiniteAmount(r.currentPrice);
		const inv = parseFiniteAmount(r.investedValue);
		const mv = parseFiniteAmount(r.marketValue);
		return {
			id: r.id,
			symbol: String(r.symbol || r.isin || "UNKNOWN").trim().toUpperCase(),
			isin: r.isin ? String(r.isin).trim().toUpperCase() : null,
			assetName: String(r.assetName || r.symbol || "Unnamed Holding").trim(),
			assetType: String(r.assetType || "other").trim().toLowerCase(),
			assetClass: r.assetClass ? String(r.assetClass).trim() : null,
			bucket: classifyHoldingBucket({
				assetType: r.assetType,
				isin: r.isin,
				currency: r.currency,
				isAdr: r.isAdr,
				exchangeMic: r.exchangeMic,
				dataSource: r.dataSource,
			}),
			units,
			avgPriceNative: avg > 0 ? avg : null,
			currentPriceNative: cur > 0 ? cur : null,
			investedValueNative: inv > 0 ? inv : null,
			marketValueNative: mv > 0 ? mv : null,
			currency: String(r.currency || "INR").trim().toUpperCase(),
			exchangeMic: r.exchangeMic ? String(r.exchangeMic).trim().toUpperCase() : null,
			isAdr: Boolean(r.isAdr),
			holdingDate: String(r.holdingDate || calculationTimestamp.slice(0, 10)),
			navDate: r.navDate ? String(r.navDate) : null,
			dataSource: String(r.dataSource || "fintekpro").trim().toLowerCase(),
			maskedAccountRef: maskAccountReference(
				r.folio || r.dematAccountNumber || r.sourceAccountNumber,
			),
		};
	});

	const holdings = deduplicateBridgedHoldings(mapped);
	const summary = {
		totalCount: holdings.length,
		domesticEquityCount: holdings.filter((h) => h.bucket === "DOMESTIC_EQUITY").length,
		mutualFundCount: holdings.filter((h) => h.bucket === "MUTUAL_FUND").length,
		foreignEquityCount: holdings.filter((h) => h.bucket === "FOREIGN_EQUITY").length,
		otherCount: holdings.filter((h) => h.bucket === "OTHER").length,
	};

	logger.info("BRIDGE_EXPORT_CLIENT_HOLDINGS", {
		event: "BRIDGE_EXPORT_CLIENT_HOLDINGS",
		user_id: input.practitionerId,
		latency_ms: Date.now() - t0,
		status: "ok",
		holdings_count: holdings.length,
	});

	return {
		holdings,
		summary,
		engine_version: FINTEKPRO_HOLDINGS_BRIDGE_ENGINE_VERSION,
		calculation_timestamp: calculationTimestamp,
		inputs_used: {
			matched_by: normPan ? "pan" : "fintekpro_user_id",
			candidate_user_count: candidateUserIds.length,
			raw_row_count: rawRows.length,
		},
		formula_applied:
			"deduplicate(latest comprehensive_holdings by (ISIN||symbol, masked_account)) + bucket classification",
		intermediate_steps: [
			`Matched ${candidateUserIds.length} consented FintekPro account(s).`,
			`Fetched ${rawRows.length} holding snapshot row(s); retained ${holdings.length} active deduplicated position(s).`,
			`Classified: ${summary.domesticEquityCount} Domestic Equity, ${summary.mutualFundCount} Mutual Fund, ${summary.foreignEquityCount} Foreign Equity, ${summary.otherCount} Other.`,
		],
	};
}

export const FINTEKPRO_MARKET_QUOTES_BRIDGE_VERSION =
	"fintekpro-market-quotes-bridge-v1.0.0";

/**
 * Curated statutory Section 55(2)(ac) NSE/BSE highest traded price reference values (INR, unadjusted
 * on 31-Jan-2018) used as Tier-2 fallback behind `golden_prices` DB rows when computing LTCG 112A
 * grandfathering on pre-01-Feb-2018 Indian listed equities.
 */
export const STATUTORY_31JAN2018_EQUITY_HIGH_INR: Record<string, number> = {
	INE002A01018: 966.5, // RELIANCE (pre-bonus/split face reference; prefer DB/Yahoo split-adjusted if needed)
	RELIANCE: 966.5,
	INE467B01029: 3150.0, // TCS (pre-1:1 bonus May 2018)
	TCS: 3150.0,
	INE040A01034: 2014.0, // HDFCBANK (pre-1:1 split Sep 2019)
	HDFCBANK: 2014.0,
	INE009A01021: 1159.95, // INFY (pre-1:1 bonus Sep 2018)
	INFY: 1159.95,
	INE090A01021: 356.8, // ICICIBANK
	ICICIBANK: 356.8,
	INE018A01030: 1435.0, // LT
	LT: 1435.0,
	INE154A01025: 274.5, // ITC
	ITC: 274.5,
	INE030A01027: 1383.8, // HINDUNILVR
	HINDUNILVR: 1383.8,
	INE062A01020: 315.4, // SBIN
	SBIN: 315.4,
	INE238A01034: 601.5, // AXISBANK
	AXISBANK: 601.5,
	INE397D01024: 444.8, // BHARTIARTL
	BHARTIARTL: 444.8,
	INE237A01028: 1117.0, // KOTAKBANK
	KOTAKBANK: 1117.0,
	INE021A01026: 1143.9, // ASIANPAINT
	ASIANPAINT: 1143.9,
	INE585B01010: 9630.0, // MARUTI
	MARUTI: 9630.0,
	INE296A01024: 1712.9, // BAJFINANCE
	BAJFINANCE: 1712.9,
	INE075A01022: 306.8, // WIPRO (pre-bonus)
	WIPRO: 306.8,
	INE860A01027: 966.0, // HCLTECH (pre-bonus)
	HCLTECH: 966.0,
	INE280A01028: 882.0, // TITAN
	TITAN: 882.0,
	INE481G01011: 4414.9, // ULTRACEMCO
	ULTRACEMCO: 4414.9,
	INE044A01036: 583.0, // SUNPHARMA
	SUNPHARMA: 583.0,
	INE733E01010: 169.3, // NTPC
	NTPC: 169.3,
	INE213A01029: 205.5, // ONGC
	ONGC: 205.5,
	INE752E01010: 196.9, // POWERGRID
	POWERGRID: 196.9,
	INE081A01020: 718.0, // TATASTEEL (pre-1:10 split)
	TATASTEEL: 718.0,
	INE155A01022: 403.5, // TATAMOTORS
	TATAMOTORS: 403.5,
};

export interface BridgeInstrumentQuoteRequest {
	isin?: string;
	symbol?: string;
	market?: "IN" | "US";
	needFmv31Jan2018?: boolean;
}

export interface BridgeInstrumentQuoteResult {
	livePrice: number | null;
	currency: string;
	priceDate: string | null;
	liveSource: string | null;
	fmv31Jan2018Inr: number | null;
	fmvDate: string | null;
	fmvSource: string | null;
}

const fmv31Jan2018MemoryCache = new Map<
	string,
	{ fmv31Jan2018Inr: number; fmvDate: string; fmvSource: string }
>();

/**
 * Purpose: Compute canonical lookup key for an instrument requested across the market-quotes bridge.
 * Inputs: `{ isin?, symbol? }`.
 * Outputs: Uppercase canonical key (prefers ISIN when supplied).
 * Edge cases: Returns empty string when neither is set.
 */
export function canonicalMarketQuoteKey(inst: {
	isin?: string | null;
	symbol?: string | null;
}): string {
	return String(inst.isin || inst.symbol || "")
		.trim()
		.toUpperCase();
}

/**
 * Purpose: Resolve statutory Section 55(2)(ac) 31-Jan-2018 highest traded price from Tier-2 static map.
 * Inputs: isin, symbol.
 * Outputs: `{ fmv31Jan2018Inr, fmvDate, fmvSource }` or `null`.
 * Edge cases: Checks ISIN first, then stripped NSE symbol.
 */
export function lookupStatic31Jan2018Fmv(
	isin?: string | null,
	symbol?: string | null,
): { fmv31Jan2018Inr: number; fmvDate: string; fmvSource: string } | null {
	const cleanIsin = String(isin || "").trim().toUpperCase();
	const cleanSym = String(symbol || "")
		.trim()
		.toUpperCase()
		.replace(/\.(NS|BO)$/i, "");
	if (cleanIsin && STATUTORY_31JAN2018_EQUITY_HIGH_INR[cleanIsin]) {
		return {
			fmv31Jan2018Inr: STATUTORY_31JAN2018_EQUITY_HIGH_INR[cleanIsin],
			fmvDate: "2018-01-31",
			fmvSource: "STATUTORY_31JAN2018_REFERENCE_TABLE",
		};
	}
	if (cleanSym && STATUTORY_31JAN2018_EQUITY_HIGH_INR[cleanSym]) {
		return {
			fmv31Jan2018Inr: STATUTORY_31JAN2018_EQUITY_HIGH_INR[cleanSym],
			fmvDate: "2018-01-31",
			fmvSource: "STATUTORY_31JAN2018_REFERENCE_TABLE",
		};
	}
	return null;
}

async function fetchYahoo31Jan2018High(
	symbol: string,
): Promise<{ fmv31Jan2018Inr: number; fmvDate: string; fmvSource: string } | null> {
	const clean = symbol
		.trim()
		.toUpperCase()
		.replace(/\.(NS|BO)$/i, "");
	if (!clean || !/^[A-Z0-9&-]{1,20}$/.test(clean)) return null;

	for (const suffix of [".NS", ".BO"]) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 4000);
		try {
			const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(clean + suffix)}?period1=1516752000&period2=1517486400&interval=1d`;
			const resp = await fetch(url, {
				signal: controller.signal,
				headers: { "User-Agent": "Mozilla/5.0" },
			});
			clearTimeout(timer);
			if (!resp.ok) continue;
			const json = (await resp.json()) as any;
			const result = json?.chart?.result?.[0];
			const timestamps: number[] = result?.timestamp || [];
			const highs: Array<number | null> =
				result?.indicators?.quote?.[0]?.high || [];
			const closes: Array<number | null> =
				result?.indicators?.quote?.[0]?.close || [];
			if (timestamps.length === 0) continue;
			let bestPrice: number | null = null;
			let bestDate = "2018-01-31";
			for (let i = 0; i < timestamps.length; i++) {
				const iso = new Date(timestamps[i] * 1000).toISOString().slice(0, 10);
				if (iso > "2018-01-31") continue;
				const candidate = highs[i] ?? closes[i] ?? null;
				if (candidate && Number.isFinite(candidate) && candidate > 0) {
					bestPrice = Math.round(candidate * 100) / 100;
					bestDate = iso;
				}
			}
			if (bestPrice && bestPrice > 0) {
				return {
					fmv31Jan2018Inr: bestPrice,
					fmvDate: bestDate,
					fmvSource: `YAHOO_HISTORICAL_${suffix === ".NS" ? "NSE" : "BSE"}`,
				};
			}
		} catch {
			clearTimeout(timer);
		}
	}
	return null;
}

/**
 * Purpose: Resolve live market LTP (NSE/BSE `INE...` and US tickers like `AAPL`/`MSFT`) and
 *          optional statutory 31-Jan-2018 Section 55(2)(ac) grandfathering FMVs for TaxLegal
 *          over the HMAC-signed bridge. Zero client PII is accepted or logged.
 * Inputs: `{ instruments (max 60), practitionerId }`.
 * Outputs: Map of canonical key -> `BridgeInstrumentQuoteResult` plus GCR explainability metadata.
 * Edge cases: Uses DB `golden_prices` first, bounds live upstream lookups to 5s per instrument,
 *             and degrades cleanly to `null` per ticker without failing the entire batch.
 */
export async function resolveMarketQuotesAndGrandfatheringForBridge(input: {
	instruments: BridgeInstrumentQuoteRequest[];
	practitionerId: string;
}) {
	const t0 = Date.now();
	const capped = input.instruments.slice(0, 60);
	const quotes: Record<string, BridgeInstrumentQuoteResult> = {};
	let liveResolvedCount = 0;
	let fmvResolvedCount = 0;

	const { getAuthoritativePrice } = await import(
		"./golden-pricing/GoldenPricingEngine"
	);

	await Promise.allSettled(
		capped.map(async (inst) => {
			const key = canonicalMarketQuoteKey(inst);
			if (!key) return;

			const cleanIsin = inst.isin?.trim().toUpperCase() || undefined;
			const cleanSymbol = inst.symbol?.trim().toUpperCase() || undefined;
			const market: "IN" | "US" =
				inst.market === "US" ||
				(cleanIsin && !/^IN[EF]/.test(cleanIsin) && /^[A-Z]{2}/.test(cleanIsin))
					? "US"
					: "IN";
			const defaultCurrency = market === "US" ? "USD" : "INR";

			let livePrice: number | null = null;
			let currency = defaultCurrency;
			let priceDate: string | null = null;
			let liveSource: string | null = null;

			// Tier 1: latest `golden_prices` row
			try {
				const whereCond = cleanIsin
					? eq(goldenPrices.isin, cleanIsin)
					: cleanSymbol
						? eq(goldenPrices.symbol, cleanSymbol)
						: null;
				if (whereCond) {
					const [row] = await db
						.select({
							price: goldenPrices.price,
							currency: goldenPrices.currency,
							priceDate: goldenPrices.priceDate,
							source: goldenPrices.source,
						})
						.from(goldenPrices)
						.where(whereCond)
						.orderBy(desc(goldenPrices.priceDate))
						.limit(1);
					const p = parseFiniteAmount(row?.price);
					if (row && p > 0) {
						livePrice = p;
						currency = String(row.currency || defaultCurrency).toUpperCase();
						priceDate = String(row.priceDate);
						liveSource = String(row.source || "GOLDEN_PRICES_DB");
					}
				}
			} catch {
				// Proceed to authoritative waterfall fallback
			}

			// Tier 2: GoldenPricingEngine authoritative lookup (bounded 5s timeout)
			if (livePrice === null && (cleanSymbol || cleanIsin)) {
				try {
					const livePromise = getAuthoritativePrice({
						isin: cleanIsin,
						symbol: cleanSymbol,
						market,
						currency: defaultCurrency,
						assetClass: "equity",
					});
					const timeoutPromise = new Promise<null>((resolve) =>
						setTimeout(() => resolve(null), 5000),
					);
					const authQuote = await Promise.race([livePromise, timeoutPromise]);
					if (authQuote && authQuote.price > 0) {
						livePrice = authQuote.price;
						currency = defaultCurrency;
						priceDate = authQuote.priceDate || new Date().toISOString().slice(0, 10);
						liveSource = authQuote.source || "GOLDEN_PRICING_ENGINE";
					}
				} catch {
					// Graceful per-ticker degradation
				}
			}

			if (livePrice !== null) liveResolvedCount++;

			// Optional statutory 31-Jan-2018 FMV resolution (Indian equities)
			let fmv31Jan2018Inr: number | null = null;
			let fmvDate: string | null = null;
			let fmvSource: string | null = null;

			if (inst.needFmv31Jan2018 && market === "IN") {
				const cachedFmv = fmv31Jan2018MemoryCache.get(key);
				if (cachedFmv) {
					fmv31Jan2018Inr = cachedFmv.fmv31Jan2018Inr;
					fmvDate = cachedFmv.fmvDate;
					fmvSource = cachedFmv.fmvSource;
				} else {
					// Tier 1: `golden_prices` historical window 2018-01-24..2018-01-31
					try {
						const matchCond =
							cleanIsin && cleanSymbol
								? or(
										eq(goldenPrices.isin, cleanIsin),
										eq(goldenPrices.symbol, cleanSymbol),
									)
								: cleanIsin
									? eq(goldenPrices.isin, cleanIsin)
									: cleanSymbol
										? eq(goldenPrices.symbol, cleanSymbol)
										: null;
						if (matchCond) {
							const [histRow] = await db
								.select({
									priceDate: goldenPrices.priceDate,
									rawHigh: goldenPrices.rawHigh,
									highPrice: goldenPrices.highPrice,
									rawPrice: goldenPrices.rawPrice,
									price: goldenPrices.price,
								})
								.from(goldenPrices)
								.where(
									and(
										matchCond,
										gte(goldenPrices.priceDate, "2018-01-24"),
										lte(goldenPrices.priceDate, "2018-01-31"),
									),
								)
								.orderBy(desc(goldenPrices.priceDate))
								.limit(1);
							if (histRow) {
								const val =
									parseFiniteAmount(histRow.rawHigh) ||
									parseFiniteAmount(histRow.highPrice) ||
									parseFiniteAmount(histRow.rawPrice) ||
									parseFiniteAmount(histRow.price);
								if (val > 0) {
									fmv31Jan2018Inr = val;
									fmvDate = String(histRow.priceDate);
									fmvSource = "GOLDEN_PRICES_31JAN2018_HIGH";
								}
							}
						}
					} catch {
						// Continue to Tier 2
					}

					// Tier 2: Curated statutory 31-Jan-2018 reference table
					if (fmv31Jan2018Inr === null) {
						const ref = lookupStatic31Jan2018Fmv(cleanIsin, cleanSymbol);
						if (ref) {
							fmv31Jan2018Inr = ref.fmv31Jan2018Inr;
							fmvDate = ref.fmvDate;
							fmvSource = ref.fmvSource;
						}
					}

					// Tier 3: Yahoo historical 1d bar high on or before 2018-01-31
					if (fmv31Jan2018Inr === null && cleanSymbol && !/^IN[EF]/.test(cleanSymbol)) {
						const yRef = await fetchYahoo31Jan2018High(cleanSymbol);
						if (yRef) {
							fmv31Jan2018Inr = yRef.fmv31Jan2018Inr;
							fmvDate = yRef.fmvDate;
							fmvSource = yRef.fmvSource;
						}
					}

					if (fmv31Jan2018Inr !== null && fmvDate && fmvSource) {
						fmv31Jan2018MemoryCache.set(key, {
							fmv31Jan2018Inr,
							fmvDate,
							fmvSource,
						});
					}
				}
			}

			if (fmv31Jan2018Inr !== null) fmvResolvedCount++;

			quotes[key] = {
				livePrice,
				currency,
				priceDate,
				liveSource,
				fmv31Jan2018Inr,
				fmvDate,
				fmvSource,
			};
		}),
	);

	logger.info("BRIDGE_MARKET_QUOTES_EXPORTED", {
		event: "BRIDGE_MARKET_QUOTES_EXPORTED",
		user_id: input.practitionerId,
		requested_count: capped.length,
		live_resolved_count: liveResolvedCount,
		fmv_resolved_count: fmvResolvedCount,
		latency_ms: Date.now() - t0,
		status: "ok",
	});

	return {
		quotes,
		engine_version: FINTEKPRO_MARKET_QUOTES_BRIDGE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs_used: {
			requested_count: capped.length,
			live_resolved_count: liveResolvedCount,
			fmv_resolved_count: fmvResolvedCount,
		},
		formula_applied:
			"live_price = golden_prices_latest ?? GoldenPricingEngine; fmv_31jan2018 = golden_prices(raw_high||high||price) ?? statutory_ref ?? yahoo_hist_high",
		intermediate_steps: [
			`Processed ${capped.length} instrument(s) with bounded 5s upstream timeout.`,
			`Resolved ${liveResolvedCount} live LTP quote(s) and ${fmvResolvedCount} statutory 31-Jan-2018 FMV value(s).`,
		],
	};
}
