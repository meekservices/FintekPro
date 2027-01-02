import { describe, expect, it } from "vitest";
import {
	SEBI_MARKETING_LINTER_VERSION,
	lintMarketingCopy,
} from "../core/sebi-marketing-linter";
import {
	classifyInboundWhatsAppIntent,
	metaWhatsAppService,
} from "../services/meta-whatsapp-service";
import { planProspectClientHygiene } from "../services/contact-hygiene-service";
import { whatsAppMarketingService } from "../services/whatsapp-marketing-service";

describe("SEBI pre-send marketing phrasing linter", () => {
	it("blocks guaranteed returns, deterministic profits, speculative tips, and outperformance promises", () => {
		const guaranteed = lintMarketingCopy({
			channel: "whatsapp",
			body: "Invest now for 100% guaranteed returns every month!",
		});
		expect(guaranteed.passed).toBe(false);
		expect(guaranteed.blockingCount).toBeGreaterThanOrEqual(1);
		expect(guaranteed.violations[0].ruleId).toBe("SEBI_GUARANTEED_RETURNS");
		expect(guaranteed.engine_version).toBe(SEBI_MARKETING_LINTER_VERSION);
		expect(guaranteed.inputsUsed.channel).toBe("whatsapp");
		expect(guaranteed.rulesEvaluatedCount).toBe(6);

		const doubleMoney = lintMarketingCopy({
			channel: "email",
			subject: "Exclusive Offer",
			body: "<p>Our strategy will <b>double your money</b> in 2 years.</p>",
		});
		expect(doubleMoney.passed).toBe(false);
		expect(
			doubleMoney.violations.some(
				(v) => v.ruleId === "SEBI_DETERMINISTIC_PROFIT",
			),
		).toBe(true);
		expect(doubleMoney.inputsUsed.hasSubject).toBe(true);

		const jackpot = lintMarketingCopy({
			channel: "sms",
			body: "Get our jackpot stock call before market open!",
		});
		expect(jackpot.passed).toBe(false);
		expect(
			jackpot.violations.some(
				(v) => v.ruleId === "SEBI_SPECULATIVE_TIP_LANGUAGE",
			),
		).toBe(true);

		const beat = lintMarketingCopy({
			channel: "whatsapp",
			body: "This fund is guaranteed to beat Nifty next year.",
		});
		expect(beat.passed).toBe(false);
		expect(
			beat.violations.some(
				(v) => v.ruleId === "SEBI_OUTPERFORMANCE_GUARANTEE",
			),
		).toBe(true);
	});

	it("warns on uncaveated return metrics and missing risk disclosures without hard-blocking", () => {
		const metric = lintMarketingCopy({
			channel: "whatsapp",
			body: "This mutual fund delivered 18.5% CAGR over 5 years.",
		});
		expect(metric.passed).toBe(true);
		expect(metric.blockingCount).toBe(0);
		expect(metric.warningCount).toBeGreaterThanOrEqual(1);
		expect(
			metric.violations.some(
				(v) => v.ruleId === "SEBI_UNCAVEATED_RETURN_METRIC",
			),
		).toBe(true);
		expect(
			metric.violations.some(
				(v) => v.ruleId === "SEBI_MISSING_RISK_DISCLOSURE",
			),
		).toBe(true);
	});

	it("passes all 4 new Meta templates and festival greeting cleanly", () => {
		const copies = [
			"Hello Rahul, this is Sangram from FintekPro Advisory. Following up regarding your mutual fund portfolio tailored to your financial goals and risk profile. Investments are subject to market risks. Tap below if you would like to schedule a brief discussion.",
			"Hello Rahul, your Q1 2027 portfolio health check is ready for review with FintekPro. Summary: Asset allocation checkup available. Periodic asset-allocation reviews help align investments with your horizon. Market investments are subject to volatility.",
			"Hello Rahul, action is required on your FintekPro account to complete PAN and CKYC Verification (Reference: KYC-2027-Q1). Please submit the pending details in your portal or tap below if you need assistance from our compliance desk.",
			"Hello Rahul, you are invited to an educational FintekPro briefing on FY 2026-27 Capital Gains and Asset Allocation scheduled for Saturday 10 Jan, 11:00 AM IST. Educational session only; securities market investments are subject to market risks.",
			"Warm greetings from FintekPro, Rahul! Wishing you and your family a joyful New Year 2027. Wishing you health, happiness, and steady financial progress.",
		];

		for (const body of copies) {
			const res = lintMarketingCopy({ channel: "whatsapp", body });
			expect(res.passed).toBe(true);
			expect(res.blockingCount).toBe(0);
			expect(res.warningCount).toBe(0);
		}
	});
});

