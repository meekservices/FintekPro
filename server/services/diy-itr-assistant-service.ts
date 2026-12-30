/**
 * DIY Easy ITR Assistant Service (`FintekPro`)
 *
 * Layered service sitting between `/api/tax/diy` routes and `diy-itr-notice-safe-engine.ts`.
 * Adheres strictly to GCR v1.0:
 * - Structured logs `{ event, user_id, latency_ms, status }` (masked PII only)
 * - Max 3x exponential backoff retry for transient Sandbox IFSC failures
 * - Graceful local fallback when Sandbox credentials are absent or unavailable
 */

import fs from "fs";
import path from "path";
import axios from "axios";
import { strToU8, zipSync } from "fflate";
import {
	clearSandboxToken,
	getSandboxAccessToken,
	getSandboxApiKey,
	getSandboxBaseUrl,
	getSandboxEnvironment,
	hasSandboxCredentials,
} from "../utils/sandbox-config";
import {
	evaluateDiyNoticeSafeReadiness,
	parseDiyItdPrefillJson,
	type DiyNoticeSafeReadinessResult,
	type DiyParsedPrefillResult,
} from "../core/diy-itr-notice-safe-engine";

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const RETRY_DELAYS_MS = [200, 500, 1000];

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function lookupSandboxIfscSafe(rawIfsc?: string): Promise<{
	status: "VERIFIED_LIVE" | "NOT_FOUND_LIVE" | "FORMAT_VALID_FALLBACK";
	bankName?: string;
	branch?: string;
} | undefined> {
	const ifsc = String(rawIfsc || "").trim().toUpperCase();
	if (!ifsc || !IFSC_REGEX.test(ifsc) || !hasSandboxCredentials()) {
		return undefined;
	}

	for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
		try {
			const token = await getSandboxAccessToken();
			const res = await axios.get(`${getSandboxBaseUrl()}/bank/${ifsc}`, {
				headers: {
					Authorization: token,
					"x-api-key": getSandboxApiKey(),
					"x-api-version": "1.0.0",
					"X-Accept-Cache": "true",
				},
				timeout: 10_000,
			});
			const d = res?.data?.data || res?.data || {};
			const bankName = String(d.BANK || d.bank || d.bank_name || "").trim();
			if (bankName) {
				return {
					status: "VERIFIED_LIVE",
					bankName,
					branch: String(d.BRANCH || d.branch || "").trim() || undefined,
				};
			}
			return { status: "FORMAT_VALID_FALLBACK" };
		} catch (err: any) {
			const status = err?.response?.status;
			if (status === 404 && getSandboxEnvironment() === "PRODUCTION") {
				return { status: "NOT_FOUND_LIVE" };
			}
			if (status === 401 && attempt === 0) {
				clearSandboxToken();
				await sleep(RETRY_DELAYS_MS[0]);
				continue;
			}
			const isTransient = status === 429 || (typeof status === "number" && status >= 500);
			if (!isTransient || attempt >= RETRY_DELAYS_MS.length) {
				return { status: "FORMAT_VALID_FALLBACK" };
			}
			await sleep(RETRY_DELAYS_MS[attempt]);
		}
	}
	return { status: "FORMAT_VALID_FALLBACK" };
}

/**
 * Parses an uploaded Income Tax `prefill.json` payload for DIY auto-fill.
 *
 * Purpose: Wrap pure parser with structured telemetry and zero raw PAN logging.
 * Inputs: `rawJson` (object or string), `userId`.
 * Outputs: `DiyParsedPrefillResult`.
 * Edge cases: Throws descriptive error on invalid JSON payload.
 */
export function parseUploadedPrefillJson(
	rawJson: unknown,
	userId = "anonymous",
): DiyParsedPrefillResult {
	const t0 = Date.now();
	const parsed = parseDiyItdPrefillJson(rawJson);
	console.info(
		JSON.stringify({
			event: "DIY_ITR_PREFILL_IMPORTED",
			user_id: userId,
			latency_ms: Date.now() - t0,
			status: "success",
		}),
	);
	return parsed;
}

/**
 * Runs DIY Notice-Safe pre-upload verification including optional live Sandbox IFSC lookup.
 *
 * Purpose: Give everyday taxpayers plain-English confidence checks before uploading offline JSON.
 * Inputs: Return summary payload + `userId`.
 * Outputs: `DiyNoticeSafeReadinessResult`.
 * Edge cases: Falls back gracefully when Sandbox credentials or network are unavailable.
 */
export async function runDiyNoticeSafePreflight(
	params: {
		itrForm: string;
		assessmentYear: string;
		pan: string;
		grossTotalIncome: number;
		tdsCredits: number;
		section80C?: number;
		section80TTA?: number;
		hasCapitalGains?: boolean;
		hasForeignAssets?: boolean;
		bankDetails?: { ifscCode?: string; accountNumber?: string };
	},
	userId = "anonymous",
): Promise<DiyNoticeSafeReadinessResult> {
	const t0 = Date.now();
	const ifscEvidence = await lookupSandboxIfscSafe(params.bankDetails?.ifscCode);
	const result = evaluateDiyNoticeSafeReadiness({
		...params,
		ifscEvidence,
	});
	console.info(
		JSON.stringify({
			event: "DIY_ITR_NOTICE_SAFE_CHECK",
			user_id: userId,
			latency_ms: Date.now() - t0,
			status: result.readyForUpload ? "success" : "blocked",
		}),
	);
	return result;
}

/**
 * Packages the audited Manifest V3 FintekPro Easy ITR Assistant Chrome extension as a `.zip`.
 *
 * Purpose: Allow everyday taxpayers to attach their validated CBDT JSON in 1 click after logging in manually.
 * Inputs: None.
 * Outputs: `{ buffer, fileName, includedFiles }`.
 * Edge cases: Throws if extension directory files are missing.
 */
export function packageDiyCompanionExtensionZip(): {
	buffer: Buffer;
	fileName: string;
	includedFiles: string[];
} {
	const extDir = path.resolve(process.cwd(), "extensions/fintekpro-itr-companion");
	const entries: Record<string, Uint8Array> = {};
	const includedFiles: string[] = [];
	for (const name of ["manifest.json", "popup.html", "popup.js", "content-itd.js"]) {
		const fullPath = path.join(extDir, name);
		if (fs.existsSync(fullPath)) {
			entries[name] = strToU8(fs.readFileSync(fullPath, "utf8"));
			includedFiles.push(name);
		}
	}
	if (includedFiles.length === 0) {
		throw new Error("FintekPro Easy ITR Assistant extension files not found.");
	}
	return {
		buffer: Buffer.from(zipSync(entries, { level: 6 })),
		fileName: "fintekpro-itr-companion.zip",
		includedFiles,
	};
}

export const diyItrAssistantService = {
	parseUploadedPrefillJson,
	runDiyNoticeSafePreflight,
	packageDiyCompanionExtensionZip,
};
