import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
	AlertTriangle,
	CheckCircle2,
	Scale,
	ShieldAlert,
	Upload,
} from "lucide-react";

interface ReconLine {
	key: string;
	label: string;
	statutoryRef: string;
	aisTisAmount: number;
	form26AsAmount: number;
	booksReportedAmount: number;
	varianceVsGovt: number;
	status: "MATCH" | "LOW_VARIANCE" | "HIGH_DISCREPANCY" | "OMISSION_ALERT";
	caActionNote: string;
}

interface ReconReport {
	assessmentYear: string;
	overallStatus: "RECONCILED" | "ATTENTION_REQUIRED" | "HIGH_RISK_MISMATCH";
	summary: {
		totalGovtIncome: number;
		totalBooksIncome: number;
		netIncomeVariance: number;
		omissionAlertsCount: number;
		highDiscrepancyCount: number;
		lrsScheduleFaTriggered: boolean;
		tdsWithoutIncomeAlert: boolean;
	};
	lines: ReconLine[];
	disclaimer: string;
}

const BUCKET_FIELDS = [
	{ key: "salary", label: "Salary (Sec 192)" },
	{ key: "domesticDividends", label: "Domestic Dividends" },
	{ key: "foreignDividends", label: "Foreign Dividends" },
	{ key: "savingsInterest", label: "Savings Bank Interest" },
	{ key: "fdRdNcdInterest", label: "FD / RD / NCD Interest" },
	{ key: "stcg", label: "Short-Term Capital Gains" },
	{ key: "ltcg", label: "Long-Term Capital Gains" },
	{ key: "lrsRemittance", label: "Foreign LRS Remittance" },
	{ key: "tdsTotal", label: "Total TDS Credit" },
	{ key: "tcsTotal", label: "Total TCS Credit" },
] as const;

interface CAThreeWayReconDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/**
 * Deterministic 3-Way Reconciliation Dialog comparing AIS / TIS, Form 26AS,
 * and Books / Reported ITR figures prior to filing.
 */
