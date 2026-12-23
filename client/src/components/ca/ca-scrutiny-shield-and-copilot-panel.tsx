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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
	AlertTriangle,
	Bot,
	CheckCircle2,
	Copy,
	FileScan,
	Lightbulb,
	RefreshCw,
	ShieldAlert,
	ShieldCheck,
	Sparkles,
	Upload,
	UserCheck,
} from "lucide-react";

interface ScrutinyFinding {
	code: string;
	severity: "ERROR" | "NOTICE_PROTECT" | "WARNING";
	title: string;
	detail: string;
	statutoryReference: string;
	recommendedAction: string;
	exposureInr?: number;
}

interface TaxSavingOpportunity {
	code: string;
	title: string;
	applicableRegime: "NEW_REGIME" | "OLD_REGIME" | "BOTH";
	indicativeTaxBenefitInr: number;
	statutorySection: string;
	summary: string;
	actionDeadline?: string;
}

interface FaspAiEnvelope {
	recommendation: string;
	confidence_score: number;
	factors_considered: string[];
	model_version: string;
	timestamp: string;
	risk_profile: string;
	investment_horizon: string;
	user_segment: string;
	human_review_required: boolean;
	mandatory_disclaimer: string;
	used_llm_provider: boolean;
}

interface ScrutinyShieldResponse {
	shield: {
		assessmentYear: string;
		errors: ScrutinyFinding[];
		noticeProtectFlags: ScrutinyFinding[];
		warnings: ScrutinyFinding[];
		taxSavingOpportunities: TaxSavingOpportunity[];
		itrEligibility: {
			recommendedForm: string;
			whyThisFormReasons: string[];
			disqualifiedForms: Array<{ form: string; reasons: string[] }>;
		};
		readinessScore: number;
		readyToFile: boolean;
		engine_version: string;
		calculation_timestamp: string;
	};
	dbEnriched: boolean;
	faspAi: FaspAiEnvelope | null;
	wormAuditEventId: string | null;
}

interface DocExtractResponse {
	fileName: string;
	docType: string;
	matchesExpectedType: boolean;
	assessmentYearDetected: string | null;
	maskedPanDetected: string | null;
	ocrProvider: string;
	ocrFallbackUsed: boolean;
	confidence: string;
	extractedFields: Record<string, unknown>;
	textPreviewSanitized: string;
	warnings: string[];
	humanConfirmationRequired: boolean;
	wormAuditEventId: string | null;
}

interface CopilotResponse {
	mode: string;
	answer: string;
	faspAi: FaspAiEnvelope;
	wormAuditEventId: string | null;
}

export interface CAScrutinyShieldPrefill {
	individualClientId?: string;
	caseId?: string;
	clientName?: string;
	maskedPan?: string;
	taxpayerCategory?: "INDIVIDUAL" | "HUF";
	residentialStatus?: "RESIDENT" | "NRI" | "RNOR";
	grossSalary?: number;
	otherIncomeSavingsFd?: number;
	dividendIncome?: number;
	stcg111a?: number;
	ltcg112aGross?: number;
	ltcgOther12_5?: number;
	foreignStcgInr?: number;
	foreignLtcgInr?: number;
	tdsClaimedInItr?: number;
	tdsIn26As?: number;
	holdsForeignAssetsOrSigningAuthority?: boolean;
	scheduleFaPopulated?: boolean;
	pbcProofsReceivedCount?: number;
	pbcProofsRequiredCount?: number;
}

interface CAScrutinyShieldAndCopilotPanelProps {
	partnerId: string;
	globalAy: string;
	prefill?: CAScrutinyShieldPrefill;
	compact?: boolean;
}

function fileToBase64(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result || ""));
		reader.onerror = () => reject(new Error("Could not read file"));
		reader.readAsDataURL(file);
	});
}

const COPILOT_PROMPT_CHIPS = [
	"Client plans ₹2 Cr residential house purchase by May 2027 — explain s.54F exemption & CGAS July 31 cutoff.",
	"Compare revised return u/s 139(5) vs FAST-DS 2026 Form 1 for unreported foreign stocks.",
	"Draft a polite client email asking to confirm AIS bank interest and foreign dividend mismatches.",
	"Summarize key Schedule FA (Jan–Dec CY) vs Indian FY (Apr–Mar) checks before filing ITR-2.",
];

/**
 * Unified Wave 7 FASP-AI CA Co-Pilot Suite:
 * - Tab A: KDK-Style "Notice Protect" Pre-Filing Scrutiny Shield & "WHY ITR-X?"
 * - Tab B: AI Vision Smart Document Dropzone (Gemini Vision OCR + Structured Extraction)
 * - Tab C: Contextual "Ask Clara CA Co-Pilot" & Client Advisory Drafter
 *
 * Every AI result displays confidence, mandatory FASP-AI disclaimer, and a 1-click
 * CA Human Sign-Off button backed by the hash-chained WORM audit trail.
 */
