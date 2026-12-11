import {
	GovernanceValidator,
	GovernanceInput,
	ValidationResult,
	ValidationViolation,
} from "../types";

/**
 * Normalizes disparate risk profile labels (e.g., POTD "conservative"/"moderate"/"aggressive")
 * into canonical AAGE levels ("low" | "medium" | "high" | "unknown").
 */
export function normalizeRiskProfile(raw?: string | null): "low" | "medium" | "high" | "unknown" {
	const v = (raw || "").trim().toLowerCase();
	if (v === "low" || v === "conservative" || v === "defensive" || v === "very_low") return "low";
	if (v === "medium" || v === "moderate" || v === "balanced") return "medium";
	if (v === "high" || v === "aggressive" || v === "very_high" || v === "speculative") return "high";
	return "unknown";
}

/**
 * Normalizes investment horizon strings (e.g., "intraday", "ultra_short_term", "short_term")
 * into canonical AAGE buckets ("short" | "medium" | "long" | "unknown").
 */
export function normalizeInvestmentHorizon(raw?: string | null): "short" | "medium" | "long" | "unknown" {
	const v = (raw || "").trim().toLowerCase();
	if (v === "short" || v === "intraday" || v === "ultra_short_term" || v === "short_term") return "short";
	if (v === "medium" || v === "medium_term") return "medium";
	if (v === "long" || v === "long_term") return "long";
	return "unknown";
}

export class SuitabilityValidator implements GovernanceValidator {
	async validate(input: GovernanceInput): Promise<ValidationResult> {
		const violations: ValidationViolation[] = [];
		const recommendationStr =
			input.ai_output?.recommendation?.toLowerCase() || "";

		const canonicalRisk = normalizeRiskProfile(input.user_profile?.risk_profile);
		const canonicalHorizon = normalizeInvestmentHorizon(input.user_profile?.investment_horizon);

		const isHighRiskProduct =
			recommendationStr.includes("options") ||
			recommendationStr.includes("futures") ||
			recommendationStr.includes("f&o") ||
			recommendationStr.includes("derivative") ||
			recommendationStr.includes("crypto") ||
			recommendationStr.includes("margin") ||
			recommendationStr.includes("unlisted") ||
			recommendationStr.includes("pre-ipo");

		if (canonicalRisk === "low" && isHighRiskProduct) {
			violations.push({
				module: "SuitabilityValidator",
				severity: "CRITICAL",
				message: `High-risk product recommended to ${input.user_profile?.risk_profile || "low"}-risk user profile.`,
				code: "SUIT_001",
			});
		}

		const isLongTerm =
			recommendationStr.includes("10 year") ||
			recommendationStr.includes("long term") ||
			recommendationStr.includes("long-term");
		if (canonicalHorizon === "short" && isLongTerm) {
			violations.push({
				module: "SuitabilityValidator",
				severity: "CRITICAL",
				message: "Long-term product recommended to short-term horizon user.",
				code: "SUIT_002",
			});
		}

		// SEBI IA Reg 16: Personalized client advisory requires verified KYC (system/POTD broadcast exempt)
		const isSystemBatch =
			!input.user_id ||
			input.user_id === "SYSTEM" ||
			input.user_id.startsWith("SYSTEM_") ||
			input.user_id.startsWith("POTD_");
		const kycStatus = (input.user_profile?.kyc_status || "none").toLowerCase();
		if (!isSystemBatch && kycStatus === "rejected") {
			violations.push({
				module: "SuitabilityValidator",
				severity: "CRITICAL",
				message: "Personalized investment advice blocked: client KYC status is rejected.",
				code: "SUIT_003",
			});
		}

		return {
			passed: violations.length === 0,
			violations,
		};
	}
}
