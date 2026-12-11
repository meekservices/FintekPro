import {
	GovernanceValidator,
	GovernanceInput,
	ValidationResult,
	ValidationViolation,
} from "../types";

export class FinancialValidator implements GovernanceValidator {
	async validate(input: GovernanceInput): Promise<ValidationResult> {
		const violations: ValidationViolation[] = [];
		const enforceLanguage: Array<{ search: string; replace: string }> = [];
		const riskNotes: string[] = [];

		const recommendationStr =
			input.ai_output?.recommendation?.toLowerCase() || "";
		const confidence = input.ai_output?.confidence_score;
		const factors = input.ai_output?.factors_considered ?? [];

		// 1. Valuation claim grounding check
		if (
			(recommendationStr.includes("undervalued") || recommendationStr.includes("deep value")) &&
			typeof confidence === "number" &&
			confidence < 0.7
		) {
			violations.push({
				module: "FinancialValidator",
				severity: "MINOR",
				message:
					"Valuation claim ('undervalued') lacks sufficient quantitative confidence (< 0.70) for deterministic assertion.",
				code: "FIN_001",
			});
			enforceLanguage.push({
				search: "undervalued",
				replace: "potentially undervalued relative to historical multiples",
			});
		}

		// 2. Promotional / exaggerated return language check (SEBI Advertisement Code)
		const exaggeratedPatterns: Array<{ pattern: RegExp; search: string; replace: string }> = [
			{ pattern: /\bmultibagger\b/i, search: "multibagger", replace: "high-growth-potential candidate" },
			{ pattern: /\bdouble your money\b/i, search: "double your money", replace: "deliver potential capital appreciation" },
			{ pattern: /\bguaranteed upside\b/i, search: "guaranteed upside", replace: "estimated upside subject to market risk" },
		];
		for (const item of exaggeratedPatterns) {
			if (item.pattern.test(recommendationStr)) {
				violations.push({
					module: "FinancialValidator",
					severity: "MINOR",
					message: `Promotional or exaggerated financial phrase ('${item.search}') flagged under SEBI RA/IA guidelines.`,
					code: "FIN_002",
				});
				enforceLanguage.push({ search: item.search, replace: item.replace });
			}
		}

		// 3. Numerical grounding check: explicit percentage return claims must carry supporting factors
		const hasExplicitReturnClaim = /\b\d{2,3}%\s*(return|upside|gain|cagr)\b/i.test(recommendationStr);
		if (hasExplicitReturnClaim && factors.length === 0) {
			violations.push({
				module: "FinancialValidator",
				severity: "MINOR",
				message: "Explicit quantitative return/upside claim provided without supporting factors_considered.",
				code: "FIN_003",
			});
			riskNotes.push("Projected upside figures are model estimates and not assured returns.");
		}

		return {
			passed: true,
			violations,
			...(enforceLanguage.length > 0 || riskNotes.length > 0
				? {
						suggested_modifications: {
							...(enforceLanguage.length > 0 ? { enforce_language: enforceLanguage } : {}),
							...(riskNotes.length > 0 ? { risk_notes: riskNotes.join(" ") } : {}),
						},
					}
				: {}),
		};
	}
}
