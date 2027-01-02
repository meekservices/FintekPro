import { Request, Response, NextFunction } from "express";

/**
 * Masks a PAN (Permanent Account Number) string
 * Format: ABCDE1234F -> ABCD****4F
 * Keeps first 4 and last 2 characters, masks middle 4 characters
 */
export function maskPAN(pan: string): string {
	if (!pan || typeof pan !== "string") return pan;

	// Remove spaces and convert to uppercase
	const cleanPan = pan.replace(/\s/g, "").toUpperCase();

	// Validate PAN format (5 letters + 4 digits + 1 letter = 10 chars)
	if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleanPan)) {
		return pan; // Return original if not valid PAN format
	}

	// Mask: keep first 4, mask 4 middle, keep last 2
	return cleanPan.slice(0, 4) + "****" + cleanPan.slice(-2);
}

/**
 * Masks an Aadhaar number
 * Format: 123456789012 -> XXXX XXXX 9012
 * Shows only the last 4 digits
 */
export function maskAadhaar(aadhaar: string): string {
	if (!aadhaar || typeof aadhaar !== "string") return aadhaar;

	// Remove spaces and dashes
	const cleanAadhaar = aadhaar.replace(/[\s\-]/g, "");

	// Validate Aadhaar format (12 digits)
	if (!/^\d{12}$/.test(cleanAadhaar)) {
		return aadhaar; // Return original if not valid Aadhaar format
	}

	// Format and mask: XXXX XXXX 9012
	return "XXXX XXXX " + cleanAadhaar.slice(-4);
}

/**
 * Patterns to detect PAN and Aadhaar in string values.
 * UIDAI Aadhaar numbers are strictly 12 digits starting with [2-9], never part of
 * a longer numeric string or decimal financial figure (e.g. marketCapValue "123456789000.00").
 */
const PAN_PATTERN = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;
const AADHAAR_PATTERN = /(?<![\d.])[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}(?![\d.])/g;

/**
 * Structured numeric/financial field names that must never be corrupted by
 * unstructured Aadhaar digit-sequence scanning.
 */
const FINANCIAL_NUMERIC_FIELDS = new Set([
	"marketcap",
	"marketcapvalue",
	"market_cap",
	"market_cap_value",
	"revenue",
	"netincome",
	"net_income",
	"totalassets",
	"total_assets",
	"totaldebt",
	"total_debt",
	"totalequity",
	"total_equity",
	"operatingcashflow",
	"freecashflow",
	"volume",
	"aum",
	"totalaum",
	"currentprice",
	"price",
	"previousclose",
	"timestamp",
	"isin",
	"cin",
]);

/**
 * Structured telephone/WhatsApp fields where 12-digit Indian E.164 numbers
 * (e.g. +919876543210 / 919876543210) must NOT be misclassified as 12-digit Aadhaar.
 * PAN masking still applies to these fields defensively.
 */
const PHONE_NUMBER_FIELDS = new Set([
	"phone",
	"mobile",
	"primarymobile",
	"primary_mobile",
	"contactphone",
	"contact_phone",
	"prospectmobile",
	"prospect_mobile",
	"clientmobile",
	"client_mobile",
	"whatsapp",
	"whatsappnumber",
	"whatsapp_number",
	"telephone",
	"tel",
]);

/**
 * Masks bank account numbers, IBANs, SSNs/TINs, and passport numbers
 * keeping only the last 4 visible characters.
 */
export function maskLast4(value: string): string {
	if (!value || typeof value !== "string") return value;
	const clean = value.replace(/\s/g, "");
	if (clean.length <= 4) return "****";
	return "*".repeat(Math.min(clean.length - 4, 12)) + clean.slice(-4);
}

/**
 * Sensitive field names to mask (case-insensitive)
 */
const SENSITIVE_FIELD_NAMES = [
	"pan",
	"pannumber",
	"pan_number",
	"aadhaar",
	"aadhaar_number",
	"aadharnumber",
	"aadhar",
	"aadhar_number",
	"bankaccountnumber",
	"bank_account_number",
	"iban",
	"ssn",
	"socialsecuritynumber",
	"social_security_number",
	"tin",
	"taxid",
	"tax_id",
	"passportnumber",
	"passport_number",
];

