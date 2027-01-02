/* eslint-disable no-console */
// sandbox-config.ts — BSE Sandbox auth utility. console.* intentional for auth diagnostics.
import axios from "axios";
import type { AxiosResponse } from "axios";

let cachedToken: string | null = null;
let tokenExpiry: number = 0;
let baseUrlWarned = false;

/**
 * Purpose: Read SANDBOX_API_KEY dynamically from process.env.
 * Inputs: None.
 * Outputs: Trimmed API key string (empty string when unset).
 * Edge cases: Never logs or exposes the key value.
 */
export function getSandboxApiKey(): string {
	return (process.env.SANDBOX_API_KEY || "").trim();
}

/**
 * Purpose: Read SANDBOX_API_SECRET dynamically from process.env.
 * Inputs: None.
 * Outputs: Trimmed API secret string (empty string when unset).
 * Edge cases: Never logs or exposes the secret value.
 */
export function getSandboxApiSecret(): string {
	return (process.env.SANDBOX_API_SECRET || "").trim();
}

/**
 * Purpose: Resolve the Sandbox.co.in base URL from env or API key prefix.
 * Inputs: None.
 * Outputs: Production URL (https://api.sandbox.co.in) or test URL (https://test-api.sandbox.co.in).
 * Edge cases: Honors explicit SANDBOX_BASE_URL without trailing slash; auto-selects production URL when key starts with key_live_.
 */
export function getSandboxBaseUrl(): string {
	const explicit = process.env.SANDBOX_BASE_URL?.trim();
	if (explicit) return explicit.replace(/\/$/, "");

	const apiKey = getSandboxApiKey();
	if (apiKey.startsWith("key_live_")) {
		return "https://api.sandbox.co.in";
	}

	// Only warn when credentials are configured, and only once per process boot
	if (apiKey && getSandboxApiSecret() && !baseUrlWarned) {
		baseUrlWarned = true;
		console.warn(
			"[Sandbox] SANDBOX_BASE_URL not set — defaulting to test environment (https://test-api.sandbox.co.in). Set SANDBOX_BASE_URL=https://api.sandbox.co.in for production.",
		);
	}
	return "https://test-api.sandbox.co.in";
}

export function getSandboxEnvironment(): "TEST" | "PRODUCTION" {
	const url = getSandboxBaseUrl();
	return url.includes("test-api") ? "TEST" : "PRODUCTION";
}

export function hasSandboxCredentials(): boolean {
	return !!(getSandboxApiKey() && getSandboxApiSecret());
}

export async function getSandboxAccessToken(): Promise<string> {
	if (cachedToken && Date.now() < tokenExpiry) {
		return cachedToken;
	}

	const apiKey = getSandboxApiKey();
	const apiSecret = getSandboxApiSecret();
	if (!apiKey || !apiSecret) {
		console.warn(
			"[Sandbox Auth] API credentials not configured. Returning dummy token for degraded mode.",
		);
		throw new Error("SANDBOX_AUTH_NOT_CONFIGURED: BSE sandbox credentials missing. Set SANDBOX_USER_ID, SANDBOX_PASSWORD env vars.");
	}

	const baseUrl = getSandboxBaseUrl();
	const keyPrefix = apiKey.startsWith("key_live_")
		? "key_live_"
		: apiKey.startsWith("key_test_")
			? "key_test_"
			: apiKey.substring(0, 9);
	console.log(
		`[Sandbox Auth] Authenticating → ${baseUrl}/authenticate (key prefix: ${keyPrefix}...)`,
	);

	let response: AxiosResponse<any>;
	try {
		response = await axios.post(
			`${baseUrl}/authenticate`,
			{},
			{
				headers: {
					"x-api-key": apiKey,
					"x-api-secret": apiSecret,
					"x-api-version": "1.0.0",
					"Content-Type": "application/json",
				},
			},
		);
	} catch (authError: any) {
		const status = authError.response?.status;
		const errData = authError.response?.data;
		console.error(
			`[Sandbox Auth] Authentication failed (HTTP ${status}) → ${baseUrl}`,
			JSON.stringify(errData || authError.message).substring(0, 300),
		);

		if (process.env.NODE_ENV === "production") {
			console.warn(
				"[Sandbox Auth] Production authentication failed. Falling back to dummy token to maintain service availability.",
			);
			throw new Error("SANDBOX_AUTH_FAILED: BSE sandbox authentication failed. Verify SANDBOX_USER_ID and SANDBOX_PASSWORD.");
		}
		throw new Error(
			`Sandbox authentication failed (HTTP ${status}): ${errData?.message || authError.message}`,
		);
	}

	const token =
		response.data?.data?.access_token || response.data?.access_token;
	if (!token) {
		console.error(
			"[Sandbox Auth] Unexpected response structure:",
			JSON.stringify(response.data).substring(0, 200),
		);
		if (process.env.NODE_ENV === "production") {
			throw new Error("SANDBOX_AUTH_MALFORMED: BSE sandbox returned malformed response. Check API endpoint and credentials.");
		}
		throw new Error(
			"Sandbox authentication succeeded but no access_token returned",
		);
	}

	cachedToken = token;
	const expiresIn =
		response.data?.data?.expires_in || response.data?.expires_in || 86400;
	tokenExpiry = Date.now() + (expiresIn - 300) * 1000;

	return cachedToken!;
}

export function clearSandboxToken(): void {
	cachedToken = null;
	tokenExpiry = 0;
}

export function logSandboxInit(serviceName: string): void {
	const env = getSandboxEnvironment();
	const baseUrl = getSandboxBaseUrl();
	const hasCreds = hasSandboxCredentials();

	if (!hasCreds) {
		console.warn(`⚠️ [${serviceName}] Sandbox API credentials not configured`);
		return;
	}

	console.log(
		`✅ [${serviceName}] Initialized (${env} environment → ${baseUrl})`,
	);
}
