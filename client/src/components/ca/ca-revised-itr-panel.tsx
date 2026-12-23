import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { classifyPanEntity } from "@shared/pan-entity-classifier";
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
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
	AlertTriangle,
	Calculator,
	CheckCircle2,
	Copy,
	Download,
	FileDiff,
	FileJson,
	Plus,
	RefreshCw,
	Save,
	ShieldCheck,
	Trash2,
	Upload,
} from "lucide-react";

interface ItrFigures {
	salaryIncome: number;
	housePropertyIncome: number;
	businessIncome: number;
	capitalGainsStcg111A: number;
	capitalGainsLtcg112A: number;
	dividendIncome: number;
	interestIncome: number;
	otherIncome: number;
	section80C: number;
	section80D: number;
	section80G: number;
	otherDeductions: number;
	tdsPaid: number;
	tcsPaid: number;
	advanceTaxPaid: number;
	selfAssessmentTaxPaid: number;
}

interface Challan280Row {
	bsrCode: string;
	depositDate: string;
	serialNumber: string;
	amount: number;
}

interface TaxSnapshot {
	grossTotalIncome: number;
	standardDeduction: number;
	chapterVIADeductions: number;
	totalTaxableIncome: number;
	normalSlabTax: number;
	rebate87A: number;
	stcg111ATax: number;
	ltcg112ATax: number;
	cess: number;
	totalTaxLiability: number;
	totalTaxesPaid: number;
	netPayableOrRefund: number;
	regimeNote: string;
}

interface KdkFieldDiffRow {
	kdkScreen: string;
	itdSchedule: string;
	fieldKey: keyof ItrFigures;
	fieldLabel: string;
	originalValue: number;
	revisedValue: number;
	delta: number;
	changed: boolean;
}

interface EligibilityResult {
	eligible: boolean;
	returnFileSec: number;
	sectionLabel: string;
	statutoryDeadline: string;
	daysRemaining: number;
	errors: string[];
	warnings: string[];
	fallbackRecommendation: string | null;
}

interface DeltaReport {
	originalSnapshot: TaxSnapshot;
	revisedSnapshot: TaxSnapshot;
	taxLiabilityDelta: number;
	taxesPaidDelta: number;
	additionalTaxPayable: number;
	additionalRefundChange: number;
	newChallans280Total: number;
	changedFieldsCount: number;
	kdkFieldMapping: KdkFieldDiffRow[];
}

interface GenerateJsonResult {
	mode: "SURGICAL_PATCH" | "CLEAN_SCHEMA";
	formType: string;
	eligibility: EligibilityResult;
	deltaReport: DeltaReport;
	revisedItrJson: Record<string, unknown>;
	suggestedFilename: string;
	kdkFieldMapping: KdkFieldDiffRow[];
	kdkImportSteps: string[];
	clientApprovalSummary: string;
}

interface CARevisedItrPanelProps {
	partnerId: string;
	cases: Array<{
		id: string;
		clientName: string;
		itrFormType?: string;
		status: string;
	}>;
	onCaseUpdated: () => void;
}

const EMPTY_FIGURES: ItrFigures = {
	salaryIncome: 0,
	housePropertyIncome: 0,
	businessIncome: 0,
	capitalGainsStcg111A: 0,
	capitalGainsLtcg112A: 0,
	dividendIncome: 0,
	interestIncome: 0,
	otherIncome: 0,
	section80C: 0,
	section80D: 0,
	section80G: 0,
	otherDeductions: 0,
	tdsPaid: 0,
	tcsPaid: 0,
	advanceTaxPaid: 0,
	selfAssessmentTaxPaid: 0,
};

