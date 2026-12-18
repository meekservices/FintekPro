/**
 * Alpaca Dual-Region Configuration & Regulatory Policy Matrix
 *
 * Purpose:
 *   Centralizes endpoint resolution, FEMA/LRS/IFSCA product capability gates,
 *   SEBI IA Regulation 22 client-level segregation (Advisory vs Distribution),
 *   and mandatory cross-border risk disclosures for:
 *     - IN_GIFT   : Alpaca Securities India IFSC Pvt Ltd + Alpaca PSP India IFSC Pvt Ltd (GIFT City / IFSCA)
 *     - US_GLOBAL : Alpaca Securities LLC (US / SEC / FINRA / SIPC)
 *
 * Compliant with FintekPro GCR v1.0:
 *   - Deterministic policy evaluation (same input -> same output)
 *   - Zero hardcoded credentials (env-only)
 *   - Structured errors: { error_code, message, retryable }
 *   - Explainability metadata: engine_version, calculation_timestamp
 */

export const ALPACA_POLICY_ENGINE_VERSION = "alpaca-dual-region-v1.0.0";

export type AlpacaRegion = "IN_GIFT" | "US_GLOBAL";

export type SebiEngagementMode = "ADVISORY" | "DISTRIBUTION";

export type AlpacaCapability =
	| "usEquities"
	| "fractionalShares"
	| "options"
	| "crypto"
	| "fixedIncome"
	| "margin"
	| "shortSell"
	| "acats"
	| "plaidAch"
	| "lrsPspFunding"
	| "omnibus"
	| "enforcesBlockedSymbols";

export interface AlpacaRegionCapabilities {
	usEquities: boolean;
	fractionalShares: boolean;
	options: boolean;
	crypto: boolean;
	fixedIncome: boolean;
	margin: boolean;
	shortSell: boolean;
	acats: boolean;
	plaidAch: boolean;
	lrsPspFunding: boolean;
	omnibus: boolean;
	enforcesBlockedSymbols: boolean;
}

export interface AlpacaRegionPolicy {
	region: AlpacaRegion;
	entityName: string;
	complianceRegime: "IFSCA_LRS" | "SEC_GLOBAL";
	regulator: string;
	defaultSandboxBrokerUrl: string;
	defaultProdBrokerUrl: string;
	defaultSandboxAuthUrl: string;
	defaultProdAuthUrl: string;
	maxAnnualLrsUsd: number | null;
	tcsThresholdInr: number | null;
	tcsRateAboveThresholdPct: number | null;
	requiresRiskDisclosureAck: boolean;
	requiresKillSwitchSupport: boolean;
	capabilities: AlpacaRegionCapabilities;
	mandatoryDisclosures: string[];
}

