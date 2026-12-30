import { and, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { db } from "../db";
import {
	agentItrCases,
	capitalGainsReports,
	itrPrefilledForms,
	users,
} from "@shared/schema";
import { logger } from "../logger";
import {
	TAXLEGAL_ALLOWED_ROLES,
	assessmentYearToFinancialYear,
	buildDeterministicCapitalGainsExport,
	verifyFintekProPassword,
} from "../core/taxlegal-consent-bridge-engine";
import {
	FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION,
	synthesizeCbdtCompatiblePriorItrJson,
} from "../core/fintekpro-itr-prior-ay-sync-engine";

export interface BridgeServiceError {
	status: number;
	error_code: string;
	message: string;
	retryable: boolean;
}

export interface BridgePractitionerResult {
	ok: true;
	practitioner: {
		id: string;
		email: string | null;
		firstName: string | null;
		lastName: string | null;
		mobile: string | null;
		roles: string[];
	};
}

function hasAllowedRole(roles: string[]): boolean {
	const lower = roles.map((r) => String(r).toLowerCase());
	return lower.some((r) =>
		(TAXLEGAL_ALLOWED_ROLES as readonly string[]).includes(r),
	);
}

function parseFiniteAmount(val: unknown): number {
	const num = Number(val);
	return Number.isFinite(num) ? num : 0;
}

function extractGrandfatheredCost(obj: unknown): number {
	if (!obj || typeof obj !== "object") return 0;
	const rec = obj as Record<string, unknown>;
	const candidates = [
		rec.grandfatheredCostApplied,
		rec.grandfatheredCost,
		rec.grandfathered_cost_applied_inr,
		rec.fmvCostBasis,
	];
	for (const c of candidates) {
		const n = parseFiniteAmount(c);
		if (n > 0) return n;
	}
	if (rec.summary && typeof rec.summary === "object") {
		return extractGrandfatheredCost(rec.summary);
	}
	return 0;
}

async function withTransientRetry<T>(
	fn: () => Promise<T>,
	maxAttempts = 3,
): Promise<T> {
	let lastErr: unknown;
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		try {
			return await fn();
		} catch (err) {
			lastErr = err;
			if (attempt === maxAttempts) break;
			await new Promise((resolve) =>
				setTimeout(resolve, 100 * 2 ** (attempt - 1)),
			);
		}
	}
	throw lastErr;
}

/**
 * Purpose: Verify practitioner credentials against FintekPro `users` via Drizzle ORM for standalone TaxLegal login.
 * Inputs: identifier (email, mobile, or FintekPro userId), supplied plaintext password.
 * Outputs: Sanitized practitioner profile or structured `BridgeServiceError` (never leaks hash or account existence).
 * Edge cases: Fails closed for non-CA/CS/Advocate/Admin roles; retries transient DB errors up to 3 times.
 */
