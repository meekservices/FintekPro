import crypto from "crypto";
import type {
	PortalCredentialType,
	TaxMemoryOwnerTrack,
} from "@shared/schema";

export const CA_CRED_VAULT_ENGINE_VERSION = "CA_CRED_VAULT_V1.0";
const VAULT_ALGORITHM = "aes-256-gcm";
const VAULT_KEY_DOMAIN = "fintekpro-ca-portal-vault-v1";
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/**
 * Structured error thrown by the Portal Credential Vault engine.
 */
export class PortalVaultEngineError extends Error {
	readonly errorCode: string;
	readonly retryable: boolean;

	constructor(errorCode: string, message: string, retryable = false) {
		super(message);
		this.name = "PortalVaultEngineError";
		this.errorCode = errorCode;
		this.retryable = retryable;
	}
}

/**
 * Derives a domain-separated 32-byte AES-256-GCM key strictly for the
 * CA Portal Credential Vault. Fails closed in production if no master key is set.
 *
 * Purpose: Isolate portal-vault ciphertexts from PAN/session encryption keys.
 * Inputs: Environment variables (`FIELD_ENCRYPTION_KEY`, `ENCRYPTION_MASTER_KEY`, `PAN_ENCRYPTION_KEY`).
 * Outputs: 32-byte Buffer key.
 * Edge cases: Throws `VAULT_KEY_UNCONFIGURED` in production when unset.
 */
function resolveVaultKey(): Buffer {
	const raw =
		process.env.FIELD_ENCRYPTION_KEY ||
		process.env.ENCRYPTION_MASTER_KEY ||
		process.env.PAN_ENCRYPTION_KEY;
	if (!raw) {
		if (process.env.NODE_ENV === "production") {
			throw new PortalVaultEngineError(
				"VAULT_KEY_UNCONFIGURED",
				"CRITICAL: FIELD_ENCRYPTION_KEY or ENCRYPTION_MASTER_KEY must be configured in production for the CA Portal Credential Vault.",
				false,
			);
		}
		return crypto
			.createHmac("sha256", "fintekpro-dev-vault-key-v1")
			.update(VAULT_KEY_DOMAIN)
			.digest();
	}
	return crypto.createHmac("sha256", raw).update(VAULT_KEY_DOMAIN).digest();
}

/**
 * Encrypts a case-sensitive portal username or password using AES-256-GCM.
 *
 * Purpose: Preserve exact UTF-8 case and special characters (unlike PAN encryption
 *   which uppercases input) while ensuring authenticated encryption at rest.
 * Inputs: plaintext - secret string (non-empty).
 * Outputs: `ivHex:authTagHex:ciphertextHex`.
 * Edge cases: Rejects empty strings with `EMPTY_VAULT_SECRET`.
 */
