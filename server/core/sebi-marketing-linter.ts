import type { MarketingChannel } from "./marketing-guardrails";

export const SEBI_MARKETING_LINTER_VERSION = "sebi-marketing-linter-v1.0.0";

export type SebiLintSeverity = "block" | "warn";

export interface SebiLintViolation {
	ruleId: string;
	severity: SebiLintSeverity;
	category: string;
	matchedText: string;
	message: string;
	suggestion: string;
}

export interface SebiLintInput {
	subject?: string | null;
	body?: string | null;
	channel: MarketingChannel;
	isPromotional?: boolean;
}

export interface SebiLintResult {
	passed: boolean;
	blockingCount: number;
	warningCount: number;
	violations: SebiLintViolation[];
	rulesEvaluatedCount: number;
	inputsUsed: {
		channel: MarketingChannel;
		hasSubject: boolean;
		evaluatedLength: number;
		isPromotional: boolean;
	};
	engine_version: string;
	calculation_timestamp: string;
}

interface BlockingRule {
	ruleId: string;
	category: string;
	pattern: RegExp;
	message: string;
	suggestion: string;
}

const BLOCKING_RULES: readonly BlockingRule[] = [
	{
		ruleId: "SEBI_GUARANTEED_RETURNS",
		category: "guaranteed_returns",
		pattern:
			/\b(guaranteed|assured|100%\s*safe|zero[- ]risk|risk[- ]free)\s+(returns?|profits?|income|yields?|wealth|gains?|alpha|compounding)\b|\b(returns?|profits?|gains?|yields?)\s+(are\s+)?(100%\s+)?(guaranteed|assured|risk[- ]free)\b/i,
		message:
			"Copy contains prohibited guaranteed or risk-free return claims under SEBI advisory/marketing guidelines.",
		suggestion:
			"Replace with balanced phrasing such as 'aims to build long-term wealth; investments are subject to market risks'.",
	},
	{
		ruleId: "SEBI_DETERMINISTIC_PROFIT",
		category: "deterministic_profit",
		pattern:
			/\b(sure[- ]shot|fixed\s+equity\s+returns?|double\s+your\s+(money|wealth|capital)|multi[- ]?bagger\s+guarantee|zero[- ]loss|no[- ]loss\s+(guarantee|strategy|trading))\b/i,
		message:
			"Copy contains deterministic profit or capital-doubling promises prohibited by FASP-AI v1.0 & SEBI regulations.",
		suggestion:
			"Focus on risk-profile alignment, disciplined asset allocation, and historical context with clear caveats.",
	},
	{
		ruleId: "SEBI_SPECULATIVE_TIP_LANGUAGE",
		category: "speculative_tip",
		pattern:
			/\b(jackpot\s+(call|tip|stock)|insider\s+tip|operator\s+stock|guaranteed\s+upper\s+circuit|100%\s+accuracy\s+(calls?|tips?))\b/i,
		message:
			"Copy uses speculative stock-tip or insider-claim phrasing prohibited for SEBI-regulated advisors.",
		suggestion:
			"Remove tip/accuracy claims and present educational or research-backed context requiring advisor/client review.",
	},
	{
		ruleId: "SEBI_OUTPERFORMANCE_GUARANTEE",
		category: "outperformance_guarantee",
		pattern:
			/\b(guaranteed\s+to\s+(beat|outperform)|will\s+definitely\s+(beat|outperform)|always\s+beats?\s+(fd|nifty|sensex|inflation))\b/i,
		message:
			"Copy guarantees future outperformance over benchmarks, FDs, or inflation.",
		suggestion:
			"Use qualified historical wording such as 'historically aims to outpace inflation over long horizons; past performance is not indicative of future results'.",
	},
];

const RETURN_METRIC_PATTERN = /\b\d+(\.\d+)?%\s*(cagr|xirr|returns?|alpha|rally)\b/i;
const PRODUCT_MENTION_PATTERN =
	/\b(mutual\s+funds?|sips?|equit(y|ies)|portfolios?|aifs?|corporate\s+bonds?|ncds?|pre[- ]?ipo)\b/i;
