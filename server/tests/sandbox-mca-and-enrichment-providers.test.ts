import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";

vi.mock("axios", async () => {
	const actual = await vi.importActual<typeof import("axios")>("axios");
	return {
		...actual,
		default: {
			...actual.default,
			post: vi.fn(),
			get: vi.fn(),
			create: vi.fn(() => ({
				get: vi.fn(),
				post: vi.fn(),
			})),
		},
	};
});

vi.mock("../utils/distributed-cache", () => ({
	distributedCache: {
		getJson: vi.fn().mockResolvedValue(null),
		setJson: vi.fn().mockResolvedValue(undefined),
	},
}));

vi.mock("../logger", () => ({
	logger: {
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
	},
}));

import {
	clearSandboxToken,
	getSandboxBaseUrl,
} from "../utils/sandbox-config";
import { isValidCinOrLlpin, mcaService } from "../services/mca-service";

describe("Sandbox config & MCA endpoint contracts", () => {
	const originalEnv = { ...process.env };

	beforeEach(() => {
		vi.clearAllMocks();
		clearSandboxToken();
		process.env = { ...originalEnv };
		delete process.env.SANDBOX_BASE_URL;
		process.env.SANDBOX_API_KEY = "key_live_unit_test_000000000000";
		process.env.SANDBOX_API_SECRET = "secret_unit_test_000000000000";
	});

	afterEach(() => {
		process.env = originalEnv;
		vi.unstubAllGlobals();
	});

	it("auto-selects production Sandbox URL for key_live_ and test URL for key_test_", () => {
		process.env.SANDBOX_API_KEY = "key_live_abc123";
		expect(getSandboxBaseUrl()).toBe("https://api.sandbox.co.in");

		process.env.SANDBOX_API_KEY = "key_test_abc123";
		expect(getSandboxBaseUrl()).toBe("https://test-api.sandbox.co.in");

		process.env.SANDBOX_BASE_URL = "https://custom.sandbox.example/";
		expect(getSandboxBaseUrl()).toBe("https://custom.sandbox.example");
	});

	it("validates 21-char CINs and 4-to-5 digit LLPINs", () => {
		expect(isValidCinOrLlpin("L85110KA1981PLC013115")).toBe(true);
		expect(isValidCinOrLlpin("AAO-0590")).toBe(true);
		expect(isValidCinOrLlpin("aah-12345")).toBe(true);
		expect(isValidCinOrLlpin("BAD")).toBe(false);
		expect(isValidCinOrLlpin("AA-1234")).toBe(false);
	});

	it("calls active POST /kyc/mca/company/master-data with raw JWT (no Bearer prefix) for CIN and LLPIN", async () => {
		const postMock = axios.post as unknown as ReturnType<typeof vi.fn>;
		postMock
			.mockResolvedValueOnce({
				data: { data: { access_token: "raw.jwt.token", expires_in: 3600 } },
			})
			.mockResolvedValueOnce({
				data: {
					code: 200,
					data: {
						cin: "AAH-12345",
						company_name: "ACME ADVISORS LLP",
						company_status: "Active",
						company_registration_date: "2020-01-15",
						authorized_capital: 500000,
						paidup_capital: 100000,
					},
				},
			});

		const result = await mcaService.getCompanyByCIN("aah-12345");
		expect(result?.cin).toBe("AAH-12345");
		expect(result?.companyName).toBe("ACME ADVISORS LLP");
		expect(result?.authorizedCapital).toBe(500000);
		expect(result?.paidUpCapital).toBe(100000);

		const mcaCall = postMock.mock.calls[1];
		expect(mcaCall[0]).toBe(
			"https://api.sandbox.co.in/kyc/mca/company/master-data",
		);
		expect(mcaCall[1]).toEqual({ cin: "AAH-12345" });
		expect(mcaCall[2].headers.Authorization).toBe("raw.jwt.token");
		expect(mcaCall[2].headers.Authorization.startsWith("Bearer ")).toBe(false);
		expect(mcaCall[2].headers["x-api-key"]).toBe(
			"key_live_unit_test_000000000000",
		);
		expect(mcaCall[2].headers["x-api-version"]).toBe("1.0.0");
	});

	it("getCompanyByCINWithDetails uses active endpoint and does not call decommissioned fallback on 404", async () => {
		const postMock = axios.post as unknown as ReturnType<typeof vi.fn>;
		postMock
			.mockResolvedValueOnce({
				data: { data: { access_token: "raw.jwt.token", expires_in: 3600 } },
			})
			.mockRejectedValueOnce({
				response: { status: 404, data: { code: 404, message: "Not Found" } },
			});

		const res = await mcaService.getCompanyByCINWithDetails("AAO-0590");
		expect(res.success).toBe(false);
		expect(res.error?.code).toBe(404);
		// Only auth + single modern master-data call (no dead legacy fallback)
		expect(postMock).toHaveBeenCalledTimes(2);
		expect(postMock.mock.calls[1][0]).toBe(
			"https://api.sandbox.co.in/kyc/mca/company/master-data",
		);
	});

	it("searchCompanyByName collapses punctuation/double-spaces and returns [] on 404 without legacy fallback", async () => {
		const postMock = axios.post as unknown as ReturnType<typeof vi.fn>;
		const getMock = axios.get as unknown as ReturnType<typeof vi.fn>;
		postMock.mockResolvedValueOnce({
			data: { data: { access_token: "raw.jwt.token", expires_in: 3600 } },
		});
		getMock.mockRejectedValueOnce({
			response: { status: 404, data: { code: 404, message: "Not Found" } },
		});

		const results = await mcaService.searchCompanyByName(
			"Vinayak & Mrityunjaya Chartered Accountants",
		);
		expect(results).toEqual([]);
		expect(getMock).toHaveBeenCalledTimes(1);
		expect(getMock.mock.calls[0][0]).toContain(
			"company_name=Vinayak%20Mrityunjaya%20Chartered%20Accountants",
		);
		expect(getMock.mock.calls[0][1].headers.Authorization).toBe("raw.jwt.token");
		// Only /authenticate called via axios.post — no legacy /mca/company/search fallback
		expect(postMock).toHaveBeenCalledTimes(1);
	});

	it("getDirectorByDIN skips HTTP call cleanly for discontinued Sandbox DIN endpoint", async () => {
		const postMock = axios.post as unknown as ReturnType<typeof vi.fn>;
		const getMock = axios.get as unknown as ReturnType<typeof vi.fn>;
		const res = await mcaService.getDirectorByDIN("01234567");
		expect(res).toBeNull();
		expect(postMock).not.toHaveBeenCalled();
		expect(getMock).not.toHaveBeenCalled();
	});
});