export const ALPACA_REGION_POLICIES: Readonly<Record<AlpacaRegion, AlpacaRegionPolicy>> =
	Object.freeze({
		IN_GIFT: {
			region: "IN_GIFT",
			entityName: "Alpaca Securities India IFSC Private Limited",
			complianceRegime: "IFSCA_LRS",
			regulator: "IFSCA (GIFT City) + RBI/FEMA (LRS)",
			defaultSandboxBrokerUrl:
				"https://broker-api.giftcity.sandbox.in.alpaca.markets/v1",
			defaultProdBrokerUrl: "https://broker-api.giftcity.in.alpaca.markets/v1",
			defaultSandboxAuthUrl:
				"https://authx.giftcity.sandbox.in.alpaca.markets/v1/oauth2/token",
			defaultProdAuthUrl:
				"https://authx.giftcity.in.alpaca.markets/v1/oauth2/token",
			maxAnnualLrsUsd: 250_000,
			tcsThresholdInr: 1_000_000,
			tcsRateAboveThresholdPct: 20,
			requiresRiskDisclosureAck: true,
			requiresKillSwitchSupport: true,
			capabilities: {
				usEquities: true,
				fractionalShares: true,
				// Strictly prohibited under RBI FEMA LRS / OPI rules
				options: false,
				crypto: false,
				fixedIncome: false,
				margin: false,
				shortSell: false,
				acats: false,
				plaidAch: false,
				lrsPspFunding: true,
				// Individual disclosure mandatory under IFSCA Global Access & LRS
				omnibus: false,
				enforcesBlockedSymbols: true,
			},
			mandatoryDisclosures: [
				"Foreign securities accessed via GIFT City (IFSCA) are outside SEBI's regulatory purview and are not covered by SEBI SCORES investor grievance redressal.",
				"Resident Indian investments are governed by RBI FEMA Liberalised Remittance Scheme (LRS), capped at USD 250,000 per financial year across all LRS categories. Margin trading, leverage, short-selling, derivatives, and crypto are prohibited.",
				"Under Section 206C(1G) of the Income Tax Act, 20% TCS applies on aggregate LRS remittances exceeding INR 10,00,000 per financial year (claimable as tax credit/refund in ITR).",
				"US dividends are subject to 25% withholding tax under the India-US DTAA (Form W-8BEN required). US-situs assets above USD 60,000 may attract US Estate Tax for non-resident aliens.",
			],
		},
		US_GLOBAL: {
			region: "US_GLOBAL",
			entityName: "Alpaca Securities LLC",
			complianceRegime: "SEC_GLOBAL",
			regulator: "SEC / FINRA / SIPC (US)",
			defaultSandboxBrokerUrl: "https://broker-api.sandbox.alpaca.markets/v1",
			defaultProdBrokerUrl: "https://broker-api.alpaca.markets/v1",
			defaultSandboxAuthUrl:
				"https://authx.sandbox.alpaca.markets/v1/oauth2/token",
			defaultProdAuthUrl: "https://authx.alpaca.markets/v1/oauth2/token",
			maxAnnualLrsUsd: null,
			tcsThresholdInr: null,
			tcsRateAboveThresholdPct: null,
			requiresRiskDisclosureAck: false,
			requiresKillSwitchSupport: true,
			capabilities: {
				usEquities: true,
				fractionalShares: true,
				options: true,
				crypto: true,
				fixedIncome: true,
				margin: true,
				shortSell: true,
				acats: true,
				plaidAch: true,
				lrsPspFunding: false,
				omnibus: true,
				enforcesBlockedSymbols: false,
			},
			mandatoryDisclosures: [
				"US brokerage accounts are cleared by Alpaca Securities LLC (member FINRA/SIPC) and operate outside SEBI's regulatory purview.",
				"Non-US residents must maintain a valid IRS Form W-8BEN. US dividends are subject to applicable treaty withholding tax, and US-situs assets above USD 60,000 may attract US Estate Tax.",
			],
		},
	});

/**
 * Structured compliance error adhering to FintekPro GCR v1.0 error format.
 */
export class AlpacaComplianceError extends Error {
	public readonly error_code: string;
	public readonly retryable: boolean;
	public readonly region: AlpacaRegion;
	public readonly statusCode: number;

	constructor(params: {
		error_code: string;
		message: string;
		region: AlpacaRegion;
		retryable?: boolean;
		statusCode?: number;
	}) {
		super(params.message);
		this.name = "AlpacaComplianceError";
		this.error_code = params.error_code;
		this.region = params.region;
		this.retryable = params.retryable ?? false;
		this.statusCode = params.statusCode ?? 403;
	}

	toJSON() {
		return {
			error_code: this.error_code,
			message: this.message,
			retryable: this.retryable,
			region: this.region,
		};
	}
}

/**
 * Validates whether a capability is legally and technically permitted in the target Alpaca region.
 *
 * Purpose  : Enforce deterministic FEMA/LRS/IFSCA product & rail boundaries before any broker API call.
 * Inputs   : region ('IN_GIFT' | 'US_GLOBAL'), capability (AlpacaCapability)
 * Outputs  : void (throws AlpacaComplianceError if disallowed)
 * Edge cases: Unknown region fails closed with INVALID_ALPACA_REGION.
 */
