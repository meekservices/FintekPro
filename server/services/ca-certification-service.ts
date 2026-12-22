import crypto from "crypto";
import { db } from "../db";
import { eq, desc, sql } from "drizzle-orm";
import { partners, users, caVerificationStatus } from "@shared/schema";
import { logger } from "../logger";

export interface Form15CBInput {
	caPartnerId: string;
	remitterUserId: string;
	remitterName: string;
	remitterPan: string;
	beneficiaryName: string;
	beneficiaryCountry: string;
	currency: string;
	amountForeignCurrency: number;
	exchangeRate: number;
	natureOfRemittance:
		| "ROYALTY"
		| "FTS"
		| "DIVIDEND"
		| "INTEREST"
		| "SOFTWARE"
		| "GIFT"
		| "EDUCATION"
		| "OTHER";
	dtaaApplicable: boolean;
	dtaaCountry?: string;
	dtaaArticle?: string;
	dtaaTaxRate?: number;
	domesticTaxRate?: number;
	domesticSurchargePercent?: number;
	grossUpSec195A?: boolean;
	beneficiaryHasPanOrRule37BC?: boolean;
	trcAvailable?: boolean;
	form10FAvailable?: boolean;
	mliPptChecked?: boolean;
	peInIndia: boolean;
	udin?: string;
}

export interface NetWorthCertificateInput {
	caPartnerId: string;
	userId: string;
	asOfDate: string;
	liquidAssets: {
		bankBalances: number;
		mutualFunds: number;
		listedEquities: number;
		fixedDeposits: number;
		bondsAndDebentures: number;
	};
	illiquidAssets: {
		realEstate: number;
		goldAndJewellery: number;
		unlistedShares: number;
		vehiclesAndOther: number;
	};
	liabilities: {
		homeLoans: number;
		personalLoans: number;
		creditCardsAndOther: number;
	};
	purpose:
		| "VISA"
		| "LRS_REMITTANCE"
		| "BANK_GUARANTEE"
		| "DIRECTORSHIP"
		| "OTHER";
	udin?: string;
}

export interface UDINValidationResult {
	isValid: boolean;
	udin: string;
	membershipNumber?: string;
	year?: string;
	error?: string;
}

/**
 * Generates a deterministic certificate number using SHA-256 of canonical inputs.
 *
 * Purpose: Comply with FintekPro GCR v1.0 ("same input -> same output ALWAYS, zero Math.random()").
 * Inputs: prefix (e.g. "15CB" | "NWC"), year, canonicalPayload object
 * Outputs: Deterministic identifier string (e.g. "15CB-2026-A1B2C3D4")
 * Edge cases: Keys are sorted before JSON serialization for stability across call orders.
 */
export function generateDeterministicCertNumber(
	prefix: string,
	year: number | string,
	canonicalPayload: Record<string, unknown>,
): string {
	const sortedEntries = Object.entries(canonicalPayload)
		.sort(([a], [b]) => a.localeCompare(b))
		.reduce<Record<string, unknown>>((acc, [k, v]) => {
			acc[k] = v;
			return acc;
		}, {});
	const hash = crypto
		.createHash("sha256")
		.update(JSON.stringify(sortedEntries))
		.digest("hex")
		.slice(0, 8)
		.toUpperCase();
	return `${prefix}-${year}-${hash}`;
}

/**
 * Pure deterministic tax computation helper for Form 15CB (exported for unit tests).
 *
 * Purpose: Apply Section 90(2) beneficial rate, Section 206AA 20% floor,
 *   domestic surcharge + 4% H&E cess, and Section 195A gross-up formula.
 * Inputs: amountInr, rate/DTAA/206AA/195A parameters
 * Outputs: Full tax determination breakdown with formula_applied and compliance warnings
 * Edge cases: Caps gross-up rate strictly below 100% to avoid division by zero.
 */
