/**
 * Instrument-Wise Compliance & Client Exposure Entitlement Engine
 *
 * Purpose:
 *   Deterministically determines which financial instruments a client is legally
 *   permitted to VIEW, receive AI ADVISORY on, or EXECUTE across 7 jurisdictions
 *   (IN, IN-IFSC, US, GB, EU, SG, AE), preventing unlawful cross-border solicitation
 *   before an instrument is ever rendered in UI, search, or AI recommendations.
 *
 * Visibility States:
 *   - ELIGIBLE                : Visible, AI-advisable, executable (with human confirmation)
 *   - LOCKED_UPGRADE_REQUIRED : Visible with unlock banner; Buy/Execute disabled
 *   - HIDDEN_PROHIBITED       : Completely suppressed from catalog, search & AI prompts
 *
 * Compliance:
 *   SEBI Reg 17 · RBI FEMA Schedule III · IFSCA · SEC/FINRA · FCA · MiFID II/PRIIPs · MAS · DFSA
 */

import {
	CountryPolicyEngine,
	countryPolicyEngine,
} from "./country-policy-engine";
import {
	getJurisdictionProfile,
	type JurisdictionCode,
} from "../international/jurisdiction-registry";

export const INSTRUMENT_COMPLIANCE_VERSION = "instrument-compliance-v1.0.0";

export type InstrumentClass =
	| "IN_EQUITY_CASH"
	| "IN_MUTUAL_FUNDS"
	| "IN_BONDS_GSEC"
	| "IN_FNO_DERIVATIVES"
	| "IN_PMS"
	| "IN_AIF"
	| "IN_UNLISTED_EQUITY"
	| "US_EQUITIES"
	| "US_ETFS"
	| "UCITS_ETFS"
	| "GLOBAL_BONDS"
	| "GIFT_INBOUND_SPECIFIED_FUND"
	| "GIFT_OUTBOUND_GLOBAL_FEEDER"
	| "OFFSHORE_CFD_MARGIN_CRYPTO";

export type InstrumentVisibility =
	| "ELIGIBLE"
	| "LOCKED_UPGRADE_REQUIRED"
	| "HIDDEN_PROHIBITED";

export type RiskProfileTier =
	| "conservative"
	| "moderate"
	| "moderately_high"
	| "aggressive";

export type ClientClassification =
	| "retail"
	| "accredited"
	| "professional"
	| "institutional";

export type ResidencyStatus =
	| "resident_indian"
	| "nri"
	| "oci"
	| "foreign_national"
	| "foreign_entity";

export interface ClientComplianceProfile {
	countryCode: JurisdictionCode | string;
	residencyStatus: ResidencyStatus;
	classification: ClientClassification;
	riskProfile: RiskProfileTier;
	kycVerified: boolean;
	fatcaCrsSigned?: boolean;
	shariaOnly?: boolean;
	derivativesAppropriatenessPassed?: boolean;
}

export interface InstrumentEntitlement {
	instrumentClass: InstrumentClass;
	label: string;
	visibility: InstrumentVisibility;
	canView: boolean;
	canRecommendViaAi: boolean;
	canExecute: boolean;
	reasonCode: string;
	reasonMessage: string;
	unlockRequirements: string[];
	minTicketAmount?: number;
	minTicketCurrency?: string;
}

export interface ClientInstrumentMatrixResult {
	countryCode: JurisdictionCode;
	operationalMode: string;
	eligibleInstruments: InstrumentClass[];
	lockedInstruments: InstrumentClass[];
	hiddenInstruments: InstrumentClass[];
	entitlements: InstrumentEntitlement[];
	engine_version: string;
	calculation_timestamp: string;
}

const INSTRUMENT_LABELS: Record<InstrumentClass, string> = {
	IN_EQUITY_CASH: "Indian Listed Equities (NSE/BSE)",
	IN_MUTUAL_FUNDS: "Indian Mutual Funds (SEBI Registered)",
	IN_BONDS_GSEC: "Indian Government Securities & Corporate Bonds",
	IN_FNO_DERIVATIVES: "Indian Equity & Currency Derivatives (F&O)",
	IN_PMS: "Portfolio Management Services (PMS)",
	IN_AIF: "Alternative Investment Funds (Cat I/II/III AIF)",
	IN_UNLISTED_EQUITY: "Indian Unlisted / Pre-IPO Equities",
	US_EQUITIES: "US Listed Equities (NYSE/NASDAQ)",
	US_ETFS: "US-Domiciled ETFs (1940 Act)",
	UCITS_ETFS: "UCITS-Compliant Global ETFs (EU/UK)",
	GLOBAL_BONDS: "Global Sovereign & Investment-Grade Bonds",
	GIFT_INBOUND_SPECIFIED_FUND: "GIFT City IFSC Inbound Specified Funds (Sec 10(4D))",
	GIFT_OUTBOUND_GLOBAL_FEEDER: "GIFT City IFSC Outbound Global Feeder Funds (LRS)",
	OFFSHORE_CFD_MARGIN_CRYPTO: "Offshore CFDs, Leveraged FX & Unregulated Crypto",
};

