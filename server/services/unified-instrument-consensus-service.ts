/**
 * @module unified-instrument-consensus-service
 * @description Centralized Cross-Engine Consensus & Adverse Signal Quarantine Bus.
 *
 * Architecture: GCR v1.0 + FASP-AI v1.0
 * Zero Redis Infrastructure Cost:
 *   - Backed 100% by Cloud SQL PostgreSQL via Drizzle ORM
 *   - In-process bounded LRU caching via BoundedCache (5-minute TTL)
 *
 * Key Capabilities:
 *   1. Adverse Signal Quarantine Bus (ASQB): Automatically quarantines any instrument
 *      where any primary engine (Research Desk, Quant Scorer, FASP-AI) signals SELL/STRONG SELL.
 *   2. Unified Buy Gatekeeper (isBuyAllowed): Guarantees that no retail or advisor desk
 *      (Pick of the Day, Portfolios, Rebalancing, Proposals) can recommend a quarantined stock.
 *   3. Cross-Engine Drift Detector: Emits alerts when Research Score and Quant Picks score
 *      diverge by >25 points, preventing stale fundamentals or mismatched data feeds.
 *   4. SEBI RIA Override Support: Controlled manual override with audit logging.
 */

import { db, readDb } from "../db";
import { eq, desc, and, sql } from "drizzle-orm";
import {
	instrumentConsensusRecords,
	instrumentQuarantineLogs,
	type InstrumentConsensusRecord,
	type InstrumentQuarantineLog,
} from "@shared/schema";
import { BoundedCache } from "../utils/bounded-cache";
import { logger } from "../logger";

export const CONSENSUS_ENGINE_VERSION = "UICS-v1.0";
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes in-process cache
const QUARANTINE_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_PERMISSIBLE_DRIFT_SPREAD = 25; // max allowed score spread before drift flag

export type ConsensusRating =
	| "STRONG BUY"
	| "BUY"
	| "HOLD"
	| "SELL"
	| "STRONG SELL";

export type ConsensusStatus = "approved" | "quarantined" | "under_review";

export interface EngineSignalInput {
	research?: {
		rating: ConsensusRating;
		score: number;
		rationale?: string;
		updatedAt?: string;
	} | null;
	picks?: {
		score: number;
		rawQuantScore: number;
		qualityTier: "Premium" | "Strong" | "Good" | "Weak";
		timeHorizon?: string;
		updatedAt?: string;
	} | null;
	thematic?: {
		scoreBonus?: number;
		themes?: string[];
		updatedAt?: string;
	} | null;
	aiAdvisory?: {
		confidence?: number;
		recommendation?: string;
		updatedAt?: string;
	} | null;
}

export interface EvaluateConsensusParams {
	symbol: string;
	isin?: string;
	instrumentName?: string;
	signals: EngineSignalInput;
	source?: string;
}

export interface ConsensusEvaluationResult {
	symbol: string;
	isin?: string | null;
	consensusStatus: ConsensusStatus;
	primaryRating: ConsensusRating;
	compositeScore: number;
	quarantineReason?: string | null;
	quarantinedUntil?: Date | null;
	quarantinedByEngine?: string | null;
	driftDetected: boolean;
	driftSpread: number;
	engineRatings: EngineSignalInput;
	allowedForBuy: boolean;
	isBuyAllowed: boolean;
	rejectionReason?: string;
	engineVersion: string;
	calculationTimestamp: string;
}

export class UnifiedInstrumentConsensusService {
	// In-memory bounded cache for sub-millisecond hot lookups with zero Redis cost
	private cache = new BoundedCache<InstrumentConsensusRecord & { expiresAt: number }>(2000);