export function computeForm15CBTax(params: {
	amountInr: number;
	dtaaApplicable: boolean;
	dtaaTaxRate?: number;
	domesticTaxRate?: number;
	domesticSurchargePercent?: number;
	grossUpSec195A?: boolean;
	beneficiaryHasPanOrRule37BC?: boolean;
	trcAvailable?: boolean;
	form10FAvailable?: boolean;
	mliPptChecked?: boolean;
}): {
	effectiveRatePercent: number;
	estimatedTdsInr: number;
	grossedUpAmountInr: number;
	rateBasis: "DTAA_INCLUSIVE" | "DOMESTIC_WITH_SURCHARGE_CESS" | "SEC_206AA_FLOOR";
	warnings: string[];
	formula_applied: string;
} {
	const warnings: string[] = [];
	const baseDomestic = params.domesticTaxRate ?? 20;
	const surchargePct = params.domesticSurchargePercent ?? 0;
	// Domestic rate attracts surcharge + 4% Health & Education Cess
	const domesticEffective = Number(
		(baseDomestic * (1 + surchargePct / 100) * 1.04).toFixed(4),
	);

	// Check DTAA treaty eligibility & documentation
	let useDtaa = params.dtaaApplicable && params.dtaaTaxRate !== undefined;
	if (useDtaa) {
		if (params.trcAvailable === false) {
			warnings.push(
				"TRC (Tax Residency Certificate) u/s 90(4) not confirmed — DTAA relief may be denied during assessment.",
			);
		}
		if (params.form10FAvailable === false) {
			warnings.push(
				"Form 10F u/s 90(5) not filed electronically — required along with TRC for DTAA claim.",
			);
		}
		if (params.mliPptChecked === false) {
			warnings.push(
				"MLI Principal Purpose Test (PPT) / LOB check pending — verify treaty shopping risk.",
			);
		}
	}

	let effectiveRatePercent = domesticEffective;
	let rateBasis: "DTAA_INCLUSIVE" | "DOMESTIC_WITH_SURCHARGE_CESS" | "SEC_206AA_FLOOR" =
		"DOMESTIC_WITH_SURCHARGE_CESS";

	if (useDtaa && params.dtaaTaxRate !== undefined) {
		// Per settled law, DTAA rates are inclusive of surcharge and H&E cess
		if (params.dtaaTaxRate <= domesticEffective) {
			effectiveRatePercent = params.dtaaTaxRate;
			rateBasis = "DTAA_INCLUSIVE";
		}
	} else if (params.beneficiaryHasPanOrRule37BC === false) {
		// Section 206AA: minimum 20% withholding if non-resident lacks PAN and Rule 37BC declaration
		if (effectiveRatePercent < 20) {
			effectiveRatePercent = 20;
			rateBasis = "SEC_206AA_FLOOR";
		}
		warnings.push(
			"Section 206AA triggered: Beneficiary lacks Indian PAN and Rule 37BC exemption declaration — 20% minimum withholding rate applied.",
		);
	}

	let estimatedTdsInr = 0;
	let grossedUpAmountInr = params.amountInr;
	let formula_applied = "";

	if (params.grossUpSec195A && effectiveRatePercent > 0 && effectiveRatePercent < 100) {
		// Section 195A gross-up: tax = amountInr * rate / (100 - rate)
		estimatedTdsInr = Math.round(
			(params.amountInr * effectiveRatePercent) / (100 - effectiveRatePercent),
		);
		grossedUpAmountInr = params.amountInr + estimatedTdsInr;
		formula_applied = `Sec 195A Gross-Up: TDS = round(${params.amountInr} * ${effectiveRatePercent} / (100 - ${effectiveRatePercent}))`;
	} else {
		estimatedTdsInr = Math.round(
			(params.amountInr * effectiveRatePercent) / 100,
		);
		formula_applied = `Standard Withholding: TDS = round(${params.amountInr} * ${effectiveRatePercent} / 100)`;
	}

	return {
		effectiveRatePercent,
		estimatedTdsInr,
		grossedUpAmountInr,
		rateBasis,
		warnings,
		formula_applied,
	};
}

function maskPanLocal(pan?: string | null): string {
	const clean = (pan || "").trim().toUpperCase();
	if (clean.length < 6) return "***";
	return `${clean.slice(0, 2)}XXXXX${clean.slice(-2)}`;
}

/**
 * Service to generate statutory CA certifications (Form 15CB, Net Worth certificates)
 * and validate ICAI UDIN (Unique Document Identification Number) records.
 */
export class CACertificationService {
	private readonly engineVersion = "CA_CERT_ENGINE_V2.0";

