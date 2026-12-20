import { db, readDb } from "../db";
const getReadDb = () => readDb ?? db;
import {
	partnerCommissionRules,
	partnerCommissionLedger,
	partnerWallets,
	platformConfig,
	fintekproCaRegistry,
} from "@shared/schema";
import { eq, and, sql, desc } from "drizzle-orm";
import Decimal from "decimal.js";
import { logger } from "../logger";

export class CommissionWaterfallEngine {
	private static instance: CommissionWaterfallEngine;

	static getInstance(): CommissionWaterfallEngine {
		if (!CommissionWaterfallEngine.instance) {
			CommissionWaterfallEngine.instance = new CommissionWaterfallEngine();
		}
		return CommissionWaterfallEngine.instance;
	}

	// GAP 1 FIX: Dynamic waterfall — handles any chain depth, not just 3 levels
	async processCommission(data: {
		transactionId: string;
		orderId?: string;
		productType: string;
		transactionAmount: number;
		sellingPartnerId: string;
	}): Promise<{ success: boolean; ledgerEntries?: any[]; error?: string }> {
		// ── CA Marketplace Special Handling ─────────────────────────────────────
		if (data.productType === "ca_consultation") {
			return this.processCaMarketplaceCommission(data);
		}

		const [rule] = await getReadDb()
			.select()
			.from(partnerCommissionRules)
			.where(
				and(
					eq(partnerCommissionRules.productType, data.productType),
					eq(partnerCommissionRules.isActive, true),
				),
			)
			.limit(1);

		if (!rule) {
			return {
				success: false,
				error: `No commission rule found for product type: ${data.productType}`,
			};
		}

		const partnerChain = await this.resolvePartnerChain(data.sellingPartnerId);
		if (partnerChain.length === 0) {
			return { success: false, error: "Could not resolve partner chain" };
		}

		const totalCommissionDec = new Decimal(data.transactionAmount || 0);
		const agentPctDec = new Decimal(rule.agentPct?.toString() || "0");
		const subPartnerPctDec = new Decimal(rule.subPartnerPct?.toString() || "0");
		const masterPartnerPctDec = new Decimal(rule.masterPartnerPct?.toString() || "0");
		const platformPctDec = new Decimal(rule.platformPct?.toString() || "0");

		const chainLength = partnerChain.length;
		const intermediateCount = Math.max(chainLength - 2, 0);
		const intermediatePctEachDec =
			intermediateCount > 0 ? subPartnerPctDec.div(intermediateCount) : new Decimal(0);

		return await db.transaction(async (tx) => {
			// Serialize concurrent calls for the same transactionId to close READ COMMITTED TOCTOU race
			const lockKey = `commission_waterfall:${data.transactionId}`;
			await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);

			// Transactional idempotency check prevents duplicate concurrent ledger writes
			const existingTx = await tx
				.select()
				.from(partnerCommissionLedger)
				.where(eq(partnerCommissionLedger.transactionId, data.transactionId));
			if (existingTx.length > 0) {
				return { success: true, ledgerEntries: existingTx };
			}

			const ledgerEntries: any[] = [];
			let totalAllocatedPctDec = new Decimal(0);

			for (let i = 0; i < chainLength; i++) {
				const partner = partnerChain[i];
				let pctDec: Decimal;
				let waterfallLevel: string;

				if (i === 0) {
					pctDec = agentPctDec;
					waterfallLevel = `L${chainLength}`;
				} else if (i === chainLength - 1) {
					pctDec = masterPartnerPctDec;
					waterfallLevel = "L1";
				} else {
					pctDec = intermediatePctEachDec;
					waterfallLevel = `L${chainLength - i}`;
				}

				if (pctDec.lte(0)) continue;

				const commissionDec = totalCommissionDec
					.mul(pctDec)
					.div(100)
					.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
				const commissionAmount = commissionDec.toNumber();
				totalAllocatedPctDec = totalAllocatedPctDec.plus(pctDec);

				const kycGated =
					partner.kyc_status !== "VERIFIED" && partner.kycStatus !== "VERIFIED";

				// TDS withholding under Section 194H (2% w.e.f. Oct 1, 2024 with PAN, 20% without PAN)
				const rawPan = partner.pan_number || partner.pan || partner.panNumber;
				const hasPan = Boolean(rawPan && String(rawPan).trim().length === 10);

				// Query YTD cumulative gross commissions and TDS already deducted for accurate threshold & catch-up
				const fyStart = new Date().getMonth() < 3
					? new Date(new Date().getFullYear() - 1, 3, 1)
					: new Date(new Date().getFullYear(), 3, 1);
				const [ytdAgg] = await tx
					.select({
						priorGross: sql<string>`COALESCE(SUM(CAST(${partnerCommissionLedger.commissionAmount} AS numeric)), 0)`,
						priorTds: sql<string>`COALESCE(SUM(CAST(COALESCE(${partnerCommissionLedger.metadata}->>'tdsDeducted', '0') AS numeric)), 0)`,
					})
					.from(partnerCommissionLedger)
					.where(
						and(
							eq(partnerCommissionLedger.partnerId, partner.id),
							sql`${partnerCommissionLedger.createdAt} >= ${fyStart}`,
						),
					);
				const priorGross = Number.parseFloat(ytdAgg?.priorGross || "0") || 0;
				const priorTds = Number.parseFloat(ytdAgg?.priorTds || "0") || 0;
				const cumulativeFyIncome = priorGross + commissionAmount;

				const { calculateResidentTds } = await import("./tds-withholding-engine");
				const tdsResult = calculateResidentTds(
					"commission_brokerage",
					commissionAmount,
					cumulativeFyIncome,
					hasPan,
					partner.id,
					priorTds,
				);
				const tdsAmount = tdsResult.tdsAmount;
				const netPayoutDec = commissionDec
					.minus(tdsAmount)
					.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
				const netPayout = netPayoutDec.toNumber();

				const [entry] = await tx
					.insert(partnerCommissionLedger)
					.values({
						partnerId: partner.id,
						transactionId: data.transactionId,
						orderId: data.orderId || null,
						productType: data.productType,
						transactionAmount: totalCommissionDec.toFixed(2),
						commissionAmount: commissionDec.toFixed(2),
						commissionRuleId: rule.id,
						waterfallLevel,
						status: kycGated ? "PENDING" : "ELIGIBLE",
						kycGated,
						metadata: {
							pctApplied: pctDec.toNumber(),
							ruleId: rule.id,
							chainPosition: i,
							chainLength,
							dynamicAllocation: true,
							grossCommission: commissionAmount,
							cumulativeFyIncome,
							tdsDeducted: tdsAmount,
							tdsRate: tdsResult.rateApplied,
							tdsSection: "194H",
							netPayout,
							hasPan,
						},
					})
					.returning();

				ledgerEntries.push(entry);

				if (!kycGated) {
					await this.creditWallet(partner.id, netPayout, tx);
				}
			}

			const unallocatedDec = Decimal.max(
				0,
				new Decimal(100).minus(totalAllocatedPctDec).minus(platformPctDec),
			);
			const effectivePlatformPctDec = platformPctDec.plus(unallocatedDec);
			const platformAmountDec = totalCommissionDec
				.mul(effectivePlatformPctDec)
				.div(100)
				.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);

			if (platformAmountDec.gt(0)) {
				const [platformEntry] = await tx
					.insert(partnerCommissionLedger)
					.values({
						partnerId: "PLATFORM",
						transactionId: data.transactionId,
						orderId: data.orderId || null,
						productType: data.productType,
						transactionAmount: totalCommissionDec.toFixed(2),
						commissionAmount: platformAmountDec.toFixed(2),
						commissionRuleId: rule.id,
						waterfallLevel: "PLATFORM",
						status: "ELIGIBLE",
						kycGated: false,
						metadata: {
							pctApplied: effectivePlatformPctDec.toNumber(),
							rollupFromMissingLevels: unallocatedDec.gt(0),
						},
					})
					.returning();
				ledgerEntries.push(platformEntry);
			}

			return { success: true, ledgerEntries };
		});
	}

	// Resolve the partner chain from selling partner up to root (includes pan_number for 194H TDS)
	async resolvePartnerChain(partnerId: string): Promise<any[]> {
		const result = await db.execute(sql`
      WITH RECURSIVE chain AS (
        SELECT id, company_name, partner_level, hierarchy_partner_type,
               parent_partner_id, kyc_status, hierarchy_status, pan_number, 0 as depth
        FROM partners WHERE id = ${partnerId}
        UNION ALL
        SELECT p.id, p.company_name, p.partner_level, p.hierarchy_partner_type,
               p.parent_partner_id, p.kyc_status, p.hierarchy_status, p.pan_number, c.depth + 1
        FROM partners p
        INNER JOIN chain c ON c.parent_partner_id = p.id
        WHERE c.depth < 10
      )
      SELECT * FROM chain ORDER BY depth ASC
    `);
		const rows = (result as any).rows || result;
		return rows || [];
	}

	// Credit wallet atomically using ON CONFLICT DO UPDATE (race-safe across concurrent credits)
	async creditWallet(partnerId: string, amount: number, executor: any = db): Promise<void> {
		const amountStr = new Decimal(amount)
			.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN)
			.toFixed(2);
		const now = new Date();
		await executor
			.insert(partnerWallets)
			.values({
				partnerId,
				balance: amountStr,
				totalCredited: amountStr,
				totalDebited: "0.00",
				lastTransactionAt: now,
			})
			.onConflictDoUpdate({
				target: partnerWallets.partnerId,
				set: {
					balance: sql`${partnerWallets.balance} + ${amountStr}::decimal`,
					totalCredited: sql`${partnerWallets.totalCredited} + ${amountStr}::decimal`,
					lastTransactionAt: now,
					updatedAt: now,
				},
			});
	}

	// Debit wallet atomically (prevents TOCTOU negative balance race)
	async debitWallet(
		partnerId: string,
		amount: number,
	): Promise<{ success: boolean; error?: string }> {
		if (!Number.isFinite(amount) || amount <= 0) {
			return { success: false, error: "Debit amount must be > 0" };
		}
		const updated = await db
			.update(partnerWallets)
			.set({
				balance: sql`${partnerWallets.balance} - ${amount.toFixed(2)}::decimal`,
				totalDebited: sql`${partnerWallets.totalDebited} + ${amount.toFixed(2)}::decimal`,
				lastTransactionAt: new Date(),
				updatedAt: new Date(),
			})
			.where(
				and(
					eq(partnerWallets.partnerId, partnerId),
					sql`${partnerWallets.balance} >= ${amount.toFixed(2)}::decimal`,
				),
			)
			.returning();

		if (updated.length === 0) {
			return { success: false, error: "Wallet not found or insufficient balance" };
		}
		return { success: true };
	}

	// Get wallet balance
	async getWallet(partnerId: string): Promise<any> {
		const [wallet] = await getReadDb()
			.select()
			.from(partnerWallets)
			.where(eq(partnerWallets.partnerId, partnerId))
			.limit(1);
		return (
			wallet || {
				partnerId,
				balance: "0.00",
				totalCredited: "0.00",
				totalDebited: "0.00",
			}
		);
	}

	// Get ledger entries for a partner
	async getLedgerEntries(
		partnerId: string,
		limit: number = 50,
	): Promise<any[]> {
		return getReadDb()
			.select()
			.from(partnerCommissionLedger)
			.where(eq(partnerCommissionLedger.partnerId, partnerId))
			.orderBy(desc(partnerCommissionLedger.createdAt))
			.limit(limit);
	}

	// CRUD for commission rules
	async createCommissionRule(data: {
		productType: string;
		agentPct: number;
		subPartnerPct: number;
		masterPartnerPct: number;
		platformPct: number;
		createdBy?: string;
	}): Promise<{ success: boolean; rule?: any; error?: string }> {
		const total =
			data.agentPct +
			data.subPartnerPct +
			data.masterPartnerPct +
			data.platformPct;
		if (Math.abs(total - 100) > 0.01) {
			return {
				success: false,
				error: `Commission percentages must sum to 100%. Current sum: ${total}%`,
			};
		}

		const [rule] = await db
			.insert(partnerCommissionRules)
			.values({
				productType: data.productType,
				agentPct: data.agentPct.toFixed(2),
				subPartnerPct: data.subPartnerPct.toFixed(2),
				masterPartnerPct: data.masterPartnerPct.toFixed(2),
				platformPct: data.platformPct.toFixed(2),
				isActive: true,
				effectiveFrom: new Date(),
				createdBy: data.createdBy || null,
			})
			.returning();

		return { success: true, rule };
	}

	// Get all commission rules
	async getCommissionRules(): Promise<any[]> {
		return getReadDb()
			.select()
			.from(partnerCommissionRules)
			.where(eq(partnerCommissionRules.isActive, true))
			.orderBy(partnerCommissionRules.productType);
	}

	// Update commission rule
	async updateCommissionRule(
		ruleId: string,
		data: Partial<{
			agentPct: number;
			subPartnerPct: number;
			masterPartnerPct: number;
			platformPct: number;
		}>,
	): Promise<{ success: boolean; error?: string }> {
		const [existing] = await getReadDb()
			.select()
			.from(partnerCommissionRules)
			.where(eq(partnerCommissionRules.id, ruleId))
			.limit(1);
		if (!existing) return { success: false, error: "Rule not found" };

		const agentPct =
			data.agentPct ?? Number.parseFloat(existing.agentPct?.toString() || "0");
		const subPartnerPct =
			data.subPartnerPct ??
			Number.parseFloat(existing.subPartnerPct?.toString() || "0");
		const masterPartnerPct =
			data.masterPartnerPct ??
			Number.parseFloat(existing.masterPartnerPct?.toString() || "0");
		const platformPct =
			data.platformPct ??
			Number.parseFloat(existing.platformPct?.toString() || "0");

		const total = agentPct + subPartnerPct + masterPartnerPct + platformPct;
		if (Math.abs(total - 100) > 0.01) {
			return {
				success: false,
				error: `Commission percentages must sum to 100%. Current sum: ${total}%`,
			};
		}

		await db
			.update(partnerCommissionRules)
			.set({
				agentPct: agentPct.toFixed(2),
				subPartnerPct: subPartnerPct.toFixed(2),
				masterPartnerPct: masterPartnerPct.toFixed(2),
				platformPct: platformPct.toFixed(2),
				updatedAt: new Date(),
			})
			.where(eq(partnerCommissionRules.id, ruleId));

		return { success: true };
	}

	// TICKET 9: Anti-MLM validation - ensure no commission on partner onboarding
	validateAntiMLM(transactionType: string): { valid: boolean; error?: string } {
		const forbiddenTypes = [
			"partner_onboarding",
			"partner_registration",
			"joining_fee",
			"recruitment",
		];
		if (forbiddenTypes.includes(transactionType.toLowerCase())) {
			return {
				valid: false,
				error:
					"Commission on partner onboarding/recruitment is not allowed (Anti-MLM)",
			};
		}
		return { valid: true };
	}

	/**
	 * Special Waterfall for CA Marketplace
	 * [1] Platform Fee (dynamic from config)
	 * [2] Referral Bonus (dynamic from config)
	 * [3] CA Payout (Remainder)
	 */
	private async processCaMarketplaceCommission(data: {
		transactionId: string;
		orderId?: string;
		productType: string;
		transactionAmount: number;
		sellingPartnerId: string;
	}): Promise<{ success: boolean; ledgerEntries?: any[]; error?: string }> {
		try {
			// 1. Fetch dynamic config
			let [config] = await getReadDb().select().from(platformConfig).limit(1);
			if (!config) {
				// Fallback to defaults if no config row exists yet
				config = {
					caPlatformFeePct: "10.00",
					caReferralBonusPct: "5.00",
				} as any;
			}

			const platformPct = Number.parseFloat(
				config!.caPlatformFeePct?.toString() || "10.00",
			);
			const referralPct = Number.parseFloat(
				config!.caReferralBonusPct?.toString() || "5.00",
			);

			// 2. Resolve the CA and their referring partner
			const [caRegistry] = await getReadDb()
				.select()
				.from(fintekproCaRegistry)
				.where(eq(fintekproCaRegistry.partnersTableId, data.sellingPartnerId))
				.limit(1);

			const referrerCode = caRegistry?.referredByCode;
			let referrerPartnerId: string | null = null;

			if (referrerCode) {
				const [referrer] = await getReadDb()
					.select({ id: fintekproCaRegistry.partnersTableId })
					.from(fintekproCaRegistry)
					.where(eq(fintekproCaRegistry.referralCode, referrerCode))
					.limit(1);
				referrerPartnerId = referrer?.id || null;
			}

			const totalAmountDec = new Decimal(data.transactionAmount || 0);
			const platformPctDec = new Decimal(platformPct);
			const referralPctDec = new Decimal(referralPct);
			const platformAmountDec = totalAmountDec
				.mul(platformPctDec)
				.div(100)
				.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
			const allocatedToReferrerDec =
				referrerPartnerId && referralPctDec.gt(0)
					? totalAmountDec
							.mul(referralPctDec)
							.div(100)
							.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN)
					: new Decimal(0);
			const caPayoutAmountDec = totalAmountDec
				.minus(platformAmountDec)
				.minus(allocatedToReferrerDec)
				.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
			const caPayoutPct = new Decimal(100)
				.minus(platformPctDec)
				.minus(referrerPartnerId ? referralPctDec : 0)
				.toNumber();

			const ledgerEntries = await db.transaction(async (tx) => {
				const existingTx = await tx
					.select()
					.from(partnerCommissionLedger)
					.where(eq(partnerCommissionLedger.transactionId, data.transactionId));
				if (existingTx.length > 0) {
					return existingTx;
				}

				const entries: any[] = [];

				const [platformEntry] = await tx
					.insert(partnerCommissionLedger)
					.values({
						partnerId: "PLATFORM",
						transactionId: data.transactionId,
						orderId: data.orderId || null,
						productType: "ca_consultation",
						transactionAmount: totalAmountDec.toFixed(2),
						commissionAmount: platformAmountDec.toFixed(2),
						waterfallLevel: "PLATFORM",
						status: "ELIGIBLE",
						metadata: { pctApplied: platformPct, type: "marketplace_fee" },
					})
					.returning();
				entries.push(platformEntry);

				if (referrerPartnerId && allocatedToReferrerDec.gt(0)) {
					const [referrerEntry] = await tx
						.insert(partnerCommissionLedger)
						.values({
							partnerId: referrerPartnerId,
							transactionId: data.transactionId,
							orderId: data.orderId || null,
							productType: "ca_consultation",
							transactionAmount: totalAmountDec.toFixed(2),
							commissionAmount: allocatedToReferrerDec.toFixed(2),
							waterfallLevel: "REFERRAL",
							status: "ELIGIBLE",
							metadata: { pctApplied: referralPct, type: "referral_bonus" },
						})
						.returning();
					entries.push(referrerEntry);
					await this.creditWallet(referrerPartnerId, allocatedToReferrerDec.toNumber(), tx);
				}

				const [caEntry] = await tx
					.insert(partnerCommissionLedger)
					.values({
						partnerId: data.sellingPartnerId,
						transactionId: data.transactionId,
						orderId: data.orderId || null,
						productType: "ca_consultation",
						transactionAmount: totalAmountDec.toFixed(2),
						commissionAmount: caPayoutAmountDec.toFixed(2),
						waterfallLevel: "L1",
						status: "ELIGIBLE",
						metadata: { pctApplied: caPayoutPct, type: "ca_payout" },
					})
					.returning();
				entries.push(caEntry);

				await this.creditWallet(data.sellingPartnerId, caPayoutAmountDec.toNumber(), tx);
				return entries;
			});

			logger.info("[Commission] CA Marketplace transaction processed", {
				transactionId: data.transactionId,
				platformAmount: platformAmountDec.toNumber(),
				caPayoutAmount: caPayoutAmountDec.toNumber(),
				referrerAmount: allocatedToReferrerDec.toNumber(),
			});

			return { success: true, ledgerEntries };
		} catch (err: any) {
			logger.error("[Commission] CA Marketplace processing failed", {
				error: err.message,
			});
			return { success: false, error: err.message };
		}
	}
}

export const commissionWaterfallEngine =
	CommissionWaterfallEngine.getInstance();
