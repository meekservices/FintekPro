/**
 * Corporate Actions Adjustment Worker
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0
 * Purpose: Applies backward split, bonus, and corporate action adjustments to historical prices
 * in `golden_prices`, ensuring return continuity, accurate backtesting, and quantitative integrity.
 *
 * All price adjustments are immutably logged in `price_adjustments` for SEBI regulatory compliance.
 */

import { pool } from "../../db";
import { logger } from "../../logger";
import { withDistributedLock } from "../../utils/distributed-lock";
import { goldenPricingEngine } from "./GoldenPricingEngine";

export interface PendingCorporateAction {
	id: number;
	isin: string;
	symbol?: string;
	actionType: "SPLIT" | "BONUS" | "DIVIDEND" | "RIGHTS" | "MERGER" | string;
	exDate: string;
	ratio?: string;
	adjustmentFactor?: number;
	dividendAmount?: number;
	isAppliedToGoldenPrices: boolean;
}

export interface AdjustmentResult {
	actionId: number;
	isin: string;
	actionType: string;
	exDate: string;
	adjustmentFactor: number;
	rowsAdjusted: number;
	durationMs: number;
	success: boolean;
	error?: string;
}

function msUntilNextIstClock(hourIst: number, minuteIst: number): number {
	const nowMs = Date.now();
	const istOffsetMs = 5.5 * 60 * 60 * 1000;
	const istNow = new Date(nowMs + istOffsetMs);
	const targetIst = new Date(
		Date.UTC(
			istNow.getUTCFullYear(),
			istNow.getUTCMonth(),
			istNow.getUTCDate(),
			hourIst,
			minuteIst,
			0,
			0,
		),
	);
	let delta = targetIst.getTime() - istOffsetMs - nowMs;
	if (delta <= 0) {
		delta += 24 * 60 * 60 * 1000;
	}
	return delta;
}

export class CorporateActionsAdjustmentWorker {
	private timeoutHandle: NodeJS.Timeout | null = null;
	private intervalHandle: NodeJS.Timeout | null = null;
	private isProcessing: boolean = false;

