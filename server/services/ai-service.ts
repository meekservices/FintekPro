// @ts-nocheck
import OpenAI from "openai";
import { GoogleGenAI } from "@google/genai";
import crypto from "crypto";
import { errorTrackingService } from "./error-tracking-service";
import { logger } from "../logger";
import { faspAiGuardrailService } from "./fasp-ai-guardrail-service";

const ENTERPRISE_PII_SAFE_PROVIDERS = new Set<string>([
	"gemini",
	"openai",
	"openai-direct",
	"anthropic",
]);

/**
 * Filters provider fallback chain to eliminate free-tier community endpoints in
 * production and restrict PII-bearing prompts strictly to enterprise providers.
 */
export function filterCompliantProviderChain<
	T extends { provider: string; model: string },
>(chain: T[], containsRedactedPii: boolean, isProd: boolean): T[] {
	return chain.filter(({ provider, model }) => {
		if (isProd && model.endsWith(":free")) return false;
		if (containsRedactedPii && !ENTERPRISE_PII_SAFE_PROVIDERS.has(provider)) {
			return false;
		}
		return true;
	});
}

// the newest OpenAI model is "gpt-4o" which was released August 7, 2025. do not change this unless explicitly requested by the user

// OpenAI — Paid safety-net fallback (only reached if all free-tier providers fail/429).
const openaiIntegrations = null;
const openaiDirect = process.env.OPENAI_API_KEY
	? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
	: null;

// Groq — free tier (14,400 req/day). Get key: https://console.groq.com/keys
const groq = process.env.GROQ_API_KEY
	? new OpenAI({
			baseURL: "https://api.groq.com/openai/v1",
			apiKey: process.env.GROQ_API_KEY,
		})
	: null;
const GROQ_DEFAULT_MODEL = "openai/gpt-oss-120b";

// Gemini (Google AI) — cheap + reliable. Get key: https://aistudio.google.com/apikey
const geminiApiKey = process.env.GEMINI_API_KEY;
const gemini = geminiApiKey ? new GoogleGenAI({ apiKey: geminiApiKey }) : null;

// Cerebras — free tier, world's fastest inference (2000+ tok/sec). Get key: https://cloud.cerebras.ai
const cerebras = process.env.CEREBRAS_API_KEY
	? new OpenAI({
			baseURL: "https://api.cerebras.ai/v1",
			apiKey: process.env.CEREBRAS_API_KEY,
		})
	: null;
const CEREBRAS_DEFAULT_MODEL = "gpt-oss-120b";

// Cloudflare Workers AI — free forever on the free plan. Get key: https://dash.cloudflare.com
// Uses OpenAI-compatible endpoint via the AI Gateway
const cloudflareAccountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const cloudflareApiKey = process.env.CLOUDFLARE_API_KEY;
const cloudflare =
	cloudflareAccountId && cloudflareApiKey
		? new OpenAI({
				baseURL: `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccountId}/ai/v1`,
				apiKey: cloudflareApiKey,
			})
		: null;
const CLOUDFLARE_DEFAULT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

// OpenRouter — free tier & community models. Get key: https://openrouter.ai/keys
const openrouterApiKey = process.env.OPENROUTER_API_KEY;
const openrouter = openrouterApiKey
	? new OpenAI({
			baseURL: "https://openrouter.ai/api/v1",
			apiKey: openrouterApiKey,
			defaultHeaders: {
				"HTTP-Referer": "https://fintekpro.com",
				"X-Title": "FintekPro",
			},
		})
	: null;
const OPENROUTER_DEFAULT_MODEL = "nvidia/nemotron-3.5-lightning:free";

// Anthropic Claude — best instruction-following. Get key: https://console.anthropic.com
// Uses OpenAI-compatible endpoint via a thin wrapper if ANTHROPIC_API_KEY is set
const anthropicApiKey = process.env.ANTHROPIC_API_KEY;

// SambaNova Cloud — free tier ultra-fast LPU inference. Get key: https://cloud.sambanova.ai
const sambanova = process.env.SAMBANOVA_API_KEY
	? new OpenAI({
			baseURL: "https://api.sambanova.ai/v1",
			apiKey: process.env.SAMBANOVA_API_KEY,
		})
	: null;
const SAMBANOVA_DEFAULT_MODEL = "gpt-oss-120b";

// Mistral AI — generous free Experiment tier (~1B tokens/month). Get key: https://console.mistral.ai
const mistral = process.env.MISTRAL_API_KEY
	? new OpenAI({
			baseURL: "https://api.mistral.ai/v1",
			apiKey: process.env.MISTRAL_API_KEY,
		})
	: null;
const MISTRAL_DEFAULT_MODEL = "mistral-small-latest";

// NVIDIA NIM — free developer tier (40 RPM). Get key: https://build.nvidia.com
const nvidia = process.env.NVIDIA_API_KEY
	? new OpenAI({
			baseURL: "https://integrate.api.nvidia.com/v1",
			apiKey: process.env.NVIDIA_API_KEY,
		})
	: null;
const NVIDIA_DEFAULT_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b";

export type AIProvider =
	| "openai"
	| "openai-direct"
	| "gemini"
	| "groq"
	| "cerebras"
	| "sambanova"
	| "mistral"
	| "nvidia"
	| "cloudflare"
	| "openrouter"
	| "anthropic";
export type AIModel =
	// ── OpenAI ──────────────────────────────────────────────────────────────
	| "gpt-5-nano" // Ultra-low-cost paid safety-net ($0.05/1M in, $0.40/1M out)
	| "gpt-4o" // Best reasoning (quota-heavy)
	| "gpt-4o-mini" // 30x cheaper than gpt-4o, ~95% quality
	| "o4-mini" // Reasoning model — best for complex analysis
	// ── Gemini (Google) ─────────────────────────────────────────────────────
	| "gemini-2.5-flash" // Stable GA — fast + multimodal, free 15 rpm
	| "gemini-2.5-flash-lite" // Ultra-cheap fast fallback (2.5 family)
	| "gemini-3.5-flash" // Next-gen multimodal flash
	| "gemini-3.5-flash-lite" // Next-gen lightweight fast fallback
	| "gemini-2.0-flash" // Full Flash — legacy alias
	// ── Groq (free tier, OpenAI-compatible) ─────────────────────────────────
	| "openai/gpt-oss-120b"                          // Groq flagship reasoning model
	| "openai/gpt-oss-20b"                           // Groq fast reasoning model
	| "qwen/qwen3.8-27b"                             // Groq ultra-fast Qwen model
	| "llama-3.3-70b-versatile"                      // Groq legacy mapping
	| "llama-3.1-8b-instant"                          // Bulk processing (if enabled)
	| "groq/compound"                                 // Groq auto-router
	| "groq/compound-mini"                            // Groq auto-router — lightweight tasks
	// ── Cerebras (OpenAI-compatible) ───────────────────────────────────────
	| "gpt-oss-120b" // Flagship reasoning on Cerebras
	| "qwen-3.8-27b" // Fast Qwen 3.8 27B on Cerebras
	| "llama-3.3-70b" // Legacy alias
	// ── SambaNova / Mistral / NVIDIA NIM (Free-tier OpenAI-compatible) ────
	| "mistral-small-latest"
	| "nvidia/nemotron-3.5-lightning-30b-a3b"
	| "llama3.1-8b"   // Legacy alias
	// ── Cloudflare Workers AI (free forever) ────────────────────────────────
	| "@cf/meta/llama-3.3-70b-instruct-fp8-fast" // Llama 3.3 70B on Cloudflare — free
	| "@cf/meta/llama-3.1-8b-instruct" // Llama 3.1 8B on Cloudflare — free
	// ── OpenRouter (free tier, OpenAI-compatible) ───────────────────────────
	| "nvidia/nemotron-3.5-lightning:free"
	| "liquid/lfm-3-1.7b:free"
	| "baidu/ernie-5.5-flash-preview:free"
	// ── Anthropic ───────────────────────────────────────────────────────────
	| "claude-3-5-haiku-20241022" // Best instruction-following, $0.80/1M tok
	| "claude-3-5-sonnet-20241022"; // Best overall Anthropic model

export enum AICapability {
	SUPERIOR = "superior", // Complex reasoning, strategy — uses best available
	STANDARD = "standard", // General advice, JSON extraction
	OPTIMIZED = "optimized", // Speed + bulk processing
}

