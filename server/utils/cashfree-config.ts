/**
 * Cashfree Product-Wise Credential Configuration
 *
 * Cashfree has 6 separate products, each with their own App ID + Secret Key:
 *
 *  CASHFREE_PG_APP_ID / CASHFREE_PG_SECRET_KEY          — Payment Gateway
 *  CASHFREE_SECUREID_APP_ID / CASHFREE_SECUREID_SECRET_KEY — Secure ID (KYC: PAN, Aadhaar, Bank)
 *  CASHFREE_PAYOUTS_APP_ID / CASHFREE_PAYOUTS_SECRET_KEY  — Payouts
 *  CASHFREE_SUBSCRIPTIONS_APP_ID / CASHFREE_SUBSCRIPTIONS_SECRET_KEY — Subscriptions
 *  CASHFREE_CROSSBORDER_APP_ID / CASHFREE_CROSSBORDER_SECRET_KEY    — Cross Border
 *  CASHFREE_AUTOCOLLECT_APP_ID / CASHFREE_AUTOCOLLECT_SECRET_KEY    — Auto Collect
 *
 * Environment override (optional — auto-detects from cryptographic key prefix & NODE_ENV):
 *  CASHFREE_PG_ENVIRONMENT       — PRODUCTION | SANDBOX  (Payment Gateway)
 *  CASHFREE_SECUREID_ENVIRONMENT — PRODUCTION | SANDBOX  (Secure ID)
 */

function isProductionNode(): boolean {
	return process.env.NODE_ENV === "production";
}

/**
 * Infer Cashfree environment directly from cryptographic credential prefixes when unambiguous.
 *
 * Purpose: Prevent 401 auth failures caused by stale CASHFREE_ENVIRONMENT=sandbox when
 *          live `cfsk_ma_prod_*` keys are mounted (or vice versa with `cfsk_ma_test_*`).
 * Inputs: appId and secretKey strings.
 * Outputs: "PRODUCTION" | "SANDBOX" | null (when prefix is ambiguous/legacy).
 * Edge cases: Empty strings return null so explicit env / NODE_ENV fallback applies.
 */
export function inferEnvironmentFromCredentials(
	appId: string,
	secretKey: string,
): "PRODUCTION" | "SANDBOX" | null {
	const cleanSecret = secretKey.trim();
	const cleanId = appId.trim();
	if (cleanSecret.startsWith("cfsk_ma_prod_")) {
		return "PRODUCTION";
	}
	if (
		cleanSecret.startsWith("cfsk_ma_test_") ||
		cleanId.toUpperCase().startsWith("TEST")
	) {
		return "SANDBOX";
	}
	return null;
}

function resolveEnvironment(
	productEnvKey: string,
	appId = "",
	secretKey = "",
): "PRODUCTION" | "SANDBOX" {
	const inferred = inferEnvironmentFromCredentials(appId, secretKey);
	if (inferred) {
		return inferred;
	}
	const explicit = (
		process.env[productEnvKey] ||
		process.env.CASHFREE_ENVIRONMENT ||
		""
	).trim();
	if (explicit) {
		return explicit.toUpperCase() === "PRODUCTION" ? "PRODUCTION" : "SANDBOX";
	}
	return isProductionNode() ? "PRODUCTION" : "SANDBOX";
}

// ─── Payment Gateway ───────────────────────────────────────────────────────

export function getCashfreePGAppId(): string {
	return (
		process.env.CASHFREE_PG_APP_ID?.trim() ||
		process.env.CASHFREE_APP_ID?.trim() ||
		""
	);
}

export function getCashfreePGSecretKey(): string {
	return (
		process.env.CASHFREE_PG_SECRET_KEY?.trim() ||
		process.env.CASHFREE_SECRET_KEY?.trim() ||
		""
	);
}

export function hasCashfreePGCredentials(): boolean {
	return !!(getCashfreePGAppId() && getCashfreePGSecretKey());
}

export function getCashfreePGEnvironment(): "PRODUCTION" | "SANDBOX" {
	return resolveEnvironment(
		"CASHFREE_PG_ENVIRONMENT",
		getCashfreePGAppId(),
		getCashfreePGSecretKey(),
	);
}