export async function verifyPractitionerForBridge(
	identifier: string,
	password: string,
): Promise<BridgePractitionerResult | ({ ok: false } & BridgeServiceError)> {
	const t0 = Date.now();
	const idValue = identifier.trim();
	try {
		const [user] = await withTransientRetry(() =>
			db
				.select({
					id: users.id,
					email: users.email,
					mobile: users.mobile,
					password: users.password,
					firstName: users.firstName,
					lastName: users.lastName,
					roles: users.roles,
				})
				.from(users)
				.where(
					or(
						ilike(users.email, idValue),
						eq(users.mobile, idValue),
						eq(users.userId, idValue),
					),
				)
				.limit(1),
		);

		if (
			!user?.password ||
			!(await verifyFintekProPassword(password, user.password))
		) {
			logger.warn("TAXLEGAL_BRIDGE_PRACTITIONER_DENIED", {
				event: "TAXLEGAL_BRIDGE_PRACTITIONER_DENIED",
				user_id: user?.id ?? null,
				latency_ms: Date.now() - t0,
				status: "denied",
			});
			return {
				ok: false,
				status: 401,
				error_code: "AUTH_FAILED",
				message: "Invalid credentials.",
				retryable: false,
			};
		}

		const roles = Array.isArray(user.roles) ? user.roles : [];
		if (!hasAllowedRole(roles)) {
			logger.warn("TAXLEGAL_BRIDGE_ROLE_DENIED", {
				event: "TAXLEGAL_BRIDGE_ROLE_DENIED",
				user_id: user.id,
				latency_ms: Date.now() - t0,
				status: "forbidden",
			});
			return {
				ok: false,
				status: 403,
				error_code: "ROLE_FORBIDDEN",
				message: "Only CA, CS, Advocate, and Admin roles may access TaxLegal.",
				retryable: false,
			};
		}

		logger.info("TAXLEGAL_BRIDGE_PRACTITIONER_VERIFIED", {
			event: "TAXLEGAL_BRIDGE_PRACTITIONER_VERIFIED",
			user_id: user.id,
			latency_ms: Date.now() - t0,
			status: "ok",
		});

		return {
			ok: true,
			practitioner: {
				id: user.id,
				email: user.email,
				firstName: user.firstName,
				lastName: user.lastName,
				mobile: user.mobile,
				roles,
			},
		};
	} catch (err) {
		logger.error("TAXLEGAL_BRIDGE_VERIFY_ERROR", {
			event: "TAXLEGAL_BRIDGE_VERIFY_ERROR",
			latency_ms: Date.now() - t0,
			status: "error",
			error: err instanceof Error ? err.message : String(err),
		});
		return {
			ok: false,
			status: 500,
			error_code: "BRIDGE_VERIFY_ERROR",
			message: "Could not verify practitioner credentials.",
			retryable: true,
		};
	}
}

/**
 * Purpose: Resolve a consenting FintekPro client's realized Capital Gains across Drizzle ORM tiers:
 *          Tier 1 `capitalGainsReports` → Tier 2 `itrPrefilledForms` → Tier 3 `agentItrCases` → zero fallback.
 * Inputs: userId, maskedPan, assessmentYear (`YYYY-YY`), practitionerId (for structured audit logs).
 * Outputs: Deterministic Capital Gains schedule envelope plus optional `warning` on fallback.
 * Edge cases: Self-heals on missing rows or partial DB data with explicit warning; retries transient DB errors (max 3).
 */