	/**
	 * Resolves a valid `users.id` for `ca_verification_status.ca_id` FK.
	 */
	private async resolveCaUserFk(caPartner: {
		id: string;
		userId?: string | null;
		contactEmail?: string | null;
	}): Promise<string> {
		if (caPartner.userId) return caPartner.userId;
		if (caPartner.contactEmail) {
			const [u] = await db
				.select({ id: users.id })
				.from(users)
				.where(
					sql`lower(${users.email}) = ${caPartner.contactEmail.trim().toLowerCase()}`,
				)
				.limit(1);
			if (u?.id) return u.id;
		}
		return caPartner.id;
	}

	/**
	 * Validates an ICAI UDIN according to ICAI gazette guidelines.
	 * Format: 18 characters alphanumeric:
	 * First 2 digits: Year (e.g., 24, 25, 26)
	 * Next 6 digits: ICAI Membership Number
	 * Next 10 chars: Alphanumeric unique identifier
	 *
	 * @param udin The 18-character UDIN string
	 * @param expectedMembership Optional membership number to match
	 */
	validateUDINFormat(
		udin: string,
		expectedMembership?: string,
	): UDINValidationResult {
		const cleanUdin = udin.trim().toUpperCase();

		if (cleanUdin.length !== 18) {
			return {
				isValid: false,
				udin: cleanUdin,
				error: "UDIN must be exactly 18 alphanumeric characters in length",
			};
		}

		const yearPart = cleanUdin.substring(0, 2);
		const membershipPart = cleanUdin.substring(2, 8);
		const hashPart = cleanUdin.substring(8);

		if (!/^\d{2}$/.test(yearPart)) {
			return {
				isValid: false,
				udin: cleanUdin,
				error:
					"First 2 characters of UDIN must be the 2-digit year (e.g., 25 or 26)",
			};
		}

		if (!/^\d{6}$/.test(membershipPart)) {
			return {
				isValid: false,
				udin: cleanUdin,
				error:
					"Characters 3 to 8 of UDIN must be the 6-digit ICAI membership number",
			};
		}

		if (!/^[A-Z0-9]{10}$/.test(hashPart)) {
			return {
				isValid: false,
				udin: cleanUdin,
				error: "Last 10 characters of UDIN must be alphanumeric",
			};
		}

		if (
			expectedMembership &&
			membershipPart !== expectedMembership.padStart(6, "0")
		) {
			return {
				isValid: false,
				udin: cleanUdin,
				year: yearPart,
				membershipNumber: membershipPart,
				error: `UDIN membership (${membershipPart}) does not match CA record (${expectedMembership})`,
			};
		}

		return {
			isValid: true,
			udin: cleanUdin,
			year: yearPart,
			membershipNumber: membershipPart,
		};
	}