export function getCashfreePGBaseUrl(): string {
	return getCashfreePGEnvironment() === "PRODUCTION"
		? "https://api.cashfree.com/pg"
		: "https://sandbox.cashfree.com/pg";
}

/**
 * Safely append Cashfree's literal `{order_id}` placeholder (and optional query params)
 * to a return URL that may already contain query parameters.
 *
 * Purpose: Prevent malformed double-`?` URLs (e.g. `...?nismOrder=123?order_id={order_id}`)
 *          which Cashfree PG v3/v5 rejects with HTTP 400 `order_meta.return_url is invalid`.
 * Inputs: Base returnUrl string and optional key/value query additions.
 * Outputs: Valid return_url string preserving literal `{order_id}` placeholder.
 * Edge cases: Preserves existing `{order_id}` without duplicating it.
 */
export function appendCashfreeReturnOrderPlaceholder(
	returnUrl: string,
	extraParams?: Record<string, string>,
): string {
	const trimmed = returnUrl.trim();
	const parts: string[] = [];
	if (!trimmed.includes("order_id=")) {
		parts.push("order_id={order_id}");
	}
	if (extraParams) {
		for (const [k, v] of Object.entries(extraParams)) {
			if (!trimmed.includes(`${encodeURIComponent(k)}=`)) {
				parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
			}
		}
	}
	if (parts.length === 0) {
		return trimmed;
	}
	const separator = trimmed.includes("?") ? "&" : "?";
	return `${trimmed}${separator}${parts.join("&")}`;
}

/**
 * Build the self-hosted Cashfree JS v3 SDK checkout launcher URL.
 *
 * Purpose: Cashfree PG v3/v5 (`2023-08-01` / `2025-01-01`) uses `payment_session_id`
 *          launched via `https://sdk.cashfree.com/js/v3/cashfree.js` (the legacy
 *          `cashfree.com/pg/view/order` URL returns 404). This bridge URL allows every
 *          web/mobile redirect & popup flow to launch Cashfree Checkout seamlessly.
 * Inputs: appBaseUrl, paymentSessionId, orderId, environment.
 * Outputs: Absolute HTTPS checkout bridge URL.
 * Edge cases: Strips trailing slash on appBaseUrl and URL-encodes parameters.
 */
export function buildCashfreeHostedCheckoutBridgeUrl(
	appBaseUrl: string,
	paymentSessionId: string,
	orderId: string,
	environment: "PRODUCTION" | "SANDBOX",
): string {
	const cleanBase = appBaseUrl.replace(/\/$/, "");
	const mode = environment === "PRODUCTION" ? "production" : "sandbox";
	return `${cleanBase}/api/payments/cashfree/checkout?session_id=${encodeURIComponent(paymentSessionId)}&order_id=${encodeURIComponent(orderId)}&mode=${mode}`;
}

// ─── Secure ID (KYC Verification: PAN, Aadhaar, Bank) ─────────────────────

export function getCashfreeSecureIDAppId(): string {
	return (
		process.env.CASHFREE_SECUREID_APP_ID?.trim() ||
		process.env.CASHFREE_VERIFICATION_APP_ID?.trim() ||
		process.env.CASHFREE_PG_APP_ID?.trim() ||
		process.env.CASHFREE_APP_ID?.trim() ||
		""
	);
}

export function getCashfreeSecureIDSecretKey(): string {
	return (
		process.env.CASHFREE_SECUREID_SECRET_KEY?.trim() ||
		process.env.CASHFREE_VERIFICATION_SECRET_KEY?.trim() ||
		process.env.CASHFREE_PG_SECRET_KEY?.trim() ||
		process.env.CASHFREE_SECRET_KEY?.trim() ||
		""
	);
}

export function hasCashfreeSecureIDCredentials(): boolean {
	return !!(getCashfreeSecureIDAppId() && getCashfreeSecureIDSecretKey());
}