	/**
	 * Get active consensus for a symbol.
	 * Checks in-process cache first, falls back to PostgreSQL.
	 */
	async getConsensus(symbol: string): Promise<InstrumentConsensusRecord | null> {
		const symUpper = symbol.trim().toUpperCase();
		if (!symUpper) return null;

		// 1. In-process cache lookup
		const cached = this.cache.get(symUpper);
		if (cached && cached.expiresAt > Date.now()) {
			return cached;
		}

		// 2. PostgreSQL lookup
		try {
			const reader = readDb ?? db;
			const rows = await reader
				.select()
				.from(instrumentConsensusRecords)
				.where(eq(instrumentConsensusRecords.symbol, symUpper))
				.limit(1);

			if (rows.length === 0) return null;

			const record = rows[0];

			// Check if quarantine expired
			if (
				record.consensusStatus === "quarantined" &&
				record.quarantinedUntil &&
				new Date(record.quarantinedUntil) < new Date() &&
				!record.manualOverride
			) {
				// Require explicit re-verification before lifting Research Desk SELL / STRONG SELL quarantines
				const isResearchSell =
					record.quarantinedByEngine === "research_desk" &&
					(record.primaryRating === "SELL" || record.primaryRating === "STRONG SELL");
				if (!isResearchSell) {
					await this.liftQuarantine(symUpper, "Quarantine period elapsed (24h standard)");
					record.consensusStatus = "under_review";
				}
			}

			// Store in in-process cache
			this.cache.set(symUpper, { ...record, expiresAt: Date.now() + CACHE_TTL_MS });
			return record;
		} catch (err: unknown) {
			logger.error("[UICS] Error fetching consensus from DB:", {
				symbol: symUpper,
				error: err instanceof Error ? err.message : String(err),
			});
			return null;
		}
	}

	/**
	 * Fast Buy gatekeeper check. Desks call this before recommending or purchasing any equity.
	 * Fails CLOSED on database/infrastructure errors so adverse quarantines are never bypassed.
	 */
	async isBuyAllowed(symbol: string): Promise<{
		allowed: boolean;
		consensusStatus: ConsensusStatus;
		primaryRating?: ConsensusRating;
		reason?: string;
		compositeScore?: number;
	}> {
		const symUpper = symbol.trim().toUpperCase();
		if (!symUpper) {
			return { allowed: false, consensusStatus: "under_review", reason: "Empty symbol rejected by UICS fail-closed policy" };
		}

		let consensus: InstrumentConsensusRecord | null = null;
		const cached = this.cache.get(symUpper);
		if (cached && cached.expiresAt > Date.now()) {
			consensus = cached;
		} else {
			try {
				const reader = readDb ?? db;
				const rows = await reader
					.select()
					.from(instrumentConsensusRecords)
					.where(eq(instrumentConsensusRecords.symbol, symUpper))
					.limit(1);
				consensus = rows[0] ?? null;
				if (consensus) {
					this.cache.set(symUpper, { ...consensus, expiresAt: Date.now() + CACHE_TTL_MS });
				}
			} catch (err: unknown) {
				logger.error("[UICS] Fail-closed: DB lookup failed in isBuyAllowed:", {
					symbol: symUpper,
					error: err instanceof Error ? err.message : String(err),
				});
				return {
					allowed: false,
					consensusStatus: "under_review",
					reason: "UICS consensus store unavailable — failing closed to protect adverse quarantine.",
				};
			}
		}

		if (!consensus) {
			// Verified DB query returned 0 rows — no consensus record exists yet
			return { allowed: true, consensusStatus: "approved" };
		}

		// Check manual override
		if (consensus.manualOverride) {
			const overrideValid =
				!consensus.overrideExpiresAt || new Date(consensus.overrideExpiresAt) > new Date();
			if (overrideValid) {
				return {
					allowed: true,
					consensusStatus: "approved",
					primaryRating: consensus.primaryRating as ConsensusRating,
					compositeScore: consensus.compositeScore ? Number(consensus.compositeScore) : undefined,
					reason: `RIA Manual Override active: ${consensus.overrideReason ?? "Approved by advisor"}`,
				};
			}
		}

		// Check adverse quarantine (respecting Research Desk SELL persistence)
		if (consensus.consensusStatus === "quarantined") {
			const quarantineExpired =
				Boolean(consensus.quarantinedUntil) && new Date(consensus.quarantinedUntil as Date) < new Date();
			const isResearchSell =
				consensus.quarantinedByEngine === "research_desk" &&
				(consensus.primaryRating === "SELL" || consensus.primaryRating === "STRONG SELL");
			if (quarantineExpired && !isResearchSell) {
				await this.liftQuarantine(symUpper, "Quarantine period elapsed (24h standard)");
			} else {
				const reason =
					consensus.quarantineReason ||
					`Adverse signal quarantine active until ${consensus.quarantinedUntil ? new Date(consensus.quarantinedUntil).toLocaleString("en-IN") : "review"}`;
				return {
					allowed: false,
					consensusStatus: "quarantined",
					primaryRating: consensus.primaryRating as ConsensusRating,
					compositeScore: consensus.compositeScore ? Number(consensus.compositeScore) : undefined,
					reason,
				};
			}
		}

		// Check primary rating
		if (consensus.primaryRating === "SELL" || consensus.primaryRating === "STRONG SELL") {
			return {
				allowed: false,
				consensusStatus: consensus.consensusStatus as ConsensusStatus,
				primaryRating: consensus.primaryRating as ConsensusRating,
				compositeScore: consensus.compositeScore ? Number(consensus.compositeScore) : undefined,
				reason: `Instrument consensus primary rating is ${consensus.primaryRating}`,
			};
		}

		// Staleness TTL check (7 days) — flag stale consensus for re-evaluation
		const STALE_CONSENSUS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
		const calcMs = consensus.calculationTimestamp ? new Date(consensus.calculationTimestamp).getTime() : 0;
		if (calcMs > 0 && Date.now() - calcMs > STALE_CONSENSUS_TTL_MS) {
			return {
				allowed: true,
				consensusStatus: "under_review",
				primaryRating: consensus.primaryRating as ConsensusRating,
				compositeScore: consensus.compositeScore ? Number(consensus.compositeScore) : undefined,
				reason: "Consensus signal is stale (>7 days) and queued for re-verification.",
			};
		}

		return {
			allowed: true,
			consensusStatus: consensus.consensusStatus as ConsensusStatus,
			primaryRating: consensus.primaryRating as ConsensusRating,
			compositeScore: consensus.compositeScore ? Number(consensus.compositeScore) : undefined,
		};
	}

