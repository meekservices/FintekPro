import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
	BarChart,
	Bar,
	XAxis,
	YAxis,
	CartesianGrid,
	Tooltip,
	Legend,
	ResponsiveContainer,
} from "recharts";
import {
	AlertTriangle,
	ArrowLeftRight,
	Calculator,
	CheckCircle2,
	ChevronDown,
	ChevronUp,
	Clock,
	CreditCard,
	Download,
	ExternalLink,
	FileCheck2,
	FileText,
	Info,
	Loader2,
	RefreshCw,
	ShieldAlert,
	Upload,
	ArrowRight,
	Building2,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { authedFetch } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";

const fmt = (v: number | null | undefined) =>
	`₹${Math.round(Number(v || 0)).toLocaleString("en-IN")}`;

export default function TaxITRCockpitPage(): React.ReactElement {
	const [, navigate] = useLocation();
	const { isAuthenticated } = useAuth();
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const [assessmentYear, setAssessmentYear] = useState("2026-27");
	const [panModalOpen, setPanModalOpen] = useState(false);
	const [reconModalOpen, setReconModalOpen] = useState(false);
	const [advTaxModalOpen, setAdvTaxModalOpen] = useState(false);
	const [challanModalOpen, setChallanModalOpen] = useState(false);
	const [docsModalFiling, setDocsModalFiling] = useState<any | null>(null);
	const [selectedNotice, setSelectedNotice] = useState<any | null>(null);
	const [noticeFilter, setNoticeFilter] = useState<"all" | "pending">("all");
	const [showFullHistory, setShowFullHistory] = useState(false);
	const [flipChart, setFlipChart] = useState(false);

	// 3-Column Advance Tax Planner state (zeroed defaults — populated from real draft or user input)
	const [advLines, setAdvLines] = useState([
		{ head: "Salary", pyIncome: 0, ytdAisIncome: 0, estimatedIncome: 0 },
		{ head: "BP Presumptive (u/s 58 / 44AD-44ADA)", pyIncome: 0, ytdAisIncome: 0, estimatedIncome: 0 },
		{ head: "BP Regular (Non-Presumptive)", pyIncome: 0, ytdAisIncome: 0, estimatedIncome: 0 },
		{ head: "Capital Gains", pyIncome: 0, ytdAisIncome: 0, estimatedIncome: 0 },
		{ head: "Other Sources", pyIncome: 0, ytdAisIncome: 0, estimatedIncome: 0 },
		{ head: "Virtual Digital Assets (§115BBH)", pyIncome: 0, ytdAisIncome: 0, estimatedIncome: 0 },
	]);
	const [advTds, setAdvTds] = useState("0");
	const [advOldDed, setAdvOldDed] = useState("0");
	const [advMatAmtCredit, setAdvMatAmtCredit] = useState("0");
	const [include234C, setInclude234C] = useState(true);
	const [isPresumptiveAdv, setIsPresumptiveAdv] = useState(false);
	const [advPlanResult, setAdvPlanResult] = useState<any | null>(null);

	// Challan 280 Modal state
	const [challanMinorHead, setChallanMinorHead] = useState("300");
	const [challanMode, setChallanMode] = useState("netbanking");
	const [challanTax, setChallanTax] = useState("0");
	const [challanSurcharge, setChallanSurcharge] = useState("0");
	const [challanCess, setChallanCess] = useState("0");
	const [challanInterest, setChallanInterest] = useState("0");
	const [challanPenalty, setChallanPenalty] = useState("0");
	const [challanOthers, setChallanOthers] = useState("0");

	const { data: cockpitResp, isLoading } = useQuery<any>({
		queryKey: ["/api/tax/cockpit/summary", assessmentYear],
		queryFn: async () => {
			const r = await authedFetch(
				`/api/tax/cockpit/summary?ay=${encodeURIComponent(assessmentYear)}`,
			);
			return r.json();
		},
		enabled: isAuthenticated,
	});

	const syncMutation = useMutation({
		mutationFn: async () => {
			const r = await authedFetch("/api/tax/cockpit/sync-portal", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ assessmentYear }),
			});
			return r.json();
		},
		onSuccess: (res) => {
			queryClient.invalidateQueries({ queryKey: ["/api/tax/cockpit/summary"] });
			toast({
				title: "Portal Data Refreshed",
				description: res?.data?.note || "AIS, TIS, and Form 26AS checked.",
			});
		},
	});

	const runAdvanceTaxPlan = async (autoFillFromPy = false) => {
		try {
			const r = await authedFetch("/api/tax/cockpit/advance-tax-plan", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					assessmentYear: "2027-28",
					autoFillFromPy,
					include234CInterest: include234C,
					isPresumptive44ADOr44ADA: isPresumptiveAdv,
					lines: advLines,
					oldRegimeDeductions: Number(advOldDed) || 0,
					estimatedTdsTcs: Number(advTds) || 0,
				}),
			});
			const json = await r.json();
			if (json?.success) {
				setAdvPlanResult(json.data);
				if (autoFillFromPy) {
					setAdvLines(json.data.resolvedLines);
				}
			}
		} catch {
			toast({
				title: "Calculation Failed",
				description: "Unable to compute Advance Tax plan.",
				variant: "destructive",
			});
		}
	};

	const handleAuditJsonUpload = async (file: File) => {
		try {
			const text = await file.text();
			const parsed = JSON.parse(text);
			const r = await authedFetch("/api/tax/cockpit/import/audit-json", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(parsed),
			});
			const json = await r.json();
			if (json?.success) {
				toast({
					title: `${json.data.detectedType === "TRIAL_BALANCE" ? "Trial Balance" : "Tax Audit JSON"} Imported`,
					description: `Section: ${json.data.auditSection} · UDIN: ${json.data.udin || "N/A"} · ${json.data.trialBalanceCount} ledger rows mapped.`,
				});
			}
		} catch {
			toast({
				title: "Invalid JSON",
				description: "Upload a valid Tax Audit or Trial Balance JSON file.",
				variant: "destructive",
			});
		}
	};

	const challanTotal =
		(Number(challanTax) || 0) +
		(Number(challanSurcharge) || 0) +
		(Number(challanCess) || 0) +
		(Number(challanInterest) || 0) +
		(Number(challanPenalty) || 0) +
		(Number(challanOthers) || 0);

	const submitChallan = async () => {
		try {
			const r = await authedFetch("/api/tax/challan/prepare", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					assessmentYear,
					minorHead: challanMinorHead,
					paymentMode: challanMode,
					tax: Number(challanTax) || 0,
					surcharge: Number(challanSurcharge) || 0,
					cess: Number(challanCess) || 0,
					interest: Number(challanInterest) || 0,
					penalty: Number(challanPenalty) || 0,
					others: Number(challanOthers) || 0,
					amount: challanTotal,
				}),
			});
			const json = await r.json();
			toast({
				title: json?.success ? "Challan Prepared" : "Challan Request Logged",
				description: `Total payable: ${fmt(challanTotal)}. Proceed on the IT e-Pay Tax portal to complete payment.`,
			});
			setChallanModalOpen(false);
		} catch {
			toast({
				title: "Error Preparing Challan",
				variant: "destructive",
			});
		}
	};

	const summary = cockpitResp?.data;
	const profile = summary?.profile;
	const dualAct = summary?.dualAct;
	const recon = summary?.taxCreditReconciliation;
	const notices = (summary?.notices || []).filter((n: any) =>
		noticeFilter === "pending" ? n.status.toLowerCase().includes("pend") : true,
	);

	if (!isAuthenticated) {
		return (
			<div className="container mx-auto p-6 max-w-2xl" data-testid="page-itr-cockpit-auth-gate">
				<Card>
					<CardHeader>
						<CardTitle>Sign in to access your 360° ITR Cockpit</CardTitle>
						<CardDescription>
							View your real filed returns, AIS/Form 26AS reconciliation, Advance Tax planner, and prior-year ITR health checks.
						</CardDescription>
					</CardHeader>
					<CardContent className="flex flex-wrap gap-3">
						<Button onClick={() => navigate("/auth")} className="gap-1.5">
							Sign In / Register <ArrowRight className="h-4 w-4" />
						</Button>
						<Button variant="outline" onClick={() => navigate("/tax/itr")}>
							Back to ITR Overview
						</Button>
					</CardContent>
				</Card>
			</div>
		);
	}

	return (
		<div className="container mx-auto p-4 sm:p-6 space-y-5 max-w-7xl" data-testid="page-itr-cockpit">
			{/* Top Assessee Context Bar */}
			<Card className="border-primary/20 bg-gradient-to-r from-slate-50 via-blue-50/60 to-indigo-50/50 dark:from-slate-900 dark:via-blue-950/30 dark:to-indigo-950/30">
				<CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
					<div className="space-y-1">
						<div className="flex items-center gap-2 flex-wrap">
							<h1 className="text-xl font-bold tracking-tight">
								{profile?.assesseeName || "Assessee ITR Cockpit"}
							</h1>
							<Badge variant="outline" className="font-mono text-xs">
								PAN: {profile?.panMasked || "XXXXX0000X"}
							</Badge>
							<Button
								variant="ghost"
								size="icon"
								className="h-6 w-6"
								title="PAN Insights"
								onClick={() => setPanModalOpen(true)}
							>
								<Info className="h-4 w-4 text-primary" />
							</Button>
							<Badge className="bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200 text-[11px]">
								{profile?.entityStatus || "Individual"} |{" "}
								{profile?.residentialStatus || "Resident"}
							</Badge>
							{dualAct?.usesTaxYearTerminology && (
								<Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200 text-[11px]">
									{dualAct.taxYearLabel} (IT Act 2025)
								</Badge>
							)}
						</div>
						<p className="text-xs text-muted-foreground">
							{dualAct?.primaryActLabel || "Income Tax Act, 1961 / 2025 Dual-Act Readiness"}
						</p>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<Select value={assessmentYear} onValueChange={setAssessmentYear}>
							<SelectTrigger className="h-8 w-36 text-xs bg-background">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="2024-25">AY 2024-25</SelectItem>
								<SelectItem value="2025-26">AY 2025-26</SelectItem>
								<SelectItem value="2026-27">AY 2026-27</SelectItem>
								<SelectItem value="2027-28">AY 2027-28 (TY 26-27)</SelectItem>
							</SelectContent>
						</Select>

						<Button
							variant="outline"
							size="sm"
							className="h-8 text-xs gap-1.5"
							disabled={syncMutation.isPending}
							onClick={() => syncMutation.mutate()}
						>
							<RefreshCw
								className={`h-3.5 w-3.5 ${syncMutation.isPending ? "animate-spin" : ""}`}
							/>
							Refresh Portal Data
						</Button>

						<a
							href="https://eportal.incometax.gov.in"
							target="_blank"
							rel="noreferrer"
						>
							<Button variant="ghost" size="sm" className="h-8 text-xs gap-1">
								IT Portal <ExternalLink className="h-3 w-3" />
							</Button>
						</a>
					</div>
				</CardContent>
			</Card>

			{isLoading && (
				<div className="py-12 text-center text-muted-foreground text-sm">
					<Loader2 className="h-6 w-6 animate-spin mx-auto mb-2" />
					Loading 360° assessee tax cockpit...
				</div>
			)}

			{/* Honest AIS / 26AS Import Banner when no portal snapshot is loaded */}
			{summary && summary.aisSynced === false && (
				<Alert className="border-blue-300 bg-blue-50 dark:bg-blue-950/30">
					<Info className="h-4 w-4 text-blue-600" />
					<AlertTitle className="text-sm font-semibold text-blue-900 dark:text-blue-200">
						AIS / Form 26AS not yet imported
					</AlertTitle>
					<AlertDescription className="text-xs flex flex-wrap items-center justify-between gap-2 text-blue-800 dark:text-blue-300">
						<span>
							Upload your ITD <code>prefill.json</code> or AIS / Form 26AS in Return Workspace to reconcile tax credits and check for mismatches.
						</span>
						<Button
							size="sm"
							variant="outline"
							className="h-7 text-xs border-blue-400"
							onClick={() => navigate("/tax/itr/self")}
						>
							Import in Return Workspace
						</Button>
					</AlertDescription>
				</Alert>
			)}

			{/* Proactive AIS / 26AS Tax-Credit Mismatch Banner */}
			{recon?.hasUnclaimedCreditAlert && (
				<Alert className="border-amber-400 bg-amber-50 dark:bg-amber-950/40">
					<AlertTriangle className="h-4 w-4 text-amber-600" />
					<AlertTitle className="text-sm font-semibold text-amber-900 dark:text-amber-200">
						Unclaimed Tax Credit Detected ({fmt(recon.unclaimedDeltaInr)})
					</AlertTitle>
					<AlertDescription className="text-xs flex flex-wrap items-center justify-between gap-2 text-amber-800 dark:text-amber-300">
						<span>{recon.alertMessage}</span>
						<Button
							size="sm"
							variant="outline"
							className="h-7 text-xs border-amber-500"
							onClick={() => setReconModalOpen(true)}
						>
							Review Section-Wise Diff
						</Button>
					</AlertDescription>
				</Alert>
			)}

			{/* Quick Action Bar */}
			<div className="flex flex-wrap items-center gap-2">
				<Button
					size="sm"
					onClick={() => {
						setAdvTaxModalOpen(true);
						runAdvanceTaxPlan(false);
					}}
					className="gap-1.5"
				>
					<Calculator className="h-4 w-4" /> Advance Tax Planner
				</Button>
				<Button
					size="sm"
					variant="outline"
					onClick={() => setChallanModalOpen(true)}
					className="gap-1.5"
				>
					<CreditCard className="h-4 w-4" /> Pay Challan
				</Button>
				<Button
					size="sm"
					variant="outline"
					onClick={() => setReconModalOpen(true)}
					className="gap-1.5"
				>
					<ArrowLeftRight className="h-4 w-4" /> AIS / 26AS Credit Diff
				</Button>
				<Button
					size="sm"
					variant="secondary"
					onClick={() => navigate("/tax/itr/self")}
					className="gap-1.5 ml-auto"
				>
					Open Return Workspace <ArrowRight className="h-4 w-4" />
				</Button>
			</div>

			{/* 2-Column Upper Grid */}
			<div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
				{/* Left Column: Audit Summary + Income vs Tax Chart */}
				<div className="lg:col-span-5 space-y-5">
					<Card>
						<CardHeader className="pb-2">
							<CardTitle className="text-base flex items-center justify-between">
								<span className="flex items-center gap-2">
									<FileCheck2 className="h-4 w-4 text-primary" /> Audit Summary
								</span>
								<Badge variant="outline">
									{summary?.auditSummary?.status || "Audit not started"}
								</Badge>
							</CardTitle>
							<CardDescription className="text-xs">
								Tax Audit (Form 3CA/3CB/3CD), Trial Balance mapping & UDIN history
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-3">
							<div className="flex flex-wrap gap-2">
								<Button
									size="sm"
									variant="outline"
									className="text-xs h-8"
									onClick={() => navigate("/tax/itr/audit")}
								>
									Prepare Audit
								</Button>
								<label className="cursor-pointer">
									<input
										type="file"
										accept=".json"
										className="hidden"
										onChange={(e) => {
											const f = e.target.files?.[0];
											if (f) handleAuditJsonUpload(f);
										}}
									/>
									<span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-medium hover:bg-muted">
										<Upload className="h-3.5 w-3.5" /> Import Audit / TB JSON
									</span>
								</label>
							</div>
							{(summary?.auditSummary?.udinHistory || []).length > 0 && (
								<div className="border-t pt-2 space-y-1.5">
									{summary.auditSummary.udinHistory.map((u: any) => (
										<div
											key={u.id}
											className="flex items-center justify-between text-xs"
										>
											<span className="font-mono">{u.udin}</span>
											<Badge variant="secondary" className="text-[10px]">
												{u.documentType}
											</Badge>
										</div>
									))}
								</div>
							)}
						</CardContent>
					</Card>

					<Card>
						<CardHeader className="pb-2">
							<CardTitle className="text-base flex items-center justify-between">
								<span>Income vs Tax</span>
								<Button
									variant="ghost"
									size="sm"
									className="h-7 text-xs gap-1"
									onClick={() => setFlipChart((p) => !p)}
								>
									<ArrowLeftRight className="h-3.5 w-3.5" /> Flip Chart
								</Button>
							</CardTitle>
						</CardHeader>
						<CardContent className="h-56">
							<ResponsiveContainer width="100%" height="100%">
								<BarChart
									data={summary?.incomeVsTaxSeries || []}
									layout={flipChart ? "horizontal" : "vertical"}
								>
									<CartesianGrid strokeDasharray="3 3" opacity={0.3} />
									{flipChart ? (
										<>
											<XAxis dataKey="assessmentYear" tick={{ fontSize: 11 }} />
											<YAxis tick={{ fontSize: 11 }} />
										</>
									) : (
										<>
											<XAxis type="number" tick={{ fontSize: 11 }} />
											<YAxis
												type="category"
												dataKey="assessmentYear"
												width={72}
												tick={{ fontSize: 11 }}
											/>
										</>
									)}
									<Tooltip formatter={(val: number) => fmt(val)} />
									<Legend />
									<Bar dataKey="totalIncome" name="Total Income" fill="#2563eb" radius={3} />
									<Bar dataKey="totalTax" name="Tax" fill="#f59e0b" radius={3} />
								</BarChart>
							</ResponsiveContainer>
						</CardContent>
					</Card>
				</div>

				{/* Right Column: ITR Summary + Multi-Year CPC Timeline */}
				<Card className="lg:col-span-7">
					<CardHeader className="pb-3">
						<CardTitle className="text-base flex items-center justify-between">
							<span className="flex items-center gap-2">
								<FileText className="h-4 w-4 text-primary" /> ITR Summary
							</span>
							<Badge variant="outline">
								AY {summary?.itrSummary?.currentAy?.assessmentYear || assessmentYear}
							</Badge>
						</CardTitle>
					</CardHeader>
					<CardContent className="space-y-4">
						{[
							{ label: "CURRENT AY", block: summary?.itrSummary?.currentAy },
							{ label: "PREVIOUS AY", block: summary?.itrSummary?.previousAy },
						].map(({ label, block }) => (
							<div key={label} className="space-y-2">
								<div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
									<span>
										{label} · AY {block?.assessmentYear || "—"}
									</span>
									<span>{block?.filingsCount || 0} filing(s)</span>
								</div>

								<div className="flex flex-wrap gap-2">
									<Button
										size="sm"
										variant="outline"
										className="h-7 text-xs"
										onClick={() => navigate("/tax/itr/self")}
									>
										+ File Revised (u/s 139(5))
									</Button>
									{block?.itrUEligibility?.eligible && (
										<Button
											size="sm"
											variant="outline"
											className="h-7 text-xs border-indigo-300"
											onClick={() => navigate("/tax/itr/self")}
										>
											+ File ITR-U (u/s 139(8A)) · Until{" "}
											{block.itrUEligibility.availableUntil}
										</Button>
									)}
								</div>

								{(block?.filings || []).length === 0 ? (
									<div className="p-3 rounded border border-dashed text-xs text-muted-foreground">
										No filed return found for AY {block?.assessmentYear}. Start a
										new return from the Return Workspace.
									</div>
								) : (
									block.filings.map((f: any) => (
										<div
											key={f.id}
											className="p-3 rounded-lg border bg-background flex flex-wrap items-center justify-between gap-3"
										>
											<div className="space-y-0.5 text-xs">
												<div className="flex items-center gap-2">
													<span className="font-semibold">
														{f.returnType} · {f.itrForm}
													</span>
													<Badge
														className={
															f.status.includes("Verified")
																? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
																: "bg-slate-100 text-slate-700"
														}
													>
														{f.status}
													</Badge>
												</div>
												<p className="text-muted-foreground">
													{f.cpcStatus} · Regime: {String(f.taxRegime).toUpperCase()}
												</p>
											</div>
											<div className="flex items-center gap-2">
												<Button
													size="sm"
													variant="outline"
													className="h-7 text-xs"
													onClick={() => setDocsModalFiling(f)}
												>
													Documents
												</Button>
												<Button
													size="sm"
													className="h-7 text-xs"
													onClick={() => navigate("/tax/itr/self")}
												>
													Open
												</Button>
											</div>
										</div>
									))
								)}
							</div>
						))}

						{/* Expandable Multi-Year CPC Processing Timeline */}
						<div className="border-t pt-3">
							<button
								type="button"
								onClick={() => setShowFullHistory((p) => !p)}
								className="w-full flex items-center justify-between text-xs font-semibold text-primary hover:underline"
							>
								<span>View all previous years CPC lifecycle timeline</span>
								{showFullHistory ? (
									<ChevronUp className="h-4 w-4" />
								) : (
									<ChevronDown className="h-4 w-4" />
								)}
							</button>
							{showFullHistory && (
								<div className="mt-3 space-y-3">
									{(summary?.itrSummary?.historyTimeline || []).length === 0 ? (
										<p className="text-xs text-muted-foreground">
											No historical returns recorded yet.
										</p>
									) : (
										summary.itrSummary.historyTimeline.map((h: any) => (
											<div key={h.id} className="p-3 rounded border space-y-2">
												<div className="flex items-center justify-between text-xs">
													<span className="font-semibold">
														AY {h.assessmentYear} ({h.itrForm})
													</span>
													<Badge variant="outline">{h.status}</Badge>
												</div>
												<div className="flex flex-wrap items-center gap-1.5 text-[11px]">
													{h.timeline.map((step: any, idx: number) => (
														<React.Fragment key={step.stepKey}>
															<span
																className={`px-2 py-0.5 rounded-full border ${
																	step.status === "completed"
																		? "bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
																		: step.status === "active"
																			? "bg-blue-50 border-blue-300 text-blue-800"
																			: "bg-muted text-muted-foreground"
																}`}
															>
																{step.label}
															</span>
															{idx < h.timeline.length - 1 && step.elapsedLabel && (
																<span className="text-[10px] text-muted-foreground">
																	({step.elapsedLabel}) →
																</span>
															)}
														</React.Fragment>
													))}
												</div>
											</div>
										))
									)}
								</div>
							)}
						</div>
					</CardContent>
				</Card>
			</div>

			{/* Mid-Page Notice & Order Widget */}
			<Card>
				<CardHeader className="pb-2">
					<div className="flex items-center justify-between flex-wrap gap-2">
						<CardTitle className="text-base flex items-center gap-2">
							<ShieldAlert className="h-4 w-4 text-amber-600" /> Notice and Order
						</CardTitle>
						<div className="inline-flex rounded border p-0.5 text-xs">
							<button
								type="button"
								onClick={() => setNoticeFilter("all")}
								className={`px-2.5 py-1 rounded ${noticeFilter === "all" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
							>
								All
							</button>
							<button
								type="button"
								onClick={() => setNoticeFilter("pending")}
								className={`px-2.5 py-1 rounded ${noticeFilter === "pending" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
							>
								Pending
							</button>
						</div>
					</div>
				</CardHeader>
				<CardContent>
					{notices.length === 0 ? (
						<div className="p-4 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
							<CheckCircle2 className="h-4 w-4 text-emerald-500" />
							No pending notices or demand orders found.
						</div>
					) : (
						<div className="overflow-x-auto">
							<table className="w-full text-xs">
								<thead>
									<tr className="border-b text-left text-muted-foreground">
										<th className="p-2">Ref / DIN</th>
										<th className="p-2">Notice Type</th>
										<th className="p-2">Issued</th>
										<th className="p-2">Due Date</th>
										<th className="p-2">Status</th>
										<th className="p-2 text-right">Action</th>
									</tr>
								</thead>
								<tbody>
									{notices.map((n: any) => (
										<tr key={n.id} className="border-b">
											<td className="p-2 font-mono">{n.refNo}</td>
											<td className="p-2">{n.noticeType}</td>
											<td className="p-2">{n.issuedDate || "—"}</td>
											<td className="p-2">{n.dueDate || "—"}</td>
											<td className="p-2">
												<Badge variant="outline">{n.status}</Badge>
											</td>
											<td className="p-2 text-right">
												<Button
													size="sm"
													variant="ghost"
													className="h-7 text-xs"
													onClick={() => setSelectedNotice(n)}
												>
													View Details
												</Button>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
				</CardContent>
			</Card>

			{/* Lower Dual Comparison Matrices */}
			<div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-base">
							Comparison with Last Assessment Year
						</CardTitle>
						<CardDescription className="text-xs">
							Standardized variance matrix across income, deductions, tax & interest
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-4">
						<div className="max-h-72 overflow-y-auto border rounded">
							<table className="w-full text-xs">
								<thead className="sticky top-0 bg-muted">
									<tr>
										<th className="p-2 text-left">Line Item</th>
										<th className="p-2 text-right">Current AY</th>
										<th className="p-2 text-right">Prev AY</th>
										<th className="p-2 text-right">Diff</th>
									</tr>
								</thead>
								<tbody>
									{(summary?.yoyComparison?.rows || []).map((row: any) => (
										<tr
											key={row.key}
											className={`border-t ${row.isBold ? "bg-muted/30 font-semibold" : ""}`}
										>
											<td className="p-2">{row.label}</td>
											<td className="p-2 text-right font-mono">{fmt(row.currentAy)}</td>
											<td className="p-2 text-right font-mono">{fmt(row.previousAy)}</td>
											<td className="p-2 text-right font-mono">{fmt(row.difference)}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
						<div className="h-44">
							<ResponsiveContainer width="100%" height="100%">
								<BarChart data={summary?.yoyComparison?.taxBreakupSeries || []}>
									<CartesianGrid strokeDasharray="3 3" opacity={0.3} />
									<XAxis dataKey="metric" tick={{ fontSize: 10 }} />
									<YAxis tick={{ fontSize: 10 }} />
									<Tooltip formatter={(val: number) => fmt(val)} />
									<Legend />
									<Bar dataKey="currentAy" name="Current AY" fill="#2563eb" />
									<Bar dataKey="previousAy" name="Previous AY" fill="#94a3b8" />
								</BarChart>
							</ResponsiveContainer>
						</div>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-base">
							Comparison between Return Versions
						</CardTitle>
						<CardDescription className="text-xs">
							Original vs Revised (u/s 139(5)) vs Updated (u/s 139(8A))
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-4">
						<div className="max-h-72 overflow-y-auto border rounded">
							<table className="w-full text-xs">
								<thead className="sticky top-0 bg-muted">
									<tr>
										<th className="p-2 text-left">Line Item</th>
										<th className="p-2 text-right">Original</th>
										<th className="p-2 text-right">Revised</th>
										<th className="p-2 text-right">Updated</th>
									</tr>
								</thead>
								<tbody>
									{(summary?.returnVersionDiff?.rows || []).map((row: any) => (
										<tr
											key={row.key}
											className={`border-t ${row.isBold ? "bg-muted/30 font-semibold" : ""}`}
										>
											<td className="p-2">{row.label}</td>
											<td className="p-2 text-right font-mono">{fmt(row.original)}</td>
											<td className="p-2 text-right font-mono">{fmt(row.revised)}</td>
											<td className="p-2 text-right font-mono">{fmt(row.updated)}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
						<div className="h-44">
							<ResponsiveContainer width="100%" height="100%">
								<BarChart data={summary?.returnVersionDiff?.incomeVsTaxSeries || []}>
									<CartesianGrid strokeDasharray="3 3" opacity={0.3} />
									<XAxis dataKey="version" tick={{ fontSize: 10 }} />
									<YAxis tick={{ fontSize: 10 }} />
									<Tooltip formatter={(val: number) => fmt(val)} />
									<Legend />
									<Bar dataKey="netTotalIncome" name="Net Income" fill="#10b981" />
									<Bar dataKey="totalTax" name="Tax" fill="#f97316" />
								</BarChart>
							</ResponsiveContainer>
						</div>
					</CardContent>
				</Card>
			</div>

			{/* PAN Insights Modal */}
			<Dialog open={panModalOpen} onOpenChange={setPanModalOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<Building2 className="h-5 w-5 text-primary" /> PAN Profile Insights
						</DialogTitle>
						<DialogDescription>
							Quick snapshot of assessee identity and linked refund bank accounts
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3 text-xs">
						<div className="grid grid-cols-2 gap-2 p-3 rounded border bg-muted/30">
							<div>
								<span className="text-muted-foreground">Masked PAN</span>
								<p className="font-mono font-semibold">{profile?.panMasked}</p>
							</div>
							<div>
								<span className="text-muted-foreground">Status</span>
								<p className="font-semibold">
									{profile?.entityStatus} · {profile?.residentialStatus}
								</p>
							</div>
						</div>
						<div className="space-y-1.5">
							<p className="font-semibold">Linked Bank Accounts</p>
							{(profile?.linkedBankAccounts || []).length === 0 ? (
								<p className="text-muted-foreground">
									No bank accounts added to this return yet.
								</p>
							) : (
								profile.linkedBankAccounts.map((b: any, i: number) => (
									<div key={i} className="p-2 rounded border flex justify-between">
										<span>
											{b.bankName} ({b.accountMasked})
										</span>
										<span className="font-mono">{b.ifsc}</span>
									</div>
								))
							)}
						</div>
					</div>
				</DialogContent>
			</Dialog>

			{/* AIS / 26AS Reconciliation Modal */}
			<Dialog open={reconModalOpen} onOpenChange={setReconModalOpen}>
				<DialogContent className="max-w-2xl">
					<DialogHeader>
						<DialogTitle>Tax Credit Reconciliation (AIS / 26AS vs Computation)</DialogTitle>
						<DialogDescription>
							Section-wise comparison of TDS, TCS, Advance Tax, and Self-Assessment Tax
						</DialogDescription>
					</DialogHeader>
					<div className="overflow-x-auto border rounded">
						<table className="w-full text-xs">
							<thead className="bg-muted">
								<tr>
									<th className="p-2 text-left">Tax Paid</th>
									<th className="p-2 text-right">AIS / 26AS</th>
									<th className="p-2 text-right">Computation</th>
									<th className="p-2 text-right">Diff</th>
								</tr>
							</thead>
							<tbody>
								{(recon?.rows || []).map((r: any) => (
									<tr key={r.category} className="border-t">
										<td className="p-2">
											{r.category}{" "}
											<span className="text-muted-foreground text-[10px]">
												({r.section})
											</span>
										</td>
										<td className="p-2 text-right font-mono">{fmt(r.ais26AsAmount)}</td>
										<td className="p-2 text-right font-mono">{fmt(r.computationAmount)}</td>
										<td
											className={`p-2 text-right font-mono ${r.difference > 0 ? "text-amber-600 font-semibold" : ""}`}
										>
											{fmt(r.difference)}
										</td>
									</tr>
								))}
								<tr className="border-t bg-muted/40 font-bold">
									<td className="p-2">Total</td>
									<td className="p-2 text-right font-mono">{fmt(recon?.totalAis26As)}</td>
									<td className="p-2 text-right font-mono">{fmt(recon?.totalComputation)}</td>
									<td className="p-2 text-right font-mono">{fmt(recon?.totalDifference)}</td>
								</tr>
							</tbody>
						</table>
					</div>
				</DialogContent>
			</Dialog>

			{/* 3-Column Advance Tax Planner Modal */}
			<Dialog open={advTaxModalOpen} onOpenChange={setAdvTaxModalOpen}>
				<DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle>Advance Tax Planner (TY 2026-27 / AY 2027-28)</DialogTitle>
						<DialogDescription>
							Compare Prior Year, YTD AIS, and Estimated Income with side-by-side New vs Old quarterly installments (Sec 234C / Sec 425).
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-4 text-xs">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="flex items-center gap-2">
								<Button size="sm" variant="outline" onClick={() => runAdvanceTaxPlan(true)}>
									Auto-fill from P.Y. Income
								</Button>
								<Button size="sm" onClick={() => runAdvanceTaxPlan(false)}>
									Recalculate
								</Button>
							</div>
							<div className="flex flex-wrap items-center gap-4">
								<div className="flex items-center gap-2">
									<Switch checked={isPresumptiveAdv} onCheckedChange={setIsPresumptiveAdv} />
									<Label className="text-xs">Presumptive 44AD/44ADA (Single Mar 15)</Label>
								</div>
								<div className="flex items-center gap-2">
									<Switch checked={include234C} onCheckedChange={setInclude234C} />
									<Label className="text-xs">With 234C / 425 Interest</Label>
								</div>
							</div>
						</div>

						<div className="border rounded overflow-x-auto">
							<table className="w-full">
								<thead className="bg-muted">
									<tr>
										<th className="p-2 text-left">Income Head</th>
										<th className="p-2 text-right">P.Y. Income</th>
										<th className="p-2 text-right">YTD AIS</th>
										<th className="p-2 text-right">Estimated Income</th>
									</tr>
								</thead>
								<tbody>
									{advLines.map((line, i) => (
										<tr key={line.head} className="border-t">
											<td className="p-2 font-medium">{line.head}</td>
											<td className="p-2 text-right font-mono">{fmt(line.pyIncome)}</td>
											<td className="p-2 text-right font-mono">{fmt(line.ytdAisIncome)}</td>
											<td className="p-2 text-right">
												<Input
													type="number"
													className="h-7 w-32 ml-auto text-right text-xs"
													value={line.estimatedIncome}
													onChange={(e) => {
														const next = [...advLines];
														next[i] = { ...line, estimatedIncome: Number(e.target.value) || 0 };
														setAdvLines(next);
													}}
												/>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>

						<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
							<div>
								<Label className="text-xs">Estimated TDS/TCS Credit</Label>
								<Input
									type="number"
									className="h-8 text-xs mt-1"
									value={advTds}
									onChange={(e) => setAdvTds(e.target.value)}
								/>
							</div>
							<div>
								<Label className="text-xs">Old Regime Deductions</Label>
								<Input
									type="number"
									className="h-8 text-xs mt-1"
									value={advOldDed}
									onChange={(e) => setAdvOldDed(e.target.value)}
								/>
							</div>
							<div>
								<Label className="text-xs">MAT / AMT Credit (115JD)</Label>
								<Input
									type="number"
									className="h-8 text-xs mt-1"
									value={advMatAmtCredit}
									onChange={(e) => setAdvMatAmtCredit(e.target.value)}
								/>
							</div>
						</div>

						{advPlanResult && (
							<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
								{[advPlanResult.newRegime, advPlanResult.oldRegime].map((reg: any) => (
									<div key={reg.regime} className="p-3 rounded border space-y-2">
										<div className="flex justify-between items-center">
											<span className="font-semibold uppercase">{reg.regime} Regime</span>
											<Badge>Tax: {fmt(reg.grossTaxWithCess)}</Badge>
										</div>
										<div className="space-y-1">
											{reg.installments.map((q: any) => (
												<div key={q.quarter} className="flex justify-between border-t pt-1">
													<span>
														{q.quarter} ({q.dueDate})
													</span>
													<span className="font-mono">
														Due: {fmt(q.cumulativeDue)}
														{q.interest234C > 0 ? ` (+${fmt(q.interest234C)} int)` : ""}
													</span>
												</div>
											))}
										</div>
									</div>
								))}
							</div>
						)}
					</div>
				</DialogContent>
			</Dialog>

			{/* Pay Challan 280 Modal */}
			<Dialog open={challanModalOpen} onOpenChange={setChallanModalOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>Pay Challan 280</DialogTitle>
						<DialogDescription>
							Prepare Self-Assessment or Advance Tax challan breakdown.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3 text-xs">
						<div className="grid grid-cols-2 gap-2">
							<div>
								<Label className="text-xs">Type of Payment (Minor Head)</Label>
								<Select value={challanMinorHead} onValueChange={setChallanMinorHead}>
									<SelectTrigger className="h-8 text-xs mt-1">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="100">100 - Advance Tax</SelectItem>
										<SelectItem value="300">300 - Self Assessment Tax</SelectItem>
										<SelectItem value="400">400 - Regular Assessment</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div>
								<Label className="text-xs">Mode</Label>
								<Select value={challanMode} onValueChange={setChallanMode}>
									<SelectTrigger className="h-8 text-xs mt-1">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="netbanking">Net Banking</SelectItem>
										<SelectItem value="upi">UPI</SelectItem>
										<SelectItem value="rtgs">RTGS / NEFT</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
						<div className="grid grid-cols-2 gap-2">
							{[
								["Tax", challanTax, setChallanTax],
								["Surcharge", challanSurcharge, setChallanSurcharge],
								["Cess", challanCess, setChallanCess],
								["Interest", challanInterest, setChallanInterest],
								["Penalty", challanPenalty, setChallanPenalty],
								["Others", challanOthers, setChallanOthers],
							].map(([label, val, setter]: any) => (
								<div key={label}>
									<Label className="text-xs">{label}</Label>
									<Input
										type="number"
										className="h-8 text-xs mt-1"
										value={val}
										onChange={(e) => setter(e.target.value)}
									/>
								</div>
							))}
						</div>
						<div className="p-2.5 rounded border bg-muted/40 flex justify-between font-bold text-sm">
							<span>Total Payable</span>
							<span className="font-mono">{fmt(challanTotal)}</span>
						</div>
						<Button className="w-full" onClick={submitChallan}>
							Prepare & Pay Now
						</Button>
					</div>
				</DialogContent>
			</Dialog>

			{/* Per-Filing Documents Vault Modal */}
			<Dialog open={Boolean(docsModalFiling)} onOpenChange={() => setDocsModalFiling(null)}>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle>
							Filing Documents — {docsModalFiling?.itrForm} ({docsModalFiling?.returnType})
						</DialogTitle>
						<DialogDescription>
							Ack No: {docsModalFiling?.ackNumber || "Draft (not yet filed)"}
						</DialogDescription>
					</DialogHeader>
					<div className="divide-y border rounded text-xs">
						{(docsModalFiling?.documents || []).map((docItem: any) => (
							<div key={docItem.key} className="p-2.5 flex items-center justify-between">
								<span>{docItem.label}</span>
								<Button
									size="sm"
									variant="outline"
									className="h-7 text-xs gap-1"
									disabled={!docItem.available}
									onClick={() => navigate("/tax/itr/self")}
								>
									<Download className="h-3 w-3" />
									{docItem.available ? "View" : "Pending"}
								</Button>
							</div>
						))}
					</div>
				</DialogContent>
			</Dialog>

			{/* Notice Details Drawer */}
			<Sheet open={Boolean(selectedNotice)} onOpenChange={() => setSelectedNotice(null)}>
				<SheetContent>
					<SheetHeader>
						<SheetTitle>Notice Details</SheetTitle>
						<SheetDescription>
							Section {selectedNotice?.section} · AY {selectedNotice?.assessmentYear}
						</SheetDescription>
					</SheetHeader>
					{selectedNotice && (
						<div className="mt-4 space-y-3 text-xs">
							<div className="p-3 rounded border space-y-1.5">
								<p>
									<span className="text-muted-foreground">DIN / Ref No:</span>{" "}
									<span className="font-mono font-semibold">{selectedNotice.refNo}</span>
								</p>
								<p>
									<span className="text-muted-foreground">Type:</span>{" "}
									{selectedNotice.noticeType}
								</p>
								<p>
									<span className="text-muted-foreground">Issued:</span>{" "}
									{selectedNotice.issuedDate || "—"}
								</p>
								<p>
									<span className="text-muted-foreground">Due Date:</span>{" "}
									{selectedNotice.dueDate || "—"}
								</p>
								<p>
									<span className="text-muted-foreground">Rectification Rights:</span>{" "}
									{selectedNotice.rectificationRights}
								</p>
							</div>
							<Button
								className="w-full"
								onClick={() => {
									setSelectedNotice(null);
									navigate("/tax/notices");
								}}
							>
								Open Notice Resolution Desk
							</Button>
						</div>
					)}
				</SheetContent>
			</Sheet>
		</div>
	);
}