describe("Inbound Meta WhatsApp intent classification & webhook parsing", () => {
	it("classifies opt-out, engaged quick-reply CTAs, and general replies deterministically", () => {
		expect(classifyInboundWhatsAppIntent("Stop promotions")).toBe("opt_out");
		expect(classifyInboundWhatsAppIntent("STOP")).toBe("opt_out");
		expect(classifyInboundWhatsAppIntent("Schedule Call")).toBe(
			"engaged_action",
		);
		expect(classifyInboundWhatsAppIntent("Book Review")).toBe("engaged_action");
		expect(classifyInboundWhatsAppIntent("Need Assistance")).toBe(
			"engaged_action",
		);
		expect(classifyInboundWhatsAppIntent("Confirm Seat")).toBe(
			"engaged_action",
		);
		expect(classifyInboundWhatsAppIntent("Thanks, will check later")).toBe(
			"general_reply",
		);
		// Opt-out always beats engagement if payload contradicts title
		expect(classifyInboundWhatsAppIntent("Schedule Call", "UNSUBSCRIBE")).toBe(
			"opt_out",
		);
	});

	it("extracts contextMessageId, buttonPayload, profileName, and intent from Meta webhook payloads", () => {
		const parsed = metaWhatsAppService.handleWebhookPayload({
			object: "whatsapp_business_account",
			entry: [
				{
					changes: [
						{
							field: "messages",
							value: {
								contacts: [
									{
										wa_id: "919876543210",
										profile: { name: "Test Investor" },
									},
								],
								messages: [
									{
										id: "wamid.inbound-1",
										from: "919876543210",
										type: "button",
										timestamp: "1798836061",
										context: { id: "wamid.outbound-99" },
										button: {
											text: "Schedule Call",
											payload: "SCHEDULE_CALL_PAYLOAD",
										},
									},
									{
										id: "wamid.inbound-2",
										from: "919876543211",
										type: "interactive",
										interactive: {
											button_reply: {
												id: "stop_btn",
												title: "Stop promotions",
											},
										},
									},
								],
							},
						},
					],
				},
			],
		});

		expect(parsed.processedMessages).toBe(2);
		expect(parsed.inboundMessages[0]).toMatchObject({
			messageId: "wamid.inbound-1",
			buttonPayload: "SCHEDULE_CALL_PAYLOAD",
			contextMessageId: "wamid.outbound-99",
			profileName: "Test Investor",
			intent: "engaged_action",
			isOptOut: false,
		});
		expect(parsed.inboundMessages[1]).toMatchObject({
			messageId: "wamid.inbound-2",
			intent: "opt_out",
			isOptOut: true,
		});
	});
});

