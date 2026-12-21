/**
 * Drizzle Schema — FintekPro Academy NISM Course Monetization & Pro Mock Engine
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Drizzle ORM schema definitions only
 * - Every table includes created_at, updated_at, and source (api/system/cron)
 * - Idempotent order keys for safe payment retries
 */

import {
	pgTable,
	serial,
	varchar,
	text,
	integer,
	numeric,
	boolean,
	timestamp,
	jsonb,
	index,
	uniqueIndex,
} from "drizzle-orm/pg-core";

export type NismRecordSource = "api" | "system" | "cron";

/**
 * Catalog of FintekPro Academy NISM Exam Passes, Bundles, Annual & B2B Seat Packs
 */
export const nismPassPlans = pgTable(
	"nism_pass_plans",
	{
		id: serial("id").primaryKey(),
		code: varchar("code", { length: 64 }).notNull().unique(),
		name: varchar("name", { length: 160 }).notNull(),
		description: text("description").notNull(),
		tier: varchar("tier", { length: 32 }).notNull(), // core | specialist | bundle | annual | b2b
		selectionMode: varchar("selection_mode", { length: 24 }).notNull().default("fixed"), // single_choice | fixed | all
		courseIds: jsonb("course_ids").$type<string[]>().notNull().default([]),
		basePriceInr: numeric("base_price_inr", { precision: 10, scale: 2 }).notNull(),
		gstRatePct: numeric("gst_rate_pct", { precision: 5, scale: 2 }).notNull().default("18.00"),
		validityDays: integer("validity_days").notNull().default(60),
		seatCount: integer("seat_count").notNull().default(1),
		feebackEligible: boolean("feeback_eligible").notNull().default(false),
		features: jsonb("features").$type<string[]>().notNull().default([]),
		isActive: boolean("is_active").notNull().default(true),
		sortOrder: integer("sort_order").notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("system"),
	},
	(table) => [index("idx_nism_pass_plans_tier_active").on(table.tier, table.isActive)],
);

/**
 * Promo, launch, partner loyalty, and institutional coupon codes
 */
export const nismCoupons = pgTable(
	"nism_coupons",
	{
		code: varchar("code", { length: 48 }).primaryKey(),
		description: varchar("description", { length: 200 }).notNull(),
		discountType: varchar("discount_type", { length: 16 }).notNull(), // percent | flat
		discountValue: numeric("discount_value", { precision: 10, scale: 2 }).notNull(),
		applicablePlanCodes: jsonb("applicable_plan_codes").$type<string[]>().notNull().default([]),
		maxRedemptions: integer("max_redemptions"),
		redemptionsCount: integer("redemptions_count").notNull().default(0),
		partnerOnly: boolean("partner_only").notNull().default(false),
		expiresAt: timestamp("expires_at", { withTimezone: true }),
		isActive: boolean("is_active").notNull().default(true),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("system"),
	},
	(table) => [index("idx_nism_coupons_active").on(table.isActive)],
);

/**
 * Idempotent payment orders created via UnifiedPaymentGateway (Cashfree primary, PhonePe fallback)
 */