describe("Probe42 v1.3 & Explorium circuit breakers", () => {
	const originalEnv = { ...process.env };

	beforeEach(() => {
		vi.clearAllMocks();
		vi.resetModules();
		process.env = { ...originalEnv };
	});

	afterEach(() => {
		process.env = originalEnv;
		vi.unstubAllGlobals();
	});

	it("Probe42 sends x-api-version: 1.3, classifies IP-policy 403, and opens circuit breaker", async () => {
		process.env.PROBE42_API_KEY = "probe_unit_test_key";
		delete process.env.PROBE42_BASE_URL;

		const mockGet = vi.fn().mockRejectedValue({
			response: {
				status: 403,
				data: {
					Message:
						"User: anonymous is not authorized because no resource-based policy allows invoke",
				},
			},
		});
		const createMock = axios.create as unknown as ReturnType<typeof vi.fn>;
		createMock.mockReturnValue({ get: mockGet, post: vi.fn() });

		const { Probe42Service } = await import("../services/probe42-service");
		const svc = new Probe42Service();

		expect(createMock).toHaveBeenCalledWith(
			expect.objectContaining({
				baseURL: "https://api.probe42.in/probe_pro",
				headers: expect.objectContaining({
					"x-api-version": "1.3",
				}),
			}),
		);

		const first = await svc.getCompanyProfile("L85110KA1981PLC013115");
		expect(first.success).toBe(false);
		expect(first.error).toContain("egress IP");
		expect(first.isApiKeyMissing).toBe(false);
		expect(mockGet).toHaveBeenCalledTimes(1);

		// Second call short-circuits immediately via cooldown without hitting HTTP again
		const second = await svc.getDirectors("L85110KA1981PLC013115");
		expect(second.success).toBe(false);
		expect(second.error).toContain("circuit breaker");
		expect(mockGet).toHaveBeenCalledTimes(1);

		svc.resetCooldown();
		await svc.searchCompanies("Infosys");
		expect(mockGet).toHaveBeenCalledTimes(2);
		expect(mockGet.mock.calls[1][0]).toBe("/entities?name=Infosys");
	});

	it("Explorium uses businesses_to_match payload and opens circuit breaker immediately on ENOTFOUND", async () => {
		process.env.EXPLORIUM_API_KEY = "exp_unit_test_key";
		process.env.EXPLORIUM_PARTNER_ID = "partner_unit_test_id";

		const fetchMock = vi.fn().mockRejectedValue(
			Object.assign(new Error("getaddrinfo ENOTFOUND api.explorium.ai"), {
				code: "ENOTFOUND",
			}),
		);
		vi.stubGlobal("fetch", fetchMock);

		const { matchBusiness, resetExploriumCooldown } = await import(
			"../services/explorium-service"
		);
		resetExploriumCooldown();

		const first = await matchBusiness("Infosys", "infosys.com");
		expect(first).toBeNull();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
			businesses_to_match: [{ name: "Infosys", domain: "infosys.com" }],
		});

		// Subsequent call short-circuits immediately without retry
		const second = await matchBusiness("TCS", "tcs.com");
		expect(second).toBeNull();
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
});
