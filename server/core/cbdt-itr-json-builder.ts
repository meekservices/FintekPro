/**
 * @file cbdt-itr-json-builder.ts
 * @description Deterministic CBDT schema-aligned ITR-1 through ITR-7 JSON builder.
 * Includes full schedule scaffolds (S, HP, CG Table F 5-period, 112A, OS, VI-A, AL, FA, TDS1/2, TCS, IT),
 * BankAccountDtls, signatory capacity (Self / Representative), and SHA-256 Digest.
 *
 * Strictly pure — zero DB calls, zero network calls, zero randomness.
 * Compliant with FintekPro GCR v1.0.
 */

import { createHash } from "crypto";

export const CBDT_ITR_JSON_BUILDER_VERSION = "CBDT_ITR_JSON_V1.0";

export type SupportedItrFormCode =
	| "ITR-1"
	| "ITR-2"
	| "ITR-3"
	| "ITR-4"
	| "ITR-5"
	| "ITR-6"
	| "ITR-7";

export interface CbdtItrJsonInput {
	pan: string;
	assessmentYear: string;
	itrForm: SupportedItrFormCode | string;
	name?: string;
	city?: string;
	filingDate?: string;
	filingSection?: string;
	taxRegime?: "new" | "old";
	residentialStatus?: string;
	form10IEAAckNo?: string;
	form10IEADate?: string;
	seventhProviso139?: boolean;
	signatoryCapacity?: "Self" | "Representative";
	signatoryName?: string;
	signatoryPan?: string;
	data?: Record<string, any>;
}

export interface CbdtItrJsonOutput {
	payload: Record<string, unknown>;
	fileName: string;
	digest: string;
	engine_version: string;
	calculation_timestamp: string;
}