const FIGURE_ROWS: Array<{
	key: keyof ItrFigures;
	label: string;
	schedule: string;
}> = [
	{ key: "salaryIncome", label: "Gross Salary Income", schedule: "Schedule S" },
	{
		key: "housePropertyIncome",
		label: "House Property Income",
		schedule: "Schedule HP",
	},
	{
		key: "businessIncome",
		label: "Business / Profession (PGBP)",
		schedule: "Schedule BP",
	},
	{
		key: "capitalGainsStcg111A",
		label: "STCG u/s 111A (20%)",
		schedule: "Schedule CG",
	},
	{
		key: "capitalGainsLtcg112A",
		label: "LTCG u/s 112A (12.5% > ₹1.25L)",
		schedule: "Schedule CG",
	},
	{ key: "dividendIncome", label: "Dividend Income", schedule: "Schedule OS" },
	{
		key: "interestIncome",
		label: "Interest (Savings + FD)",
		schedule: "Schedule OS",
	},
	{ key: "otherIncome", label: "Other Sources", schedule: "Schedule OS" },
	{ key: "section80C", label: "Section 80C (Old Regime)", schedule: "Schedule VIA" },
	{ key: "section80D", label: "Section 80D (Old Regime)", schedule: "Schedule VIA" },
	{ key: "section80G", label: "Section 80G (Old Regime)", schedule: "Schedule VIA" },
	{
		key: "otherDeductions",
		label: "Other VI-A Deductions",
		schedule: "Schedule VIA",
	},
	{ key: "tdsPaid", label: "TDS Credit (26AS)", schedule: "TDS1/TDS2" },
	{ key: "tcsPaid", label: "TCS Credit", schedule: "Schedule TCS" },
	{ key: "advanceTaxPaid", label: "Advance Tax Paid", schedule: "Schedule IT" },
	{
		key: "selfAssessmentTaxPaid",
		label: "Self-Assessment Tax (Original)",
		schedule: "Schedule IT",
	},
];

const REVISION_REASONS = [
	"Missed AIS Dividend / Interest Income",
	"Capital Gains Mismatch (STCG / LTCG)",
	"Missed Form 16 / Form 26AS TDS Credit",
	"Missed Section 80C / 80D / 80G Deduction",
	"Wrong Bank Account / IFSC Details",
	"Schedule FA Foreign Asset Disclosure",
	"Response to Sec 143(1)(a) / Defective Notice",
	"Tax Regime Correction / Other",
];

function computeDeadlineBadge(ay: string) {
	const m = /^(\d{4})-(\d{2})$/.exec(ay.trim());
	if (!m) return { deadline: "-", days: 0, expired: false };
	const startYear = Number.parseInt(m[1], 10);
	const deadline = `${startYear}-12-31`;
	const deadlineMs = Date.UTC(startYear, 11, 31, 23, 59, 59);
	const now = new Date();
	const todayMs = Date.UTC(
		now.getUTCFullYear(),
		now.getUTCMonth(),
		now.getUTCDate(),
	);
	const days = Math.ceil((deadlineMs - todayMs) / (1000 * 60 * 60 * 24));
	return { deadline, days, expired: days < 0 };
}

/**
 * Revised ITR u/s 139(5) Workbench — ITD Offline Utility & Portal JSON Bridge.
 * Zero external API key or password required: prepares Section 139(5) deltas, exports
 * ITD-compatible JSON (`ReturnFileSec = 17`), and records revised filing trail.
 */