export function CAScrutinyShieldAndCopilotPanel({
	partnerId,
	globalAy,
	prefill,
	compact = false,
}: CAScrutinyShieldAndCopilotPanelProps) {
	const { toast } = useToast();
	const [activeTab, setActiveTab] = useState("shield");
	const [showWhyForm, setShowWhyForm] = useState(true);

	// ── Pre-Filing Scrutiny Shield State ───────────────────────────────────────
	const [assessmentYear, setAssessmentYear] = useState(globalAy || "2026-27");
	const [taxpayerCategory, setTaxpayerCategory] = useState<"INDIVIDUAL" | "HUF">(
		prefill?.taxpayerCategory || "INDIVIDUAL",
	);
	const [residentialStatus, setResidentialStatus] = useState<
		"RESIDENT" | "NRI" | "RNOR"
	>(prefill?.residentialStatus || "RESIDENT");
	const [selectedRegime, setSelectedRegime] = useState<"NEW_REGIME" | "OLD_REGIME">(
		"NEW_REGIME",
	);
	const [filingSection, setFilingSection] = useState<
		"139(1)" | "139(4)" | "139(5)" | "139(8A)_ITRU"
	>("139(1)");
	const [grossSalary, setGrossSalary] = useState(String(prefill?.grossSalary ?? 0));
	const [ltcgOther, setLtcgOther] = useState(String(prefill?.ltcgOther12_5 ?? 0));
	const [foreignLtcg, setForeignLtcg] = useState(
		String(prefill?.foreignLtcgInr ?? 0),
	);
	const [tdsClaimed, setTdsClaimed] = useState(
		String(prefill?.tdsClaimedInItr ?? 0),
	);
	const [tds26As, setTds26As] = useState(String(prefill?.tdsIn26As ?? 0));
	const [plannedHouseInr, setPlannedHouseInr] = useState("0");
	const [plannedHouseDate, setPlannedHouseDate] = useState("");
	const [isDirector, setIsDirector] = useState(false);
	const [unlistedShares, setUnlistedShares] = useState(false);
	const [hasBusinessFno, setHasBusinessFno] = useState(false);
	const [hasForeignAssets, setHasForeignAssets] = useState(
		Boolean(prefill?.holdsForeignAssetsOrSigningAuthority),
	);
	const [scheduleFaPopulated, setScheduleFaPopulated] = useState(
		Boolean(prefill?.scheduleFaPopulated),
	);
	const [aisForeignLrs, setAisForeignLrs] = useState(false);
	const [ftcClaimed, setFtcClaimed] = useState("0");
	const [form67Filed, setForm67Filed] = useState(false);
	const [form10IeaFiled, setForm10IeaFiled] = useState(false);
	const [shieldData, setShieldData] = useState<ScrutinyShieldResponse | null>(null);
	const [signedEventIds, setSignedEventIds] = useState<Record<string, boolean>>({});

	// ── Smart Document OCR State ───────────────────────────────────────────────
	const [expectedDocType, setExpectedDocType] = useState("AUTO");
	const [docPassword, setDocPassword] = useState("");
	const [docRawText, setDocRawText] = useState("");
	const [docResult, setDocResult] = useState<DocExtractResponse | null>(null);

	// ── Clara CA Co-Pilot State ────────────────────────────────────────────────
	const [copilotMode, setCopilotMode] = useState<
		| "COPILOT_QA"
		| "CLIENT_VARIANCE_EMAIL"
		| "COMPUTATION_SUMMARY_NOTE"
		| "TAX_SAVING_MEMO"
	>("COPILOT_QA");
	const [riskProfile, setRiskProfile] = useState<
		"conservative" | "moderate" | "aggressive"
	>("moderate");
	const [investmentHorizon, setInvestmentHorizon] = useState<
		"short_term" | "medium_term" | "long_term"
	>("medium_term");
	const [userSegment, setUserSegment] = useState<
		"salaried" | "hni_global" | "business_professional" | "nri" | "retiree"
	>(prefill?.holdsForeignAssetsOrSigningAuthority ? "hni_global" : "salaried");
	const [question, setQuestion] = useState(
		"Review this client's compliance risks and highlight any Schedule FA, 3-Way Recon, or Section 54F deadlines before e-filing.",
	);
	const [copilotResult, setCopilotResult] = useState<CopilotResponse | null>(null);

	const signOffMutation = useMutation({
		mutationFn: async (eventId: string) =>
			apiRequest(`/api/ca/assurance/${partnerId}/audit-trail/${eventId}/review`, {
				method: "POST",
				body: JSON.stringify({}),
			}),
		onSuccess: (_, eventId) => {
			setSignedEventIds((prev) => ({ ...prev, [eventId]: true }));
			toast({
				title: "CA Human Sign-Off Recorded",
				description:
					"Review timestamp appended to tamper-evident WORM audit log.",
			});
		},
		onError: (err: Error) =>
			toast({
				title: "Sign-off failed",
				description: err.message,
				variant: "destructive",
			}),
	});

	const runShieldMutation = useMutation({
		mutationFn: async () =>
			(await apiRequest("/api/ca/ai/scrutiny-shield", {
				method: "POST",
				body: JSON.stringify({
					assessmentYear,
					taxpayerCategory,
					residentialStatus,
					selectedRegime,
					filingSection,
					riskProfile,
					investmentHorizon,
					userSegment,
					grossSalary: Number(grossSalary || 0),
					otherIncomeSavingsFd: prefill?.otherIncomeSavingsFd ?? 0,
					dividendIncome: prefill?.dividendIncome ?? 0,
					stcg111a: prefill?.stcg111a ?? 0,
					ltcg112aGross: prefill?.ltcg112aGross ?? 0,
					ltcgOther12_5: Number(ltcgOther || 0),
					foreignStcgInr: prefill?.foreignStcgInr ?? 0,
					foreignLtcgInr: Number(foreignLtcg || 0),
					hasBusinessOrProfessionIncome: hasBusinessFno,
					hasFnoOrIntradayTurnover: hasBusinessFno,
					isCompanyDirector: isDirector,
					holdsUnlistedEquityShares: unlistedShares,
					holdsForeignAssetsOrSigningAuthority: hasForeignAssets,
					scheduleFaPopulated,
					aisShowsForeignOrLrsRemittance: aisForeignLrs,
					foreignTaxCreditClaimedInr: Number(ftcClaimed || 0),
					form67FiledBeforeDueDate: form67Filed,
					form10IeaFiled,
					tdsClaimedInItr: Number(tdsClaimed || 0),
					tdsIn26As: Number(tds26As || 0),
					plannedHousePurchaseInr: Number(plannedHouseInr || 0),
					plannedHousePurchaseDate: plannedHouseDate || undefined,
					pbcProofsReceivedCount: prefill?.pbcProofsReceivedCount ?? 0,
					pbcProofsRequiredCount: prefill?.pbcProofsRequiredCount ?? 0,
					individualClientId: prefill?.individualClientId,
					caseId: prefill?.caseId,
					includeAiNarrative: true,
				}),
			})) as { success: boolean; data: ScrutinyShieldResponse },
		onSuccess: (res) => {
			if (res?.data) {
				setShieldData(res.data);
				toast({
					title: `Notice Protect Audit: ${res.data.shield.readinessScore}/100`,
					description: `${res.data.shield.errors.length} error(s) • ${res.data.shield.noticeProtectFlags.length} scrutiny flag(s) • Form ${res.data.shield.itrEligibility.recommendedForm}`,
				});
			}
		},
		onError: (err: Error) =>
			toast({
				title: "Scrutiny Shield failed",
				description: err.message,
				variant: "destructive",
			}),
	});

	const docExtractMutation = useMutation({
		mutationFn: async (payload: {
			fileName: string;
			mimeType: string;
			fileBase64?: string;
			rawText?: string;
		}) =>
			(await apiRequest("/api/ca/ai/document-extract", {
				method: "POST",
				body: JSON.stringify({
					...payload,
					pdfPassword: docPassword || undefined,
					expectedDocType,
					assessmentYear,
					individualClientId: prefill?.individualClientId,
				}),
			})) as { success: boolean; data: DocExtractResponse },
		onSuccess: (res) => {
			if (res?.data) {
				setDocResult(res.data);
				toast({
					title: `Detected: ${res.data.docType.replace(/_/g, " ")}`,
					description: `Extracted via ${res.data.ocrProvider} (${res.data.confidence} confidence). Please confirm before applying.`,
				});
			}
		},
		onError: (err: Error) =>
			toast({
				title: "Extraction failed",
				description: err.message,
				variant: "destructive",
			}),
	});

	const copilotMutation = useMutation({
		mutationFn: async () =>
			(await apiRequest(`/api/ca/ai/copilot/${partnerId}`, {
				method: "POST",
				body: JSON.stringify({
					ownerType: "individual",
					ownerId: prefill?.individualClientId || partnerId,
					assessmentYear,
					mode: copilotMode,
					question,
					riskProfile,
					investmentHorizon,
					userSegment,
				}),
			})) as { success: boolean; data: CopilotResponse },
		onSuccess: (res) => {
			if (res?.data) setCopilotResult(res.data);
		},
		onError: (err: Error) =>
			toast({
				title: "Co-Pilot query failed",
				description: err.message,
				variant: "destructive",
			}),
	});

	const handleDocFile = async (file?: File | null) => {
		if (!file) return;
		if (file.size > 15 * 1024 * 1024) {
			toast({
				title: "File too large",
				description: "Maximum allowed size is 15 MB.",
				variant: "destructive",
			});
			return;
		}
		const b64 = await fileToBase64(file);
		docExtractMutation.mutate({
			fileName: file.name,
			mimeType: file.type || "application/pdf",
			fileBase64: b64,
		});
	};

	const applyExtractedDocToShield = () => {
		if (!docResult) return;
		const f = docResult.extractedFields as Record<string, unknown>;
		if (docResult.assessmentYearDetected) {
			setAssessmentYear(docResult.assessmentYearDetected);
		}
		if (docResult.docType === "FORM_16") {
			if (typeof f.grossSalaryTotal === "number") setGrossSalary(String(f.grossSalaryTotal));
			if (typeof f.tdsDeductedSec192 === "number") setTdsClaimed(String(f.tdsDeductedSec192));
		} else if (docResult.docType === "FOREIGN_EQUITY_STATEMENT") {
			setHasForeignAssets(true);
		} else if (docResult.docType === "ITD_NOTICE") {
			if (f.issueCategory === "FOREIGN_ASSETS_DISCLOSURE") {
				setHasForeignAssets(true);
				setAisForeignLrs(true);
			}
		}
		setActiveTab("shield");
		toast({
			title: "Applied to Pre-Filing Shield",
			description: "Re-run Notice Protect to refresh scrutiny flags.",
		});
	};

	const renderSignOffFooter = (
		faspAi: FaspAiEnvelope | null,
		eventId: string | null,
	) => {
		if (!faspAi) return null;
		const signed = eventId ? Boolean(signedEventIds[eventId]) : false;
		return (
			<div className="rounded-lg border bg-muted/30 p-3 space-y-2 text-[11px]">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex flex-wrap items-center gap-1.5">
						<Badge variant="outline" className="text-[10px]">
							Confidence: {faspAi.confidence_score}%
						</Badge>
						<Badge variant="secondary" className="text-[10px]">
							{faspAi.used_llm_provider ? "FASP-AI LLM" : "Deterministic Fallback"}
						</Badge>
						<Badge variant="outline" className="text-[10px] font-mono">
							{faspAi.model_version}
						</Badge>
					</div>
					{eventId && (
						<Button
							size="sm"
							variant={signed ? "secondary" : "outline"}
							className="h-7 text-[11px] gap-1"
							disabled={signed || signOffMutation.isPending}
							onClick={() => signOffMutation.mutate(eventId)}
						>
							<UserCheck className="h-3.5 w-3.5" />
							{signed ? "CA Signed Off (WORM)" : "Approve & Record CA Sign-Off"}
						</Button>
					)}
				</div>
				<p className="text-muted-foreground leading-relaxed">
					{faspAi.mandatory_disclaimer}
				</p>
			</div>
		);
	};

	return (
		<div className="space-y-4">
			{!compact && (
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div>
						<h2 className="text-lg font-semibold flex items-center gap-2">
							<Sparkles className="h-5 w-5 text-indigo-600" />
							FASP-AI Notice Protect, Vision OCR &amp; Clara CA Co-Pilot
						</h2>
						<p className="text-xs text-muted-foreground">
							KDK-style pre-filing CASS scrutiny shield, Gemini Vision document extraction, and PII-masked decision support with WORM sign-off.
						</p>
					</div>
					{prefill?.clientName && (
						<Badge variant="outline" className="font-mono text-xs">
							{prefill.clientName} {prefill.maskedPan ? `(${prefill.maskedPan})` : ""}
						</Badge>
					)}
				</div>
			)}

			<Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
				<TabsList className="grid grid-cols-3 w-full max-w-2xl">
					<TabsTrigger value="shield" className="text-xs gap-1.5">
						<ShieldCheck className="h-3.5 w-3.5" /> Notice Protect &amp; ITR Form
					</TabsTrigger>
					<TabsTrigger value="ocr" className="text-xs gap-1.5">
						<FileScan className="h-3.5 w-3.5" /> AI Vision Doc Dropzone
					</TabsTrigger>
					<TabsTrigger value="copilot" className="text-xs gap-1.5">
						<Bot className="h-3.5 w-3.5" /> Clara CA Co-Pilot
					</TabsTrigger>
				</TabsList>

				{/* ── TAB A: NOTICE PROTECT & WHY ITR-X? ───────────────────────────── */}
				<TabsContent value="shield" className="space-y-4">
					<Card>
						<CardHeader className="pb-3">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<div>
									<CardTitle className="text-sm">
										Pre-Filing CASS Scrutiny Shield Parameters
									</CardTitle>
									<CardDescription className="text-xs">
										All thresholds and form rules run deterministically in core engine; AI provides remediation narrative only.
									</CardDescription>
								</div>
								<Button
									size="sm"
									className="h-8 text-xs gap-1.5"
									disabled={runShieldMutation.isPending}
									onClick={() => runShieldMutation.mutate()}
								>
									{runShieldMutation.isPending ? (
										<RefreshCw className="h-3.5 w-3.5 animate-spin" />
									) : (
										<ShieldCheck className="h-3.5 w-3.5" />
									)}
									Run Notice Protect Audit
								</Button>
							</div>
						</CardHeader>
						<CardContent className="space-y-3 text-xs">
							<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
								<div>
									<Label className="text-[11px]">Assessment Year</Label>
									<Select value={assessmentYear} onValueChange={setAssessmentYear}>
										<SelectTrigger className="h-8 text-xs mt-1">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="2027-28">AY 2027-28</SelectItem>
											<SelectItem value="2026-27">AY 2026-27</SelectItem>
											<SelectItem value="2025-26">AY 2025-26</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div>
									<Label className="text-[11px]">Selected Regime</Label>
									<Select
										value={selectedRegime}
										onValueChange={(v) =>
											setSelectedRegime(v as "NEW_REGIME" | "OLD_REGIME")
										}
									>
										<SelectTrigger className="h-8 text-xs mt-1">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="NEW_REGIME">New (s.115BAC(1A))</SelectItem>
											<SelectItem value="OLD_REGIME">Old Regime</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div>
									<Label className="text-[11px]">Filing Section</Label>
									<Select
										value={filingSection}
										onValueChange={(v) =>
											setFilingSection(
												v as "139(1)" | "139(4)" | "139(5)" | "139(8A)_ITRU",
											)
										}
									>
										<SelectTrigger className="h-8 text-xs mt-1">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="139(1)">139(1) Original</SelectItem>
											<SelectItem value="139(5)">139(5) Revised</SelectItem>
											<SelectItem value="139(4)">139(4) Belated</SelectItem>
											<SelectItem value="139(8A)_ITRU">139(8A) ITR-U</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div>
									<Label className="text-[11px]">Residential Status</Label>
									<Select
										value={residentialStatus}
										onValueChange={(v) =>
											setResidentialStatus(v as "RESIDENT" | "NRI" | "RNOR")
										}
									>
										<SelectTrigger className="h-8 text-xs mt-1">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="RESIDENT">Resident (ROR)</SelectItem>
											<SelectItem value="RNOR">RNOR</SelectItem>
											<SelectItem value="NRI">NRI</SelectItem>
										</SelectContent>
									</Select>
								</div>
							</div>

							<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
								<div>
									<Label className="text-[11px]">Gross Salary (₹)</Label>
									<Input
										type="number"
										value={grossSalary}
										onChange={(e) => setGrossSalary(e.target.value)}
										className="h-8 text-xs mt-1 font-mono"
									/>
								</div>
								<div>
									<Label className="text-[11px]">LTCG 12.5% / Foreign (₹)</Label>
									<Input
										type="number"
										value={foreignLtcg}
										onChange={(e) => setForeignLtcg(e.target.value)}
										className="h-8 text-xs mt-1 font-mono"
									/>
								</div>
								<div>
									<Label className="text-[11px]">TDS Claimed vs 26AS (₹)</Label>
									<div className="flex gap-1 mt-1">
										<Input
											type="number"
											placeholder="Claimed"
											value={tdsClaimed}
											onChange={(e) => setTdsClaimed(e.target.value)}
											className="h-8 text-xs font-mono"
										/>
										<Input
											type="number"
											placeholder="26AS"
											value={tds26As}
											onChange={(e) => setTds26As(e.target.value)}
											className="h-8 text-xs font-mono"
										/>
									</div>
								</div>
								<div>
									<Label className="text-[11px]">Planned House (s.54F ₹ / Date)</Label>
									<div className="flex gap-1 mt-1">
										<Input
											type="number"
											placeholder="₹"
											value={plannedHouseInr}
											onChange={(e) => setPlannedHouseInr(e.target.value)}
											className="h-8 text-xs font-mono"
										/>
										<Input
											type="date"
											value={plannedHouseDate}
											onChange={(e) => setPlannedHouseDate(e.target.value)}
											className="h-8 text-[10px]"
										/>
									</div>
								</div>
							</div>

							<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
								{[
									{ label: "Foreign Assets / RSU", checked: hasForeignAssets, set: setHasForeignAssets },
									{ label: "Schedule FA Populated", checked: scheduleFaPopulated, set: setScheduleFaPopulated },
									{ label: "AIS Foreign / LRS Flag", checked: aisForeignLrs, set: setAisForeignLrs },
									{ label: "Form 67 Filed", checked: form67Filed, set: setForm67Filed },
									{ label: "Business / F&O Income", checked: hasBusinessFno, set: setHasBusinessFno },
									{ label: "Form 10-IEA Filed", checked: form10IeaFiled, set: setForm10IeaFiled },
									{ label: "Company Director", checked: isDirector, set: setIsDirector },
									{ label: "Unlisted Equity Shares", checked: unlistedShares, set: setUnlistedShares },
								].map((t) => (
									<label key={t.label} className="flex items-center gap-2 text-[11px] cursor-pointer">
										<Checkbox
											checked={t.checked}
											onCheckedChange={(v) => t.set(Boolean(v))}
										/>
										<span>{t.label}</span>
									</label>
								))}
							</div>

							<div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
								<div>
									<Label className="text-[11px]">Domestic LTCG Other (₹)</Label>
									<Input
										type="number"
										value={ltcgOther}
										onChange={(e) => setLtcgOther(e.target.value)}
										className="h-8 text-xs mt-1 font-mono"
									/>
								</div>
								<div>
									<Label className="text-[11px]">Foreign Tax Credit Claim (₹)</Label>
									<Input
										type="number"
										value={ftcClaimed}
										onChange={(e) => setFtcClaimed(e.target.value)}
										className="h-8 text-xs mt-1 font-mono"
									/>
								</div>
								<div>
									<Label className="text-[11px]">Category</Label>
									<Select
										value={taxpayerCategory}
										onValueChange={(v) =>
											setTaxpayerCategory(v as "INDIVIDUAL" | "HUF")
										}
									>
										<SelectTrigger className="h-8 text-xs mt-1">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="INDIVIDUAL">Individual</SelectItem>
											<SelectItem value="HUF">HUF</SelectItem>
										</SelectContent>
									</Select>
								</div>
							</div>
						</CardContent>
					</Card>

					{shieldData && (
						<div className="space-y-4">
							{/* KDK-Style Readiness Banner */}
							<div
								className={`rounded-lg border p-4 flex flex-wrap items-center justify-between gap-3 ${
									shieldData.shield.readyToFile &&
									shieldData.shield.noticeProtectFlags.length === 0
										? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800"
										: shieldData.shield.errors.length > 0
											? "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800"
											: "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800"
								}`}
							>
								<div className="flex items-center gap-3">
									{shieldData.shield.errors.length === 0 ? (
										<CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0" />
									) : (
										<ShieldAlert className="h-6 w-6 text-red-600 shrink-0" />
									)}
									<div>
										<p className="text-sm font-semibold">
											{shieldData.shield.errors.length === 0 &&
											shieldData.shield.noticeProtectFlags.length === 0
												? "Everything checks out — ready to e-File"
												: shieldData.shield.errors.length > 0
													? `${shieldData.shield.errors.length} Blocking Error(s) Found — Resolve Before Filing`
													: `${shieldData.shield.noticeProtectFlags.length} Scrutiny-Risk Flag(s) to Review`}
										</p>
										<p className="text-xs text-muted-foreground">
											Readiness Score: <strong>{shieldData.shield.readinessScore}/100</strong>
											{shieldData.dbEnriched ? " • Enriched from Tax Memory & PBC Vault" : ""}
											{" • "}
											{shieldData.shield.engine_version}
										</p>
									</div>
								</div>

								{/* KDK-style Form + WHY ITR-X? badge */}
								<button
									type="button"
									onClick={() => setShowWhyForm((v) => !v)}
									className="inline-flex items-center gap-2 rounded-md border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-muted"
								>
									<span>{shieldData.shield.itrEligibility.recommendedForm}</span>
									<span className="inline-flex items-center gap-1 text-[10px] text-indigo-600 dark:text-indigo-400">
										<Lightbulb className="h-3 w-3" />
										WHY {shieldData.shield.itrEligibility.recommendedForm}?
									</span>
								</button>
							</div>

							{showWhyForm && (
								<Card>
									<CardContent className="pt-4 space-y-2 text-xs">
										<p className="font-semibold flex items-center gap-1.5">
											<Lightbulb className="h-4 w-4 text-amber-500" />
											Why {shieldData.shield.itrEligibility.recommendedForm} Is Recommended
										</p>
										<ul className="list-disc pl-5 space-y-1 text-muted-foreground">
											{shieldData.shield.itrEligibility.whyThisFormReasons.map((r, i) => (
												<li key={i}>{r}</li>
											))}
										</ul>
									</CardContent>
								</Card>
							)}

							{/* 3 KDK-Style Buckets */}
							<div className="space-y-2.5">
								{[
									{
										title: "Errors",
										subtitle: "Blocking submission issues",
										items: shieldData.shield.errors,
										badgeClass:
											shieldData.shield.errors.length > 0
												? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
												: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
										emptyLabel: "0 found",
									},
									{
										title: "Notice Protect",
										subtitle: "CBDT CASS scrutiny-risk flags",
										items: shieldData.shield.noticeProtectFlags,
										badgeClass:
											shieldData.shield.noticeProtectFlags.length > 0
												? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
												: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
										emptyLabel: "0 flags",
									},
									{
										title: "Warnings",
										subtitle: "Documentation & regime advisory checks",
										items: shieldData.shield.warnings,
										badgeClass:
											shieldData.shield.warnings.length > 0
												? "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300"
												: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
										emptyLabel: "0 to review",
									},
								].map((bucket) => (
									<Card key={bucket.title}>
										<CardHeader className="py-3 px-4">
											<div className="flex items-center justify-between">
												<div className="flex items-center gap-2">
													{bucket.items.length === 0 ? (
														<CheckCircle2 className="h-4 w-4 text-emerald-600" />
													) : (
														<AlertTriangle className="h-4 w-4 text-amber-600" />
													)}
													<div>
														<p className="text-sm font-semibold">{bucket.title}</p>
														<p className="text-[11px] text-muted-foreground">
															{bucket.subtitle}
														</p>
													</div>
												</div>
												<Badge className={`${bucket.badgeClass} border-0 text-[11px]`}>
													{bucket.items.length === 0
														? bucket.emptyLabel
														: `${bucket.items.length} flagged`}
												</Badge>
											</div>
										</CardHeader>
										{bucket.items.length > 0 && (
											<CardContent className="pt-0 pb-3 px-4 space-y-2 text-xs">
												{bucket.items.map((item) => (
													<div
														key={item.code}
														className="rounded-md border p-2.5 bg-muted/20 space-y-1"
													>
														<div className="flex flex-wrap items-center justify-between gap-2">
															<span className="font-semibold">{item.title}</span>
															<Badge variant="outline" className="text-[10px]">
																{item.statutoryReference}
															</Badge>
														</div>
														<p className="text-muted-foreground">{item.detail}</p>
														<p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
															Action: {item.recommendedAction}
														</p>
													</div>
												))}
											</CardContent>
										)}
									</Card>
								))}
							</div>

							{/* Proactive Tax-Saving Opportunities */}
							{shieldData.shield.taxSavingOpportunities.length > 0 && (
								<Card>
									<CardHeader className="pb-2">
										<CardTitle className="text-sm flex items-center gap-2">
											<Sparkles className="h-4 w-4 text-indigo-600" />
											Proactive Tax-Saving &amp; Reinvestment Opportunities
										</CardTitle>
									</CardHeader>
									<CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
										{shieldData.shield.taxSavingOpportunities.map((opp) => (
											<div
												key={opp.code}
												className="rounded-lg border p-3 space-y-1.5 bg-indigo-50/40 dark:bg-indigo-950/20"
											>
												<div className="flex items-start justify-between gap-2">
													<p className="font-semibold">{opp.title}</p>
													<Badge className="text-[10px] shrink-0">
														~₹{Math.round(opp.indicativeTaxBenefitInr).toLocaleString("en-IN")}
													</Badge>
												</div>
												<p className="text-muted-foreground">{opp.summary}</p>
												<p className="text-[10px] font-mono text-muted-foreground">
													{opp.statutorySection}
													{opp.actionDeadline ? ` • Cutoff ${opp.actionDeadline}` : ""}
												</p>
											</div>
										))}
									</CardContent>
								</Card>
							)}

							{/* FASP-AI Executive Narrative */}
							{shieldData.faspAi && (
								<Card>
									<CardHeader className="pb-2">
										<CardTitle className="text-sm">FASP-AI Executive Brief</CardTitle>
									</CardHeader>
									<CardContent className="space-y-3 text-xs">
										<pre className="whitespace-pre-wrap font-sans leading-relaxed text-foreground">
											{shieldData.faspAi.recommendation}
										</pre>
										{renderSignOffFooter(
											shieldData.faspAi,
											shieldData.wormAuditEventId,
										)}
									</CardContent>
								</Card>
							)}
						</div>
					)}
				</TabsContent>

				{/* ── TAB B: AI VISION SMART DOCUMENT DROPZONE ─────────────────────── */}
				<TabsContent value="ocr" className="space-y-4">
					<Card>
						<CardHeader className="pb-3">
							<CardTitle className="text-sm flex items-center gap-2">
								<FileScan className="h-4 w-4 text-blue-600" />
								AI Vision Smart Document Dropzone (Gemini 2.5 Flash OCR)
							</CardTitle>
							<CardDescription className="text-xs">
								Upload scanned PDFs or images (Form 16, ITD Notice / FAST-DS, Challan 280, Carta / E*TRADE / foreign equity screenshots, FD or 80D certs). Always staged for CA human confirmation.
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-3 text-xs">
							<div className="flex flex-wrap items-end gap-3">
								<div>
									<Label className="text-[11px]">Expected Document Type</Label>
									<Select value={expectedDocType} onValueChange={setExpectedDocType}>
										<SelectTrigger className="h-8 w-52 text-xs mt-1">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="AUTO">Auto-Detect Document Type</SelectItem>
											<SelectItem value="FORM_16">Form 16 (Part A / B)</SelectItem>
											<SelectItem value="ITD_NOTICE">ITD Notice / FAST-DS Advisory</SelectItem>
											<SelectItem value="CHALLAN_280">Challan 280 Receipt</SelectItem>
											<SelectItem value="FOREIGN_EQUITY_STATEMENT">Foreign Equity / Carta / ESOP</SelectItem>
											<SelectItem value="BANK_INTEREST_CERT">Bank / FD Interest Cert</SelectItem>
											<SelectItem value="DEDUCTION_PROOF">80C / 80D / 80G Proof</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div>
									<Label className="text-[11px]">PDF Password (optional)</Label>
									<Input
										type="password"
										placeholder="lowercase(PAN)+DDMMYYYY"
										value={docPassword}
										onChange={(e) => setDocPassword(e.target.value)}
										className="h-8 w-48 text-xs mt-1"
									/>
								</div>
								<label className="inline-flex items-center gap-1.5 px-3 py-1.5 h-8 rounded-md bg-primary text-primary-foreground text-xs font-medium cursor-pointer hover:opacity-90">
									{docExtractMutation.isPending ? (
										<RefreshCw className="h-3.5 w-3.5 animate-spin" />
									) : (
										<Upload className="h-3.5 w-3.5" />
									)}
									Upload PDF / Image
									<input
										type="file"
										accept=".pdf,image/jpeg,image/png,image/webp"
										className="hidden"
										disabled={docExtractMutation.isPending}
										onChange={(e) => handleDocFile(e.target.files?.[0])}
									/>
								</label>
							</div>
							<Textarea
								rows={3}
								placeholder="Or paste raw text from any notice, Form 16, challan, or brokerage statement..."
								value={docRawText}
								onChange={(e) => setDocRawText(e.target.value)}
								className="text-xs font-mono"
							/>
							<Button
								size="sm"
								variant="outline"
								className="h-8 text-xs"
								disabled={!docRawText.trim() || docExtractMutation.isPending}
								onClick={() =>
									docExtractMutation.mutate({
										fileName: "pasted-tax-document.txt",
										mimeType: "text/plain",
										rawText: docRawText,
									})
								}
							>
								Classify &amp; Extract Pasted Text
							</Button>
						</CardContent>
					</Card>

					{docResult && (
						<Card>
							<CardHeader className="pb-2">
								<div className="flex flex-wrap items-center justify-between gap-2">
									<CardTitle className="text-sm flex flex-wrap items-center gap-2">
										<span>Extracted: {docResult.docType.replace(/_/g, " ")}</span>
										<Badge variant="outline" className="text-[10px]">
											{docResult.ocrProvider === "gemini"
												? "Gemini Vision OCR"
												: docResult.ocrProvider}
										</Badge>
										<Badge variant="secondary" className="text-[10px]">
											Confidence: {docResult.confidence}
										</Badge>
										{docResult.assessmentYearDetected && (
											<Badge variant="outline" className="text-[10px]">
												AY {docResult.assessmentYearDetected}
											</Badge>
										)}
										{docResult.maskedPanDetected && (
											<Badge variant="outline" className="text-[10px] font-mono">
												{docResult.maskedPanDetected}
											</Badge>
										)}
									</CardTitle>
									<Button
										size="sm"
										className="h-7 text-xs gap-1"
										onClick={applyExtractedDocToShield}
									>
										<CheckCircle2 className="h-3.5 w-3.5" />
										Apply to Pre-Filing Shield (CA Confirmed)
									</Button>
								</div>
							</CardHeader>
							<CardContent className="space-y-3 text-xs">
								{docResult.warnings.length > 0 && (
									<div className="rounded border border-amber-200 bg-amber-50 dark:bg-amber-950/20 p-2.5 text-amber-800 dark:text-amber-200 space-y-1">
										{docResult.warnings.map((w, i) => (
											<p key={i}>• {w}</p>
										))}
									</div>
								)}
								<div className="rounded border bg-muted/20 p-3 font-mono text-[11px] overflow-x-auto">
									<pre>{JSON.stringify(docResult.extractedFields, null, 2)}</pre>
								</div>
								{docResult.wormAuditEventId && (
									<div className="flex justify-end">
										<Button
											size="sm"
											variant="outline"
											className="h-7 text-[11px] gap-1"
											disabled={Boolean(signedEventIds[docResult.wormAuditEventId])}
											onClick={() => signOffMutation.mutate(docResult.wormAuditEventId!)}
										>
											<UserCheck className="h-3.5 w-3.5" />
											{signedEventIds[docResult.wormAuditEventId]
												? "CA Verified in WORM Log"
												: "Confirm Extraction in WORM Log"}
										</Button>
									</div>
								)}
							</CardContent>
						</Card>
					)}
				</TabsContent>

				{/* ── TAB C: CONTEXTUAL CLARA CA CO-PILOT ──────────────────────────── */}
				<TabsContent value="copilot" className="space-y-4">
					<Card>
						<CardHeader className="pb-3">
							<CardTitle className="text-sm flex items-center gap-2">
								<Bot className="h-4 w-4 text-indigo-600" />
								Clara CA Tax Co-Pilot (Masked Client 360° Context)
							</CardTitle>
							<CardDescription className="text-xs">
								All PANs, Aadhaar, and account numbers are masked before any AI model call. Outputs are strictly decision support pending CA sign-off.
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-3 text-xs">
							<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
								<div>
									<Label className="text-[11px]">Assistant Mode</Label>
									<Select
										value={copilotMode}
										onValueChange={(v) =>
											setCopilotMode(
												v as
													| "COPILOT_QA"
													| "CLIENT_VARIANCE_EMAIL"
													| "COMPUTATION_SUMMARY_NOTE"
													| "TAX_SAVING_MEMO",
											)
										}
									>
										<SelectTrigger className="h-8 text-xs mt-1">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="COPILOT_QA">Technical Tax Q&amp;A</SelectItem>
											<SelectItem value="CLIENT_VARIANCE_EMAIL">Client Variance Query Email</SelectItem>
											<SelectItem value="COMPUTATION_SUMMARY_NOTE">Executive Summary Memo</SelectItem>
											<SelectItem value="TAX_SAVING_MEMO">Tax-Saving Advisory Memo</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div>
									<Label className="text-[11px]">Risk Profile</Label>
									<Select
										value={riskProfile}
										onValueChange={(v) =>
											setRiskProfile(v as "conservative" | "moderate" | "aggressive")
										}
									>
										<SelectTrigger className="h-8 text-xs mt-1">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="conservative">Conservative</SelectItem>
											<SelectItem value="moderate">Moderate</SelectItem>
											<SelectItem value="aggressive">Aggressive</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div>
									<Label className="text-[11px]">Horizon</Label>
									<Select
										value={investmentHorizon}
										onValueChange={(v) =>
											setInvestmentHorizon(v as "short_term" | "medium_term" | "long_term")
										}
									>
										<SelectTrigger className="h-8 text-xs mt-1">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="short_term">Short Term</SelectItem>
											<SelectItem value="medium_term">Medium Term</SelectItem>
											<SelectItem value="long_term">Long Term</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div>
									<Label className="text-[11px]">Client Segment</Label>
									<Select
										value={userSegment}
										onValueChange={(v) =>
											setUserSegment(
												v as
													| "salaried"
													| "hni_global"
													| "business_professional"
													| "nri"
													| "retiree",
											)
										}
									>
										<SelectTrigger className="h-8 text-xs mt-1">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="salaried">Salaried</SelectItem>
											<SelectItem value="hni_global">HNI / Global Assets</SelectItem>
											<SelectItem value="business_professional">Business / Prof.</SelectItem>
											<SelectItem value="nri">NRI / RNOR</SelectItem>
											<SelectItem value="retiree">Retiree</SelectItem>
										</SelectContent>
									</Select>
								</div>
							</div>

							<div className="flex flex-wrap gap-1.5">
								{COPILOT_PROMPT_CHIPS.map((chip) => (
									<button
										key={chip}
										type="button"
										onClick={() => setQuestion(chip)}
										className="text-[10px] rounded-full border px-2.5 py-1 hover:bg-muted text-left"
									>
										{chip}
									</button>
								))}
							</div>

							<Textarea
								rows={3}
								value={question}
								onChange={(e) => setQuestion(e.target.value)}
								placeholder="Ask a tax question or describe the client email/memo to draft..."
								className="text-xs"
							/>

							<div className="flex justify-end">
								<Button
									size="sm"
									className="h-8 text-xs gap-1.5"
									disabled={question.trim().length < 3 || copilotMutation.isPending}
									onClick={() => copilotMutation.mutate()}
								>
									{copilotMutation.isPending ? (
										<RefreshCw className="h-3.5 w-3.5 animate-spin" />
									) : (
										<Sparkles className="h-3.5 w-3.5" />
									)}
									Generate FASP-AI Draft
								</Button>
							</div>
						</CardContent>
					</Card>

					{copilotResult && (
						<Card>
							<CardHeader className="pb-2">
								<div className="flex items-center justify-between gap-2">
									<CardTitle className="text-sm">
										Clara Co-Pilot Output ({copilotResult.mode.replace(/_/g, " ")})
									</CardTitle>
									<Button
										size="sm"
										variant="outline"
										className="h-7 text-xs gap-1"
										onClick={() => {
											navigator.clipboard?.writeText(copilotResult.answer);
											toast({ title: "Copied to clipboard" });
										}}
									>
										<Copy className="h-3.5 w-3.5" /> Copy Draft
									</Button>
								</div>
							</CardHeader>
							<CardContent className="space-y-3 text-xs">
								<pre className="whitespace-pre-wrap font-sans leading-relaxed rounded border bg-muted/20 p-3">
									{copilotResult.answer}
								</pre>
								{renderSignOffFooter(
									copilotResult.faspAi,
									copilotResult.wormAuditEventId,
								)}
							</CardContent>
						</Card>
					)}
				</TabsContent>
			</Tabs>
		</div>
	);
}
