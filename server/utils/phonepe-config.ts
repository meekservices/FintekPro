/**
 * PhonePe Payment Gateway Configuration
 *
 * Dynamically resolves PhonePe credentials and environment per request so
 * asynchronous GCP Secret Manager bootstrap and secret rotation work without
 * stale constructor-time state.
 *
 * Environment variables:
 *  - PHONEPE_MERCHANT_ID  — PhonePe Merchant ID (e.g. PGTESTPAYUAT in sandbox)
 *  - PHONEPE_SALT_KEY     — PhonePe API Salt Key
 *  - PHONEPE_SALT_INDEX   — PhonePe Salt Key Index (defaults to "1")
 *  - PHONEPE_ENVIRONMENT  — "PRODUCTION" | "SANDBOX" (case-insensitive)
 */

const PHONEPE_PRODUCTION_BASE_URL = "https://api.phonepe.com/apis/hermes";
const PHONEPE_SANDBOX_BASE_URL =
	"https://api-preprod.phonepe.com/apis/pg-sandbox";

/**
 * Retrieve the trimmed PhonePe Merchant ID from the current environment.
 *
 * Purpose: Read PHONEPE_MERCHANT_ID dynamically per request.
 * Inputs: None (reads `process.env.PHONEPE_MERCHANT_ID`).
 * Outputs: Trimmed merchant ID string, or empty string if unset.
 * Edge cases: Handles undefined or whitespace-only values safely.
 */
export function getPhonePeMerchantId(): string {
	return (process.env.PHONEPE_MERCHANT_ID || "").trim();
}

/**
 * Retrieve the trimmed PhonePe Salt Key from the current environment.
 *
 * Purpose: Read PHONEPE_SALT_KEY dynamically per request.
 * Inputs: None (reads `process.env.PHONEPE_SALT_KEY`).
 * Outputs: Trimmed salt key string, or empty string if unset.
 * Edge cases: Handles undefined or whitespace-only values safely.
 */
export function getPhonePeSaltKey(): string {
	return (process.env.PHONEPE_SALT_KEY || "").trim();
}

/**
 * Retrieve the PhonePe Salt Index from the current environment.
 *
 * Purpose: Read PHONEPE_SALT_INDEX dynamically per request.
 * Inputs: None (reads `process.env.PHONEPE_SALT_INDEX`).
 * Outputs: Trimmed salt index string, defaulting to `"1"`.
 * Edge cases: Falls back to `"1"` if unset or empty.
 */
export function getPhonePeSaltIndex(): string {
	return (process.env.PHONEPE_SALT_INDEX || "1").trim() || "1";
}

/**
 * Check whether PhonePe PG credentials are configured.
 *
 * Purpose: Fail-fast guard before issuing outbound PhonePe API calls or health checks.
 * Inputs: None.
 * Outputs: `true` if both merchant ID and salt key are non-empty.
 * Edge cases: Returns `false` if either credential is empty or whitespace-only.
 */
export function hasPhonePeCredentials(): boolean {
	return Boolean(getPhonePeMerchantId() && getPhonePeSaltKey());
}

/**
 * Resolve the active PhonePe environment (`"PRODUCTION"` or `"SANDBOX"`).
 *
 * Purpose: Prevent case-sensitivity mismatches (e.g. `PHONEPE_ENVIRONMENT=production`)
 *          and prevent PhonePe's well-known sandbox merchant IDs (`PGTESTPAYUAT*`)
 *          from accidentally hitting production endpoints.
 * Inputs: Optional explicit merchantId override for testing.
 * Outputs: `"PRODUCTION"` | `"SANDBOX"`.
 * Edge cases: Falls back to `NODE_ENV === "production"` when `PHONEPE_ENVIRONMENT` is unset.
 */
export function getPhonePeEnvironment(
	merchantId = getPhonePeMerchantId(),
): "PRODUCTION" | "SANDBOX" {
	const cleanMerchantId = merchantId.trim().toUpperCase();
	if (cleanMerchantId.startsWith("PGTESTPAYUAT")) {
		return "SANDBOX";
	}

	const explicit = (process.env.PHONEPE_ENVIRONMENT || "").trim().toUpperCase();
	if (explicit) {
		return explicit === "PRODUCTION" || explicit === "PROD"
			? "PRODUCTION"
			: "SANDBOX";
	}

	return process.env.NODE_ENV === "production" ? "PRODUCTION" : "SANDBOX";
}

/**
 * Resolve the PhonePe PG v1 API base URL for the active environment.
 *
 * Purpose: Return the canonical Hermes production URL or pg-sandbox URL.
 * Inputs: Optional environment override.
 * Outputs: Absolute HTTPS base URL without trailing slash.
 * Edge cases: Defaults to resolved `getPhonePeEnvironment()`.
 */
export function getPhonePeBaseUrl(
	environment: "PRODUCTION" | "SANDBOX" = getPhonePeEnvironment(),
): string {
	return environment === "PRODUCTION"
		? PHONEPE_PRODUCTION_BASE_URL
		: PHONEPE_SANDBOX_BASE_URL;
}
