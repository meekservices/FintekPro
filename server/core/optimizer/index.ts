import Decimal from "decimal.js";
import { logger } from "../../logger";

export const OPTIMIZER_MATH_ENGINE_VERSION = "urcae-optimizer-math@2.0.0-DECIMAL";

export interface AssetInput {
	id: string;
	expectedReturn: number;
	volatility: number;
}

export interface AllocationOutput {
	asset_class: string;
	weight: number;
	engine_version?: string;
	calculation_timestamp?: string;
}

export class OptimizerMathEngine {
	private readonly MIN_VOLATILITY = new Decimal("0.01");

	/**
	 * Deterministic Mean-Variance tangent allocation heuristic using Decimal.js.
	 *
	 * Purpose : Allocate portfolio weights proportional to Sharpe ratio (`expectedReturn / volatility`).
	 * Inputs  : assets - AssetInput[], targetReturn - Target return floor
	 * Outputs : AllocationOutput[] with weights summing deterministically to 1.0
	 * Edge cases:
	 *   - Empty assets array → returns []
	 *   - Zero or negative Sharpe sum → falls back to equal-weight allocation
	 */
	public generateMeanVarianceAllocation(
		assets: AssetInput[],
		_targetReturn: number,
	): AllocationOutput[] {
		if (!assets.length) return [];

		const scores = assets.map((asset) => {
			const vol = Decimal.max(
				this.MIN_VOLATILITY,
				new Decimal(asset.volatility || 0),
			);
			const ret = Decimal.max(0, new Decimal(asset.expectedReturn || 0));
			return { id: asset.id, score: ret.dividedBy(vol) };
		});

		const totalSharpeBase = scores.reduce(
			(sum, item) => sum.plus(item.score),
			new Decimal(0),
		);

		if (totalSharpeBase.lte(0)) {
			const equal = new Decimal(1).dividedBy(assets.length);
			return this.normalizeDecimalWeights(
				assets.map((a) => ({ asset_class: a.id, weight: equal })),
			);
		}

		return this.normalizeDecimalWeights(
			scores.map((s) => ({
				asset_class: s.id,
				weight: s.score.dividedBy(totalSharpeBase),
			})),
		);
	}

	/**
	 * Deterministic Risk Parity allocation (`weight ∝ 1 / volatility`) using Decimal.js.
	 *
	 * Purpose : Equalize volatility contribution across asset classes.
	 * Inputs  : assets - AssetInput[]
	 * Outputs : AllocationOutput[] with weights summing deterministically to 1.0
	 * Edge cases: Empty assets array → returns []; zero volatility clamped to 0.01.
	 */
	public generateRiskParityAllocation(assets: AssetInput[]): AllocationOutput[] {
		if (!assets.length) return [];

		const invVols = assets.map((asset) => {
			const vol = Decimal.max(
				this.MIN_VOLATILITY,
				new Decimal(asset.volatility || 0),
			);
			return { id: asset.id, invVol: new Decimal(1).dividedBy(vol) };
		});

		const inverseVolSum = invVols.reduce(
			(sum, item) => sum.plus(item.invVol),
			new Decimal(0),
		);

		return this.normalizeDecimalWeights(
			invVols.map((item) => ({
				asset_class: item.id,
				weight: item.invVol.dividedBy(inverseVolSum),
			})),
		);
	}

	/**
	 * Black-Litterman fallback wrapper delegating to deterministic Mean-Variance optimization.
	 *
	 * Purpose : Provide graceful fallback when AI equilibrium views are unavailable.
	 * Inputs  : assets - AssetInput[], targetReturn - Target return
	 * Outputs : AllocationOutput[]
	 * Edge cases: Emits structured warning log.
	 */
	public attemptBlackLittermanOptimization(
		assets: AssetInput[],
		targetReturn: number,
	): AllocationOutput[] {
		logger.warn(
			"[URCAE] Black-Litterman fallback to deterministic Mean-Variance",
			{
				event: "OPTIMIZER_BL_FALLBACK",
				engine_version: OPTIMIZER_MATH_ENGINE_VERSION,
				assetCount: assets.length,
				status: "fallback",
			},
		);
		return this.generateMeanVarianceAllocation(assets, targetReturn);
	}

	private normalizeDecimalWeights(
		allocations: Array<{ asset_class: string; weight: Decimal }>,
	): AllocationOutput[] {
		const timestamp = new Date().toISOString();
		const totalWeight = allocations.reduce(
			(sum, a) => sum.plus(a.weight),
			new Decimal(0),
		);
		if (totalWeight.lte(0)) return [];

		const rounded = allocations.map((a) => ({
			asset_class: a.asset_class,
			weight: a.weight
				.dividedBy(totalWeight)
				.toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN),
		}));

		// Absorb rounding residual into the largest weight so sum === 1.0000 exactly
		const sumRounded = rounded.reduce(
			(s, a) => s.plus(a.weight),
			new Decimal(0),
		);
		const residual = new Decimal(1).minus(sumRounded);
		if (!residual.isZero() && rounded.length > 0) {
			let maxIdx = 0;
			for (let i = 1; i < rounded.length; i++) {
				if (rounded[i].weight.gt(rounded[maxIdx].weight)) {
					maxIdx = i;
				}
			}
			rounded[maxIdx].weight = rounded[maxIdx].weight.plus(residual);
		}

		return rounded.map((a) => ({
			asset_class: a.asset_class,
			weight: a.weight.toNumber(),
			engine_version: OPTIMIZER_MATH_ENGINE_VERSION,
			calculation_timestamp: timestamp,
		}));
	}
}

export const optimizerEngine = new OptimizerMathEngine();
