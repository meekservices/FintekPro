import crypto from "crypto";
import { describe, expect, it } from "vitest";
import {
	canonicalMarketQuoteKey,
	classifyHoldingBucket,
	deduplicateBridgedHoldings,
	lookupStatic31Jan2018Fmv,
	maskAccountReference,
	type BridgedClientHolding,
} from "../services/taxlegal-consent-bridge-service";
import { verifyTaxLegalBridgeSignature } from "../core/taxlegal-consent-bridge-engine";

describe("TaxLegal Holdings Bridge helpers", () => {
	it("classifies Domestic Equity, Mutual Funds, Foreign Equity, and Other accurately", () => {
		expect(
			classifyHoldingBucket({
				assetType: "equity",
				isin: "INE002A01018",
				currency: "INR",
				dataSource: "cdsl",
			}),
		).toBe("DOMESTIC_EQUITY");

		expect(
			classifyHoldingBucket({
				assetType: "mutual_fund",
				isin: "INF879O01027",
				currency: "INR",
				dataSource: "cams",
			}),
		).toBe("MUTUAL_FUND");

		expect(
			classifyHoldingBucket({
				assetType: "equity",
				isin: "US0378331005",
				currency: "USD",
				exchangeMic: "XNAS",
				dataSource: "alpaca",
			}),
		).toBe("FOREIGN_EQUITY");

		expect(
			classifyHoldingBucket({
				assetType: "equity",
				isin: "GB0002875804",
				currency: "INR",
				dataSource: "manual",
			}),
		).toBe("FOREIGN_EQUITY");

		expect(
			classifyHoldingBucket({
				assetType: "government_scheme",
				isin: null,
				currency: "INR",
				dataSource: "epf",
			}),
		).toBe("OTHER");
	});

	it("masks folio and demat numbers leaving only trailing 4 chars", () => {
		expect(maskAccountReference("1234567890123456")).toBe("****3456");
		expect(maskAccountReference("1234")).toBe("****");
		expect(maskAccountReference("   ")).toBeNull();
		expect(maskAccountReference(null)).toBeNull();
	});

	it("deduplicates holdings across snapshots and drops closed zero positions", () => {
		const base: BridgedClientHolding = {
			id: "1",
			symbol: "PPFCF",
			isin: "INF879O01027",
			assetName: "Parag Parikh Flexi Cap Fund",
			assetType: "mutual_fund",
			assetClass: "equity",
			bucket: "MUTUAL_FUND",
			units: 100,
			avgPriceNative: 55,
			currentPriceNative: 85,
			investedValueNative: 5500,
			marketValueNative: 8500,
			currency: "INR",
			exchangeMic: null,
			isAdr: false,
			holdingDate: "2026-12-28",
			navDate: "2026-12-27",
			dataSource: "mfcentral",
			maskedAccountRef: "****1122",
		};
		const olderDup: BridgedClientHolding = { ...base, id: "2", holdingDate: "2026-12-01", units: 90 };
		const otherFolio: BridgedClientHolding = { ...base, id: "3", maskedAccountRef: "****9988" };
		const closed: BridgedClientHolding = {
			...base,
			id: "4",
			isin: "INF000000000",
			units: 0,
			marketValueNative: 0,
		};

		const result = deduplicateBridgedHoldings([base, olderDup, otherFolio, closed]);
		expect(result.map((r) => r.id)).toEqual(["1", "3"]);
	});

	it("verifies HMAC-SHA256 bridge signatures and rejects tampered payloads", () => {
		const secret = "test-bridge-secret-1234567890";
		const ts = String(Math.floor(Date.now() / 1000));
		const body = JSON.stringify({
			pan: "ABCDE1234F",
			practitionerId: "ca-1",
			clientConsented: true,
		});
		const sig = crypto
			.createHmac("sha256", secret)
			.update(`${ts}.${body}`)
			.digest("hex");

		expect(verifyTaxLegalBridgeSignature(ts, sig, body, secret)).toBe(true);
		expect(verifyTaxLegalBridgeSignature(ts, sig, `${body} `, secret)).toBe(false);
		expect(verifyTaxLegalBridgeSignature(ts, "deadbeef", body, secret)).toBe(false);
	});

	it("resolves statutory 31-Jan-2018 FMV references and canonical market quote keys", () => {
		expect(canonicalMarketQuoteKey({ isin: "ine002a01018", symbol: "RELIANCE" })).toBe("INE002A01018");
		expect(canonicalMarketQuoteKey({ symbol: "aapl" })).toBe("AAPL");

		const rel = lookupStatic31Jan2018Fmv("INE002A01018", "RELIANCE");
		expect(rel?.fmvDate).toBe("2018-01-31");
		expect(rel?.fmv31Jan2018Inr).toBeGreaterThan(900);

		const tcs = lookupStatic31Jan2018Fmv(null, "TCS.NS");
		expect(tcs?.fmv31Jan2018Inr).toBe(3150);

		expect(lookupStatic31Jan2018Fmv("INE999Z99999", "UNKNOWN")).toBeNull();
	});
});