export async function resolveConsentedClientCapitalGains(input: {
	userId: string;
	maskedPan: string;
	assessmentYear: string;
	practitionerId: string;
}): Promise<{
	data: ReturnType<typeof buildDeterministicCapitalGainsExport>;
	warning?: string;
}> {
	const t0 = Date.now();
	const financialYear = assessmentYearToFinancialYear(input.assessmentYear);

	try {
		// Tier 1: Completed Registrar Capital Gains Reports (CAMS / KFintech / NSDL / CDSL / IRIS)
		const reports = await withTransientRetry(() =>
			db
				.select({
					source: capitalGainsReports.source,
					totalShortTermGains: capitalGainsReports.totalShortTermGains,
					totalLongTermGains: capitalGainsReports.totalLongTermGains,
					totalDividend: capitalGainsReports.totalDividend,
					totalTdsDeducted: capitalGainsReports.totalTdsDeducted,
					reportData: capitalGainsReports.reportData,
				})
				.from(capitalGainsReports)
				.where(
					and(
						eq(capitalGainsReports.userId, input.userId),
						eq(capitalGainsReports.financialYear, financialYear),
						eq(capitalGainsReports.status, "completed"),
					),
				),
		);

		if (reports.length > 0) {
			let stcg = 0;
			let ltcgGross = 0;
			let dividend = 0;
			let tds = 0;
			let gfCost = 0;
			const registrars: string[] = [];

			for (const r of reports) {
				stcg += parseFiniteAmount(r.totalShortTermGains);
				ltcgGross += parseFiniteAmount(r.totalLongTermGains);
				dividend += parseFiniteAmount(r.totalDividend);
				tds += parseFiniteAmount(r.totalTdsDeducted);
				gfCost += extractGrandfatheredCost(r.reportData);
				if (r.source) registrars.push(String(r.source));
			}

			const data = buildDeterministicCapitalGainsExport({
				maskedPan: input.maskedPan,
				assessmentYear: input.assessmentYear,
				stcg111aInr: stcg,
				ltcg112aGrossInr: ltcgGross,
				grandfatheredCostAppliedInr: gfCost,
				dividendInr: dividend,
				tdsDeductedInr: tds,
				dataSource: "capital_gains_reports",
				sourceRegistrars: registrars,
				recordCount: reports.length,
			});

			logger.info("TAXLEGAL_BRIDGE_CG_RESOLVED", {
				event: "TAXLEGAL_BRIDGE_CG_RESOLVED",
				user_id: input.userId,
				latency_ms: Date.now() - t0,
				status: "ok",
				data_source: "capital_gains_reports",
				record_count: reports.length,
				practitioner_id: input.practitionerId,
			});
			return { data };
		}

		// Tier 2: Latest Pre-Filled ITR Form JSON (`incomeFromCapitalGains` / `scheduleCG`)
		const [prefilled] = await withTransientRetry(() =>
			db
				.select({
					incomeFromCapitalGains: itrPrefilledForms.incomeFromCapitalGains,
					scheduleCG: itrPrefilledForms.scheduleCG,
				})
				.from(itrPrefilledForms)
				.where(
					and(
						eq(itrPrefilledForms.userId, input.userId),
						eq(itrPrefilledForms.assessmentYear, input.assessmentYear),
					),
				)
				.orderBy(desc(itrPrefilledForms.updatedAt))
				.limit(1),
		);

		if (prefilled) {
			const cg = (prefilled.incomeFromCapitalGains ??
				prefilled.scheduleCG ??
				{}) as Record<string, unknown>;
			const stcg = parseFiniteAmount(
				cg.stcg111A ?? cg.shortTermGains ?? cg.stcg ?? 0,
			);
			const ltcgGross = parseFiniteAmount(
				cg.ltcg112A ?? cg.longTermGains ?? cg.ltcg ?? 0,
			);
			const gfCost = extractGrandfatheredCost(cg);

			const data = buildDeterministicCapitalGainsExport({
				maskedPan: input.maskedPan,
				assessmentYear: input.assessmentYear,
				stcg111aInr: stcg,
				ltcg112aGrossInr: ltcgGross,
				grandfatheredCostAppliedInr: gfCost,
				dataSource: "itr_prefilled_forms",
				recordCount: 1,
			});

			logger.info("TAXLEGAL_BRIDGE_CG_RESOLVED", {
				event: "TAXLEGAL_BRIDGE_CG_RESOLVED",
				user_id: input.userId,
				latency_ms: Date.now() - t0,
				status: "ok",
				data_source: "itr_prefilled_forms",
				practitioner_id: input.practitionerId,
			});
			return { data };
		}

		// Tier 3: Latest Agent ITR Case summary columns
		const [itrCase] = await withTransientRetry(() =>
			db
				.select({
					capitalGainsStcg: agentItrCases.capitalGainsStcg,
					capitalGainsLtcg: agentItrCases.capitalGainsLtcg,
					dividendIncome: agentItrCases.dividendIncome,
					tdsPaid: agentItrCases.tdsPaid,
				})
				.from(agentItrCases)
				.where(
					and(
						eq(agentItrCases.clientId, input.userId),
						eq(agentItrCases.assessmentYear, input.assessmentYear),
					),
				)
				.orderBy(desc(agentItrCases.updatedAt))
				.limit(1),
		);

		if (itrCase) {
			const data = buildDeterministicCapitalGainsExport({
				maskedPan: input.maskedPan,
				assessmentYear: input.assessmentYear,
				stcg111aInr: parseFiniteAmount(itrCase.capitalGainsStcg),
				ltcg112aGrossInr: parseFiniteAmount(itrCase.capitalGainsLtcg),
				grandfatheredCostAppliedInr: 0,
				dividendInr: parseFiniteAmount(itrCase.dividendIncome),
				tdsDeductedInr: parseFiniteAmount(itrCase.tdsPaid),
				dataSource: "agent_itr_cases",
				recordCount: 1,
			});

			logger.info("TAXLEGAL_BRIDGE_CG_RESOLVED", {
				event: "TAXLEGAL_BRIDGE_CG_RESOLVED",
				user_id: input.userId,
				latency_ms: Date.now() - t0,
				status: "ok",
				data_source: "agent_itr_cases",
				practitioner_id: input.practitionerId,
			});
			return { data };
		}

		const empty = buildDeterministicCapitalGainsExport({
			maskedPan: input.maskedPan,
			assessmentYear: input.assessmentYear,
			stcg111aInr: 0,
			ltcg112aGrossInr: 0,
			grandfatheredCostAppliedInr: 0,
			dataSource: "none",
			recordCount: 0,
		});

		logger.info("TAXLEGAL_BRIDGE_CG_RESOLVED", {
			event: "TAXLEGAL_BRIDGE_CG_RESOLVED",
			user_id: input.userId,
			latency_ms: Date.now() - t0,
			status: "empty",
			data_source: "none",
			practitioner_id: input.practitionerId,
		});

		return {
			data: empty,
			warning:
				"No realized capital gains records found for client in the requested assessment year",
		};
	} catch (err) {
		logger.error("TAXLEGAL_BRIDGE_CG_RESOLVE_ERROR", {
			event: "TAXLEGAL_BRIDGE_CG_RESOLVE_ERROR",
			user_id: input.userId,
			latency_ms: Date.now() - t0,
			status: "error",
			error: err instanceof Error ? err.message : String(err),
		});
		const fallback = buildDeterministicCapitalGainsExport({
			maskedPan: input.maskedPan,
			assessmentYear: input.assessmentYear,
			stcg111aInr: 0,
			ltcg112aGrossInr: 0,
			grandfatheredCostAppliedInr: 0,
			dataSource: "none",
			recordCount: 0,
		});
		return {
			data: fallback,
			warning:
				"Temporary database lookup failure while hydrating capital gains; returned empty fallback snapshot.",
		};
	}
}