const isComplexModel = (model: string) =>
	[
		"gpt-4o",
		"o4-mini",
		"llama-3.3-70b-versatile",
		"deepseek-r1-distill-llama-70b",
		"gemini-2.5-flash",
		"claude-3-5-sonnet-20241022",
	].includes(model);

interface ChatMessage {
	role: "system" | "user" | "assistant";
	content: string;
}

interface AIServiceOptions {
	provider?: AIProvider;
	model?: AIModel;
	temperature?: number;
	maxTokens?: number;
	stream?: boolean;
	capability?: AICapability;
	promptName?: string;
	userId?: string;
	feature?: string;
	json?: boolean;
}

export interface AIUsageMetrics {
	provider: AIProvider;
	model: string;
	promptTokens: number;
	completionTokens: number;
	totalTokens: number;
	requestId: string;
	timestamp: Date;
}

export interface OpenAIBudgetStatus {
	totalCreditsUsd: number;
	totalCapUsd: number;
	dailyCapUsd: number;
	totalSpendUsd: number;
	dailySpendUsd: number;
	remainingCreditsUsd: number;
	dailyRequests: number;
	totalRequests: number;
	paused: boolean;
	fallbackModel: string;
	freeTierFirstEnforced: boolean;
	lastUsedAt: string | null;
	lastResetDateIst: string;
	canUsePaidFallback: boolean;
	blockReason: string | null;
}

// ── AI Error Deduplication Map ──────────────────────────────────────────────
// Prevents log floods when background jobs repeatedly hit rate limits or provider
// glitches. Intermediate retries are logged to logger.warn, while errorLedger
// entries are throttled to at most once per 2 minutes per provider/model.
const seenAiErrors = new Map<string, number>();

function logAiProviderErrorThrottled(
	provider: string,
	model: string,
	error: any,
	status: any,
	attempt: number,
	contextMeta: Record<string, unknown>,
): void {
	const minuteBucket = Math.floor(Date.now() / 120_000); // 2-minute bucket
	const key = `${provider}:${model}:${String(status)}:${error.message?.slice(0, 60)}`;
	if (seenAiErrors.get(key) === minuteBucket) return;
	seenAiErrors.set(key, minuteBucket);
	if (seenAiErrors.size > 200) seenAiErrors.clear();

	errorTrackingService
		.ingestError({
			source: "AIService",
			severity: "medium",
			errorCode: `AI_PROVIDER_ERROR_${provider.toUpperCase()}`,
			message: `AI provider ${provider} (${model}) failed: ${error.message}`,
			stack: error.stack,
			context: {
				module: "AIService",
				metadata: {
					...contextMeta,
					provider,
					model,
					status,
					attempt,
				},
			},
		})
		.catch(() => {});
}

export class AIService {
	private usageMetrics: AIUsageMetrics[] = [];
	private _defaultProvider: AIProvider = "gemini"; // Groq free TPD (100K) exhausts daily; Gemini has no hard TPD cap
	private _defaultModel: AIModel = "gemini-2.5-flash";

	private providerStatus: Record<
		AIProvider,
		{ healthy: boolean; lastErrorTime: number }
	> = {
		openai: { healthy: true, lastErrorTime: 0 },
		"openai-direct": { healthy: true, lastErrorTime: 0 },
		gemini: { healthy: true, lastErrorTime: 0 },
		groq: { healthy: true, lastErrorTime: 0 },
		cerebras: { healthy: true, lastErrorTime: 0 },
		sambanova: { healthy: true, lastErrorTime: 0 },
		mistral: { healthy: true, lastErrorTime: 0 },
		nvidia: { healthy: true, lastErrorTime: 0 },
		cloudflare: { healthy: true, lastErrorTime: 0 },
		openrouter: { healthy: true, lastErrorTime: 0 },
		anthropic: { healthy: true, lastErrorTime: 0 },
	};
	private COOL_DOWN_MS = 5 * 60 * 1000; // 5 minutes cool-down for 429s

	// ── Proactive 98% Free-Tier Daily Budget Guard (avoids 429 storms before paid fallback) ──
	private readonly FREE_TIER_CAP_RATIO = 0.98;
	private freeTierUsage = {
		lastResetDateIst: new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split("T")[0],
		providers: {
			gemini: {
				dailyRequestLimit: 500, // Free tier 500 RPD -> 98% cap = 490
				dailyTokenLimit: 1_000_000,
				usedRequests: 0,
				usedTokens: 0,
			},
			groq: {
				dailyRequestLimit: 14_400,
				dailyTokenLimit: 200_000, // Free tier 200K TPD -> 98% cap = 196,000
				usedRequests: 0,
				usedTokens: 0,
			},
			cerebras: {
				dailyRequestLimit: 14_400,
				dailyTokenLimit: 1_000_000, // Free tier 1M TPD -> 98% cap = 980,000
				usedRequests: 0,
				usedTokens: 0,
			},
			sambanova: {
				dailyRequestLimit: 500, // 98% cap = 490 RPD
				dailyTokenLimit: 500_000, // 98% cap = 490,000 TPD
				usedRequests: 0,
				usedTokens: 0,
			},
			mistral: {
				dailyRequestLimit: 500, // 98% cap = 490 RPD
				dailyTokenLimit: 1_000_000, // 98% cap = 980,000 TPD
				usedRequests: 0,
				usedTokens: 0,
			},
			nvidia: {
				dailyRequestLimit: 500, // 98% cap = 490 RPD
				dailyTokenLimit: 500_000, // 98% cap = 490,000 TPD
				usedRequests: 0,
				usedTokens: 0,
			},
			cloudflare: {
				dailyRequestLimit: 300, // ~10K neurons/day -> 98% cap = 294
				dailyTokenLimit: 500_000,
				usedRequests: 0,
				usedTokens: 0,
			},
		} as Record<
			string,
			{
				dailyRequestLimit: number;
				dailyTokenLimit: number;
				usedRequests: number;
				usedTokens: number;
			}
		>,
	};

	private syncFreeTierDailyWindow(): void {
		const todayIst = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split("T")[0];
		if (this.freeTierUsage.lastResetDateIst !== todayIst) {
			for (const entry of Object.values(this.freeTierUsage.providers)) {
				entry.usedRequests = 0;
				entry.usedTokens = 0;
			}
			this.freeTierUsage.lastResetDateIst = todayIst;
		}
	}

	private isFreeTierCapReached(provider: AIProvider): boolean {
		this.syncFreeTierDailyWindow();
		const entry = this.freeTierUsage.providers[provider];
		if (!entry) return false;
		const reqCap = Math.floor(entry.dailyRequestLimit * this.FREE_TIER_CAP_RATIO);
		const tokCap = Math.floor(entry.dailyTokenLimit * this.FREE_TIER_CAP_RATIO);
		return entry.usedRequests >= reqCap || entry.usedTokens >= tokCap;
	}

	private recordFreeTierUsage(provider: AIProvider, totalTokens: number): void {
		this.syncFreeTierDailyWindow();
		const entry = this.freeTierUsage.providers[provider];
		if (!entry) return;
		entry.usedRequests += 1;
		entry.usedTokens += Math.max(0, Math.round(totalTokens || 0));
		if (this.isFreeTierCapReached(provider)) {
			logger.warn(
				`[AIService] Proactive 98% free-tier cap reached for ${provider} (${entry.usedRequests}/${entry.dailyRequestLimit} req, ${entry.usedTokens}/${entry.dailyTokenLimit} tok) — rotating to next provider`,
				{
					event: "AI_FREE_TIER_CAP_REACHED",
					provider,
					used_requests: entry.usedRequests,
					used_tokens: entry.usedTokens,
					cap_ratio: this.FREE_TIER_CAP_RATIO,
				},
			);
		}
	}

	public getFreeTierBudgetStatus() {
		this.syncFreeTierDailyWindow();
		return {
			capRatio: this.FREE_TIER_CAP_RATIO,
			lastResetDateIst: this.freeTierUsage.lastResetDateIst,
			providers: Object.fromEntries(
				Object.entries(this.freeTierUsage.providers).map(([name, e]) => [
					name,
					{
						...e,
						requestCap98: Math.floor(e.dailyRequestLimit * this.FREE_TIER_CAP_RATIO),
						tokenCap98: Math.floor(e.dailyTokenLimit * this.FREE_TIER_CAP_RATIO),
						requestUtilizationPct: Number(((e.usedRequests / e.dailyRequestLimit) * 100).toFixed(1)),
						tokenUtilizationPct: Number(((e.usedTokens / e.dailyTokenLimit) * 100).toFixed(1)),
						capped: this.isFreeTierCapReached(name as AIProvider),
					},
				]),
			),
		};
	}