export function encryptVaultSecret(plaintext: string): string {
	if (!plaintext) {
		throw new PortalVaultEngineError(
			"EMPTY_VAULT_SECRET",
			"Cannot encrypt an empty credential secret.",
			false,
		);
	}
	const key = resolveVaultKey();
	const iv = crypto.randomBytes(16);
	const cipher = crypto.createCipheriv(VAULT_ALGORITHM, key, iv);
	let encrypted = cipher.update(plaintext, "utf8", "hex");
	encrypted += cipher.final("hex");
	const authTag = cipher.getAuthTag();
	return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted}`;
}

/**
 * Decrypts a case-sensitive portal vault secret encrypted by `encryptVaultSecret`.
 *
 * Purpose: Recover exact password/username on audited on-demand reveal.
 * Inputs: ciphertext - `ivHex:authTagHex:ciphertextHex`.
 * Outputs: Exact original UTF-8 plaintext string.
 * Edge cases: Rejects malformed ciphertext or tampered auth tag with `VAULT_DECRYPT_FAILED`.
 */
export function decryptVaultSecret(ciphertext: string): string {
	const parts = (ciphertext || "").split(":");
	if (parts.length !== 3) {
		throw new PortalVaultEngineError(
			"VAULT_DECRYPT_FAILED",
			"Invalid encrypted vault secret format.",
			false,
		);
	}
	try {
		const key = resolveVaultKey();
		const iv = Buffer.from(parts[0], "hex");
		const authTag = Buffer.from(parts[1], "hex");
		if (authTag.length !== 16) {
			throw new Error("Invalid auth tag length");
		}
		const decipher = crypto.createDecipheriv(VAULT_ALGORITHM, key, iv, {
			authTagLength: 16,
		});
		decipher.setAuthTag(authTag);
		let decrypted = decipher.update(parts[2], "hex", "utf8");
		decrypted += decipher.final("utf8");
		return decrypted;
	} catch {
		throw new PortalVaultEngineError(
			"VAULT_DECRYPT_FAILED",
			"Failed to decrypt vault credential.",
			false,
		);
	}
}

/**
 * Masks a portal username for safe table display and WORM audit logs.
 *
 * Purpose: Guarantee raw PANs, emails, and login IDs are masked in list views and logs.
 * Inputs: portalType, username.
 * Outputs: Masked display string or `null`.
 * Edge cases: Formats PAN usernames as `AQXXXXX88J`, emails as `ch***@domain`.
 */
export function maskPortalUsername(
	portalType: PortalCredentialType,
	username?: string | null,
): string | null {
	const clean = (username || "").trim();
	if (!clean) return null;
	if (portalType === "ITD_EFILING" && PAN_REGEX.test(clean.toUpperCase())) {
		const upper = clean.toUpperCase();
		return `${upper.slice(0, 2)}XXXXX${upper.slice(-2)}`;
	}
	if (clean.includes("@")) {
		const [local, domain] = clean.split("@");
		return `${local.slice(0, 2)}***@${domain}`;
	}
	if (clean.length <= 4) {
		return `***${clean.slice(-1)}`;
	}
	return `${clean.slice(0, 2)}***${clean.slice(-2)}`;
}

/**
 * Deterministically derives the standard Income Tax Department AIS / ITR-V PDF
 * open password (`lowercase(PAN) + DDMMYYYY`) in memory without persisting it.
 *
 * Purpose: Let CAs open password-protected AIS / TIS / ITR-V PDFs without asking
 *   clients repeatedly or storing derived passwords on disk.
 * Inputs: pan (10-char Indian PAN), dateOfBirth (`YYYY-MM-DD`, `DD-MM-YYYY`, or `DD/MM/YYYY`).
 * Outputs: Envelope with `engine_version`, `calculation_timestamp`, `formula`, and derived password.
 * Edge cases: Rejects invalid PAN or unparseable DOB with `AIS_PASSWORD_INPUT_INVALID`.
 */
export function deriveAisPdfPassword(
	pan: string,
	dateOfBirth: string,
): {
	engine_version: string;
	calculation_timestamp: string;
	formula: string;
	result: {
		password: string;
		maskedPreview: string;
		formatRule: string;
	};
} {
	const cleanPan = (pan || "").trim().toUpperCase();
	if (!PAN_REGEX.test(cleanPan)) {
		throw new PortalVaultEngineError(
			"AIS_PASSWORD_INPUT_INVALID",
			"Valid 10-character PAN is required to derive AIS/ITR-V PDF password.",
			false,
		);
	}

	const dobClean = (dateOfBirth || "").trim();
	let day = "";
	let month = "";
	let year = "";

	const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobClean);
	const dmyMatch = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(dobClean);
	if (isoMatch) {
		year = isoMatch[1];
		month = isoMatch[2];
		day = isoMatch[3];
	} else if (dmyMatch) {
		day = dmyMatch[1];
		month = dmyMatch[2];
		year = dmyMatch[3];
	} else {
		throw new PortalVaultEngineError(
			"AIS_PASSWORD_INPUT_INVALID",
			"Date of birth must be in YYYY-MM-DD, DD-MM-YYYY, or DD/MM/YYYY format.",
			false,
		);
	}

	const dNum = Number(day);
	const mNum = Number(month);
	const yNum = Number(year);
	const dt = new Date(Date.UTC(yNum, mNum - 1, dNum));
	if (
		dt.getUTCFullYear() !== yNum ||
		dt.getUTCMonth() !== mNum - 1 ||
		dt.getUTCDate() !== dNum
	) {
		throw new PortalVaultEngineError(
			"AIS_PASSWORD_INPUT_INVALID",
			"Invalid calendar date of birth.",
			false,
		);
	}

	const password = `${cleanPan.toLowerCase()}${day}${month}${year}`;
	return {
		engine_version: CA_CRED_VAULT_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		formula: "lowercase(PAN) + DDMMYYYY(dateOfBirth)",
		result: {
			password,
			maskedPreview: `${cleanPan.toLowerCase().slice(0, 2)}******${year}`,
			formatRule: "lowercase(PAN) + DDMMYYYY",
		},
	};
}

/**
 * Returns the applicable statutory portals for a PAN owner track.
 *
 * Purpose: Hide irrelevant corporate portals (MCA v3, EPF/ESIC) for Individual/HUF clients.
 * Inputs: ownerTrack - `INDIVIDUAL_HUF` | `NON_INDIVIDUAL`.
 * Outputs: Ordered list of `PortalCredentialType`.
 * Edge cases: Always includes `ITD_EFILING` first.
 */
export function allowedPortalsForTrack(
	ownerTrack: TaxMemoryOwnerTrack,
): PortalCredentialType[] {
	if (ownerTrack === "INDIVIDUAL_HUF") {
		return ["ITD_EFILING", "GST", "OTHER"];
	}
	return ["ITD_EFILING", "GST", "TDS_TRACES", "MCA_V3", "EPF_ESIC", "OTHER"];
}