	/**
	 * Evaluate multi-engine signals, calculate consensus rating, detect drift,
	 * enforce adverse signal quarantine, and persist state in PostgreSQL.
	 * Merges incoming engine signals with existing engineRatings so no desk overwrites another.
	 */
	async evaluateConsensus(params: EvaluateConsensusParams): Promise<ConsensusEvaluationResult> {
		const t0 = Date.now();
		const symUpper = params.symbol.trim().toUpperCase();

		// 1. Fetch existing record FIRST to perform partial JSONB merge per engine
		const existing = await this.getConsensus(symUpper);
		const wasQuarantined = existing?.consensusStatus === "quarantined";
		const existingSignals = ((existing?.engineRatings as Record<string, any>) || {}) as EngineSignalInput;
		const signals: EngineSignalInput = {
			...existingSignals,
			...params.signals,
		};

		// Extract merged signals across all 4 engines
		const researchRating = signals.research?.rating;
		const researchScore = signals.research?.score ?? null;

		const picksQualityTier = signals.picks?.qualityTier;
		const picksScore = signals.picks?.rawQuantScore ?? null;

		const thematicScore = typeof (signals as any).thematic?.score === "number" ? (signals as any).thematic.score : null;
		const aiAdvisoryRating = (signals as any).aiAdvisory?.rating as string | undefined;
		const aiAdvisoryScore = typeof (signals as any).aiAdvisory?.score === "number" ? (signals as any).aiAdvisory.score : null;

		// 2. Adverse Signal Quarantine Rules (ASQB)
		let isQuarantined = false;
		let quarantineReason: string | null = null;
		let quarantinedByEngine: string | null = null;

		// Rule A: Research Engine SELL / STRONG SELL or sub-45 score
		if (researchRating === "SELL" || researchRating === "STRONG SELL" || (researchScore !== null && researchScore < 45)) {
			isQuarantined = true;
			quarantinedByEngine = "research_desk";
			quarantineReason = `Adverse Research Desk rating: ${researchRating || "LOW_SCORE"} (${researchScore ?? "N/A"}/100) — ${signals.research?.rationale || "Vetoed by Research Engine"}`;
		}
		// Rule B: Quant Scorer 'Weak' quality tier
		else if (picksQualityTier === "Weak" || (picksScore !== null && picksScore < 40)) {
			isQuarantined = true;
			quarantinedByEngine = "quant_picks";
			quarantineReason = `Substandard quant quality tier: ${picksQualityTier || "Weak"} (raw score ${picksScore ?? "N/A"}/100 < 40 minimum floor)`;
		}
		// Rule C: AI Advisory adverse SELL signal
		else if (aiAdvisoryRating === "SELL" || aiAdvisoryRating === "STRONG SELL") {
			isQuarantined = true;
			quarantinedByEngine = "ai_advisory";
			quarantineReason = `Adverse AI Advisory rating: ${aiAdvisoryRating} (${aiAdvisoryScore ?? "N/A"}/100)`;
		}

		// 3. Cross-Engine Drift Detection
		let driftDetected = false;
		let driftSpread = 0;
		const availableScores = [researchScore, picksScore, thematicScore, aiAdvisoryScore].filter(
			(s): s is number => typeof s === "number" && Number.isFinite(s),
		);
		if (availableScores.length >= 2) {
			driftSpread = Math.round((Math.max(...availableScores) - Math.min(...availableScores)) * 10) / 10;
			if (driftSpread > MAX_PERMISSIBLE_DRIFT_SPREAD) {
				driftDetected = true;
				logger.warn(`[UICS] ⚠️ Cross-Engine Drift Alert for ${symUpper}: Spread=${driftSpread}pts (> ${MAX_PERMISSIBLE_DRIFT_SPREAD} limit)`);
			}
		}

		// 4. Primary Composite Rating Calculation (weighted across all active engines)
		const weightedInputs: Array<{ score: number; weight: number }> = [];
		if (researchScore !== null) weightedInputs.push({ score: researchScore, weight: 0.40 });
		if (picksScore !== null) weightedInputs.push({ score: picksScore, weight: 0.35 });
		if (thematicScore !== null) weightedInputs.push({ score: thematicScore, weight: 0.125 });
		if (aiAdvisoryScore !== null) weightedInputs.push({ score: aiAdvisoryScore, weight: 0.125 });

		let compositeScore = 50;
		if (weightedInputs.length > 0) {
			const totalW = weightedInputs.reduce((sum, x) => sum + x.weight, 0);
			compositeScore = Math.round(
				weightedInputs.reduce((sum, x) => sum + x.score * x.weight, 0) / totalW,
			);
		}

		let primaryRating: ConsensusRating;
		if (isQuarantined && (researchRating === "SELL" || researchRating === "STRONG SELL")) {
			primaryRating = researchRating;
		} else if (compositeScore >= 80) {
			primaryRating = "STRONG BUY";
		} else if (compositeScore >= 65) {
			primaryRating = "BUY";
		} else if (compositeScore >= 45) {
			primaryRating = "HOLD";
		} else if (compositeScore >= 30) {
			primaryRating = "SELL";
		} else {
			primaryRating = "STRONG SELL";
		}

		const consensusStatus: ConsensusStatus = isQuarantined ? "quarantined" : "approved";
		const quarantinedUntil = isQuarantined
			? new Date(Date.now() + QUARANTINE_DURATION_MS)
			: null;

		const calculationTimestamp = new Date().toISOString();

		// 6. Database Upsert via Drizzle ORM
		try {
			await db
				.insert(instrumentConsensusRecords)
				.values({
					symbol: symUpper,
					isin: params.isin ?? existing?.isin ?? null,
					instrumentName: params.instrumentName ?? existing?.instrumentName ?? symUpper,
					consensusStatus,
					primaryRating,
					compositeScore: String(compositeScore),
					engineRatings: signals as Record<string, unknown>,
					quarantineReason,
					quarantinedUntil,
					quarantinedByEngine,
					driftDetected,
					driftSpread: String(driftSpread),
					manualOverride: existing?.manualOverride ?? false,
					overrideByUserId: existing?.overrideByUserId ?? null,
					overrideReason: existing?.overrideReason ?? null,
					overrideExpiresAt: existing?.overrideExpiresAt ?? null,
					engineVersion: CONSENSUS_ENGINE_VERSION,
					calculationTimestamp: new Date(),
					source: params.source ?? "system",
					updatedAt: new Date(),
				})
				.onConflictDoUpdate({
					target: instrumentConsensusRecords.symbol,
					set: {
						isin: params.isin ?? existing?.isin ?? null,
						instrumentName: params.instrumentName ?? existing?.instrumentName ?? symUpper,
						consensusStatus,
						primaryRating,
						compositeScore: String(compositeScore),
						engineRatings: signals as Record<string, unknown>,
						quarantineReason,
						quarantinedUntil,
						quarantinedByEngine,
						driftDetected,
						driftSpread: String(driftSpread),
						calculationTimestamp: new Date(),
						source: params.source ?? "system",
						updatedAt: new Date(),
					},
				});

			// If state changed to quarantined, record immutable audit log
			if (isQuarantined && !wasQuarantined) {
				await db.insert(instrumentQuarantineLogs).values({
					symbol: symUpper,
					isin: params.isin ?? existing?.isin ?? null,
					event: "QUARANTINE_ENTERED",
					triggerEngine: quarantinedByEngine || "consensus_bus",
					triggerRating: primaryRating,
					triggerScore: String(compositeScore),
					reason: quarantineReason,
					metadata: { signals, latencyMs: Date.now() - t0 },
					createdAt: new Date(),
				});
				logger.warn(`[UICS] 🛡️ Adverse Signal Quarantine ENTERED for ${symUpper}: ${quarantineReason}`);
				import("./workspace-institutional-bridge")
					.then(({ workspaceInstitutionalBridge }) =>
						workspaceInstitutionalBridge.notifyUicsEvent({
							symbol: symUpper,
							event: "QUARANTINE_ENTERED",
							reason: quarantineReason || "Adverse consensus signal",
						}),
					)
					.catch(() => {});
			} else if (!isQuarantined && wasQuarantined) {
				await db.insert(instrumentQuarantineLogs).values({
					symbol: symUpper,
					isin: params.isin ?? existing?.isin ?? null,
					event: "QUARANTINE_LIFTED",
					triggerEngine: "consensus_bus",
					triggerRating: primaryRating,
					triggerScore: String(compositeScore),
					reason: "Signals recovered to institutional investment grade",
					metadata: { signals, latencyMs: Date.now() - t0 },
					createdAt: new Date(),
				});
				logger.info(`[UICS] ✅ Adverse Signal Quarantine LIFTED for ${symUpper}: returned to ${primaryRating}`);
			}

			// Invalidate local in-process cache so next read picks up new state
			this.cache.delete(symUpper);
		} catch (dbErr: unknown) {
			logger.error("[UICS] DB upsert failed:", {
				symbol: symUpper,
				error: dbErr instanceof Error ? dbErr.message : String(dbErr),
			});
		}

		return {
			symbol: symUpper,
			isin: params.isin ?? null,
			consensusStatus,
			primaryRating,
			compositeScore,
			quarantineReason,
			quarantinedUntil,
			quarantinedByEngine,
			driftDetected,
			driftSpread,
			engineRatings: signals,
			allowedForBuy: !isQuarantined,
			isBuyAllowed: !isQuarantined,
			rejectionReason: quarantineReason ?? undefined,
			engineVersion: CONSENSUS_ENGINE_VERSION,
			calculationTimestamp,
		};
	}

