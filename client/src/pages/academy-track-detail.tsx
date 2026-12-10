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
import { NismExamPassModal } from "@/components/NismExamPassModal";
import { useToast } from "@/hooks/use-toast";

interface SampleMcqItem {
	id: string;
	question: string;
	options: string[];
	correctIndex: number;
	explanation: string;
	chapterTitle: string;
	topic: string;
}

interface TrackDetailPayload {
	slug: "nism" | "irdai" | "cfp" | "frm" | "cfa";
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
	trademarkDisclaimer: string;
}

export default function AcademyTrackDetailPage() {
	const [, matchMain] = useRoute("/academy/tracks/:trackSlug");
	const [, matchSub] = useRoute("/tracks/:trackSlug");
	const [, setLocation] = useLocation();
	const { toast } = useToast();

	const trackSlug = matchMain?.trackSlug || matchSub?.trackSlug || "frm";
	const [email, setEmail] = useState("");
	const [fullName, setFullName] = useState("");
	const [submitting, setSubmitting] = useState(false);
	const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
	const [passModalOpen, setPassModalOpen] = useState(false);
	const [passModalTab, setPassModalTab] = useState<"plans" | "analytics" | "cheatsheet">("plans");

	const { data: res, isLoading, refetch } = useQuery<{
		success: boolean;
		data?: TrackDetailPayload;
	}>({
		queryKey: [`/api/academy/tracks/${trackSlug}`],
	});

	const track = res?.data;

	useEffect(() => {
		setSelectedAnswers({});
	}, [trackSlug]);

	useEffect(() => {
		if (track) {
			document.title = `${track.name} — Syllabus, Free Practice & Pro Mocks | FintekPro Academy`;
		}
	}, [track]);

	const handleWaitlist = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!track || !email.trim()) return;
		setSubmitting(true);
		try {
			const r = await fetch("/api/academy/waitlist", {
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

	const answeredCount = Object.keys(selectedAnswers).length;
	const correctCount = (track?.sampleQuestions ?? []).filter(
		(q) => selectedAnswers[q.id] === q.correctIndex,
	).length;

	const defaultCalcTab =
		track?.slug === "frm"
			? "parametric_var"
			: track?.slug === "cfa"
				? "bond_duration"
				: track?.slug === "cfp"
					? "tvm"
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
							{/* Interactive Original LOS Practice Sampler */}
							{track.sampleQuestions && track.sampleQuestions.length > 0 && (
								<div className="p-5 rounded-2xl border border-emerald-500/30 bg-card space-y-4">
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<div>
											<h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
												<Sparkles className="h-4 w-4 text-emerald-500" />
												Try {track.sampleQuestions.length} Free Original {track.shortName} LOS Questions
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
										{track.sampleQuestions.map((q, idx) => {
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
								</div>
							)}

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
							{track.cheatSheetPreview && (
								<div className="p-5 rounded-2xl border border-amber-500/30 bg-amber-500/5 space-y-4">
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<h3 className="text-base font-extrabold flex items-center gap-2">
											<FileText className="h-4 w-4 text-amber-600" />
											{track.cheatSheetPreview.seriesCode} Formula &amp; Exam-Trap Sheet Preview
										</h3>
										<Badge variant="outline" className="font-mono text-[10px]">
											Printable Watermarked PDF in Pro
										</Badge>
									</div>
									<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
										{track.cheatSheetPreview.formulas.map((f) => (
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
									<span className="text-3xl font-extrabold">₹{track.priceFromInr.toLocaleString("en-IN")}</span>
									<span className="text-sm text-muted-foreground line-through">
										₹{track.marketComparisonInr.toLocaleString("en-IN")}
									</span>
									<span className="text-xs text-muted-foreground">+ GST</span>
								</div>

								{track.status === "live" ? (
									<div className="space-y-2.5">
										{(track.slug === "cfp" || track.slug === "frm") && (
											<div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs">
												Apply launch coupon <strong className="font-mono">EARLYBIRD25</strong> for <strong>25% OFF</strong> at checkout!
											</div>
										)}
										<Button
											className="w-full h-10 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs gap-1.5"
											onClick={() => {
												setPassModalTab("plans");
												setPassModalOpen(true);
											}}
										>
											<Crown className="h-4 w-4" />
											<span>Unlock {track.shortName} Pro Exam Pass</span>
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
					courseId={track.courseId}
					courseTitle={track.name}
					defaultTab={passModalTab}
					defaultPlanCode={track.proPlanCode}
				/>
			)}
		</AcademyLayout>
	);
}
