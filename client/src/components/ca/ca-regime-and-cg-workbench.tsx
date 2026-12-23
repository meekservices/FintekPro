import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
	Calculator,
	CheckCircle2,
	Download,
	FileText,
	Printer,
	ShieldAlert,
	Sparkles,
	TrendingUp,
	Upload,
} from "lucide-react";

interface Form16Result {
	employerName: string | null;
	employerTan: string | null;
	employeeMaskedPan: string | null;
	assessmentYear: string;
	grossSalaryTotal: number;
	exemptAllowancesSec10: number;
	standardDeductionSec16ia: number;
	professionalTaxSec16iii: number;
	sec80C: number;
	sec80CCD1B: number;
	sec80CCD2EmployerNps: number;
	sec80D: number;
	sec80TTAOrTTB: number;
	sec80GAndOtherVia: number;
	tdsDeductedSec192: number;
	warnings: string[];
	ocrFallbackUsed?: boolean;
	ocrConfidence?: string;
}

interface CgPeriodRow {
	periodKey: string;
	label: string;
	stcg111a: number;
	stcgOtherSlab: number;
	ltcg112aGross: number;
	ltcgOther12_5: number;
	txCount: number;
}

interface DomesticCgMatrixResult {
	financialYear: string;
	assessmentYear: string;
	periods: CgPeriodRow[];
	totals: {
		stcg111a: number;
		stcgOtherSlab: number;
		ltcg112aGross: number;
		ltcg112aExemptionApplied: number;
		ltcg112aTaxable: number;
		ltcgOther12_5: number;
		estimatedSpecialRateTaxExclCess: number;
		grandfatheredTxCount: number;
	};
	warnings: string[];
}

interface RegimeBreakdown {
	regime: string;
	grossSalary: number;
	exemptAllowancesSec10: number;
	standardDeduction: number;
	professionalTaxSec16: number;
	housePropertyNet: number;
	chapterViaDeductions: number;
	normalTaxableIncome: number;
	totalTaxableIncome: number;
	slabTaxOnNormalIncome: number;
	rebate87A: number;
	marginalRelief87A: number;
	specialRateCgTax: number;
	surcharge: number;
	healthAndEducationCess: number;
	grossTaxLiability: number;
	totalCreditsApplied: number;
	netTaxPayableOrRefund: number;
}

interface RegimeComparisonResponse {
	assessmentYear: string;
	oldRegime: RegimeBreakdown;
	newRegime: RegimeBreakdown;
	recommendedRegime: "NEW_REGIME" | "OLD_REGIME" | "NEUTRAL";
	taxSavingsInr: number;
	form10IeaRequired: boolean;
	recommendation: string;
	confidence_score: number;
	factors_considered: string[];
	disclaimers: string[];
	explainability: {
		formula_applied: string;
		intermediate_steps: string[];
	};
}

export interface CARegimeAndCgWorkbenchProps {
	defaultAssessmentYear?: string;
	clientLabel?: string;
	maskedPan?: string;
	initialPrefill?: Partial<{
		taxpayerCategory: "INDIVIDUAL" | "HUF";
		residentialStatus: "RESIDENT" | "NRI" | "RNOR";
		grossSalary: number;
		otherIncomeSavingsFd: number;
		stcg111a: number;
		ltcg112aGross: number;
		ltcgOther12_5: number;
		tdsAndTcsTotal: number;
	}>;
	compact?: boolean;
}

const SAMPLE_BROKER_CSV = `symbol,isin,asset_type,buy_date,sell_date,quantity,buy_value,sell_value,fmv_31jan2018,expenses
INFY,INE009A01021,LISTED_EQUITY_STT,2017-06-15,2025-05-20,100,45000,155000,58000,250
TCS,INE467B01029,LISTED_EQUITY_STT,2025-01-10,2025-08-12,20,76000,88000,0,120
HDFCBANK,INE040A01034,LISTED_EQUITY_STT,2022-03-10,2025-11-04,50,70000,92000,0,180
ICICILIQ,INF109K01Q49,DEBT_MF_POST_APR2023,2024-06-01,2026-01-20,100,30000,34000,0,0`;