	/**
	 * SEBI RIA Manual Override for certified investment advisors.
	 * Enforces role authorization (when provided) and caps override duration to 72 hours.
	 */
	async applyManualOverride(params: {
		symbol: string;
		userId: string;
		reason: string;
		durationHours?: number;
		actorRole?: string;
	}): Promise<boolean> {
		const symUpper = params.symbol.trim().toUpperCase();
		const ALLOWED_OVERRIDE_ROLES = new Set(["admin", "superadmin", "ria", "compliance_officer", "chief_investment_officer"]);
		if (params.actorRole && !ALLOWED_OVERRIDE_ROLES.has(params.actorRole.toLowerCase())) {
			logger.warn(`[UICS] Unauthorized manual override attempt for ${symUpper} by user ${params.userId} (role=${params.actorRole})`);
			return false;
		}
		if (!params.reason || params.reason.trim().length < 5) {
			logger.warn(`[UICS] Manual override rejected for ${symUpper}: justification reason is mandatory`);
			return false;
		}
		const MAX_OVERRIDE_HOURS = 72;
		const hours = Math.min(MAX_OVERRIDE_HOURS, Math.max(1, params.durationHours ?? 24));
		const overrideExpiresAt = new Date(Date.now() + hours * 3600 * 1000);

		try {
			await db
				.update(instrumentConsensusRecords)
				.set({
					manualOverride: true,
					overrideByUserId: params.userId,
					overrideReason: params.reason.trim(),
					overrideExpiresAt,
					updatedAt: new Date(),
				})
				.where(eq(instrumentConsensusRecords.symbol, symUpper));

			await db.insert(instrumentQuarantineLogs).values({
				symbol: symUpper,
				event: "OVERRIDE_APPLIED",
				triggerEngine: "ria_manual_override",
				triggerRating: "OVERRIDE",
				triggerScore: "0",
				reason: params.reason.trim(),
				metadata: { userId: params.userId, actorRole: params.actorRole ?? "unspecified", durationHours: hours, overrideExpiresAt },
				createdAt: new Date(),
			});

			this.cache.delete(symUpper);
			logger.info(`[UICS] ✍️ Manual Override APPLIED for ${symUpper} by user ${params.userId} (${hours}h cap): ${params.reason}`);
			import("./workspace-institutional-bridge")
				.then(({ workspaceInstitutionalBridge }) =>
					workspaceInstitutionalBridge.notifyUicsEvent({
						symbol: symUpper,
						event: "OVERRIDE_APPLIED",
						reason: `${params.reason.trim()} (${hours}h cap)`,
						actorId: params.userId,
					}),
				)
				.catch(() => {});
			return true;
		} catch (err: unknown) {
			logger.error("[UICS] Failed to apply manual override:", {
				symbol: symUpper,
				error: err instanceof Error ? err.message : String(err),
			});
			return false;
		}
	}