const ALL_INSTRUMENTS = Object.keys(INSTRUMENT_LABELS) as InstrumentClass[];

const RISK_RANK: Record<RiskProfileTier, number> = {
	conservative: 1,
	moderate: 2,
	moderately_high: 3,
	aggressive: 4,
};

function isQualifiedOrAbove(c: ClientClassification): boolean {
	return c === "accredited" || c === "professional" || c === "institutional";
}

export class InstrumentComplianceEngine {
	constructor(
		private readonly policyEngine: CountryPolicyEngine = countryPolicyEngine,
	) {}

	/**
	 * Evaluates a single instrument class for a client profile.
	 */
	evaluateInstrument(
		instrumentClass: InstrumentClass,
		profile: ClientComplianceProfile,
	): InstrumentEntitlement {
		const jurisdiction = getJurisdictionProfile(profile.countryCode, false);
		const countryCode = jurisdiction.code;
		const policy = this.policyEngine.getPolicy(countryCode);
		const label = INSTRUMENT_LABELS[instrumentClass];
		const riskRank = RISK_RANK[profile.riskProfile] ?? 1;
		const qualified = isQualifiedOrAbove(profile.classification);

		const make = (
			visibility: InstrumentVisibility,
			reasonCode: string,
			reasonMessage: string,
			unlockRequirements: string[] = [],
			minTicket?: { amount: number; currency: string },
		): InstrumentEntitlement => {
			// Apply country-scoped kill-switch / operational mode override
			if (policy.operationalMode === "HALTED") {
				return {
					instrumentClass,
					label,
					visibility: "HIDDEN_PROHIBITED",
					canView: false,
					canRecommendViaAi: false,
					canExecute: false,
					reasonCode: "COUNTRY_HALTED",
					reasonMessage: `All instruments halted for ${countryCode}.`,
					unlockRequirements: [],
				};
			}

			const executionBlockedByMode =
				policy.operationalMode === "ADVISORY_ONLY" ||
				policy.operationalMode === "READ_ONLY";

			const effectiveVisibility: InstrumentVisibility =
				visibility === "ELIGIBLE" && executionBlockedByMode
					? "LOCKED_UPGRADE_REQUIRED"
					: visibility;

			return {
				instrumentClass,
				label,
				visibility: effectiveVisibility,
				canView: effectiveVisibility !== "HIDDEN_PROHIBITED",
				canRecommendViaAi:
					effectiveVisibility === "ELIGIBLE" ||
					(visibility === "ELIGIBLE" && policy.operationalMode === "ADVISORY_ONLY"),
				canExecute: effectiveVisibility === "ELIGIBLE" && !executionBlockedByMode,
				reasonCode:
					visibility === "ELIGIBLE" && executionBlockedByMode
						? `COUNTRY_${policy.operationalMode}`
						: reasonCode,
				reasonMessage:
					visibility === "ELIGIBLE" && executionBlockedByMode
						? `${countryCode} is currently in ${policy.operationalMode} mode; execution temporarily paused.`
						: reasonMessage,
				unlockRequirements,
				minTicketAmount: minTicket?.amount,
				minTicketCurrency: minTicket?.currency,
			};
		};

		// 1. Global Hard Prohibitions
		if (instrumentClass === "OFFSHORE_CFD_MARGIN_CRYPTO") {
			if (
				countryCode === "IN" ||
				countryCode === "IN-IFSC" ||
				profile.residencyStatus === "resident_indian"
			) {
				return make(
					"HIDDEN_PROHIBITED",
					"FEMA_SCHEDULE_III_PROHIBITED",
					"Offshore CFDs, margin trading, leveraged FX, and unregulated crypto are strictly prohibited for Indian residents under RBI FEMA Schedule III.",
				);
			}
			if (!qualified) {
				return make(
					"HIDDEN_PROHIBITED",
					"RETAIL_PROHIBITED_COMPLEX_DERIVATIVE",
					"Complex leveraged CFDs/unregulated crypto are prohibited for retail solicitation.",
				);
			}
		}

		// 2. Sharia-Compliant Mandate Filter (UAE/MENA or opt-in)
		if (
			profile.shariaOnly &&
			(instrumentClass === "IN_BONDS_GSEC" ||
				instrumentClass === "GLOBAL_BONDS" ||
				instrumentClass === "IN_FNO_DERIVATIVES")
		) {
			return make(
				"HIDDEN_PROHIBITED",
				"SHARIA_MANDATE_EXCLUDED",
				"Excluded under client AAOIFI Sharia-compliant investment mandate (conventional interest/derivatives).",
			);
		}

		// 3. EU & UK PRIIPs KID Restriction on US-Domiciled ETFs
		if (
			instrumentClass === "US_ETFS" &&
			(countryCode === "EU" || countryCode === "GB") &&
			!qualified
		) {
			return make(
				"HIDDEN_PROHIBITED",
				"PRIIPS_KID_RETAIL_RESTRICTION",
				"US-domiciled ETFs lack an EU/UK PRIIPs Key Information Document (KID) and cannot be offered to EU/UK retail clients. Use UCITS ETFs instead.",
			);
		}

		// 4. GIFT City Inbound Specified Fund (Sec 10(4D)) — strictly Non-Residents / Foreign Entities
		if (instrumentClass === "GIFT_INBOUND_SPECIFIED_FUND") {
			if (profile.residencyStatus === "resident_indian") {
				return make(
					"HIDDEN_PROHIBITED",
					"IFSC_INBOUND_NON_RESIDENT_ONLY",
					"GIFT City Inbound Specified Funds (Sec 10(4D)) are restricted strictly to NRIs, OCIs, FPIs, and Foreign Entities.",
				);
			}
			if (!qualified || !profile.fatcaCrsSigned) {
				const reqs: string[] = [];
				if (!qualified) reqs.push("IFSCA Accredited Investor / QIB verification");
				if (!profile.fatcaCrsSigned) reqs.push("Signed FATCA/CRS self-certification");
				return make(
					"LOCKED_UPGRADE_REQUIRED",
					"IFSC_INBOUND_ACCREDITATION_REQUIRED",
					"Requires IFSCA accreditation and FATCA/CRS sign-off.",
					reqs,
					{ amount: 150_000, currency: "USD" },
				);
			}
			return make("ELIGIBLE", "ELIGIBLE", "Eligible for GIFT City Inbound IFSC funds.", [], {
				amount: 150_000,
				currency: "USD",
			});
		}

		// 5. GIFT City Outbound Global Feeder (RBI LRS) — Resident Indians
		if (instrumentClass === "GIFT_OUTBOUND_GLOBAL_FEEDER") {
			if (profile.residencyStatus !== "resident_indian") {
				return make(
					"HIDDEN_PROHIBITED",
					"LRS_RESIDENT_INDIAN_ONLY",
					"RBI LRS outbound feeder vehicles apply only to Resident Indians.",
				);
			}
			if (!profile.kycVerified) {
				return make(
					"LOCKED_UPGRADE_REQUIRED",
					"KYC_LRS_REQUIRED",
					"Complete Full KYC and RBI Form A2 declaration to unlock LRS outbound investing.",
					["Complete CKYC/PAN verification", "Sign RBI Form A2 LRS declaration"],
				);
			}
			return make("ELIGIBLE", "ELIGIBLE", "Eligible under RBI LRS $250,000 annual ceiling.");
		}

		// 6. Indian Mutual Funds — US/Canada PFIC & FATCA AMC restriction
		if (instrumentClass === "IN_MUTUAL_FUNDS" && countryCode === "US") {
			return make(
				"LOCKED_UPGRADE_REQUIRED",
				"US_PFIC_FATCA_AMC_RESTRICTED",
				"US residents face IRS PFIC (Form 8621) taxation and AMC restrictions; only FATCA-whitelisted AMCs with explicit tax acknowledgement are permitted.",
				["Sign US FATCA/PFIC acknowledgement", "Select FATCA-permitted AMC only"],
			);
		}

		// 7. India PMS (₹50L SEBI floor) & AIF (₹1 Cr SEBI floor / Accredited Investor)
		if (instrumentClass === "IN_PMS") {
			if (!qualified) {
				return make(
					"LOCKED_UPGRADE_REQUIRED",
					"SEBI_PMS_MINIMUM_50L",
					"SEBI PMS Regulations mandate a minimum investment of ₹50,00,000 and qualified investor profiling.",
					["Verify HNI / Accredited eligibility (₹50L minimum ticket)"],
					{ amount: 5_000_000, currency: "INR" },
				);
			}
			return make("ELIGIBLE", "ELIGIBLE", "Eligible for SEBI-registered PMS.", [], {
				amount: 5_000_000,
				currency: "INR",
			});
		}

		if (instrumentClass === "IN_AIF") {
			if (!qualified) {
				return make(
					"LOCKED_UPGRADE_REQUIRED",
					"SEBI_AIF_MINIMUM_1CR",
					"SEBI AIF Regulations mandate ₹1,00,00,000 minimum commitment or Accredited Investor status.",
					["Complete SEBI/IFSCA Accredited Investor verification"],
					{ amount: 10_000_000, currency: "INR" },
				);
			}
			if (riskRank < 3) {
				return make(
					"LOCKED_UPGRADE_REQUIRED",
					"SUITABILITY_RISK_MISMATCH",
					"AIFs require Moderately High or Aggressive risk profile under SEBI Reg 17.",
					["Update annual risk suitability assessment"],
				);
			}
			return make("ELIGIBLE", "ELIGIBLE", "Eligible for Category I/II/III AIFs.", [], {
				amount: 10_000_000,
				currency: "INR",
			});
		}

		// 8. High-Risk Instruments: F&O Derivatives & Unlisted Equity
		if (
			instrumentClass === "IN_FNO_DERIVATIVES" ||
			instrumentClass === "IN_UNLISTED_EQUITY"
		) {
			if (riskRank < 3) {
				return make(
					"LOCKED_UPGRADE_REQUIRED",
					"SUITABILITY_RISK_MISMATCH",
					`${label} is unsuitable for ${profile.riskProfile} risk profiles (SEBI Reg 17 / MiFID II).`,
					["Requires Moderately High or Aggressive risk profile"],
				);
			}
			if (
				instrumentClass === "IN_FNO_DERIVATIVES" &&
				!profile.derivativesAppropriatenessPassed
			) {
				return make(
					"LOCKED_UPGRADE_REQUIRED",
					"DERIVATIVES_APPROPRIATENESS_REQUIRED",
					"Complete derivatives risk disclosure & appropriateness assessment before F&O access.",
					["Acknowledge SEBI F&O risk disclosure", "Pass appropriateness check"],
				);
			}
		}

		// 9. Standard KYC Gate for remaining retail-accessible instruments
		if (!profile.kycVerified) {
			return make(
				"LOCKED_UPGRADE_REQUIRED",
				"KYC_VERIFICATION_REQUIRED",
				"Complete identity & AML/KYC verification to unlock execution.",
				["Complete KYC verification"],
			);
		}

		return make("ELIGIBLE", "ELIGIBLE", `${label} is eligible for this client profile.`);
	}

	/**
	 * Evaluates all 14 instrument classes for a client and returns grouped visibility lists.
	 */
	evaluateClientMatrix(
		profile: ClientComplianceProfile,
	): ClientInstrumentMatrixResult {
		const jurisdiction = getJurisdictionProfile(profile.countryCode, false);
		const policy = this.policyEngine.getPolicy(jurisdiction.code);
		const entitlements = ALL_INSTRUMENTS.map((cls) =>
			this.evaluateInstrument(cls, profile),
		);

		return {
			countryCode: jurisdiction.code,
			operationalMode: policy.operationalMode,
			eligibleInstruments: entitlements
				.filter((e) => e.visibility === "ELIGIBLE")
				.map((e) => e.instrumentClass),
			lockedInstruments: entitlements
				.filter((e) => e.visibility === "LOCKED_UPGRADE_REQUIRED")
				.map((e) => e.instrumentClass),
			hiddenInstruments: entitlements
				.filter((e) => e.visibility === "HIDDEN_PROHIBITED")
				.map((e) => e.instrumentClass),
			entitlements,
			engine_version: INSTRUMENT_COMPLIANCE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}
}

export const instrumentComplianceEngine = new InstrumentComplianceEngine();
