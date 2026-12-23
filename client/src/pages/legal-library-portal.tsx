import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient, authedFetch } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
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
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
	Scale,
	BookOpen,
	Sparkles,
	Search,
	ShieldAlert,
	CheckCircle2,
	AlertTriangle,
	CalendarClock,
	FileText,
	Gavel,
	Briefcase,
	Copy,
	Plus,
	Wand2,
	ArrowRightLeft,
	Compass,
	Check,
} from "lucide-react";

const DOMAINS = [
	{ value: "all", label: "All Legal Domains" },
	{ value: "criminal", label: "Criminal (BNS / BNSS / BSA)" },
	{ value: "civil", label: "Civil (CPC / SRA / Property)" },
	{ value: "commercial", label: "Commercial & NI Act 138" },
	{ value: "arbitration", label: "Arbitration & ADR" },
	{ value: "insolvency", label: "Insolvency (IBC / NCLT)" },
	{ value: "constitutional", label: "Constitutional & Writs" },
	{ value: "regulatory", label: "SEBI / Financial Regulation" },
];

const TREATMENT_BADGE: Record<string, { label: string; className: string }> = {
	good_law: {
		label: "Good Law",
		className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
	},
	followed: {
		label: "Followed",
		className: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200",
	},
	distinguished: {
		label: "Distinguished",
		className: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
	},
	overruled: {
		label: "OVERRULED — Do Not Rely",
		className: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200 font-semibold",
	},
	referred_to_larger_bench: {
		label: "Referred to Larger Bench",
		className: "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200",
	},
};

