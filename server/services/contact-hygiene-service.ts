import { and, eq, inArray, ne } from "drizzle-orm";
import {
	crmActivityLog,
	outboundCallLogs,
	proposalApprovals,
	prospectClients,
} from "@shared/schema";
import {
	maskPhoneForLog,
	normalizeEmail,
	normalizeName,
	normalizePhoneLast10,
} from "../core/marketing-guardrails";
import { db } from "../db";
import { logger } from "../logger";

export const CONTACT_HYGIENE_ENGINE_VERSION = "contact-hygiene-v1.0.0";

export interface ProspectClientHygieneCandidate {
	id: string;
	agentId: string;
	name: string;
	email?: string | null;
	mobile?: string | null;
	pan?: string | null;
	state?: string | null;
	indicativeRiskProfile?: string | null;
	investmentHorizon?: string | null;
	investmentGoals?: string | null;
	fetchedPortfolio?: unknown;
	uploadedPortfolio?: unknown;
	currentPortfolio?: unknown;
	createdAt?: Date | string | null;
}

export interface HygienePatchFields {
	email?: string;
	mobile?: string;
	pan?: string;
	indicativeRiskProfile?: string;
	investmentHorizon?: string;
	investmentGoals?: string;
}

export interface HygieneDuplicateGroupPlan {
	groupKey: string;
	displayName: string;
	winnerId: string;
	winnerScore: number;
	winnerRationale: string;
	duplicateIds: string[];
	maskedPhone: string;
	patchFields: HygienePatchFields;
}

export interface FlaggedTestContact {
	id: string;
	name: string;
	maskedPhone: string;
	reasons: string[];
}

export interface ProspectClientHygienePlan {
	scannedCount: number;
	uniqueCount: number;
	duplicateGroupsCount: number;
	duplicateRowCount: number;
	flaggedTestCount: number;
	groups: HygieneDuplicateGroupPlan[];
	flaggedTestContacts: FlaggedTestContact[];
	engine_version: string;
	calculation_timestamp: string;
}

const TEST_NAME_PATTERN = /\b(test|dummy|sample|demo|asdf|qwerty)\b/i;
const TEST_EMAIL_PATTERN = /@(example|test)\.com$/i;
const TEST_PHONES = new Set(["9999999999", "1234567890", "0000000000"]);

/**
 * Purpose: Check if a prospect row matches synthetic/test placeholder patterns.
 * Inputs: row - ProspectClientHygieneCandidate.
 * Outputs: Array of human-readable match reasons (empty if clean).
 * Edge cases: Never flags empty phone/email fields as test data on their own.
 */
function detectTestReasons(row: ProspectClientHygieneCandidate): string[] {
	const reasons: string[] = [];
	if (row.name && TEST_NAME_PATTERN.test(row.name)) {
		reasons.push("test_keyword_in_name");
	}
	const normEmail = normalizeEmail(row.email);
	if (normEmail && TEST_EMAIL_PATTERN.test(normEmail)) {
		reasons.push("test_email_domain");
	}
	const last10 = normalizePhoneLast10(row.mobile);
	if (last10 && TEST_PHONES.has(last10)) {
		reasons.push("placeholder_phone");
	}
	return reasons;
}

/**
 * Purpose: Deterministically score a prospect_clients record for canonical winner election.
 * Inputs: row - ProspectClientHygieneCandidate.
 * Outputs: { score, rationale }.
 * Edge cases: Checks valid 10-digit phones (rejecting masked +XXXX strings) and non-empty portfolio JSON.
 */
function scoreCandidate(row: ProspectClientHygieneCandidate): {
	score: number;
	rationale: string;
} {
	let score = 0;
	const parts: string[] = [];
	if (normalizePhoneLast10(row.mobile)) {
		score += 4;
		parts.push("valid phone");
	}
	if (normalizeEmail(row.email)) {
		score += 3;
		parts.push("valid email");
	}
	if (row.pan && row.pan.trim().length >= 10) {
		score += 3;
		parts.push("PAN");
	}
	if (
		row.fetchedPortfolio ||
		row.uploadedPortfolio ||
		(Array.isArray(row.currentPortfolio) && row.currentPortfolio.length > 0)
	) {
		score += 5;
		parts.push("portfolio data");
	}
	if (row.state && row.state !== "prospect") {
		score += 5;
		parts.push(`state=${row.state}`);
	}
	return {
		score,
		rationale: parts.length > 0 ? parts.join(", ") : "earliest record",
	};
}