	/**
	 * Lift quarantine manually or on expiration, recording an immutable audit entry in instrument_quarantine_logs.
	 */
	async liftQuarantine(symbol: string, reason: string, actorId = "system"): Promise<boolean> {
		const symUpper = symbol.trim().toUpperCase();
		try {
			await db
				.update(instrumentConsensusRecords)
				.set({
					consensusStatus: "approved",
					quarantineReason: null,
					quarantinedUntil: null,
					quarantinedByEngine: null,
					updatedAt: new Date(),
				})
				.where(eq(instrumentConsensusRecords.symbol, symUpper));

			await db.insert(instrumentQuarantineLogs).values({
				symbol: symUpper,
				event: "QUARANTINE_LIFTED",
				triggerEngine: actorId === "system" ? "quarantine_expiry" : "manual_lift",
				triggerRating: "APPROVED",
				triggerScore: "0",
				reason,
				metadata: { actorId },
				createdAt: new Date(),
			});

			this.cache.delete(symUpper);
			logger.info(`[UICS] Quarantine lifted for ${symUpper}: ${reason}`);
			return true;
		} catch (err: unknown) {
			logger.error("[UICS] Error lifting quarantine:", {
				symbol: symUpper,
				error: err instanceof Error ? err.message : String(err),
			});
			return false;
		}
	}