	// ── OpenAI $20 Paid Fallback Budget Guard (managed by Iris-CFO Desk) ──
	private openAiBudget = {
		totalCreditsUsd: 20.0,
		totalCapUsd: 18.0, // Keep $2.00 safety buffer
		dailyCapUsd: 0.5, // Judicious daily cap (~145 full POTD runs/day on gpt-5-nano)
		totalSpendUsd: 0,
		dailySpendUsd: 0,
		dailyRequests: 0,
		totalRequests: 0,
		paused: false,
		lastUsedAt: null as string | null,
		lastResetDateIst: new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split("T")[0],
	};

	private syncOpenAiDailyWindow(): void {
		const todayIst = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split("T")[0];
		if (this.openAiBudget.lastResetDateIst !== todayIst) {
			this.openAiBudget.dailySpendUsd = 0;
			this.openAiBudget.dailyRequests = 0;
			this.openAiBudget.lastResetDateIst = todayIst;
		}
	}

	private estimateOpenAiCostUsd(model: string, promptTokens: number, completionTokens: number): number {
		// Per-1M token rates (USD)
		const rates: Record<string, { inPerM: number; outPerM: number }> = {
			"gpt-5-nano": { inPerM: 0.05, outPerM: 0.4 },
			"gpt-4.1-nano": { inPerM: 0.1, outPerM: 0.4 },
			"gpt-4o-mini": { inPerM: 0.15, outPerM: 0.6 },
			"gpt-4o": { inPerM: 2.5, outPerM: 10.0 },
		};
		const r = rates[model] ?? rates["gpt-5-nano"];
		return (promptTokens / 1_000_000) * r.inPerM + (completionTokens / 1_000_000) * r.outPerM;
	}

	private recordOpenAiSpend(model: string, promptTokens: number, completionTokens: number): void {
		this.syncOpenAiDailyWindow();
		const cost = this.estimateOpenAiCostUsd(model, promptTokens, completionTokens);
		this.openAiBudget.dailySpendUsd = Number((this.openAiBudget.dailySpendUsd + cost).toFixed(6));
		this.openAiBudget.totalSpendUsd = Number((this.openAiBudget.totalSpendUsd + cost).toFixed(6));
		this.openAiBudget.dailyRequests += 1;
		this.openAiBudget.totalRequests += 1;
		this.openAiBudget.lastUsedAt = new Date().toISOString();
	}

	public getOpenAIBudgetStatus(): OpenAIBudgetStatus {
		this.syncOpenAiDailyWindow();
		const remaining = Math.max(0, Number((this.openAiBudget.totalCreditsUsd - this.openAiBudget.totalSpendUsd).toFixed(4)));
		let blockReason: string | null = null;
		if (this.openAiBudget.paused) blockReason = "Paused by Iris-CFO Executive Desk";
		else if (this.openAiBudget.dailySpendUsd >= this.openAiBudget.dailyCapUsd) blockReason = "Daily spend cap reached";
		else if (this.openAiBudget.totalSpendUsd >= this.openAiBudget.totalCapUsd) blockReason = "Total safety cap reached";

		return {
			totalCreditsUsd: this.openAiBudget.totalCreditsUsd,
			totalCapUsd: this.openAiBudget.totalCapUsd,
			dailyCapUsd: this.openAiBudget.dailyCapUsd,
			totalSpendUsd: Number(this.openAiBudget.totalSpendUsd.toFixed(4)),
			dailySpendUsd: Number(this.openAiBudget.dailySpendUsd.toFixed(4)),
			remainingCreditsUsd: remaining,
			dailyRequests: this.openAiBudget.dailyRequests,
			totalRequests: this.openAiBudget.totalRequests,
			paused: this.openAiBudget.paused,
			fallbackModel: "gpt-5-nano",
			freeTierFirstEnforced: true,
			lastUsedAt: this.openAiBudget.lastUsedAt,
			lastResetDateIst: this.openAiBudget.lastResetDateIst,
			canUsePaidFallback: blockReason === null,
			blockReason,
		};
	}

	public updateOpenAIBudgetConfig(patch: {
		dailyCapUsd?: number;
		totalCapUsd?: number;
		paused?: boolean;
	}): OpenAIBudgetStatus {
		if (typeof patch.dailyCapUsd === "number" && Number.isFinite(patch.dailyCapUsd)) {
			this.openAiBudget.dailyCapUsd = Math.max(0, Math.min(this.openAiBudget.totalCreditsUsd, patch.dailyCapUsd));
		}
		if (typeof patch.totalCapUsd === "number" && Number.isFinite(patch.totalCapUsd)) {
			this.openAiBudget.totalCapUsd = Math.max(0, Math.min(this.openAiBudget.totalCreditsUsd, patch.totalCapUsd));
		}
		if (typeof patch.paused === "boolean") {
			this.openAiBudget.paused = patch.paused;
		}
		logger.info("[AIService] OpenAI fallback budget updated", {
			event: "OPENAI_BUDGET_CONFIG_UPDATED",
			...this.getOpenAIBudgetStatus(),
		});
		return this.getOpenAIBudgetStatus();
	}

	public resetOpenAIDailySpend(): OpenAIBudgetStatus {
		this.openAiBudget.dailySpendUsd = 0;
		this.openAiBudget.dailyRequests = 0;
		this.openAiBudget.lastResetDateIst = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split("T")[0];
		return this.getOpenAIBudgetStatus();
	}

	/**
	 * Per-provider concurrency limiter.
	 * Caps simultaneous in-flight requests to prevent 429 flood storms.
	 * When the cap is hit, callers await a slot instead of retrying.
	 */
	private readonly MAX_CONCURRENCY: Record<AIProvider, number> = {
		gemini: 10, // Generous — large free quota
		groq: 8, // Free tier TPM limit is generous but TPD is finite
		cerebras: 5, // Free tier is narrow — cap tightly
		sambanova: 5,
		mistral: 4,
		nvidia: 5,
		cloudflare: 6,
		openrouter: 6, // Free tier rate limits: 20 RPM
		anthropic: 4,
		openai: 4,
		"openai-direct": 4,
	};
	private readonly inflight: Map<AIProvider, number> = new Map();

	private getInflight(p: AIProvider): number {
		return this.inflight.get(p) ?? 0;
	}

	/**
	 * Acquire a concurrency slot for `provider`. Waits (up to 12s in 200ms
	 * increments) if the cap is already hit. Returns true when a slot was
	 * acquired, false if we timed out.
	 */
	private async acquireSlot(
		provider: AIProvider,
	): Promise<boolean> {
		const cap = this.MAX_CONCURRENCY[provider] ?? 8;
		const deadline = Date.now() + 12_000;
		while (this.getInflight(provider) >= cap) {
			if (Date.now() > deadline) {
				logger.warn(`[AIService] Concurrency cap (${cap}) hit for ${provider} — skipping after wait`, {
					event: "AI_CONCURRENCY_CAP_HIT", provider, cap, latency_ms: 12000,
				});
				return false;
			}
			await new Promise((r) => setTimeout(r, 200));
		}
		this.inflight.set(provider, this.getInflight(provider) + 1);
		return true;
	}

	private releaseSlot(provider: AIProvider): void {
		const n = this.getInflight(provider);
		if (n > 0) this.inflight.set(provider, n - 1);
	}

	private isProviderHealthy(provider: AIProvider): boolean {
		if (this.isFreeTierCapReached(provider)) return false;
		const status = this.providerStatus[provider] as {
			healthy: boolean;
			lastErrorTime: number;
			cooldownMs?: number;
		};
		if (status.healthy) return true;
		const effectiveCooldown = status.cooldownMs ?? this.COOL_DOWN_MS;
		if (Date.now() - status.lastErrorTime > effectiveCooldown) {
			status.healthy = true;
			status.cooldownMs = undefined;
			return true;
		}
		return false;
	}