export const nismPassOrders = pgTable(
	"nism_pass_orders",
	{
		id: serial("id").primaryKey(),
		orderRef: varchar("order_ref", { length: 64 }).notNull().unique(),
		userId: varchar("user_id", { length: 255 }).notNull(),
		planCode: varchar("plan_code", { length: 64 }).notNull(),
		selectedCourseId: varchar("selected_course_id", { length: 64 }),
		couponCode: varchar("coupon_code", { length: 48 }),
		quantity: integer("quantity").notNull().default(1),
		idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull(),
		gateway: varchar("gateway", { length: 24 }).notNull(), // cashfree | phonepe
		gatewayOrderId: varchar("gateway_order_id", { length: 128 }),
		paymentSessionId: varchar("payment_session_id", { length: 255 }),
		paymentUrl: text("payment_url"),
		subtotalInr: numeric("subtotal_inr", { precision: 10, scale: 2 }).notNull(),
		discountInr: numeric("discount_inr", { precision: 10, scale: 2 }).notNull().default("0.00"),
		taxableInr: numeric("taxable_inr", { precision: 10, scale: 2 }).notNull(),
		gstInr: numeric("gst_inr", { precision: 10, scale: 2 }).notNull(),
		totalInr: numeric("total_inr", { precision: 10, scale: 2 }).notNull(),
		pricingMeta: jsonb("pricing_meta").$type<Record<string, unknown>>().notNull().default({}),
		status: varchar("status", { length: 24 }).notNull().default("pending"), // pending | paid | failed | refunded
		invoiceNumber: varchar("invoice_number", { length: 64 }),
		paidAt: timestamp("paid_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("api"),
	},
	(table) => [
		uniqueIndex("unq_nism_pass_orders_user_idem").on(table.userId, table.idempotencyKey),
		index("idx_nism_pass_orders_user_status").on(table.userId, table.status),
		index("idx_nism_pass_orders_gateway_id").on(table.gatewayOrderId),
	],
);

/**
 * Active per-user NISM Pro entitlements unlocked via purchase, bundle, B2B seat, or partner grant
 */
export const nismUserEntitlements = pgTable(
	"nism_user_entitlements",
	{
		id: serial("id").primaryKey(),
		userId: varchar("user_id", { length: 255 }).notNull(),
		courseId: varchar("course_id", { length: 64 }).notNull(), // concrete courseId or "*" for All-Access
		planCode: varchar("plan_code", { length: 64 }).notNull(),
		orderRef: varchar("order_ref", { length: 64 }),
		grantSource: varchar("grant_source", { length: 24 }).notNull().default("purchase"), // purchase | bundle | b2b_seat | feeback | admin
		startsAt: timestamp("starts_at", { withTimezone: true }).defaultNow().notNull(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		feebackEligible: boolean("feeback_eligible").notNull().default(false),
		feebackClaimedAt: timestamp("feeback_claimed_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("api"),
	},
	(table) => [
		index("idx_nism_entitlements_user_course").on(table.userId, table.courseId),
		index("idx_nism_entitlements_expiry").on(table.expiresAt),
	],
);

/**
 * Per-question attempt ledger powering Practice Mode, Timed CBT Mode,
 * Wrong-Questions-Only Re-attempt drills, and Chapter Weakness Heatmaps
 */
export const nismQuestionAttempts = pgTable(
	"nism_question_attempts",
	{
		id: serial("id").primaryKey(),
		userId: varchar("user_id", { length: 255 }).notNull(),
		courseId: varchar("course_id", { length: 64 }).notNull(),
		questionId: varchar("question_id", { length: 128 }).notNull(),
		chapter: integer("chapter").notNull().default(1),
		chapterTitle: varchar("chapter_title", { length: 200 }),
		mode: varchar("mode", { length: 24 }).notNull(), // demo | practice | exam | wrong_only
		selectedIndex: integer("selected_index").notNull(),
		isCorrect: boolean("is_correct").notNull(),
		timeSpentSec: integer("time_spent_sec").notNull().default(0),
		sessionId: varchar("session_id", { length: 96 }).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("api"),
	},
	(table) => [
		index("idx_nism_attempts_user_course_correct").on(table.userId, table.courseId, table.isCorrect),
		index("idx_nism_attempts_user_session").on(table.userId, table.sessionId),
	],
);

export type NismPassPlanRow = typeof nismPassPlans.$inferSelect;
export type NismCouponRow = typeof nismCoupons.$inferSelect;
export type NismPassOrderRow = typeof nismPassOrders.$inferSelect;
export type NismUserEntitlementRow = typeof nismUserEntitlements.$inferSelect;
export type NismQuestionAttemptRow = typeof nismQuestionAttempts.$inferSelect;

/**
 * 100% Exam-Prep Fee-Back claims for independent candidates who pass NISM,
 * verify via DigiLocker, and empanel as active FintekPro Partners (₹5L AUM milestone).
 */
export const nismFeebackClaims = pgTable(
	"nism_feeback_claims",
	{
		id: serial("id").primaryKey(),
		userId: varchar("user_id", { length: 255 }).notNull(),
		orderRef: varchar("order_ref", { length: 64 }).notNull(),
		courseId: varchar("course_id", { length: 64 }).notNull(),
		certificateNumber: varchar("certificate_number", { length: 96 }).notNull(),
		digilockerVerified: boolean("digilocker_verified").notNull().default(false),
		verifiedAumInr: numeric("verified_aum_inr", { precision: 14, scale: 2 }).notNull().default("0.00"),
		creditAmountInr: numeric("credit_amount_inr", { precision: 10, scale: 2 }).notNull(),
		status: varchar("status", { length: 24 }).notNull().default("pending_aum"), // pending_aum | approved | credited | rejected
		creditedAt: timestamp("credited_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("api"),
	},
	(table) => [
		uniqueIndex("unq_nism_feeback_user_order").on(table.userId, table.orderRef),
		index("idx_nism_feeback_status").on(table.status),
	],
);

/**
 * B2B Corporate & College NISM Academy Bulk Seat Organizations
 */
export const nismB2bOrgs = pgTable(
	"nism_b2b_orgs",
	{
		id: serial("id").primaryKey(),
		orgCode: varchar("org_code", { length: 48 }).notNull().unique(),
		orgName: varchar("org_name", { length: 180 }).notNull(),
		adminUserId: varchar("admin_user_id", { length: 255 }).notNull(),
		gstin: varchar("gstin", { length: 24 }),
		planCode: varchar("plan_code", { length: 64 }).notNull().default("nism_b2b_25"),
		orderRef: varchar("order_ref", { length: 64 }),
		seatsPurchased: integer("seats_purchased").notNull().default(25),
		seatsAssigned: integer("seats_assigned").notNull().default(0),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		isActive: boolean("is_active").notNull().default(true),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("api"),
	},
	(table) => [index("idx_nism_b2b_orgs_admin").on(table.adminUserId)],
);

/**
 * Individual assignable/redeemable seats inside a B2B corporate or college cohort
 */
export const nismB2bSeatAssignments = pgTable(
	"nism_b2b_seat_assignments",
	{
		id: serial("id").primaryKey(),
		orgId: integer("org_id").notNull(),
		seatCode: varchar("seat_code", { length: 64 }).notNull().unique(),
		assigneeEmail: varchar("assignee_email", { length: 255 }).notNull(),
		assigneeName: varchar("assignee_name", { length: 160 }),
		assigneeUserId: varchar("assignee_user_id", { length: 255 }),
		courseId: varchar("course_id", { length: 64 }).notNull().default("*"),
		status: varchar("status", { length: 24 }).notNull().default("invited"), // invited | active | revoked
		activatedAt: timestamp("activated_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("api"),
	},
	(table) => [
		index("idx_nism_b2b_seats_org_status").on(table.orgId, table.status),
		index("idx_nism_b2b_seats_email").on(table.assigneeEmail),
	],
);

export type NismFeebackClaimRow = typeof nismFeebackClaims.$inferSelect;
export type NismB2bOrgRow = typeof nismB2bOrgs.$inferSelect;
export type NismB2bSeatRow = typeof nismB2bSeatAssignments.$inferSelect;

/**
 * Early-Bird Waitlist leads for upcoming global & finance tracks (CFP, FRM, CFA, JAIIB, Skills)
 */
export const academyWaitlistLeads = pgTable(
	"academy_waitlist_leads",
	{
		id: serial("id").primaryKey(),
		trackSlug: varchar("track_slug", { length: 48 }).notNull(),
		email: varchar("email", { length: 255 }).notNull(),
		fullName: varchar("full_name", { length: 160 }),
		phone: varchar("phone", { length: 32 }),
		targetExamWindow: varchar("target_exam_window", { length: 64 }),
		currentRole: varchar("current_role", { length: 48 }).default("student"),
		utmSource: varchar("utm_source", { length: 96 }),
		reservedCoupon: varchar("reserved_coupon", { length: 32 }).notNull().default("EARLYBIRD25"),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("api"),
	},
	(table) => [
		uniqueIndex("unq_academy_waitlist_track_email").on(table.trackSlug, table.email),
		index("idx_academy_waitlist_track").on(table.trackSlug),
	],
);

export type AcademyWaitlistLeadRow = typeof academyWaitlistLeads.$inferSelect;

/**
 * Autonomous YouTube Staging & Publishing Queue (YT-SOP v3.0.0 — Option 2: invideo Space + Cloud Run Job).
 * Stores signed invideo CDN download URLs, thumbnails, captions, and published YouTube video IDs so
 * Cloud Run Job `fintekpro-youtube-publisher` publishes unattended while MacBook sleeps and
 * `academy.fintekpro.com` reflects live YouTube embeds immediately with zero code redeploy.
 */
export const academyYoutubeVideos = pgTable(
	"academy_youtube_videos",
	{
		id: serial("id").primaryKey(),
		packId: varchar("pack_id", { length: 64 }).notNull(),
		trackSlug: varchar("track_slug", { length: 48 }).notNull(),
		courseId: varchar("course_id", { length: 64 }).notNull(),
		videoKey: varchar("video_key", { length: 96 }).notNull(),
		kind: varchar("kind", { length: 16 }).notNull().default("main"), // main | short | marathon
		sortOrder: integer("sort_order").notNull().default(0),
		badge: varchar("badge", { length: 48 }).notNull().default("2024 REGS"),
		durationLabel: varchar("duration_label", { length: 16 }).notNull().default("2:00"),
		title: varchar("title", { length: 160 }).notNull(),
		description: text("description").notNull(),
		tagsJson: jsonb("tags_json").$type<string[]>().notNull().default([]),
		playlistTitle: varchar("playlist_title", { length: 180 }),
		playlistDescription: text("playlist_description"),
		playlistId: varchar("playlist_id", { length: 64 }),
		invideoProjectUrl: text("invideo_project_url"),
		invideoSequenceUrl: text("invideo_sequence_url"),
		mediaDownloadUrl: text("media_download_url"),
		mediaUrlExpiresAt: timestamp("media_url_expires_at", { withTimezone: true }),
		thumbnailBase64: text("thumbnail_base64"),
		srtContent: text("srt_content"),
		scheduleIstPeak: boolean("schedule_ist_peak").notNull().default(true),
		status: varchar("status", { length: 24 }).notNull().default("queued"), // queued | publishing | published | failed
		youtubeVideoId: varchar("youtube_video_id", { length: 32 }),
		scheduledPublishAt: timestamp("scheduled_publish_at", { withTimezone: true }),
		publishedAt: timestamp("published_at", { withTimezone: true }),
		invideoArchived: boolean("invideo_archived").notNull().default(false),
		retryCount: integer("retry_count").notNull().default(0),
		lastError: text("last_error"),
		// Live YouTube audience quality telemetry (YT-SOP v3.5.0 — Clara-CBO governed)
		viewsCount: integer("views_count").notNull().default(0),
		likesCount: integer("likes_count").notNull().default(0),
		commentsCount: integer("comments_count").notNull().default(0),
		avgViewPct: integer("avg_view_pct"),
		ctrPct: integer("ctr_pct"), // stored as basis points x10 (e.g., 45 = 4.5%)
		aqsScore: integer("aqs_score"), // deterministic Audience Quality Score 0..100
		quizCommentPosted: boolean("quiz_comment_posted").notNull().default(false),
		telemetrySyncedAt: timestamp("telemetry_synced_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("system"),
	},
	(table) => [
		uniqueIndex("unq_academy_yt_video_key_kind").on(table.videoKey, table.kind),
		index("idx_academy_yt_status_order").on(table.status, table.sortOrder),
		index("idx_academy_yt_track_status").on(table.trackSlug, table.status),
		index("idx_academy_yt_published_at").on(table.publishedAt),
	],
);

export type AcademyYoutubeVideoRow = typeof academyYoutubeVideos.$inferSelect;
export type InsertAcademyYoutubeVideoRow = typeof academyYoutubeVideos.$inferInsert;

/**
 * Cross-device persisted Practice With Me Mistake Notebook & Flip Flashcards mastery
 * per signed-in learner and Academy track/course slug (GCR v1.0 Drizzle-only).
 */
export const academyLearnerPracticeState = pgTable(
	"academy_learner_practice_state",
	{
		id: serial("id").primaryKey(),
		userId: varchar("user_id", { length: 128 }).notNull(),
		trackSlug: varchar("track_slug", { length: 64 }).notNull(),
		mistakesJson: jsonb("mistakes_json").$type<Record<string, unknown>>().notNull().default({}),
		masteredCardsJson: jsonb("mastered_cards_json").$type<Record<string, boolean>>().notNull().default({}),
		readinessPct: integer("readiness_pct").notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("api"),
	},
	(table) => [
		uniqueIndex("unq_academy_practice_user_track").on(table.userId, table.trackSlug),
		index("idx_academy_practice_user").on(table.userId),
	],
);

export type AcademyLearnerPracticeStateRow = typeof academyLearnerPracticeState.$inferSelect;
export type InsertAcademyLearnerPracticeStateRow = typeof academyLearnerPracticeState.$inferInsert;

/**
 * Executive Desk Self-Evolving SOP Amendments Ledger (YT-SOP v3.5.0).
 * Stores versioned Green-Zone SOP modifications auto-applied by Clara-CBO (after passing
 * the deterministic Clara-CCO Regulatory Veto Firewall) and any Red-Zone drafts awaiting sign-off.
 */
export const academySopAmendments = pgTable(
	"academy_sop_amendments",
	{
		id: serial("id").primaryKey(),
		sopVersion: varchar("sop_version", { length: 32 }).notNull().default("YT-SOP v3.5.0"),
		parameterKey: varchar("parameter_key", { length: 64 }).notNull(),
		previousValue: jsonb("previous_value").$type<unknown>().notNull(),
		proposedValue: jsonb("proposed_value").$type<unknown>().notNull(),
		rationale: text("rationale").notNull(),
		evidenceMetricsJson: jsonb("evidence_metrics_json").$type<Record<string, unknown>>().notNull().default({}),
		aqsScore: integer("aqs_score"),
		zone: varchar("zone", { length: 16 }).notNull().default("green"), // green | red
		proposedByDesk: varchar("proposed_by_desk", { length: 16 }).notNull().default("cbo"), // cbo | cco | cfo | cto
		ccoVetoPassed: boolean("cco_veto_passed").notNull().default(true),
		ccoVetoReason: text("cco_veto_reason"),
		status: varchar("status", { length: 24 }).notNull().default("auto_applied"), // auto_applied | pending_cco_approval | approved | rolled_back | vetoed
		appliedAt: timestamp("applied_at", { withTimezone: true }),
		rolledBackAt: timestamp("rolled_back_at", { withTimezone: true }),
		rolledBackBy: varchar("rolled_back_by", { length: 128 }),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 16 }).$type<NismRecordSource>().notNull().default("system"),
	},
	(table) => [
		index("idx_academy_sop_param_status").on(table.parameterKey, table.status),
		index("idx_academy_sop_created_at").on(table.createdAt),
	],
);

export type AcademySopAmendmentRow = typeof academySopAmendments.$inferSelect;
export type InsertAcademySopAmendmentRow = typeof academySopAmendments.$inferInsert;