export function getCashfreeSecureIDEnvironment(): "PRODUCTION" | "SANDBOX" {
	return resolveEnvironment(
		"CASHFREE_SECUREID_ENVIRONMENT",
		getCashfreeSecureIDAppId(),
		getCashfreeSecureIDSecretKey(),
	);
}

export function getCashfreeSecureIDBaseUrl(): string {
	if (process.env.CASHFREE_SECUREID_BASE_URL) {
		return process.env.CASHFREE_SECUREID_BASE_URL.trim().replace(/\/$/, "");
	}
	return getCashfreeSecureIDEnvironment() === "PRODUCTION"
		? "https://api.cashfree.com/verification"
		: "https://sandbox.cashfree.com/verification";
}

// ─── Payouts ───────────────────────────────────────────────────────────────

export function getCashfreePayoutsAppId(): string {
	return process.env.CASHFREE_PAYOUTS_APP_ID?.trim() || "";
}

export function getCashfreePayoutsSecretKey(): string {
	return process.env.CASHFREE_PAYOUTS_SECRET_KEY?.trim() || "";
}

export function hasCashfreePayoutsCredentials(): boolean {
	return !!(getCashfreePayoutsAppId() && getCashfreePayoutsSecretKey());
}

// ─── Subscriptions ─────────────────────────────────────────────────────────

export function getCashfreeSubscriptionsAppId(): string {
	return process.env.CASHFREE_SUBSCRIPTIONS_APP_ID?.trim() || "";
}

export function getCashfreeSubscriptionsSecretKey(): string {
	return process.env.CASHFREE_SUBSCRIPTIONS_SECRET_KEY?.trim() || "";
}

export function hasCashfreeSubscriptionsCredentials(): boolean {
	return !!(
		getCashfreeSubscriptionsAppId() && getCashfreeSubscriptionsSecretKey()
	);
}

// ─── Cross Border ──────────────────────────────────────────────────────────

export function getCashfreeCrossBorderAppId(): string {
	return process.env.CASHFREE_CROSSBORDER_APP_ID?.trim() || "";
}

export function getCashfreeCrossBorderSecretKey(): string {
	return process.env.CASHFREE_CROSSBORDER_SECRET_KEY?.trim() || "";
}

export function hasCashfreeCrossBorderCredentials(): boolean {
	return !!(getCashfreeCrossBorderAppId() && getCashfreeCrossBorderSecretKey());
}

// ─── Auto Collect ──────────────────────────────────────────────────────────

export function getCashfreeAutoCollectAppId(): string {
	return process.env.CASHFREE_AUTOCOLLECT_APP_ID?.trim() || "";
}

export function getCashfreeAutoCollectSecretKey(): string {
	return process.env.CASHFREE_AUTOCOLLECT_SECRET_KEY?.trim() || "";
}

export function hasCashfreeAutoCollectCredentials(): boolean {
	return !!(getCashfreeAutoCollectAppId() && getCashfreeAutoCollectSecretKey());
}

// ─── Summary (for health checks / admin dashboards) ───────────────────────

export interface CashfreeProductStatus {
	product: string;
	configured: boolean;
	environment: string;
}

export function getCashfreeAllProductStatus(): CashfreeProductStatus[] {
	const pgEnv = getCashfreePGEnvironment();
	const sidEnv = getCashfreeSecureIDEnvironment();
	return [
		{
			product: "Payment Gateway",
			configured: hasCashfreePGCredentials(),
			environment: pgEnv,
		},
		{
			product: "Secure ID",
			configured: hasCashfreeSecureIDCredentials(),
			environment: sidEnv,
		},
		{
			product: "Payouts",
			configured: hasCashfreePayoutsCredentials(),
			environment: pgEnv,
		},
		{
			product: "Subscriptions",
			configured: hasCashfreeSubscriptionsCredentials(),
			environment: pgEnv,
		},
		{
			product: "Cross Border",
			configured: hasCashfreeCrossBorderCredentials(),
			environment: pgEnv,
		},
		{
			product: "Auto Collect",
			configured: hasCashfreeAutoCollectCredentials(),
			environment: pgEnv,
		},
	];
}