/**
 * Recursively scans an object and masks sensitive fields
 * Mutates the object in place
 */
export function maskSensitiveFields(obj: any, visited = new WeakSet()): any {
	// Handle null, undefined, and primitives
	if (obj === null || obj === undefined) return obj;
	if (typeof obj !== "object") return obj;

	// Prevent infinite loops on circular references
	if (visited.has(obj)) return obj;
	visited.add(obj);

	// Handle arrays
	if (Array.isArray(obj)) {
		for (let i = 0; i < obj.length; i++) {
			if (typeof obj[i] === "string") {
				obj[i] = maskSensitiveStrings(obj[i]);
			} else if (typeof obj[i] === "object" && obj[i] !== null) {
				maskSensitiveFields(obj[i], visited);
			}
		}
		return obj;
	}

	// Handle objects
	for (const key in obj) {
		if (Object.prototype.hasOwnProperty.call(obj, key)) {
			const lowerKey = key.toLowerCase();

			// Check if this is a sensitive field name
			if (SENSITIVE_FIELD_NAMES.includes(lowerKey)) {
				const value = obj[key];

				if (typeof value === "string") {
					// Determine which masking function to use based on field name
					if (lowerKey.includes("pan")) {
						obj[key] = maskPAN(value);
					} else if (
						lowerKey.includes("aadhaar") ||
						lowerKey.includes("aadhar")
					) {
						obj[key] = maskAadhaar(value);
					} else {
						obj[key] = maskLast4(value);
					}
				} else if (Array.isArray(value)) {
					// If it's an array of strings, mask each one
					for (let i = 0; i < value.length; i++) {
						if (typeof value[i] === "string") {
							if (lowerKey.includes("pan")) {
								value[i] = maskPAN(value[i]);
							} else if (
								lowerKey.includes("aadhaar") ||
								lowerKey.includes("aadhar")
							) {
								value[i] = maskAadhaar(value[i]);
							} else {
								value[i] = maskLast4(value[i]);
							}
						}
					}
				}
			}

			// Recursively process nested objects
			if (typeof obj[key] === "object" && obj[key] !== null) {
				maskSensitiveFields(obj[key], visited);
			} else if (
				typeof obj[key] === "string" &&
				!SENSITIVE_FIELD_NAMES.includes(lowerKey) &&
				!FINANCIAL_NUMERIC_FIELDS.has(lowerKey)
			) {
				// Mask patterns in unstructured string values (never corrupt numeric financial fields
				// or misclassify 12-digit +91 Indian phone numbers as Aadhaar)
				obj[key] = maskSensitiveStrings(
					obj[key],
					!PHONE_NUMBER_FIELDS.has(lowerKey),
				);
			}
		}
	}

	return obj;
}

/**
 * Masks PAN and Aadhaar patterns found in string values
 * This catches unstructured data that might contain these numbers
 */
function maskSensitiveStrings(str: string, maskAadhaarPattern = true): string {
	if (!str || typeof str !== "string") return str;

	let result = str;

	// Mask PAN patterns
	result = result.replace(PAN_PATTERN, (pan) => maskPAN(pan));

	// Mask Aadhaar patterns (12 consecutive digits, optionally with spaces/dashes)
	if (maskAadhaarPattern) {
		result = result.replace(AADHAAR_PATTERN, (aadhaar) => maskAadhaar(aadhaar));
	}

	return result;
}

/**
 * Paths that should NOT be masked (they need full values for verification)
 * These paths are explicitly allowed to return unmasked sensitive data
 */
const EXEMPT_PATHS = [
	"/api/kyc/verify-pan",
	"/api/kyc/verify-aadhaar",
	"/api/ckyc/search",
	"/api/ckyc/register",
	"/api/sandbox-itr/test-data",
	"/api/kyc/sandbox-info",
];

