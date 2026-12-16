/**
 * @file pick-news-grounding.ts
 * @description Real-time Adverse News & Corporate Governance Sanity Check for Pick of the Day.
 *              Uses Gemini 2.0 / Vertex AI with Google Search Grounding to verify candidates
 *              against breaking news, regulatory probes (SEBI/ED/RBI), and governance red flags.
 *
 * FASP-AI v3.0: High/Critical severity news automatically vetoes candidates before market open.
 */

import { GoogleGenAI } from "@google/genai";
import { logger } from "../../logger";
import { AI_MODELS } from "../../config/ai-models";

export interface NewsGroundingResult {
	verdict: "CLEARED" | "WARNING" | "DISQUALIFIED";
	riskScore: number; // 0 (clean) to 100 (critical adverse news)
	summary: string;
	headlineRiskFound: boolean;
	keyFindings: string[];
	groundedSources: string[];
	auditTimestamp: string;
}

const GROUNDING_TIMEOUT_MS = 8500;
const GROUNDING_CACHE_TTL_SECONDS = 5 * 3600; // 5 hours
const GROUNDING_MAX_MEM_ENTRIES = 250;
const CIRCUIT_BREAKER_THRESHOLD = 3;
const CIRCUIT_BREAKER_COOLDOWN_MS = 5 * 60 * 1000;

function todayISTKey(): string {
	const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
	return new Date(Date.now() + IST_OFFSET_MS).toISOString().split("T")[0];
}

export class PickNewsGroundingService {
	private readonly MODEL_NAME = AI_MODELS.gemini.flash;
	private _aiClient: GoogleGenAI | null = null;
	private _memCache = new Map<string, { value: NewsGroundingResult; expiresAt: number }>();
	private _consecutiveFailures = 0;
	private _circuitOpenUntil = 0;

	private getClient(): GoogleGenAI | null {
		const apiKey = process.env.GEMINI_API_KEY;
		if (!apiKey) return null;
		if (!this._aiClient) {
			this._aiClient = new GoogleGenAI({ apiKey });
		}
		return this._aiClient;
	}

	private setMemCache(key: string, value: NewsGroundingResult): void {
		if (this._memCache.size >= GROUNDING_MAX_MEM_ENTRIES) {
			const firstKey = this._memCache.keys().next().value;
			if (firstKey !== undefined) this._memCache.delete(firstKey);
		}
		this._memCache.set(key, {
			value,
			expiresAt: Date.now() + GROUNDING_CACHE_TTL_SECONDS * 1000,
		});
	}