function fileToBase64(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			const res = String(reader.result || "");
			const commaIdx = res.indexOf(",");
			resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
		};
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(file);
	});
}

function fyFromAy(ay: string): string {
	const start = Number.parseInt(ay.split("-")[0], 10);
	if (!Number.isFinite(start)) return "2025-26";
	return `${start - 1}-${String(start).slice(-2)}`;
}

/**
 * Reusable workbench combining:
 * 1. Form 16 PDF / Text quick-import
 * 2. Domestic Broker CG CSV → 5-window Schedule CG Table F matrix (s.234C)
 * 3. Side-by-Side Old vs New Tax Regime (s.115BAC(1A)) comparator & printable sheet
 */
export function CARegimeAndCgWorkbench({
	defaultAssessmentYear = "2026-27",
	clientLabel,
	maskedPan,
	initialPrefill,
	compact = false,
}: CARegimeAndCgWorkbenchProps) {
	const { toast } = useToast();
	const [assessmentYear, setAssessmentYear] = useState(defaultAssessmentYear);
	const [financialYear, setFinancialYear] = useState(
		fyFromAy(defaultAssessmentYear),
	);
	const [form16Text, setForm16Text] = useState("");
	const [form16Password, setForm16Password] = useState("");
	const [form16Result, setForm16Result] = useState<Form16Result | null>(null);

	const [cgCsvText, setCgCsvText] = useState("");
	const [cgMatrix, setCgMatrix] = useState<DomesticCgMatrixResult | null>(null);

	const [inputs, setInputs] = useState({
		taxpayerCategory: (initialPrefill?.taxpayerCategory || "INDIVIDUAL") as
			| "INDIVIDUAL"
			| "HUF",
		residentialStatus: (initialPrefill?.residentialStatus || "RESIDENT") as
			| "RESIDENT"
			| "NRI"
			| "RNOR",
		ageCategory: "BELOW_60" as
			| "BELOW_60"
			| "SENIOR_60_79"
			| "SUPER_SENIOR_80_PLUS",
		hasBusinessIncome: false,
		grossSalary: String(initialPrefill?.grossSalary ?? 0),
		exemptAllowancesSec10: "0",
		professionalTaxSec16: "0",
		homeLoanInterestSelfOccupied: "0",
		otherIncomeSavingsFd: String(initialPrefill?.otherIncomeSavingsFd ?? 0),
		businessOrProfessionIncome: "0",
		rentalIncomeNet: "0",
		stcg111a: String(initialPrefill?.stcg111a ?? 0),
		stcgOtherSlab: "0",
		ltcg112aGross: String(initialPrefill?.ltcg112aGross ?? 0),
		ltcgOther12_5: String(initialPrefill?.ltcgOther12_5 ?? 0),
		sec80C: "0",
		sec80CCD1B: "0",
		sec80CCD2EmployerNps: "0",
		sec80D: "0",
		sec80TTAOrTTB: "0",
		sec80GAndOtherVia: "0",
		tdsAndTcsTotal: String(initialPrefill?.tdsAndTcsTotal ?? 0),
		advanceAndSelfAssessmentTax: "0",
		foreignTaxCreditForm67: "0",
	});
	const [comparison, setComparison] =
		useState<RegimeComparisonResponse | null>(null);

	const applyForm16ToInputs = (f: Form16Result) => {
		setForm16Result(f);
		setInputs((prev) => ({
			...prev,
			grossSalary: String(f.grossSalaryTotal || 0),
			exemptAllowancesSec10: String(f.exemptAllowancesSec10 || 0),
			professionalTaxSec16: String(f.professionalTaxSec16iii || 0),
			sec80C: String(f.sec80C || 0),
			sec80CCD1B: String(f.sec80CCD1B || 0),
			sec80CCD2EmployerNps: String(f.sec80CCD2EmployerNps || 0),
			sec80D: String(f.sec80D || 0),
			sec80TTAOrTTB: String(f.sec80TTAOrTTB || 0),
			sec80GAndOtherVia: String(f.sec80GAndOtherVia || 0),
			tdsAndTcsTotal: String(f.tdsDeductedSec192 || 0),
		}));
		toast({
			title: "Form 16 imported",
			description: `Salary ₹${f.grossSalaryTotal.toLocaleString("en-IN")} & TDS ₹${f.tdsDeductedSec192.toLocaleString("en-IN")} applied.`,
		});
	};

	const parseForm16Mutation = useMutation({
		mutationFn: async (payload: {
			rawText?: string;
			pdfBase64?: string;
			mimeType?: string;
		}) =>
			(await apiRequest("/api/ca/tools/form16/parse", {
				method: "POST",
				body: JSON.stringify({
					...payload,
					pdfPassword: form16Password || undefined,
					enableOcr: true,
					assessmentYear,
				}),
			})) as { success: boolean; data: Form16Result },
		onSuccess: (res) => {
			if (res?.data) applyForm16ToInputs(res.data);
		},
		onError: (err: Error) => {
			toast({
				title: "Form 16 parse failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const cgMatrixMutation = useMutation({
		mutationFn: async (csv: string) =>
			(await apiRequest("/api/ca/tools/domestic-cg/matrix", {
				method: "POST",
				body: JSON.stringify({ financialYear, csvText: csv }),
			})) as { success: boolean; data: DomesticCgMatrixResult },
		onSuccess: (res) => {
			if (res?.data) {
				setCgMatrix(res.data);
				toast({
					title: "Schedule CG Table F matrix generated",
					description: `${res.data.totals.grandfatheredTxCount} grandfathered trade(s) detected.`,
				});
			}
		},
		onError: (err: Error) => {
			toast({
				title: "CG matrix failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const compareMutation = useMutation({
		mutationFn: async () => {
			const num = (v: string) => {
				const n = Number(v);
				return Number.isFinite(n) ? n : 0;
			};
			return (await apiRequest("/api/ca/tools/regime-comparison", {
				method: "POST",
				body: JSON.stringify({
					assessmentYear,
					taxpayerCategory: inputs.taxpayerCategory,
					residentialStatus: inputs.residentialStatus,
					ageCategory: inputs.ageCategory,
					hasBusinessIncome: inputs.hasBusinessIncome,
					grossSalary: num(inputs.grossSalary),
					exemptAllowancesSec10: num(inputs.exemptAllowancesSec10),
					professionalTaxSec16: num(inputs.professionalTaxSec16),
					homeLoanInterestSelfOccupied: num(
						inputs.homeLoanInterestSelfOccupied,
					),
					otherIncomeSavingsFd: num(inputs.otherIncomeSavingsFd),
					businessOrProfessionIncome: num(inputs.businessOrProfessionIncome),
					rentalIncomeNet: num(inputs.rentalIncomeNet),
					stcg111a: num(inputs.stcg111a),
					stcgOtherSlab: num(inputs.stcgOtherSlab),
					ltcg112aGross: num(inputs.ltcg112aGross),
					ltcgOther12_5: num(inputs.ltcgOther12_5),
					sec80C: num(inputs.sec80C),
					sec80CCD1B: num(inputs.sec80CCD1B),
					sec80CCD2EmployerNps: num(inputs.sec80CCD2EmployerNps),
					sec80D: num(inputs.sec80D),
					sec80TTAOrTTB: num(inputs.sec80TTAOrTTB),
					sec80GAndOtherVia: num(inputs.sec80GAndOtherVia),
					tdsAndTcsTotal: num(inputs.tdsAndTcsTotal),
					advanceAndSelfAssessmentTax: num(inputs.advanceAndSelfAssessmentTax),
					foreignTaxCreditForm67: num(inputs.foreignTaxCreditForm67),
				}),
			})) as { success: boolean; data: RegimeComparisonResponse };
		},
		onSuccess: (res) => {
			if (res?.data) setComparison(res.data);
		},
		onError: (err: Error) => {
			toast({
				title: "Comparison failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const handleForm16Pdf = async (file?: File | null) => {
		if (!file) return;
		const pdfBase64 = await fileToBase64(file);
		parseForm16Mutation.mutate({
			pdfBase64,
			mimeType: file.type || "application/pdf",
		});
	};

	const handleCgCsvFile = async (file?: File | null) => {
		if (!file) return;
		const text = await file.text();
		setCgCsvText(text);
		cgMatrixMutation.mutate(text);
	};

	const downloadSampleCsv = () => {
		const blob = new Blob([SAMPLE_BROKER_CSV], { type: "text/csv" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = "domestic-cg-sample.csv";
		a.click();
		URL.revokeObjectURL(url);
	};

	const fmt = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

	return (
		<div className="space-y-4">
			{/* Top Year Bar */}
			<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 p-3">
				<div className="flex flex-wrap items-center gap-3">
					<div className="space-y-0.5">
						<Label className="text-[11px]">Assessment Year</Label>
						<Select
							value={assessmentYear}
							onValueChange={(v) => {
								setAssessmentYear(v);
								setFinancialYear(fyFromAy(v));
							}}
						>
							<SelectTrigger className="h-8 w-32 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="2027-28">AY 2027-28</SelectItem>
								<SelectItem value="2026-27">AY 2026-27</SelectItem>
								<SelectItem value="2025-26">AY 2025-26</SelectItem>
							</SelectContent>
						</Select>
					</div>
					{clientLabel && (
						<div className="text-xs">
							<p className="font-semibold">{clientLabel}</p>
							{maskedPan && (
								<p className="font-mono text-[11px] text-muted-foreground">
									{maskedPan}
								</p>
							)}
						</div>
					)}
				</div>
				<div className="flex items-center gap-2">
					{comparison && (
						<Button
							size="sm"
							variant="outline"
							className="h-8 text-xs gap-1.5"
							onClick={() => window.print()}
						>
							<Printer className="h-3.5 w-3.5" /> Print Client Sheet
						</Button>
					)}
					<Button
						size="sm"
						className="h-8 text-xs gap-1.5"
						disabled={compareMutation.isPending}
						onClick={() => compareMutation.mutate()}
					>
						<Calculator className="h-3.5 w-3.5" />
						{compareMutation.isPending
							? "Computing..."
							: "Compare Old vs New Regime"}
					</Button>
				</div>
			</div>

			{/* Import Cards */}
			<div
				className={`grid grid-cols-1 ${compact ? "lg:grid-cols-2" : "xl:grid-cols-2"} gap-4`}
			>
				{/* 1. Form 16 Import */}
				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-sm flex items-center gap-2">
							<FileText className="h-4 w-4 text-blue-600" />
							1. Form 16 Part A / B Quick-Import
						</CardTitle>
						<CardDescription className="text-xs">
							Upload text-selectable Form 16 PDF or paste Part B text to
							auto-fill Salary, s.10, Chapter VI-A &amp; TDS s.192.
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-2.5 text-xs">
						<div className="flex flex-wrap items-center gap-2">
							<Input
								type="password"
								placeholder="Optional PDF password"
								value={form16Password}
								onChange={(e) => setForm16Password(e.target.value)}
								className="h-8 text-xs w-44"
							/>
							<label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium cursor-pointer hover:bg-muted">
								<Upload className="h-3.5 w-3.5" />
								Upload Form 16 PDF / Image (OCR)
								<input
									type="file"
									accept=".pdf,application/pdf,image/jpeg,image/png,image/webp"
									className="hidden"
									onChange={(e) => handleForm16Pdf(e.target.files?.[0])}
								/>
							</label>
							{form16Result?.ocrFallbackUsed && (
								<Badge variant="secondary" className="text-[10px]">
									Gemini Vision OCR ({form16Result.ocrConfidence || "ok"})
								</Badge>
							)}
						</div>
						<Textarea
							rows={2}
							placeholder="Or paste Form 16 Part B extracted text here..."
							value={form16Text}
							onChange={(e) => setForm16Text(e.target.value)}
							className="text-xs font-mono"
						/>
						<div className="flex items-center justify-between gap-2">
							<Button
								size="sm"
								variant="outline"
								className="h-7 text-xs"
								disabled={
									!form16Text.trim() || parseForm16Mutation.isPending
								}
								onClick={() =>
									parseForm16Mutation.mutate({ rawText: form16Text })
								}
							>
								Parse Pasted Text
							</Button>
							{form16Result && (
								<Badge variant="secondary" className="text-[10px]">
									TAN: {form16Result.employerTan || "N/A"} • PAN:{" "}
									{form16Result.employeeMaskedPan || "Masked"}
								</Badge>
							)}
						</div>
					</CardContent>
				</Card>

				{/* 2. Domestic CG CSV */}
				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-sm flex items-center gap-2">
							<TrendingUp className="h-4 w-4 text-emerald-600" />
							2. Domestic Broker CG CSV → 5-Window s.234C Matrix
						</CardTitle>
						<CardDescription className="text-xs">
							Zerodha / Groww / Upstox / CAMS CSV with s.112A grandfathering
							(31-Jan-2018 FMV) &amp; FY {financialYear} Table F buckets.
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-2.5 text-xs">
						<div className="flex flex-wrap items-center gap-2">
							<label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium cursor-pointer hover:bg-muted">
								<Upload className="h-3.5 w-3.5" />
								Upload Broker CSV
								<input
									type="file"
									accept=".csv,text/csv"
									className="hidden"
									onChange={(e) => handleCgCsvFile(e.target.files?.[0])}
								/>
							</label>
							<Button
								size="sm"
								variant="ghost"
								className="h-8 text-xs gap-1"
								onClick={downloadSampleCsv}
							>
								<Download className="h-3.5 w-3.5" /> Sample CSV
							</Button>
							{cgMatrix && (
								<Button
									size="sm"
									className="h-7 text-xs ml-auto"
									onClick={() => {
										setInputs((p) => ({
											...p,
											stcg111a: String(Math.max(0, cgMatrix.totals.stcg111a)),
											stcgOtherSlab: String(
												Math.max(0, cgMatrix.totals.stcgOtherSlab),
											),
											ltcg112aGross: String(
												Math.max(0, cgMatrix.totals.ltcg112aGross),
											),
											ltcgOther12_5: String(
												Math.max(0, cgMatrix.totals.ltcgOther12_5),
											),
										}));
										toast({
											title: "Applied CG totals to Regime Comparison",
										});
									}}
								>
									Apply CG to Regime Comparison
								</Button>
							)}
						</div>
						<Textarea
							rows={2}
							placeholder="Or paste broker CG CSV rows here..."
							value={cgCsvText}
							onChange={(e) => setCgCsvText(e.target.value)}
							className="text-xs font-mono"
						/>
						<Button
							size="sm"
							variant="outline"
							className="h-7 text-xs"
							disabled={!cgCsvText.trim() || cgMatrixMutation.isPending}
							onClick={() => cgMatrixMutation.mutate(cgCsvText)}
						>
							Generate Table F Matrix
						</Button>
					</CardContent>
				</Card>
			</div>

			{/* 5-Period Table F Output */}
			{cgMatrix && (
				<Card>
					<CardHeader className="pb-2">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<CardTitle className="text-sm">
								Schedule CG Table F — Advance Tax Windows (FY{" "}
								{cgMatrix.financialYear})
							</CardTitle>
							<div className="flex flex-wrap gap-1.5 text-[10px]">
								<Badge variant="outline">
									STCG 111A (20%): {fmt(cgMatrix.totals.stcg111a)}
								</Badge>
								<Badge variant="outline">
									LTCG 112A Gross: {fmt(cgMatrix.totals.ltcg112aGross)}
								</Badge>
								<Badge variant="secondary">
									Exemption: {fmt(cgMatrix.totals.ltcg112aExemptionApplied)}
								</Badge>
								<Badge>
									Est. CG Tax:{" "}
									{fmt(cgMatrix.totals.estimatedSpecialRateTaxExclCess)}
								</Badge>
							</div>
						</div>
					</CardHeader>
					<CardContent>
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead className="text-xs">ITD Window</TableHead>
									<TableHead className="text-xs text-right">Trades</TableHead>
									<TableHead className="text-xs text-right">
										STCG 111A (₹)
									</TableHead>
									<TableHead className="text-xs text-right">
										STCG Slab (₹)
									</TableHead>
									<TableHead className="text-xs text-right">
										LTCG 112A (₹)
									</TableHead>
									<TableHead className="text-xs text-right">
										LTCG Other (₹)
									</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{cgMatrix.periods.map((p) => (
									<TableRow key={p.periodKey}>
										<TableCell className="text-xs font-medium">
											{p.label}
										</TableCell>
										<TableCell className="text-xs text-right font-mono">
											{p.txCount}
										</TableCell>
										<TableCell className="text-xs text-right font-mono">
											{p.stcg111a.toLocaleString("en-IN")}
										</TableCell>
										<TableCell className="text-xs text-right font-mono">
											{p.stcgOtherSlab.toLocaleString("en-IN")}
										</TableCell>
										<TableCell className="text-xs text-right font-mono">
											{p.ltcg112aGross.toLocaleString("en-IN")}
										</TableCell>
										<TableCell className="text-xs text-right font-mono">
											{p.ltcgOther12_5.toLocaleString("en-IN")}
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</CardContent>
				</Card>
			)}

			{/* Inputs Grid */}
			<Card>
				<CardHeader className="pb-2">
					<CardTitle className="text-sm">
						3. Computation Inputs (Income, Deductions &amp; Credits)
					</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3 text-xs">
					<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
						<div>
							<Label className="text-[11px]">Taxpayer</Label>
							<Select
								value={inputs.taxpayerCategory}
								onValueChange={(v) =>
									setInputs((p) => ({
										...p,
										taxpayerCategory: v as "INDIVIDUAL" | "HUF",
									}))
								}
							>
								<SelectTrigger className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="INDIVIDUAL">Individual</SelectItem>
									<SelectItem value="HUF">HUF</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div>
							<Label className="text-[11px]">Residency</Label>
							<Select
								value={inputs.residentialStatus}
								onValueChange={(v) =>
									setInputs((p) => ({
										...p,
										residentialStatus: v as "RESIDENT" | "NRI" | "RNOR",
									}))
								}
							>
								<SelectTrigger className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="RESIDENT">Resident</SelectItem>
									<SelectItem value="RNOR">RNOR</SelectItem>
									<SelectItem value="NRI">NRI</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div>
							<Label className="text-[11px]">Age Slab (Old Regime)</Label>
							<Select
								value={inputs.ageCategory}
								onValueChange={(v) =>
									setInputs((p) => ({
										...p,
										ageCategory: v as
											| "BELOW_60"
											| "SENIOR_60_79"
											| "SUPER_SENIOR_80_PLUS",
									}))
								}
							>
								<SelectTrigger className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="BELOW_60">Below 60</SelectItem>
									<SelectItem value="SENIOR_60_79">Senior (60–79)</SelectItem>
									<SelectItem value="SUPER_SENIOR_80_PLUS">
										Super Senior (80+)
									</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="flex items-center gap-2 pt-5">
							<Checkbox
								id="regime-has-business"
								checked={inputs.hasBusinessIncome}
								onCheckedChange={(v) =>
									setInputs((p) => ({ ...p, hasBusinessIncome: v === true }))
								}
							/>
							<Label
								htmlFor="regime-has-business"
								className="cursor-pointer font-normal text-xs"
							>
								Has Business Income (10-IEA)
							</Label>
						</div>
					</div>

					<div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
						{(
							[
								["grossSalary", "Gross Salary"],
								["exemptAllowancesSec10", "s.10 HRA / LTA"],
								["professionalTaxSec16", "Prof Tax 16(iii)"],
								["homeLoanInterestSelfOccupied", "24(b) Home Loan Int"],
								["otherIncomeSavingsFd", "Interest / Dividend"],
								["stcg111a", "STCG 111A (20%)"],
								["stcgOtherSlab", "STCG Other (Slab)"],
								["ltcg112aGross", "LTCG 112A Gross"],
								["ltcgOther12_5", "LTCG Other (12.5%)"],
								["sec80C", "80C (max 1.5L)"],
								["sec80CCD1B", "80CCD(1B) NPS"],
								["sec80CCD2EmployerNps", "80CCD(2) Emp NPS"],
								["sec80D", "80D Health Ins."],
								["tdsAndTcsTotal", "TDS / TCS Credits"],
								["foreignTaxCreditForm67", "FTC (Form 67)"],
							] as Array<[keyof typeof inputs, string]>
						).map(([key, label]) => (
							<div key={key}>
								<Label className="text-[11px]">{label}</Label>
								<Input
									type="number"
									className="h-7 text-xs font-mono"
									value={String(inputs[key])}
									onChange={(e) =>
										setInputs((p) => ({ ...p, [key]: e.target.value }))
									}
								/>
							</div>
						))}
					</div>
				</CardContent>
			</Card>

			{/* Side-by-Side Comparison Output */}
			{comparison && (
				<Card className="border-indigo-200 dark:border-indigo-900 print:shadow-none">
					<CardHeader className="pb-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<CardTitle className="text-base flex items-center gap-2">
								<Sparkles className="h-4 w-4 text-indigo-600" />
								Old vs New Regime (s.115BAC(1A)) — AY{" "}
								{comparison.assessmentYear}
							</CardTitle>
							<Badge
								className={
									comparison.recommendedRegime === "NEW_REGIME"
										? "bg-emerald-600 text-white"
										: comparison.recommendedRegime === "OLD_REGIME"
											? "bg-blue-600 text-white"
											: ""
								}
							>
								<CheckCircle2 className="h-3.5 w-3.5 mr-1" />
								{comparison.recommendedRegime === "NEUTRAL"
									? "Both Regimes Equal"
									: `${comparison.recommendedRegime.replace(/_/g, " ")} saves ${fmt(comparison.taxSavingsInr)}`}
							</Badge>
						</div>
						<p className="text-xs text-muted-foreground">
							{comparison.recommendation}
						</p>
						{comparison.form10IeaRequired && (
							<div className="mt-1 rounded border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-2 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
								<ShieldAlert className="h-4 w-4 shrink-0" />
								Form 10-IEA is mandatory before the s.139(1) due date to opt for
								Old Regime with business/profession income.
							</div>
						)}
					</CardHeader>
					<CardContent className="space-y-3">
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead className="text-xs">Computation Line</TableHead>
									<TableHead className="text-xs text-right">
										New Regime (115BAC)
									</TableHead>
									<TableHead className="text-xs text-right">
										Old Regime
									</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{(
									[
										["Gross Salary", "grossSalary"],
										["s.10 Exemptions (HRA/LTA)", "exemptAllowancesSec10"],
										["Standard Deduction", "standardDeduction"],
										["House Property Net", "housePropertyNet"],
										["Chapter VI-A Deductions", "chapterViaDeductions"],
										["Normal Taxable Income", "normalTaxableIncome"],
										["Total Taxable Income", "totalTaxableIncome"],
										["Slab Tax (Normal Income)", "slabTaxOnNormalIncome"],
										["Less: s.87A Rebate", "rebate87A"],
										["Special-Rate CG Tax", "specialRateCgTax"],
										["Surcharge", "surcharge"],
										["Health & Ed. Cess (4%)", "healthAndEducationCess"],
										["Gross Tax Liability", "grossTaxLiability"],
										["Less: TDS / TCS / FTC", "totalCreditsApplied"],
										["Net Payable / (Refund)", "netTaxPayableOrRefund"],
									] as Array<[string, keyof RegimeBreakdown]>
								).map(([label, key]) => {
									const isBold =
										key === "grossTaxLiability" ||
										key === "netTaxPayableOrRefund";
									return (
										<TableRow key={key} className={isBold ? "bg-muted/30" : ""}>
											<TableCell
												className={`text-xs ${isBold ? "font-semibold" : ""}`}
											>
												{label}
											</TableCell>
											<TableCell
												className={`text-xs text-right font-mono ${isBold ? "font-bold" : ""}`}
											>
												{fmt(Number(comparison.newRegime[key]))}
											</TableCell>
											<TableCell
												className={`text-xs text-right font-mono ${isBold ? "font-bold" : ""}`}
											>
												{fmt(Number(comparison.oldRegime[key]))}
											</TableCell>
										</TableRow>
									);
								})}
							</TableBody>
						</Table>

						<div className="rounded-md border border-amber-200 bg-amber-50/70 dark:bg-amber-950/20 p-2.5 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
							{comparison.disclaimers.map((d) => (
								<p key={d}>• {d}</p>
							))}
						</div>
					</CardContent>
				</Card>
			)}
		</div>
	);
}
