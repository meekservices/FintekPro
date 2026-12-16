import { describe, it, expect } from "vitest";
import {
	validateBalancedJournal,
	LEDGER_ENGINE_VERSION,
} from "../services/ledger/double-entry-ledger-service";

describe("Double-Entry Ledger Journal Validation (IBOR / ABOR)", () => {
	it("accepts a balanced multi-leg trade settlement journal with fees and tax", () => {
		const result = validateBalancedJournal([
			{ accountId: "acct-client-cash", direction: "CREDIT", amount: "10025.50", currency: "INR" },
			{ accountId: "acct-clearing-house", direction: "DEBIT", amount: "10000.00", currency: "INR" },
			{ accountId: "acct-brokerage-rev", direction: "DEBIT", amount: "20.00", currency: "INR" },
			{ accountId: "acct-gst-payable", direction: "DEBIT", amount: "5.50", currency: "INR" },
		]);

		expect(result.valid).toBe(true);
		expect(result.engine_version).toBe(LEDGER_ENGINE_VERSION);
		expect(result.totalsByCurrency.INR).toEqual({
			debits: "10025.50000000",
			credits: "10025.50000000",
		});
	});

	it("rejects an unbalanced journal (even by 0.00000001)", () => {
		expect(() =>
			validateBalancedJournal([
				{ accountId: "acct-a", direction: "DEBIT", amount: "100.00000001", currency: "USD" },
				{ accountId: "acct-b", direction: "CREDIT", amount: "100.00000000", currency: "USD" },
			]),
		).toThrow(/LEDGER_UNBALANCED_JOURNAL/);
	});

	it("enforces per-currency balance in multi-currency FX journals", () => {
		const balancedFx = validateBalancedJournal([
			{ accountId: "acct-inr-cash", direction: "CREDIT", amount: "84250.00", currency: "INR" },
			{ accountId: "acct-fx-bridge-inr", direction: "DEBIT", amount: "84250.00", currency: "INR" },
			{
				accountId: "acct-fx-bridge-usd",
				direction: "CREDIT",
				amount: "1000.00",
				currency: "USD",
				baseCurrency: "INR",
				fxRateToBase: "84.25",
			},
			{
				accountId: "acct-usd-cash",
				direction: "DEBIT",
				amount: "1000.00",
				currency: "USD",
				baseCurrency: "INR",
				fxRateToBase: "84.25",
			},
		]);

		expect(balancedFx.totalsByCurrency.INR.debits).toBe("84250.00000000");
		expect(balancedFx.totalsByCurrency.USD.debits).toBe("1000.00000000");
		expect(balancedFx.legs[3].baseAmount).toBe("84250.00000000");
	});

	it("rejects journals with fewer than 2 legs or non-positive amounts", () => {
		expect(() =>
			validateBalancedJournal([
				{ accountId: "acct-a", direction: "DEBIT", amount: "100", currency: "INR" },
			]),
		).toThrow(/LEDGER_INVALID_JOURNAL/);

		expect(() =>
			validateBalancedJournal([
				{ accountId: "acct-a", direction: "DEBIT", amount: "0", currency: "INR" },
				{ accountId: "acct-b", direction: "CREDIT", amount: "0", currency: "INR" },
			]),
		).toThrow(/LEDGER_NON_POSITIVE_AMOUNT/);
	});
});