	/**
	 * Runs a real-time Google Search-grounded news scan for an investment candidate.
	 * Uses a 5h Redis + in-memory cache, 8.5s timeout, and 3-failure circuit breaker.
	 *
	 * @param name - Company or scheme name
	 * @param symbol - Ticker symbol or identifier
	 * @param category - Asset class category
	 * @returns NewsGroundingResult with verdict and summary
	 */
	async verifyCandidate(
		name: string,
		symbol: string,
		category: string,
	): Promise<NewsGroundingResult> {
		const auditTimestamp = new Date().toISOString();
		const normalizedSym = (symbol || name).trim().toUpperCase().replace(/\s+/g, "_");
		const cacheKey = `potd:news_grounding:${normalizedSym}:${todayISTKey()}`;

		// 1. In-memory cache check
		const memHit = this._memCache.get(cacheKey);
		if (memHit && memHit.expiresAt > Date.now()) {
			return memHit.value;
		}

		// 2. Redis cache check
		let redis: any = null;
		try {
			const { getSharedRedis } = await import("../../utils/redis-client");
			redis = await getSharedRedis();
			if (redis) {
				const cached = await redis.get(cacheKey);
				if (cached) {
					const parsed = JSON.parse(cached) as NewsGroundingResult;
					this.setMemCache(cacheKey, parsed);
					return parsed;
				}
			}
		} catch { /* cache miss / Redis unavailable */ }

		// 3. Circuit breaker check
		if (Date.now() < this._circuitOpenUntil) {
			logger.warn(`[PickNewsGrounding] Circuit breaker open — skipping grounding for ${symbol}`);
			return this.getFallbackResult(auditTimestamp, "Grounding circuit breaker open — fallback clearance");
		}

		const ai = this.getClient();
		if (!ai) {
			logger.warn("[PickNewsGrounding] GEMINI_API_KEY not configured, passing with fallback clearance", {
				name,
				symbol,
			});
			return this.getFallbackResult(auditTimestamp, "Gemini key not configured — skipped grounding check");
		}

		const prompt = `Perform an institutional adverse news and corporate governance audit for this investment candidate:
Company/Product Name: "${name}"
Ticker / Symbol: "${symbol}"
Category: "${category}"

Query live Google Search to discover recent (last 72 hours) corporate news and regulatory announcements in India.
Check specifically for:
1. SEBI, RBI, ED, CBI, or MCA regulatory enforcement, show-cause notices, or trading bans.
2. Forensic audit, auditor resignations, fraud allegations, or accounting manipulation.
3. Promoter share pledge invocation, debt default, bankruptcy filing (NCLT), or rating downgrade to D.
4. Unexpected catastrophic earnings shock or sudden leadership arrest.

Respond ONLY with valid JSON (no markdown formatting, no code blocks):
{
  "verdict": "CLEARED" | "WARNING" | "DISQUALIFIED",
  "riskScore": 0,
  "summary": "1-2 sentence summary of findings",
  "headlineRiskFound": false,
  "keyFindings": [],
  "groundedSources": []
}

Rules:
- If there is serious active fraud, SEBI ban, promoter pledge sale, or debt default, set verdict to "DISQUALIFIED" and riskScore >= 75.
- If there is normal market volatility, minor broker rating adjustments, or routine analyst comments, set verdict to "CLEARED" and riskScore < 25.
- If there is an earnings miss or minor dispute, set verdict to "WARNING" and riskScore between 25 and 50.`;

		let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
		try {
			// @google/genai SDK v2 with Google Search Grounding tool + strict timeout
			const response = await Promise.race([
				ai.models.generateContent({
					model: this.MODEL_NAME,
					contents: prompt,
					config: {
						tools: [{ googleSearch: {} }],
						temperature: 0.1, // High determinism
					},
				}),
				new Promise<never>((_, reject) => {
					timeoutHandle = setTimeout(
						() => reject(new Error(`News grounding timeout (${GROUNDING_TIMEOUT_MS}ms)`)),
						GROUNDING_TIMEOUT_MS,
					);
				}),
			]);

			const rawText = response.text || "";
			const cleaned = rawText
				.replace(/```json/gi, "")
				.replace(/```/g, "")
				.trim();

			let parsed: any;
			try {
				parsed = JSON.parse(cleaned);
			} catch {
				const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
				if (jsonMatch) {
					parsed = JSON.parse(jsonMatch[0]);
				} else {
					throw new Error("Failed to parse JSON from grounding response");
				}
			}

			const groundingMetadata = (response as any)?.candidates?.[0]?.groundingMetadata;
			const webSources: string[] = [];
			if (groundingMetadata?.groundingChunks) {
				for (const chunk of groundingMetadata.groundingChunks) {
					if (chunk.web?.uri) {
						webSources.push(chunk.web.uri);
					}
				}
			}

			const result: NewsGroundingResult = {
				verdict: ["CLEARED", "WARNING", "DISQUALIFIED"].includes(parsed.verdict)
					? parsed.verdict
					: "CLEARED",
				riskScore: typeof parsed.riskScore === "number" ? parsed.riskScore : 0,
				summary: parsed.summary || "No material adverse corporate actions found.",
				headlineRiskFound: Boolean(parsed.headlineRiskFound),
				keyFindings: Array.isArray(parsed.keyFindings) ? parsed.keyFindings : [],
				groundedSources: webSources.length > 0 ? webSources.slice(0, 5) : (parsed.groundedSources || []),
				auditTimestamp,
			};

			// Reset circuit breaker on success & populate caches
			this._consecutiveFailures = 0;
			this.setMemCache(cacheKey, result);
			if (redis) {
				redis.setEx(cacheKey, GROUNDING_CACHE_TTL_SECONDS, JSON.stringify(result)).catch(() => {});
			}

			logger.info(`[PickNewsGrounding] News audit complete for ${symbol}: ${result.verdict}`, {
				event: "PICK_NEWS_GROUNDED_AUDIT",
				symbol,
				verdict: result.verdict,
				riskScore: result.riskScore,
				headlineRisk: result.headlineRiskFound,
			});

			return result;
		} catch (err: any) {
			const errMsg = err?.message || String(err);
			const isQuota429 = errMsg.includes("429") || errMsg.includes("RESOURCE_EXHAUSTED");
			this._consecutiveFailures++;
			if (isQuota429 || this._consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
				const cooldownMs = isQuota429 ? 10 * 60 * 1000 : CIRCUIT_BREAKER_COOLDOWN_MS;
				this._circuitOpenUntil = Date.now() + cooldownMs;
				logger.warn(
					`[PickNewsGrounding] Opening circuit breaker for ${cooldownMs / 1000}s (${isQuota429 ? "Gemini 429 quota exhausted" : `${this._consecutiveFailures} consecutive failures`})`,
				);
			}
			logger.warn(`[PickNewsGrounding] Grounding check failed for ${symbol}, using resilient fallback`, {
				event: "PICK_NEWS_GROUNDING_FAILED",
				symbol,
				error: errMsg,
			});
			return this.getFallbackResult(auditTimestamp, "Grounding service temporarily unavailable — fallback to fundamental scoring");
		} finally {
			if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
		}
	}

	private getFallbackResult(timestamp: string, note: string): NewsGroundingResult {
		return {
			verdict: "CLEARED",
			riskScore: 0,
			summary: note,
			headlineRiskFound: false,
			keyFindings: [],
			groundedSources: [],
			auditTimestamp: timestamp,
		};
	}
}

export const pickNewsGrounding = new PickNewsGroundingService();