	/**
	 * Computes the canonical price adjustment factor (F) according to NSE/SEBI standards.
	 * Historical Price_adj = Price_orig * F
	 * Historical Volume_adj = Volume_orig / F
	 */
	public calculateAdjustmentFactor(
		actionType: string,
		ratioStr?: string | null,
		explicitFactor?: number | string | null,
		dividendAmount?: number | string | null,
		cumPrice?: number | null,
	): number {
		const type = (actionType || "").toUpperCase();
		const expNum = explicitFactor != null ? Number(explicitFactor) : NaN;
		// Allow explicit factor override EXCEPT when DIVIDEND/RIGHTS stored default 1.0 and cumPrice is supplied
		if (
			Number.isFinite(expNum) &&
			expNum > 0 &&
			expNum <= 100 &&
			!(
				(type === "DIVIDEND" || type === "RIGHTS") &&
				expNum === 1 &&
				dividendAmount &&
				Number(dividendAmount) > 0 &&
				cumPrice &&
				cumPrice > 0
			)
		) {
			return expNum;
		}

		// Parse ratio e.g. "1:2", "2:1", "10:1", "1:10"
		let num = 0;
		let den = 0;
		if (ratioStr && ratioStr.includes(":")) {
			const parts = ratioStr.split(":").map((p) => parseFloat(p.trim()));
			if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1]) && parts[0] > 0 && parts[1] > 0) {
				num = parts[0];
				den = parts[1];
			}
		}

		if (type === "REVERSE_SPLIT" || type === "CONSOLIDATION") {
			if (num <= 0 || den <= 0 || num === den) return 1.0;
			// Reverse split consolidates multiple shares into fewer shares -> price multiplies (factor > 1.0)
			const larger = Math.max(num, den);
			const smaller = Math.min(num, den);
			return Math.round((larger / smaller) * 100000000) / 100000000;
		}

		if (type === "SPLIT") {
			if (num <= 0 || den <= 0) return 1.0;
			if (num > den) {
				// e.g. "10:1" or FV "10:2" -> Factor = den / num
				return Math.round((den / num) * 100000000) / 100000000;
			}
			if (den > num) {
				// e.g. "1:2" -> Factor = num / den
				return Math.round((num / den) * 100000000) / 100000000;
			}
			return 1.0;
		}

		if (type === "BONUS") {
			if (num <= 0 || den <= 0) {
				return 1.0;
			}
			const bonusShares = num;
			const existingShares = den;
			const factor = existingShares / (bonusShares + existingShares);
			return Math.round(factor * 100000000) / 100000000;
		}

		if (type === "RIGHTS" && num > 0 && den > 0 && dividendAmount && Number(dividendAmount) > 0 && cumPrice && cumPrice > 0) {
			const rightsPrice = Number(dividendAmount);
			if (rightsPrice < cumPrice) {
				// Theoretical Ex-Rights Price (TERP): (existing * cumPrice + rights * rightsPrice) / (existing + rights)
				const terp = (den * cumPrice + num * rightsPrice) / (den + num);
				const factor = terp / cumPrice;
				return Math.round(factor * 100000000) / 100000000;
			}
		}

		if (type === "DIVIDEND" && dividendAmount && Number(dividendAmount) > 0 && cumPrice && cumPrice > 0) {
			const div = Number(dividendAmount);
			// NSE/SEBI standard: only extraordinary dividends (>= 2% of cum-date closing price) adjust historical series
			if (div < cumPrice && div / cumPrice >= 0.02) {
				const factor = (cumPrice - div) / cumPrice;
				return Math.round(factor * 100000000) / 100000000;
			}
		}

		return 1.0;
	}

	/**
	 * Queries and applies all pending corporate actions whose exDate <= CURRENT_DATE.
	 */
	public async processPendingCorporateActions(): Promise<AdjustmentResult[]> {
		if (this.isProcessing) {
			logger.warn("[CorpActionsWorker] Corporate action processing in progress, skipping run", {
				event: "CORP_ACTIONS_SKIP_CONCURRENT",
			});
			return [];
		}

		this.isProcessing = true;
		const results: AdjustmentResult[] = [];

		try {
			// 1. Fetch unapplied corporate actions whose ex_date has arrived
			const selectQuery = `
				SELECT id, isin, symbol, action_type, ex_date, ratio, adjustment_factor, dividend_amount, is_applied_to_golden_prices
				FROM corporate_actions
				WHERE is_applied_to_golden_prices = false
				  AND ex_date <= CURRENT_DATE
				ORDER BY ex_date ASC, id ASC
			`;
			const res = await pool.query(selectQuery);
			const pendingActions: PendingCorporateAction[] = res.rows.map((r) => ({
				id: r.id,
				isin: r.isin,
				symbol: r.symbol,
				actionType: r.action_type,
				exDate: r.ex_date instanceof Date ? r.ex_date.toISOString().slice(0, 10) : String(r.ex_date),
				ratio: r.ratio,
				adjustmentFactor: r.adjustment_factor ? Number(r.adjustment_factor) : undefined,
				dividendAmount: r.dividend_amount ? Number(r.dividend_amount) : undefined,
				isAppliedToGoldenPrices: r.is_applied_to_golden_prices,
			}));

			if (pendingActions.length === 0) {
				return [];
			}

			logger.info(`[CorpActionsWorker] Found ${pendingActions.length} pending corporate action(s) to process`, {
				event: "CORP_ACTIONS_PROCESSING_STARTED",
				count: pendingActions.length,
			});

			for (const action of pendingActions) {
				const singleRes = await this.applySingleCorporateAction(action);
				results.push(singleRes);
			}
		} catch (err: any) {
			logger.error("[CorpActionsWorker] Error querying pending corporate actions", {
				event: "CORP_ACTIONS_QUERY_ERROR",
				error: err?.message,
			});
		} finally {
			this.isProcessing = false;
		}

		return results;
	}

	/**
	 * Applies a single corporate action within an atomic transaction.
	 */
	public async applySingleCorporateAction(action: PendingCorporateAction): Promise<AdjustmentResult> {
		const startTime = Date.now();
		const client = await pool.connect();

		try {
			// Look up the cum-date closing price strictly prior to ex_date (required for extraordinary dividend & TERP rights factor)
			const upperActionType = (action.actionType || "").toUpperCase();
			let cumPrice: number | null = null;
			if (
				(upperActionType === "DIVIDEND" || upperActionType === "RIGHTS") &&
				action.dividendAmount &&
				Number(action.dividendAmount) > 0
			) {
				const cumRes = await client.query(
					`SELECT price FROM golden_prices
					 WHERE isin = $1 AND price_date < $2::date
					 ORDER BY price_date DESC
					 LIMIT 1`,
					[action.isin, action.exDate],
				);
				const rawCum = cumRes.rows[0]?.price;
				if (rawCum != null && Number.isFinite(Number(rawCum)) && Number(rawCum) > 0) {
					cumPrice = Number(rawCum);
				}
			}

			// Calculate factor
			const factor = this.calculateAdjustmentFactor(
				action.actionType,
				action.ratio,
				action.adjustmentFactor,
				action.dividendAmount,
				cumPrice,
			);

			if (factor <= 0 || factor > 100 || factor === 1.0) {
				const autoSkippable =
					factor === 1.0 &&
					(upperActionType === "DIVIDEND" || upperActionType === "BUYBACK" || upperActionType === "OTHER");

				if (autoSkippable) {
					logger.info(`[CorpActionsWorker] Unscaled non-dilution action ${upperActionType} (${factor}) for #${action.id}, marking applied`, {
						actionId: action.id,
						isin: action.isin,
						factor,
					});
					await client.query(
						`UPDATE corporate_actions SET is_applied_to_golden_prices = true, updated_at = NOW() WHERE id = $1`,
						[action.id],
					);
				} else {
					logger.warn(`[CorpActionsWorker] ${upperActionType} action #${action.id} (${action.isin}) has pending/unparsed factor=${factor}; leaving unapplied & quarantining for Maker-Checker review`, {
						actionId: action.id,
						isin: action.isin,
						actionType: upperActionType,
						factor,
					});
					try {
						await client.query(
							`INSERT INTO corporate_actions_quarantine (
								symbol, isin, action_type, ex_date, purpose, reason, source, status, created_at, updated_at
							 ) VALUES ($1, $2, $3, $4::date, $5, $6, 'adjustment_worker', 'quarantined', NOW(), NOW())
							 ON CONFLICT (symbol, ex_date, action_type) DO UPDATE SET
								isin = COALESCE(EXCLUDED.isin, corporate_actions_quarantine.isin),
								reason = EXCLUDED.reason,
								updated_at = NOW()`,
							[
								action.symbol || action.isin,
								action.isin,
								upperActionType,
								action.exDate,
								`${upperActionType} awaiting explicit Maker-Checker factor/COA ratio`,
								factor === 1.0 ? "missing_ratio_or_terms" : "out_of_bounds_factor",
							],
						);
					} catch {
						// Non-fatal in minimal test schemas
					}
				}

				return {
					actionId: action.id,
					isin: action.isin,
					actionType: action.actionType,
					exDate: action.exDate,
					adjustmentFactor: factor,
					rowsAdjusted: 0,
					durationMs: Date.now() - startTime,
					success: true,
				};
			}

			await client.query("BEGIN");

			// 1. Fetch historical prices strictly prior to ex_date
			const priceRes = await client.query(
				`SELECT id, isin, price_date, price, open_price, high_price, low_price, volume
				 FROM golden_prices
				 WHERE isin = $1 AND price_date < $2::date
				 ORDER BY price_date ASC
				 FOR UPDATE`,
				[action.isin, action.exDate],
			);

			let rowsAdjusted = 0;

			for (const row of priceRes.rows) {
				const origPrice = Number(row.price);
				const adjPrice = Math.round(origPrice * factor * 1000000) / 1000000;
				const adjOpen = row.open_price ? Math.round(Number(row.open_price) * factor * 1000000) / 1000000 : null;
				const adjHigh = row.high_price ? Math.round(Number(row.high_price) * factor * 1000000) / 1000000 : null;
				const adjLow = row.low_price ? Math.round(Number(row.low_price) * factor * 1000000) / 1000000 : null;
				const adjVol = row.volume ? Math.round(Number(row.volume) / factor) : null;
				const priceDateStr = row.price_date instanceof Date ? row.price_date.toISOString().slice(0, 10) : String(row.price_date);

				// Log adjustment in audit trail table (idempotent under unique constraint uq_price_adj_ca_isin_date)
				await client.query(
					`INSERT INTO price_adjustments (
						corporate_action_id, isin, price_date, original_price, adjusted_price, adjustment_factor, applied_at
					 ) VALUES ($1, $2, $3, $4, $5, $6, NOW())
					 ON CONFLICT (corporate_action_id, isin, price_date) DO NOTHING`,
					[action.id, action.isin, priceDateStr, origPrice, adjPrice, factor],
				);

				// Update golden_prices table while preserving immutable unadjusted raw OHLCV & cumulative multiplier
				await client.query(
					`UPDATE golden_prices
					 SET raw_price = COALESCE(raw_price, price),
					     raw_open = COALESCE(raw_open, open_price),
					     raw_high = COALESCE(raw_high, high_price),
					     raw_low = COALESCE(raw_low, low_price),
					     raw_volume = COALESCE(raw_volume, volume),
					     cumulative_adj_factor = ROUND((COALESCE(cumulative_adj_factor, 1.0) * $6)::numeric, 8),
					     price = $1,
					     open_price = $2,
					     high_price = $3,
					     low_price = $4,
					     volume = $5,
					     updated_at = NOW()
					 WHERE id = $7`,
					[adjPrice, adjOpen, adjHigh, adjLow, adjVol, factor, row.id],
				);

				rowsAdjusted++;
			}

			// 1b. Preserve raw OHLCV and compute adj_close in historical_market_prices (inside SAVEPOINT)
			await client.query("SAVEPOINT sp_hmp_adjust");
			try {
				await client.query(
					`UPDATE historical_market_prices
					 SET raw_open = COALESCE(raw_open, open),
					     raw_high = COALESCE(raw_high, high),
					     raw_low = COALESCE(raw_low, low),
					     raw_close = COALESCE(raw_close, close),
					     raw_volume = COALESCE(raw_volume, volume),
					     cumulative_adj_factor = ROUND((COALESCE(cumulative_adj_factor, 1.0) * $1)::numeric, 8),
					     adj_close = ROUND((COALESCE(adj_close, close) * $1)::numeric, 4),
					     close = ROUND((close * $1)::numeric, 4),
					     is_corporate_action_adjusted = true
					 WHERE isin = $2 AND price_date < $3::date`,
					[factor, action.isin, action.exDate],
				);
				await client.query("RELEASE SAVEPOINT sp_hmp_adjust");
			} catch {
				await client.query("ROLLBACK TO SAVEPOINT sp_hmp_adjust");
			}

			// 1c. Preserve raw OHLCV and scale screener_price_history (inside SAVEPOINT)
			if (action.symbol) {
				await client.query("SAVEPOINT sp_sph_adjust");
				try {
					await client.query(
						`UPDATE screener_price_history
						 SET raw_open = COALESCE(raw_open, open),
						     raw_high = COALESCE(raw_high, high),
						     raw_low = COALESCE(raw_low, low),
						     raw_close = COALESCE(raw_close, close),
						     raw_volume = COALESCE(raw_volume, volume),
						     cumulative_adj_factor = ROUND((COALESCE(cumulative_adj_factor, 1.0) * $1)::numeric, 8),
						     open = ROUND((open * $1)::numeric, 2),
						     high = ROUND((high * $1)::numeric, 2),
						     low = ROUND((low * $1)::numeric, 2),
						     close = ROUND((close * $1)::numeric, 2),
						     adj_close = ROUND((COALESCE(adj_close, close) * $1)::numeric, 2),
						     volume = CASE WHEN volume IS NOT NULL THEN ROUND((volume / $1)::numeric, 0) ELSE NULL END
						 WHERE UPPER(symbol) = UPPER($2) AND date < $3::date`,
						[factor, action.symbol, action.exDate],
					);
					await client.query("RELEASE SAVEPOINT sp_sph_adjust");
				} catch {
					await client.query("ROLLBACK TO SAVEPOINT sp_sph_adjust");
				}

				// Mark screener_derived_metrics for this symbol for incremental recompute
				await client.query("SAVEPOINT sp_sdm_stale");
				try {
					await client.query(
						`UPDATE screener_derived_metrics SET last_calculated = NULL WHERE UPPER(symbol) = UPPER($1)`,
						[action.symbol],
					);
					await client.query("RELEASE SAVEPOINT sp_sdm_stale");
				} catch {
					await client.query("ROLLBACK TO SAVEPOINT sp_sdm_stale");
				}
			}

			// 1d. Recompute log returns in asset_returns_history for this ISIN from adjusted golden_prices
			await client.query("SAVEPOINT sp_arh_recompute");
			try {
				await client.query(
					`INSERT INTO asset_returns_history (isin, symbol, asset_class, return_date, daily_return, price, previous_price, source, created_at)
					 SELECT gp.isin,
					        gp.symbol,
					        gp.asset_class,
					        gp.price_date,
					        LN(gp.price::numeric / NULLIF(LAG(gp.price::numeric) OVER (ORDER BY gp.price_date), 0))::numeric(12, 8),
					        gp.price,
					        LAG(gp.price::numeric) OVER (ORDER BY gp.price_date),
					        'corp_action_recompute',
					        NOW()
					 FROM golden_prices gp
					 WHERE gp.isin = $1 AND gp.price::numeric > 0
					 ON CONFLICT (isin, return_date) DO UPDATE SET
					   daily_return = EXCLUDED.daily_return,
					   price = EXCLUDED.price,
					   previous_price = EXCLUDED.previous_price,
					   source = EXCLUDED.source
					 WHERE EXCLUDED.previous_price IS NOT NULL AND EXCLUDED.previous_price > 0`,
					[action.isin],
				);
				await client.query("RELEASE SAVEPOINT sp_arh_recompute");
			} catch {
				await client.query("ROLLBACK TO SAVEPOINT sp_arh_recompute");
			}

			// 1e. Enqueue P1 Outbox event for IBOR holdings & Income Tax Act FIFO tax lot continuity
			await client.query("SAVEPOINT sp_ca_outbox");
			try {
				const eventType = (action.actionType || "SPLIT").toUpperCase();
				await client.query(
					`INSERT INTO instrument_lifecycle_outbox
						(event_type, instrument_uid, isin, symbol, payload, status, attempts, created_at)
					 VALUES ($1, $2, $3, $4, $5::jsonb, 'pending', 0, NOW())`,
					[
						eventType,
						`UID_${action.isin.trim().toUpperCase()}`,
						action.isin,
						action.symbol || null,
						JSON.stringify({
							corporateActionId: action.id,
							actionType: eventType,
							factor,
							ratio: action.ratio,
							exDate: action.exDate,
							dividendAmount: action.dividendAmount,
						}),
					],
				);
				await client.query("RELEASE SAVEPOINT sp_ca_outbox");
			} catch {
				await client.query("ROLLBACK TO SAVEPOINT sp_ca_outbox");
			}

			// 2. Mark corporate action as applied
			await client.query(
				`UPDATE corporate_actions
				 SET is_applied_to_golden_prices = true,
				     adjustment_factor = $1,
				     applied_at = NOW(),
				     updated_at = NOW()
				 WHERE id = $2`,
				[factor, action.id],
			);

			await client.query("COMMIT");

			// Process P1 IBOR + FIFO tax lot cascade immediately post-commit
			try {
				const { instrumentLifecycleOutboxService } = await import("../instrument-lifecycle-outbox-service");
				await instrumentLifecycleOutboxService.processPendingOutboxEvents(25);
			} catch (_) {}

			// Broadcast P2 cross-pod cache invalidation
			try {
				const { lifecycleCacheCoherencyService } = await import("../lifecycle-cache-coherency-service");
				await lifecycleCacheCoherencyService.broadcastInvalidation({
					eventType: "CORP_ACTION",
					isin: action.isin,
					symbol: action.symbol,
				});
			} catch (_) {}

			const durationMs = Date.now() - startTime;
			logger.info(`[CorpActionsWorker] Successfully applied ${action.actionType} adjustment to ${action.isin}`, {
				event: "CORPORATE_ACTION_APPLIED",
				action_id: action.id,
				isin: action.isin,
				action_type: action.actionType,
				factor,
				rows_adjusted: rowsAdjusted,
				latency_ms: durationMs,
				status: "SUCCESS",
			});

			return {
				actionId: action.id,
				isin: action.isin,
				actionType: action.actionType,
				exDate: action.exDate,
				adjustmentFactor: factor,
				rowsAdjusted,
				durationMs,
				success: true,
			};
		} catch (err: any) {
			await client.query("ROLLBACK");
			const durationMs = Date.now() - startTime;
			logger.error(`[CorpActionsWorker] Failed to apply corporate action #${action.id} to ${action.isin}`, {
				event: "CORPORATE_ACTION_APPLY_ERROR",
				action_id: action.id,
				isin: action.isin,
				error: err?.message,
				latency_ms: durationMs,
			});

			return {
				actionId: action.id,
				isin: action.isin,
				actionType: action.actionType,
				exDate: action.exDate,
				adjustmentFactor: 1.0,
				rowsAdjusted: 0,
				durationMs,
				success: false,
				error: err?.message,
			};
		} finally {
			client.release();
		}
	}

	/**
	 * Convenience method to record and immediately process a corporate action announcement.
	 */
	public async recordAndApply(action: {
		isin: string;
		symbol?: string;
		actionType: "SPLIT" | "BONUS" | "DIVIDEND" | "RIGHTS" | string;
		exDate: string;
		ratio?: string;
		adjustmentFactor?: number;
		dividendAmount?: number;
		source?: string;
	}): Promise<AdjustmentResult | null> {
		const factor = action.adjustmentFactor || this.calculateAdjustmentFactor(
			action.actionType,
			action.ratio,
			action.adjustmentFactor,
			action.dividendAmount,
		);

		const insertQuery = `
			INSERT INTO corporate_actions (
				isin, symbol, action_type, ex_date, ratio, adjustment_factor, dividend_amount, source, is_applied_to_golden_prices
			) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false)
			ON CONFLICT (isin, ex_date, action_type) DO UPDATE SET
				ratio = EXCLUDED.ratio,
				adjustment_factor = EXCLUDED.adjustment_factor,
				dividend_amount = EXCLUDED.dividend_amount,
				updated_at = NOW()
			RETURNING id
		`;

		const res = await pool.query(insertQuery, [
			action.isin,
			action.symbol || null,
			action.actionType,
			action.exDate,
			action.ratio || null,
			factor,
			action.dividendAmount || null,
			action.source || "MANUAL",
		]);

		const id = res.rows[0]?.id;
		if (!id) return null;

		// Check if exDate has already passed or is today
		const today = new Date().toISOString().slice(0, 10);
		if (action.exDate <= today) {
			return await this.applySingleCorporateAction({
				id,
				isin: action.isin,
				symbol: action.symbol,
				actionType: action.actionType,
				exDate: action.exDate,
				ratio: action.ratio,
				adjustmentFactor: factor,
				dividendAmount: action.dividendAmount,
				isAppliedToGoldenPrices: false,
			});
		}

		return null;
	}

	/**
	 * Starts the daily corporate action adjustment scheduler at 08:30 AM IST (03:00 UTC),
	 * guarded by a cluster-wide distributed lock across Cloud Run instances.
	 */
	public startDailyScheduler(): void {
		if (this.timeoutHandle || this.intervalHandle) return;

		const runLocked = () => {
			void withDistributedLock("cron:corp-actions-adjust", 3600, async () => {
				await this.processPendingCorporateActions();
			});
		};

		const delayMs = msUntilNextIstClock(8, 30);
		this.timeoutHandle = setTimeout(() => {
			this.timeoutHandle = null;
			runLocked();
			this.intervalHandle = setInterval(runLocked, 24 * 60 * 60 * 1000);
			this.intervalHandle.unref?.();
		}, delayMs);
		this.timeoutHandle.unref?.();

		logger.info("[CorpActionsWorker] Daily corporate actions adjustment scheduler scheduled for 08:30 IST", {
			event: "CORP_ACTIONS_SCHEDULER_STARTED",
			nextRunInMinutes: Math.round(delayMs / 60000),
		});
	}

	/**
	 * Stops the recurring scheduler.
	 */
	public stopDailyScheduler(): void {
		if (this.timeoutHandle) {
			clearTimeout(this.timeoutHandle);
			this.timeoutHandle = null;
		}
		if (this.intervalHandle) {
			clearInterval(this.intervalHandle);
			this.intervalHandle = null;
		}
	}
}

export const corporateActionsAdjustmentWorker = new CorporateActionsAdjustmentWorker();

