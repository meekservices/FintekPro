import React, { useState, useEffect } from "react";
import { useRoute, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
	CheckCircle2,
	Play,
	ArrowRight,
	Bell,
	Layers,
	AlertCircle,
	GraduationCap,
	Crown,
	FileText,
	Sparkles,
	XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { AcademyLayout } from "@/components/layout/AcademyLayout";
import { AcademyFinancialCalculator } from "@/components/AcademyFinancialCalculator";
import { AcademyPracticeWithMeHub } from "@/components/AcademyPracticeWithMeHub";
import { NismExamPassModal } from "@/components/NismExamPassModal";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { authedFetch } from "@/lib/queryClient";

interface SampleMcqItem {
	id: string;
	question: string;
	options: string[];
	correctIndex: number;
	explanation: string;
	chapterTitle: string;
	topic: string;
}

interface SubCourseItem {
	courseId: string;
	code: string;
	title: string;
	shortTitle: string;
	examPattern: string;
	proPlanCode: string;
	priceInr: number;
	mrpInr: number;
	validityDays: number;
	feebackEligible: boolean;
	highlights: string[];
	totalMcqsAvailable: number;
	sampleQuestions: SampleMcqItem[];
	cheatSheetPreview?: {
		seriesCode: string;
		regulatoryEdition: string;
		formulas: Array<{ label: string; formula: string; workedExample: string }>;
		examTraps: string[];
	};
}

interface TrackDetailPayload {
	slug: string;
	courseId: string;
	proPlanCode: string;
	name: string;
	shortName: string;
	status: "live" | "waitlist";
	tagline: string;
	description: string;
	governingBody: string;
	examFormat: string;
	priceFromInr: number;
	marketComparisonInr: number;
	validityLabel: string;
	overlapPctFromExisting: number;
	launchTarget: string;
	accentGradient: string;
	badgeLabel: string;
	waitlistCount: number;
	totalMcqsAvailable: number;
	directGlobalMcqCount: number;
	sampleQuestions: SampleMcqItem[];
	cheatSheetPreview?: {
		seriesCode: string;
		regulatoryEdition: string;
		formulas: Array<{ label: string; formula: string; workedExample: string }>;
		examTraps: string[];
	};
	subCourses?: SubCourseItem[];
	syllabusModules: Array<{
		code: string;
		title: string;
		weightPct: number;
		fintekproOverlapNote?: string;
	}>;
	starterCourses: Array<{
		slug: string;
		seriesCode: string;
		title: string;
		totalVideosLive: number;
		totalMcqsAvailable: number;
	}>;
	videoLessons?: Array<{
		id: string;
		courseId: string;
		badge: string;
		title: string;
		durationLabel: string;
		youtubeId: string;
		shortYoutubeId?: string;
	}>;
	youtubeChannelUrl?: string;
	youtubePlaylistUrl?: string;
	trademarkDisclaimer: string;
}

export default function AcademyTrackDetailPage() {
	const [, matchMain] = useRoute("/academy/tracks/:trackSlug");
	const [, matchSub] = useRoute("/tracks/:trackSlug");
	const [, setLocation] = useLocation();
	const { user } = useAuth();
	const { toast } = useToast();

	const isInternalStaff = (() => {
		if (!user) return false;
		const roleList: string[] = [];
		const u = user as { role?: string; roles?: string[] };
		if (typeof u.role === "string") roleList.push(u.role.toLowerCase());
		if (Array.isArray(u.roles)) {
			for (const r of u.roles) {
				if (typeof r === "string") roleList.push(r.toLowerCase());
			}
		}
		return roleList.some((r) =>
			["superadmin", "super_admin", "admin", "compliance_officer", "master_agent"].includes(r),
		);
	})();

	const trackSlug = matchMain?.trackSlug || matchSub?.trackSlug || "frm";
	const [email, setEmail] = useState("");
	const [fullName, setFullName] = useState("");
	const [submitting, setSubmitting] = useState(false);
	const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
	const [activeSubCourseId, setActiveSubCourseId] = useState<string | null>(null);
	const [activeVideoLessonId, setActiveVideoLessonId] = useState<string | null>(null);
	const [passModalOpen, setPassModalOpen] = useState(false);
	const [passModalTab, setPassModalTab] = useState<"plans" | "analytics" | "cheatsheet">("plans");

	const { data: res, isLoading, refetch } = useQuery<{
		success: boolean;
		data?: TrackDetailPayload;
	}>({
		queryKey: [`/api/academy/tracks/${trackSlug}`],
	});

	const track = res?.data;
	const activeSubCourse =
		track?.subCourses?.find((sc) => sc.courseId === activeSubCourseId) ??
		track?.subCourses?.[0] ??
		null;

	useEffect(() => {
		setSelectedAnswers({});
		setActiveSubCourseId(null);
		setActiveVideoLessonId(null);
	}, [trackSlug]);

	const [certName, setCertName] = useState("");
	const [issuingCert, setIssuingCert] = useState(false);
	const [issuedCert, setIssuedCert] = useState<{
		certId: string;
		displayCode: string;
		verifyUrl: string;
		linkedinAddUrl: string;
		gradeBand: string;
	} | null>(null);

	useEffect(() => {
		if (!track) return;
		const seoTitle = `${track.name} — Syllabus, Free Practice & Pro Mocks | FintekPro Academy`;
		const seoDescription = `${track.tagline}. ${track.examFormat}. Pro pass from ₹${track.priceFromInr} + GST with deterministic financial calculators & watermarked cheat sheets.`;
		const canonicalUrl = `https://academy.fintekpro.com/tracks/${track.slug}`;
		document.title = seoTitle;

		let metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
		if (!metaDesc) {
			metaDesc = document.createElement("meta");
			metaDesc.name = "description";
			document.head.appendChild(metaDesc);
		}
		metaDesc.content = seoDescription;

		let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
		if (!canonical) {
			canonical = document.createElement("link");
			canonical.rel = "canonical";
			document.head.appendChild(canonical);
		}
		canonical.href = canonicalUrl;

		const jsonLdScript = document.createElement("script");
		jsonLdScript.type = "application/ld+json";
		jsonLdScript.id = "academy-track-jsonld";
		jsonLdScript.text = JSON.stringify([
			{
				"@context": "https://schema.org",
				"@type": "Course",
				name: track.name,
				description: track.description,
				url: canonicalUrl,
				provider: {
					"@type": "Organization",
					name: "FintekPro Academy",
					sameAs: "https://academy.fintekpro.com",
				},
				educationalCredentialAwarded: track.governingBody,
				offers: {
					"@type": "Offer",
					price: String(track.priceFromInr),
					priceCurrency: "INR",
					availability:
						track.status === "live"
							? "https://schema.org/InStock"
							: "https://schema.org/PreOrder",
					url: canonicalUrl,
				},
			},
			{
				"@context": "https://schema.org",
				"@type": "FAQPage",
				mainEntity: [
					{
						"@type": "Question",
						name: `What is the exam pattern for ${track.shortName}?`,
						acceptedAnswer: {
							"@type": "Answer",
							text: `${track.examFormat}. Governed by ${track.governingBody}.`,
						},
					},
				],
			},
		]);
		document.getElementById("academy-track-jsonld")?.remove();
		document.head.appendChild(jsonLdScript);
		return () => {
			document.getElementById("academy-track-jsonld")?.remove();
		};
	}, [track]);

	const handleClaimCertificate = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!track) return;
		const scorePct =
			answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;
		if (scorePct < 50) {
			toast({
				title: "Score 50%+ to Unlock Certificate",
				description: "Answer at least half of the practice questions correctly to mint a verified certificate.",
				variant: "destructive",
			});
			return;
		}
		setIssuingCert(true);
		try {
			const res = await authedFetch("/api/academy/certificates/issue", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					candidateName: certName.trim() || "FintekPro Scholar",
					trackSlug: track.slug,
					courseId: activeSubCourse?.courseId || track.courseId,
					scorePct,
				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.message || "Could not issue certificate.");
			}
			setIssuedCert(json.data);
			toast({
				title: `Verified Certificate Issued (${json.data.gradeBand})`,
				description: `Credential ${json.data.displayCode} is ready to view or add to LinkedIn.`,
			});
		} catch (err) {
			toast({
				title: "Certificate Error",
				description: err instanceof Error ? err.message : "Unable to issue certificate.",
				variant: "destructive",
			});
		} finally {
			setIssuingCert(false);
		}
	};

	const handleWaitlist = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!track || !email.trim()) return;
		setSubmitting(true);
		try {
			const r = await authedFetch("/api/academy/waitlist", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					trackSlug: track.slug,
					email: email.trim(),
					fullName: fullName.trim() || undefined,
				}),
			});
			const json = await r.json();
			if (!r.ok || !json.success) throw new Error(json.message || "Registration failed.");
			toast({
				title: `Early-Bird Reserved (${json.data.reservedCoupon})`,
				description: `You're on the priority launch list for ${track.shortName}.`,
			});
			setEmail("");
			setFullName("");
			refetch();
		} catch (err) {
			toast({
				title: "Error",
				description: err instanceof Error ? err.message : "Could not join waitlist.",
				variant: "destructive",
			});
		} finally {
			setSubmitting(false);
		}
	};

	const activeQuestions =
		activeSubCourse?.sampleQuestions ?? track?.sampleQuestions ?? [];
	const activeCheatSheet =
		activeSubCourse?.cheatSheetPreview ?? track?.cheatSheetPreview;
	const activeCourseId = activeSubCourse?.courseId ?? track?.courseId ?? "nism-vd";
	const activeCourseTitle = activeSubCourse?.title ?? track?.name ?? "";
	const activePlanCode = activeSubCourse?.proPlanCode ?? track?.proPlanCode ?? "nism_spec_60d";
	const activePriceInr = activeSubCourse?.priceInr ?? track?.priceFromInr ?? 399;
	const activeMrpInr = activeSubCourse?.mrpInr ?? track?.marketComparisonInr ?? 999;

	const { data: courseAccessRes } = useQuery<{
		success: boolean;
		data?: {
			hasProAccess: boolean;
			complimentaryTier?: string | null;
			complimentaryLabel?: string | null;
		};
	}>({
		queryKey: [`/api/academy/nism/courses/${activeCourseId}/access`],
		enabled: Boolean(user && activeCourseId),
	});

	const hasFreeComplimentaryAccess =
		isInternalStaff || Boolean(courseAccessRes?.data?.complimentaryTier);
	const complimentaryAccessLabel =
		courseAccessRes?.data?.complimentaryLabel ||
		(isInternalStaff ? "Complimentary All-Access" : null);

	const answeredCount = activeQuestions.filter(
		(q) => typeof selectedAnswers[q.id] === "number",
	).length;
	const correctCount = activeQuestions.filter(
		(q) => selectedAnswers[q.id] === q.correctIndex,
	).length;

	const defaultCalcTab =
		track?.slug === "frm" || track?.slug === "climate-carbon" || track?.slug === "commodities-agri"
			? "parametric_var"
			: track?.slug === "cfa" || track?.slug === "regulatory-officers" || track?.slug === "retail-investor" || track?.slug === "trade-treasury" || track?.slug === "securitization-credit" || track?.slug === "municipal-public-finance" || track?.slug === "islamic-finance"
				? "bond_duration"
				: track?.slug === "cfp" || track?.slug === "pfrda" || track?.slug === "wealth" || track?.slug === "iii-fellowship" || track?.slug === "cross-border-gcc" || track?.slug === "step-family-office" || track?.slug === "singapore-apac-wealth" || track?.slug === "advisor-growth-behavior" || track?.slug === "global-mobility-tax"
					? "tvm"
					: track?.slug === "iibf" || track?.slug === "practitioner" || track?.slug === "bfsi-compliance" || track?.slug === "rera-infra" || track?.slug === "governance-forensic" || track?.slug === "internal-audit-erm" || track?.slug === "microfinance-sfb" || track?.slug === "gift-leasing"
						? "credit_underwriting"
						: track?.slug === "ibbi" || track?.slug === "ncfm" || track?.slug === "campus" || track?.slug === "global-accounting" || track?.slug === "vc-ma-deals" || track?.slug === "ai-finance-tools" || track?.slug === "vda-rwa-compliance" || track?.slug === "distressed-arc" || track?.slug === "sector-valuation-labs"
							? "dcf_wacc"
							: track?.slug === "caia" || track?.slug === "cmt" || track?.slug === "quant-algo"
								? "option_greeks"
								: "portfolio_ratios";

	return (
		<AcademyLayout>
			{isLoading || !track ? (
				<div className="max-w-6xl mx-auto px-4 py-16 text-center text-sm text-muted-foreground">
					Loading track blueprint...
				</div>
			) : (
				<div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
					{/* Track Hero */}
					<div className={`p-6 sm:p-8 rounded-3xl bg-gradient-to-br ${track.accentGradient} text-white shadow-lg space-y-4`}>
						<div className="flex items-center gap-2 flex-wrap">
							<Badge className="bg-amber-400 text-slate-950 font-extrabold text-[10px]">
								{track.badgeLabel}
							</Badge>
							<Badge variant="outline" className="border-white/25 bg-white/10 text-white text-[10px]">
								{track.governingBody}
							</Badge>
							<Badge variant="outline" className="border-white/25 bg-white/10 text-white text-[10px]">
								{track.launchTarget}
							</Badge>
							{track.totalMcqsAvailable > 0 && (
								<Badge variant="outline" className="border-emerald-300/40 bg-emerald-500/20 text-emerald-100 text-[10px] font-mono">
									{track.totalMcqsAvailable}+ Mapped MCQs Ready
								</Badge>
							)}
						</div>

						<h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight">
							{track.name}
						</h1>
						<p className="text-xs sm:text-sm text-white/85 max-w-3xl leading-relaxed">
							{track.description}
						</p>
						<div className="text-xs font-mono bg-black/25 border border-white/15 rounded-lg px-3 py-2 w-fit">
							{track.examFormat}
						</div>
					</div>

					<div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
						{/* Main Left Column */}
						<div className="lg:col-span-8 space-y-6">
							{/* Multi-Course Sub-Course Catalog Switcher (e.g., 5 IRDAI Courses: POSP + IC-38 Life/Health/General + BQP) */}
							{track.subCourses && track.subCourses.length > 0 && (
								<div className="p-5 rounded-2xl border border-sky-500/30 bg-card space-y-4">
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<div>
											<h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
												<GraduationCap className="h-4 w-4 text-sky-500" />
												Select Your {track.shortName} Licensing Course ({track.subCourses.length} Live Courses)
											</h2>
											<p className="text-xs text-muted-foreground">
												Click any course below to switch the interactive free practice quiz, IRDAI 2024 cheat sheet &amp; Pro pass checkout.
											</p>
										</div>
										<Badge className="bg-sky-600 text-white font-mono text-[10px]">
											IRDAI 2024 UPDATED
										</Badge>
									</div>

									<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
										{track.subCourses.map((sc) => {
											const isSelected = activeSubCourse?.courseId === sc.courseId;
											return (
												<button
													key={sc.courseId}
													type="button"
													onClick={() => setActiveSubCourseId(sc.courseId)}
													className={`text-left p-3.5 rounded-xl border transition-all space-y-1.5 ${
														isSelected
															? "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40"
															: "border-border bg-muted/20 hover:border-sky-500/50"
													}`}
												>
													<div className="flex items-center justify-between gap-1">
														<Badge
															variant={isSelected ? "default" : "outline"}
															className={`font-mono text-[9px] ${isSelected ? "bg-sky-600 text-white" : ""}`}
														>
															{sc.code}
														</Badge>
														<span className="text-[11px] font-extrabold text-foreground">
															₹{sc.priceInr}
														</span>
													</div>
													<div className="font-bold text-xs text-foreground line-clamp-2">
														{sc.title}
													</div>
													<div className="text-[10px] text-muted-foreground font-mono">
														{sc.totalMcqsAvailable}+ MCQs • {sc.validityDays}d
													</div>
												</button>
											);
										})}
									</div>

									{activeSubCourse && (
										<div className="p-3.5 rounded-xl bg-sky-500/5 border border-sky-500/25 space-y-2">
											<div className="flex items-center justify-between gap-2 flex-wrap">
												<span className="font-extrabold text-xs sm:text-sm text-foreground">
													{activeSubCourse.title}
												</span>
												<Badge variant="outline" className="font-mono text-[10px]">
													{activeSubCourse.examPattern}
												</Badge>
											</div>
											<div className="flex flex-wrap gap-2">
												{activeSubCourse.highlights.map((h) => (
													<span
														key={h}
														className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400"
													>
														<CheckCircle2 className="h-3 w-3 shrink-0" />
														{h}
													</span>
												))}
											</div>
										</div>
									)}
								</div>
							)}

							{/* Interactive Original LOS Practice Sampler */}
							{activeQuestions.length > 0 && (
								<div className="p-5 rounded-2xl border border-emerald-500/30 bg-card space-y-4">
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<div>
											<h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
												<Sparkles className="h-4 w-4 text-emerald-500" />
												Try {activeQuestions.length} Free Original {activeSubCourse?.shortTitle || track.shortName} Questions
											</h2>
											<p className="text-xs text-muted-foreground">
												Zero login required — test your readiness with instant step-by-step worked solutions.
											</p>
										</div>
										{answeredCount > 0 && (
											<Badge className="bg-emerald-600 text-white font-mono text-xs">
												Score: {correctCount}/{answeredCount}
											</Badge>
										)}
									</div>

									<div className="space-y-4">
										{activeQuestions.map((q, idx) => {
											const picked = selectedAnswers[q.id];
											const isAnswered = typeof picked === "number";
											const isRight = picked === q.correctIndex;
											return (
												<div
													key={q.id}
													className="p-4 rounded-xl border border-border bg-muted/20 space-y-3"
												>
													<div className="flex items-center justify-between gap-2 flex-wrap">
														<Badge variant="outline" className="font-mono text-[10px]">
															Q{idx + 1} • {q.topic}
														</Badge>
														<span className="text-[11px] text-muted-foreground">
															{q.chapterTitle}
														</span>
													</div>
													<p className="text-xs sm:text-sm font-semibold text-foreground leading-relaxed">
														{q.question}
													</p>
													<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
														{q.options.map((opt, oi) => {
															const chosen = picked === oi;
															const showCorrect = isAnswered && oi === q.correctIndex;
															const showWrong = isAnswered && chosen && !isRight;
															return (
																<button
																	key={`${q.id}-opt-${oi}`}
																	type="button"
																	onClick={() =>
																		setSelectedAnswers((prev) => ({
																			...prev,
																			[q.id]: oi,
																		}))
																	}
																	className={`text-left text-xs p-2.5 rounded-lg border transition-all flex items-start gap-2 ${
																		showCorrect
																			? "border-emerald-500 bg-emerald-500/15 text-foreground font-semibold"
																			: showWrong
																				? "border-destructive bg-destructive/10 text-foreground"
																				: "border-border bg-card hover:border-amber-500/50"
																	}`}
																>
																	<span className="font-mono font-bold text-[11px] shrink-0">
																		{String.fromCharCode(65 + oi)}.
																	</span>
																	<span className="flex-1">{opt}</span>
																	{showCorrect && <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />}
																	{showWrong && <XCircle className="h-4 w-4 text-destructive shrink-0" />}
																</button>
															);
														})}
													</div>
													{isAnswered && (
														<div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-foreground leading-relaxed">
															<strong className="text-emerald-700 dark:text-emerald-400">
																Worked Rationale:
															</strong>{" "}
															{q.explanation}
														</div>
													)}
												</div>
											);
										})}
									</div>

									{/* Claim Verified Digital Certificate & LinkedIn Share */}
									{answeredCount >= 3 && Math.round((correctCount / answeredCount) * 100) >= 50 && (
										<div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
											<div className="flex items-center justify-between gap-2 flex-wrap">
												<div className="text-xs sm:text-sm font-extrabold text-foreground flex items-center gap-1.5">
													<GraduationCap className="h-4 w-4 text-emerald-500" />
													Passed Practice Assessment ({Math.round((correctCount / answeredCount) * 100)}%) — Claim Your Verified Certificate
												</div>
												<Badge className="bg-emerald-600 text-white text-[10px]">
													HMAC-SHA256 + LinkedIn Ready
												</Badge>
											</div>

											{!issuedCert ? (
												<form onSubmit={handleClaimCertificate} className="flex flex-col sm:flex-row gap-2">
													<Input
														value={certName}
														onChange={(e) => setCertName(e.target.value)}
														placeholder="Enter your full name for the certificate"
														required
														className="h-9 text-xs flex-1"
													/>
													<Button
														type="submit"
														size="sm"
														disabled={issuingCert}
														className="h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
													>
														{issuingCert ? "Issuing..." : "Generate Verified Certificate"}
													</Button>
												</form>
											) : (
												<div className="flex items-center justify-between gap-2 flex-wrap">
													<span className="text-xs font-mono text-emerald-700 dark:text-emerald-300">
														Credential: {issuedCert.displayCode} ({issuedCert.gradeBand})
													</span>
													<div className="flex items-center gap-2">
														<Button
															size="sm"
															variant="outline"
															className="h-8 text-xs font-semibold"
															onClick={() => setLocation(`/verify/${issuedCert.certId}`)}
														>
															Open Certificate
														</Button>
														<a
															href={issuedCert.linkedinAddUrl}
															target="_blank"
															rel="noopener noreferrer"
														>
															<Button
																size="sm"
																className="h-8 bg-[#0A66C2] hover:bg-[#004182] text-white font-bold text-xs"
															>
																Add to LinkedIn
															</Button>
														</a>
													</div>
												</div>
											)}
										</div>
									)}
								</div>
							)}

							{/* Interactive Practice With Me Studio: Timed Drills, Flip Flashcards, Mistake Notebook & Step-by-Step Numerical Lab */}
							<AcademyPracticeWithMeHub
								trackSlug={track.slug}
								trackName={activeSubCourse?.shortTitle || track.shortName}
								governingBody={track.governingBody}
								questions={
									(activeSubCourse?.sampleQuestions?.length
										? activeSubCourse.sampleQuestions
										: track.sampleQuestions) || []
								}
								cheatSheet={activeSubCourse?.cheatSheetPreview || track.cheatSheetPreview}
								videoLessons={track.videoLessons || []}
								trademarkDisclaimer={track.trademarkDisclaimer}
								candidateLabel={user?.email || user?.firstName || "FintekPro Academy Learner"}
								isAuthenticated={Boolean(user)}
							/>

							{/* Embedded Deterministic Financial Exam Calculator */}
							<AcademyFinancialCalculator defaultTab={defaultCalcTab} />

							{/* Syllabus Topic Weightage Breakdown */}
							<div className="p-5 rounded-2xl border border-border bg-card space-y-4">
								<div className="flex items-center justify-between gap-2 flex-wrap">
									<h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
										<Layers className="h-4 w-4 text-amber-500" />
										Official Topic Weightage Blueprint (100% Mapped)
									</h2>
									<Badge variant="secondary" className="font-mono text-[11px]">
										~{track.overlapPctFromExisting}% Curriculum Overlap Live
									</Badge>
								</div>

								<div className="space-y-3">
									{track.syllabusModules.map((mod) => (
										<div
											key={mod.code}
											className="p-3.5 rounded-xl border border-border/70 bg-muted/20 space-y-2"
										>
											<div className="flex items-start justify-between gap-2">
												<div className="space-y-0.5">
													<div className="flex items-center gap-2">
														<Badge variant="outline" className="font-mono text-[10px]">
															{mod.code}
														</Badge>
														<span className="font-bold text-xs sm:text-sm text-foreground">
															{mod.title}
														</span>
													</div>
													{mod.fintekproOverlapNote && (
														<p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
															✓ {mod.fintekproOverlapNote}
														</p>
													)}
												</div>
												<span className="font-mono font-bold text-xs text-amber-600 dark:text-amber-400 shrink-0">
													{mod.weightPct}%
												</span>
											</div>
											<Progress value={mod.weightPct} className="h-1.5" />
										</div>
									))}
								</div>
							</div>

							{/* 1-Page Formula & Exam-Trap Preview */}
							{activeCheatSheet && (
								<div className="p-5 rounded-2xl border border-amber-500/30 bg-amber-500/5 space-y-4">
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<h3 className="text-base font-extrabold flex items-center gap-2">
											<FileText className="h-4 w-4 text-amber-600" />
											{activeCheatSheet.seriesCode} Formula &amp; Exam-Trap Sheet Preview
										</h3>
										<Badge variant="outline" className="font-mono text-[10px]">
											Printable Watermarked PDF in Pro
										</Badge>
									</div>
									<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
										{activeCheatSheet.formulas.map((f) => (
											<div key={f.label} className="p-3 rounded-xl bg-card border border-border space-y-1">
												<div className="text-xs font-bold text-foreground">{f.label}</div>
												<div className="text-[11px] font-mono text-amber-700 dark:text-amber-400 bg-muted/50 px-2 py-1 rounded">
													{f.formula}
												</div>
												<div className="text-[11px] text-muted-foreground">{f.workedExample}</div>
											</div>
										))}
									</div>
								</div>
							)}

							{/* Live Broadcast Video Masterclasses (youtube-nocookie.com — Zero GCP Hosting) */}
							{track.videoLessons && track.videoLessons.length > 0 && (() => {
								const activeLesson =
									track.videoLessons.find((v) => v.id === activeVideoLessonId) ??
									track.videoLessons.find((v) => v.courseId === activeSubCourse?.courseId) ??
									track.videoLessons[0];
								return (
									<div className="p-5 rounded-2xl border border-sky-500/30 bg-card shadow-sm space-y-4">
										<div className="flex flex-wrap items-center justify-between gap-2">
											<div>
												<h3 className="text-base font-extrabold flex items-center gap-2">
													<Play className="h-4 w-4 text-sky-500 fill-current" />
													Free 2-Min Broadcast Revision Videos (2024 Regs)
												</h3>
												<p className="text-xs text-muted-foreground">
													Streamed ad-lite via FintekPro YouTube Academy with interactive 1-mark exam quizzes &amp; captions.
												</p>
											</div>
											{track.youtubePlaylistUrl && (
												<a
													href={track.youtubePlaylistUrl}
													target="_blank"
													rel="noreferrer"
													className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1"
												>
													<span>Full Playlist on YouTube</span>
													<ArrowRight className="h-3.5 w-3.5" />
												</a>
											)}
										</div>
										<div className="relative w-full aspect-video rounded-xl overflow-hidden bg-slate-950 border border-border">
											<iframe
												src={`https://www.youtube-nocookie.com/embed/${activeLesson.youtubeId}?rel=0&modestbranding=1`}
												title={activeLesson.title}
												className="w-full h-full border-0"
												allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
												allowFullScreen
											/>
										</div>
										<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
											{track.videoLessons.map((lesson) => {
												const isCurrent = lesson.id === activeLesson.id;
												return (
													<button
														key={lesson.id}
														type="button"
														onClick={() => setActiveVideoLessonId(lesson.id)}
														className={`text-left p-2.5 rounded-xl border transition-all flex items-start justify-between gap-2 ${
															isCurrent
																? "border-sky-500 bg-sky-500/10"
																: "border-border bg-muted/30 hover:border-sky-500/50"
														}`}
													>
														<div className="space-y-0.5 min-w-0">
															<Badge variant="outline" className="font-mono text-[10px]">
																{lesson.badge} • {lesson.durationLabel}
															</Badge>
															<div className="text-xs font-bold text-foreground line-clamp-2">
																{lesson.title}
															</div>
														</div>
														<Play className="h-3.5 w-3.5 text-sky-500 shrink-0 mt-1" />
													</button>
												);
											})}
										</div>
									</div>
								);
							})()}

							{/* Closed-Loop YouTube Growth CTA Banner */}
							<div className="p-4 rounded-2xl border border-red-500/25 bg-gradient-to-r from-red-500/10 via-card to-amber-500/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
								<div className="space-y-0.5">
									<div className="text-xs font-extrabold uppercase tracking-wider text-red-600 dark:text-red-400">
										FintekPro Academy on YouTube (@fintekpro)
									</div>
									<p className="text-xs text-muted-foreground">
										Subscribe for daily 2-minute revision masterclasses, exam-trap Shorts &amp; full syllabus one-shot marathons.
									</p>
								</div>
								<a
									href={track.youtubeChannelUrl || "https://www.youtube.com/@fintekpro?sub_confirmation=1"}
									target="_blank"
									rel="noreferrer"
									className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs shrink-0 transition-colors"
								>
									<Play className="h-3.5 w-3.5 fill-current" />
									<span>Subscribe Free</span>
								</a>
							</div>

							{/* Free Live Starter Videos You Can Study TODAY */}
							{track.starterCourses.length > 0 && (
								<div className="p-5 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 space-y-3">
									<h3 className="text-base font-extrabold flex items-center gap-2">
										<Play className="h-4 w-4 text-emerald-600 fill-current" />
										Start Studying Overlapping Concepts Free Today
									</h3>
									<p className="text-xs text-muted-foreground">
										Build foundational mastery immediately with FintekPro&apos;s live NISM video masterclasses &amp; free 5-question sample mocks that directly overlap this syllabus:
									</p>
									<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
										{track.starterCourses.map((c) => (
											<button
												key={c.slug}
												type="button"
												onClick={() => setLocation(`/nism/${c.slug}`)}
												className="text-left p-3.5 rounded-xl border border-border bg-card hover:border-emerald-500/50 transition-all space-y-1.5"
											>
												<Badge variant="outline" className="font-mono text-[10px]">
													{c.seriesCode}
												</Badge>
												<div className="font-bold text-xs text-foreground line-clamp-2">
													{c.title}
												</div>
												<div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center justify-between pt-1">
													<span>
														{c.totalVideosLive} Free Videos • {c.totalMcqsAvailable}+ MCQs
													</span>
													<ArrowRight className="h-3.5 w-3.5" />
												</div>
											</button>
										))}
									</div>
								</div>
							)}
						</div>

						{/* Right Sticky Card: Live Pro Pass Checkout or Early-Bird Waitlist */}
						<aside className="lg:col-span-4 lg:sticky lg:top-20">
							<div className="p-5 rounded-2xl border-2 border-amber-500/40 bg-card shadow-md space-y-4">
								<div className="flex items-center justify-between">
									<Badge className={track.status === "live" ? "bg-emerald-600 text-white text-[10px] font-mono" : "bg-amber-600 text-white text-[10px] font-mono"}>
										{track.status === "live" ? "LIVE NOW" : "EARLY-BIRD ACCESS"}
									</Badge>
									<span className="text-xs text-muted-foreground">{track.validityLabel}</span>
								</div>

								<div className="flex items-baseline gap-2">
									{hasFreeComplimentaryAccess ? (
										<>
											<span className="text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
												₹0
											</span>
											<span className="text-sm text-muted-foreground line-through">
												₹{activePriceInr.toLocaleString("en-IN")}
											</span>
											<Badge className="bg-emerald-600 text-white text-[10px] font-mono">
												COMPLIMENTARY FREE
											</Badge>
										</>
									) : (
										<>
											<span className="text-3xl font-extrabold">₹{activePriceInr.toLocaleString("en-IN")}</span>
											<span className="text-sm text-muted-foreground line-through">
												₹{activeMrpInr.toLocaleString("en-IN")}
											</span>
											<span className="text-xs text-muted-foreground">+ GST</span>
										</>
									)}
								</div>

								{track.status === "live" || hasFreeComplimentaryAccess ? (
									<div className="space-y-2.5">
										{hasFreeComplimentaryAccess ? (
											<div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300">
												<strong>{complimentaryAccessLabel || "Complimentary Access Active"}:</strong> Pro CBT mocks, Wrong-Only drills, Heatmaps &amp; Watermarked Formula Cheat Sheets are unlocked free for this course.
											</div>
										) : (
											<>
												{(track.slug === "cfp" || track.slug === "frm") && (
													<div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs">
														Apply launch coupon <strong className="font-mono">EARLYBIRD25</strong> for <strong>25% OFF</strong> at checkout!
													</div>
												)}
												{track.slug === "irdai" && (
													<div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/30 text-xs">
														Selected: <strong>{activeSubCourse?.shortTitle || "IRDAI"}</strong> — or bundle POSP + all 3 IC-38 streams for <strong>₹499</strong>!
													</div>
												)}
											</>
										)}
										<Button
											className={
												hasFreeComplimentaryAccess
													? "w-full h-10 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs gap-1.5"
													: "w-full h-10 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs gap-1.5"
											}
											onClick={() => {
												setPassModalTab(hasFreeComplimentaryAccess ? "cheatsheet" : "plans");
												setPassModalOpen(true);
											}}
										>
											<Crown className="h-4 w-4" />
											<span>
												{hasFreeComplimentaryAccess
													? `Open Free ${activeSubCourse?.shortTitle || track.shortName} Pro Suite`
													: `Unlock ${activeSubCourse?.shortTitle || track.shortName} Pro Pass`}
											</span>
											<ArrowRight className="h-4 w-4" />
										</Button>
										<Button
											variant="outline"
											className="w-full h-9 text-xs font-semibold gap-1.5"
											onClick={() => {
												setPassModalTab("cheatsheet");
												setPassModalOpen(true);
											}}
										>
											<FileText className="h-3.5 w-3.5" />
											<span>Watermarked Formula Cheat Sheet</span>
										</Button>
										{track.slug === "irdai" && (
											<Button
												variant="secondary"
												className="w-full h-9 text-xs font-semibold gap-1.5"
												onClick={() => setLocation("/auth?redirect=/agent/knowledge-hub/certifications")}
											>
												<GraduationCap className="h-4 w-4" />
												<span>Launch 15-Hr POSP Partner LMS</span>
											</Button>
										)}
										{track.slug === "nism" && (
											<Button
												variant="secondary"
												className="w-full h-9 text-xs font-semibold gap-1.5"
												onClick={() => setLocation("/nism/series-vd-sif")}
											>
												<GraduationCap className="h-4 w-4" />
												<span>Browse 15+ Free NISM Video Courses</span>
											</Button>
										)}
									</div>
								) : (
									<form onSubmit={handleWaitlist} className="space-y-2.5">
										<div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs">
											Join waitlist to lock <strong className="font-mono">EARLYBIRD25</strong> (25% off launch price).
										</div>
										<Input
											value={fullName}
											onChange={(e) => setFullName(e.target.value)}
											placeholder="Your Name"
											aria-label="Your Name"
											className="h-9 text-xs"
										/>
										<Input
											required
											type="email"
											value={email}
											onChange={(e) => setEmail(e.target.value)}
											placeholder="Email Address *"
											aria-label="Email Address"
											className="h-9 text-xs"
										/>
										<Button
											type="submit"
											disabled={submitting || !email.trim()}
											className="w-full h-9 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs gap-1.5"
										>
											<Bell className="h-3.5 w-3.5" />
											{submitting ? "Reserving..." : "Reserve Early-Bird Spot"}
										</Button>
										{track.waitlistCount > 0 && (
											<div className="text-center text-[11px] text-muted-foreground">
												{track.waitlistCount} aspirants already waitlisted
											</div>
										)}
									</form>
								)}

								<div className="pt-2 border-t border-border/60 text-[10px] text-muted-foreground flex items-start gap-1.5 leading-relaxed">
									<AlertCircle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
									<span>{track.trademarkDisclaimer}</span>
								</div>
							</div>
						</aside>
					</div>
				</div>
			)}

			{track && (
				<NismExamPassModal
					isOpen={passModalOpen}
					onClose={() => setPassModalOpen(false)}
					courseId={activeCourseId}
					courseTitle={activeCourseTitle}
					defaultTab={passModalTab}
					defaultPlanCode={activePlanCode}
				/>
			)}
		</AcademyLayout>
	);
}