export function CAThreeWayReconDialog({
	open,
	onOpenChange,
}: CAThreeWayReconDialogProps) {
	const { toast } = useToast();
	const [assessmentYear, setAssessmentYear] = useState("2026-27");
	const [aisJson, setAisJson] = useState<Record<string, unknown> | undefined>(
		undefined,
	);
	const [aisFileLabel, setAisFileLabel] = useState("");
	const [aisValues, setAisValues] = useState<Record<string, string>>({});
	const [f26Values, setF26Values] = useState<Record<string, string>>({});
	const [booksValues, setBooksValues] = useState<Record<string, string>>({});
	const [report, setReport] = useState<ReconReport | null>(null);

	const toNumericRecord = (src: Record<string, string>) => {
		const out: Record<string, number> = {};
		for (const [k, v] of Object.entries(src)) {
			if (v.trim() !== "") {
				const n = Number(v);
				if (Number.isFinite(n) && n >= 0) out[k] = n;
			}
		}
		return out;
	};

	const reconMutation = useMutation({
		mutationFn: async () =>
			(await apiRequest("/api/ca/reconciliation/three-way", {
				method: "POST",
				body: JSON.stringify({
					assessmentYear,
					aisJson,
					aisTis: toNumericRecord(aisValues),
					form26As: toNumericRecord(f26Values),
					booksReported: toNumericRecord(booksValues),
				}),
			})) as { success: boolean; data: ReconReport },
		onSuccess: (res) => {
			if (res?.data) setReport(res.data);
		},
		onError: (err: Error) => {
			toast({
				title: "Reconciliation failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const handleAisFileUpload = async (file?: File | null) => {
		if (!file) return;
		try {
			const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
			setAisJson(parsed);
			setAisFileLabel(file.name);
			toast({ title: `Loaded AIS/TIS JSON: ${file.name}` });
		} catch {
			toast({
				title: "Invalid JSON file",
				description: "Upload a valid ITD AIS/TIS JSON export.",
				variant: "destructive",
			});
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-5xl max-h-[88vh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<Scale className="h-5 w-5 text-indigo-600" />
						AIS / TIS / Form 26AS — 3-Way Reconciliation
					</DialogTitle>
					<DialogDescription>
						Compare AIS/TIS, Form 26AS, and Books/ITR figures side-by-side to
						catch omissions, s.143(1)(a) mismatches, and LRS → Schedule FA
						triggers before filing.
					</DialogDescription>
				</DialogHeader>

				<div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 bg-muted/20">
					<div className="flex items-center gap-3">
						<div className="space-y-1">
							<Label className="text-xs">Assessment Year</Label>
							<Input
								className="h-8 text-xs w-28"
								value={assessmentYear}
								onChange={(e) => setAssessmentYear(e.target.value)}
							/>
						</div>
						<div className="space-y-1">
							<Label className="text-xs">Optional ITD AIS/TIS JSON</Label>
							<div className="flex items-center gap-2">
								<label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs cursor-pointer hover:bg-muted/60">
									<Upload className="h-3.5 w-3.5" />
									{aisFileLabel || "Upload AIS JSON"}
									<input
										type="file"
										accept=".json,application/json"
										className="hidden"
										onChange={(e) => handleAisFileUpload(e.target.files?.[0])}
									/>
								</label>
							</div>
						</div>
					</div>
					<Button
						size="sm"
						className="h-8 text-xs"
						disabled={reconMutation.isPending}
						onClick={() => reconMutation.mutate()}
					>
						{reconMutation.isPending
							? "Reconciling..."
							: "Run 3-Way Reconciliation"}
					</Button>
				</div>

				{/* Compact 3-column input grid */}
				<div className="rounded-md border overflow-hidden">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead className="text-xs">Income / Tax Bucket</TableHead>
								<TableHead className="text-xs">AIS / TIS (₹)</TableHead>
								<TableHead className="text-xs">Form 26AS (₹)</TableHead>
								<TableHead className="text-xs">Books / ITR (₹)</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{BUCKET_FIELDS.map((b) => (
								<TableRow key={b.key}>
									<TableCell className="text-xs font-medium py-1.5">
										{b.label}
									</TableCell>
									<TableCell className="py-1">
										<Input
											className="h-7 text-xs font-mono"
											type="number"
											placeholder="0"
											value={aisValues[b.key] || ""}
											onChange={(e) =>
												setAisValues((p) => ({ ...p, [b.key]: e.target.value }))
											}
										/>
									</TableCell>
									<TableCell className="py-1">
										<Input
											className="h-7 text-xs font-mono"
											type="number"
											placeholder="0"
											value={f26Values[b.key] || ""}
											onChange={(e) =>
												setF26Values((p) => ({ ...p, [b.key]: e.target.value }))
											}
										/>
									</TableCell>
									<TableCell className="py-1">
										<Input
											className="h-7 text-xs font-mono"
											type="number"
											placeholder="0"
											value={booksValues[b.key] || ""}
											onChange={(e) =>
												setBooksValues((p) => ({
													...p,
													[b.key]: e.target.value,
												}))
											}
										/>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>

				{report && (
					<div className="space-y-3 pt-2 border-t">
						<div className="flex flex-wrap items-center gap-2 text-xs">
							<Badge
								variant={
									report.overallStatus === "RECONCILED"
										? "default"
										: report.overallStatus === "HIGH_RISK_MISMATCH"
											? "destructive"
											: "secondary"
								}
							>
								{report.overallStatus.replace(/_/g, " ")}
							</Badge>
							<Badge variant="outline">
								Govt Income: ₹
								{report.summary.totalGovtIncome.toLocaleString("en-IN")}
							</Badge>
							<Badge variant="outline">
								Books Income: ₹
								{report.summary.totalBooksIncome.toLocaleString("en-IN")}
							</Badge>
							<Badge variant="outline">
								Omissions: {report.summary.omissionAlertsCount}
							</Badge>
							{report.summary.lrsScheduleFaTriggered && (
								<Badge variant="destructive">LRS → Verify Schedule FA</Badge>
							)}
						</div>

						<div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/30 p-2 text-xs text-amber-900 dark:text-amber-200">
							<ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
							<span>{report.disclaimer}</span>
						</div>

						<Table>
							<TableHeader>
								<TableRow>
									<TableHead className="text-xs">Bucket</TableHead>
									<TableHead className="text-xs text-right">AIS/TIS</TableHead>
									<TableHead className="text-xs text-right">26AS</TableHead>
									<TableHead className="text-xs text-right">Books</TableHead>
									<TableHead className="text-xs text-right">Variance</TableHead>
									<TableHead className="text-xs">Status</TableHead>
									<TableHead className="text-xs">CA Action Note</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{report.lines.map((line) => (
									<TableRow key={line.key}>
										<TableCell className="text-xs font-medium">
											{line.label}
										</TableCell>
										<TableCell className="text-xs text-right font-mono">
											{line.aisTisAmount.toLocaleString("en-IN")}
										</TableCell>
										<TableCell className="text-xs text-right font-mono">
											{line.form26AsAmount.toLocaleString("en-IN")}
										</TableCell>
										<TableCell className="text-xs text-right font-mono">
											{line.booksReportedAmount.toLocaleString("en-IN")}
										</TableCell>
										<TableCell className="text-xs text-right font-mono">
											{line.varianceVsGovt.toLocaleString("en-IN")}
										</TableCell>
										<TableCell className="text-xs">
											{line.status === "MATCH" ? (
												<Badge variant="outline" className="text-[10px] gap-1">
													<CheckCircle2 className="h-3 w-3" /> MATCH
												</Badge>
											) : (
												<Badge
													variant={
														line.status === "LOW_VARIANCE"
															? "secondary"
															: "destructive"
													}
													className="text-[10px] gap-1"
												>
													<AlertTriangle className="h-3 w-3" />{" "}
													{line.status.replace(/_/g, " ")}
												</Badge>
											)}
										</TableCell>
										<TableCell className="text-xs text-muted-foreground">
											{line.caActionNote}
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
