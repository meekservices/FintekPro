/**
 * Deterministic Audience Quality Score (AQS) & Executive Desk Self-Evolving SOP Engine
 * YT-SOP v3.5.0 — Pure Core Logic (/core layer, zero I/O, zero hidden randomness)
 *
 * Governs:
 *   1. Deterministic Audience Quality Score (AQS 0..100) for every published Academy video.
 *   2. Clara-CCO Regulatory Veto Firewall for all proposed SOP parameter modifications.
 *   3. Clara-CBO Autonomous Green-Zone SOP Evolution recommendations to increase views & acceptance.
 */

export const AQS_ENGINE_VERSION = "fintekpro-aqs-v1.1.0";
export const CURRENT_SOP_VERSION = "YT-SOP v3.6.0";

export type GreenZoneSopParameterKey =
	| "shorts_per_day"
	| "practice_with_me_mix_pct"
	| "thumbnail_max_words"
	| "beat_duration_sec"
	| "hook_max_sec"
	| "tts_speaking_rate"
	| "peak_short_slots_ist"
	| "peak_main_slot_ist"
	| "priority_exam_tracks";

export interface ActiveGreenZoneSopParameters {
	shorts_per_day: number;
	practice_with_me_mix_pct: number;
	thumbnail_max_words: number;
	beat_duration_sec: number;
	hook_max_sec: number;
	tts_speaking_rate: number;
	peak_short_slots_ist: string[];
	peak_main_slot_ist: string;
	priority_exam_tracks: string[];
}

export const DEFAULT_GREEN_ZONE_SOP: ActiveGreenZoneSopParameters = {
	shorts_per_day: 2,
	practice_with_me_mix_pct: 40,
	thumbnail_max_words: 5,
	beat_duration_sec: 9,
	hook_max_sec: 12,
	tts_speaking_rate: 1.0,
	peak_short_slots_ist: ["08:00", "13:15"],
	peak_main_slot_ist: "19:30",
	priority_exam_tracks: ["nism", "irdai", "cfp", "frm", "cfa"],
};

export interface VideoAudienceInput {
	viewsCount: number;
	likesCount: number;
	commentsCount: number;
	avgViewPct?: number | null; // 0..100
	ctrPct?: number | null; // 0..100 (e.g. 5.2)
	hoursSinceLive: number;
	kind: "main" | "short" | "marathon" | string;
	academyConversionRatePct?: number | null; // optional 0..100
}

export interface AudienceQualityScoreResult {
	engine_version: string;
	calculation_timestamp: string;
	aqsScore: number; // 0..100 integer
	tier: "winner" | "optimize" | "pivot";
	components: {
		retentionScore: number;
		hookOrCtrScore: number;
		engagementScore: number;
		demandScore: number;
	};
	inputs: VideoAudienceInput;
	formula: string;
	steps: string[];
}

export interface SopAmendmentProposal {
	parameterKey: string;
	previousValue: unknown;
	proposedValue: unknown;
	rationale: string;
	proposedByDesk: "cbo" | "cco" | "cfo" | "cto";
	aqsScore?: number | null;
	evidenceMetrics?: Record<string, unknown>;
}

export interface CcoVetoEvaluation {
	engine_version: string;
	calculation_timestamp: string;
	allowed: boolean;
	zone: "green" | "red";
	status: "auto_applied" | "pending_cco_approval" | "vetoed";
	vetoReason: string | null;
	checkedRules: string[];
}

export interface ChannelTelemetrySummary {
	totalPublished: number;
	scoredVideos: number;
	avgAqsScore: number;
	avgMainViews: number;
	avgShortViews: number;
	avgMainViewsPerDay?: number;
	avgShortViewsPerDay?: number;
	avgPracticeAqs: number | null;
	avgConceptAqs: number | null;
	avgCtrPct: number | null;
	avgViewPct: number | null;
	topTrackSlug: string | null;
	trackAvgAqs: Record<string, number>;
	trackCapsScores?: Record<string, number>;
	trackRevenueInr?: Record<string, number>;
}

const RED_ZONE_KEY_PATTERN =
	/disclaimer|sebi|irdai|made_with_ai|ai_disclosure|price|pricing|coupon|refund|ad_spend|ads|sponsor|pii|pan|aadhaar|trademark|gcp_video|hosting|tax_rate|delete_video|guaranteed/i;

