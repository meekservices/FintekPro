import { describe, expect, it } from "vitest";
import { maskSensitiveFields } from "../middleware/sensitive-data-masking";

describe("sensitiveDataMasking phone vs Aadhaar guard", () => {
	it("preserves 12-digit Indian E.164 phone numbers in phone/mobile fields", () => {
		const payload = {
			phone: "+919876543210",
			mobile: "919812345678",
			primaryMobile: "+919606697222",
			contactPhone: "919686854321",
		};
		const masked = maskSensitiveFields(payload);
		expect(masked.phone).toBe("+919876543210");
		expect(masked.mobile).toBe("919812345678");
		expect(masked.primaryMobile).toBe("+919606697222");
		expect(masked.contactPhone).toBe("919686854321");
	});

	it("still masks PAN and Aadhaar in dedicated and unstructured fields", () => {
		const payload = {
			pan: "ABCDE1234F",
			aadhaar: "234567890123",
			notes: "Client PAN ABCDE1234F and Aadhaar 2345 6789 0123",
			phone: "ABCDE1234F",
		};
		const masked = maskSensitiveFields(payload);
		expect(masked.pan).toBe("ABCD****4F");
		expect(masked.aadhaar).toBe("XXXX XXXX 0123");
		expect(masked.notes).toBe(
			"Client PAN ABCD****4F and Aadhaar XXXX XXXX 0123",
		);
		expect(masked.phone).toBe("ABCD****4F");
	});
});
