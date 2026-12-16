import Decimal from "decimal.js";
import type { TaxEstimationContext } from "../../core/types";
export type { TaxEstimationContext };

export const TAX_ESTIMATION_ENGINE_VERSION = "tax-estimation-fa2025@2.0.0-DECIMAL";

export interface TaxImpactReport {
	total_projected_liability: number;
	long_term_gains: number;
	short_term_gains: number;
	harvested_losses: number;
	net_tax_impact_score: number; // 0-100 severity indicator
	taxable_ltcg_after_exemption: number;
	health_and_education_cess: number;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: {
		trade_count: number;
		sell_count: number;
		stcg_rate_sec_111a: number;
		ltcg_rate_sec_112a: number;
		ltcg_annual_exemption_inr: number;
		cess_rate: number;
	};
	formula_applied: string;
	intermediate_steps: string[];
}

export class TaxEstimationEngine {
	// Statutory Indian Equity Capital Gains Rates (Finance Act 2024 / 2025, effective 23 Jul 2024)
	private readonly STCG_RATE = new Decimal("0.20"); // Section 111A: 20%
	private readonly LTCG_RATE = new Decimal("0.125"); // Section 112A: 12.5%
	private readonly LTCG_ANNUAL_EXEMPTION = new Decimal("125000"); // ₹1,25,000 Section 112A exemption
	private readonly CESS_RATE = new Decimal("0.04"); // 4% Health & Education Cess

	/**
	 * Deterministic Tax-Aware Rebalancing computation using arbitrary-precision Decimal arithmetic.
	 *
	 * Purpose : Models statutory Indian equity capital gains liability (Sec 111A / 112A + 4% cess)
	 *           for pending SELL rebalance trades with full explainability.
	 * Inputs  : actions - Array of TaxEstimationContext items
	 * Outputs : TaxImpactReport with engine_version, calculation_timestamp, and intermediate_steps
	 * Edge cases:
	 *   - Empty actions array → zero liability, severity score 10
	 *   - Harvested losses offset STCG first, then LTCG; Sec 112A ₹1.25L exemption applies to net LTCG
	 */
	public estimateRebalanceImpact(
		actions: TaxEstimationContext[],
	): TaxImpactReport {
		let ltcg = new Decimal(0);
		let stcg = new Decimal(0);
		let losses = new Decimal(0);
		let sellCount = 0;

		for (const trade of actions) {
			if (trade.action === "SELL") {
				sellCount++;
				const gain = new Decimal(trade.estimated_gain_val || 0);
				if (gain.isNegative()) {
					losses = losses.plus(gain.abs());
				} else if (trade.is_long_term) {
					ltcg = ltcg.plus(gain);
				} else {
					stcg = stcg.plus(gain);
				}
			}
		}

		// Set-off order: Harvested losses offset higher-taxed STCG first, then LTCG
		const effectiveStcg = Decimal.max(0, stcg.minus(losses));
		const remainingLosses = Decimal.max(0, losses.minus(stcg));
		const netLtcgAfterLosses = Decimal.max(0, ltcg.minus(remainingLosses));
		const taxableLtcg = Decimal.max(
			0,
			netLtcgAfterLosses.minus(this.LTCG_ANNUAL_EXEMPTION),
		);

		const stcgTax = effectiveStcg.times(this.STCG_RATE);
		const ltcgTax = taxableLtcg.times(this.LTCG_RATE);
		const baseTax = stcgTax.plus(ltcgTax);
		const cess = baseTax.times(this.CESS_RATE);
		const projectedTax = baseTax
			.plus(cess)
			.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);

		const projectedTaxNum = projectedTax.toNumber();
		const severityScore =
			projectedTaxNum > 10000 ? 80 : projectedTaxNum > 1000 ? 40 : 10;

		const intermediateSteps = [
			`Gross SELL gains: STCG=₹${stcg.toFixed(2)}, LTCG=₹${ltcg.toFixed(2)}, HarvestedLosses=₹${losses.toFixed(2)}`,
			`Post-loss set-off: EffectiveSTCG=₹${effectiveStcg.toFixed(2)}, NetLTCG=₹${netLtcgAfterLosses.toFixed(2)}`,
			`Sec 112A ₹1,25,000 exemption applied: TaxableLTCG=₹${taxableLtcg.toFixed(2)}`,
			`Base Tax: STCG(20%)=₹${stcgTax.toFixed(2)} + LTCG(12.5%)=₹${ltcgTax.toFixed(2)} = ₹${baseTax.toFixed(2)}`,
			`Health & Education Cess (4%): ₹${cess.toFixed(2)} → Total Liability=₹${projectedTax.toFixed(2)}`,
		];

		return {
			total_projected_liability: projectedTaxNum,
			long_term_gains: ltcg.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber(),
			short_term_gains: stcg.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber(),
			harvested_losses: losses.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber(),
			taxable_ltcg_after_exemption: taxableLtcg
				.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN)
				.toNumber(),
			health_and_education_cess: cess
				.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN)
				.toNumber(),
			net_tax_impact_score: severityScore,
			engine_version: TAX_ESTIMATION_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
			inputs_used: {
				trade_count: actions.length,
				sell_count: sellCount,
				stcg_rate_sec_111a: this.STCG_RATE.toNumber(),
				ltcg_rate_sec_112a: this.LTCG_RATE.toNumber(),
				ltcg_annual_exemption_inr: this.LTCG_ANNUAL_EXEMPTION.toNumber(),
				cess_rate: this.CESS_RATE.toNumber(),
			},
			formula_applied:
				"TotalTax = (max(0, STCG - Losses) * 0.20 + max(0, max(0, LTCG - max(0, Losses - STCG)) - 125000) * 0.125) * 1.04",
			intermediate_steps: intermediateSteps,
		};
	}
}

export const taxEstimationEngine = new TaxEstimationEngine();
