import { useState, useEffect } from "react";
import { useRoute, useLocation, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
	CheckCircle2,
	XCircle,
	Play,
	Crown,
	ShieldCheck,
	BookOpen,
	Target,
	ExternalLink,
	AlertCircle,
	ArrowRight,
	Sparkles,
	GraduationCap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AcademyFinancialCalculator } from "@/components/AcademyFinancialCalculator";
import { AcademyPracticeWithMeHub } from "@/components/AcademyPracticeWithMeHub";
import { useAuth } from "@/hooks/useAuth";

interface SampleMcq {
	id: string;
	question: string;
	options: string[];
	correctIndex: number;
	explanation: string;
	chapterTitle: string;
	topic?: string;
}

interface PublicCourseData {
	slug: string;
	courseId: string;
	seriesCode: string;
	title: string;
	seoTitle: string;
	seoDescription: string;
	regulatoryEdition: string;
	examPattern: string;
	previewYoutubeVideoId: string | null;
	playlistUrl: string | null;
	totalVideosLive: number;
	totalMcqsAvailable: number;
	proPriceInr: number;
	mrpInr: number;
	validityDays: number;
	feebackEligible: boolean;
	highlights: string[];
	sampleQuestions: SampleMcq[];
	cheatSheetPreview?: {
		seriesCode: string;
		regulatoryEdition: string;
		formulas: Array<{ label: string; formula: string; workedExample: string }>;
		examTraps: string[];
	};
}