describe("Contact hygiene deduplication planner", () => {
	it("groups duplicate Zoho bank records, picks most complete winner, backfills missing fields, and flags test rows separately", () => {
		const plan = planProspectClientHygiene([
			{
				id: "sh-1",
				agentId: "agent-1",
				name: "Shinhan Bank",
				email: null,
				mobile: null,
				state: "prospect",
				createdAt: "2026-01-01T00:00:00Z",
			},
			{
				id: "sh-2",
				agentId: "agent-1",
				name: "Shinhan Bank",
				email: "treasury@shinhan.example.in",
				mobile: "9876543210",
				pan: null,
				state: "prospect",
				createdAt: "2026-02-01T00:00:00Z",
			},
			{
				id: "sh-3",
				agentId: "agent-1",
				name: "shinhan   bank ",
				email: null,
				mobile: null,
				pan: "ABCDE1234F",
				state: "prospect",
				createdAt: "2026-03-01T00:00:00Z",
			},
			{
				id: "in-1",
				agentId: "agent-1",
				name: "INDIFI",
				email: "ops@indifi.in",
				mobile: null,
				state: "prospect",
				createdAt: "2026-01-10T00:00:00Z",
			},
			{
				id: "in-2",
				agentId: "agent-1",
				name: "INDIFI",
				email: "ops@indifi.in",
				mobile: null,
				state: "prospect",
				createdAt: "2026-01-11T00:00:00Z",
			},
			{
				id: "in-3",
				agentId: "agent-1",
				name: "INDIFI",
				email: "ops@indifi.in",
				mobile: "9123456789",
				state: "prospect",
				createdAt: "2026-01-12T00:00:00Z",
			},
			{
				id: "test-1",
				agentId: "agent-1",
				name: "Demo Test Account",
				email: "demo@example.com",
				mobile: "9999999999",
				state: "prospect",
				createdAt: "2026-01-15T00:00:00Z",
			},
			{
				id: "archived-1",
				agentId: "agent-1",
				name: "Shinhan Bank",
				email: null,
				mobile: null,
				state: "inactive",
				createdAt: "2026-01-01T00:00:00Z",
			},
		]);

		expect(plan.scannedCount).toBe(7); // ignores already inactive row
		expect(plan.flaggedTestCount).toBe(1);
		expect(plan.flaggedTestContacts[0].id).toBe("test-1");
		expect(plan.flaggedTestContacts[0].reasons).toEqual(
			expect.arrayContaining([
				"test_keyword_in_name",
				"test_email_domain",
				"placeholder_phone",
			]),
		);

		const shinhanByName = plan.groups.find((g) => g.groupKey === "name:shinhan bank");
		expect(shinhanByName).toBeDefined();
		expect(shinhanByName?.winnerId).toBe("sh-3"); // has valid PAN (+3)
		expect(shinhanByName?.duplicateIds).toEqual(["sh-1"]);

		const indifi = plan.groups.find((g) => g.displayName === "INDIFI");
		expect(indifi).toBeDefined();
		expect(indifi?.duplicateIds).toEqual(["in-2"]);
		expect(indifi?.winnerId).toBe("in-1");

		expect(plan.duplicateRowCount).toBe(2);
		expect(plan.uniqueCount).toBe(5);
	});

	it("merges rows sharing the same phone or email and backfills missing PAN/email/mobile", () => {
		const plan = planProspectClientHygiene([
			{
				id: "bank-a",
				agentId: "agent-1",
				name: "Shinhan Bank",
				email: "contact@shinhan.in",
				mobile: "9876543210",
				pan: null,
				state: "prospect",
				createdAt: "2026-01-01T00:00:00Z",
			},
			{
				id: "bank-b",
				agentId: "agent-1",
				name: "Shinhan Bank Corp",
				email: "contact@shinhan.in",
				mobile: "9876543210",
				pan: "ABCDE1234F",
				state: "prospect",
				createdAt: "2026-01-02T00:00:00Z",
			},
			{
				id: "bank-c",
				agentId: "agent-1",
				name: "Shinhan Bank Ltd",
				email: null,
				mobile: "9876543210",
				investmentGoals: "Treasury Yield",
				state: "prospect",
				createdAt: "2026-01-03T00:00:00Z",
			},
		]);

		expect(plan.duplicateGroupsCount).toBe(1);
		expect(plan.duplicateRowCount).toBe(2);
		const grp = plan.groups[0];
		expect(grp.winnerId).toBe("bank-b"); // has phone + email + PAN
		expect(grp.duplicateIds).toEqual(expect.arrayContaining(["bank-a", "bank-c"]));
		expect(grp.patchFields.investmentGoals).toBe("Treasury Yield");
		expect(grp.groupKey).toBe("phone:98******10");
	});
});

describe("WhatsApp new Meta template resolver & catalog", () => {
	it("resolves all 4 new dedicated Meta templates with 3 positional params", () => {
		expect(
			whatsAppMarketingService.resolveMetaTemplatePayload("intro_followup", {
				customer_name: "Rahul",
				advisor_name: "Sangram",
				discussion_topic: "tax harvesting",
			}),
		).toEqual({
			templateName: "fintekpro_intro_followup",
			templateParams: ["Rahul", "Sangram", "tax harvesting"],
		});

		expect(
			whatsAppMarketingService.resolveMetaTemplatePayload("portfolio_review", {
				customer_name: "Rahul",
				review_period: "Q1 2027",
				review_summary: "Asset allocation balanced",
			}),
		).toEqual({
			templateName: "fintekpro_portfolio_review",
			templateParams: ["Rahul", "Q1 2027", "Asset allocation balanced"],
		});

		expect(
			whatsAppMarketingService.resolveMetaTemplatePayload(
				"kyc_document_reminder",
				{
					customer_name: "Rahul",
					pending_step: "CKYC update",
					reference_id: "KYC-101",
				},
			),
		).toEqual({
			templateName: "fintekpro_kyc_document_reminder",
			templateParams: ["Rahul", "CKYC update", "KYC-101"],
		});

		expect(
			whatsAppMarketingService.resolveMetaTemplatePayload(
				"webinar_event_invite",
				{
					customer_name: "Rahul",
					event_title: "Budget 2027 Briefing",
					event_datetime: "10 Feb, 11:00 AM IST",
				},
			),
		).toEqual({
			templateName: "fintekpro_webinar_event_invite",
			templateParams: [
				"Rahul",
				"Budget 2027 Briefing",
				"10 Feb, 11:00 AM IST",
			],
		});

		const catalogIds = whatsAppMarketingService
			.getAvailableTemplates()
			.map((t) => t.id);
		expect(catalogIds).toEqual(
			expect.arrayContaining([
				"intro_followup",
				"portfolio_review",
				"kyc_document_reminder",
				"webinar_event_invite",
			]),
		);
	});
});