	private markProviderUnhealthy(provider: AIProvider, cooldownMs?: number) {
		const effectiveCooldown = cooldownMs ?? this.COOL_DOWN_MS;
		logger.warn(
			`[AIService] Marking ${provider} as unhealthy (cool-down ${Math.round(effectiveCooldown / 60000)}m)`,
			{
				event: "AI_PROVIDER_UNHEALTHY",
				provider,
				cooldown_ms: effectiveCooldown,
				status: "unhealthy",
			},
		);
		this.providerStatus[provider] = {
			healthy: false,
			lastErrorTime: Date.now(),
			...(cooldownMs ? { cooldownMs } : {}),
		} as typeof this.providerStatus[AIProvider];
	}

	setDefaultProvider(provider: AIProvider) {
		this._defaultProvider = provider;
		const defaultModels: Partial<Record<AIProvider, AIModel>> = {
			gemini: "gemini-2.5-flash-lite",
			groq: "openai/gpt-oss-120b",
			cerebras: "llama-3.3-70b",
			cloudflare: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
			anthropic: "claude-3-5-haiku-20241022",
			openai: "gpt-4o-mini",
			"openai-direct": "gpt-4o",
		};
		this._defaultModel = defaultModels[provider] ?? "openai/gpt-oss-120b";
		logger.info(`[AIService] Default provider switched to: ${provider} (model: ${this._defaultModel})`, {
			event: "AI_PROVIDER_SWITCHED", provider, model: this._defaultModel, status: "success",
		});
	}

	getDefaultProvider(): { provider: AIProvider; model: AIModel } {
		return { provider: this._defaultProvider, model: this._defaultModel };
	}

	/**
	 * Log prompt usage to audit table
	 */
	private async logPromptUsage(
		promptName: string,
		version: string,
		responseContent: string,
		userId?: string,
		feature?: string,
	): Promise<void> {
		try {
			const { db } = await import("../db");
			const { aiPromptVersions } = await import("@shared/schema");
			const hash = crypto
				.createHash("sha256")
				.update(responseContent.slice(0, 500))
				.digest("hex");
			await db.insert(aiPromptVersions).values({
				promptName,
				version,
				userId,
				feature,
				responsePreviewHash: hash,
			});
		} catch (err: any) {
			logger.warn("[AIService] Failed to log prompt usage", { event: "PROMPT_USAGE_LOG_ERROR", error: err.message });
		}
	}

	/**
	 * Convenience method for single prompt completion
	 */
	async generateResponse(
		prompt: string,
		options: AIServiceOptions = {},
	): Promise<string> {
		const messages: ChatMessage[] = [{ role: "user", content: prompt }];
		const result = await this.chat(messages, options);
		return result.content;
	}

	/**
	 * Check for model availability
	 */
	isGpt52Available(): boolean {
		return false; // OpenAI disabled — using Gemini free tier
	}