export default function LegalLibraryPortalPage() {
	const { user } = useAuth();
	const { toast } = useToast();
	const roles: string[] = Array.isArray((user as any)?.roles) ? (user as any).roles : [];
	const isAdvocate =
		roles.includes("advocate") ||
		roles.includes("admin") ||
		roles.includes("superadmin") ||
		roles.includes("super_admin");

	const [activeTab, setActiveTab] = useState(isAdvocate ? "problem-solver" : "statutes");
	const [location] = useLocation();

	useEffect(() => {
		if (typeof window === "undefined") return;
		const view = new URLSearchParams(window.location.search).get("view");
		if (
			view &&
			["problem-solver", "statutes", "precedents", "playbooks", "drafter", "matters"].includes(view)
		) {
			if (!isAdvocate && ["problem-solver", "drafter", "matters"].includes(view)) {
				setActiveTab("statutes");
			} else {
				setActiveTab(view);
			}
		}
	}, [location, isAdvocate]);
	const [searchQuery, setSearchQuery] = useState("");
	const [domainFilter, setDomainFilter] = useState("all");
	const [actFilter, setActFilter] = useState("all");
	const [treatmentFilter, setTreatmentFilter] = useState("all");
	const [selectedStatute, setSelectedStatute] = useState<any>(null);
	const [selectedPlaybook, setSelectedPlaybook] = useState<any>(null);

	// Problem Solver state
	const [solverDomain, setSolverDomain] = useState("criminal");
	const [partyRole, setPartyRole] = useState("accused");
	const [stage, setStage] = useState("fir_or_arrest_apprehension");
	const [jurisdiction, setJurisdiction] = useState("Mumbai / Maharashtra");
	const [factPattern, setFactPattern] = useState("");
	const [reliefSought, setReliefSought] = useState("");
	const [solverResult, setSolverResult] = useState<any>(null);

	// Limitation Calculator state
	const [causeType, setCauseType] = useState("ni_138_cheque_dishonour");
	const [triggerDate, setTriggerDate] = useState(
		new Date().toISOString().slice(0, 10),
	);
	const [noticeReceiptDate, setNoticeReceiptDate] = useState("");
	const [limitationResult, setLimitationResult] = useState<any>(null);

	// Pleading Drafter state
	const [pleadingType, setPleadingType] = useState("anticipatory_bail_bnss_482");
	const [customPleadingTitle, setCustomPleadingTitle] = useState("");
	const [forum, setForum] = useState("Court of Sessions, Mumbai");
	const [petitionerOrClient, setPetitionerOrClient] = useState("");
	const [respondentOrOpponent, setRespondentOrOpponent] = useState("");
	const [factsAndGrounds, setFactsAndGrounds] = useState("");
	const [statutesText, setStatutesText] = useState("Section 482 BNSS 2023, Section 318(4) BNS 2023");
	const [reliefPrayed, setReliefPrayed] = useState("");
	const [draftedPleading, setDraftedPleading] = useState<any>(null);
	const [copied, setCopied] = useState(false);

	// Advocate Matter Workspace state
	const [matterTitle, setMatterTitle] = useState("");
	const [matterDomain, setMatterDomain] = useState("civil");
	const [matterForum, setMatterForum] = useState("");
	const [matterCaseNumber, setMatterCaseNumber] = useState("");
	const [matterNextHearing, setMatterNextHearing] = useState("");
	const [matterNotes, setMatterNotes] = useState("");

	// Fetch Statutes
	const { data: statutesRes, isLoading: statutesLoading } = useQuery<any>({
		queryKey: ["/api/legal-library/statutes", searchQuery, domainFilter, actFilter],
		queryFn: async () => {
			const params = new URLSearchParams();
			if (searchQuery) params.set("q", searchQuery);
			if (domainFilter !== "all") params.set("domain", domainFilter);
			if (actFilter !== "all") params.set("actCode", actFilter);
			const res = await authedFetch(`/api/legal-library/statutes?${params.toString()}`, {
				credentials: "include",
			});
			if (!res.ok) throw new Error("Failed to fetch statutes");
			return res.json();
		},
	});

	// Fetch Precedents
	const { data: precedentsRes, isLoading: precedentsLoading } = useQuery<any>({
		queryKey: [
			"/api/legal-library/precedents",
			searchQuery,
			domainFilter,
			treatmentFilter,
		],
		queryFn: async () => {
			const params = new URLSearchParams();
			if (searchQuery) params.set("q", searchQuery);
			if (domainFilter !== "all") params.set("domain", domainFilter);
			if (treatmentFilter !== "all") params.set("treatmentStatus", treatmentFilter);
			const res = await authedFetch(`/api/legal-library/precedents?${params.toString()}`, {
				credentials: "include",
			});
			if (!res.ok) throw new Error("Failed to fetch precedents");
			return res.json();
		},
	});

	// Fetch Playbooks
	const { data: playbooksRes } = useQuery<any>({
		queryKey: ["/api/legal-library/problem-solvers", searchQuery, domainFilter],
		queryFn: async () => {
			const params = new URLSearchParams();
			if (searchQuery) params.set("q", searchQuery);
			if (domainFilter !== "all") params.set("domain", domainFilter);
			const res = await authedFetch(
				`/api/legal-library/problem-solvers?${params.toString()}`,
				{ credentials: "include" },
			);
			if (!res.ok) throw new Error("Failed to fetch playbooks");
			return res.json();
		},
	});

	// Fetch Advocate Matters (only if advocate/admin)
	const { data: mattersRes, refetch: refetchMatters } = useQuery<any>({
		queryKey: ["/api/legal-library/matters"],
		queryFn: async () => {
			const res = await authedFetch("/api/legal-library/matters", {
				credentials: "include",
			});
			if (!res.ok) return { data: [] };
			return res.json();
		},
		enabled: isAdvocate,
	});

	// Solve Legal Problem Mutation
	const solveMutation = useMutation({
		mutationFn: async () =>
			apiRequest("/api/legal-library/solve", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					domain: solverDomain,
					partyRole,
					stage,
					jurisdiction,
					factPattern,
					reliefSought,
				}),
			}),
		onSuccess: (res: any) => {
			setSolverResult(res?.data || null);
			toast({ title: "Legal strategy memo generated" });
		},
		onError: (err: any) => {
			toast({
				title: "Analysis failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	// Limitation Calculator Mutation
	const limitationMutation = useMutation({
		mutationFn: async () =>
			apiRequest("/api/legal-library/limitation-check", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					causeType,
					triggerDate,
					noticeReceiptDate: noticeReceiptDate || undefined,
				}),
			}),
		onSuccess: (res: any) => {
			setLimitationResult(res?.data || null);
		},
		onError: (err: any) => {
			toast({
				title: "Calculation failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	// Draft Pleading Mutation
	const draftPleadingMutation = useMutation({
		mutationFn: async () =>
			apiRequest("/api/legal-library/draft-pleading", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					pleadingType,
					customTitle: customPleadingTitle || undefined,
					forum,
					petitionerOrClient,
					respondentOrOpponent,
					factsAndGrounds,
					statutes: statutesText
						.split(",")
						.map((s) => s.trim())
						.filter(Boolean),
					reliefPrayed,
				}),
			}),
		onSuccess: (res: any) => {
			setDraftedPleading(res?.data || null);
			toast({ title: "Pleading draft ready" });
		},
		onError: (err: any) => {
			toast({
				title: "Drafting failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	// Create Matter Mutation
	const createMatterMutation = useMutation({
		mutationFn: async () =>
			apiRequest("/api/legal-library/matters", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					title: matterTitle,
					domain: matterDomain,
					courtForum: matterForum,
					caseNumber: matterCaseNumber || undefined,
					nextHearingDate: matterNextHearing || undefined,
					strategyNotes: matterNotes || undefined,
				}),
			}),
		onSuccess: () => {
			toast({ title: "Matter added to your private docket" });
			setMatterTitle("");
			setMatterForum("");
			setMatterCaseNumber("");
			setMatterNextHearing("");
			setMatterNotes("");
			refetchMatters();
			queryClient.invalidateQueries({ queryKey: ["/api/legal-library/matters"] });
		},
		onError: (err: any) => {
			toast({
				title: "Failed to create matter",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const statutes = statutesRes?.data || [];
	const precedents = precedentsRes?.data || [];
	const playbooks = playbooksRes?.data || [];
	const matters = mattersRes?.data || [];

	const handleCopy = (text: string) => {
		navigator.clipboard?.writeText(text);
		setCopied(true);
		setTimeout(() => setCopied(false), 1800);
	};

	return (
		<div className="container mx-auto p-4 md:p-6 space-y-6">
			{/* Institutional Header */}
			<div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b pb-4">
				<div>
					<div className="flex items-center gap-2">
						<Scale className="w-7 h-7 text-indigo-600 dark:text-indigo-400" />
						<h1 className="text-2xl md:text-3xl font-bold tracking-tight">
							FintekPro Institutional Legal Library &amp; Problem Solver
						</h1>
					</div>
					<p className="text-sm text-muted-foreground mt-1">
						Civil, Criminal (BNS/BNSS/BSA ↔ IPC/CrPC/IEA), Commercial, Arbitration, IBC, Constitutional Writs &amp; SEBI/SAT Research Suite
					</p>
				</div>
				<div className="flex items-center gap-2 flex-wrap">
					<Badge variant="outline" className="font-mono text-xs">
						{isAdvocate ? "LEGAL WORKSPACE (BCI)" : "LEGAL REFERENCE VIEW"}
					</Badge>
					<Badge className="bg-indigo-600 text-white text-xs">
						Institutional Citator v1.0
					</Badge>
				</div>
			</div>

			{/* Global Boolean Search & Domain Filter Bar */}
			<Card>
				<CardContent className="p-4">
					<div className="flex flex-col md:flex-row gap-3">
						<div className="relative flex-1">
							<Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
							<Input
								value={searchQuery}
								onChange={(e) => setSearchQuery(e.target.value)}
								placeholder='Boolean search across Bare Acts, Citator & Playbooks (e.g., "bail AND 482", "cheque NOT overruled", "IPC 420")...'
								className="pl-9"
								data-testid="input-legal-boolean-search"
							/>
						</div>
						<Select value={domainFilter} onValueChange={setDomainFilter}>
							<SelectTrigger className="w-full md:w-[240px]">
								<SelectValue placeholder="Filter by domain" />
							</SelectTrigger>
							<SelectContent>
								{DOMAINS.map((d) => (
									<SelectItem key={d.value} value={d.value}>
										{d.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
				</CardContent>
			</Card>

			<Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
				<TabsList className="flex flex-wrap h-auto gap-1 bg-muted/60 p-1">
					{isAdvocate && (
						<TabsTrigger value="problem-solver" className="gap-1.5">
							<Sparkles className="w-4 h-4" />
							AI Problem Solver
						</TabsTrigger>
					)}
					<TabsTrigger value="statutes" className="gap-1.5">
						<BookOpen className="w-4 h-4" />
						Bare Acts &amp; BNS/IPC Crosswalk
					</TabsTrigger>
					<TabsTrigger value="precedents" className="gap-1.5">
						<Gavel className="w-4 h-4" />
						Precedents &amp; Citator
					</TabsTrigger>
					<TabsTrigger value="playbooks" className="gap-1.5">
						<Compass className="w-4 h-4" />
						Playbooks &amp; Limitation
					</TabsTrigger>
					{isAdvocate && (
						<TabsTrigger value="drafter" className="gap-1.5">
							<FileText className="w-4 h-4" />
							Pleading &amp; Notice Drafter
						</TabsTrigger>
					)}
					{isAdvocate && (
						<TabsTrigger value="matters" className="gap-1.5">
							<Briefcase className="w-4 h-4" />
							My Matters ({matters.length})
						</TabsTrigger>
					)}
				</TabsList>

				{/* TAB 1: AI PROBLEM SOLVER */}
				{isAdvocate && (
					<TabsContent value="problem-solver" className="space-y-4">
						<div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
							<Card className="lg:col-span-5">
								<CardHeader>
									<CardTitle className="flex items-center gap-2 text-lg">
										<Sparkles className="w-5 h-5 text-indigo-600" />
										Fact-to-Strategy Legal Problem Solver
									</CardTitle>
									<CardDescription>
										Enter any Civil, Criminal, Commercial, Writ, Arbitration, IBC, or Regulatory issue to generate a precedent-grounded strategy &amp; counter-argument stress test.
									</CardDescription>
								</CardHeader>
								<CardContent className="space-y-3">
									<div className="grid grid-cols-2 gap-3">
										<div className="space-y-1">
											<Label className="text-xs">Legal Domain</Label>
											<Select value={solverDomain} onValueChange={setSolverDomain}>
												<SelectTrigger>
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="criminal">Criminal (BNS/BNSS/BSA)</SelectItem>
													<SelectItem value="civil">Civil (CPC/SRA/Property)</SelectItem>
													<SelectItem value="commercial">Commercial / NI Act 138</SelectItem>
													<SelectItem value="arbitration">Arbitration (1996 Act)</SelectItem>
													<SelectItem value="insolvency">IBC / NCLT</SelectItem>
													<SelectItem value="constitutional">Constitutional / Art 226</SelectItem>
													<SelectItem value="regulatory">SEBI / SAT / PMLA</SelectItem>
												</SelectContent>
											</Select>
										</div>
										<div className="space-y-1">
											<Label className="text-xs">Your Client / Party Role</Label>
											<Select value={partyRole} onValueChange={setPartyRole}>
												<SelectTrigger>
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="accused">Accused / Suspect</SelectItem>
													<SelectItem value="complainant">Complainant / Informant</SelectItem>
													<SelectItem value="plaintiff">Plaintiff / Claimant</SelectItem>
													<SelectItem value="defendant">Defendant / Respondent</SelectItem>
													<SelectItem value="petitioner">Writ / Insolvency Petitioner</SelectItem>
													<SelectItem value="corporate_debtor">Corporate Debtor</SelectItem>
												</SelectContent>
											</Select>
										</div>
									</div>

									<div className="grid grid-cols-2 gap-3">
										<div className="space-y-1">
											<Label className="text-xs">Procedural Stage</Label>
											<Select value={stage} onValueChange={setStage}>
												<SelectTrigger>
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="pre_litigation_notice">Pre-Litigation / Legal Notice</SelectItem>
													<SelectItem value="fir_or_arrest_apprehension">FIR / Arrest Apprehension</SelectItem>
													<SelectItem value="chargesheet_or_trial">Chargesheet / Trial</SelectItem>
													<SelectItem value="interim_injunction_or_stay">Interim Relief / Stay</SelectItem>
													<SelectItem value="appeal_or_writ">Appeal / High Court Writ</SelectItem>
													<SelectItem value="execution_or_recovery">Execution / Bank Freeze</SelectItem>
												</SelectContent>
											</Select>
										</div>
										<div className="space-y-1">
											<Label className="text-xs">Court / City / State</Label>
											<Input
												value={jurisdiction}
												onChange={(e) => setJurisdiction(e.target.value)}
												placeholder="e.g., Bombay High Court / Delhi"
											/>
										</div>
									</div>

									<div className="space-y-1">
										<Label className="text-xs">Detailed Fact Pattern &amp; Dates</Label>
										<Textarea
											rows={5}
											value={factPattern}
											onChange={(e) => setFactPattern(e.target.value)}
											placeholder="Describe dates, notices received, FIR/complaint sections, contract breach, bank lien, cheque return dates, or order passed..."
											data-testid="textarea-problem-facts"
										/>
									</div>

									<div className="space-y-1">
										<Label className="text-xs">Relief Sought (Optional)</Label>
										<Input
											value={reliefSought}
											onChange={(e) => setReliefSought(e.target.value)}
											placeholder="e.g., Anticipatory bail + quashing, or recovery of INR 25L + injunction"
										/>
									</div>

									<Button
										className="w-full"
										disabled={factPattern.trim().length < 15 || solveMutation.isPending}
										onClick={() => solveMutation.mutate()}
										data-testid="button-solve-problem"
									>
										<Wand2 className="w-4 h-4 mr-2" />
										{solveMutation.isPending
											? "Analyzing Statutes & Precedents..."
											: "Generate Institutional Strategy Memo"}
									</Button>
								</CardContent>
							</Card>

							<Card className="lg:col-span-7">
								<CardHeader>
									<CardTitle className="text-lg">Strategy &amp; Counter-Argument Stress Test</CardTitle>
									<CardDescription>
										Grounded in FintekPro Bare Acts &amp; Citator precedents
									</CardDescription>
								</CardHeader>
								<CardContent>
									{!solverResult ? (
										<div className="text-center py-16 text-muted-foreground space-y-2">
											<Scale className="w-12 h-12 mx-auto opacity-35" />
											<p className="text-sm">
												Enter your client&apos;s facts on the left to receive forum jurisdiction, limitation checks, statutory mapping, opposing counsel counter-arguments, and citator precedents.
											</p>
										</div>
									) : (
										<ScrollArea className="h-[580px] pr-3">
											<div className="space-y-4 text-sm">
												<div className="flex items-center justify-between flex-wrap gap-2">
													<Badge className="bg-indigo-600 text-white">
														{solverResult.analysis.case_classification}
													</Badge>
													<div className="flex items-center gap-2">
														<Badge variant="outline">
															Confidence: {solverResult.confidence_score}%
														</Badge>
														<Badge variant="secondary" className="font-mono text-xs">
															{solverResult.model_version}
														</Badge>
													</div>
												</div>

												<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
													<div className="p-3 rounded-lg border bg-muted/30">
														<p className="font-semibold text-xs uppercase text-muted-foreground">
															Recommended Forum
														</p>
														<p className="mt-1">{solverResult.analysis.recommended_forum}</p>
													</div>
													<div className="p-3 rounded-lg border bg-amber-50/50 dark:bg-amber-950/20">
														<p className="font-semibold text-xs uppercase text-amber-800 dark:text-amber-300">
															Limitation &amp; Urgency
														</p>
														<p className="mt-1">{solverResult.analysis.limitation_and_urgency}</p>
													</div>
												</div>

												<div>
													<h4 className="font-semibold mb-2">Applicable Statutes</h4>
													<div className="space-y-2">
														{solverResult.analysis.applicable_statutes.map((st: any, idx: number) => (
															<div key={idx} className="p-2.5 border rounded-md">
																<div className="flex items-center gap-2 flex-wrap">
																	<span className="font-semibold">{st.provision}</span>
																	{st.legacyEquivalent && (
																		<Badge variant="outline" className="text-xs">
																			Old: {st.legacyEquivalent}
																		</Badge>
																	)}
																</div>
																<p className="text-xs text-muted-foreground mt-1">{st.relevance}</p>
															</div>
														))}
													</div>
												</div>

												<div>
													<h4 className="font-semibold mb-1.5">Essential Ingredients &amp; Burden of Proof</h4>
													<ul className="list-disc pl-5 space-y-1 text-muted-foreground">
														{solverResult.analysis.essential_ingredients_and_burden.map((el: string, i: number) => (
															<li key={i}>{el}</li>
														))}
													</ul>
												</div>

												<div>
													<h4 className="font-semibold mb-1.5">Step-by-Step Procedural Strategy</h4>
													<ol className="list-decimal pl-5 space-y-1.5">
														{solverResult.analysis.step_by_step_strategy.map((step: string, i: number) => (
															<li key={i}>{step}</li>
														))}
													</ol>
												</div>

												<div>
													<h4 className="font-semibold mb-1.5">Opposing Counter-Arguments &amp; Rebuttals</h4>
													<div className="space-y-2">
														{solverResult.analysis.opposing_counter_arguments_and_rebuttal.map((item: any, i: number) => (
															<div key={i} className="p-2.5 border rounded-md bg-muted/20">
																<p className="text-xs font-semibold text-red-700 dark:text-red-300">
																	Opponent Plea: {item.counterArgument}
																</p>
																<p className="text-xs text-emerald-700 dark:text-emerald-300 mt-1">
																	Rebuttal: {item.rebuttal}
																</p>
															</div>
														))}
													</div>
												</div>

												<div>
													<h4 className="font-semibold mb-1.5">Precedents Cited (Citator Verified)</h4>
													<div className="space-y-2">
														{solverResult.analysis.precedents_cited.map((p: any, i: number) => (
															<div key={i} className="p-2.5 border rounded-md">
																<div className="flex items-center justify-between gap-2 flex-wrap">
																	<span className="font-semibold">{p.caseTitle}</span>
																	<Badge variant="outline" className="text-xs font-mono">
																		{p.citation}
																	</Badge>
																</div>
																<p className="text-xs text-muted-foreground mt-1">{p.ratio}</p>
															</div>
														))}
													</div>
												</div>

												{solverResult.analysis.draft_action_outline && (
													<div className="p-3 rounded-md border bg-muted/40">
														<div className="flex items-center justify-between mb-1">
															<span className="font-semibold text-xs">Next Filing / Action Outline</span>
															<Button
																size="sm"
																variant="ghost"
																onClick={() => handleCopy(solverResult.analysis.draft_action_outline)}
															>
																{copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
															</Button>
														</div>
														<pre className="whitespace-pre-wrap text-xs font-mono">
															{solverResult.analysis.draft_action_outline}
														</pre>
													</div>
												)}

												<p className="text-xs italic text-muted-foreground border-t pt-2">
													{solverResult.mandatory_disclaimer}
												</p>
											</div>
										</ScrollArea>
									)}
								</CardContent>
							</Card>
						</div>
					</TabsContent>
				)}

				{/* TAB 2: BARE ACTS & CRIMINAL SANHITA CROSSWALK */}
				<TabsContent value="statutes" className="space-y-4">
					<div className="flex items-center gap-3 flex-wrap">
						<Select value={actFilter} onValueChange={setActFilter}>
							<SelectTrigger className="w-[260px]">
								<SelectValue placeholder="Filter by Bare Act / Code" />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">All Bare Acts &amp; Sanhitas</SelectItem>
								<SelectItem value="BNS_2023">Bharatiya Nyaya Sanhita (BNS 2023 ↔ IPC)</SelectItem>
								<SelectItem value="BNSS_2023">Bharatiya Nagarik Suraksha Sanhita (BNSS ↔ CrPC)</SelectItem>
								<SelectItem value="BSA_2023">Bharatiya Sakshya Adhiniyam (BSA ↔ IEA)</SelectItem>
								<SelectItem value="CPC_1908">Code of Civil Procedure (CPC 1908)</SelectItem>
								<SelectItem value="ICA_1872">Indian Contract Act, 1872</SelectItem>
								<SelectItem value="NIA_1881">Negotiable Instruments Act, 1881</SelectItem>
								<SelectItem value="ARB_1996">Arbitration &amp; Conciliation Act, 1996</SelectItem>
								<SelectItem value="IBC_2016">Insolvency &amp; Bankruptcy Code, 2016</SelectItem>
								<SelectItem value="CONST_INDIA">Constitution of India (Writs)</SelectItem>
								<SelectItem value="SEBI_1992">SEBI Act, 1992</SelectItem>
							</SelectContent>
						</Select>
						<Badge variant="outline" className="text-xs">
							Showing {statutes.length} statutory provision(s)
						</Badge>
					</div>

					<div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
						<div className="lg:col-span-6 space-y-3">
							{statutesLoading ? (
								<p className="text-sm text-muted-foreground">Loading bare acts...</p>
							) : (
								statutes.map((s: any) => (
									<Card
										key={s.id}
										className={`cursor-pointer transition-colors hover:border-indigo-500 ${
											selectedStatute?.id === s.id ? "border-indigo-600 ring-1 ring-indigo-500" : ""
										}`}
										onClick={() => setSelectedStatute(s)}
									>
										<CardHeader className="p-4 pb-2">
											<div className="flex items-start justify-between gap-2">
												<div>
													<p className="text-xs text-muted-foreground font-medium">
														{s.actName} • {s.sectionNumber}
													</p>
													<CardTitle className="text-base mt-0.5">{s.title}</CardTitle>
												</div>
												<Badge variant="secondary" className="capitalize text-xs">
													{s.domain}
												</Badge>
											</div>
											{s.legacyEquivalent && (
												<div className="flex items-center gap-1.5 mt-1">
													<ArrowRightLeft className="w-3.5 h-3.5 text-amber-600" />
													<Badge variant="outline" className="text-xs bg-amber-50 dark:bg-amber-950/30">
														Legacy Crosswalk: {s.legacyEquivalent}
													</Badge>
												</div>
											)}
										</CardHeader>
										<CardContent className="p-4 pt-1">
											<p className="text-xs text-muted-foreground line-clamp-2">{s.summary}</p>
										</CardContent>
									</Card>
								))
							)}
						</div>

						<Card className="lg:col-span-6 h-fit sticky top-4">
							<CardHeader>
								<CardTitle className="text-lg">
									{selectedStatute ? `${selectedStatute.actName} — ${selectedStatute.sectionNumber}` : "Select a Statutory Provision"}
								</CardTitle>
								<CardDescription>
									{selectedStatute ? selectedStatute.title : "Click any section on the left to inspect full bare act text, criminal crosswalk, ingredients & limitation."}
								</CardDescription>
							</CardHeader>
							{selectedStatute && (
								<CardContent className="space-y-4 text-sm">
									<div className="flex flex-wrap gap-2">
										{selectedStatute.cognizableStatus && (
											<Badge variant="outline">{selectedStatute.cognizableStatus}</Badge>
										)}
										{selectedStatute.bailableStatus && (
											<Badge variant="outline">{selectedStatute.bailableStatus}</Badge>
										)}
										{selectedStatute.triableBy && (
											<Badge variant="secondary">{selectedStatute.triableBy}</Badge>
										)}
									</div>
									<div>
										<h5 className="font-semibold text-xs uppercase text-muted-foreground mb-1">
											Statutory Text / Digest
										</h5>
										<p className="p-3 rounded-md bg-muted/40 text-xs leading-relaxed">
											{selectedStatute.fullText}
										</p>
									</div>
									{selectedStatute.ingredients?.length > 0 && (
										<div>
											<h5 className="font-semibold text-xs uppercase text-muted-foreground mb-1">
												Essential Legal Ingredients
											</h5>
											<ul className="list-disc pl-5 space-y-1 text-xs">
												{selectedStatute.ingredients.map((ing: string, idx: number) => (
													<li key={idx}>{ing}</li>
												))}
											</ul>
										</div>
									)}
									<div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
										<div className="p-2.5 border rounded-md">
											<span className="font-semibold block">Punishment / Relief</span>
											<span className="text-muted-foreground">{selectedStatute.punishmentOrRelief}</span>
										</div>
										<div className="p-2.5 border rounded-md">
											<span className="font-semibold block">Limitation Window</span>
											<span className="text-muted-foreground">{selectedStatute.limitationPeriod || "Check Limitation Act"}</span>
										</div>
									</div>
								</CardContent>
							)}
						</Card>
					</div>
				</TabsContent>

				{/* TAB 3: PRECEDENTS & CITATOR */}
				<TabsContent value="precedents" className="space-y-4">
					<div className="flex items-center gap-3 flex-wrap">
						<Select value={treatmentFilter} onValueChange={setTreatmentFilter}>
							<SelectTrigger className="w-[240px]">
								<SelectValue placeholder="Citator Treatment Status" />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">All Citator Treatments</SelectItem>
								<SelectItem value="good_law">Good Law</SelectItem>
								<SelectItem value="followed">Followed</SelectItem>
								<SelectItem value="distinguished">Distinguished</SelectItem>
								<SelectItem value="overruled">Overruled (Warning)</SelectItem>
							</SelectContent>
						</Select>
						<Badge variant="outline" className="text-xs">
							{precedents.length} precedent(s) matching filters
						</Badge>
					</div>

					<div className="space-y-3">
						{precedentsLoading ? (
							<p className="text-sm text-muted-foreground">Loading citator...</p>
						) : (
							precedents.map((p: any) => {
								const badge = TREATMENT_BADGE[p.treatmentStatus] || TREATMENT_BADGE.good_law;
								return (
									<Card key={p.id} className={p.treatmentStatus === "overruled" ? "border-red-400" : ""}>
										<CardHeader className="pb-2">
											<div className="flex items-start justify-between gap-2 flex-wrap">
												<div>
													<CardTitle className="text-base">{p.caseTitle}</CardTitle>
													<CardDescription className="font-mono text-xs mt-0.5">
														{p.citation}
														{p.equivalentCitations?.length ? ` • Eq: ${p.equivalentCitations.join(", ")}` : ""}
														{` • ${p.court} (${p.benchStrength})`}
													</CardDescription>
												</div>
												<div className="flex items-center gap-2">
													<Badge className={badge.className}>{badge.label}</Badge>
													<Badge variant="outline" className="capitalize">
														{p.domain}
													</Badge>
												</div>
											</div>
										</CardHeader>
										<CardContent className="space-y-2 text-sm">
											<p>
												<span className="font-semibold">Ratio Decidendi: </span>
												{p.ratioDecidendi}
											</p>
											{p.keyPrinciples?.length > 0 && (
												<ul className="list-disc pl-5 text-xs text-muted-foreground space-y-0.5">
													{p.keyPrinciples.map((kp: string, idx: number) => (
														<li key={idx}>{kp}</li>
													))}
												</ul>
											)}
										</CardContent>
									</Card>
								);
							})
						)}
					</div>
				</TabsContent>

				{/* TAB 4: PLAYBOOKS & DETERMINISTIC LIMITATION CALCULATOR */}
				<TabsContent value="playbooks" className="space-y-6">
					<Card>
						<CardHeader>
							<CardTitle className="flex items-center gap-2 text-lg">
								<CalendarClock className="w-5 h-5 text-indigo-600" />
								Deterministic Limitation &amp; Statutory Deadline Calculator
							</CardTitle>
							<CardDescription>
								Computes exact statutory timelines under Limitation Act 1963, NI Act Sec 138, Arbitration Sec 34, IBC, SEBI &amp; Consumer Law
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-4">
							<div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
								<div className="space-y-1 md:col-span-2">
									<Label className="text-xs">Action / Cause Type</Label>
									<Select value={causeType} onValueChange={setCauseType}>
										<SelectTrigger>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="ni_138_cheque_dishonour">NI Act Sec 138 Cheque Dishonour (30d / 15d / 30d)</SelectItem>
											<SelectItem value="arbitration_sec34_challenge">Arbitration Sec 34 Award Challenge (3m + 30d cap)</SelectItem>
											<SelectItem value="civil_money_recovery_suit">Civil / Commercial Recovery Suit (3 Years)</SelectItem>
											<SelectItem value="specific_performance_suit">Specific Performance Suit (Art 54 - 3 Years)</SelectItem>
											<SelectItem value="consumer_complaint">Consumer Complaint CPA 2019 (2 Years)</SelectItem>
											<SelectItem value="sat_sebi_appeal">SEBI → SAT Appeal Sec 15T (45 Days)</SelectItem>
											<SelectItem value="nclat_ibc_appeal">NCLT → NCLAT IBC Appeal Sec 61 (30d + 15d)</SelectItem>
											<SelectItem value="criminal_appeal_sessions_hc">Criminal Appeal High Court (60d / 90d)</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1">
									<Label className="text-xs">Trigger / Order / Return Memo Date</Label>
									<Input
										type="date"
										value={triggerDate}
										onChange={(e) => setTriggerDate(e.target.value)}
									/>
								</div>
								<Button
									onClick={() => limitationMutation.mutate()}
									disabled={limitationMutation.isPending}
									data-testid="button-calculate-limitation"
								>
									Calculate Deadline
								</Button>
							</div>

							{causeType === "ni_138_cheque_dishonour" && (
								<div className="max-w-xs space-y-1">
									<Label className="text-xs">Demand Notice Delivery Date (Optional)</Label>
									<Input
										type="date"
										value={noticeReceiptDate}
										onChange={(e) => setNoticeReceiptDate(e.target.value)}
									/>
								</div>
							)}

							{limitationResult && (
								<div className="p-4 border rounded-lg bg-muted/30 space-y-3 text-sm">
									<div className="flex items-center justify-between flex-wrap gap-2">
										<div>
											<p className="text-xs text-muted-foreground">{limitationResult.statutory_provision}</p>
											<p className="text-lg font-bold">
												Final Filing Deadline: {limitationResult.deadline_date}
												{limitationResult.condonable_outer_date && (
													<span className="text-sm font-normal text-amber-700 dark:text-amber-300 ml-2">
														(Outer Cap: {limitationResult.condonable_outer_date})
													</span>
												)}
											</p>
										</div>
										<Badge variant={limitationResult.is_expired ? "destructive" : "default"}>
											{limitationResult.is_expired
												? `Expired (${Math.abs(limitationResult.days_remaining)}d ago)`
												: `${limitationResult.days_remaining} day(s) remaining`}
										</Badge>
									</div>
									<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2">
										{limitationResult.intermediate_steps.map((st: any, idx: number) => (
											<div key={idx} className="p-2.5 border rounded bg-background text-xs">
												<p className="font-semibold">{st.step}</p>
												<p className="font-mono text-indigo-600 dark:text-indigo-400 mt-0.5">{st.date}</p>
												<p className="text-muted-foreground mt-0.5">{st.rule}</p>
											</div>
										))}
									</div>
									<p className="text-xs text-muted-foreground">{limitationResult.explainability_notes}</p>
								</div>
							)}
						</CardContent>
					</Card>

					<div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
						<div className="lg:col-span-5 space-y-3">
							{playbooks.map((pb: any) => (
								<Card
									key={pb.id}
									className={`cursor-pointer hover:border-indigo-500 ${
										selectedPlaybook?.id === pb.id ? "border-indigo-600 ring-1 ring-indigo-500" : ""
									}`}
									onClick={() => setSelectedPlaybook(pb)}
								>
									<CardHeader className="p-4">
										<div className="flex items-start justify-between gap-2">
											<CardTitle className="text-sm">{pb.title}</CardTitle>
											<Badge variant="outline" className="capitalize text-xs">
												{pb.domain}
											</Badge>
										</div>
										<CardDescription className="text-xs">
											{pb.subCategory} • Forum: {pb.jurisdictionForum}
										</CardDescription>
									</CardHeader>
								</Card>
							))}
						</div>

						<Card className="lg:col-span-7 h-fit">
							<CardHeader>
								<CardTitle className="text-lg">
									{selectedPlaybook ? selectedPlaybook.title : "Select a Playbook"}
								</CardTitle>
								<CardDescription>
									{selectedPlaybook
										? selectedPlaybook.jurisdictionForum
										: "Select any Civil, Criminal, Commercial, Arbitration, IBC, or SEBI playbook to view the complete litigation roadmap."}
								</CardDescription>
							</CardHeader>
							{selectedPlaybook && (
								<CardContent className="space-y-4 text-xs">
									<div className="p-2.5 border rounded bg-amber-50/50 dark:bg-amber-950/20">
										<span className="font-semibold">Limitation: </span>
										{selectedPlaybook.limitationSummary}
									</div>
									<div>
										<h5 className="font-semibold uppercase text-muted-foreground mb-1">Essential Elements</h5>
										<ul className="list-disc pl-4 space-y-1">
											{selectedPlaybook.essentialElements.map((e: string, i: number) => (
												<li key={i}>{e}</li>
											))}
										</ul>
									</div>
									<div>
										<h5 className="font-semibold uppercase text-muted-foreground mb-1">Procedural Steps</h5>
										<ol className="list-decimal pl-4 space-y-1">
											{selectedPlaybook.proceduralSteps.map((s: string, i: number) => (
												<li key={i}>{s}</li>
											))}
										</ol>
									</div>
									<div>
										<h5 className="font-semibold uppercase text-muted-foreground mb-1">Evidence Checklist</h5>
										<ul className="list-disc pl-4 space-y-1">
											{selectedPlaybook.evidenceChecklist.map((c: string, i: number) => (
												<li key={i}>{c}</li>
											))}
										</ul>
									</div>
									<div>
										<h5 className="font-semibold uppercase text-red-700 dark:text-red-300 mb-1">Common Pitfalls to Avoid</h5>
										<ul className="list-disc pl-4 space-y-1">
											{selectedPlaybook.commonPitfalls.map((p: string, i: number) => (
												<li key={i}>{p}</li>
											))}
										</ul>
									</div>
								</CardContent>
							)}
						</Card>
					</div>
				</TabsContent>

				{/* TAB 5: PLEADING & NOTICE DRAFTER */}
				{isAdvocate && (
					<TabsContent value="drafter" className="space-y-4">
						<div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
							<Card className="lg:col-span-5">
								<CardHeader>
									<CardTitle className="text-lg">Institutional Pleading &amp; Notice Drafter</CardTitle>
									<CardDescription>
										Generate court-formatted applications, legal notices, bail pleas, quashing petitions, plaints, and writ synopses.
									</CardDescription>
								</CardHeader>
								<CardContent className="space-y-3">
									<div className="space-y-1">
										<Label className="text-xs">Pleading / Notice Type</Label>
										<Select value={pleadingType} onValueChange={setPleadingType}>
											<SelectTrigger>
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="anticipatory_bail_bnss_482">Anticipatory Bail (BNSS Sec 482)</SelectItem>
												<SelectItem value="regular_bail_bnss_483">Regular Bail (BNSS Sec 483)</SelectItem>
												<SelectItem value="quashing_petition_bnss_528">FIR Quashing Petition (BNSS Sec 528)</SelectItem>
												<SelectItem value="cyber_defreeze_application">Cyber Freeze / De-Freezing Application (BNSS 497/503)</SelectItem>
												<SelectItem value="ni_138_demand_notice">NI Act Sec 138 Cheque Bounce Demand Notice</SelectItem>
												<SelectItem value="legal_notice_recovery">Civil / Commercial Recovery Legal Notice</SelectItem>
												<SelectItem value="civil_plaint_summary_o37">Summary Suit Plaint (CPC Order XXXVII)</SelectItem>
												<SelectItem value="written_statement">Written Statement / Defence Reply</SelectItem>
												<SelectItem value="arbitration_invocation_sec21">Arbitration Invocation Notice (Sec 21)</SelectItem>
												<SelectItem value="writ_petition_226">High Court Writ Petition (Art 226)</SelectItem>
												<SelectItem value="custom_pleading">Custom Application / Reply</SelectItem>
											</SelectContent>
										</Select>
									</div>
									{pleadingType === "custom_pleading" && (
										<Input
											value={customPleadingTitle}
											onChange={(e) => setCustomPleadingTitle(e.target.value)}
											placeholder="Custom Pleading Title"
										/>
									)}
									<div className="space-y-1">
										<Label className="text-xs">Court / Forum</Label>
										<Input value={forum} onChange={(e) => setForum(e.target.value)} />
									</div>
									<div className="grid grid-cols-2 gap-2">
										<div className="space-y-1">
											<Label className="text-xs">Petitioner / Client</Label>
											<Input
												value={petitionerOrClient}
												onChange={(e) => setPetitionerOrClient(e.target.value)}
												placeholder="Name / Company"
											/>
										</div>
										<div className="space-y-1">
											<Label className="text-xs">Respondent / Opponent</Label>
											<Input
												value={respondentOrOpponent}
												onChange={(e) => setRespondentOrOpponent(e.target.value)}
												placeholder="State / Opposite Party"
											/>
										</div>
									</div>
									<div className="space-y-1">
										<Label className="text-xs">Statutes Invoked (Comma-separated)</Label>
										<Input value={statutesText} onChange={(e) => setStatutesText(e.target.value)} />
									</div>
									<div className="space-y-1">
										<Label className="text-xs">Facts &amp; Legal Grounds</Label>
										<Textarea
											rows={4}
											value={factsAndGrounds}
											onChange={(e) => setFactsAndGrounds(e.target.value)}
											placeholder="Summarize dates, FIR/agreement details, and key grounds..."
										/>
									</div>
									<div className="space-y-1">
										<Label className="text-xs">Prayer / Relief Sought</Label>
										<Input
											value={reliefPrayed}
											onChange={(e) => setReliefPrayed(e.target.value)}
											placeholder="e.g., Grant pre-arrest bail in Crime No. 142/2026"
										/>
									</div>
									<Button
										className="w-full"
										disabled={
											!petitionerOrClient.trim() ||
											!respondentOrOpponent.trim() ||
											factsAndGrounds.trim().length < 15 ||
											!reliefPrayed.trim() ||
											draftPleadingMutation.isPending
										}
										onClick={() => draftPleadingMutation.mutate()}
										data-testid="button-draft-pleading"
									>
										<Wand2 className="w-4 h-4 mr-2" />
										{draftPleadingMutation.isPending ? "Drafting..." : "Generate Pleading / Notice"}
									</Button>
								</CardContent>
							</Card>

							<Card className="lg:col-span-7">
								<CardHeader>
									<div className="flex items-center justify-between">
										<CardTitle className="text-lg">
											{draftedPleading?.title || "Draft Preview"}
										</CardTitle>
										{draftedPleading?.draftText && (
											<Button
												size="sm"
												variant="outline"
												onClick={() => handleCopy(draftedPleading.draftText)}
											>
												{copied ? <Check className="w-4 h-4 mr-1" /> : <Copy className="w-4 h-4 mr-1" />}
												Copy Draft
											</Button>
										)}
									</div>
								</CardHeader>
								<CardContent className="space-y-4">
									{!draftedPleading ? (
										<p className="text-sm text-muted-foreground py-16 text-center">
											Fill in party details, forum, and grounds on the left to generate a court-ready draft.
										</p>
									) : (
										<>
											<Textarea
												rows={18}
												className="font-mono text-xs leading-relaxed"
												value={draftedPleading.draftText}
												onChange={(e) =>
													setDraftedPleading({ ...draftedPleading, draftText: e.target.value })
												}
											/>
											{draftedPleading.filingChecklist?.length > 0 && (
												<div className="p-3 border rounded-md bg-muted/30 text-xs">
													<p className="font-semibold mb-1">Filing &amp; Compliance Checklist:</p>
													<ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
														{draftedPleading.filingChecklist.map((c: string, i: number) => (
															<li key={i}>{c}</li>
														))}
													</ul>
												</div>
											)}
											<p className="text-xs italic text-muted-foreground">{draftedPleading.disclaimer}</p>
										</>
									)}
								</CardContent>
							</Card>
						</div>
					</TabsContent>
				)}

				{/* TAB 6: PRIVATE ADVOCATE MATTERS & HEARING DIARY */}
				{isAdvocate && (
					<TabsContent value="matters" className="space-y-4">
						<div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
							<Card className="lg:col-span-4">
								<CardHeader>
									<CardTitle className="text-lg">Add Private Litigation Matter</CardTitle>
									<CardDescription>
										Strictly isolated to your Legal Portal account; never shared with CAs, CSs, or agreement vetting.
									</CardDescription>
								</CardHeader>
								<CardContent className="space-y-3">
									<Input
										value={matterTitle}
										onChange={(e) => setMatterTitle(e.target.value)}
										placeholder="Matter Title (e.g., ABC Pvt Ltd v. XYZ — Sec 34)"
									/>
									<Select value={matterDomain} onValueChange={setMatterDomain}>
										<SelectTrigger>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="civil">Civil</SelectItem>
											<SelectItem value="criminal">Criminal</SelectItem>
											<SelectItem value="commercial">Commercial / NI 138</SelectItem>
											<SelectItem value="arbitration">Arbitration</SelectItem>
											<SelectItem value="insolvency">IBC / NCLT</SelectItem>
											<SelectItem value="constitutional">Writ / Constitutional</SelectItem>
											<SelectItem value="regulatory">SEBI / SAT</SelectItem>
										</SelectContent>
									</Select>
									<Input
										value={matterForum}
										onChange={(e) => setMatterForum(e.target.value)}
										placeholder="Court / Forum (e.g., Bombay High Court)"
									/>
									<Input
										value={matterCaseNumber}
										onChange={(e) => setMatterCaseNumber(e.target.value)}
										placeholder="Case / FIR Number (Optional)"
									/>
									<div className="space-y-1">
										<Label className="text-xs">Next Hearing Date</Label>
										<Input
											type="date"
											value={matterNextHearing}
											onChange={(e) => setMatterNextHearing(e.target.value)}
										/>
									</div>
									<Textarea
										rows={3}
										value={matterNotes}
										onChange={(e) => setMatterNotes(e.target.value)}
										placeholder="Strategy notes / brief summary..."
									/>
									<Button
										className="w-full"
										disabled={!matterTitle.trim() || !matterForum.trim() || createMatterMutation.isPending}
										onClick={() => createMatterMutation.mutate()}
									>
										<Plus className="w-4 h-4 mr-2" />
										Add Matter
									</Button>
								</CardContent>
							</Card>

							<Card className="lg:col-span-8">
								<CardHeader>
									<CardTitle className="text-lg">Your Active Matters &amp; Hearing Diary</CardTitle>
								</CardHeader>
								<CardContent>
									{matters.length === 0 ? (
										<p className="text-sm text-muted-foreground py-12 text-center">
											No matters logged yet. Add your first civil, criminal, or commercial matter on the left.
										</p>
									) : (
										<div className="space-y-3">
											{matters.map((m: any) => (
												<div key={m.id} className="p-3 border rounded-lg space-y-1">
													<div className="flex items-center justify-between gap-2 flex-wrap">
														<h4 className="font-semibold text-sm">{m.title}</h4>
														<div className="flex items-center gap-2">
															<Badge variant="outline" className="font-mono text-xs">
																{m.matterNumber}
															</Badge>
															<Badge className="capitalize text-xs">{m.domain}</Badge>
														</div>
													</div>
													<p className="text-xs text-muted-foreground">
														{m.courtForum}
														{m.caseNumber ? ` • Case No: ${m.caseNumber}` : ""}
														{m.nextHearingDate ? ` • Next Hearing: ${m.nextHearingDate}` : ""}
													</p>
													{m.strategyNotes && <p className="text-xs mt-1">{m.strategyNotes}</p>}
												</div>
											))}
										</div>
									)}
								</CardContent>
							</Card>
						</div>
					</TabsContent>
				)}
			</Tabs>
		</div>
	);
}