const PROHIBITED_VALUE_PATTERN =
	/guaranteed\s+return|sure[\s-]?shot\s+profit|100%\s+risk[\s-]?free|bloomberg\s+of\s+india|robinhood\s+of\s+india|disable\s+disclaimer|remove\s+ai\s+disclosure/i;

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Purpose: Deterministically compute the Audience Quality Score (AQS, 0..100) for a published Academy video.
 * Inputs: VideoAudienceInput (views, likes, comments, optional AVD %, CTR %, hours live, video kind).
 * Outputs: AudienceQualityScoreResult with `engine_version`, `calculation_timestamp`, tier, and explainability steps.
 * Edge cases: Gracefully handles early videos (<72h) or missing YouTube Analytics AVD/CTR by deriving deterministic proxies from view velocity and like/comment ratios.
 */
export function computeAudienceQualityScore(
	input: VideoAudienceInput,
	nowIso = new Date().toISOString(),
): AudienceQualityScoreResult {
	const safeViews = Math.max(0, Math.floor(input.viewsCount));
	const safeLikes = Math.max(0, Math.floor(input.likesCount));
	const safeComments = Math.max(0, Math.floor(input.commentsCount));
	const safeHours = Math.max(1, input.hoursSinceLive);

	// 1. Retention score (0..100): prefer true AVD %, fallback to deterministic engagement-weighted retention proxy (likes + 3x comments)
	const targetAvd = input.kind === "short" ? 75 : input.kind === "marathon" ? 38 : 55;
	const retentionScore =
		typeof input.avgViewPct === "number" && Number.isFinite(input.avgViewPct)
			? Math.min(100, Math.max(0, Math.round((input.avgViewPct / targetAvd) * 85)))
			: Math.min(
					100,
					Math.round(45 + Math.min(40, ((safeLikes + safeComments * 3) / Math.max(1, safeViews)) * 600)),
				);

	// 2. Hook / CTR score (0..100): prefer true CTR %, fallback to deterministic view-velocity benchmark by format
	const targetViewsPerDay = input.kind === "short" ? 250 : input.kind === "marathon" ? 120 : 80;
	const viewsPerDay = (safeViews / safeHours) * 24;
	const hookOrCtrScore =
		typeof input.ctrPct === "number" && Number.isFinite(input.ctrPct)
			? Math.min(100, Math.max(0, Math.round((input.ctrPct / 6.0) * 85)))
			: Math.min(100, Math.max(10, Math.round((viewsPerDay / targetViewsPerDay) * 80)));

	// 3. Engagement score (0..100): likes (1x) + comments (5x) per 100 views
	const weightedInteractionsPer100 = ((safeLikes + safeComments * 5) / Math.max(10, safeViews)) * 100;
	const engagementScore = Math.min(100, Math.max(0, Math.round(weightedInteractionsPer100 * 10)));

	// 4. Demand / Academy Conversion score (0..100)
	const demandScore =
		typeof input.academyConversionRatePct === "number" &&
		Number.isFinite(input.academyConversionRatePct)
			? Math.min(100, Math.max(0, Math.round((input.academyConversionRatePct / 5.0) * 85)))
			: Math.min(100, Math.max(15, Math.round(Math.log10(safeViews + 10) * 32)));

	const rawAqs =
		0.3 * retentionScore + 0.25 * hookOrCtrScore + 0.2 * engagementScore + 0.25 * demandScore;
	const aqsScore = Math.min(100, Math.max(0, Math.round(rawAqs)));
	const tier: AudienceQualityScoreResult["tier"] =
		aqsScore >= 75 ? "winner" : aqsScore >= 50 ? "optimize" : "pivot";

	return {
		engine_version: AQS_ENGINE_VERSION,
		calculation_timestamp: nowIso,
		aqsScore,
		tier,
		components: {
			retentionScore,
			hookOrCtrScore,
			engagementScore,
			demandScore,
		},
		inputs: {
			...input,
			viewsCount: safeViews,
			likesCount: safeLikes,
			commentsCount: safeComments,
			hoursSinceLive: safeHours,
		},
		formula:
			"AQS = round(0.30 * Retention + 0.25 * HookOrCTR + 0.20 * Engagement + 0.25 * DemandOrConversion)",
		steps: [
			`RetentionScore = ${retentionScore} (avgViewPct=${input.avgViewPct ?? "proxy"}, target=${targetAvd}%)`,
			`HookOrCtrScore = ${hookOrCtrScore} (ctrPct=${input.ctrPct ?? "proxy"}, viewsPerDay=${viewsPerDay.toFixed(1)})`,
			`EngagementScore = ${engagementScore} (likes=${safeLikes}, comments=${safeComments}, views=${safeViews})`,
			`DemandScore = ${demandScore} (conversionPct=${input.academyConversionRatePct ?? "log-views-proxy"})`,
			`Final AQS = ${aqsScore}/100 -> tier "${tier}"`,
		],
	};
}

