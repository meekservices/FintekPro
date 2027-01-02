import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RESERVED_AGENT_CLIENT_SEGMENTS = new Set([
	"marketing",
	"treasury",
	"portal",
	"wealth",
	"crm",
	"dashboard",
]);

describe("agent :agentId/clients route-shadowing guard (Express 5)", () => {
	let server: Server;
	let baseUrl: string;
	let requireAgentCalls = 0;

	beforeAll(async () => {
		const app = express();

		// Mirrors server/routes/admin/index-5-1.ts registered BEFORE marketing/treasury routes
		app.get(
			"/api/agent/:agentId/clients",
			(req, _res, next) => {
				if (
					RESERVED_AGENT_CLIENT_SEGMENTS.has(req.params.agentId.toLowerCase())
				) {
					return next("route");
				}
				return next();
			},
			(_req, _res, next) => {
				requireAgentCalls += 1;
				return next();
			},
			(req, res) => {
				res.json({ handler: "agentById", agentId: req.params.agentId });
			},
		);

		// Downstream static namespace routes registered later (marketing-routes.ts, agent-advisory-3.ts)
		app.get("/api/agent/marketing/clients", (_req, res) => {
			res.json({ handler: "marketing" });
		});

		app.get("/api/agent/treasury/clients", (_req, res) => {
			res.json({ handler: "treasury" });
		});

		await new Promise<void>((resolve) => {
			server = app.listen(0, "127.0.0.1", () => resolve());
		});
		const address = server.address() as AddressInfo;
		baseUrl = `http://127.0.0.1:${address.port}`;
	});

	afterAll(async () => {
		await new Promise<void>((resolve, reject) => {
			server.close((err) => (err ? reject(err) : resolve()));
		});
	});

	it("bypasses :agentId and requireAgent for /api/agent/marketing/clients", async () => {
		const before = requireAgentCalls;
		const res = await fetch(`${baseUrl}/api/agent/marketing/clients`);
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(body).toEqual({ handler: "marketing" });
		expect(requireAgentCalls).toBe(before);
	});

	it("bypasses :agentId and requireAgent for /api/agent/treasury/clients", async () => {
		const before = requireAgentCalls;
		const res = await fetch(`${baseUrl}/api/agent/treasury/clients`);
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(body).toEqual({ handler: "treasury" });
		expect(requireAgentCalls).toBe(before);
	});

	it("bypasses :agentId case-insensitively for /api/agent/Marketing/clients", async () => {
		const before = requireAgentCalls;
		const res = await fetch(`${baseUrl}/api/agent/Marketing/clients`);
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(body).toEqual({ handler: "marketing" });
		expect(requireAgentCalls).toBe(before);
	});

	it("routes real agent UUIDs through requireAgent to the :agentId handler", async () => {
		const before = requireAgentCalls;
		const agentId = "dc41e192-05de-481c-b1cc-947d8ea42cff";
		const res = await fetch(`${baseUrl}/api/agent/${agentId}/clients`);
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(body).toEqual({ handler: "agentById", agentId });
		expect(requireAgentCalls).toBe(before + 1);
	});
});

describe("registerAgentCampaignRoutes consolidated route registration", () => {
	it("mounts preview, status, analytics, and channel routes without a dead :channel stub", async () => {
		const { registerAgentCampaignRoutes } = await import(
			"../routes/marketing/agent-campaigns-routes"
		);
		const testApp = express();
		registerAgentCampaignRoutes(testApp);

		const stack = (
			testApp as unknown as {
				router?: {
					stack?: Array<{
						route?: { path: string; methods: Record<string, boolean> };
					}>;
				};
				_router?: {
					stack?: Array<{
						route?: { path: string; methods: Record<string, boolean> };
					}>;
				};
			}
		).router?.stack ??
			(
				testApp as unknown as {
					_router?: {
						stack?: Array<{
							route?: { path: string; methods: Record<string, boolean> };
						}>;
					};
				}
			)._router?.stack ??
			[];

		const routes = stack
			.filter((l) => l.route)
			.map((l) => ({
				path: l.route!.path,
				methods: Object.keys(l.route!.methods).sort(),
			}));

		expect(routes).toContainEqual({
			path: "/api/agent/campaigns/preview",
			methods: ["post"],
		});
		expect(routes).toContainEqual({
			path: "/api/agent/campaigns",
			methods: ["get"],
		});
		expect(routes).toContainEqual({
			path: "/api/agent/campaigns/:id/status",
			methods: ["get"],
		});
		expect(routes).toContainEqual({
			path: "/api/agent/campaigns/:campaignId/sync-analytics",
			methods: ["post"],
		});
		expect(routes).toContainEqual({
			path: "/api/agent/campaigns/whatsapp",
			methods: ["post"],
		});
		expect(routes).toContainEqual({
			path: "/api/agent/campaigns/email",
			methods: ["post"],
		});
		expect(routes).toContainEqual({
			path: "/api/agent/campaigns/sms",
			methods: ["post"],
		});
		expect(routes).toContainEqual({
			path: "/api/agent/marketing/contact-hygiene",
			methods: ["get"],
		});
		expect(routes).toContainEqual({
			path: "/api/agent/marketing/contact-hygiene/apply",
			methods: ["post"],
		});
		expect(
			routes.some((r) => r.path === "/api/agent/campaigns/:channel"),
		).toBe(false);
	});
});
