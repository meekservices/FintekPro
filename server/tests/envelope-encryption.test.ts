import { describe, it, expect } from "vitest";
import {
	EnvelopeEncryptionService,
	LocalKeyRingKekProvider,
} from "../core/security/envelope-encryption";

describe("Institutional Envelope Encryption (DEK/KEK + Key Rotation)", () => {
	it("encrypts and decrypts with unique DEKs and binds AAD context", async () => {
		const kek = new LocalKeyRingKekProvider("v1", {
			v1: "test-kek-v1-institutional-material-32bytes",
		});
		const svc = new EnvelopeEncryptionService(kek);

		const c1 = await svc.encrypt("ABCDE1234F", "tenantA:user1:pan");
		const c2 = await svc.encrypt("ABCDE1234F", "tenantA:user1:pan");

		expect(c1).not.toBe(c2); // Fresh random DEK + IV every time
		expect(c1.startsWith("env:v1:v1:")).toBe(true);
		expect(await svc.decrypt(c1, "tenantA:user1:pan")).toBe("ABCDE1234F");

		// Cross-tenant/record AAD mismatch must fail authentication
		await expect(svc.decrypt(c1, "tenantB:user2:pan")).rejects.toThrow();
	});

	it("supports zero-downtime key rotation across KEK versions", async () => {
		const ringV1 = new LocalKeyRingKekProvider("v1", {
			v1: "test-kek-v1-institutional-material-32bytes",
		});
		const svcV1 = new EnvelopeEncryptionService(ringV1);
		const oldEnvelope = await svcV1.encrypt("123456789012", "tenantA:user1:aadhaar");

		// Upgrade active key to v2 while keeping v1 in the key ring for decryption
		const ringV2 = new LocalKeyRingKekProvider("v2", {
			v1: "test-kek-v1-institutional-material-32bytes",
			v2: "test-kek-v2-rotated-material-32bytes-new",
		});
		const svcV2 = new EnvelopeEncryptionService(ringV2);

		expect(svcV2.needsRotation(oldEnvelope)).toBe(true);
		expect(await svcV2.decrypt(oldEnvelope, "tenantA:user1:aadhaar")).toBe("123456789012");

		const rotated = await svcV2.rotate(oldEnvelope, "tenantA:user1:aadhaar");
		expect(svcV2.needsRotation(rotated)).toBe(false);
		expect(rotated.startsWith("env:v1:v2:")).toBe(true);
		expect(await svcV2.decrypt(rotated, "tenantA:user1:aadhaar")).toBe("123456789012");
	});
});