export function assertRegionCapability(
	region: AlpacaRegion,
	capability: AlpacaCapability,
): void {
	const policy = ALPACA_REGION_POLICIES[region];
	if (!policy) {
		throw new AlpacaComplianceError({
			error_code: "INVALID_ALPACA_REGION",
			message: `Unsupported Alpaca region: ${String(region)}`,
			region: "IN_GIFT",
			statusCode: 400,
		});
	}

	if (!policy.capabilities[capability]) {
		throw new AlpacaComplianceError({
			error_code: `ALPACA_${region}_${capability.toUpperCase()}_PROHIBITED`,
			message: `Capability '${capability}' is prohibited for region '${region}' under ${policy.regulator} (${policy.complianceRegime}).`,
			region,
			retryable: false,
			statusCode: 403,
		});
	}
}

export interface CommissionResolutionInput {
	sebiEngagementMode: SebiEngagementMode;
	configuredCommissionRate: number;
	isAccreditedInvestorWithWaiver?: boolean;
}

export interface CommissionResolutionResult {
	effectiveCommissionRate: number;
	sebiEngagementMode: SebiEngagementMode;
	segregationApplied: boolean;
	reason: string;
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Resolves effective brokerage/referral commission under SEBI IA Regulations, 2013 (Reg 22).
 *
 * Purpose  : Enforce strict client-level segregation between Advisory (RIA) and Distribution tracks.
 *            Advisory clients MUST NEVER be charged distribution commissions or referral markups
 *            unless they are Institutional/Accredited Investors with a signed waiver.
 * Inputs   : CommissionResolutionInput
 * Outputs  : CommissionResolutionResult with explainability fields
 * Edge cases: Negative or NaN configured rates are clamped to 0.
 */
export function resolveEffectiveCommissionRate(
	input: CommissionResolutionInput,
): CommissionResolutionResult {
	const safeRate =
		Number.isFinite(input.configuredCommissionRate) &&
		input.configuredCommissionRate > 0
			? input.configuredCommissionRate
			: 0;
	const timestamp = new Date().toISOString();

	if (
		input.sebiEngagementMode === "ADVISORY" &&
		!input.isAccreditedInvestorWithWaiver
	) {
		return {
			effectiveCommissionRate: 0,
			sebiEngagementMode: "ADVISORY",
			segregationApplied: true,
			reason:
				"SEBI IA Regulation 22 client-level segregation: Advisory (RIA) clients cannot incur distribution commissions or referral markups.",
			engine_version: ALPACA_POLICY_ENGINE_VERSION,
			calculation_timestamp: timestamp,
		};
	}

	return {
		effectiveCommissionRate: safeRate,
		sebiEngagementMode: input.sebiEngagementMode,
		segregationApplied: false,
		reason:
			input.sebiEngagementMode === "ADVISORY"
				? "Accredited/Institutional Investor segregation waiver applied."
				: "Distribution/Referral track commission applied per GAP/Broker partner agreement.",
		engine_version: ALPACA_POLICY_ENGINE_VERSION,
		calculation_timestamp: timestamp,
	};
}

/**
 * Normalizes raw DB/string region values safely into AlpacaRegion.
 */
export function normalizeAlpacaRegion(
	value?: string | null,
	fallback: AlpacaRegion = "US_GLOBAL",
): AlpacaRegion {
	if (value === "IN_GIFT" || value === "US_GLOBAL") {
		return value;
	}
	return fallback;
}

/**
 * Normalizes raw DB/string SEBI engagement mode values safely.
 */
export function normalizeSebiEngagementMode(
	value?: string | null,
	fallback: SebiEngagementMode = "DISTRIBUTION",
): SebiEngagementMode {
	if (value === "ADVISORY" || value === "DISTRIBUTION") {
		return value;
	}
	return fallback;
}
