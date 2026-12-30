import React, { useRef, useState } from "react";
import { useLocation } from "wouter";
import {
	CheckCircle2,
	Copy,
	Download,
	ExternalLink,
	FileJson,
	ShieldCheck,
	Sparkles,
	TrendingUp,
	UserCheck,
	AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { authedFetch } from "@/lib/queryClient";
import { useTax } from "@/pages/tax-itr/TaxContext";

interface DiyEasyFilingAssistantProps {
	mode: "quickstart" | "review";
}

/**
 * Plain-English DIY Self-Filing Assistant (`FintekPro`).
 * - `quickstart`: Zero-jargon life-events pills, 1-click Income Tax `prefill.json` importer,
 *   and 1-click FintekPro portfolio capital-gains pull.
 * - `review`: Notice-Safe pre-upload safety check, Guided Chrome Assistant upload steps,
 *   and 1-click CA hand-off via signed `TLCG-` consent token.
 */
export const DiyEasyFilingAssistant: React.FC<DiyEasyFilingAssistantProps> = ({ mode }) => {
	const { toast } = useToast();
	const [, navigate] = useLocation();
	const prefillRef = useRef<HTMLInputElement | null>(null);
	const {
		assessmentYear,
		recommendedForm,
		panContext,
		incomeSources,
		setIncomeSources,
		setSalaryDetails,
		setOtherIncomeDetails,
		setDeductionDetails,
		setTaxPaymentDetails,
		setBankDetails,
		setCapitalGainsDetails,
		deductionDetails,
		taxPaymentDetails,
		bankDetails,
		totals,
	} = useTax();

	const [busyPrefill, setBusyPrefill] = useState(false);
	const [busyCg, setBusyCg] = useState(false);
	const [busyCheck, setBusyCheck] = useState(false);
	const [busyHandoff, setBusyHandoff] = useState(false);
	const [lifeAdvice, setLifeAdvice] = useState<string | null>(null);
	const [safetyReport, setSafetyReport] = useState<any | null>(null);
	const [consentToken, setConsentToken] = useState<string | null>(null);

	const lifeEventToggles: Array<{
		key: keyof typeof incomeSources;
		label: string;
		hint: string;
	}> = [
		{ key: "hasSalary", label: "Salary / Job", hint: "Form 16" },
		{ key: "hasHouseProperty", label: "Home Loan / Rent", hint: "House Property" },
		{ key: "hasCapitalGains", label: "Stocks & Mutual Funds", hint: "Capital Gains" },
		{ key: "hasBusinessIncome", label: "Freelance / Business", hint: "44AD / 44ADA / P&L" },
		{ key: "hasForeignIncome", label: "Foreign / US Stocks", hint: "Schedule FA" },
	];

	const toggleLifeEvent = async (key: keyof typeof incomeSources) => {
		const updated = { ...incomeSources, [key]: !incomeSources[key] };
		setIncomeSources(updated);
		try {
			const res = await authedFetch("/api/tax/diy/life-events-recommend", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					hasSalary: Boolean(updated.hasSalary),
					hasHouseOrHomeLoan: Boolean(updated.hasHouseProperty),
					hasStocksOrMutualFunds: Boolean(updated.hasCapitalGains),
					hasFreelanceOrBusiness: Boolean(updated.hasBusinessIncome),
					hasForeignStocksOrAssets: Boolean(updated.hasForeignIncome),
					totalIncomeInr: Number(totals?.grossTotalIncome || 0),
				}),
			});
			const json = await res.json();
			if (json?.success && json?.data) {
				setLifeAdvice(`${json.data.recommendedForm}: ${json.data.plainEnglishReason}`);
			}
		} catch {
			// Non-blocking UI hint
		}
	};

	const handlePrefillUpload = async (file: File) => {
		setBusyPrefill(true);
		try {
			const rawJson = await file.text();
			const res = await authedFetch("/api/tax/diy/import-prefill-json", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ rawJson }),
			});
			const json = await res.json();
			if (!res.ok || !json?.success) {
				throw new Error(json?.message || "Could not read prefill.json");
			}
			const d = json.data;
			if (d.salaryDetails?.grossSalary > 0) {
				setIncomeSources((prev) => ({ ...prev, hasSalary: true }));
				setSalaryDetails((prev) => ({
					...prev,
					grossSalary: Number(d.salaryDetails.grossSalary || 0),
					standardDeduction: Number(d.salaryDetails.standardDeduction || prev.standardDeduction || 75000),
				}));
			}
			if (
				d.otherIncomeDetails?.interestIncome > 0 ||
				d.otherIncomeDetails?.dividendIncome > 0 ||
				d.otherIncomeDetails?.otherIncome > 0
			) {
				setIncomeSources((prev) => ({ ...prev, hasOtherIncome: true }));
				setOtherIncomeDetails((prev) => ({
					...prev,
					interestIncome: Number(d.otherIncomeDetails.interestIncome || 0),
					dividendIncome: Number(d.otherIncomeDetails.dividendIncome || 0),
					otherSources: Number(d.otherIncomeDetails.otherIncome || 0),
				}));
			}
			if (d.deductionDetails) {
				setDeductionDetails((prev) => ({
					...prev,
					section80C: Number(d.deductionDetails.section80C || prev.section80C || 0),
					section80D: Number(d.deductionDetails.section80D || prev.section80D || 0),
					section80G: Number(d.deductionDetails.section80G || prev.section80G || 0),
					section80TTA: Number(d.deductionDetails.section80TTA || prev.section80TTA || 0),
				}));
			}
			if (d.taxPaymentDetails) {
				setTaxPaymentDetails((prev) => ({
					...prev,
					tdsSalary: Number(d.taxPaymentDetails.tdsCredits || 0),
					tdsDeducted: Number(d.taxPaymentDetails.tdsCredits || 0),
					tcsCollected: Number(d.taxPaymentDetails.tcsCredits || 0),
					advanceTaxPaid: Number(d.taxPaymentDetails.advanceTax || 0),
					selfAssessmentTax: Number(d.taxPaymentDetails.selfAssessmentTax || 0),
				}));
			}
			if (d.bankDetails?.ifscCode && d.bankDetails?.accountNumber) {
				setBankDetails((prev) => ({
					...prev,
					bankName: String(d.bankDetails.bankName || prev.bankName || ""),
					ifscCode: String(d.bankDetails.ifscCode),
					accountNumber: String(d.bankDetails.accountNumber),
				}));
			}
			toast({
				title: "Income Tax Prefill Imported",
				description: `Auto-filled details for ${d.panMasked} (AY ${d.assessmentYear}).`,
			});
		} catch (err: any) {
			toast({
				title: "Prefill Import Failed",
				description: err?.message || "Please select a valid Income Tax prefill.json file.",
				variant: "destructive",
			});
		} finally {
			setBusyPrefill(false);
		}
	};

	const handlePullPortfolioGains = async () => {
		setBusyCg(true);
		try {
			const res = await authedFetch("/api/capital-gains/combined", { method: "GET" });
			const json = await res.json().catch(() => ({}));
			const stcg = Number(json?.data?.shortTermGains ?? json?.data?.totalStcg ?? json?.shortTermGains ?? 0);
			const ltcg = Number(json?.data?.longTermGains ?? json?.data?.totalLtcg ?? json?.longTermGains ?? 0);
			if (!res.ok) {
				throw new Error(json?.message || "No synced capital gains found yet.");
			}
			setIncomeSources((prev) => ({ ...prev, hasCapitalGains: true }));
			setCapitalGainsDetails((prev) => ({
				...prev,
				shortTermGains: stcg || prev.shortTermGains,
				longTermGains: ltcg || prev.longTermGains,
			}));
			toast({
				title: "Portfolio Gains Pulled",
				description: `STCG: ₹${stcg.toLocaleString("en-IN")} · LTCG: ₹${ltcg.toLocaleString("en-IN")}. Please review before filing.`,
			});
		} catch (err: any) {
			toast({
				title: "Capital Gains Not Yet Synced",
				description: err?.message || "Upload your broker statement inside the Capital Gains step.",
			});
		} finally {
			setBusyCg(false);
		}
	};

	const handleRunSafetyCheck = async () => {
		setBusyCheck(true);
		try {
			const totalTds =
				Number(taxPaymentDetails?.tdsSalary || 0) +
				Number(taxPaymentDetails?.tdsOtherThanSalary || 0) +
				Number(taxPaymentDetails?.tcsCollected || 0);
			const res = await authedFetch("/api/tax/diy/notice-safe-check", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					itrForm: recommendedForm,
					assessmentYear,
					pan: panContext?.pan || "",
					grossTotalIncome: Number(totals?.grossTotalIncome || 0),
					tdsCredits: totalTds,
					section80C: Number(deductionDetails?.section80C || 0),
					section80TTA: Number(deductionDetails?.section80TTA || 0),
					hasCapitalGains: Boolean(incomeSources?.hasCapitalGains),
					hasForeignAssets: Boolean(incomeSources?.hasForeignIncome),
					bankDetails: {
						ifscCode: bankDetails?.ifscCode,
						accountNumber: bankDetails?.accountNumber,
					},
				}),
			});
			const json = await res.json();
			if (!res.ok || !json?.success) {
				throw new Error(json?.message || "Safety check failed.");
			}
			setSafetyReport(json.data);
			if (json.data.verifiedBankName && !bankDetails?.bankName) {
				setBankDetails((prev) => ({ ...prev, bankName: json.data.verifiedBankName }));
			}
			toast({
				title: json.data.readyForUpload
					? `Notice-Safe Check Passed (${json.data.readinessScore}/100)`
					: `Action Needed (${json.data.blockerCount} Blocker)`,
				description: json.data.recommendation,
				variant: json.data.readyForUpload ? "default" : "destructive",
			});
		} catch (err: any) {
			toast({
				title: "Check Failed",
				description: err?.message || "Could not run safety check.",
				variant: "destructive",
			});
		} finally {
			setBusyCheck(false);
		}
	};

	const handleDownloadCompanion = async () => {
		try {
			const res = await authedFetch("/api/tax/diy/companion-extension.zip", { method: "GET" });
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const blob = await res.blob();
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = "fintekpro-itr-companion.zip";
			a.click();
			URL.revokeObjectURL(url);
		} catch (err: any) {
			toast({
				title: "Download Failed",
				description: err?.message || "Could not download Chrome Assistant.",
				variant: "destructive",
			});
		}
	};

	const handleCaHandoff = async () => {
		setBusyHandoff(true);
		try {
			const res = await authedFetch("/api/taxlegal-bridge/consent-token", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ assessmentYear }),
			});
			const json = await res.json().catch(() => ({}));
			if (res.ok && json?.data?.consentToken) {
				setConsentToken(json.data.consentToken);
				toast({
					title: "24-Hour CA Share Token Ready",
					description: "Share this read-only token with your verified CA — no password sharing needed.",
				});
				return;
			}
			navigate("/tax/itr/expert");
		} catch {
			navigate("/tax/itr/expert");
		} finally {
			setBusyHandoff(false);
		}
	};

	if (mode === "quickstart") {
		return (
			<Card className="border-sky-500/30 bg-sky-50/30 dark:bg-sky-950/10">
				<CardHeader className="pb-2.5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div>
							<CardTitle className="text-sm sm:text-base flex items-center gap-2">
								<Sparkles className="h-4 w-4 text-sky-600" />
								Easy Start: What applies to you this year?
							</CardTitle>
							<CardDescription className="text-xs">
								No tax jargon needed — pick your income types, or auto-fill everything in 1 click from your official Income Tax prefill.json.
							</CardDescription>
						</div>
						<div className="flex flex-wrap gap-2">
							<input
								ref={prefillRef}
								type="file"
								accept=".json,application/json"
								className="hidden"
								onChange={(e) => {
									const f = e.target.files?.[0];
									if (f) void handlePrefillUpload(f);
									if (prefillRef.current) prefillRef.current.value = "";
								}}
							/>
							<Button
								type="button"
								size="sm"
								variant="outline"
								className="h-8 text-xs gap-1.5"
								disabled={busyPrefill}
								onClick={() => prefillRef.current?.click()}
							>
								<FileJson className="h-3.5 w-3.5" />
								{busyPrefill ? "Reading..." : "Import prefill.json"}
							</Button>
							<Button
								type="button"
								size="sm"
								variant="outline"
								className="h-8 text-xs gap-1.5"
								disabled={busyCg}
								onClick={() => void handlePullPortfolioGains()}
							>
								<TrendingUp className="h-3.5 w-3.5" />
								{busyCg ? "Pulling..." : "Pull My Stocks & MF Gains"}
							</Button>
						</div>
					</div>
				</CardHeader>
				<CardContent className="space-y-2.5 pt-0">
					<div className="flex flex-wrap gap-2">
						{lifeEventToggles.map((item) => {
							const active = Boolean(incomeSources[item.key]);
							return (
								<Button
									key={String(item.key)}
									type="button"
									size="sm"
									variant={active ? "default" : "outline"}
									className="h-8 text-xs gap-1.5"
									onClick={() => void toggleLifeEvent(item.key)}
								>
									<span>{item.label}</span>
									<span className="text-[10px] opacity-75">({item.hint})</span>
								</Button>
							);
						})}
					</div>
					{lifeAdvice && (
						<p className="text-xs text-sky-800 dark:text-sky-300 bg-background/80 border border-sky-500/20 rounded-md px-2.5 py-1.5">
							<strong>Auto-Selected Form:</strong> {lifeAdvice}
						</p>
					)}
				</CardContent>
			</Card>
		);
	}

	return (
		<Card className="border-emerald-500/30 bg-emerald-50/20 dark:bg-emerald-950/10">
			<CardHeader className="pb-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<CardTitle className="text-base flex items-center gap-2">
							<ShieldCheck className="h-4 w-4 text-emerald-600" />
							Notice-Safe Pre-Upload Check &amp; Easy Portal Filing
						</CardTitle>
						<CardDescription className="text-xs">
							Verify your return before uploading on the Income Tax Department portal, or share safely with a verified CA.
						</CardDescription>
					</div>
					<div className="flex flex-wrap gap-2">
						<Button
							type="button"
							size="sm"
							className="h-8 text-xs gap-1.5"
							disabled={busyCheck}
							onClick={() => void handleRunSafetyCheck()}
						>
							<ShieldCheck className="h-3.5 w-3.5" />
							{busyCheck ? "Checking..." : "Run Notice-Safe Check"}
						</Button>
						<Button
							type="button"
							size="sm"
							variant="outline"
							className="h-8 text-xs gap-1.5"
							disabled={busyHandoff}
							onClick={() => void handleCaHandoff()}
						>
							<UserCheck className="h-3.5 w-3.5" />
							{busyHandoff ? "Preparing..." : "Stuck? Hand Off to Verified CA"}
						</Button>
					</div>
				</div>
			</CardHeader>
			<CardContent className="space-y-3 text-xs">
				{safetyReport && (
					<div className="space-y-2 rounded-md border bg-background p-3">
						<div className="flex flex-wrap items-center gap-2">
							<Badge variant={safetyReport.readyForUpload ? "default" : "destructive"} className="font-mono">
								Safety Score: {safetyReport.readinessScore}/100
							</Badge>
							<span className="text-muted-foreground">
								{safetyReport.recommendation}
							</span>
						</div>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
							{(safetyReport.checks || []).map((c: any) => (
								<div key={c.id} className="flex items-start gap-1.5 p-2 rounded border text-[11px]">
									{c.severity === "PASS" ? (
										<CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
									) : (
										<AlertTriangle
											className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
												c.severity === "BLOCKER" ? "text-destructive" : "text-amber-600"
											}`}
										/>
									)}
									<span>
										<strong>{c.label}:</strong> {c.message}
									</span>
								</div>
							))}
						</div>
						{Array.isArray(safetyReport.disclaimers) && (
							<p className="text-[10px] text-muted-foreground pt-1 border-t">
								{safetyReport.disclaimers.join(" ")}
							</p>
						)}
					</div>
				)}

				{consentToken && (
					<div className="flex flex-wrap items-center gap-2 rounded-md border border-indigo-400/40 bg-indigo-50/40 dark:bg-indigo-950/20 p-2.5">
						<span className="font-medium">Read-Only CA Share Token (24h):</span>
						<code className="font-mono text-[11px] break-all flex-1">{consentToken}</code>
						<Button
							type="button"
							size="sm"
							variant="outline"
							className="h-7 text-[11px] gap-1"
							onClick={() => {
								navigator.clipboard?.writeText(consentToken);
								toast({ title: "Copied CA Share Token" });
							}}
						>
							<Copy className="h-3 w-3" /> Copy
						</Button>
					</div>
				)}

				<div className="flex flex-wrap items-center gap-2 pt-1">
					<Button
						type="button"
						size="sm"
						variant="outline"
						className="h-8 text-xs gap-1.5"
						onClick={() => void handleDownloadCompanion()}
					>
						<Download className="h-3.5 w-3.5" />
						Download Easy Chrome Assistant (.zip)
					</Button>
					<Button
						type="button"
						size="sm"
						variant="outline"
						className="h-8 text-xs gap-1.5"
						onClick={() =>
							window.open(
								"https://eportal.incometax.gov.in/iec/foservices/#/login",
								"_blank",
								"noopener,noreferrer",
							)
						}
					>
						<ExternalLink className="h-3.5 w-3.5" />
						Open Income Tax Portal
					</Button>
					<span className="text-[11px] text-muted-foreground">
						3 steps: Download ITR JSON below → Sign in manually on portal → Attach via Chrome Assistant &amp; e-Verify.
					</span>
				</div>
			</CardContent>
		</Card>
	);
};
