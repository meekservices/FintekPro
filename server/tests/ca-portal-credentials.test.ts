import { describe, expect, it } from "vitest";
import {
	CA_CRED_VAULT_ENGINE_VERSION,
	PortalVaultEngineError,
	allowedPortalsForTrack,
	decryptVaultSecret,
	deriveAisPdfPassword,
	encryptVaultSecret,
	maskPortalUsername,
} from "../core/ca-portal-credential-vault-engine";
import { upsertPortalCredentialSchema } from "@shared/ca-portal-credentials-validation";
import { toCredentialDto } from "../services/ca-portal-credentials-service";
import type { CaClientPortalCredential } from "@shared/schema";

describe("Portal Credential Vault — Case-Preserving Crypto & AIS PDF Password", () => {
	it("preserves exact mixed case and symbols across encrypt/decrypt roundtrip", () => {
		const secret = "Abc@1234!XyZ#99";
		const encrypted = encryptVaultSecret(secret);
		expect(encrypted.split(":")).toHaveLength(3);
		expect(encrypted).not.toContain(secret);
		expect(decryptVaultSecret(encrypted)).toBe(secret);
	});

	it("rejects tampered ciphertext", () => {
		const encrypted = encryptVaultSecret("SensitivePass@2026");
		const parts = encrypted.split(":");
		const tampered = `${parts[0]}:${parts[1]}:${parts[2].slice(0, -2)}ff`;
		expect(() => decryptVaultSecret(tampered)).toThrow(PortalVaultEngineError);
	});

	it("derives standard ITD AIS / ITR-V PDF password across YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY", () => {
		const iso = deriveAisPdfPassword("AAAPA1234A", "1983-02-18");
		expect(iso.engine_version).toBe(CA_CRED_VAULT_ENGINE_VERSION);
		expect(iso.result.password).toBe("aaapa1234a18021983");

		expect(deriveAisPdfPassword("aaapa1234a", "18-02-1983").result.password).toBe(
			"aaapa1234a18021983",
		);
		expect(deriveAisPdfPassword("AAAPA1234A", "18/02/1983").result.password).toBe(
			"aaapa1234a18021983",
		);
	});

	it("rejects invalid PAN or invalid DOB for AIS password derivation", () => {
		expect(() => deriveAisPdfPassword("BADPAN", "1983-02-18")).toThrow(
			PortalVaultEngineError,
		);
		expect(() => deriveAisPdfPassword("AAAPA1234A", "1983-02-31")).toThrow(
			PortalVaultEngineError,
		);
	});

	it("masks PAN, email, and generic usernames safely", () => {
		expect(maskPortalUsername("ITD_EFILING", "AAAPA1234A")).toBe("AAXXXXX4A");
		expect(maskPortalUsername("MCA_V3", "director@acme.in")).toBe(
			"di***@acme.in",
		);
		expect(maskPortalUsername("GST", "29ABYFM7655C1ZJ")).toBe("29***ZJ");
	});

	it("scopes applicable portals by PAN owner track", () => {
		expect(allowedPortalsForTrack("INDIVIDUAL_HUF")).toEqual([
			"ITD_EFILING",
			"GST",
			"OTHER",
		]);
		expect(allowedPortalsForTrack("NON_INDIVIDUAL")).toContain("MCA_V3");
		expect(allowedPortalsForTrack("NON_INDIVIDUAL")).toContain("TDS_TRACES");
	});
});

describe("Portal Credential Vault — DPDP Consent & Zero-Leak DTO", () => {
	it("requires explicit clientConsentConfirmed when storing a password or VAULT_CREDENTIAL mode", () => {
		expect(
			upsertPortalCredentialSchema.safeParse({
				portalType: "ITD_EFILING",
				accessMode: "VAULT_CREDENTIAL",
				password: "SecretPassword@1",
				clientConsentConfirmed: false,
			}).success,
		).toBe(false);

		expect(
			upsertPortalCredentialSchema.safeParse({
				portalType: "ITD_EFILING",
				accessMode: "VAULT_CREDENTIAL",
				password: "SecretPassword@1",
				clientConsentConfirmed: true,
			}).success,
		).toBe(true);

		expect(
			upsertPortalCredentialSchema.safeParse({
				portalType: "ITD_EFILING",
				accessMode: "MY_CA_AUTHORIZED",
				clientConsentConfirmed: false,
			}).success,
		).toBe(true);
	});

	it("strips encrypted username and password blobs from outbound DTO", () => {
		const row: CaClientPortalCredential = {
			id: "cred-1",
			caPartnerId: "partner-1",
			ownerTrack: "INDIVIDUAL_HUF",
			panEntityCode: "P",
			individualClientId: "ind-1",
			companyEntityId: null,
			portalType: "ITD_EFILING",
			accessMode: "VAULT_CREDENTIAL",
			usernameEncrypted: "iv:tag:enc-username-secret",
			usernameMasked: "AAXXXXX4A",
			passwordEncrypted: "iv:tag:enc-password-secret",
			hasPassword: true,
			clientConsentConfirmed: true,
			consentConfirmedAt: new Date("2026-12-23T00:00:00.000Z"),
			lastRotatedAt: new Date("2026-12-23T00:00:00.000Z"),
			expiresAt: "2027-03-31",
			notes: "Client authorized for AY 2027-28",
			idempotencyKey: "k1",
			engineVersion: CA_CRED_VAULT_ENGINE_VERSION,
			source: "api",
			createdAt: new Date("2026-12-23T00:00:00.000Z"),
			updatedAt: new Date("2026-12-23T00:00:00.000Z"),
		};

		const dto = toCredentialDto(row);
		expect(dto.usernameMasked).toBe("AAXXXXX4A");
		expect(dto.hasPassword).toBe(true);
		expect(dto).not.toHaveProperty("usernameEncrypted");
		expect(dto).not.toHaveProperty("passwordEncrypted");
		expect(JSON.stringify(dto)).not.toContain("enc-password-secret");
		expect(JSON.stringify(dto)).not.toContain("enc-username-secret");
	});
});
