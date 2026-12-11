import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("../db", () => ({ db: {} }));
vi.mock("../logger", () => ({
	auditLog: vi.fn(),
	logCopilotEvent: vi.fn(),
	logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../gemini-service", () => ({ callGemini: vi.fn() }));

import { requireCloudIap } from "../middleware/cloud-iap";
import { gmailWatchService } from "../services/gmail-watch-service";
import { extractGoogleMeetCode } from "../services/admin-copilot/meetingAgent";
import { googleWorkspaceAuth } from "../services/google-workspace-auth";

function createMockRes() {
	const res: any = {
		statusCode: 200,
		body: null,
		status(code: number) {
			this.statusCode = code;
			return this;
		},
		json(payload: unknown) {
			this.body = payload;
			return this;
		},
	};
	return res;
}

describe("Google Workspace Upgrades (Phases 1–3 + Extensions)", () => {
	const origEnv = { ...process.env };

	beforeEach(() => {
		process.env = { ...origEnv };
	});

	afterEach(() => {
		process.env = { ...origEnv };
	});

	describe("Cloud IAP Zero-Trust Middleware", () => {
		it("passes through when GOOGLE_CLOUD_IAP_ENABLED is not 'true'", async () => {
			delete process.env.GOOGLE_CLOUD_IAP_ENABLED;
			const req: any = { headers: {}, path: "/api/admin/test" };
			const res = createMockRes();
			const next = vi.fn();

			await requireCloudIap(req, res, next);
			expect(next).toHaveBeenCalledOnce();
		});

		it("returns 503 when IAP is enabled without GOOGLE_CLOUD_IAP_AUDIENCE", async () => {
			process.env.GOOGLE_CLOUD_IAP_ENABLED = "true";
			delete process.env.GOOGLE_CLOUD_IAP_AUDIENCE;
			const req: any = { headers: {}, path: "/api/admin/test" };
			const res = createMockRes();
			const next = vi.fn();

			await requireCloudIap(req, res, next);
			expect(next).not.toHaveBeenCalled();
			expect(res.statusCode).toBe(503);
			expect(res.body?.error?.error_code).toBe("CLOUD_IAP_MISCONFIGURED");
		});

		it("returns 401 when IAP is enabled and assertion header is missing", async () => {
			process.env.GOOGLE_CLOUD_IAP_ENABLED = "true";
			process.env.GOOGLE_CLOUD_IAP_AUDIENCE = "/projects/123/global/backendServices/456";
			const req: any = { headers: {}, path: "/api/admin/test" };
			const res = createMockRes();
			const next = vi.fn();

			await requireCloudIap(req, res, next);
			expect(next).not.toHaveBeenCalled();
			expect(res.statusCode).toBe(401);
			expect(res.body?.error?.error_code).toBe("CLOUD_IAP_REQUIRED");
		});
	});

	describe("Gmail Pub/Sub Push Decoder", () => {
		it("decodes valid base64 Gmail Pub/Sub notification payloads", () => {
			const encoded = Buffer.from(
				JSON.stringify({
					emailAddress: "Support@FintekPro.com",
					historyId: 987654,
				}),
				"utf8",
			).toString("base64");

			const decoded = gmailWatchService.decodePubSubPushBody({
				message: { data: encoded },
			});
			expect(decoded).toEqual({
				emailAddress: "support@fintekpro.com",
				historyId: "987654",
			});
		});

		it("returns null for malformed or missing payloads", () => {
			expect(gmailWatchService.decodePubSubPushBody(null)).toBeNull();
			expect(gmailWatchService.decodePubSubPushBody({})).toBeNull();
			expect(
				gmailWatchService.decodePubSubPushBody({ message: { data: "not-json" } }),
			).toBeNull();
		});
	});

	describe("Google Meet Code Extractor", () => {
		it("extracts meeting code from standard Google Meet links", () => {
			expect(extractGoogleMeetCode("https://meet.google.com/abc-defg-hij")).toBe(
				"abc-defg-hij",
			);
			expect(
				extractGoogleMeetCode("https://meet.google.com/XYZ-ABCD-EFG?authuser=0"),
			).toBe("xyz-abcd-efg");
		});

		it("returns null for non-Meet links or empty input", () => {
			expect(extractGoogleMeetCode("https://zoom.us/j/123456")).toBeNull();
			expect(extractGoogleMeetCode(null)).toBeNull();
			expect(extractGoogleMeetCode("")).toBeNull();
		});
	});

	describe("Workspace Groups -> FintekPro RBAC Mapping", () => {
		it("maps Workspace group emails to FintekPro roles", () => {
			process.env.GOOGLE_WORKSPACE_DOMAIN = "fintekpro.com";
			const roles = googleWorkspaceAuth.mapWorkspaceGroupsToRoles([
				"admins@fintekpro.com",
				"rias@fintekpro.com",
				"compliance@fintekpro.com",
				"unknown@external.com",
			]);
			expect(roles).toEqual(expect.arrayContaining(["admin", "agent", "compliance"]));
			expect(roles).toHaveLength(3);
		});
	});
});