export function CARevisedItrPanel({
	cases,
	onCaseUpdated,
}: CARevisedItrPanelProps) {
	const { toast } = useToast();
	const fileInputRef = useRef<HTMLInputElement>(null);

	const [linkedCaseId, setLinkedCaseId] = useState<string>("");
	const [pan, setPan] = useState("");
	const [assesseeName, setAssesseeName] = useState("");
	const [assessmentYear, setAssessmentYear] = useState("2026-27");
	const [itrFormType, setItrFormType] = useState("ITR-2");
	const [originalAckNumber, setOriginalAckNumber] = useState("");
	const [originalFilingDate, setOriginalFilingDate] = useState("2026-07-25");
	const [taxRegime, setTaxRegime] = useState<"new" | "old">("new");
	const [reasonForRevision, setReasonForRevision] = useState(
		REVISION_REASONS[0],
	);

	const [originalRawJson, setOriginalRawJson] = useState<string | null>(null);
	const [originalFigures, setOriginalFigures] = useState<ItrFigures>({
		...EMPTY_FIGURES,
	});
	const [revisedFigures, setRevisedFigures] = useState<ItrFigures>({
		...EMPTY_FIGURES,
	});
	const [challans280, setChallans280] = useState<Challan280Row[]>([]);
	const [revisedAckNumber, setRevisedAckNumber] = useState("");

	const [computeData, setComputeData] = useState<{
		eligibility: EligibilityResult;
		deltaReport: DeltaReport;
	} | null>(null);
	const [generatedResult, setGeneratedResult] =
		useState<GenerateJsonResult | null>(null);

	const classification = useMemo(() => classifyPanEntity(pan), [pan]);
	const deadlineInfo = useMemo(
		() => computeDeadlineBadge(assessmentYear),
		[assessmentYear],
	);

	useEffect(() => {
		if (
			classification.eligibleItrForms.length > 0 &&
			!classification.eligibleItrForms.includes(itrFormType)
		) {
			setItrFormType(classification.defaultItrForm || "ITR-2");
		}
	}, [classification, itrFormType]);

	const parseOriginalMutation = useMutation({
		mutationFn: async (rawText: string) => {
			return await apiRequest("/api/ca/revised-itr/parse-original", {
				method: "POST",
				body: JSON.stringify({ rawJson: rawText }),
			});
		},
		onSuccess: (
			res: {
				success: boolean;
				data: {
					extractedOriginal: {
						pan: string;
						assesseeName: string;
						assessmentYear: string;
						formType: string;
						originalAckNumber: string;
						originalFilingDate: string;
						taxRegime: "new" | "old";
						figures: ItrFigures;
					};
				};
			},
			rawText: string,
		) => {
			const ex = res.data.extractedOriginal;
			setOriginalRawJson(rawText);
			if (ex.pan) setPan(ex.pan.toUpperCase());
			if (ex.assesseeName) setAssesseeName(ex.assesseeName);
			if (ex.assessmentYear) setAssessmentYear(ex.assessmentYear);
			if (ex.formType) setItrFormType(ex.formType);
			if (ex.originalAckNumber) setOriginalAckNumber(ex.originalAckNumber);
			if (ex.originalFilingDate) setOriginalFilingDate(ex.originalFilingDate);
			setTaxRegime(ex.taxRegime);
			setOriginalFigures(ex.figures);
			setRevisedFigures(ex.figures);
			toast({
				title: "Original Return Loaded",
				description:
					"Surgical Patch Mode enabled — untouched nodes (Bank details, Verification, FA/AL) will be preserved on export.",
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Failed to Parse Original JSON",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const computeMutation = useMutation({
		mutationFn: async () => {
			return await apiRequest("/api/ca/revised-itr/compute", {
				method: "POST",
				body: JSON.stringify({
					pan: pan.trim().toUpperCase(),
					assessmentYear,
					originalAckNumber: originalAckNumber.trim(),
					originalFilingDate: originalFilingDate.trim(),
					taxRegime,
					originalFigures,
					revisedFigures,
					challans280,
				}),
			});
		},
		onSuccess: (res: {
			success: boolean;
			data: { eligibility: EligibilityResult; deltaReport: DeltaReport };
		}) => {
			setComputeData(res.data);
			toast({
				title: "Revision Delta Computed",
				description: `${res.data.deltaReport.changedFieldsCount} field(s) changed.`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Computation Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const generateJsonMutation = useMutation({
		mutationFn: async () => {
			return await apiRequest("/api/ca/revised-itr/generate-json", {
				method: "POST",
				body: JSON.stringify({
					pan: pan.trim().toUpperCase(),
					assesseeName: assesseeName.trim() || "Assessee",
					assessmentYear,
					itrFormType,
					originalAckNumber: originalAckNumber.trim(),
					originalFilingDate: originalFilingDate.trim(),
					taxRegime,
					reasonForRevision,
					originalFigures,
					revisedFigures,
					challans280,
					originalRawJson,
				}),
			});
		},
		onSuccess: (res: { success: boolean; data: GenerateJsonResult }) => {
			setGeneratedResult(res.data);
			setComputeData({
				eligibility: res.data.eligibility,
				deltaReport: res.data.deltaReport,
			});

			// Trigger immediate browser download
			const blob = new Blob([JSON.stringify(res.data.revisedItrJson, null, 2)], {
				type: "application/json",
			});
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = res.data.suggestedFilename;
			a.click();
			URL.revokeObjectURL(url);

			toast({
				title: "Revised ITR JSON Downloaded",
				description: `${res.data.suggestedFilename} (${res.data.mode === "SURGICAL_PATCH" ? "Surgical Patch" : "Clean Schema"}) ready for ITD Offline Utility / Portal upload.`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "JSON Generation Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const saveToCaseMutation = useMutation({
		mutationFn: async () => {
			return await apiRequest("/api/ca/revised-itr/save-to-case", {
				method: "POST",
				body: JSON.stringify({
					caseId: linkedCaseId,
					originalAckNumber: originalAckNumber.trim(),
					originalFilingDate: originalFilingDate.trim(),
					revisedAckNumber: revisedAckNumber.trim() || undefined,
					reasonForRevision,
					taxRegime,
					revisedFigures,
					challans280,
				}),
			});
		},
		onSuccess: () => {
			onCaseUpdated();
			toast({
				title: "Saved to Case Audit Trail",
				description: revisedAckNumber.trim()
					? "Case marked as Filed (Revised u/s 139(5))."
					: "Case updated as Draft Ready (Revised u/s 139(5)).",
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Could Not Save to Case",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;
		const reader = new FileReader();
		reader.onload = () => {
			const text = String(reader.result || "");
			if (text) parseOriginalMutation.mutate(text);
		};
		reader.readAsText(file);
		e.target.value = "";
	};

	const activeDelta = generatedResult?.deltaReport || computeData?.deltaReport;
	const activeEligibility =
		generatedResult?.eligibility || computeData?.eligibility;
	const changedRows = (activeDelta?.kdkFieldMapping || []).filter(
		(r) => r.changed,
	);

	const canRunAction = pan.trim().length === 10 && classification.valid;

	return (
		<div className="space-y-6">
			{/* Header Banner */}
			<Card className="border-amber-300/60 dark:border-amber-800/60 bg-gradient-to-r from-amber-50 via-card to-indigo-50/40 dark:from-amber-950/25 dark:via-card dark:to-indigo-950/20">
				<CardHeader className="pb-3">
					<div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
						<div>
							<div className="flex flex-wrap items-center gap-2 mb-1">
								<Badge className="bg-amber-600 text-white text-[10px]">
									Section 139(5) • ReturnFileSec = 17
								</Badge>
								<Badge variant="outline" className="text-[10px] gap-1">
									<ShieldCheck className="h-3 w-3 text-emerald-600" />
									No External Portal API Key or Password Stored
								</Badge>
								{originalRawJson && (
									<Badge className="bg-indigo-600 text-white text-[10px]">
										Surgical Patch Mode Active
									</Badge>
								)}
							</div>
							<CardTitle className="flex items-center gap-2 text-xl">
								<FileDiff className="h-5 w-5 text-amber-600" />
								Revised ITR Workbench (ITD Offline Utility & Portal JSON Bridge)
							</CardTitle>
							<CardDescription className="mt-1">
								Compare Original vs Revised figures, compute exact tax/Challan
								280 delta, export standard Section 139(5) JSON for Offline Utility Import or{" "}
								<code>incometax.gov.in</code> upload, and log the Revised
								Acknowledgement Number.
							</CardDescription>
						</div>

						{/* Live Deadline Pill */}
						<div
							className={`px-4 py-2.5 rounded-lg border text-right shrink-0 ${
								deadlineInfo.expired
									? "border-destructive/40 bg-destructive/10 text-destructive"
									: deadlineInfo.days <= 15
										? "border-amber-400 bg-amber-100/70 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300"
										: "border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300"
							}`}
						>
							<p className="text-[10px] font-medium uppercase tracking-wide">
								AY {assessmentYear} Deadline
							</p>
							<p className="text-sm font-bold font-mono">
								{deadlineInfo.deadline}
							</p>
							<p className="text-[11px]">
								{deadlineInfo.expired
									? "Window closed → Use ITR-U (139(8A))"
									: `${deadlineInfo.days} day(s) remaining`}
							</p>
						</div>
					</div>
				</CardHeader>
			</Card>

			{/* Section 1: Original Return & Metadata */}
			<Card>
				<CardHeader className="pb-3">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
						<div>
							<CardTitle className="text-base">
								1. Original Return Details & Entity Detection
							</CardTitle>
							<CardDescription className="text-xs">
								Upload the original filed ITR JSON (from ITD portal export) to auto-fill
								all baseline fields, or enter manually.
							</CardDescription>
						</div>
						<div className="flex items-center gap-2">
							<input
								ref={fileInputRef}
								type="file"
								accept=".json,application/json"
								className="hidden"
								onChange={handleFileUpload}
							/>
							<Button
								variant="outline"
								size="sm"
								className="gap-1.5"
								disabled={parseOriginalMutation.isPending}
								onClick={() => fileInputRef.current?.click()}
								data-testid="btn-upload-original-itr-json"
							>
								<Upload className="h-4 w-4" />
								{parseOriginalMutation.isPending
									? "Parsing..."
									: "Upload Original ITR JSON"}
							</Button>
							{originalRawJson && (
								<Button
									variant="ghost"
									size="sm"
									onClick={() => setOriginalRawJson(null)}
									className="text-xs"
								>
									Clear JSON
								</Button>
							)}
						</div>
					</div>
				</CardHeader>
				<CardContent className="space-y-4">
					<div className="grid grid-cols-1 md:grid-cols-4 gap-3">
						<div>
							<div className="flex items-center justify-between mb-1">
								<Label htmlFor="rev-pan">PAN *</Label>
								{pan.length >= 4 && classification.broadCategory && (
									<Badge variant="outline" className="text-[10px]">
										{classification.shortLabel} ({classification.entityCode})
									</Badge>
								)}
							</div>
							<Input
								id="rev-pan"
								maxLength={10}
								placeholder="ABCDE1234F"
								value={pan}
								onChange={(e) => setPan(e.target.value.toUpperCase())}
								className="font-mono uppercase"
								data-testid="input-revised-pan"
							/>
						</div>
						<div>
							<Label htmlFor="rev-name">Assessee Name *</Label>
							<Input
								id="rev-name"
								placeholder="Full Name / Legal Name"
								value={assesseeName}
								onChange={(e) => setAssesseeName(e.target.value)}
								className="mt-1"
							/>
						</div>
						<div>
							<Label>Assessment Year</Label>
							<Select value={assessmentYear} onValueChange={setAssessmentYear}>
								<SelectTrigger className="mt-1">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="2026-27">AY 2026-27 (FY 25-26)</SelectItem>
									<SelectItem value="2025-26">AY 2025-26 (FY 24-25)</SelectItem>
									<SelectItem value="2024-25">AY 2024-25 (FY 23-24)</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div>
							<Label>ITR Form</Label>
							<Select value={itrFormType} onValueChange={setItrFormType}>
								<SelectTrigger className="mt-1">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{(classification.eligibleItrForms.length > 0
										? classification.eligibleItrForms
										: [
												"ITR-1",
												"ITR-2",
												"ITR-3",
												"ITR-4",
												"ITR-5",
												"ITR-6",
												"ITR-7",
											]
									).map((f) => (
										<SelectItem key={f} value={f}>
											{f}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>

					<div className="grid grid-cols-1 md:grid-cols-4 gap-3">
						<div>
							<Label htmlFor="rev-ack">
								Original 15-Digit Ack No. (ReceiptNo) *
							</Label>
							<Input
								id="rev-ack"
								maxLength={15}
								placeholder="e.g. 123456789012345"
								value={originalAckNumber}
								onChange={(e) =>
									setOriginalAckNumber(e.target.value.replace(/\D/g, ""))
								}
								className="font-mono mt-1"
								data-testid="input-original-ack"
							/>
						</div>
						<div>
							<Label htmlFor="rev-date">Original Filing Date *</Label>
							<Input
								id="rev-date"
								type="date"
								value={originalFilingDate}
								onChange={(e) => setOriginalFilingDate(e.target.value)}
								className="mt-1"
							/>
						</div>
						<div>
							<Label>Tax Regime</Label>
							<Select
								value={taxRegime}
								onValueChange={(v) => setTaxRegime(v as "new" | "old")}
							>
								<SelectTrigger className="mt-1">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="new">New Regime (115BAC)</SelectItem>
									<SelectItem value="old">Old Regime (Chapter VI-A)</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div>
							<Label>Link to Existing Case (Optional)</Label>
							<Select value={linkedCaseId} onValueChange={setLinkedCaseId}>
								<SelectTrigger className="mt-1">
									<SelectValue placeholder="Select case..." />
								</SelectTrigger>
								<SelectContent>
									{cases.map((c) => (
										<SelectItem key={c.id} value={c.id}>
											{c.clientName} ({c.itrFormType || "ITR"})
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>

					<div>
						<Label>Reason for Revision</Label>
						<Select
							value={reasonForRevision}
							onValueChange={setReasonForRevision}
						>
							<SelectTrigger className="mt-1">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{REVISION_REASONS.map((reason) => (
									<SelectItem key={reason} value={reason}>
										{reason}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
				</CardContent>
			</Card>

			{/* Section 2: Original vs Revised Side-by-Side Table */}
			<Card>
				<CardHeader className="pb-3">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
						<div>
							<CardTitle className="text-base">
								2. Original vs Revised Figures (₹)
							</CardTitle>
							<CardDescription className="text-xs">
								Copy original figures over and edit only the lines that changed.
							</CardDescription>
						</div>
						<Button
							variant="outline"
							size="sm"
							onClick={() => setRevisedFigures({ ...originalFigures })}
						>
							Copy Original → Revised
						</Button>
					</div>
				</CardHeader>
				<CardContent className="space-y-4">
					<div className="overflow-x-auto">
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Head / Schedule</TableHead>
									<TableHead className="w-40 text-right">
										Original Filed (₹)
									</TableHead>
									<TableHead className="w-40 text-right">Revised (₹)</TableHead>
									<TableHead className="w-32 text-right">Delta (₹)</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{FIGURE_ROWS.map((row) => {
									const origVal = originalFigures[row.key];
									const revVal = revisedFigures[row.key];
									const delta = revVal - origVal;
									return (
										<TableRow
											key={row.key}
											className={
												delta !== 0
													? "bg-amber-50/50 dark:bg-amber-950/15"
													: ""
											}
										>
											<TableCell className="py-2">
												<p className="text-xs font-medium">{row.label}</p>
												<p className="text-[10px] text-muted-foreground">
													{row.schedule}
												</p>
											</TableCell>
											<TableCell className="py-2">
												<Input
													type="number"
													value={origVal}
													onChange={(e) =>
														setOriginalFigures((prev) => ({
															...prev,
															[row.key]: Number(e.target.value || 0),
														}))
													}
													className="h-8 text-xs text-right font-mono"
												/>
											</TableCell>
											<TableCell className="py-2">
												<Input
													type="number"
													value={revVal}
													onChange={(e) =>
														setRevisedFigures((prev) => ({
															...prev,
															[row.key]: Number(e.target.value || 0),
														}))
													}
													className="h-8 text-xs text-right font-mono"
												/>
											</TableCell>
											<TableCell
												className={`py-2 text-right font-mono text-xs font-semibold ${
													delta > 0
														? "text-amber-700 dark:text-amber-400"
														: delta < 0
															? "text-emerald-700 dark:text-emerald-400"
															: "text-muted-foreground"
												}`}
											>
												{delta > 0 ? `+${delta.toLocaleString("en-IN")}` : delta.toLocaleString("en-IN")}
											</TableCell>
										</TableRow>
									);
								})}
							</TableBody>
						</Table>
					</div>

					<Separator />

					{/* New Challan 280 Entries */}
					<div className="space-y-2">
						<div className="flex items-center justify-between">
							<div>
								<Label className="text-sm font-semibold">
									Additional Self-Assessment Tax Paid (Challan 280 u/s 140A)
								</Label>
								<p className="text-[11px] text-muted-foreground">
									Appended directly to <code>ScheduleIT.TaxPayment</code> in the
									exported Revised JSON.
								</p>
							</div>
							<Button
								variant="outline"
								size="sm"
								className="h-7 text-xs gap-1"
								onClick={() =>
									setChallans280((prev) => [
										...prev,
										{
											bsrCode: "",
											depositDate: new Date().toISOString().split("T")[0],
											serialNumber: "",
											amount: 0,
										},
									])
								}
							>
								<Plus className="h-3.5 w-3.5" /> Add Challan 280
							</Button>
						</div>

						{challans280.map((c, idx) => (
							<div
								key={idx}
								className="grid grid-cols-12 gap-2 items-center p-2 rounded border bg-muted/20"
							>
								<Input
									placeholder="BSR (7 digits)"
									maxLength={7}
									value={c.bsrCode}
									onChange={(e) =>
										setChallans280((prev) =>
											prev.map((row, i) =>
												i === idx ? { ...row, bsrCode: e.target.value } : row,
											),
										)
									}
									className="col-span-3 h-8 text-xs font-mono"
								/>
								<Input
									type="date"
									value={c.depositDate}
									onChange={(e) =>
										setChallans280((prev) =>
											prev.map((row, i) =>
												i === idx
													? { ...row, depositDate: e.target.value }
													: row,
											),
										)
									}
									className="col-span-3 h-8 text-xs"
								/>
								<Input
									placeholder="Serial No."
									value={c.serialNumber}
									onChange={(e) =>
										setChallans280((prev) =>
											prev.map((row, i) =>
												i === idx
													? { ...row, serialNumber: e.target.value }
													: row,
											),
										)
									}
									className="col-span-2 h-8 text-xs font-mono"
								/>
								<Input
									type="number"
									placeholder="Amount ₹"
									value={c.amount}
									onChange={(e) =>
										setChallans280((prev) =>
											prev.map((row, i) =>
												i === idx
													? { ...row, amount: Number(e.target.value || 0) }
													: row,
											),
										)
									}
									className="col-span-3 h-8 text-xs font-mono text-right"
								/>
								<Button
									variant="ghost"
									size="icon"
									className="col-span-1 h-8 w-8"
									onClick={() =>
										setChallans280((prev) => prev.filter((_, i) => i !== idx))
									}
								>
									<Trash2 className="h-3.5 w-3.5 text-destructive" />
								</Button>
							</div>
						))}
					</div>

					{/* Action Buttons */}
					<div className="flex flex-wrap gap-3 pt-2">
						<Button
							variant="outline"
							className="gap-2"
							disabled={!canRunAction || computeMutation.isPending}
							onClick={() => computeMutation.mutate()}
							data-testid="btn-compute-revised-itr"
						>
							{computeMutation.isPending ? (
								<RefreshCw className="h-4 w-4 animate-spin" />
							) : (
								<Calculator className="h-4 w-4" />
							)}
							Compute Delta & Preview Schedule Mapping
						</Button>
						<Button
							className="gap-2"
							disabled={!canRunAction || generateJsonMutation.isPending}
							onClick={() => generateJsonMutation.mutate()}
							data-testid="btn-download-revised-itr-json"
						>
							{generateJsonMutation.isPending ? (
								<RefreshCw className="h-4 w-4 animate-spin" />
							) : (
								<Download className="h-4 w-4" />
							)}
							Generate & Download Revised ITR JSON (139(5))
						</Button>
					</div>
				</CardContent>
			</Card>

			{/* Section 3: Eligibility, Delta Summary, Field Mapping & Filing Tracker */}
			{(activeEligibility || activeDelta) && (
				<div className="space-y-4">
					{activeEligibility &&
						(activeEligibility.errors.length > 0 ||
							activeEligibility.warnings.length > 0) && (
							<Card
								className={
									activeEligibility.eligible
										? "border-amber-300 bg-amber-50/60 dark:bg-amber-950/20"
										: "border-destructive/40 bg-destructive/10"
								}
							>
								<CardContent className="py-3 space-y-1.5 text-xs">
									{activeEligibility.errors.map((err, i) => (
										<p
											key={i}
											className="flex items-start gap-2 text-destructive font-medium"
										>
											<AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
											{err}
										</p>
									))}
									{activeEligibility.warnings.map((w, i) => (
										<p
											key={i}
											className="flex items-start gap-2 text-amber-800 dark:text-amber-300"
										>
											<AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
											{w}
										</p>
									))}
									{activeEligibility.fallbackRecommendation && (
										<p className="font-semibold text-foreground pt-1">
											Recommendation: {activeEligibility.fallbackRecommendation}
										</p>
									)}
								</CardContent>
							</Card>
						)}

					{activeDelta && (
						<div className="grid grid-cols-1 md:grid-cols-4 gap-4">
							<Card>
								<CardContent className="pt-4">
									<p className="text-xs text-muted-foreground">
										Original Total Tax
									</p>
									<p className="text-xl font-bold font-mono">
										₹
										{activeDelta.originalSnapshot.totalTaxLiability.toLocaleString(
											"en-IN",
										)}
									</p>
								</CardContent>
							</Card>
							<Card>
								<CardContent className="pt-4">
									<p className="text-xs text-muted-foreground">
										Revised Total Tax
									</p>
									<p className="text-xl font-bold font-mono">
										₹
										{activeDelta.revisedSnapshot.totalTaxLiability.toLocaleString(
											"en-IN",
										)}
									</p>
									<p className="text-[11px] text-muted-foreground">
										Delta:{" "}
										{activeDelta.taxLiabilityDelta >= 0 ? "+" : ""}₹
										{activeDelta.taxLiabilityDelta.toLocaleString("en-IN")}
									</p>
								</CardContent>
							</Card>
							<Card>
								<CardContent className="pt-4">
									<p className="text-xs text-muted-foreground">
										Net Tax Payable (Challan 280)
									</p>
									<p
										className={`text-xl font-bold font-mono ${activeDelta.additionalTaxPayable > 0 ? "text-destructive" : "text-emerald-600"}`}
									>
										₹
										{activeDelta.additionalTaxPayable.toLocaleString("en-IN")}
									</p>
								</CardContent>
							</Card>
							<Card>
								<CardContent className="pt-4">
									<p className="text-xs text-muted-foreground">
										Revised Refund / Balance
									</p>
									<p className="text-xl font-bold font-mono text-emerald-600">
										₹
										{Math.max(
											0,
											-activeDelta.revisedSnapshot.netPayableOrRefund,
										).toLocaleString("en-IN")}
									</p>
									<p className="text-[11px] text-muted-foreground">
										{activeDelta.changedFieldsCount} field(s) modified
									</p>
								</CardContent>
							</Card>
						</div>
					)}

					{changedRows.length > 0 && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<FileJson className="h-4 w-4 text-primary" />
									Quick-Entry Mapping (Changed Fields Only)
								</CardTitle>
							</CardHeader>
							<CardContent>
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>Utility Screen</TableHead>
											<TableHead>ITD Schedule</TableHead>
											<TableHead>Field</TableHead>
											<TableHead className="text-right">Original (₹)</TableHead>
											<TableHead className="text-right">Revised (₹)</TableHead>
											<TableHead className="text-right">Delta (₹)</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{changedRows.map((row) => (
											<TableRow key={row.fieldKey}>
												<TableCell className="text-xs font-medium">
													{row.kdkScreen}
												</TableCell>
												<TableCell className="text-xs font-mono">
													{row.itdSchedule}
												</TableCell>
												<TableCell className="text-xs">
													{row.fieldLabel}
												</TableCell>
												<TableCell className="text-xs text-right font-mono">
													{row.originalValue.toLocaleString("en-IN")}
												</TableCell>
												<TableCell className="text-xs text-right font-mono font-semibold">
													{row.revisedValue.toLocaleString("en-IN")}
												</TableCell>
												<TableCell className="text-xs text-right font-mono font-bold text-amber-700 dark:text-amber-400">
													{row.delta > 0 ? "+" : ""}
													{row.delta.toLocaleString("en-IN")}
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							</CardContent>
						</Card>
					)}

					{generatedResult && (
						<Card>
							<CardHeader className="pb-2">
								<div className="flex flex-wrap items-center justify-between gap-2">
									<CardTitle className="text-sm flex items-center gap-2">
										<CheckCircle2 className="h-4 w-4 text-emerald-600" />
										ITD Offline Utility & incometax.gov.in Upload Checklist
									</CardTitle>
									<Button
										variant="outline"
										size="sm"
										className="h-7 text-xs gap-1"
										onClick={() => {
											navigator.clipboard?.writeText(
												generatedResult.clientApprovalSummary,
											);
											toast({
												title: "Approval Summary Copied",
												description:
													"Paste directly into WhatsApp or email for client sign-off.",
											});
										}}
									>
										<Copy className="h-3.5 w-3.5" />
										Copy Client Approval Summary
									</Button>
								</div>
							</CardHeader>
							<CardContent>
								<ol className="list-decimal list-inside space-y-1.5 text-xs text-muted-foreground">
									{generatedResult.kdkImportSteps.map((step, i) => (
										<li key={i}>{step}</li>
									))}
								</ol>
							</CardContent>
						</Card>
					)}

					{/* Post-Filing Tracker */}
					<Card>
						<CardHeader className="pb-2">
							<CardTitle className="text-sm">
								Post-Filing Audit Tracker (After ITD Portal Submission)
							</CardTitle>
							<CardDescription className="text-xs">
								Link a case above and record the new 15-digit Revised
								Acknowledgement Number once e-Filed.
							</CardDescription>
						</CardHeader>
						<CardContent className="flex flex-col sm:flex-row gap-3 items-end">
							<div className="flex-1 w-full">
								<Label htmlFor="new-rev-ack" className="text-xs">
									New 15-Digit Revised Acknowledgement No. (optional for draft)
								</Label>
								<Input
									id="new-rev-ack"
									maxLength={15}
									placeholder="15-digit ack number after filing on ITD portal"
									value={revisedAckNumber}
									onChange={(e) =>
										setRevisedAckNumber(e.target.value.replace(/\D/g, ""))
									}
									className="font-mono mt-1"
								/>
							</div>
							<Button
								disabled={
									!linkedCaseId ||
									originalAckNumber.trim().length !== 15 ||
									saveToCaseMutation.isPending
								}
								onClick={() => saveToCaseMutation.mutate()}
								className="gap-2 shrink-0"
								data-testid="btn-save-revised-to-case"
							>
								<Save className="h-4 w-4" />
								{saveToCaseMutation.isPending
									? "Saving..."
									: "Save Revised Filing to Case"}
							</Button>
						</CardContent>
					</Card>
				</div>
			)}
		</div>
	);
}
