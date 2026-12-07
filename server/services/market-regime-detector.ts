/**
 * @file market-regime-detector.ts
 * @description Consolidated Strangler Facade over the Unified AI Regime Detection Engine (v3.0).
 *
 * Eliminates duplicate Redis caching, duplicate singleflight locks, duplicate NSE/F&O fetches,
 * and duplicate DB persistence by delegating directly to `aiRegimeDetectionEngine.detectCurrentRegime()`.
 * Preserves 100% backward compatibility for portfolio-rebalance-scheduler, portfolio-risk-guard,
 * and background-schedulers.
 */

import {
	aiRegimeDetectionEngine,
	AI_REGIME_ENGINE_VERSION,
	toUnifiedMarketRegime,
	type RegimeLabel,
	type UnifiedMarketRegime,
	type RegimeDataProvenance,
	type RegimeExplainability,
} from "./ai-regime-detection-engine";
import type { MacroRegimeClassification } from "./picks/macro-regime-classifier";
import { logger } from "../logger";

export type MarketRegime = UnifiedMarketRegime;

export interface RegimeResult {
	regime: MarketRegime;
	label: RegimeLabel;
	confidence: number;
	breadthScore: number;
	vixProxy: number;
	pctAbove50DMA: number;
	signals: string[];
	source: string;
	isSynthetic?: boolean;
	isDegraded?: boolean;
	engine_version?: string;
	macroQuadrant?: MacroRegimeClassification;
	dataProvenance?: RegimeDataProvenance;
	explainability?: RegimeExplainability;
	timestamp: string;
}

/**
 * Detects the active market regime by delegating to the Unified AI Regime Detection Engine (v3.0).
 *
 * @param forceRefresh - If true, bypasses L1/L2 caches in AIRegimeDetectionEngine
 * @returns Backward-compatible RegimeResult enriched with unified Macro Quadrant & GCR v1.0 provenance
 * @edgeCases Never throws; returns explicit degraded fallback if the underlying engine fails.
 */
export async function detectRegime(forceRefresh = false): Promise<RegimeResult> {
	const t0 = Date.now();
	const ts = new Date().toISOString();

	try {
		const ai = await aiRegimeDetectionEngine.detectCurrentRegime(forceRefresh);
		const isSynthetic = Boolean(ai.isSynthetic);

		if (!isSynthetic) {
			aiRegimeDetectionEngine.persistRegime(ai).catch((persistErr: Error) => {
				logger.warn("[MarketRegime] persistRegime failed (non-fatal)", {
					event: "REGIME_PERSIST_FAILED",
					user_id: "system",
					error: persistErr.message,
					latency_ms: Date.now() - t0,
					status: "warn",
				});
			});
		}

		return {
			regime: ai.marketRegime ?? toUnifiedMarketRegime(ai.regimeLabel),
			label: ai.regimeLabel,
			confidence: ai.confidence,
			breadthScore: ai.marketData.advanceDeclineRatio,
			vixProxy: ai.marketData.indiaVix,
			pctAbove50DMA: ai.marketData.pctAbove50DMA,
			signals: ai.signals.map((s) => `${s.name}: ${s.description}`),
			source: isSynthetic ? "synthetic_fallback" : "ai_regime_engine",
			isSynthetic,
			isDegraded: isSynthetic,
			engine_version: ai.engine_version || AI_REGIME_ENGINE_VERSION,
			macroQuadrant: ai.macroQuadrant,
			dataProvenance: ai.dataProvenance,
			explainability: ai.explainability,
			timestamp: ai.calculation_timestamp || ts,
		};
	} catch (err) {
		logger.warn("[MarketRegime] Unified engine failed, returning NEUTRAL fallback", {
			event: "REGIME_FALLBACK",
			user_id: "system",
			error: (err as Error).message,
			latency_ms: Date.now() - t0,
			status: "warning",
		});
		return {
			regime: "NEUTRAL",
			label: "sideways",
			confidence: 30,
			breadthScore: 1.0,
			vixProxy: 15,
			pctAbove50DMA: 50,
			signals: ["Fallback: insufficient data"],
			source: "fallback",
			isSynthetic: true,
			isDegraded: true,
			engine_version: AI_REGIME_ENGINE_VERSION,
			timestamp: ts,
		};
	}
}
