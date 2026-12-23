import React, { useEffect, useState } from "react";
import { Download, FileText, Mail, Loader2, Settings2 } from "lucide-react";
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
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { authedFetch } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

export interface ComputationStudioInput {
	assesseeName: string;
	panMasked: string;
	assessmentYear: string;
	itrForm: string;
	taxRegime: "new" | "old";
	filingSection?: string;
	residentialStatus?: string;
	incomeHeads: {
		grossSalary: number;
		standardDeduction: number;
		netSalary: number;
		houseProperty: number;
		businessProfession: number;
		capitalGainsStcg: number;
		capitalGainsLtcg: number;
		otherSources: number;
	};
	deductionsChapter6A: Array<{
		section: string;
		claimed: number;
		eligible: number;
	}>;
	slabBreakdown: Array<{
		slabRange: string;
		ratePercent: number;
		taxableAmount: number;
		taxAmount: number;
	}>;
	specialRateBreakdown: Array<{
		label: string;
		ratePercent: number;
		taxableAmount: number;
		taxAmount: number;
	}>;
	taxSummary: {
		grossTotalIncome: number;
		totalDeductions: number;
		totalIncomeRounded288A: number;
		normalSlabTax: number;
		specialRateTax: number;
		rebate87A: number;
		surcharge: number;
		cess: number;
		grossTaxLiability: number;
		tdsTcsCredit: number;
		advanceTaxPaid: number;
		selfAssessmentTaxPaid: number;
		interest234A: number;
		interest234B: number;
		interest234C: number;
		fee234F: number;
		netTaxPayable: number;
		netRefundDue: number;
	};
}

interface ITRComputationStudioProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	input: ComputationStudioInput;
	onConfigureSection?: (sectionKey: string) => void;
	onOpenAmtSchedule?: () => void;
}

const fmt = (v: number) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;