	/**
	 * Prepares and persists a deterministic Form 15CB certification draft for foreign remittances.
	 *
	 * Purpose: Produce auditable § 195 / DTAA / § 195A / § 206AA withholding determination
	 *   with deterministic certificate numbering and DB persistence.
	 * Inputs: Form15CBInput
	 * Outputs: Structured Form 15CB draft with explainability and compliance checklist
	 * Edge cases: Flags missing TRC, Form 10F, MLI PPT, or Rule 37BC declaration.
	 */
	async draftForm15CB(input: Form15CBInput) {
		const [caPartner] = await db
			.select()
			.from(partners)
			.where(eq(partners.id, input.caPartnerId))
			.limit(1);

		if (!caPartner) {
			throw new Error("CA Partner record not found");
		}

		const amountInr = Math.round(
			input.amountForeignCurrency * input.exchangeRate,
		);
		const taxCalc = computeForm15CBTax({
			amountInr,
			dtaaApplicable: input.dtaaApplicable,
			dtaaTaxRate: input.dtaaTaxRate,
			domesticTaxRate: input.domesticTaxRate,
			domesticSurchargePercent: input.domesticSurchargePercent,
			grossUpSec195A: input.grossUpSec195A,
			beneficiaryHasPanOrRule37BC: input.beneficiaryHasPanOrRule37BC,
			trcAvailable: input.trcAvailable,
			form10FAvailable: input.form10FAvailable,
			mliPptChecked: input.mliPptChecked,
		});

		const currentYear = new Date().getFullYear();
		const certNo = generateDeterministicCertNumber("15CB", currentYear, {
			caPartnerId: input.caPartnerId,
			remitterPan: input.remitterPan.trim().toUpperCase(),
			beneficiaryName: input.beneficiaryName.trim().toUpperCase(),
			beneficiaryCountry: input.beneficiaryCountry.trim().toUpperCase(),
			currency: input.currency.trim().toUpperCase(),
			amountForeignCurrency: input.amountForeignCurrency,
			exchangeRate: input.exchangeRate,
			natureOfRemittance: input.natureOfRemittance,
			dtaaApplicable: input.dtaaApplicable,
			grossUpSec195A: Boolean(input.grossUpSec195A),
		});

		const udinValid = input.udin
			? this.validateUDINFormat(
					input.udin,
					caPartner.icaiMembershipNumber || undefined,
				).isValid
			: false;

		let persistedId: string | null = null;
		try {
			const caUserFk = await this.resolveCaUserFk(caPartner);
			const [saved] = await db
				.insert(caVerificationStatus)
				.values({
					userId: input.remitterUserId,
					caId: caUserFk,
					verificationType: "form_15cb",
					status: udinValid ? "verified" : "pending",
					certificateNumber: certNo,
					issueDate: new Date().toISOString().split("T")[0],
					verifiedIncome: amountInr.toString(),
					financialYear: `${currentYear - 1}-${currentYear.toString().slice(-2)}`,
					udin: input.udin || null,
					udinVerified: udinValid,
					udinVerifiedAt: udinValid ? new Date() : null,
					notes: `Form 15CB draft (${input.natureOfRemittance}) to ${input.beneficiaryCountry}. TDS: ₹${taxCalc.estimatedTdsInr.toLocaleString("en-IN")} (${taxCalc.effectiveRatePercent}%).`,
				})
				.returning({ id: caVerificationStatus.id });
			persistedId = saved?.id || null;
		} catch (persistErr) {
			logger.warn("FORM_15CB_PERSIST_SKIPPED", {
				event: "FORM_15CB_PERSIST_SKIPPED",
				user_id: input.caPartnerId,
				cert_no: certNo,
				error:
					persistErr instanceof Error ? persistErr.message : String(persistErr),
			});
		}

		const nowIso = new Date().toISOString();
		return {
			certificateId: persistedId,
			certificateNumber: certNo,
			formType: "Form 15CB",
			engineVersion: this.engineVersion,
			engine_version: this.engineVersion,
			generatedAt: nowIso,
			calculation_timestamp: nowIso,
			caDetails: {
				partnerId: caPartner.id,
				firmName: caPartner.caFirmName || caPartner.companyName,
				name: caPartner.companyName,
				icaiNumber: caPartner.icaiMembershipNumber,
				membershipType: caPartner.icaiMembershipType,
			},
			remitter: {
				name: input.remitterName,
				pan: maskPanLocal(input.remitterPan),
			},
			beneficiary: {
				name: input.beneficiaryName,
				country: input.beneficiaryCountry,
			},
			remittance: {
				currency: input.currency,
				amountForeignCurrency: input.amountForeignCurrency,
				exchangeRate: input.exchangeRate,
				amountInr,
				grossedUpAmountInr: taxCalc.grossedUpAmountInr,
				natureOfRemittance: input.natureOfRemittance,
			},
			taxDetermination: {
				dtaaApplicable: input.dtaaApplicable,
				dtaaCountry: input.dtaaCountry,
				dtaaArticle: input.dtaaArticle,
				applicableTaxRatePercent: taxCalc.effectiveRatePercent,
				estimatedTdsInr: taxCalc.estimatedTdsInr,
				grossUpSec195A: Boolean(input.grossUpSec195A),
				rateBasis: taxCalc.rateBasis,
				peInIndia: input.peInIndia,
				statutoryClause: input.dtaaApplicable
					? `Beneficial rate claimed u/s 90(2) per Article ${input.dtaaArticle || "N/A"} of India-${input.dtaaCountry || "Foreign"} DTAA`
					: "Tax withheld under domestic provisions of Section 195 of the Income-tax Act, 1961 (incl. surcharge & 4% cess)",
				complianceWarnings: taxCalc.warnings,
			},
			documentationChecklist: {
				trcAvailable: input.trcAvailable ?? null,
				form10FAvailable: input.form10FAvailable ?? null,
				mliPptChecked: input.mliPptChecked ?? null,
				beneficiaryHasPanOrRule37BC: input.beneficiaryHasPanOrRule37BC ?? null,
			},
			inputs_used: {
				...input,
				remitterPan: maskPanLocal(input.remitterPan),
			},
			formula_applied: taxCalc.formula_applied,
			udin: input.udin || "PENDING_CA_GENERATION",
			udinStatus: udinValid,
		};
	}

