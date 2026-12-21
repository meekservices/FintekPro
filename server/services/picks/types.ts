import {
	PickCategory,
	PickStatus,
	ScoreBreakdown,
	DailyPickData,
	PickOfTheDayService,
} from "../pick-of-the-day-service";

export interface StrategyContext {
	today: string;
	regime: string | null;
	recentIds: Set<string>;
	/** Strict 7-day cooldown IDs used to prevent back-to-back repeats when 30d/live pool is saturated */
	recent7dIds?: Set<string>;
	service: PickOfTheDayService;
	/**
	 * Calibrated minimum quant score threshold from ScorerCalibrationService.
	 * If not provided, each strategy falls back to its own default.
	 */
	minThreshold?: number;
}

export interface IPickStrategy {
	category: PickCategory;
	generate(
		context: StrategyContext,
	): Promise<DailyPickData | DailyPickData[] | null>;
	score(instrument: any, enriched?: any): number | Promise<number>;
	getLivePrice(instrumentId: string, pick?: any): Promise<number | null>;
	getLiveQuote?(instrumentId: string, pick?: any): Promise<{ price: number; dayHigh?: number; dayLow?: number; keyMetricsPatch?: Record<string, any> } | null>;
	refresh?(pick: DailyPickData): Promise<number | null>;
}
