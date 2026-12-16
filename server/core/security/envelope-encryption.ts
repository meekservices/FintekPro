/**
 * Institutional Envelope Encryption Engine (DEK / KEK + Key Rotation)
 *
 * Purpose:
 *   Encrypts sensitive PII (PAN, Aadhaar, SSN/TIN, IBAN, bank accounts) using
 *   a unique random 256-bit Data Encryption Key (DEK) per record via AES-256-GCM,
 *   then wraps the DEK with a versioned Key Encryption Key (KEK) provider
 *   (GCP Cloud KMS or versioned KEK ring).
 *
 * Wire format:
 *   env:v1:<keyVersion>:<wrappedDekB64>:<ivB64>:<authTagB64>:<ciphertextB64>
 *
 * Security Properties:
 *   - Supports zero-downtime 90-day KEK rotation (decrypts old versions, encrypts with active version)
 *   - Optional AAD (Additional Authenticated Data) binds ciphertext to tenant/user/field
 *   - Never reuses SESSION_SECRET
 */

import crypto from "crypto";

const DATA_ALGO = "aes-256-gcm";
const IV_BYTES = 12; // NIST SP 800-38D recommended 96-bit GCM nonce
const DEK_BYTES = 32; // 256-bit DEK
const AUTH_TAG_BYTES = 16;
const ENVELOPE_PREFIX = "env:v1";

export interface WrappedDek {
	keyVersion: string;
	wrappedDekB64: string;
}

/**
 * Pluggable Key Encryption Key (KEK) provider interface.
 * Implement with `@google-cloud/kms` (`KeyManagementServiceClient.encrypt`/`decrypt`)
 * for HSM-backed Cloud KMS or use `LocalKeyRingKekProvider` for versioned env KEKs.
 */
export interface KekProvider {
	readonly activeKeyVersion: string;
	wrapDek(dek: Buffer): Promise<WrappedDek>;
	unwrapDek(wrappedDekB64: string, keyVersion: string): Promise<Buffer>;
}

/**
 * Versioned local KEK ring using AES-256-GCM key wrapping.
 * Supports multiple active/retired key versions simultaneously for zero-downtime rotation.
 */
export class LocalKeyRingKekProvider implements KekProvider {
	public readonly activeKeyVersion: string;
	private readonly keys = new Map<string, Buffer>();

	constructor(activeKeyVersion: string, keyMaterialByVersion: Record<string, string>) {
		if (!activeKeyVersion || !keyMaterialByVersion[activeKeyVersion]) {
			throw new Error(
				`KMS_CONFIG_ERROR: Active key version "${activeKeyVersion}" missing from key ring.`,
			);
		}
		this.activeKeyVersion = activeKeyVersion;
		for (const [version, material] of Object.entries(keyMaterialByVersion)) {
			if (!material || material.length < 16) {
				throw new Error(
					`KMS_WEAK_KEY: Key material for version "${version}" must be at least 16 characters.`,
				);
			}
			const derived = crypto.scryptSync(material, `fintekpro-kek-${version}`, 32);
			this.keys.set(version, derived);
		}
	}

	async wrapDek(dek: Buffer): Promise<WrappedDek> {
		const kek = this.keys.get(this.activeKeyVersion);
		if (!kek) {
			throw new Error(`KMS_KEY_NOT_FOUND: Active key "${this.activeKeyVersion}" unavailable.`);
		}
		const iv = crypto.randomBytes(IV_BYTES);
		const cipher = crypto.createCipheriv(DATA_ALGO, kek, iv, {
			authTagLength: AUTH_TAG_BYTES,
		});
		const enc = Buffer.concat([cipher.update(dek), cipher.final()]);
		const tag = cipher.getAuthTag();
		const wrapped = Buffer.concat([iv, tag, enc]).toString("base64");
		return { keyVersion: this.activeKeyVersion, wrappedDekB64: wrapped };
	}