	/**
	 * List currently quarantined instruments for admin & compliance dashboard.
	 */
	async listQuarantined(limit = 50, offset = 0): Promise<InstrumentConsensusRecord[]> {
		try {
			const reader = readDb ?? db;
			return await reader
				.select()
				.from(instrumentConsensusRecords)
				.where(eq(instrumentConsensusRecords.consensusStatus, "quarantined"))
				.orderBy(desc(instrumentConsensusRecords.updatedAt))
				.limit(limit)
				.offset(offset);
		} catch (err: unknown) {
			logger.error("[UICS] Error listing quarantined instruments:", {
				error: err instanceof Error ? err.message : String(err),
			});
			return [];
		}
	}

	/**
	 * List instruments with detected cross-engine score drift.
	 */
	async listDriftAlerts(limit = 50, offset = 0): Promise<InstrumentConsensusRecord[]> {
		try {
			const reader = readDb ?? db;
			return await reader
				.select()
				.from(instrumentConsensusRecords)
				.where(eq(instrumentConsensusRecords.driftDetected, true))
				.orderBy(desc(instrumentConsensusRecords.driftSpread))
				.limit(limit)
				.offset(offset);
		} catch (err: unknown) {
			logger.error("[UICS] Error listing drift alerts:", {
				error: err instanceof Error ? err.message : String(err),
			});
			return [];
		}
	}
}

export const unifiedInstrumentConsensusService = new UnifiedInstrumentConsensusService();
