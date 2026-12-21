/**
 * Centralized AI Model Registry (FASP-AI v3.0)
 *
 * Single source of truth for LLM model identifiers across Gemini, Groq,
 * Cloudflare Workers AI, and OpenAI fallback tiers. Every model can be
 * overridden via environment variables without a code deployment.
 */

export const AI_MODELS = {
	gemini: {
		/** Default fast/cost-efficient model for advisory, grounding, and extraction */
		flash: process.env.GEMINI_FLASH_MODEL || "gemini-2.5-flash",
		/** High-reasoning model for complex financial synthesis and multi-factor analysis */
		pro: process.env.GEMINI_PRO_MODEL || "gemini-2.5-pro",
		/** Lightweight high-throughput model for simple classification/summarization */
		flashLite: process.env.GEMINI_FLASH_LITE_MODEL || "gemini-2.5-flash-lite",
	},
	groq: {
		/** Primary open-weights fast model */
		versatile: process.env.GROQ_VERSATILE_MODEL || "llama-3.3-70b-versatile",
		/** Ultra-fast lightweight model */
		instant: process.env.GROQ_INSTANT_MODEL || "llama-3.1-8b-instant",
	},
	openai: {
		/** Paid fallback model (gated by Clara-CFO budget controls) */
		fallback: process.env.OPENAI_FALLBACK_MODEL || "gpt-5-nano",
		/** High-capability reasoning model when explicitly requested */
		standard: process.env.OPENAI_STANDARD_MODEL || "gpt-4o-mini",
	},
} as const;

export type GeminiModelTier = keyof typeof AI_MODELS.gemini;
export type GroqModelTier = keyof typeof AI_MODELS.groq;
export type OpenAIModelTier = keyof typeof AI_MODELS.openai;
