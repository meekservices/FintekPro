import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../db", () => ({
	db: {
		select: () => ({
			from: () => ({
				where: () => Promise.reject(new Error("unit-test-no-db")),
			}),
		}),
		insert: () => ({
			values: () => Promise.reject(new Error("unit-test-no-db")),
		}),
	},
}));

import { legalLibraryService } from "../services/legal-library-service";
import { requireCaPortalRole } from "../middleware/roleMiddleware";
import {
	isAdminUser,
	requireClientPortal,
	requirePartnerPortal,
	requireAgentPortal,
	validateSessionPortal,
} from "../subdomain-middleware";

describe("Institutional Legal Library & Problem Solver", () => {
	const origEnv = { ...process.env };

	beforeEach(() => {
		delete process.env.GEMINI_API_KEY;
		delete process.env.GOOGLE_API_KEY;
		delete process.env.AI_INTEGRATIONS_GOOGLE_API_KEY;
	});

	afterEach(() => {
		process.env = { ...origEnv };
	});

	it("supports Boolean search and BNS/BNSS <-> IPC/CrPC crosswalk", async () => {
		const res = await legalLibraryService.searchStatutes({
			q: "IPC 420 AND BNS",
			domain: "criminal",
		});
		expect(res.total).toBeGreaterThanOrEqual(1);
		expect(res.statutes[0].sectionNumber).toContain("318(4)");
		expect(res.statutes[0].legacyEquivalent).toContain("IPC Section 420");
	});

	it("tracks Citator treatment status including OVERRULED alerts", async () => {
		const overruled = await legalLibraryService.searchPrecedents({
			treatmentStatus: "overruled",
		});
		expect(overruled.total).toBeGreaterThanOrEqual(1);
		expect(overruled.precedents[0].citation).toBe("(2014) 9 SCC 129");
		expect(overruled.precedents[0].treatmentStatus).toBe("overruled");

		const nonOverruled = await legalLibraryService.searchPrecedents({
			q: "cheque NOT overruled",
			domain: "commercial",
		});
		expect(
			nonOverruled.precedents.every((p) => p.treatmentStatus !== "overruled"),
		).toBe(true);
	});

	it("calculates deterministic NI Act Sec 138 and Arbitration Sec 34 limitation dates", () => {
		const ni138 = legalLibraryService.calculateLimitation({
			causeType: "ni_138_cheque_dishonour",
			triggerDate: "2026-01-01",
			noticeReceiptDate: "2026-01-20",
		});
		expect(ni138.engine_version).toBe("LEGAL-LIM-1.0.0");
		expect(ni138.intermediate_steps).toHaveLength(4);
		expect(ni138.intermediate_steps[1].date).toBe("2026-01-31"); // +30d notice
		expect(ni138.intermediate_steps[2].date).toBe("2026-02-04"); // +15d from Jan 20
		expect(ni138.deadline_date).toBe("2026-03-06"); // +30d complaint

		const sec34 = legalLibraryService.calculateLimitation({
			causeType: "arbitration_sec34_challenge",
			triggerDate: "2026-01-15",
		});
		expect(sec34.deadline_date).toBe("2026-04-15");
		expect(sec34.condonable_outer_date).toBe("2026-05-15");
	});

	it("generates grounded problem-solver memo and excludes overruled citations", async () => {
		const out = await legalLibraryService.solveLegalProblem({
			domain: "criminal",
			partyRole: "accused",
			stage: "fir_or_arrest_apprehension",
			jurisdiction: "Mumbai",
			factPattern:
				"Commercial vendor payment dispute turned into FIR under BNS 318(4) / IPC 420; seeking anticipatory bail and quashing.",
			reliefSought: "Anticipatory bail and stay of arrest",
		});

		expect(out.fallbackUsed).toBe(true);
		expect(out.analysis.applicable_statutes.length).toBeGreaterThan(0);
		expect(out.analysis.step_by_step_strategy.length).toBeGreaterThan(0);
		expect(
			out.analysis.precedents_cited.every(
				(p) => p.treatmentStatus !== "overruled",
			),
		).toBe(true);
		expect(out.mandatory_disclaimer).toContain("DECISION SUPPORT ONLY");
	});

	it("drafts structured pleadings with court caption & filing checklist", async () => {
		const draft = await legalLibraryService.draftPleading({
			pleadingType: "quashing_petition_bnss_528",
			forum: "High Court of Judicature at Bombay",
			petitionerOrClient: "ABC Fintech Pvt Ltd",
			respondentOrOpponent: "State of Maharashtra & Anr.",
			factsAndGrounds:
				"Purely contractual software SLA dispute given criminal cloak under Section 318(4) BNS.",
			statutes: ["Section 528 BNSS 2023", "Article 226 Constitution of India"],
			reliefPrayed: "Quash FIR No. 112/2026 registered at Cyber Police Station",
		});

		expect(draft.title).toContain("ABC Fintech Pvt Ltd");
		expect(draft.draftText).toContain("HIGH COURT OF JUDICATURE AT BOMBAY");
		expect(draft.draftText).toContain("SECTION 528 BNSS 2023");
		expect(draft.filingChecklist.length).toBeGreaterThanOrEqual(3);
	});
});

