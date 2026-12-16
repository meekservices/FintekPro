import { describe, it, expect } from "vitest";
import {
	InstrumentComplianceEngine,
	INSTRUMENT_COMPLIANCE_VERSION,
} from "../core/governance/instrument-compliance-engine";
import { CountryPolicyEngine } from "../core/governance/country-policy-engine";

describe("Instrument-Wise Compliance & Client Exposure Engine", () => {
	it("hides US ETFs for EU/UK retail (PRIIPs KID) while allowing UCITS ETFs", () => {
		const engine = new InstrumentComplianceEngine();

		const euRetail = engine.evaluateClientMatrix({
			countryCode: "EU",
			residencyStatus: "foreign_national",
			classification: "retail",
			riskProfile: "moderate",
			kycVerified: true,
		});

		expect(euRetail.engine_version).toBe(INSTRUMENT_COMPLIANCE_VERSION);
		expect(euRetail.hiddenInstruments).toContain("US_ETFS");
		expect(euRetail.eligibleInstruments).toContain("UCITS_ETFS");

		// Professional EU client CAN access US ETFs
		const euPro = engine.evaluateInstrument("US_ETFS", {
			countryCode: "EU",
			residencyStatus: "foreign_national",
			classification: "professional",
			riskProfile: "aggressive",
			kycVerified: true,
		});
		expect(euPro.visibility).toBe("ELIGIBLE");
	});

	it("hides offshore CFDs/crypto and GIFT Inbound Specified Funds for Resident Indians", () => {
		const engine = new InstrumentComplianceEngine();

		const resIndian = engine.evaluateClientMatrix({
			countryCode: "IN",
			residencyStatus: "resident_indian",
			classification: "retail",
			riskProfile: "conservative",
			kycVerified: true,
		});

		expect(resIndian.hiddenInstruments).toContain("OFFSHORE_CFD_MARGIN_CRYPTO");
		expect(resIndian.hiddenInstruments).toContain("GIFT_INBOUND_SPECIFIED_FUND");
		expect(resIndian.eligibleInstruments).toContain("GIFT_OUTBOUND_GLOBAL_FEEDER");
		expect(resIndian.lockedInstruments).toContain("IN_AIF");
		expect(resIndian.lockedInstruments).toContain("IN_PMS");
		expect(resIndian.lockedInstruments).toContain("IN_FNO_DERIVATIVES");
	});

	it("gates Indian MFs for US residents (PFIC/FATCA) and enables GIFT Inbound for accredited NRIs", () => {
		const engine = new InstrumentComplianceEngine();

		const usNri = engine.evaluateClientMatrix({
			countryCode: "US",
			residencyStatus: "nri",
			classification: "accredited",
			riskProfile: "aggressive",
			kycVerified: true,
			fatcaCrsSigned: true,
		});

		expect(usNri.lockedInstruments).toContain("IN_MUTUAL_FUNDS");
		expect(usNri.eligibleInstruments).toContain("GIFT_INBOUND_SPECIFIED_FUND");
		expect(usNri.hiddenInstruments).toContain("GIFT_OUTBOUND_GLOBAL_FEEDER");
	});

	it("filters out conventional interest-bearing bonds under UAE Sharia-compliant mode", () => {
		const engine = new InstrumentComplianceEngine();

		const uaeSharia = engine.evaluateClientMatrix({
			countryCode: "AE",
			residencyStatus: "foreign_national",
			classification: "retail",
			riskProfile: "moderate",
			kycVerified: true,
			shariaOnly: true,
		});

		expect(uaeSharia.hiddenInstruments).toContain("GLOBAL_BONDS");
		expect(uaeSharia.hiddenInstruments).toContain("IN_BONDS_GSEC");
		expect(uaeSharia.hiddenInstruments).toContain("IN_FNO_DERIVATIVES");
		expect(uaeSharia.eligibleInstruments).toContain("US_EQUITIES");
	});

	it("disables execution automatically when a country kill-switch degrades to ADVISORY_ONLY", () => {
		const policyEngine = new CountryPolicyEngine();
		policyEngine.setOperationalMode("SG", "ADVISORY_ONLY");
		const engine = new InstrumentComplianceEngine(policyEngine);

		const sgEquity = engine.evaluateInstrument("US_EQUITIES", {
			countryCode: "SG",
			residencyStatus: "foreign_national",
			classification: "retail",
			riskProfile: "moderate",
			kycVerified: true,
		});

		expect(sgEquity.canView).toBe(true);
		expect(sgEquity.canRecommendViaAi).toBe(true);
		expect(sgEquity.canExecute).toBe(false);
		expect(sgEquity.reasonCode).toBe("COUNTRY_ADVISORY_ONLY");
	});
});