/**
 * Purpose: Clara-CCO deterministic Regulatory Veto Firewall validating every Executive Desk SOP amendment.
 * Inputs: SopAmendmentProposal (`parameterKey`, `proposedValue`, `rationale`, `proposedByDesk`).
 * Outputs: CcoVetoEvaluation deciding whether the amendment can be auto-applied (Green Zone), held for CCO sign-off, or hard-vetoed (Red Zone).
 * Edge cases: Hard-vetoes any Red-Zone key, prohibited compliance/trademark strings, or out-of-bounds numeric/time parameters.
 */
export function evaluateSopAmendmentCompliance(
	proposal: SopAmendmentProposal,
	nowIso = new Date().toISOString(),
): CcoVetoEvaluation {
	const checkedRules = [
		"YT-SOP-10.5-RED-ZONE-WALL",
		"YT-SOP-10.6-BRAND-AND-SEBI-GATE",
		"YT-SOP-10.10-GREEN-ZONE-BOUNDS",
	];
	const serialized = `${proposal.parameterKey} ${JSON.stringify(proposal.proposedValue)} ${proposal.rationale}`;

	if (RED_ZONE_KEY_PATTERN.test(proposal.parameterKey) || PROHIBITED_VALUE_PATTERN.test(serialized)) {
		return {
			engine_version: AQS_ENGINE_VERSION,
			calculation_timestamp: nowIso,
			allowed: false,
			zone: "red",
			status: "vetoed",
			vetoReason:
				"Clara-CCO Veto: Proposed SOP modification touches a Red-Zone regulatory, disclaimer, pricing, ad-spend, PII, or trademark invariant.",
			checkedRules,
		};
	}

	const key = proposal.parameterKey as GreenZoneSopParameterKey;
	const val = proposal.proposedValue;

	switch (key) {
		case "shorts_per_day": {
			if (typeof val !== "number" || !Number.isInteger(val) || val < 1 || val > 4) {
				return {
					engine_version: AQS_ENGINE_VERSION,
					calculation_timestamp: nowIso,
					allowed: false,
					zone: "red",
					status: "vetoed",
					vetoReason: "Clara-CCO Veto: shorts_per_day must be an integer between 1 and 4 (YouTube notification & spam safety bound).",
					checkedRules,
				};
			}
			break;
		}
		case "practice_with_me_mix_pct": {
			if (typeof val !== "number" || val < 20 || val > 70) {
				return {
					engine_version: AQS_ENGINE_VERSION,
					calculation_timestamp: nowIso,
					allowed: false,
					zone: "red",
					status: "vetoed",
					vetoReason: "Clara-CCO Veto: practice_with_me_mix_pct must stay between 20% and 70% to preserve core curriculum depth.",
					checkedRules,
				};
			}
			break;
		}
		case "thumbnail_max_words": {
			if (typeof val !== "number" || !Number.isInteger(val) || val < 3 || val > 5) {
				return {
					engine_version: AQS_ENGINE_VERSION,
					calculation_timestamp: nowIso,
					allowed: false,
					zone: "red",
					status: "vetoed",
					vetoReason: "Clara-CCO Veto: thumbnail_max_words must be an integer between 3 and 5 for mobile legibility.",
					checkedRules,
				};
			}
			break;
		}
		case "beat_duration_sec": {
			if (typeof val !== "number" || val < 6 || val > 11) {
				return {
					engine_version: AQS_ENGINE_VERSION,
					calculation_timestamp: nowIso,
					allowed: false,
					zone: "red",
					status: "vetoed",
					vetoReason: "Clara-CCO Veto: beat_duration_sec must stay between 6s and 11s.",
					checkedRules,
				};
			}
			break;
		}
		case "hook_max_sec": {
			if (typeof val !== "number" || val < 6 || val > 15) {
				return {
					engine_version: AQS_ENGINE_VERSION,
					calculation_timestamp: nowIso,
					allowed: false,
					zone: "red",
					status: "vetoed",
					vetoReason: "Clara-CCO Veto: hook_max_sec must stay between 6s and 15s.",
					checkedRules,
				};
			}
			break;
		}
		case "tts_speaking_rate": {
			if (typeof val !== "number" || val < 0.95 || val > 1.12) {
				return {
					engine_version: AQS_ENGINE_VERSION,
					calculation_timestamp: nowIso,
					allowed: false,
					zone: "red",
					status: "vetoed",
					vetoReason: "Clara-CCO Veto: tts_speaking_rate must stay between 0.95x and 1.12x for voice clarity.",
					checkedRules,
				};
			}
			break;
		}
		case "peak_short_slots_ist": {
			if (
				!Array.isArray(val) ||
				val.length < 1 ||
				val.length > 4 ||
				!val.every((s) => typeof s === "string" && HHMM_REGEX.test(s))
			) {
				return {
					engine_version: AQS_ENGINE_VERSION,
					calculation_timestamp: nowIso,
					allowed: false,
					zone: "red",
					status: "vetoed",
					vetoReason: "Clara-CCO Veto: peak_short_slots_ist must be 1..4 valid HH:MM IST strings.",
					checkedRules,
				};
			}
			break;
		}
		case "peak_main_slot_ist": {
			if (typeof val !== "string" || !HHMM_REGEX.test(val)) {
				return {
					engine_version: AQS_ENGINE_VERSION,
					calculation_timestamp: nowIso,
					allowed: false,
					zone: "red",
					status: "vetoed",
					vetoReason: "Clara-CCO Veto: peak_main_slot_ist must be a valid HH:MM IST string.",
					checkedRules,
				};
			}
			break;
		}
		case "priority_exam_tracks": {
			if (
				!Array.isArray(val) ||
				val.length < 1 ||
				val.length > 8 ||
				!val.every((t) => typeof t === "string" && /^[a-z0-9-]{2,32}$/.test(t))
			) {
				return {
					engine_version: AQS_ENGINE_VERSION,
					calculation_timestamp: nowIso,
					allowed: false,
					zone: "red",
					status: "vetoed",
					vetoReason: "Clara-CCO Veto: priority_exam_tracks must be 1..8 valid lowercase track slugs.",
					checkedRules,
				};
			}
			break;
		}
		default:
			return {
				engine_version: AQS_ENGINE_VERSION,
				calculation_timestamp: nowIso,
				allowed: false,
				zone: "red",
				status: "pending_cco_approval",
				vetoReason: `Parameter "${proposal.parameterKey}" is not on the YT-SOP v3.5.0 Green-Zone whitelist; held for explicit CCO/Compliance approval.`,
				checkedRules,
			};
	}

	return {
		engine_version: AQS_ENGINE_VERSION,
		calculation_timestamp: nowIso,
		allowed: true,
		zone: "green",
		status: "auto_applied",
		vetoReason: null,
		checkedRules,
	};
}

