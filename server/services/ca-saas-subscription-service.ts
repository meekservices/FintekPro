/**
 * CA Practice Cockpit — B2B SaaS Subscription & Invoicing Engine
 *
 * Implements recurring SaaS subscription tier management and billing for
 * Chartered Accountants (CAs), Tax Practitioners, and Audit Firms,
 * persisted in PostgreSQL table `ca_saas_subscriptions` via Drizzle ORM.
 *
 * Compliance Invariants:
 * - 18% GST (SAC 998315 IT Software / SaaS Services)
 * - CCPA Anti-Dark Patterns 2023: Zero drip pricing (GST breakdown shown upfront)
 * - RBI 24-hr pre-debit notifications on recurring e-mandates
 * - Itemized tax invoicing with Place of Supply (CGST+SGST vs IGST)
 *
 * @engineVersion FINTEK-CA-SAAS-v1.1
 */

import { and, desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../db";
import { caSaasSubscriptions, type CaSaasSubscription } from "@shared/schema";
import { logger } from "../logger";

export type CaTierKey = "CA_STARTER" | "CA_PROFESSIONAL" | "CA_ENTERPRISE";
export type BillingCycle = "MONTHLY" | "ANNUAL";

export interface CaSubscriptionTier {
	key: CaTierKey;
	name: string;
	monthlyBasePriceInr: number;
	annualBasePriceInr: number; // ~20% discount on annual
	maxClients: number;
	maxTeamSeats: number;
	features: string[];
	recommended: boolean;
}

export interface CaTaxInvoiceCalculation {
	tierKey: CaTierKey;
	billingCycle: BillingCycle;
	baseAmountInr: number;
	discountInr: number;
	taxableAmountInr: number;
	gstRatePercent: number;
	cgstAmountInr: number;
	sgstAmountInr: number;
	igstAmountInr: number;
	totalPayableInr: number;
	isInterstate: boolean;
	sacCode: string;
}

export interface CaSubscriptionRecord {
	subscriptionId: string;
	caUserId: string;
	caPartnerId?: string | null;
	tierKey: CaTierKey;
	billingCycle: BillingCycle;
	status: "ACTIVE" | "PAUSED" | "EXPIRED" | "CANCELLED";
	supplierStateCode: string;
	clientStateCode: string;
	baseAmountInr: number;
	cgstAmountInr: number;
	sgstAmountInr: number;
	igstAmountInr: number;
	totalPayableInr: number;
	sacCode: string;
	startDate: string;
	currentPeriodEnd: string;
	nextBillingDate: string;
	preDebitNoticeDate: string; // 24 hours prior to next billing date
	autoRenew: boolean;
}

function toSubscriptionRecord(row: CaSaasSubscription): CaSubscriptionRecord {
	return {
		subscriptionId: row.subscriptionId,
		caUserId: row.caUserId,
		caPartnerId: row.caPartnerId,
		tierKey: row.tierKey,
		billingCycle: row.billingCycle,
		status: row.status,
		supplierStateCode: row.supplierStateCode,
		clientStateCode: row.clientStateCode,
		baseAmountInr: Number(row.baseAmountInr),
		cgstAmountInr: Number(row.cgstAmountInr),
		sgstAmountInr: Number(row.sgstAmountInr),
		igstAmountInr: Number(row.igstAmountInr),
		totalPayableInr: Number(row.totalPayableInr),
		sacCode: row.sacCode,
		startDate: row.startDate.toISOString(),
		currentPeriodEnd: row.currentPeriodEnd.toISOString(),
		nextBillingDate: row.nextBillingDate.toISOString(),
		preDebitNoticeDate: row.preDebitNoticeDate.toISOString(),
		autoRenew: row.autoRenew,
	};
}

export class CaSaasSubscriptionService {
	private static instance: CaSaasSubscriptionService;
	static readonly SAC_CODE = "998315"; // Hosting and IT infrastructure provisioning
	static readonly GST_RATE = 0.18;

	private static readonly TIERS: Record<CaTierKey, CaSubscriptionTier> = {
		CA_STARTER: {
			key: "CA_STARTER",
			name: "CA Practice Starter",
			monthlyBasePriceInr: 1499,
			annualBasePriceInr: 14390, // ~20% discount
			maxClients: 25,
			maxTeamSeats: 2,
			features: [
				"Up to 25 Active Tax Clients",
				"Section 111A/112A Capital Gains Engine",
				"Grandfathering u/s 55(2)(ac) Automation",
				"Direct ITR-2 & ITR-3 JSON Generation",
				"Email Support",
			],
			recommended: false,
		},
		CA_PROFESSIONAL: {
			key: "CA_PROFESSIONAL",
			name: "CA Practice Professional",
			monthlyBasePriceInr: 3499,
			annualBasePriceInr: 33590,
			maxClients: 100,
			maxTeamSeats: 8,
			features: [
				"Up to 100 Active Tax Clients",
				"Multi-Broker CAS & PDF Auto-Parser",
				"Advance Tax Quarterly Projection Simulator",
				"AIS / Form 26AS Discrepancy Sentinel",
				"Tax Loss Harvesting Advisory Simulator",
				"Dedicated Relationship Manager",
			],
			recommended: true,
		},
		CA_ENTERPRISE: {
			key: "CA_ENTERPRISE",
			name: "CA Firm Enterprise Cockpit",
			monthlyBasePriceInr: 7999,
			annualBasePriceInr: 76790,
			maxClients: 999999, // Unlimited
			maxTeamSeats: 25,
			features: [
				"Unlimited Tax & Audit Clients",
				"Multi-Seat CA Partner & Article Clerk Roles",
				"Finvu Account Aggregator 1-Click Pull",
				"Firm White-Label Branding on Reports",
				"REST API Access & Webhook Integrations",
				"Priority 24/7 SLA Support",
			],
			recommended: false,
		},
	};

	static getInstance(): CaSaasSubscriptionService {
		if (!CaSaasSubscriptionService.instance) {
			CaSaasSubscriptionService.instance = new CaSaasSubscriptionService();
		}
		return CaSaasSubscriptionService.instance;
	}

	/**
	 * Returns list of all available B2B subscription tiers.
	 */
	getAvailableTiers(): CaSubscriptionTier[] {
		return Object.values(CaSaasSubscriptionService.TIERS);
	}

	/**
	 * Calculates upfront transparent tax invoice breakdown (anti-drip pricing compliant).
	 */
	calculateInvoice(params: {
		tierKey: CaTierKey;
		billingCycle: BillingCycle;
		supplierStateCode?: string; // Default Maharashtra (27)
		clientStateCode?: string;
	}): CaTaxInvoiceCalculation {
		const tier = CaSaasSubscriptionService.TIERS[params.tierKey];
		if (!tier) {
			throw new Error(`Invalid subscription tier: ${params.tierKey}`);
		}

		const baseAmount =
			params.billingCycle === "ANNUAL"
				? tier.annualBasePriceInr
				: tier.monthlyBasePriceInr;

		const discount = 0; // Transparent base rate
		const taxableAmount = baseAmount - discount;

		const supplierState = params.supplierStateCode || "27"; // Maharashtra
		const clientState = params.clientStateCode || "27";
		const isInterstate = supplierState !== clientState;

		let cgst = 0;
		let sgst = 0;
		let igst = 0;

		if (isInterstate) {
			igst = Number(
				(taxableAmount * CaSaasSubscriptionService.GST_RATE).toFixed(2),
			);
		} else {
			cgst = Number(
				((taxableAmount * CaSaasSubscriptionService.GST_RATE) / 2).toFixed(2),
			);
			sgst = Number(
				((taxableAmount * CaSaasSubscriptionService.GST_RATE) / 2).toFixed(2),
			);
		}

		const totalPayable = Number((taxableAmount + cgst + sgst + igst).toFixed(2));

		return {
			tierKey: params.tierKey,
			billingCycle: params.billingCycle,
			baseAmountInr: baseAmount,
			discountInr: discount,
			taxableAmountInr: taxableAmount,
			gstRatePercent: 18,
			cgstAmountInr: cgst,
			sgstAmountInr: sgst,
			igstAmountInr: igst,
			totalPayableInr: totalPayable,
			isInterstate,
			sacCode: CaSaasSubscriptionService.SAC_CODE,
		};
	}

	/**
	 * Persists a new or upgraded CA Practice SaaS subscription in PostgreSQL.
	 *
	 * Purpose: Provide durable, idempotent subscription activation with GST breakup
	 *   and RBI 24-hour pre-debit schedule.
	 * Inputs: `{ caUserId, caPartnerId, tierKey, billingCycle, supplierStateCode, clientStateCode, idempotencyKey }`
	 * Outputs: `{ subscription, invoice, replayed }`
	 * Edge cases: Replays existing row on duplicate idempotencyKey; cancels prior ACTIVE rows atomically.
	 */
	async createOrUpgradeSubscription(params: {
		caUserId: string;
		caPartnerId?: string;
		tierKey: CaTierKey;
		billingCycle: BillingCycle;
		supplierStateCode?: string;
		clientStateCode?: string;
		idempotencyKey?: string;
	}): Promise<{
		subscription: CaSubscriptionRecord;
		invoice: CaTaxInvoiceCalculation;
		replayed: boolean;
	}> {
		const supplierStateCode = params.supplierStateCode || "27";
		const clientStateCode = params.clientStateCode || "27";
		const invoice = this.calculateInvoice({
			tierKey: params.tierKey,
			billingCycle: params.billingCycle,
			supplierStateCode,
			clientStateCode,
		});

		if (params.idempotencyKey) {
			const [existing] = await db
				.select()
				.from(caSaasSubscriptions)
				.where(eq(caSaasSubscriptions.idempotencyKey, params.idempotencyKey))
				.limit(1);
			if (existing) {
				return {
					subscription: toSubscriptionRecord(existing),
					invoice,
					replayed: true,
				};
			}
		}

		const subId = `SUB_CA_${nanoid(10).toUpperCase()}`;
		const now = new Date();
		const periodDays = params.billingCycle === "ANNUAL" ? 365 : 30;
		const periodEnd = new Date(
			now.getTime() + periodDays * 24 * 60 * 60 * 1000,
		);
		const preDebitNotice = new Date(periodEnd.getTime() - 24 * 60 * 60 * 1000);

		const created = await db.transaction(async (tx) => {
			await tx
				.update(caSaasSubscriptions)
				.set({ status: "CANCELLED", updatedAt: now })
				.where(
					and(
						eq(caSaasSubscriptions.caUserId, params.caUserId),
						eq(caSaasSubscriptions.status, "ACTIVE"),
					),
				);

			const [inserted] = await tx
				.insert(caSaasSubscriptions)
				.values({
					subscriptionId: subId,
					caUserId: params.caUserId,
					caPartnerId: params.caPartnerId || null,
					tierKey: params.tierKey,
					billingCycle: params.billingCycle,
					status: "ACTIVE",
					supplierStateCode,
					clientStateCode,
					baseAmountInr: invoice.baseAmountInr.toFixed(2),
					cgstAmountInr: invoice.cgstAmountInr.toFixed(2),
					sgstAmountInr: invoice.sgstAmountInr.toFixed(2),
					igstAmountInr: invoice.igstAmountInr.toFixed(2),
					totalPayableInr: invoice.totalPayableInr.toFixed(2),
					sacCode: invoice.sacCode,
					startDate: now,
					currentPeriodEnd: periodEnd,
					nextBillingDate: periodEnd,
					preDebitNoticeDate: preDebitNotice,
					autoRenew: true,
					idempotencyKey: params.idempotencyKey || null,
					source: "api",
				})
				.returning();

			return inserted;
		});

		logger.info("CA_SAAS_SUBSCRIPTION_ACTIVATED", {
			event: "CA_SAAS_SUBSCRIPTION_ACTIVATED",
			user_id: params.caUserId,
			subscription_id: subId,
			tier_key: params.tierKey,
			billing_cycle: params.billingCycle,
			status: "success",
		});

		return {
			subscription: toSubscriptionRecord(created),
			invoice,
			replayed: false,
		};
	}

	/**
	 * Retrieves the currently active subscription for a CA user from PostgreSQL.
	 *
	 * Purpose: Return durable subscription status across Cloud Run restarts/instances.
	 * Inputs: caUserId
	 * Outputs: CaSubscriptionRecord or null if none active
	 * Edge cases: Returns the most recently created ACTIVE subscription.
	 */
	async getActiveSubscription(
		caUserId: string,
	): Promise<CaSubscriptionRecord | null> {
		const [row] = await db
			.select()
			.from(caSaasSubscriptions)
			.where(
				and(
					eq(caSaasSubscriptions.caUserId, caUserId),
					eq(caSaasSubscriptions.status, "ACTIVE"),
				),
			)
			.orderBy(desc(caSaasSubscriptions.createdAt))
			.limit(1);

		return row ? toSubscriptionRecord(row) : null;
	}
}

export const caSaasSubscriptionService =
	CaSaasSubscriptionService.getInstance();