	async unwrapDek(wrappedDekB64: string, keyVersion: string): Promise<Buffer> {
		const kek = this.keys.get(keyVersion);
		if (!kek) {
			throw new Error(`KMS_KEY_NOT_FOUND: Key version "${keyVersion}" is not loaded in ring.`);
		}
		const buf = Buffer.from(wrappedDekB64, "base64");
		if (buf.length <= IV_BYTES + AUTH_TAG_BYTES) {
			throw new Error("KMS_CORRUPTED_DEK: Wrapped DEK payload is truncated.");
		}
		const iv = buf.subarray(0, IV_BYTES);
		const tag = buf.subarray(IV_BYTES, IV_BYTES + AUTH_TAG_BYTES);
		const enc = buf.subarray(IV_BYTES + AUTH_TAG_BYTES);
		const decipher = crypto.createDecipheriv(DATA_ALGO, kek, iv, {
			authTagLength: AUTH_TAG_BYTES,
		});
		decipher.setAuthTag(tag);
		return Buffer.concat([decipher.update(enc), decipher.final()]);
	}
}

export class EnvelopeEncryptionService {
	constructor(private readonly kekProvider: KekProvider) {}

	/**
	 * Encrypts plaintext with a fresh random 256-bit DEK wrapped by the active KEK.
	 *
	 * @param plaintext - Sensitive string to protect
	 * @param aad - Optional Additional Authenticated Data (e.g. `tenantId:userId:pan`)
	 */
	async encrypt(plaintext: string, aad?: string): Promise<string> {
		const dek = crypto.randomBytes(DEK_BYTES);
		try {
			const iv = crypto.randomBytes(IV_BYTES);
			const cipher = crypto.createCipheriv(DATA_ALGO, dek, iv, {
				authTagLength: AUTH_TAG_BYTES,
			});
			if (aad) {
				cipher.setAAD(Buffer.from(aad, "utf8"));
			}
			const ciphertext = Buffer.concat([
				cipher.update(plaintext, "utf8"),
				cipher.final(),
			]);
			const authTag = cipher.getAuthTag();
			const { keyVersion, wrappedDekB64 } = await this.kekProvider.wrapDek(dek);

			return [
				ENVELOPE_PREFIX,
				keyVersion,
				wrappedDekB64,
				iv.toString("base64"),
				authTag.toString("base64"),
				ciphertext.toString("base64"),
			].join(":");
		} finally {
			dek.fill(0); // Zeroize DEK in memory immediately
		}
	}

	/**
	 * Decrypts an envelope ciphertext using the KEK version embedded in its header.
	 *
	 * @param envelope - Envelope string produced by `encrypt()`
	 * @param aad - Must match the AAD used during encryption (if any)
	 */
	async decrypt(envelope: string, aad?: string): Promise<string> {
		const parts = envelope.split(":");
		if (parts.length !== 7 || `${parts[0]}:${parts[1]}` !== ENVELOPE_PREFIX) {
			throw new Error("ENVELOPE_FORMAT_ERROR: Invalid envelope ciphertext header.");
		}
		const [, , keyVersion, wrappedDekB64, ivB64, authTagB64, ciphertextB64] = parts;
		const dek = await this.kekProvider.unwrapDek(wrappedDekB64, keyVersion);
		try {
			const decipher = crypto.createDecipheriv(
				DATA_ALGO,
				dek,
				Buffer.from(ivB64, "base64"),
				{ authTagLength: AUTH_TAG_BYTES },
			);
			if (aad) {
				decipher.setAAD(Buffer.from(aad, "utf8"));
			}
			decipher.setAuthTag(Buffer.from(authTagB64, "base64"));
			const plaintext = Buffer.concat([
				decipher.update(Buffer.from(ciphertextB64, "base64")),
				decipher.final(),
			]);
			return plaintext.toString("utf8");
		} finally {
			dek.fill(0);
		}
	}

	/**
	 * Returns true if the envelope was encrypted with an older KEK version and should be rotated.
	 */
	needsRotation(envelope: string): boolean {
		const parts = envelope.split(":");
		if (parts.length !== 7) return true;
		return parts[2] !== this.kekProvider.activeKeyVersion;
	}

	/**
	 * Re-encrypts an envelope under the active KEK version without altering the plaintext.
	 */
	async rotate(envelope: string, aad?: string): Promise<string> {
		const plaintext = await this.decrypt(envelope, aad);
		return this.encrypt(plaintext, aad);
	}
}
