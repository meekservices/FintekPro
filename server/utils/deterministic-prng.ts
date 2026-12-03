/**
 * Deterministic PRNG utilities for financial simulations and portfolio optimization.
 * Ensures identical inputs always produce identical outputs (GCR v1.0 Section 3.1).
 */

/**
 * Compute a deterministic 32-bit unsigned integer seed from arbitrary JSON-serializable inputs.
 */
export function hashSeedFromInputs(input: unknown): number {
	const raw = typeof input === "string" ? input : JSON.stringify(input ?? "");
	let h = 2166136261 >>> 0;
	for (let i = 0; i < raw.length; i++) {
		h ^= raw.charCodeAt(i);
		h = Math.imul(h, 16777619) >>> 0;
	}
	return h || 1;
}

/**
 * Mulberry32 deterministic pseudo-random number generator returning values in [0, 1).
 */
export function createMulberry32(seed: number): () => number {
	let state = seed >>> 0 || 1;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