describe("CA Portal Role Isolation Middleware (requireCaPortalRole)", () => {
	function runMiddleware(roles: string[], allowed: string[]) {
		const mw = requireCaPortalRole(...allowed);
		let statusCode = 200;
		let body: any = null;
		let nextCalled = false;

		const req: any = { user: { id: "u1", roles } };
		const res: any = {
			status(code: number) {
				statusCode = code;
				return this;
			},
			json(payload: any) {
				body = payload;
				return this;
			},
		};
		mw(req, res, () => {
			nextCalled = true;
		});
		return { statusCode, body, nextCalled };
	}

	it("allows advocate on advocate-only portal routes and blocks CA/CS/partner/client", () => {
		expect(runMiddleware(["advocate"], ["advocate"]).nextCalled).toBe(true);
		expect(runMiddleware(["ca"], ["advocate"]).statusCode).toBe(403);
		expect(runMiddleware(["cs"], ["advocate"]).statusCode).toBe(403);
		expect(runMiddleware(["partner"], ["advocate"]).statusCode).toBe(403);
		expect(runMiddleware(["client"], ["advocate"]).statusCode).toBe(403);
	});

	it("isolates CA and CS routes while allowing shared legal reference to CA/CS/Advocate", () => {
		expect(runMiddleware(["ca"], ["ca"]).nextCalled).toBe(true);
		expect(runMiddleware(["chartered_accountant"], ["ca"]).nextCalled).toBe(true);
		expect(runMiddleware(["advocate"], ["ca"]).statusCode).toBe(403);
		expect(runMiddleware(["cs"], ["ca"]).statusCode).toBe(403);

		expect(runMiddleware(["cs"], ["cs"]).nextCalled).toBe(true);
		expect(runMiddleware(["ca"], ["cs"]).statusCode).toBe(403);

		expect(runMiddleware(["advocate"], ["advocate", "ca", "cs"]).nextCalled).toBe(true);
		expect(runMiddleware(["ca"], ["advocate", "ca", "cs"]).nextCalled).toBe(true);
		expect(runMiddleware(["cs"], ["advocate", "ca", "cs"]).nextCalled).toBe(true);
		expect(runMiddleware(["partner"], ["advocate", "ca", "cs"]).statusCode).toBe(403);
	});

	it("allows admin, superadmin, and super_admin across all portals regardless of subdomain", () => {
		for (const adminRole of ["admin", "superadmin", "super_admin"]) {
			expect(isAdminUser({ roles: [adminRole] })).toBe(true);

			let partnerNext = false;
			requirePartnerPortal(
				{ user: { id: "a1", roles: [adminRole] }, isCaPortal: false, isPartnerPortal: false } as any,
				{ status: () => ({ json: () => {} }) } as any,
				() => { partnerNext = true; },
			);
			expect(partnerNext).toBe(true);

			let agentNext = false;
			requireAgentPortal(
				{ user: { id: "a1", roles: [adminRole] }, isAgentPortal: false, isPartnerPortal: false } as any,
				{ status: () => ({ json: () => {} }) } as any,
				() => { agentNext = true; },
			);
			expect(agentNext).toBe(true);

			let clientNext = false;
			requireClientPortal(
				{ user: { id: "a1", roles: [adminRole] }, isAdminPortal: true } as any,
				{ status: () => ({ json: () => {} }) } as any,
				() => { clientNext = true; },
			);
			expect(clientNext).toBe(true);

			let sessionNext = false;
			const req: any = {
				user: { id: "a1", roles: [adminRole] },
				subdomain: "ca",
				session: { portalType: "admin" },
			};
			validateSessionPortal(req, {} as any, () => { sessionNext = true; });
			expect(sessionNext).toBe(true);
			expect(req.session.portalType).toBe("ca");
		}
	});
});