export default function PublicNismCoursePage() {
	const [, params] = useRoute("/nism/:slug");
	const [, setLocation] = useLocation();
	const { user } = useAuth();
	const activeSlug = params?.slug || "series-vd-sif";

	const hasFreeComplimentaryRole = (() => {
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

	const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});

	const { data: catalogRes } = useQuery<{
		success: boolean;
		data?: { items: PublicCourseData[] };
	}>({
		queryKey: ["/api/academy/nism/public/courses"],
	});

	const { data: courseRes, isLoading } = useQuery<{
		success: boolean;
		data?: PublicCourseData;
	}>({
		queryKey: [`/api/academy/nism/public/courses/${activeSlug}`],
	});

	const course = courseRes?.data;
	const catalog = catalogRes?.data?.items ?? [];

	const { data: courseAccessRes } = useQuery<{
		success: boolean;
		data?: {
			hasProAccess: boolean;
			complimentaryTier?: string | null;
			complimentaryLabel?: string | null;
		};
	}>({
		queryKey: [`/api/academy/nism/courses/${course?.courseId || "nism-vd"}/access`],
		enabled: Boolean(user && course?.courseId),
	});

	const isComplimentaryFree =
		hasFreeComplimentaryRole || Boolean(courseAccessRes?.data?.complimentaryTier);
	const complimentaryLabel =
		courseAccessRes?.data?.complimentaryLabel || "Complimentary Free All-Access";

	// Reset sample answers when switching series
	useEffect(() => {
		setSelectedAnswers({});
	}, [activeSlug]);

	// Dynamic SEO title & meta description for Google Search indexing
	useEffect(() => {
		if (!course) return;
		document.title = course.seoTitle;
		let metaDesc = document.querySelector('meta[name="description"]');
		if (!metaDesc) {
			metaDesc = document.createElement("meta");
			metaDesc.setAttribute("name", "description");
			document.head.appendChild(metaDesc);
		}
		metaDesc.setAttribute("content", course.seoDescription);
	}, [course]);

	const answeredCount = Object.keys(selectedAnswers).length;
	const correctCount = (course?.sampleQuestions ?? []).filter(
		(q) => selectedAnswers[q.id] === q.correctIndex,
	).length;

	return (
		<div className="min-h-screen bg-background text-foreground">
			{/* Top Institutional Nav Strip */}
			<header className="sticky top-0 z-30 border-b border-border/80 bg-slate-950/95 text-white backdrop-blur-md">
				<div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
					<Link href="/" className="flex items-center gap-2 font-extrabold tracking-tight text-sm sm:text-base">
						<GraduationCap className="h-5 w-5 text-amber-400" />
						<span>FintekPro Academy</span>
						<Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-mono hidden sm:inline-flex">
							NISM 2026
						</Badge>
					</Link>
					<div className="flex items-center gap-2">
						<a
							href="https://www.youtube.com/@fintekpro"
							target="_blank"
							rel="noreferrer"
							className="text-xs text-slate-300 hover:text-white hidden sm:inline-flex items-center gap-1"
						>
							<Play className="h-3.5 w-3.5 text-red-400 fill-current" />
							<span>@fintekpro YouTube</span>
						</a>
						<Button
							size="sm"
							className="h-8 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs"
							onClick={() => setLocation("/auth?redirect=/agent/knowledge-hub/certifications")}
						>
							Sign In / Unlock Pro
						</Button>
					</div>
				</div>
			</header>

			{/* Series Quick-Switcher Rail */}
			{catalog.length > 0 && (
				<div className="border-b border-border/60 bg-muted/30">
					<div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center gap-1.5 overflow-x-auto">
						{catalog.map((item) => {
							const isCurrent = item.slug === activeSlug;
							return (
								<button
									key={item.slug}
									type="button"
									onClick={() => setLocation(`/nism/${item.slug}`)}
									className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-all ${
										isCurrent
											? "bg-slate-900 text-white dark:bg-emerald-600 border-slate-900 dark:border-emerald-600"
											: "bg-card text-muted-foreground hover:text-foreground border-border/70"
									}`}
								>
									{item.seriesCode.replace("NISM-SERIES-", "Series ")}
								</button>
							);
						})}
					</div>
				</div>
			)}

			{isLoading || !course ? (
				<div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-muted-foreground">
					Loading FintekPro Academy NISM course...
				</div>
			) : (
				<main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
					{/* Udemy-Style Hero + Sticky Checkout Grid */}
					<div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
						{/* Left 8 Cols: Hero + Embedded Free Video + Highlights + 5-Q Sample Quiz */}
						<div className="lg:col-span-8 space-y-6">
							<div className="p-6 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 text-white border border-emerald-500/30 space-y-4">
								<div className="flex items-center gap-2 flex-wrap">
									<Badge className="bg-amber-500 text-slate-950 font-mono text-[10px] font-extrabold">
										{course.seriesCode}
									</Badge>
									<Badge
										variant="outline"
										className="border-emerald-400/40 bg-emerald-500/15 text-emerald-200 text-[10px]"
									>
										{course.regulatoryEdition}
									</Badge>
								</div>

								<h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
									{course.title}
								</h1>

								<p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
									{course.seoDescription}
								</p>

								<div className="flex items-center gap-4 text-xs text-slate-200 flex-wrap pt-1">
									<span className="inline-flex items-center gap-1.5">
										<Play className="h-3.5 w-3.5 text-amber-400 fill-current" />
										<strong>{course.totalVideosLive}</strong> Free HD Videos
									</span>
									<span className="inline-flex items-center gap-1.5">
										<Target className="h-3.5 w-3.5 text-emerald-400" />
										<strong>{course.totalMcqsAvailable}+</strong> Accredited MCQs
									</span>
									<span className="inline-flex items-center gap-1.5">
										<ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
										{course.examPattern}
									</span>
								</div>
							</div>

							{/* Free Zero-Egress YouTube Preview Player */}
							{course.previewYoutubeVideoId && (
								<div className="rounded-2xl overflow-hidden border border-border bg-card shadow-sm">
									<div className="px-4 py-2.5 bg-muted/40 border-b border-border flex items-center justify-between text-xs">
										<span className="font-bold flex items-center gap-1.5">
											<Play className="h-3.5 w-3.5 text-red-500 fill-current" />
											Free Studio Masterclass Preview (Watch on FintekPro YouTube)
										</span>
										{course.playlistUrl && (
											<a
												href={course.playlistUrl}
												target="_blank"
												rel="noreferrer"
												className="text-amber-600 dark:text-amber-400 hover:underline font-semibold inline-flex items-center gap-1"
											>
												Full Free Playlist <ExternalLink className="h-3 w-3" />
											</a>
										)}
									</div>
									<div className="aspect-video w-full bg-black">
										<iframe
											src={`https://www.youtube-nocookie.com/embed/${course.previewYoutubeVideoId}?rel=0&modestbranding=1`}
											title={course.title}
											allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
											allowFullScreen
											className="w-full h-full border-0"
										/>
									</div>
								</div>
							)}

							{/* High-Yield 2026 Exam Traps */}
							<div className="p-5 rounded-2xl border border-border bg-card space-y-3">
								<h2 className="font-extrabold text-base flex items-center gap-2">
									<Sparkles className="h-4 w-4 text-amber-500" />
									High-Yield 2026 Exam Traps Covered in This Course
								</h2>
								<div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
									{course.highlights.map((item) => (
										<div
											key={item}
											className="p-3 rounded-xl bg-muted/30 border border-border/60 text-xs flex items-start gap-2 leading-relaxed"
										>
											<CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
											<span>{item}</span>
										</div>
									))}
								</div>
							</div>

							{/* Interactive 5-Question Free Sample Mock (Zero Login Required!) */}
							<div className="p-5 rounded-2xl border border-amber-500/40 bg-card space-y-4">
								<div className="flex items-center justify-between gap-2 flex-wrap">
									<div>
										<h2 className="font-extrabold text-base flex items-center gap-2">
											<Target className="h-4 w-4 text-amber-500" />
											Try 5 Real 2026 Exam Questions Free (No Signup Required)
										</h2>
										<p className="text-xs text-muted-foreground">
											Instant answer keys &amp; statutory rationales — experience FintekPro Academy quality before unlocking Pro.
										</p>
									</div>
									{answeredCount > 0 && (
										<Badge className="bg-emerald-600 text-white font-mono text-xs">
											Score: {correctCount} / {answeredCount}
										</Badge>
									)}
								</div>

								<div className="space-y-4">
									{course.sampleQuestions.map((q, qIdx) => {
										const picked = selectedAnswers[q.id];
										const isAnswered = picked !== undefined;
										return (
											<div
												key={q.id}
												className="p-4 rounded-xl border border-border/70 bg-muted/20 space-y-2.5"
											>
												<div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
													<span className="font-mono font-bold text-amber-600 dark:text-amber-400">
														Q{qIdx + 1} • {q.chapterTitle}
													</span>
												</div>
												<p className="text-xs sm:text-sm font-semibold text-foreground leading-snug">
													{q.question}
												</p>
												<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
													{q.options.map((opt, oIdx) => {
														const isCorrectOpt = oIdx === q.correctIndex;
														const isPicked = picked === oIdx;
														let cls =
															"border-border bg-background hover:border-amber-500/50 text-foreground";
														if (isAnswered) {
															if (isCorrectOpt) {
																cls =
																	"border-emerald-500 bg-emerald-500/15 text-emerald-900 dark:text-emerald-100 font-semibold";
															} else if (isPicked) {
																cls =
																	"border-rose-500 bg-rose-500/15 text-rose-900 dark:text-rose-100";
															} else {
																cls = "border-border/50 bg-muted/30 text-muted-foreground opacity-70";
															}
														}
														return (
															<button
																key={opt}
																type="button"
																onClick={() =>
																	setSelectedAnswers((prev) => ({
																		...prev,
																		[q.id]: oIdx,
																	}))
																}
																className={`text-left px-3 py-2 rounded-lg border text-xs transition-all flex items-center justify-between gap-2 ${cls}`}
															>
																<span>
																	<strong className="font-mono mr-1.5">
																		{String.fromCharCode(65 + oIdx)}.
																	</strong>
																	{opt}
																</span>
																{isAnswered && isCorrectOpt && (
																	<CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
																)}
																{isAnswered && isPicked && !isCorrectOpt && (
																	<XCircle className="h-3.5 w-3.5 text-rose-500 shrink-0" />
																)}
															</button>
														);
													})}
												</div>
												{isAnswered && (
													<div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-foreground leading-relaxed">
														<strong className="text-emerald-700 dark:text-emerald-400">
															Verified Rationale:{" "}
														</strong>
														{q.explanation}
													</div>
												)}
											</div>
										);
									})}
								</div>
							</div>

							{/* Interactive Practice With Me Studio: Timed Drills, Flip Flashcards, Mistake Notebook, Numerical Lab & 1-Page PDF */}
							<AcademyPracticeWithMeHub
								trackSlug={course.courseId}
								trackName={`${course.seriesCode}: ${course.title}`}
								governingBody="SEBI / NISM"
								questions={course.sampleQuestions.map((q) => ({
									...q,
									topic: q.topic || q.chapterTitle || course.seriesCode,
								}))}
								cheatSheet={course.cheatSheetPreview}
								videoLessons={
									course.previewYoutubeVideoId
										? [
												{
													id: `${course.courseId}-preview`,
													courseId: course.courseId,
													badge: course.seriesCode,
													title: course.title,
													durationLabel: "2:00",
													youtubeId: course.previewYoutubeVideoId,
												},
											]
										: []
								}
								trademarkDisclaimer="Independent educational preparation only — not affiliated with NISM or SEBI. Official exam fees are payable directly to NISM."
								candidateLabel={
									(user as { email?: string; firstName?: string } | null)?.email ||
									(user as { firstName?: string } | null)?.firstName ||
									"FintekPro Academy Learner"
								}
								isAuthenticated={Boolean(user)}
							/>

							{/* Deterministic Exam Financial Calculator (BA II Plus Style) */}
							<AcademyFinancialCalculator
								defaultTab={
									course.courseId === "nism-viii" || course.courseId === "nism-xiii"
										? "option_greeks"
										: course.courseId === "nism-iv" || course.courseId === "nism-vd"
											? "bond_duration"
											: course.courseId === "nism-xv"
												? "dcf_wacc"
												: "tvm"
								}
							/>
						</div>

						{/* Right 4 Cols: Sticky Udemy-Style Checkout & Conversion Card */}
						<aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4">
							<div className="p-5 rounded-2xl border-2 border-amber-500/50 bg-card shadow-lg space-y-4">
								<div className="flex items-center justify-between">
									<Badge className="bg-amber-600 text-white font-mono text-[10px]">
										PRO EXAM PASS ({course.validityDays} DAYS)
									</Badge>
									{course.feebackEligible && (
										<Badge
											variant="outline"
											className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold"
										>
											100% Fee-Back Eligible
										</Badge>
									)}
								</div>

								<div className="flex items-baseline gap-2">
									{isComplimentaryFree ? (
										<>
											<span className="text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
												₹0
											</span>
											<span className="text-sm text-muted-foreground line-through">
												₹{course.proPriceInr}
											</span>
											<Badge className="bg-emerald-600 text-white text-[10px] font-mono">
												COMPLIMENTARY FREE
											</Badge>
										</>
									) : (
										<>
											<span className="text-3xl font-extrabold text-foreground">
												₹{course.proPriceInr}
											</span>
											<span className="text-sm text-muted-foreground line-through">
												₹{course.mrpInr}
											</span>
											<span className="text-xs text-muted-foreground">+ 18% GST</span>
										</>
									)}
								</div>

								<div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-200">
									{isComplimentaryFree ? (
										<span>
											<strong>{complimentaryLabel}:</strong> All Pro mocks, Heatmaps &amp; Watermarked Formula Cheat Sheets are unlocked free for your account.
										</span>
									) : (
										<>
											Use launch code <strong className="font-mono">LAUNCH20</strong> for{" "}
											<strong>20% OFF</strong> (or <strong className="font-mono">PARTNER50</strong> for 50% off if empaneled).
										</>
									)}
								</div>

								<ul className="space-y-2 text-xs text-foreground">
									{[
										`All ${course.totalVideosLive} HD YouTube Revision Videos (Free Forever)`,
										`${course.totalMcqsAvailable}+ Accredited 2026 MCQs & Worked Numerics`,
										"Timed NISM CBT Simulator with Authentic Negative Marking",
										"Practice Mode (Instant Rationales) & Wrong-Only Re-attempt",
										"Chapter Weakness Heatmap & Watermarked Formula Cheat Sheet",
										...(course.feebackEligible
											? ["100% Fee-Back Credit on FintekPro Partner Empanelment"]
											: []),
									].map((feat) => (
										<li key={feat} className="flex items-start gap-2">
											<CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
											<span>{feat}</span>
										</li>
									))}
								</ul>

								<div className="space-y-2 pt-2">
									<Button
										className={
											isComplimentaryFree
												? "w-full h-10 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm gap-1.5"
												: "w-full h-10 bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs sm:text-sm gap-1.5"
										}
										onClick={() =>
											setLocation(
												isComplimentaryFree
													? "/agent/knowledge-hub/certifications"
													: "/auth?redirect=/agent/knowledge-hub/certifications",
											)
										}
									>
										<Crown className="h-4 w-4" />
										<span>
											{isComplimentaryFree ? "Open Free Pro Academy Suite" : "Unlock Pro Pass via UPI"}
										</span>
										<ArrowRight className="h-4 w-4" />
									</Button>
									<Button
										variant="outline"
										className="w-full h-9 text-xs font-semibold gap-1.5"
										onClick={() =>
											setLocation("/auth?redirect=/agent/knowledge-hub/certifications")
										}
									>
										<BookOpen className="h-3.5 w-3.5 text-emerald-500" />
										<span>Start 1 Free Full Demo Mock</span>
									</Button>
								</div>

								<div className="pt-2 border-t border-border/60 text-[10px] text-muted-foreground flex items-start gap-1.5 leading-relaxed">
									<AlertCircle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
									<span>
										Educational preparation platform only — official NISM exam fees (₹1,500–₹3,000 + GST) are payable directly to NISM. No pass guarantee is implied.
									</span>
								</div>
							</div>
						</aside>
					</div>
				</main>
			)}
		</div>
	);
}