export interface BridgeCandidateUserRow {
	id: string;
	firstName: string | null;
	lastName: string | null;
	panNumber: string | null;
}

/**
 * Pure helper selecting authorized FintekPro candidate user rows for prior-ITR sync.
 * PAN matches always take priority; an explicit `fintekproUserId` is included only if
 * it exists and does not belong to a conflicting PAN.
 */
export function selectBridgeCandidateUsers(params: {
	normPan: string | null;
	panMatchedUsers: BridgeCandidateUserRow[];
	idMatchedUser: BridgeCandidateUserRow | null;
}): BridgeCandidateUserRow[] {
	const seen = new Set<string>();
	const result: BridgeCandidateUserRow[] = [];

	for (const u of params.panMatchedUsers) {
		if (!seen.has(u.id)) {
			seen.add(u.id);
			result.push(u);
		}
	}

	if (params.idMatchedUser && !seen.has(params.idMatchedUser.id)) {
		const idPan = params.idMatchedUser.panNumber?.trim().toUpperCase() || null;
		if (!params.normPan || !idPan || idPan === params.normPan) {
			seen.add(params.idMatchedUser.id);
			result.push(params.idMatchedUser);
		}
	}

	return result;
}

/**
 * Purpose: Export up to 8 prior-AY ITR snapshots (`itr_prefilled_forms` with Tier-2
 *          completed/filed `agent_itr_cases` fallback) for a consented FintekPro client
 *          over the signed HMAC bridge so TaxLegal can auto-sync previous-year ITRs
 *          with zero CA clicks.
 * Inputs: `{ pan?, fintekproUserId?, targetAy, practitionerId }`
 * Outputs: Synthesized CBDT-compatible prior ITR JSON records (Aadhaar-masked).
 * Edge cases: Resolves by PAN first so TaxLegal `WALK_IN` local UUIDs never block
 *             matching; rejects conflicting PANs on supplied `fintekproUserId`.
 */