	/**
	 * Chat completion with automatic fallback
	 * the newest OpenAI model is "gpt-4o" which was released August 7, 2025. do not change this unless explicitly requested by the user
	 */
	async chat(
		messages: ChatMessage[],
		options: AIServiceOptions = {},
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		const {
			provider: defaultProvider = this._defaultProvider,
			model: defaultModel = this._defaultModel,
			temperature = 0.7,
			maxTokens = 8192,
			stream = false,
			capability,
			promptName,
			userId,
			feature,
		} = options;

		// Capability-based model selection
		let initialProvider = defaultProvider;
		let initialModel = defaultModel;

		// Capability → latency-first model selection
		// Empirical latency from live probe (2026-07-05):
		//   Groq llama-3.1-8b-instant       106ms  ← fastest overall
		//   Groq qwen/qwen3-32b             118ms
		//   Groq llama-3.3-70b-versatile    267ms
		//   Groq llama-4-scout-17b          275ms
		//   Cerebras zai-glm-4.7            373ms
		//   Cerebras gpt-oss-120b           581ms  ← best quality
		//   Cloudflare llama-3.3-70b        588ms
		//   Gemini gemini-2.5-flash        1210ms
		//   Gemini gemini-2.5-flash-lite   1590ms
		const cerebras = process.env.CEREBRAS_API_KEY;

		if (capability === AICapability.SUPERIOR) {
			if (gemini) {
				initialProvider = "gemini";
				initialModel = "gemini-2.5-flash";
			} else if (groq && this.isProviderHealthy("groq")) {
				initialProvider = "groq";
				initialModel = "openai/gpt-oss-120b";
			} else if (cerebras && this.isProviderHealthy("cerebras")) {
				initialProvider = "cerebras";
				initialModel = "gpt-oss-120b";
			} else {
				initialProvider = "gemini";
				initialModel = "gemini-2.5-flash";
			}
		} else if (capability === AICapability.OPTIMIZED) {
			if (groq && this.isProviderHealthy("groq")) {
				initialProvider = "groq";
				initialModel = "openai/gpt-oss-20b";
			} else if (gemini) {
				initialProvider = "gemini";
				initialModel = "gemini-2.5-flash";
			} else if (cerebras && this.isProviderHealthy("cerebras")) {
				initialProvider = "cerebras";
				initialModel = "qwen-3.8-27b";
			} else {
				initialProvider = "gemini";
				initialModel = "gemini-2.5-flash";
			}
		} else if (capability === AICapability.STANDARD) {
			if (gemini) {
				initialProvider = "gemini";
				initialModel = "gemini-2.5-flash";
			} else if (groq && this.isProviderHealthy("groq")) {
				initialProvider = "groq";
				initialModel = "openai/gpt-oss-120b";
			} else if (cerebras && this.isProviderHealthy("cerebras")) {
				initialProvider = "cerebras";
				initialModel = "gpt-oss-120b";
			} else {
				initialProvider = "gemini";
				initialModel = "gemini-2.5-flash";
			}
		}

		// Two capability-aware fallback chains:
		//   SPEED chain (OPTIMIZED): Groq Qwen 27b → Groq 20b → Gemini 3.5 Lite → Gemini 2.5 Lite → Gemini 3.5 Flash → Gemini 2.5 Flash → Groq 120b → Cerebras → Cloudflare → OpenAI gpt-5-nano (safety net)
		//   QUALITY chain (SUPERIOR/STANDARD): Gemini 2.5 Flash → Gemini 3.5 Flash → Gemini 2.5 Lite → Gemini 3.5 Lite → Groq 120b → Groq 20b → Groq Qwen 27b → Cerebras → Cloudflare → OpenAI gpt-5-nano (safety net)
		const speedFallbackChain: { provider: AIProvider; model: AIModel }[] = [
			{ provider: "groq", model: "qwen/qwen3.8-27b" },
			{ provider: "groq", model: "openai/gpt-oss-20b" },
			{ provider: "gemini", model: "gemini-3.5-flash-lite" },
			{ provider: "gemini", model: "gemini-2.5-flash-lite" },
			{ provider: "gemini", model: "gemini-3.5-flash" },
			{ provider: "gemini", model: "gemini-2.5-flash" },
			{ provider: "groq", model: "openai/gpt-oss-120b" },
			{ provider: "nvidia", model: "nvidia/nemotron-3.5-lightning-30b-a3b" },
			{ provider: "cloudflare", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" },
			{ provider: "cerebras", model: "qwen-3.8-27b" },
			{ provider: "cerebras", model: "gpt-oss-120b" },
			{ provider: "sambanova", model: "gpt-oss-120b" },
			{ provider: "mistral", model: "mistral-small-latest" },
			{ provider: "openrouter", model: "nvidia/nemotron-3.5-lightning:free" },
			{ provider: "openrouter", model: "liquid/lfm-3-1.7b:free" },
			{ provider: "openai-direct", model: "gpt-5-nano" },
		];

		const qualityFallbackChain: { provider: AIProvider; model: AIModel }[] = [
			{ provider: "gemini", model: "gemini-2.5-flash" },
			{ provider: "gemini", model: "gemini-3.5-flash" },
			{ provider: "gemini", model: "gemini-2.5-flash-lite" },
			{ provider: "gemini", model: "gemini-3.5-flash-lite" },
			{ provider: "groq", model: "openai/gpt-oss-120b" },
			{ provider: "groq", model: "openai/gpt-oss-20b" },
			{ provider: "groq", model: "qwen/qwen3.8-27b" },
			{ provider: "nvidia", model: "nvidia/nemotron-3.5-lightning-30b-a3b" },
			{ provider: "cloudflare", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" },
			{ provider: "cerebras", model: "gpt-oss-120b" },
			{ provider: "sambanova", model: "gpt-oss-120b" },
			{ provider: "mistral", model: "mistral-small-latest" },
			{ provider: "openrouter", model: "nvidia/nemotron-3.5-lightning:free" },
			{ provider: "openrouter", model: "liquid/lfm-3-1.7b:free" },
			{ provider: "openai-direct", model: "gpt-5-nano" },
		];

		const fallbackChain =
			capability === AICapability.OPTIMIZED ? speedFallbackChain : qualityFallbackChain;

		// DPDP Act 2023 Central LLM Egress Firewall: sanitize ALL outbound messages before provider routing
		const redactedFieldsSet = new Set<string>();
		const sanitizedMessages: ChatMessage[] = messages.map((m) => {
			if (typeof m.content !== "string") return m;
			const { sanitized, maskedFields } = faspAiGuardrailService.sanitizeInbound(
				m.content,
			);
			for (const f of maskedFields) redactedFieldsSet.add(f);
			return { ...m, content: sanitized };
		});
		const containsRedactedPii = Array.from(redactedFieldsSet).some(
			(f) => f !== "PromptInjection",
		);
		if (redactedFieldsSet.size > 0) {
			logger.warn("[AIService] Central LLM PII/Injection firewall redacted outbound content", {
				event: "LLM_PII_FIREWALL_REDACTED",
				user_id: userId || "system",
				redacted_categories: Array.from(redactedFieldsSet),
				feature: feature || "chat",
			});
		}

		// Put the selected initial provider first, dedupe the rest, and enforce DPDP provider policy
		const rawChain = [
			{ provider: initialProvider, model: initialModel },
			...fallbackChain.filter(
				(p) => !(p.provider === initialProvider && p.model === initialModel),
			),
		];
		const filteredChain = filterCompliantProviderChain(
			rawChain,
			containsRedactedPii,
			process.env.NODE_ENV === "production",
		);
		const finalChain = filteredChain.length > 0 ? filteredChain : rawChain.filter((p) => ENTERPRISE_PII_SAFE_PROVIDERS.has(p.provider));

		let lastError: Error | null = null;
		const MAX_RETRIES = 1; // Reduced since we have fallback

		for (const { provider, model } of finalChain) {
			if (!this.isProviderHealthy(provider)) {
				logger.info(`[AIService] Skipping unhealthy provider: ${provider}`, {
					event: "AI_PROVIDER_SKIPPED", provider, status: "unhealthy",
				});
				continue;
			}

			if (provider === "openai" || provider === "openai-direct") {
				const budget = this.getOpenAIBudgetStatus();
				if (!budget.canUsePaidFallback) {
					logger.warn(`[AIService] OpenAI paid fallback blocked: ${budget.blockReason}`, {
						event: "OPENAI_BUDGET_GUARD_BLOCKED",
						...budget,
					});
					continue;
				}
			}

			// Acquire a concurrency slot (waits if provider is at cap)
			const slotGranted = await this.acquireSlot(provider);
			if (!slotGranted) continue; // skip this provider if timed out

			let attempt = 0;
			while (attempt <= MAX_RETRIES) {
				try {
					logger.info(`[AIService] Attempting chat with ${provider} (${model}) [Attempt ${attempt + 1}]`, {
						event: "AI_CHAT_ATTEMPT", provider, model, attempt: attempt + 1,
					});

					let result: { content: string; usage: AIUsageMetrics };

					if (provider === "openai" || provider === "openai-direct") {
						result = await this.chatWithOpenAI(
							sanitizedMessages,
							model,
							temperature,
							maxTokens,
							stream,
						);
					} else if (provider === "groq" && groq) {
						result = await this.chatWithGroq(
							sanitizedMessages,
							model,
							temperature,
							maxTokens,
						);
					} else if (provider === "cerebras" && cerebras) {
						result = await this.chatWithCerebras(
							sanitizedMessages,
							model,
							temperature,
							maxTokens,
						);
					} else if (provider === "sambanova" && sambanova) {
						result = await this.chatWithOpenAICompatibleProvider(
							sambanova,
							"sambanova",
							SAMBANOVA_DEFAULT_MODEL,
							sanitizedMessages,
							temperature,
							maxTokens,
						);
					} else if (provider === "mistral" && mistral) {
						result = await this.chatWithOpenAICompatibleProvider(
							mistral,
							"mistral",
							MISTRAL_DEFAULT_MODEL,
							sanitizedMessages,
							temperature,
							maxTokens,
						);
					} else if (provider === "nvidia" && nvidia) {
						result = await this.chatWithOpenAICompatibleProvider(
							nvidia,
							"nvidia",
							NVIDIA_DEFAULT_MODEL,
							sanitizedMessages,
							temperature,
							maxTokens,
						);
					} else if (provider === "cloudflare" && cloudflare) {
						result = await this.chatWithCloudflare(
							sanitizedMessages,
							model,
							temperature,
							maxTokens,
						);
					} else if (provider === "openrouter" && openrouter) {
						result = await this.chatWithOpenRouter(
							sanitizedMessages,
							model,
							temperature,
							maxTokens,
						);
					} else if (provider === "gemini" && gemini) {
						result = await this.chatWithGemini(
							sanitizedMessages,
							model,
							temperature,
							maxTokens,
							options,
						);
					} else if (provider === "anthropic" && anthropicApiKey) {
						result = await this.chatWithAnthropic(
							sanitizedMessages,
							model,
							temperature,
							maxTokens,
						);
					} else {
						// Provider not configured — skip silently, try next in chain
						logger.info(`[AIService] Provider '${provider}' not configured, skipping`, {
							event: "AI_PROVIDER_NOT_CONFIGURED", provider,
						});
						break;
					}

					if (promptName) {
						try {
							const { ALL_PROMPTS } = await import("../ai/prompts/registry");
							const prompt = ALL_PROMPTS[promptName];
							if (prompt) {
								this.logPromptUsage(
									promptName,
									prompt.version,
									result.content,
									userId,
									feature,
								).catch(() => {});
							}
						} catch {
							// Registry not available; skip logging
						}
					}

					this.releaseSlot(provider);
					const usedTokens =
						(result.usage?.promptTokens ?? 0) +
						(result.usage?.completionTokens ?? 0);
					this.recordFreeTierUsage(provider, usedTokens);

					// Self-healing: If provider was previously unhealthy, restore it and auto-resolve open errors
					if (this.providerStatus[provider] && !this.providerStatus[provider].healthy) {
						this.providerStatus[provider].healthy = true;
						errorTrackingService
							.bulkUpdateErrorStatus({
								errorCode: `AI_PROVIDER_ERROR_${provider.toUpperCase()}`,
								targetStatus: "resolved",
								userId: "system_auto_heal",
								resolutionNote: `Auto-healed: Provider ${provider} recovered and served successful inference`,
							})
							.catch(() => {});
					}
					// ── H2: AI_ADVICE_GENERATED — FASP-AI v3.0 mandatory audit log ──────
					// Every AI output that reaches a user/advisor must be logged with:
					// model_version, timestamp, user_id, feature, output length.
					// This fires on the single central success path for all chat() calls.
					logger.info("[AIService] AI advisory output generated", {
						event:           "AI_ADVICE_GENERATED",
						user_id:         userId ?? "anonymous",
						feature:         feature ?? "unknown",
						provider,
						model,
						model_version:   model,
						output_chars:    result.content?.length ?? 0,
						prompt_tokens:   result.usage?.promptTokens ?? 0,
						completion_tokens: result.usage?.completionTokens ?? 0,
						attempt,
						disclaimer_note: "AI output is decision support only. Requires advisor/user confirmation before action.",
						timestamp:       new Date().toISOString(),
						status:          "success",
					});
					return result;
				} catch (error: any) {
					if (attempt >= MAX_RETRIES) this.releaseSlot(provider);
					lastError = error;
					const status =
						error.status ||
						error.statusCode ||
						(error.response ? error.response.status : "N/A");

					const is402 =
						error.status === 402 ||
						error.message?.includes("402") ||
						error.message?.includes("PAYMENT_METHOD_REQUIRED") ||
						error.message?.includes("billing_no_api_budget_configured");

					if (is402) {
						this.markProviderUnhealthy(provider, 6 * 60 * 60 * 1000); // 6h cooldown for billing-blocked providers
						this.releaseSlot(provider);
						break;
					}

					const is429 =
						error.status === 429 ||
						error.message?.includes("429") ||
						error.message?.toLowerCase().includes("quota") ||
						error.message?.toLowerCase().includes("rate limit");

					const hasFallbackRemaining = finalChain.length > 1;
					if (is429 && hasFallbackRemaining) {
						logger.warn(
							`[AIService] ${provider} (${model}) rate-limited [Status: ${status}], failing over to next provider`,
							{
								event: "AI_PROVIDER_RATE_LIMITED",
								provider,
								model,
								status,
								attempt,
								feature,
								user_id: userId,
							},
						);
					} else {
						logger.error(`[AIService] ${provider} (${model}) failed [Status: ${status}]: ${error.message}`, {
							event: "AI_PROVIDER_ERROR", provider, model, status, attempt, feature, user_id: userId, error: error.message,
						});
					}

					if (is429) {
						const msg = String(error.message || "");
						const isDailyQuota =
							msg.includes("PerDay") ||
							msg.toLowerCase().includes("per day") ||
							msg.includes("TPD") ||
							msg.includes("RESOURCE_EXHAUSTED");
						const isQuotaExhausted =
							isDailyQuota || msg.toLowerCase().includes("quota");
						// Fast-fail straight to fallback providers instead of sleeping 3s inside latency-sensitive flows
						if (isQuotaExhausted || hasFallbackRemaining || attempt >= MAX_RETRIES) {
							if (isQuotaExhausted || attempt >= MAX_RETRIES) {
								const cooldownMs = isDailyQuota ? 30 * 60 * 1000 : this.COOL_DOWN_MS;
								this.markProviderUnhealthy(provider, cooldownMs);
							}
							if (!hasFallbackRemaining) {
								logAiProviderErrorThrottled(provider, model, error, status, attempt, {
									capability,
									feature,
									options,
								});
							}
							this.releaseSlot(provider);
							break; // Immediately advance to next provider in chain
						}
						const delay = (attempt + 1) * 1000;
						await new Promise((resolve) => setTimeout(resolve, delay));
						attempt++;
						continue;
					}

					// Non-429 or non-retryable failure: ingest throttled error
					logAiProviderErrorThrottled(provider, model, error, status, attempt, {
						capability,
						feature,
						options,
					});

					logger.error(`[AIService] ${provider} failed (non-retryable or max retries)`, {
						event: "AI_PROVIDER_FAILED", provider, model, error: error.message, user_id: userId, feature,
					});
					this.releaseSlot(provider);
					break; // Move to next provider in chain
				}
			}
		}

		const errorMessage = `AI Service: All providers failed. Last error: ${lastError?.message}`;

		// Log critical failure to error tracking
		await errorTrackingService
			.ingestError({
				source: "server",
				severity: "high",
				errorCode: "AI_SERVICE_ALL_FAILED",
				message: errorMessage,
				stack: lastError?.stack,
				context: {
					module: "ai-service",
					userId,
					metadata: {
						options,
						initialProvider,
						initialModel,
						fallbackChainSize: fallbackChain.length,
					},
				},
			})
			.catch((err) =>
				logger.error("[AIService] Failed to log error to ErrorTrackingService", {
					event: "ERROR_TRACKING_LOG_FAILURE", error: String(err),
				}),
			);

		throw new Error(errorMessage);
	}

	/**
	 * Streaming chat completion
	 * the newest OpenAI model is "gpt-4o" which was released August 7, 2025. do not change this unless explicitly requested by the user
	 */
	async streamChat(
		messages: ChatMessage[],
		onChunk: (chunk: string) => void,
		options: AIServiceOptions = {},
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		const {
			provider: defaultProvider = this._defaultProvider,
			model: defaultModel = this._defaultModel,
			temperature = 0.7,
			maxTokens = 8192,
			capability,
		} = options;

		let initialProvider = defaultProvider;
		let initialModel = defaultModel;

		if (capability === AICapability.SUPERIOR) {
			if (gemini) {
				initialProvider = "gemini";
				initialModel = "gemini-2.5-flash";
			} else if (groq) {
				initialProvider = "groq";
				initialModel = "openai/gpt-oss-120b";
			} else {
				initialProvider = "gemini";
				initialModel = "gemini-2.5-flash";
			}
		} else if (capability === AICapability.OPTIMIZED) {
			initialProvider = "groq";
			initialModel = "openai/gpt-oss-20b";
		} else if (capability === AICapability.STANDARD) {
			initialProvider = gemini ? "gemini" : "groq";
			initialModel = gemini ? "gemini-2.5-flash" : "openai/gpt-oss-120b";
		}

		const fallbackChain: { provider: AIProvider; model: AIModel }[] = [
			// Gemini — primary reliable provider
			{ provider: "gemini", model: "gemini-2.5-flash" },
			// Groq — 120b & 20b
			{ provider: "groq", model: "openai/gpt-oss-120b" },
			{ provider: "groq", model: "openai/gpt-oss-20b" },
			// Cerebras — fastest inference
			{ provider: "cerebras", model: "llama-3.3-70b" },
			{ provider: "cerebras", model: "llama3.1-8b" },
			{
				provider: "cloudflare",
				model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
			},
		];

		const finalChain = [
			{ provider: initialProvider, model: initialModel },
			...fallbackChain.filter(
				(p) => !(p.provider === initialProvider && p.model === initialModel),
			),
		];

		let lastError: Error | null = null;

		for (const { provider, model } of finalChain) {
			if (!this.isProviderHealthy(provider)) continue;

			try {
				logger.info(`[AIService] Attempting stream with ${provider} (${model})`, {
					event: "AI_STREAM_ATTEMPT", provider, model,
				});

				if (provider === "openai" || provider === "openai-direct") {
					return await this.streamOpenAI(
						messages,
						model,
						temperature,
						maxTokens,
						onChunk,
					);
				}
				if (provider === "gemini" && gemini) {
					return await this.streamGemini(
						messages,
						model,
						temperature,
						maxTokens,
						onChunk,
					);
				}
				if (provider === "groq" && groq) {
					return await this.streamOpenAI(
						messages,
						model,
						temperature,
						maxTokens,
						onChunk,
					);
				}
				if (provider === "cerebras" && cerebras) {
					return await this.streamOpenAI(
						messages,
						model,
						temperature,
						maxTokens,
						onChunk,
					);
				}
				if (provider === "cloudflare" && cloudflare) {
					return await this.streamOpenAI(
						messages,
						model,
						temperature,
						maxTokens,
						onChunk,
					);
				}
				throw new Error(`Provider ${provider} not available for streaming`);
			} catch (error: any) {
				lastError = error;
				logger.error(`[AIService] Streaming ${provider} failed`, {
					event: "AI_STREAM_FAILED", provider, model, error: error.message,
				});
				if (error.status === 429 || error.message?.includes("429")) {
					this.markProviderUnhealthy(provider);
				}
			}
		}

		throw new Error(
			`AI Streaming Service: All providers failed. Last error: ${lastError?.message}`,
		);
	}

	/**
	 * OpenAI chat completion (via Replit AI Integrations - up to gpt-4o.1)
	 */
	private async chatWithOpenAI(
		messages: ChatMessage[],
		model: string,
		temperature: number,
		maxTokens: number,
		stream: boolean,
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		const isReasoningOrGpt5 =
			model.startsWith("o1-") ||
			model.startsWith("o3-") ||
			model.startsWith("o4-") ||
			model.startsWith("gpt-5");
		const client = openaiDirect || openaiIntegrations;
		if (!client) {
			throw new Error(
				"OpenAI provider not configured — set OPENAI_API_KEY or AI_INTEGRATIONS_OPENAI_API_KEY",
			);
		}
		const response = await client.chat.completions.create({
			model,
			messages,
			temperature: isReasoningOrGpt5 ? undefined : temperature,
			max_completion_tokens: isReasoningOrGpt5 ? maxTokens : undefined,
			max_tokens: !isReasoningOrGpt5 ? maxTokens : undefined,
			stream: false,
		});

		// Ensure content is always a string
		let content = response.choices[0]?.message?.content || "";
		if (typeof content !== "string") {
			logger.warn("[AIService] OpenAI returned non-string content, converting to JSON", {
				event: "AI_NON_STRING_CONTENT", provider: "openai", model, contentType: typeof content,
			});
			content = JSON.stringify(content);
		}
		const usage: AIUsageMetrics = {
			provider: openaiDirect ? "openai-direct" : "openai",
			model,
			promptTokens: response.usage?.prompt_tokens || 0,
			completionTokens: response.usage?.completion_tokens || 0,
			totalTokens: response.usage?.total_tokens || 0,
			requestId: response.id,
			timestamp: new Date(),
		};

		this.usageMetrics.push(usage);
		this.recordOpenAiSpend(model, usage.promptTokens, usage.completionTokens);
		return { content, usage };
	}

	/**
	 * Groq chat completion — free-tier, OpenAI-compatible (Llama 3.3 70B)
	 * Requires GROQ_API_KEY. Get a free key at https://console.groq.com/keys
	 * Free tier: 14,400 req/day, 6,000 tokens/min, no credit card required
	 */
	private async chatWithGroq(
		messages: ChatMessage[],
		model: string,
		temperature: number,
		maxTokens: number,
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		if (!groq) {
			throw new Error(
				"Groq not configured — set GROQ_API_KEY environment variable",
			);
		}
		// Guard: reject Gemini model names routed here by mistake (Groq doesn't serve them)
		if (model.startsWith("gemini")) {
			throw new Error(`Model '${model}' is a Gemini model — cannot be served by Groq`);
		}
		// Fallback nonexistent or deprecated models to verified GROQ_DEFAULT_MODEL
		const validGroqModels = [
			"openai/gpt-oss-120b",
			"openai/gpt-oss-20b",
			"qwen/qwen3.8-27b",
			"llama-3.3-70b-versatile",
			"llama-3.1-8b-instant",
			"groq/compound",
			"groq/compound-mini",
		];
		// Map deprecated llama-3.3-70b-versatile directly to high-capacity openai/gpt-oss-120b
		let targetModel = model === "llama-3.3-70b-versatile" ? "openai/gpt-oss-120b" : model;
		const groqModel = validGroqModels.includes(targetModel) ? targetModel : GROQ_DEFAULT_MODEL;
		let response;
		try {
			response = await groq.chat.completions.create({
				model: groqModel,
				messages,
				temperature,
				max_tokens: maxTokens,
				stream: false,
			});
		} catch (groqErr: any) {
			if (groqModel !== "openai/gpt-oss-120b" && (groqErr?.status === 404 || groqErr?.message?.includes("does not exist"))) {
				logger.warn(`[AIService] Groq model ${groqModel} 404, falling back to openai/gpt-oss-120b`);
				response = await groq.chat.completions.create({
					model: "openai/gpt-oss-120b",
					messages,
					temperature,
					max_tokens: maxTokens,
					stream: false,
				});
			} else {
				throw groqErr;
			}
		}
		const content = response.choices[0]?.message?.content || "";
		const usage: AIUsageMetrics = {
			provider: "groq",
			model: groqModel,
			promptTokens: response.usage?.prompt_tokens || 0,
			completionTokens: response.usage?.completion_tokens || 0,
			totalTokens: response.usage?.total_tokens || 0,
			requestId: response.id,
			timestamp: new Date(),
		};
		this.usageMetrics.push(usage);
		return { content, usage };
	}

	/**
	 * Cerebras chat — free tier, world's fastest inference (2000+ tok/sec)
	 * OpenAI-compatible. Get free key at: https://cloud.cerebras.ai
	 * Free tier: rate limited but no credit card required
	 */
	private async chatWithCerebras(
		messages: ChatMessage[],
		model: string,
		temperature: number,
		maxTokens: number,
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		if (!cerebras) {
			throw new Error(
				"Cerebras not configured — set CEREBRAS_API_KEY environment variable",
			);
		}
		const cerebrasModel =
			model === "llama3.1-8b"
				? "llama3.1-8b"
				: CEREBRAS_DEFAULT_MODEL;
		const response = await cerebras.chat.completions.create({
			model: cerebrasModel,
			messages,
			temperature,
			max_tokens: maxTokens,
			stream: false,
		});
		const content = response.choices[0]?.message?.content || "";
		const usage: AIUsageMetrics = {
			provider: "cerebras",
			model: cerebrasModel,
			promptTokens: response.usage?.prompt_tokens || 0,
			completionTokens: response.usage?.completion_tokens || 0,
			totalTokens: response.usage?.total_tokens || 0,
			requestId: response.id,
			timestamp: new Date(),
		};
		this.usageMetrics.push(usage);
		return { content, usage };
	}

	/**
	 * Generic OpenAI-compatible chat helper for free-tier providers (SambaNova, Mistral, NVIDIA NIM).
	 */
	private async chatWithOpenAICompatibleProvider(
		client: OpenAI,
		provider: AIProvider,
		model: string,
		messages: ChatMessage[],
		temperature: number,
		maxTokens: number,
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		const response = await client.chat.completions.create({
			model,
			messages: messages as unknown as OpenAI.Chat.Completions.ChatCompletionMessageParam[],
			temperature,
			max_tokens: maxTokens,
			stream: false,
		});
		const content = response.choices[0]?.message?.content || "";
		const usage: AIUsageMetrics = {
			provider,
			model,
			promptTokens: response.usage?.prompt_tokens || 0,
			completionTokens: response.usage?.completion_tokens || 0,
			totalTokens: response.usage?.total_tokens || 0,
			requestId: response.id,
			timestamp: new Date(),
		};
		this.usageMetrics.push(usage);
		return { content, usage };
	}

	/**
	 * Cloudflare Workers AI chat — free forever on Workers free plan
	 * OpenAI-compatible endpoint via AI Gateway.
	 * Get key at: https://dash.cloudflare.com → AI → Workers AI
	 * Requires: CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_KEY
	 */
	private async chatWithCloudflare(
		messages: ChatMessage[],
		model: string,
		temperature: number,
		maxTokens: number,
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		if (!cloudflare) {
			throw new Error(
				"Cloudflare AI not configured — set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_KEY",
			);
		}
		const cfModel = model.startsWith("@cf/") ? model : CLOUDFLARE_DEFAULT_MODEL;
		const response = await cloudflare.chat.completions.create({
			model: cfModel,
			messages,
			temperature,
			max_tokens: maxTokens,
			stream: false,
		});
		const content = response.choices[0]?.message?.content || "";
		const usage: AIUsageMetrics = {
			provider: "cloudflare",
			model: cfModel,
			promptTokens: response.usage?.prompt_tokens || 0,
			completionTokens: response.usage?.completion_tokens || 0,
			totalTokens: response.usage?.total_tokens || 0,
			requestId: response.id || `cf-${Date.now()}`,
			timestamp: new Date(),
		};
		this.usageMetrics.push(usage);
		return { content, usage };
	}

	/**
	 * OpenRouter chat completion — free community models
	 * Requires OPENROUTER_API_KEY.
	 */
	private async chatWithOpenRouter(
		messages: ChatMessage[],
		model: string,
		temperature: number,
		maxTokens: number,
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		if (!openrouter) {
			throw new Error(
				"OpenRouter not configured — set OPENROUTER_API_KEY environment variable",
			);
		}
		const validModels = [
			"nvidia/nemotron-3.5-lightning:free",
			"liquid/lfm-3-1.7b:free",
			"baidu/ernie-5.5-flash-preview:free",
		];
		const orModel = validModels.includes(model) ? model : OPENROUTER_DEFAULT_MODEL;
		const response = await openrouter.chat.completions.create({
			model: orModel,
			messages,
			temperature,
			max_tokens: maxTokens,
			stream: false,
		});
		const content = response.choices[0]?.message?.content || "";
		const usage: AIUsageMetrics = {
			provider: "openrouter",
			model: orModel,
			promptTokens: response.usage?.prompt_tokens || 0,
			completionTokens: response.usage?.completion_tokens || 0,
			totalTokens: response.usage?.total_tokens || 0,
			requestId: response.id || `or-${Date.now()}`,
			timestamp: new Date(),
		};
		this.usageMetrics.push(usage);
		return { content, usage };
	}

	/**
	 * Anthropic Claude — best instruction following, JSON extraction
	 * Requires ANTHROPIC_API_KEY. Get $5 free at: https://console.anthropic.com
	 * Uses Anthropic's native Messages API directly (not OpenAI-compatible)
	 */
	private async chatWithAnthropic(
		messages: ChatMessage[],
		model: string,
		temperature: number,
		maxTokens: number,
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		if (!anthropicApiKey) {
			throw new Error(
				"Anthropic not configured — set ANTHROPIC_API_KEY environment variable",
			);
		}
		const systemMsg = messages.find((m) => m.role === "system")?.content || "";
		const userMsgs = messages
			.filter((m) => m.role !== "system")
			.map((m) => ({
				role: m.role as "user" | "assistant",
				content: m.content,
			}));

		const res = await fetch("https://api.anthropic.com/v1/messages", {
			method: "POST",
			headers: {
				"x-api-key": anthropicApiKey,
				"anthropic-version": "2023-06-01",
				"content-type": "application/json",
			},
			body: JSON.stringify({
				model,
				max_tokens: maxTokens,
				temperature,
				system: systemMsg || undefined,
				messages: userMsgs,
			}),
		});

		if (!res.ok) {
			const err = (await res.json().catch(() => ({}))) as any;
			throw Object.assign(
				new Error(err.error?.message || `Anthropic ${res.status}`),
				{ status: res.status },
			);
		}

		const data = (await res.json()) as any;
		const content = data.content?.[0]?.text || "";
		const usage: AIUsageMetrics = {
			provider: "anthropic",
			model,
			promptTokens: data.usage?.input_tokens || 0,
			completionTokens: data.usage?.output_tokens || 0,
			totalTokens:
				(data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0),
			requestId: data.id || `anthropic-${Date.now()}`,
			timestamp: new Date(),
		};
		this.usageMetrics.push(usage);
		return { content, usage };
	}

	/**
	 * OpenAI streaming chat (via Replit AI Integrations)
	 */
	private async streamOpenAI(
		messages: ChatMessage[],
		model: string,
		temperature: number,
		maxTokens: number,
		onChunk: (chunk: string) => void,
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		const isReasoningOrGpt5 =
			model.startsWith("o1-") ||
			model.startsWith("o3-") ||
			model.startsWith("o4-") ||
			model.startsWith("gpt-5");
		const client = openaiDirect || openaiIntegrations;
		if (!client) {
			throw new Error("OpenAI provider not configured for streaming");
		}
		const stream = await client.chat.completions.create({
			model,
			messages,
			temperature: isReasoningOrGpt5 ? undefined : temperature,
			max_completion_tokens: isReasoningOrGpt5 ? maxTokens : undefined,
			max_tokens: !isReasoningOrGpt5 ? maxTokens : undefined,
			stream: true,
		});

		let fullContent = "";
		let requestId = "";

		for await (const chunk of stream) {
			const content = chunk.choices[0]?.delta?.content || "";
			if (content) {
				fullContent += content;
				onChunk(content);
			}
			if (!requestId && chunk.id) {
				requestId = chunk.id;
			}
		}

		const usage: AIUsageMetrics = {
			provider: openaiDirect ? "openai-direct" : "openai",
			model,
			promptTokens: 0, // Not available in streaming
			completionTokens: 0,
			totalTokens: 0,
			requestId,
			timestamp: new Date(),
		};

		this.usageMetrics.push(usage);
		return { content: fullContent, usage };
	}

	/**
	 * Gemini chat completion
	 */
	private async chatWithGemini(
		messages: ChatMessage[],
		model: string,
		temperature: number,
		maxTokens: number,
		options: AIServiceOptions = {},
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		if (!gemini) {
			throw new Error("Gemini API key not configured");
		}

		// Convert messages to Gemini format
		const systemMessage =
			messages.find((m) => m.role === "system")?.content || "";
		const userMessages = messages.filter((m) => m.role !== "system");
		const prompt = userMessages.map((m) => m.content).join("\n\n");
		const fullPrompt = systemMessage ? `${systemMessage}\n\n${prompt}` : prompt;

		const geminiModel =
			model.includes("gemini") &&
			model !== "gemini-2.5-flash-lite" &&
			model !== "gemini-2.0-flash"
				? model
				: "gemini-2.5-flash";

		let response;
		try {
			response = await gemini.models.generateContent({
				model: geminiModel,
				config: {
					temperature,
					maxOutputTokens: maxTokens,
					responseMimeType: options.json ? "application/json" : "text/plain",
					thinkingConfig: { thinkingBudget: 0 }, // Disable thinking mode — prevents thoughtSignature tokens in JSON responses
				},
				contents: [{ role: "user", parts: [{ text: fullPrompt }] }],
			});
		} catch (geminiErr: any) {
			logger.warn(`[AIService] Gemini ${geminiModel} error: ${geminiErr.message}. Passing to next provider in fallback chain.`);
			throw geminiErr;
		}

		const content = response.text || "";
		const usage: AIUsageMetrics = {
			provider: "gemini",
			model: geminiModel,
			promptTokens: response.usageMetadata?.promptTokenCount || 0,
			completionTokens: response.usageMetadata?.candidatesTokenCount || 0,
			totalTokens: response.usageMetadata?.totalTokenCount || 0,
			requestId: `gemini-${Date.now()}`,
			timestamp: new Date(),
		};
		this.usageMetrics.push(usage);
		return { content, usage };
	}

	/**
	 * Gemini streaming chat
	 */
	private async streamGemini(
		messages: ChatMessage[],
		model: string,
		temperature: number,
		maxTokens: number,
		onChunk: (chunk: string) => void,
	): Promise<{ content: string; usage: AIUsageMetrics }> {
		if (!gemini) {
			throw new Error("Gemini API key not configured");
		}

		// Convert messages to Gemini format
		const systemMessage =
			messages.find((m) => m.role === "system")?.content || "";
		const userMessages = messages.filter((m) => m.role !== "system");
		const prompt = userMessages.map((m) => m.content).join("\n\n");
		const fullPrompt = systemMessage ? `${systemMessage}\n\n${prompt}` : prompt;

		const geminiModel = model.includes("gemini") ? model : "gemini-2.5-flash";

		// Updated for @google/genai SDK structure
		const stream = await gemini.models.generateContentStream({
			model: geminiModel,
			config: {
				temperature,
				maxOutputTokens: maxTokens,
				thinkingConfig: { thinkingBudget: 0 }, // Disable thinking mode for streaming
			},
			contents: [{ role: "user", parts: [{ text: fullPrompt }] }],
		});

		let fullContent = "";
		let finalResponse: any = null;

		for await (const chunk of stream) {
			const chunkText = chunk.text || "";
			fullContent += chunkText;
			onChunk(chunkText);
			finalResponse = chunk;
		}

		const usage: AIUsageMetrics = {
			provider: "gemini",
			model: geminiModel,
			promptTokens: finalResponse?.usageMetadata?.promptTokenCount || 0,
			completionTokens: finalResponse?.usageMetadata?.candidatesTokenCount || 0,
			totalTokens: finalResponse?.usageMetadata?.totalTokenCount || 0,
			requestId: `gemini-stream-${Date.now()}`,
			timestamp: new Date(),
		};

		this.usageMetrics.push(usage);
		return { content: fullContent, usage };
	}

	/**
	 * Get usage statistics
	 */
	getUsageMetrics(): AIUsageMetrics[] {
		return this.usageMetrics;
	}

	/**
	 * Get total cost estimate (rough approximation)
	 */
	getTotalCost(): { openai: number; gemini: number; total: number } {
		let openaiCost = 0;
		let geminiCost = 0;

		this.usageMetrics.forEach((metric) => {
			if (metric.provider === "openai" || metric.provider === "openai-direct") {
				// Rough estimate: $0.01 per 1K tokens
				openaiCost += (metric.totalTokens / 1000) * 0.01;
			} else if (metric.provider === "gemini") {
				// Rough estimate: $0.0005 per 1K tokens
				geminiCost += (metric.totalTokens / 1000) * 0.0005;
			}
		});

		return {
			openai: openaiCost,
			gemini: geminiCost,
			total: openaiCost + geminiCost,
		};
	}

	/**
	 * Clear usage metrics
	 */
	clearMetrics(): void {
		this.usageMetrics = [];
	}

	/**
	 * Get recommended model for complex financial analysis
	 */
	getComplexAnalysisModel(): { provider: AIProvider; model: AIModel } {
		if (this.isGpt52Available() && this.isProviderHealthy("openai-direct")) {
			return { provider: "openai-direct", model: "gpt-4o" };
		}
		return { provider: "gemini", model: "gemini-2.5-flash" };
	}
}

export const aiService = new AIService();

// Export helper for checking GPT-4o.2 availability
export const isGpt52Available = () => aiService.isGpt52Available();
export const getComplexAnalysisModel = () =>
	aiService.getComplexAnalysisModel();