function n(v: unknown): number {
	const parsed = Number(v ?? 0);
	return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

/**
 * Generates a deterministic CBDT-aligned JSON return payload for ITR-1 through ITR-7.
 *
 * Purpose: Replace legacy skeletal JSON export with structured schedules, clean CreationInfo,
 *          signatory capacity metadata, and deterministic SHA-256 Digest.
 * Inputs: CbdtItrJsonInput.
 * Outputs: CbdtItrJsonOutput containing payload, fileName, SHA-256 digest, and engine metadata.
 * Edge cases: Normalizes form name & omits undefined optional schedules cleanly.
 */
export function buildCbdtItrJson(input: CbdtItrJsonInput): CbdtItrJsonOutput {
	const formCode = String(input.itrForm || "ITR-1").toUpperCase().replace(/[^A-Z0-9-]/g, "");
	const ayShort = String(input.assessmentYear || "2026-27").split("-")[0];
	const cleanPan = String(input.pan || "").toUpperCase();
	const d = input.data || {};
	const creationDate = input.filingDate || new Date().toISOString().slice(0, 10);

	const grossSalary = n(d.salaryDetails?.grossSalary ?? d.grossSalary);
	const stdDed = n(
		d.salaryDetails?.standardDeduction ?? (grossSalary > 0 ? (input.taxRegime === "old" ? 50000 : 75000) : 0),
	);
	const netSalary = Math.max(0, grossSalary - stdDed);
	const hpIncome = n(d.housePropertyIncome ?? d.housePropertyDetails?.netIncome);
	const businessIncome = n(d.businessIncome ?? d.businessDetails?.netProfit);
	const stcg = n(d.capitalGainsDetails?.shortTermGains ?? d.stcg);
	const ltcg = n(d.capitalGainsDetails?.longTermGains ?? d.ltcg);
	const ltcg112A = n(d.capitalGainsDetails?.ltcg112A ?? ltcg);
	const interestInc = n(d.otherIncomeDetails?.interestIncome);
	const dividendInc = n(d.otherIncomeDetails?.dividendIncome);
	const otherInc = n(d.otherIncome ?? d.otherIncomeDetails?.otherIncome) + interestInc + dividendInc;
	const gti = n(d.grossTotalIncome) || netSalary + hpIncome + businessIncome + stcg + ltcg + otherInc;
	const totalDed = n(d.totalDeductions);
	const taxableIncome = Math.max(0, n(d.taxableIncome) || gti - totalDed);
	const taxPayable = n(d.taxPayable);
	const refundDue = n(d.refundDue);

	const schedule112ARows: Array<Record<string, unknown>> = Array.isArray(d.schedule112ARows)
		? d.schedule112ARows.map((r: any, idx: number) => ({
				SlNo: idx + 1,
				ISINCode: String(r.isin || "NA"),
				ShareName: String(r.name || "Listed Equity"),
				NumSharesUnits: n(r.qty),
				SalePricePerShare: n(r.salePrice),
				FullValueConsd: n(r.saleValue),
				CostAcqWithoutIndx: n(r.costOfAcquisition),
				FMVAsOn31Jan2018: n(r.fmvJan2018),
				LongTermCapGain: n(r.gainLoss),
			}))
		: [];

	const scheduleCGTableF = {
		Upto15Of6: { STCG111A: n(d.cgQuarterly?.jun15?.stcg), LTCG112A: n(d.cgQuarterly?.jun15?.ltcg) },
		Upto15Of9: { STCG111A: n(d.cgQuarterly?.sep15?.stcg), LTCG112A: n(d.cgQuarterly?.sep15?.ltcg) },
		Upto15Of12: { STCG111A: n(d.cgQuarterly?.dec15?.stcg), LTCG112A: n(d.cgQuarterly?.dec15?.ltcg) },
		Upto15Of3: { STCG111A: n(d.cgQuarterly?.mar15?.stcg), LTCG112A: n(d.cgQuarterly?.mar15?.ltcg) },
		Upto31Of3: { STCG111A: n(d.cgQuarterly?.mar31?.stcg), LTCG112A: n(d.cgQuarterly?.mar31?.ltcg) },
	};

	const bankDetailsList = Array.isArray(d.bankAccounts) && d.bankAccounts.length > 0
		? d.bankAccounts
		: d.bankDetails?.ifscCode
			? [d.bankDetails]
			: [];

	const coreBody: Record<string, unknown> = {
		CreationInfo: {
			SWVersionNo: "2.0",
			SWCreatedBy: "SW90000001",
			JSONCreatedBy: "SW90000001",
			JSONCreationDate: creationDate,
			IntermediaryCity: input.city || "Mumbai",
			SoftwareVendor: "FintekPro Digital Platform",
			EngineVersion: CBDT_ITR_JSON_BUILDER_VERSION,
		},
		Form_ITR: {
			FormName: formCode,
			Description: `Income Tax Return - ${formCode}`,
			AssessmentYear: ayShort,
			SchemaVer: "Ver1.0",
			FormVer: "Ver1.0",
		},
		PersonalInfo: {
			AssesseeName: {
				FirstName: input.name || d.name || "",
				PAN: cleanPan,
			},
			PAN: cleanPan,
			AssessmentYear: input.assessmentYear,
			ResidentialStatus:
				(input.residentialStatus || d.residentialStatus) === "nri"
					? "NRI"
					: (input.residentialStatus || d.residentialStatus) === "rnor"
						? "RNOR"
						: "RES",
		},
		FilingStatus: {
			ReturnFileSec: input.filingSection || d.filingSection || "139(1)",
			OptOutNewTaxRegime: (input.taxRegime || d.taxRegime) === "old" ? "Y" : "N",
			SeventhProviso139: input.seventhProviso139 ? "Y" : "N",
			...(input.form10IEAAckNo
				? {
						Form10IEADetails: {
							AckNo: input.form10IEAAckNo,
							FilingDate: input.form10IEADate || creationDate,
						},
					}
				: {}),
		},
		ScheduleS: {
			GrossSalary: grossSalary,
			DeductionUs16: { StandardDeduction: stdDed },
			TotIncUnderHeadSalaries: netSalary,
		},
		ScheduleHP: {
			TotalIncomeChargeableUnHP: hpIncome,
		},
		ScheduleCG: {
			ShortTermCapGainFor23: { TotalSTCG: stcg },
			LongTermCapGain23: { TotalLTCG: ltcg, LTCG112A: ltcg112A },
			AccruOrRecOfCG: scheduleCGTableF,
		},
		Schedule112A: {
			Schedule112ADtls: schedule112ARows,
			TotalLTCG112A: ltcg112A,
		},
		ScheduleOS: {
			IntrstFrmSavingBank: n(d.otherIncomeDetails?.savingsInterest),
			IntrstFrmTermDeposit: n(d.otherIncomeDetails?.fdInterest),
			DividendGross: dividendInc,
			TotalIncFromOS: otherInc,
		},
		ScheduleVIA: {
			DeductUndChapVIA: {
				Section80C: n(d.deductionDetails?.section80C),
				Section80CCD1B: n(d.deductionDetails?.section80CCD1B),
				Section80CCD2: n(d.deductionDetails?.section80CCD2),
				Section80D: n(d.deductionDetails?.section80D),
				Section80E: n(d.deductionDetails?.section80E),
				Section80G: n(d.deductionDetails?.section80G),
				Section80TTA: n(d.deductionDetails?.section80TTA),
				Section80TTB: n(d.deductionDetails?.section80TTB),
				TotalChapVIADeductions: totalDed,
			},
		},
		ScheduleAL: {
			ImmovableDetails: d.scheduleAL?.immovable || [],
			MovableAsset: d.scheduleAL?.movable || {},
			LiabilityInRelatAssets: n(d.scheduleAL?.liabilities),
		},
		ScheduleFA: {
			DetailsForiegnCustodialAcc: d.scheduleFA?.tableA2 || [],
			DetailsForiegnEquityDebtInterest: d.scheduleFA?.tableA3 || [],
		},
		ScheduleTDS1: { TDSonSalaries: d.tds1Entries || [] },
		ScheduleTDS2: { TDSOthThanSalaryDtls: d.tds2Entries || [] },
		ScheduleTCS: { TCS: d.tcsEntries || [] },
		ScheduleIT: { TaxPayment: d.challanEntries || [] },
		...(formCode === "ITR-3" || formCode === "ITR-4" || businessIncome > 0
			? {
					ScheduleBP: {
						NetProfitOrLossFromSpeculative: n(d.foIncome?.isSpeculative ? d.foIncome?.intradayGains : 0),
						NetProfitOrLossFromNonSpeculative:
							businessIncome +
							n(d.foIncome?.futuresGains) +
							n(d.foIncome?.optionsGains) +
							n(d.foIncome?.isSpeculative ? 0 : d.foIncome?.intradayGains),
						TotalDepreciation: n(d.profitLoss?.depreciation),
						PresumptiveIncome:
							n(d.businessDetails?.presumptiveIncome44AD) +
							n(d.businessDetails?.presumptiveIncome44ADA) +
							n(d.businessDetails?.presumptiveIncome44AE),
					},
					...(d.businessDetails?.isPresumptive
						? {
								Schedule44AD:
									d.businessDetails?.businessType === "business"
										? {
												GrossTurnover: n(d.businessDetails?.grossTurnover),
												DigitalReceiptsPercent: n(d.businessDetails?.digitalReceiptsPercent ?? 100),
												PresumptiveIncome: n(d.businessDetails?.presumptiveIncome44AD),
											}
										: undefined,
								Schedule44ADA:
									d.businessDetails?.businessType === "profession"
										? {
												GrossReceipts: n(d.businessDetails?.grossReceipts),
												PresumptiveIncome: n(d.businessDetails?.presumptiveIncome44ADA),
											}
										: undefined,
								Schedule44AE:
									d.businessDetails?.businessType === "transport"
										? {
												VehicleCount: n(d.businessDetails?.vehicleCount),
												PresumptiveIncome: n(d.businessDetails?.presumptiveIncome44AE),
											}
										: undefined,
							}
						: {}),
					...(d.balanceSheet
						? {
								PartA_BS: {
									FixedAssets: n(d.balanceSheet.fixedAssets),
									Investments: n(d.balanceSheet.investments),
									CurrentAssets: n(d.balanceSheet.currentAssets),
									Capital: n(d.balanceSheet.capital),
									ReservesAndSurplus: n(d.balanceSheet.reservesAndSurplus),
									SecuredLoans: n(d.balanceSheet.securedLoans),
									UnsecuredLoans: n(d.balanceSheet.unsecuredLoans),
									CurrentLiabilities: n(d.balanceSheet.currentLiabilities),
								},
							}
						: {}),
					...(d.profitLoss
						? {
								PartA_PL: {
									GrossRevenue: n(d.profitLoss.grossRevenue),
									OtherOperatingIncome: n(d.profitLoss.otherOperatingIncome),
									DirectExpenses: n(d.profitLoss.purchasesAndDirectExpenses),
									EmployeeExpenses: n(d.profitLoss.employeeBenefitExpenses),
									Depreciation: n(d.profitLoss.depreciation),
									OtherExpenses: n(d.profitLoss.otherExpenses),
									NetProfit: businessIncome,
								},
							}
						: {}),
					...(Array.isArray(d.depreciationEntries) && d.depreciationEntries.length > 0
						? { ScheduleDEP: { AssetBlocks: d.depreciationEntries } }
						: {}),
					...(d.gstin || (Array.isArray(d.gstEntries) && d.gstEntries.length > 0)
						? {
								ScheduleGST: Array.isArray(d.gstEntries) && d.gstEntries.length > 0
									? d.gstEntries.map((g: any) => ({
											GSTIN: String(g.gstin || "").toUpperCase(),
											State: String(g.state || ""),
											AnnualValueOfOutwardSupplies: n(g.gstReturnTurnover),
											AisGstTurnover: n(g.aisGstTurnover),
										}))
									: {
											GSTIN: String(d.gstin),
											AnnualValueOfOutwardSupplies: n(
												d.profitLoss?.grossRevenue || d.businessDetails?.grossTurnover,
											),
										},
							}
						: {}),
					...(Array.isArray(d.consolidatedBusinesses) && d.consolidatedBusinesses.length > 0
						? { ConsolidatedBusinesses: d.consolidatedBusinesses }
						: {}),
					...(d.scheduleQD
						? {
								ScheduleQD: {
									TradingConcern: Array.isArray(d.scheduleQD.trading)
										? d.scheduleQD.trading.slice(0, 20)
										: [],
									ManufacturingRawMaterial: Array.isArray(d.scheduleQD.rawMaterials)
										? d.scheduleQD.rawMaterials.slice(0, 20)
										: [],
									ManufacturingFinishedGoods: Array.isArray(d.scheduleQD.finishedGoods)
										? d.scheduleQD.finishedGoods.slice(0, 20)
										: [],
								},
							}
						: {}),
				}
			: {}),
		...(Array.isArray(d.vdaEntries) && d.vdaEntries.length > 0
			? {
					ScheduleVDA: {
						IncomeFromVDADtls: d.vdaEntries.map((v: any) => {
							const cost = n(v.costOfAcquisition);
							const cons = n(v.saleConsideration);
							return {
								DateOfAcq: String(v.acquisitionDate || ""),
								DateOfTransfer: String(v.transferDate || ""),
								HeadOfIncome: "CG_OR_BP",
								CostOfAcq: cost,
								Consideration: cons,
								IncomeFromTransferVDA: Math.max(0, cons - cost),
							};
						}),
					},
				}
			: {}),
		PartB_TI: {
			Salaries: netSalary,
			IncomeFromHP: hpIncome,
			ProfBusGain: { TotProfBusGain: businessIncome },
			CapGain: { ShortTerm: stcg, LongTerm: ltcg, TotalCapGains: stcg + ltcg },
			IncFromOS: otherInc,
			GrossTotIncome: gti,
			TotalChapVIADeductions: totalDed,
			TotalIncome: taxableIncome,
		},
		PartB_TTI: {
			TotalIncome: taxableIncome,
			TaxPayableOnTotInc: taxPayable,
			RefundDue: refundDue,
		},
		Refund: {
			RefundDue: refundDue,
			BankAccountDtls: bankDetailsList.map((b: any) => ({
				IFSCCode: String(b.ifscCode || ""),
				BankName: String(b.bankName || ""),
				BankAccountNo: String(b.accountNumber || ""),
				AccountType: String(b.accountType || "SB"),
				UseForRefund: b.isPrimary === false ? "false" : "true",
			})),
		},
		Verification: {
			Declaration: {
				AssesseeVerName: input.signatoryName || input.name || d.name || cleanPan,
				AssesseeVerPAN: input.signatoryPan || cleanPan,
			},
			Capacity: input.signatoryCapacity || "Self",
			Place: input.city || d.city || "Mumbai",
			Date: creationDate,
		},
	};

	const canonicalString = JSON.stringify(coreBody);
	const digest = createHash("sha256").update(canonicalString).digest("hex");

	const payload = {
		ITR: {
			[formCode]: {
				...coreBody,
				Digest: digest,
			},
		},
	};

	return {
		payload,
		fileName: `${formCode}_${cleanPan || "ASSESSEE"}_${input.assessmentYear}.json`,
		digest,
		engine_version: CBDT_ITR_JSON_BUILDER_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}