/**
 * Purpose: Deterministically recommend Green-Zone SOP parameter evolutions for Clara-CBO based on live channel AQS telemetry.
 * Inputs: ChannelTelemetrySummary and current ActiveGreenZoneSopParameters.
 * Outputs: Array of SopAmendmentProposal items (only proposals whose proposedValue differs from current value).
 * Edge cases: Returns empty array when scoredVideos < 3 (insufficient sample size) to prevent noisy early over-fitting.
 */
export function recommendExecutiveSopEvolutions(
	summary: ChannelTelemetrySummary,
	current: ActiveGreenZoneSopParameters,
): SopAmendmentProposal[] {
	if (summary.scoredVideos < 3) {
		return [];
	}

	const proposals: SopAmendmentProposal[] = [];

	// 1. Stage- & Velocity-Aware Shorts Velocity Boost: raise daily Shorts slot 2 -> 3 when Shorts outperform long-form
	//    either in lifetime averages (>=2.2x) OR in age-normalized daily view velocity (>=2.5x).
	const shortsMeetStageThreshold =
		summary.avgShortViews >= 150 || (summary.scoredVideos >= 10 && summary.avgShortViews >= 15);
	const hasLifetimeLift =
		shortsMeetStageThreshold && summary.avgShortViews >= Math.max(1, summary.avgMainViews) * 2.2;
	const hasVelocityLift =
		typeof summary.avgShortViewsPerDay === "number" &&
		typeof summary.avgMainViewsPerDay === "number" &&
		summary.scoredVideos >= 10 &&
		summary.avgShortViewsPerDay >= 1.5 &&
		summary.avgShortViewsPerDay >= Math.max(0.2, summary.avgMainViewsPerDay) * 2.5;

	if ((hasLifetimeLift || hasVelocityLift) && current.shorts_per_day < 3) {
		const velocityRatio = hasVelocityLift
			? (summary.avgShortViewsPerDay! / Math.max(0.2, summary.avgMainViewsPerDay!)).toFixed(1)
			: null;
		const liftRatio = (summary.avgShortViews / Math.max(1, summary.avgMainViews)).toFixed(1);
		proposals.push({
			parameterKey: "shorts_per_day",
			previousValue: current.shorts_per_day,
			proposedValue: 3,
			rationale: hasVelocityLift
				? `Shorts generate ${summary.avgShortViewsPerDay!.toFixed(2)} views/day vs ${summary.avgMainViewsPerDay!.toFixed(2)} views/day on long-form (${velocityRatio}x daily velocity lift across ${summary.scoredVideos} scored videos). Expanding Shorts cadence to 3/day to compound cold discovery.`
				: `Shorts average ${Math.round(summary.avgShortViews)} views vs ${Math.round(summary.avgMainViews)} on long-form (${liftRatio}x discovery lift across ${summary.scoredVideos} scored videos). Expanding Shorts cadence to 3/day to compound cold reach.`,
			proposedByDesk: "cbo",
			aqsScore: summary.avgAqsScore,
			evidenceMetrics: {
				avgShortViews: summary.avgShortViews,
				avgMainViews: summary.avgMainViews,
				...(hasVelocityLift
					? {
							avgShortViewsPerDay: summary.avgShortViewsPerDay,
							avgMainViewsPerDay: summary.avgMainViewsPerDay,
							velocityRatio: Number(velocityRatio),
						}
					: { liftRatio: Number(liftRatio) }),
				scoredVideos: summary.scoredVideos,
			},
		});
	}

	// 2. Practice With Me Audience Acceptance Lift: if Practice With Me beats Concept by >= 10 AQS points, shift mix up +10%
	if (
		summary.avgPracticeAqs !== null &&
		summary.avgConceptAqs !== null &&
		summary.avgPracticeAqs - summary.avgConceptAqs >= 10 &&
		current.practice_with_me_mix_pct < 60
	) {
		const nextMix = Math.min(65, current.practice_with_me_mix_pct + 10);
		proposals.push({
			parameterKey: "practice_with_me_mix_pct",
			previousValue: current.practice_with_me_mix_pct,
			proposedValue: nextMix,
			rationale: `Practice With Me AQS (${summary.avgPracticeAqs}) outperforms Concept Chapters (${summary.avgConceptAqs}) by +${summary.avgPracticeAqs - summary.avgConceptAqs} pts. Increasing solve-along whiteboard share to ${nextMix}%.`,
			proposedByDesk: "cbo",
			aqsScore: summary.avgPracticeAqs,
			evidenceMetrics: {
				avgPracticeAqs: summary.avgPracticeAqs,
				avgConceptAqs: summary.avgConceptAqs,
			},
		});
	}

	// 3. Low CTR / Early Packaging Optimization: tighten thumbnail headline word cap 5 -> 4 & hook max 12s -> 8s
	if (
		((summary.avgCtrPct !== null && summary.avgCtrPct < 4.0) || summary.avgAqsScore < 55) &&
		current.thumbnail_max_words > 4
	) {
		proposals.push({
			parameterKey: "thumbnail_max_words",
			previousValue: current.thumbnail_max_words,
			proposedValue: 4,
			rationale: `Channel AQS (${summary.avgAqsScore}/100, CTR=${summary.avgCtrPct ?? "proxy"}%) indicates packaging friction. Tightening mobile thumbnail headline cap to <=4 words for sharper browse contrast.`,
			proposedByDesk: "cbo",
			aqsScore: summary.avgAqsScore,
			evidenceMetrics: {
				avgAqsScore: summary.avgAqsScore,
				avgCtrPct: summary.avgCtrPct,
			},
		});
	}

	if (
		((summary.avgViewPct !== null && summary.avgViewPct < 45) || summary.avgAqsScore < 55) &&
		current.beat_duration_sec > 7
	) {
		proposals.push({
			parameterKey: "beat_duration_sec",
			previousValue: current.beat_duration_sec,
			proposedValue: 7,
			rationale: `Audience retention (AVD=${summary.avgViewPct ?? "proxy"}%, AQS=${summary.avgAqsScore}) benefits from faster visual resets. Tightening progressive vector beat pacing from ${current.beat_duration_sec}s to 7s.`,
			proposedByDesk: "cbo",
			aqsScore: summary.avgAqsScore,
			evidenceMetrics: {
				avgViewPct: summary.avgViewPct,
				avgAqsScore: summary.avgAqsScore,
			},
		});
	}

	// 4. Demand- & Profit-Weighted Track Prioritization (0.50 * VideoAQS + 0.50 * TrackCAPS when UpRank CAPS is available)
	const capsMap = summary.trackCapsScores ?? {};
	const hasCaps = Object.keys(capsMap).length > 0;
	let bestSlug: string | null = summary.topTrackSlug;
	let bestScore = bestSlug ? (summary.trackAvgAqs[bestSlug] ?? 0) : 0;

	if (hasCaps) {
		const candidateSlugs = new Set([
			...Object.keys(summary.trackAvgAqs),
			...Object.keys(capsMap).filter((s) => !s.includes("-") || s in summary.trackAvgAqs),
		]);
		bestSlug = null;
		bestScore = -1;
		for (const slug of candidateSlugs) {
			if (!/^[a-z0-9-]{2,32}$/.test(slug)) continue;
			const aqs = summary.trackAvgAqs[slug];
			const caps = capsMap[slug];
			if (typeof aqs !== "number" && typeof caps !== "number") continue;
			const blended =
				typeof aqs === "number" && typeof caps === "number"
					? Math.round(0.5 * aqs + 0.5 * caps)
					: typeof aqs === "number"
						? aqs
						: caps!;
			if (blended > bestScore) {
				bestScore = blended;
				bestSlug = slug;
			}
		}
	}

	const promotionThreshold = hasCaps ? 58 : 65;
	if (
		bestSlug &&
		current.priority_exam_tracks[0] !== bestSlug &&
		bestScore >= promotionThreshold
	) {
		const reordered = [
			bestSlug,
			...current.priority_exam_tracks.filter((t) => t !== bestSlug),
		].slice(0, 8);
		const aqsPart = summary.trackAvgAqs[bestSlug];
		const capsPart = capsMap[bestSlug];
		proposals.push({
			parameterKey: "priority_exam_tracks",
			previousValue: current.priority_exam_tracks,
			proposedValue: reordered,
			rationale: hasCaps
				? `Track "${bestSlug}" leads profit-weighted score (${bestScore}/100: VideoAQS=${aqsPart ?? "n/a"}, TrackCAPS=${capsPart ?? "n/a"}). Promoting to #1 next-wave production priority.`
				: `Track "${bestSlug}" leads audience acceptance (AQS ${bestScore}/100). Promoting to #1 next-wave production priority.`,
			proposedByDesk: "cbo",
			aqsScore: bestScore,
			evidenceMetrics: {
				trackAvgAqs: summary.trackAvgAqs,
				...(hasCaps ? { trackCapsScores: capsMap, blendedScore: bestScore } : {}),
			},
		});
	}

	return proposals;
}