	/**
	 * Generates a deterministic certified Net Worth Certificate and persists it in ca_verification_status.
	 *
	 * @param input Net Worth Certificate parameters
	 */
	async generateNetWorthCertificate(input: NetWorthCertificateInput) {
		const [caPartner] = await db
			.select()
			.from(partners)
			.where(eq(partners.id, input.caPartnerId))
			.limit(1);

		if (!caPartner) {
			throw new Error("CA Partner not found");
		}

		const totalLiquid =
			input.liquidAssets.bankBalances +
			input.liquidAssets.mutualFunds +
			input.liquidAssets.listedEquities +
			input.liquidAssets.fixedDeposits +
			input.liquidAssets.bondsAndDebentures;

		const totalIlliquid =
			input.illiquidAssets.realEstate +
			input.illiquidAssets.goldAndJewellery +
			input.illiquidAssets.unlistedShares +
			input.illiquidAssets.vehiclesAndOther;

		const totalAssets = totalLiquid + totalIlliquid;

		const totalLiabilities =
			input.liabilities.homeLoans +
			input.liabilities.personalLoans +
			input.liabilities.creditCardsAndOther;

		const certifiedNetWorth = totalAssets - totalLiabilities;
		const currentYear = new Date().getFullYear();
		const certNo = generateDeterministicCertNumber("NWC", currentYear, {
			caPartnerId: input.caPartnerId,
			userId: input.userId,
			asOfDate: input.asOfDate,
			purpose: input.purpose,
			certifiedNetWorth,
			totalAssets,
			totalLiabilities,
		});

		const caUserFk = await this.resolveCaUserFk(caPartner);
		const udinValid = input.udin
			? this.validateUDINFormat(
					input.udin,
					caPartner.icaiMembershipNumber || undefined,
				).isValid
			: false;

		const [createdVerification] = await db
			.insert(caVerificationStatus)
			.values({
				userId: input.userId,
				caId: caUserFk,
				verificationType: "networth_certificate",
				status: "verified",
				certificateNumber: certNo,
				issueDate: new Date().toISOString().split("T")[0],
				verifiedNetworth: certifiedNetWorth.toString(),
				financialYear: `${currentYear - 1}-${currentYear.toString().slice(-2)}`,
				udin: input.udin,
				udinVerified: udinValid,
				udinVerifiedAt: udinValid ? new Date() : null,
				notes: `Net Worth certificate generated for ${input.purpose}. Certified Net Worth: ₹${certifiedNetWorth.toLocaleString("en-IN")}`,
			})
			.returning();

		return {
			success: true,
			certificate: {
				certificateId: createdVerification.id,
				certificateNumber: certNo,
				asOfDate: input.asOfDate,
				purpose: input.purpose,
				ca: {
					name: caPartner.companyName,
					firmName: caPartner.caFirmName,
					icaiNumber: caPartner.icaiMembershipNumber,
					membershipType: caPartner.icaiMembershipType,
				},
				summary: {
					totalLiquidAssets: totalLiquid,
					totalIlliquidAssets: totalIlliquid,
					totalGrossAssets: totalAssets,
					totalLiabilities,
					certifiedNetWorth,
				},
				breakdown: {
					liquid: input.liquidAssets,
					illiquid: input.illiquidAssets,
					liabilities: input.liabilities,
				},
				udin: input.udin,
				udinStatus: createdVerification.udinVerified ? "VERIFIED" : "UNVERIFIED",
			},
			meta: {
				engineVersion: this.engineVersion,
				issuedAt: new Date().toISOString(),
			},
		};
	}

	/**
	 * Lists certification history issued by a CA partner.
	 *
	 * @param caPartnerId CA Partner ID
	 */
	async getCertificationHistory(caPartnerId: string) {
		const [caPartner] = await db
			.select({
				id: partners.id,
				userId: partners.userId,
				contactEmail: partners.contactEmail,
			})
			.from(partners)
			.where(eq(partners.id, caPartnerId))
			.limit(1);

		const caLookupId = caPartner
			? await this.resolveCaUserFk(caPartner)
			: caPartnerId;

		const history = await db
			.select()
			.from(caVerificationStatus)
			.where(eq(caVerificationStatus.caId, caLookupId))
			.orderBy(desc(caVerificationStatus.createdAt));

		return history;
	}
}

export const caCertificationService = new CACertificationService();
