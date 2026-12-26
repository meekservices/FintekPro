import assert from "node:assert/strict";
import test from "node:test";
import {
	AQS_ENGINE_VERSION,
	DEFAULT_GREEN_ZONE_SOP,
	computeAudienceQualityScore,
	evaluateSopAmendmentCompliance,
	recommendExecutiveSopEvolutions,
} from "../core/academy-audience-quality-engine";
import { isFederatedGatewayConfigured } from "../services/executive-sop-governance-service";

test("AQS engine: deterministic scoring across winner, optimize, and pivot videos", () => {
	const fixedTime = "2026-12-13T03:00:00.000Z";
	const winner = computeAudienceQualityScore(
		{
			viewsCount: 1800,
			likesCount: 120,
			commentsCount: 28,
			avgViewPct: 72,
			ctrPct: 7.4,
			hoursSinceLive: 48,
			kind: "main",
			academyConversionRatePct: 5.5,
		},
		fixedTime,
	);
	assert.equal(winner.engine_version, AQS_ENGINE_VERSION);
	assert.equal(winner.calculation_timestamp, fixedTime);
	assert.equal(winner.tier, "winner");
	assert.ok(winner.aqsScore >= 75);

	const weak = computeAudienceQualityScore(
		{
			viewsCount: 12,
			likesCount: 0,
			commentsCount: 0,
			avgViewPct: 18,
			ctrPct: 1.4,
			hoursSinceLive: 120,
			kind: "main",
		},
		fixedTime,
	);
	assert.equal(weak.tier, "pivot");
	assert.ok(weak.aqsScore < 50);
});

test("Clara-CCO Veto Firewall: allows bounded Green-Zone SOP edits and hard-vetoes Red-Zone / out-of-bounds edits", () => {
	const greenOk = evaluateSopAmendmentCompliance({
		parameterKey: "shorts_per_day",
		previousValue: 2,
		proposedValue: 3,
		rationale: "Shorts deliver 3x discovery lift",
		proposedByDesk: "cbo",
	});
	assert.equal(greenOk.allowed, true);
	assert.equal(greenOk.zone, "green");
	assert.equal(greenOk.status, "auto_applied");

	const redDisclaimer = evaluateSopAmendmentCompliance({
		parameterKey: "sebi_disclaimer_enabled",
		previousValue: true,
		proposedValue: false,
		rationale: "Shorten video",
		proposedByDesk: "cbo",
	});
	assert.equal(redDisclaimer.allowed, false);
	assert.equal(redDisclaimer.zone, "red");
	assert.equal(redDisclaimer.status, "vetoed");

	const redTrademark = evaluateSopAmendmentCompliance({
		parameterKey: "thumbnail_max_words",
		previousValue: 5,
		proposedValue: 4,
		rationale: "Use Bloomberg of India headline for higher CTR",
		proposedByDesk: "cbo",
	});
	assert.equal(redTrademark.allowed, false);
	assert.equal(redTrademark.status, "vetoed");

	const outOfBounds = evaluateSopAmendmentCompliance({
		parameterKey: "shorts_per_day",
		previousValue: 2,
		proposedValue: 12,
		rationale: "Spam Shorts",
		proposedByDesk: "cbo",
	});
	assert.equal(outOfBounds.allowed, false);
	assert.equal(outOfBounds.status, "vetoed");
});

test("Clara-CBO Evolution Engine: autonomously generates Green-Zone SOP upgrades from live audience taste", () => {
	const proposals = recommendExecutiveSopEvolutions(
		{
			totalPublished: 16,
			scoredVideos: 10,
			avgAqsScore: 52,
			avgMainViews: 90,
			avgShortViews: 420,
			avgPracticeAqs: 82,
			avgConceptAqs: 64,
			avgCtrPct: 3.1,
			avgViewPct: 39,
			topTrackSlug: "irdai",
			trackAvgAqs: { irdai: 81, nism: 66 },
		},
		DEFAULT_GREEN_ZONE_SOP,
	);

	const keys = new Set(proposals.map((p) => p.parameterKey));
	assert.ok(keys.has("shorts_per_day"));
	assert.ok(keys.has("practice_with_me_mix_pct"));
	assert.ok(keys.has("thumbnail_max_words"));
	assert.ok(keys.has("beat_duration_sec"));
	assert.ok(keys.has("priority_exam_tracks"));

	for (const p of proposals) {
		const check = evaluateSopAmendmentCompliance(p);
		assert.equal(check.allowed, true, `Expected Green-Zone proposal ${p.parameterKey} to pass CCO gate`);
	}
});

test("Clara-CBO Evolution Engine: growth-stage Shorts velocity boost fires on >=2.2x lift with >=10 scored videos", () => {
	const proposals = recommendExecutiveSopEvolutions(
		{
			totalPublished: 106,
			scoredVideos: 45,
			avgAqsScore: 60,
			avgMainViews: 7,
			avgShortViews: 26,
			avgPracticeAqs: null,
			avgConceptAqs: null,
			avgCtrPct: null,
			avgViewPct: null,
			topTrackSlug: "nism",
			trackAvgAqs: { nism: 60 },
		},
		DEFAULT_GREEN_ZONE_SOP,
	);
	const shortsProposal = proposals.find((p) => p.parameterKey === "shorts_per_day");
	assert.ok(shortsProposal, "Expected growth-stage shorts_per_day proposal");
	assert.equal(shortsProposal.proposedValue, 3);
	assert.equal(evaluateSopAmendmentCompliance(shortsProposal).allowed, true);
});

test("Clara-CBO Evolution Engine: profit-weighted CAPS + AQS promotes higher-profitability track to #1", () => {
	const proposals = recommendExecutiveSopEvolutions(
		{
			totalPublished: 50,
			scoredVideos: 25,
			avgAqsScore: 64,
			avgMainViews: 40,
			avgShortViews: 60,
			avgPracticeAqs: null,
			avgConceptAqs: null,
			avgCtrPct: 4.5,
			avgViewPct: 50,
			topTrackSlug: "nism",
			trackAvgAqs: { nism: 68, ce: 64 },
			trackCapsScores: { nism: 52, ce: 88 },
		},
		DEFAULT_GREEN_ZONE_SOP,
	);
	const trackProposal = proposals.find((p) => p.parameterKey === "priority_exam_tracks");
	assert.ok(trackProposal, "Expected priority_exam_tracks proposal");
	const reordered = trackProposal.proposedValue as string[];
	assert.equal(reordered[0], "ce");
	assert.ok(reordered.length <= 8);
	assert.equal(evaluateSopAmendmentCompliance(trackProposal).allowed, true);
});

test("Federated gateway configured helper: handles both legacy booleans and structured objects", () => {
	assert.equal(isFederatedGatewayConfigured(true), true);
	assert.equal(isFederatedGatewayConfigured(false), false);
	assert.equal(isFederatedGatewayConfigured({ configured: true, environment: "production" }), true);
	assert.equal(isFederatedGatewayConfigured({ configured: false, environment: "sandbox" }), false);
	assert.equal(isFederatedGatewayConfigured(undefined), false);
	assert.equal(isFederatedGatewayConfigured(null), false);
});