export const ITRComputationStudio: React.FC<ITRComputationStudioProps> = ({
	open,
	onOpenChange,
	input,
	onConfigureSection,
	onOpenAmtSchedule,
}) => {
	const { toast } = useToast();
	const [mode, setMode] = useState<"main" | "mini">("main");
	const [fontSize, setFontSize] = useState<"sm" | "md" | "lg">("md");
	const [model, setModel] = useState<any | null>(null);
	const [loading, setLoading] = useState(false);
	const [exporting, setExporting] = useState<"pdf" | "docx" | null>(null);
	const [emailTo, setEmailTo] = useState("");
	const [emailing, setEmailing] = useState(false);

	useEffect(() => {
		if (!open) return;
		let active = true;
		setLoading(true);
		authedFetch("/api/tax/cockpit/computation/preview", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(input),
		})
			.then((r) => r.json())
			.then((json) => {
				if (active && json?.success) setModel(json.data);
			})
			.catch(() => {})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => {
			active = false;
		};
	}, [open, input]);

	const handleDownload = async (format: "pdf" | "docx") => {
		setExporting(format);
		try {
			const resp = await authedFetch("/api/tax/cockpit/computation/export", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ format, mode, fontSize, computation: input }),
			});
			if (!resp.ok) throw new Error("Export failed");
			const blob = await resp.blob();
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = `Computation_AY${input.assessmentYear}_${mode}.${format}`;
			a.click();
			URL.revokeObjectURL(url);
			toast({
				title: `${format.toUpperCase()} Downloaded`,
				description: `Computation (${mode} view) exported successfully.`,
			});
		} catch {
			toast({
				title: "Export Failed",
				description: "Could not generate computation file.",
				variant: "destructive",
			});
		} finally {
			setExporting(null);
		}
	};

	const handleEmail = async () => {
		if (!emailTo.includes("@")) {
			toast({
				title: "Enter Valid Email",
				description: "Provide the client email address to send PDF.",
				variant: "destructive",
			});
			return;
		}
		setEmailing(true);
		try {
			const resp = await authedFetch("/api/tax/cockpit/computation/email", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ toEmail: emailTo, mode, computation: input }),
			});
			const json = await resp.json();
			if (!json?.success) throw new Error(json?.message || "Failed");
			toast({
				title: "Computation Sent",
				description: `Draft PDF emailed to ${emailTo}.`,
			});
			setEmailTo("");
		} catch (e: any) {
			toast({
				title: "Email Failed",
				description: e?.message || "Unable to send email",
				variant: "destructive",
			});
		} finally {
			setEmailing(false);
		}
	};

	const sizeClass =
		fontSize === "lg" ? "text-sm" : fontSize === "sm" ? "text-[11px]" : "text-xs";

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle className="flex items-center justify-between gap-2 flex-wrap">
						<span className="flex items-center gap-2">
							<FileText className="h-5 w-5 text-primary" />
							Computation of Income — AY {input.assessmentYear}
						</span>
						<div className="flex items-center gap-2">
							<Badge variant="outline">{input.itrForm}</Badge>
							<Badge>{input.taxRegime.toUpperCase()} Regime</Badge>
						</div>
					</DialogTitle>
					<DialogDescription>
						Audit-grade draft computation with slab tables, granular Sec
						234B/234C schedules, and PDF / Word (.docx) export.
					</DialogDescription>
				</DialogHeader>

				{/* Toolbar */}
				<div className="flex flex-wrap items-center justify-between gap-2 border rounded-md p-2.5 bg-muted/30">
					<div className="flex flex-wrap items-center gap-3">
						<div className="inline-flex rounded border bg-background p-0.5 text-xs">
							<button
								type="button"
								onClick={() => setMode("main")}
								className={`px-2.5 py-1 rounded ${mode === "main" ? "bg-primary text-primary-foreground font-medium" : "text-muted-foreground"}`}
							>
								Main Computation
							</button>
							<button
								type="button"
								onClick={() => setMode("mini")}
								className={`px-2.5 py-1 rounded ${mode === "mini" ? "bg-primary text-primary-foreground font-medium" : "text-muted-foreground"}`}
							>
								Mini Computation
							</button>
						</div>
						<Select
							value={fontSize}
							onValueChange={(v) => setFontSize(v as "sm" | "md" | "lg")}
						>
							<SelectTrigger className="h-8 w-28 text-xs">
								<SelectValue placeholder="Font size" />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="sm">Compact</SelectItem>
								<SelectItem value="md">Standard</SelectItem>
								<SelectItem value="lg">Large</SelectItem>
							</SelectContent>
						</Select>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						{onOpenAmtSchedule && (
							<Button
								size="sm"
								variant="outline"
								className="h-8 text-xs"
								onClick={onOpenAmtSchedule}
							>
								Schedule AMT & AMTC
							</Button>
						)}
						<Button
							size="sm"
							variant="outline"
							className="h-8 text-xs gap-1"
							disabled={exporting !== null}
							onClick={() => handleDownload("pdf")}
						>
							{exporting === "pdf" ? (
								<Loader2 className="h-3.5 w-3.5 animate-spin" />
							) : (
								<Download className="h-3.5 w-3.5" />
							)}
							PDF
						</Button>
						<Button
							size="sm"
							variant="outline"
							className="h-8 text-xs gap-1"
							disabled={exporting !== null}
							onClick={() => handleDownload("docx")}
						>
							{exporting === "docx" ? (
								<Loader2 className="h-3.5 w-3.5 animate-spin" />
							) : (
								<Download className="h-3.5 w-3.5" />
							)}
							Word (.docx)
						</Button>
						<div className="flex items-center gap-1">
							<Input
								value={emailTo}
								onChange={(e) => setEmailTo(e.target.value)}
								placeholder="client@email.com"
								className="h-8 w-40 text-xs"
							/>
							<Button
								size="sm"
								className="h-8 text-xs gap-1"
								disabled={emailing}
								onClick={handleEmail}
							>
								{emailing ? (
									<Loader2 className="h-3.5 w-3.5 animate-spin" />
								) : (
									<Mail className="h-3.5 w-3.5" />
								)}
								Email
							</Button>
						</div>
					</div>
				</div>

				{loading ? (
					<div className="py-12 text-center text-sm text-muted-foreground">
						<Loader2 className="h-6 w-6 animate-spin mx-auto mb-2" />
						Building computation sheet...
					</div>
				) : model ? (
					<div className={`space-y-4 ${sizeClass}`}>
						<div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded border bg-background">
							<div>
								<p className="text-muted-foreground">Assessee</p>
								<p className="font-semibold">{model.assesseeName}</p>
								<p className="font-mono text-muted-foreground">
									PAN: {model.panMasked}
								</p>
							</div>
							<div>
								<p className="text-muted-foreground">Assessment / Tax Year</p>
								<p className="font-semibold">
									AY {model.assessmentYear} / {model.taxYearLabel}
								</p>
								<p className="text-muted-foreground">{model.primaryActLabel}</p>
							</div>
							<div className="flex items-start justify-between">
								<div>
									<p className="text-muted-foreground">Net Settlement</p>
									<p className="font-bold text-base">
										{model.taxSummary.netRefundDue > 0
											? `Refund: ${fmt(model.taxSummary.netRefundDue)}`
											: `Payable: ${fmt(model.taxSummary.netTaxPayable)}`}
									</p>
								</div>
								{onConfigureSection && (
									<Button
										variant="ghost"
										size="icon"
										className="h-7 w-7"
										title="Configuration Settings"
										onClick={() => onConfigureSection("tax_calculation")}
									>
										<Settings2 className="h-4 w-4" />
									</Button>
								)}
							</div>
						</div>

						{/* Statement of Total Income */}
						<div className="rounded border overflow-hidden">
							<div className="bg-muted/50 px-3 py-2 font-semibold">
								Statement of Total Income
							</div>
							<table className="w-full">
								<tbody>
									{(model.incomeRows || []).map((row: any, idx: number) => (
										<tr
											key={`${row.head}-${idx}`}
											className={`border-t ${row.bold ? "bg-muted/20 font-semibold" : ""}`}
										>
											<td className="px-3 py-1.5">{row.head}</td>
											<td className="px-3 py-1.5 text-right font-mono">
												{fmt(row.amount)}
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>

						{mode === "main" && model.interestSchedules && (
							<>
								{/* Granular Sec 234C 5-Cutoff Table */}
								<div className="rounded border overflow-x-auto">
									<div className="bg-muted/50 px-3 py-2 font-semibold">
										Interest Schedule u/s 234C (5-Cutoff Quarterly Matrix)
									</div>
									<table className="w-full min-w-[600px]">
										<thead>
											<tr className="border-t text-left text-muted-foreground">
												<th className="px-3 py-1.5">Cutoff</th>
												<th className="px-3 py-1.5 text-right">Min %</th>
												<th className="px-3 py-1.5 text-right">Required</th>
												<th className="px-3 py-1.5 text-right">Paid</th>
												<th className="px-3 py-1.5 text-right">Shortfall</th>
												<th className="px-3 py-1.5 text-right">Interest 234C</th>
											</tr>
										</thead>
										<tbody>
											{model.interestSchedules.section234CCutoffs.map(
												(c: any) => (
													<tr key={c.cutoffKey} className="border-t">
														<td className="px-3 py-1.5 font-medium">
															{c.label}
														</td>
														<td className="px-3 py-1.5 text-right">
															{c.minRequiredPercent}%
														</td>
														<td className="px-3 py-1.5 text-right font-mono">
															{fmt(c.minRequiredAmount)}
														</td>
														<td className="px-3 py-1.5 text-right font-mono">
															{fmt(c.cumulativePaid)}
														</td>
														<td className="px-3 py-1.5 text-right font-mono">
															{fmt(c.shortfall)}
														</td>
														<td className="px-3 py-1.5 text-right font-mono">
															{fmt(c.interest234C)}
														</td>
													</tr>
												),
											)}
										</tbody>
									</table>
								</div>

								{/* Granular Sec 234B Monthly Ledger */}
								{model.interestSchedules.section234BLedger.length > 0 && (
									<div className="rounded border overflow-x-auto">
										<div className="bg-muted/50 px-3 py-2 font-semibold">
											Interest Schedule u/s 234B (Monthly Ledger)
										</div>
										<table className="w-full min-w-[500px]">
											<thead>
												<tr className="border-t text-left text-muted-foreground">
													<th className="px-3 py-1.5">Month</th>
													<th className="px-3 py-1.5 text-right">Principal</th>
													<th className="px-3 py-1.5 text-right">Rate</th>
													<th className="px-3 py-1.5 text-right">Interest</th>
													<th className="px-3 py-1.5 text-right">
														Closing Principal
													</th>
												</tr>
											</thead>
											<tbody>
												{model.interestSchedules.section234BLedger.map(
													(b: any) => (
														<tr key={b.monthLabel} className="border-t">
															<td className="px-3 py-1.5">{b.monthLabel}</td>
															<td className="px-3 py-1.5 text-right font-mono">
																{fmt(b.principal)}
															</td>
															<td className="px-3 py-1.5 text-right">
																{b.ratePercent}%
															</td>
															<td className="px-3 py-1.5 text-right font-mono">
																{fmt(b.interest)}
															</td>
															<td className="px-3 py-1.5 text-right font-mono">
																{fmt(b.closingPrincipal)}
															</td>
														</tr>
													),
												)}
											</tbody>
										</table>
									</div>
								)}
							</>
						)}

						<p className="text-[11px] italic text-muted-foreground border-t pt-2">
							{model.disclaimer} (Engine: {model.engine_version})
						</p>
					</div>
				) : null}
			</DialogContent>
		</Dialog>
	);
};