const NON_PII_GET_PREFIXES = [
	"/api/market-data",
	"/api/screener",
	"/api/picks",
	"/api/mutual-funds",
	"/api/bonds",
	"/api/quant",
	"/api/consensus",
	"/api/isin",
	"/api/regulatory/frameworks",
];

const PII_PATH_GUARD_SEGMENTS = [
	"/orders",
	"/order",
	"/user",
	"/portfolio",
	"/client",
	"/kyc",
	"/admin",
];

/**
 * Purpose: Determine whether JSON response PII masking can be safely bypassed for a route.
 * Inputs: path - full request path (including baseUrl), method - HTTP verb.
 * Outputs: true for webhooks, explicit exempt verification endpoints, and non-PII catalog/market GETs.
 * Edge cases: Always keeps masking enabled on mutations (POST/PUT/PATCH/DELETE) and any path
 *             containing user/order/portfolio/client/kyc/admin segments.
 */
function shouldSkipMasking(path: string, method: string): boolean {
	if (path.includes("/webhook") || path.includes("/webhooks")) {
		return true;
	}

	if (EXEMPT_PATHS.some((exemptPath) => path === exemptPath)) {
		return true;
	}

	if (method === "GET") {
		const lower = path.toLowerCase();
		const isCatalogGet = NON_PII_GET_PREFIXES.some(
			(prefix) =>
				lower === prefix ||
				lower.startsWith(`${prefix}/`) ||
				lower.startsWith(`${prefix}?`),
		);
		if (
			isCatalogGet &&
			!PII_PATH_GUARD_SEGMENTS.some((seg) => lower.includes(seg))
		) {
			return true;
		}
	}

	return false;
}

/**
 * Express middleware that intercepts JSON responses and masks sensitive data
 * Usage: app.use(sensitiveDataMaskingMiddleware);
 */
export function sensitiveDataMaskingMiddleware(
	req: Request,
	res: Response,
	next: NextFunction,
): void {
	const fullPath = `${req.baseUrl || ""}${req.path}` || req.path;
	if (shouldSkipMasking(fullPath, req.method)) {
		return next();
	}

	// Store the original json function
	const originalJson = res.json.bind(res);

	// Override res.json() to intercept and mask responses
	res.json = (body: any) => {
		// Allow explicitly audited admin unmask endpoints to opt out via res.locals
		if (res.locals?.skipSensitiveMasking === true) {
			return originalJson(body);
		}
		// Only process if the body is an object (not primitives like strings/numbers)
		if (body && typeof body === "object") {
			// Deep clone to avoid mutating original data in edge cases
			// But for performance, we'll mutate in place since it's the response
			maskSensitiveFields(body);
		}

		// Call the original json function with masked data
		return originalJson(body);
	};

	next();
}

/**
 * Sanitizes log data to remove sensitive information
 * Can be used in the logger to strip PAN/Aadhaar from logs
 * Usage: logger.info('message', sanitizeLogData(data));
 */
export function sanitizeLogData(data: any): any {
	if (data === null || data === undefined) return data;

	// For strings, just mask the patterns
	if (typeof data === "string") {
		return maskSensitiveStrings(data);
	}

	// For objects, create a deep clone and mask fields
	if (typeof data === "object") {
		let cloned: any;

		if (Array.isArray(data)) {
			cloned = [...data];
		} else {
			// Deep clone to avoid mutating original log data
			try {
				cloned = JSON.parse(JSON.stringify(data));
			} catch {
				// If cloning fails, return a safe error object
				return { _error: "Unable to serialize log data" };
			}
		}

		// Mask sensitive fields in the clone
		return maskSensitiveFields(cloned);
	}

	return data;
}

/**
 * Utility function to check if a string looks like a PAN
 */
export function looksLikePAN(str: string): boolean {
	if (!str || typeof str !== "string") return false;
	return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(str.replace(/\s/g, "").toUpperCase());
}

/**
 * Utility function to check if a string looks like an Aadhaar
 */
export function looksLikeAadhaar(str: string): boolean {
	if (!str || typeof str !== "string") return false;
	const clean = str.replace(/[\s\-]/g, "");
	return /^\d{12}$/.test(clean);
}