const RISK_CAVEAT_PATTERN =
	/\b(past\s+performance|historically|indicative|market\s+risks?|subject\s+to|volatility|educational\s+session\s+only)\b/i;

/**
 * Purpose: Normalize raw subject/body copy (stripping HTML tags for email) before SEBI compliance linting.
 * Inputs: subject - optional subject string; body - optional message/HTML string.
 * Outputs: Plain text string with HTML removed and whitespace collapsed.
 * Edge cases: Returns "" when both inputs are null/empty.
 */
function normalizeTextForLint(
	subject?: string | null,
	body?: string | null,
): string {
	const parts = [subject || "", body || ""]
		.map((part) => part.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
		.filter(Boolean);
	return parts.join(" ").trim();
}

/**
 * Purpose: Deterministically lint outbound marketing copy for SEBI & FASP-AI v1.0 phrasing compliance.
 * Inputs: input - { subject?, body?, channel, isPromotional? }.
 * Outputs: SebiLintResult containing pass/fail status, blocking/warning counts, actionable violations,
 *          explainability inputsUsed/rulesEvaluatedCount, engine_version, and calculation_timestamp.
 * Edge cases: Empty strings pass with zero violations; HTML markup in email bodies is stripped cleanly;
 *             deterministic regex rules guarantee identical input always produces identical violations.
 */
export function lintMarketingCopy(input: SebiLintInput): SebiLintResult {
	const isPromotional = input.isPromotional !== false;
	const hasSubject = Boolean(input.subject && input.subject.trim().length > 0);
	const evaluatedText = normalizeTextForLint(input.subject, input.body);
	const violations: SebiLintViolation[] = [];

	if (evaluatedText.length > 0) {
		for (const rule of BLOCKING_RULES) {
			const match = evaluatedText.match(rule.pattern);
			if (match) {
				violations.push({
					ruleId: rule.ruleId,
					severity: "block",
					category: rule.category,
					matchedText: match[0],
					message: rule.message,
					suggestion: rule.suggestion,
				});
			}
		}

		const hasRiskCaveat = RISK_CAVEAT_PATTERN.test(evaluatedText);
		const metricMatch = evaluatedText.match(RETURN_METRIC_PATTERN);
		if (metricMatch && !hasRiskCaveat) {
			violations.push({
				ruleId: "SEBI_UNCAVEATED_RETURN_METRIC",
				severity: "warn",
				category: "missing_caveat",
				matchedText: metricMatch[0],
				message:
					"Return metric cited without a market-risk or historical-performance caveat.",
				suggestion:
					"Add 'Indicative/historical only; past performance is not indicative of future results. Investments are subject to market risks.'",
			});
		}

		const productMatch = evaluatedText.match(PRODUCT_MENTION_PATTERN);
		if (isPromotional && productMatch && !hasRiskCaveat) {
			violations.push({
				ruleId: "SEBI_MISSING_RISK_DISCLOSURE",
				severity: "warn",
				category: "missing_disclosure",
				matchedText: productMatch[0],
				message:
					"Promotional copy mentions investment products without a market-risk or volatility disclosure.",
				suggestion:
					"Append 'Investments are subject to market risks and volatility; please consult your advisor before acting.'",
			});
		}
	}

	const blockingCount = violations.filter((v) => v.severity === "block").length;
	const warningCount = violations.filter((v) => v.severity === "warn").length;

	return {
		passed: blockingCount === 0,
		blockingCount,
		warningCount,
		violations,
		rulesEvaluatedCount: BLOCKING_RULES.length + 2,
		inputsUsed: {
			channel: input.channel,
			hasSubject,
			evaluatedLength: evaluatedText.length,
			isPromotional,
		},
		engine_version: SEBI_MARKETING_LINTER_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}