export async function resolveConsentedClientPriorItrs(input: {
	pan?: string;
	fintekproUserId?: string;
	targetAy: string;
	practitionerId: string;
}) {
	const t0 = Date.now();
	const normPan = input.pan?.trim().toUpperCase() || null;

	const panMatchedUsers: BridgeCandidateUserRow[] = normPan
		? await withTransientRetry(() =>
				db
					.select({
						id: users.id,
						firstName: users.firstName,
						lastName: users.lastName,
						panNumber: users.panNumber,
					})
					.from(users)
					.where(ilike(users.panNumber, normPan))
					.limit(10),
			)
		: [];

	const suppliedId = input.fintekproUserId?.trim() || null;
	let idMatchedUser: BridgeCandidateUserRow | null = null;
	if (suppliedId && !panMatchedUsers.some((u) => u.id === suppliedId)) {
		const [u] = await withTransientRetry(() =>
			db
				.select({
					id: users.id,
					firstName: users.firstName,
					lastName: users.lastName,
					panNumber: users.panNumber,
				})
				.from(users)
				.where(eq(users.id, suppliedId))
				.limit(1),
		);
		idMatchedUser = u || null;
	}

	const candidateUsers = selectBridgeCandidateUsers({
		normPan,
		panMatchedUsers,
		idMatchedUser,
	});
	const candidateUserIds = Array.from(new Set(candidateUsers.map((u) => u.id)));
	const primaryUser = candidateUsers[0] || null;

	if (candidateUserIds.length === 0) {
		return {
			items: [] as Array<{
				assessmentYear: string;
				itrForm: string;
				filingStatus: string;
				acknowledgmentNumber: string | null;
				filedOn: string | null;
				fileName: string;
				cbdtJson: Record<string, unknown>;
			}>,
			sourceCount: 0,
			engine_version: FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}

	const fallbackName = [primaryUser?.firstName, primaryUser?.lastName]
		.filter(Boolean)
		.join(" ")
		.trim();
	const fallbackPan = normPan || primaryUser?.panNumber?.trim().toUpperCase() || "";

	// Tier 1: itr_prefilled_forms across all matched candidate accounts (dedup by AY)
	const prefilledRows = await withTransientRetry(() =>
		db
			.select()
			.from(itrPrefilledForms)
			.where(inArray(itrPrefilledForms.userId, candidateUserIds))
			.orderBy(desc(itrPrefilledForms.assessmentYear))
			.limit(16),
	);

	const coveredAys = new Set<string>();
	const items: Array<{
		assessmentYear: string;
		itrForm: string;
		filingStatus: string;
		acknowledgmentNumber: string | null;
		filedOn: string | null;
		fileName: string;
		cbdtJson: Record<string, unknown>;
	}> = [];

	for (const r of prefilledRows) {
		const ay = String(r.assessmentYear);
		if (ay >= input.targetAy || coveredAys.has(ay)) continue;
		coveredAys.add(ay);
		const rawPersonal =
			r.personalInfo && typeof r.personalInfo === "object"
				? (r.personalInfo as Record<string, unknown>)
				: {};
		const enrichedPersonal = {
			...rawPersonal,
			...(rawPersonal.pan ? {} : fallbackPan ? { pan: fallbackPan } : {}),
			...(rawPersonal.name || rawPersonal.fullName || rawPersonal.firstName
				? {}
				: fallbackName
					? { fullName: fallbackName }
					: {}),
		};
		const cbdtJson = synthesizeCbdtCompatiblePriorItrJson({
			assessmentYear: r.assessmentYear,
			itrForm: r.itrForm,
			filingStatus: r.filingStatus,
			acknowledgmentNumber: r.acknowledgmentNumber,
			filedAt: r.filedAt,
			personalInfo: enrichedPersonal,
			incomeFromSalary: r.incomeFromSalary,
			incomeFromHouseProperty: r.incomeFromHouseProperty,
			incomeFromCapitalGains: r.incomeFromCapitalGains,
			incomeFromBusinessProfession: r.incomeFromBusinessProfession,
			incomeFromOtherSources: r.incomeFromOtherSources,
			deductionsChapter6A: r.deductionsChapter6A,
			taxComputation: r.taxComputation,
			itrJsonData: r.itrJsonData,
		});
		const safeAy = ay.replace(/[^0-9-]/g, "");
		const safeForm = String(r.itrForm || "ITR1").replace(/[^A-Z0-9]/gi, "");
		items.push({
			assessmentYear: r.assessmentYear,
			itrForm: r.itrForm,
			filingStatus: r.filingStatus || "draft",
			acknowledgmentNumber: r.acknowledgmentNumber || null,
			filedOn: r.filedAt ? new Date(r.filedAt).toISOString().slice(0, 10) : null,
			fileName: `fintekpro_prior_${safeForm}_AY${safeAy}.json`,
			cbdtJson,
		});
	}

	// Tier 2: completed / filed / acknowledged agent_itr_cases for prior AYs not in Tier 1
	if (items.length < 8) {
		const caseRows = await withTransientRetry(() =>
			db
				.select()
				.from(agentItrCases)
				.where(inArray(agentItrCases.clientId, candidateUserIds))
				.orderBy(desc(agentItrCases.assessmentYear))
				.limit(16),
		);
		for (const c of caseRows) {
			if (items.length >= 8) break;
			const ay = String(c.assessmentYear);
			const statusLower = String(c.status || "").toLowerCase();
			if (
				ay >= input.targetAy ||
				coveredAys.has(ay) ||
				!["filed", "acknowledged", "completed"].includes(statusLower)
			) {
				continue;
			}
			coveredAys.add(ay);
			const stcg = parseFiniteAmount(c.capitalGainsStcg);
			const ltcg = parseFiniteAmount(c.capitalGainsLtcg);
			const interest = parseFiniteAmount(c.interestIncome);
			const dividend = parseFiniteAmount(c.dividendIncome);
			const other = parseFiniteAmount(c.otherIncome);
			const formLabel = c.itrFormType || "ITR-1";
			const cbdtJson = synthesizeCbdtCompatiblePriorItrJson({
				assessmentYear: c.assessmentYear,
				itrForm: formLabel,
				filingStatus: c.status,
				acknowledgmentNumber: c.itrAcknowledgementNo,
				filedAt: c.itrFiledDate,
				personalInfo: {
					pan: fallbackPan,
					firstName: primaryUser?.firstName || "",
					lastName: primaryUser?.lastName || "",
				},
				incomeFromSalary: { netSalary: parseFiniteAmount(c.salaryIncome) },
				incomeFromCapitalGains: {
					stcg,
					ltcg,
					totalCapitalGains: stcg + ltcg,
				},
				incomeFromBusinessProfession: {
					netProfit: parseFiniteAmount(c.businessIncome),
				},
				incomeFromOtherSources: {
					interestIncome: interest,
					dividendIncome: dividend,
					totalOtherSources: interest + dividend + other,
				},
				deductionsChapter6A: {
					section80C: parseFiniteAmount(c.section80c),
					section80D: parseFiniteAmount(c.section80d),
					totalDeductions: parseFiniteAmount(c.totalDeductions),
				},
				taxComputation: {
					grossTotalIncome: parseFiniteAmount(c.totalGrossIncome),
					totalTaxableIncome: parseFiniteAmount(c.taxableIncome),
					totalTaxLiability: parseFiniteAmount(c.taxPayable),
				},
			});
			const safeAy = ay.replace(/[^0-9-]/g, "");
			const safeForm = formLabel.replace(/[^A-Z0-9]/gi, "");
			items.push({
				assessmentYear: c.assessmentYear,
				itrForm: formLabel,
				filingStatus: c.status,
				acknowledgmentNumber: c.itrAcknowledgementNo || null,
				filedOn: c.itrFiledDate ? new Date(c.itrFiledDate).toISOString().slice(0, 10) : null,
				fileName: `fintekpro_prior_case_${safeForm}_AY${safeAy}.json`,
				cbdtJson,
			});
		}
	}

	const finalItems = items
		.sort((a, b) => b.assessmentYear.localeCompare(a.assessmentYear))
		.slice(0, 8);

	logger.info("TAXLEGAL_BRIDGE_PRIOR_ITR_EXPORTED", {
		event: "TAXLEGAL_BRIDGE_PRIOR_ITR_EXPORTED",
		user_id: primaryUser?.id || candidateUserIds[0],
		practitioner_id: input.practitionerId,
		exported_count: finalItems.length,
		candidate_user_count: candidateUserIds.length,
		latency_ms: Date.now() - t0,
		status: "ok",
	});

	return {
		items: finalItems,
		sourceCount: finalItems.length,
		engine_version: FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}