/**
 * Purpose: Parse a Date/string timestamp into epoch ms for deterministic tie-breaking.
 * Inputs: value - Date | string | null | undefined.
 * Outputs: numeric epoch ms (MAX_SAFE_INTEGER if missing so dated records win).
 * Edge cases: Handles invalid date strings safely.
 */
function toEpochMs(value?: Date | string | null): number {
	if (!value) return Number.MAX_SAFE_INTEGER;
	const ms = value instanceof Date ? value.getTime() : Date.parse(value);
	return Number.isNaN(ms) ? Number.MAX_SAFE_INTEGER : ms;
}

/**
 * Purpose: Build a deterministic, zero-side-effect deduplication and test-contact hygiene plan for prospect_clients.
 * Inputs: rows - array of ProspectClientHygieneCandidate.
 * Outputs: ProspectClientHygienePlan with winner selection, field backfill patches, duplicate IDs, and flagged test rows.
 * Edge cases: Ignores rows already marked state === "inactive"; test rows are flagged separately and never auto-archived.
 */
export function planProspectClientHygiene(
	rows: ProspectClientHygieneCandidate[],
): ProspectClientHygienePlan {
	const activeRows = rows.filter((r) => r.state !== "inactive");
	const buckets = new Map<string, ProspectClientHygieneCandidate[]>();
	const flaggedTestContacts: FlaggedTestContact[] = [];

	for (const row of activeRows) {
		const testReasons = detectTestReasons(row);
		if (testReasons.length > 0) {
			flaggedTestContacts.push({
				id: row.id,
				name: row.name,
				maskedPhone: maskPhoneForLog(row.mobile),
				reasons: testReasons,
			});
		}

		const pKey = normalizePhoneLast10(row.mobile);
		const eKey = normalizeEmail(row.email);
		const nKey = normalizeName(row.name);
		const groupKey = pKey
			? `phone:${pKey}`
			: eKey
				? `email:${eKey}`
				: `name:${nKey || row.id}`;

		const list = buckets.get(groupKey) ?? [];
		list.push(row);
		buckets.set(groupKey, list);
	}

	const groups: HygieneDuplicateGroupPlan[] = [];
	let duplicateRowCount = 0;

	for (const [groupKey, members] of Array.from(buckets.entries())) {
		if (members.length < 2) continue;

		const ranked = members
			.map((row) => {
				const { score, rationale } = scoreCandidate(row);
				return {
					row,
					score,
					rationale,
					createdMs: toEpochMs(row.createdAt),
				};
			})
			.sort((a, b) => {
				if (b.score !== a.score) return b.score - a.score;
				if (a.createdMs !== b.createdMs) return a.createdMs - b.createdMs;
				return a.row.id.localeCompare(b.row.id);
			});

		const winner = ranked[0];
		const duplicates = ranked.slice(1);
		const patchFields: HygienePatchFields = {};

		for (const dup of duplicates) {
			if (!normalizeEmail(winner.row.email) && normalizeEmail(dup.row.email)) {
				if (!patchFields.email) patchFields.email = dup.row.email!.trim();
			}
			if (
				!normalizePhoneLast10(winner.row.mobile) &&
				normalizePhoneLast10(dup.row.mobile)
			) {
				if (!patchFields.mobile) patchFields.mobile = dup.row.mobile!.trim();
			}
			if (
				!(winner.row.pan && winner.row.pan.trim().length >= 10) &&
				dup.row.pan &&
				dup.row.pan.trim().length >= 10
			) {
				if (!patchFields.pan) patchFields.pan = dup.row.pan.trim().toUpperCase();
			}
			if (
				!winner.row.indicativeRiskProfile &&
				dup.row.indicativeRiskProfile &&
				!patchFields.indicativeRiskProfile
			) {
				patchFields.indicativeRiskProfile = dup.row.indicativeRiskProfile;
			}
			if (
				!winner.row.investmentHorizon &&
				dup.row.investmentHorizon &&
				!patchFields.investmentHorizon
			) {
				patchFields.investmentHorizon = dup.row.investmentHorizon;
			}
			if (
				!winner.row.investmentGoals &&
				dup.row.investmentGoals &&
				!patchFields.investmentGoals
			) {
				patchFields.investmentGoals = dup.row.investmentGoals;
			}
		}

		duplicateRowCount += duplicates.length;
		groups.push({
			groupKey: groupKey.startsWith("phone:")
				? `phone:${maskPhoneForLog(groupKey.slice(6))}`
				: groupKey,
			displayName: winner.row.name,
			winnerId: winner.row.id,
			winnerScore: winner.score,
			winnerRationale: winner.rationale,
			duplicateIds: duplicates.map((d) => d.row.id),
			maskedPhone: maskPhoneForLog(patchFields.mobile || winner.row.mobile),
			patchFields,
		});
	}

	return {
		scannedCount: activeRows.length,
		uniqueCount: buckets.size,
		duplicateGroupsCount: groups.length,
		duplicateRowCount,
		flaggedTestCount: flaggedTestContacts.length,
		groups,
		flaggedTestContacts,
		engine_version: CONTACT_HYGIENE_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}

/**
 * Contact hygiene & soft-archival deduplication service for prospect_clients.
 */
class ContactHygieneService {
	/**
	 * Purpose: Load active prospect_clients for an agent and return a read-only hygiene plan.
	 * Inputs: agentId - authenticated partner/agent UUID.
	 * Outputs: ProspectClientHygienePlan.
	 * Edge cases: Zero side effects; excludes already inactive rows.
	 */
	async previewHygiene(agentId: string): Promise<ProspectClientHygienePlan> {
		const rows = await db
			.select({
				id: prospectClients.id,
				agentId: prospectClients.agentId,
				name: prospectClients.name,
				email: prospectClients.email,
				mobile: prospectClients.mobile,
				pan: prospectClients.pan,
				state: prospectClients.state,
				indicativeRiskProfile: prospectClients.indicativeRiskProfile,
				investmentHorizon: prospectClients.investmentHorizon,
				investmentGoals: prospectClients.investmentGoals,
				fetchedPortfolio: prospectClients.fetchedPortfolio,
				uploadedPortfolio: prospectClients.uploadedPortfolio,
				currentPortfolio: prospectClients.currentPortfolio,
				createdAt: prospectClients.createdAt,
			})
			.from(prospectClients)
			.where(
				and(
					eq(prospectClients.agentId, agentId),
					ne(prospectClients.state, "inactive"),
				),
			)
			.limit(2000);

		return planProspectClientHygiene(rows);
	}

	/**
	 * Purpose: Apply duplicate merging, FK repointing, and soft-archival (state = "inactive") inside a single transaction.
	 * Inputs: agentId; opts - { idempotencyKey?, dryRun?, archiveTestContacts? }.
	 * Outputs: Summary including archived counts, updated winners, plan metadata, and deduplicated flag.
	 * Edge cases: Idempotent via crmActivityLog check on idempotencyKey; never hard-deletes prospect rows.
	 */
	async applyHygiene(
		agentId: string,
		opts: {
			idempotencyKey?: string;
			dryRun?: boolean;
			archiveTestContacts?: boolean;
		} = {},
	) {
		const t0 = Date.now();
		const dryRun = Boolean(opts.dryRun);
		const archiveTestContacts = Boolean(opts.archiveTestContacts);

		if (opts.idempotencyKey && !dryRun) {
			const existing = await db
				.select({ id: crmActivityLog.id, metadata: crmActivityLog.metadata })
				.from(crmActivityLog)
				.where(
					and(
						eq(crmActivityLog.agentId, agentId),
						eq(crmActivityLog.action, "contact_hygiene_dedup"),
						eq(crmActivityLog.entityId, opts.idempotencyKey),
					),
				)
				.limit(1);

			if (existing.length > 0) {
				return {
					deduplicated: true,
					dryRun: false,
					applied: false,
					previousSummary: existing[0].metadata ?? {},
					engine_version: CONTACT_HYGIENE_ENGINE_VERSION,
					calculation_timestamp: new Date().toISOString(),
				};
			}
		}

		const plan = await this.previewHygiene(agentId);
		if (dryRun) {
			return {
				deduplicated: false,
				dryRun: true,
				applied: false,
				plan,
				engine_version: plan.engine_version,
				calculation_timestamp: plan.calculation_timestamp,
			};
		}

		const archivedDuplicateIds: string[] = [];
		const archivedTestIds: string[] = [];
		let winnersUpdated = 0;

		await db.transaction(async (tx) => {
			const now = new Date();

			for (const group of plan.groups) {
				if (Object.keys(group.patchFields).length > 0) {
					await tx
						.update(prospectClients)
						.set({
							...group.patchFields,
							updatedAt: now,
						})
						.where(
							and(
								eq(prospectClients.id, group.winnerId),
								eq(prospectClients.agentId, agentId),
							),
						);
					winnersUpdated += 1;
				}

				if (group.duplicateIds.length > 0) {
					await tx
						.update(proposalApprovals)
						.set({ prospectClientId: group.winnerId, updatedAt: now })
						.where(
							inArray(proposalApprovals.prospectClientId, group.duplicateIds),
						);

					await tx
						.update(outboundCallLogs)
						.set({ prospectClientId: group.winnerId })
						.where(
							inArray(outboundCallLogs.prospectClientId, group.duplicateIds),
						);

					await tx
						.update(prospectClients)
						.set({ state: "inactive", updatedAt: now })
						.where(
							and(
								eq(prospectClients.agentId, agentId),
								inArray(prospectClients.id, group.duplicateIds),
							),
						);
					archivedDuplicateIds.push(...group.duplicateIds);
				}
			}

			if (archiveTestContacts && plan.flaggedTestContacts.length > 0) {
				const alreadyArchived = new Set(archivedDuplicateIds);
				const testIds = plan.flaggedTestContacts
					.map((t) => t.id)
					.filter((id) => !alreadyArchived.has(id));
				if (testIds.length > 0) {
					await tx
						.update(prospectClients)
						.set({ state: "inactive", updatedAt: now })
						.where(
							and(
								eq(prospectClients.agentId, agentId),
								inArray(prospectClients.id, testIds),
							),
						);
					archivedTestIds.push(...testIds);
				}
			}

			await tx.insert(crmActivityLog).values({
				agentId,
				activityType: "note",
				action: "contact_hygiene_dedup",
				entityId: opts.idempotencyKey || `hygiene-${Date.now()}`,
				entityType: "prospect_client",
				summary: `Merged ${plan.duplicateGroupsCount} duplicate group(s), archived ${archivedDuplicateIds.length} duplicate(s) and ${archivedTestIds.length} test record(s).`,
				metadata: {
					winnersUpdated,
					archivedDuplicatesCount: archivedDuplicateIds.length,
					archivedTestCount: archivedTestIds.length,
					duplicateGroupsCount: plan.duplicateGroupsCount,
					engine_version: CONTACT_HYGIENE_ENGINE_VERSION,
					source: "api",
				},
			});
		});

		logger.info("[ContactHygiene] Applied prospect deduplication", {
			event: "CONTACT_HYGIENE_APPLIED",
			user_id: agentId,
			duplicateGroupsCount: plan.duplicateGroupsCount,
			archivedDuplicatesCount: archivedDuplicateIds.length,
			archivedTestCount: archivedTestIds.length,
			winnersUpdated,
			latency_ms: Date.now() - t0,
			status: "success",
		});

		return {
			deduplicated: false,
			dryRun: false,
			applied: true,
			winnersUpdated,
			archivedDuplicatesCount: archivedDuplicateIds.length,
			archivedTestCount: archivedTestIds.length,
			duplicateGroupsCount: plan.duplicateGroupsCount,
			engine_version: CONTACT_HYGIENE_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}
}

export const contactHygieneService = new ContactHygieneService();
