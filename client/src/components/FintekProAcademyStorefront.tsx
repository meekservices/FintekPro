import React, { useState, useMemo } from "react";
import {
	Play,
	Search,
	Sparkles,
	Crown,
	CheckCircle2,
	XCircle,
	BookOpen,
	Target,
	Clock,
	ExternalLink,
	FileText,
	ShieldCheck,
	Flame,
	Layers,
	GraduationCap,
	RotateCw,
	ArrowRight,
	Award,
	TrendingUp,
	Video,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";

export interface AcademyCourseItem {
	courseId: string;
	seriesCode: string;
	title: string;
	description?: string;
	category: string;
	cpeCredits: number;
	durationHours: number;
	passingPercentage?: number;
	examFeeInr?: number;
	syllabusUrl?: string;
	status: string;
	progressPercentage: number;
	lastScore?: number | null;
	certificateNumber?: string | null;
	availableMocksCount?: number;
	totalPracticeQuestions?: number;
	negativeMarking?: number;
}

interface DailyTrapQuestion {
	id: string;
	series: string;
	badge: string;
	question: string;
	options: string[];
	correctIndex: number;
	explanation: string;
	courseId: string;
}

const DAILY_EXAM_TRAPS: DailyTrapQuestion[] = [
	{
		id: "trap-pms-prim",
		series: "NISM Series XXI-A (2026)",
		badge: "SEBI PMS 2026",
		question:
			"Under SEBI (Portfolio Managers) Regulations, 2026, what is the minimum investment for Standard PMS vs the new PRIM mutual-fund-only route?",
		options: [
			"₹25L Standard / ₹10L PRIM",
			"₹50L Standard / ₹25L PRIM",
			"₹1Cr Standard / ₹50L PRIM",
			"₹50L Standard / ₹10L PRIM",
		],
		correctIndex: 1,
		explanation:
			"Standard PMS remains ₹50 lakh per client, while SEBI's 2026 PRIM route enables mutual-fund/ETF-only portfolios from ₹25 lakh.",
		courseId: "nism-xxia",
	},
	{
		id: "trap-87a-special",
		series: "NISM Series X-B (Budget 2026)",
		badge: "INCOME TAX §87A",
		question:
			"Under §115BAC New Tax Regime, can a resident individual apply the ₹60,000 Section 87A rebate against 20% §111A Equity STCG?",
		options: [
			"Yes, if total income is below ₹12 lakh",
			"Yes, up to ₹25,000 only",
			"No — special-rate §111A STCG & §112A LTCG are excluded",
			"Only for senior citizens above age 60",
		],
		correctIndex: 2,
		explanation:
			"Finance Act 2025 clarified that the §87A rebate applies strictly to normal slab income — never to special-rate equity STCG (§111A) or LTCG (§112A).",
		courseId: "nism-xb",
	},
	{
		id: "trap-aif-dissolution",
		series: "NISM Series XIX-A/B/C (AIF)",
		badge: "SEBI REG 29B",
		question:
			"To enter a Reg 29B Dissolution Period for unliquidated AIF investments, what minimum investor consent (by value) and manager-arranged bid floor are mandated?",
		options: [
			"50% consent & 10% bids",
			"66% consent & 20% bids",
			"75% consent & 25% bids",
			"100% unanimous consent",
		],
		correctIndex: 2,
		explanation:
			"SEBI replaced Liquidation Schemes with Reg 29B Dissolution Period requiring ≥75% investor approval by value plus bids arranged for ≥25% of unliquidated value.",
		courseId: "nism-xixa",
	},
	{
		id: "trap-vd-sif",
		series: "NISM Series V-D (Sept 2026)",
		badge: "SEBI MF-SIF",
		question:
			"What is the mandatory minimum investment threshold per investor PAN across SEBI Specialized Investment Fund (SIF) strategies?",
		options: ["₹5 lakh", "₹10 lakh", "₹25 lakh", "₹50 lakh"],
		correctIndex: 1,
		explanation:
			"SEBI SIF sits directly between Mutual Funds and PMS (₹50L) with a mandatory ₹10 lakh minimum per PAN (exempt for Accredited Investors).",
		courseId: "nism-vd",
	},
	{
		id: "trap-fisher-real",
		series: "NISM Series X-A (TVM Math)",
		badge: "EXACT FISHER TRAP",
		question:
			"If nominal portfolio return is 12% and inflation is 6%, what is the EXACT inflation-adjusted real return (not the rough subtraction)?",
		options: ["6.00%", "5.66%", "5.88%", "6.36%"],
		correctIndex: 1,
		explanation:
			"Exact Fisher Equation: ((1 + 0.12) / (1 + 0.06)) − 1 = 1.12 / 1.06 − 1 = 5.66% — one of the most frequent 1-mark traps in Series X-A.",
		courseId: "nism-xa",
	},
];

const VIDEO_BACKED_COURSES = new Set([
	"nism-vd",
	"nism-va",
	"nism-vb",
	"nism-cpe-mf",
	"nism-viii",
	"nism-iv",
	"nism-i",
	"nism-xiii",
	"nism-xa",
	"nism-xb",
	"nism-xv",
	"nism-xxia",
	"nism-xxib",
	"nism-xixa",
	"nism-xixb",
	"nism-xixc",
]);

const SPECIALIST_COURSES = new Set([
	"nism-vd",
	"nism-xa",
	"nism-xb",
	"nism-xv",
	"nism-xxia",
	"nism-xxib",
	"nism-xixa",
	"nism-xixb",
	"nism-xixc",
]);

interface FeaturedBatch {
	id: string;
	tag: string;
	tagColor: string;
	gradient: string;
	title: string;
	subtitle: string;
	courseIdForVideo: string;
	priceInr: number;
	mrpInr: number;
	validity: string;
	highlights: string[];
	feeback: boolean;
}

const FEATURED_BATCHES: FeaturedBatch[] = [
	{
		id: "batch-sif",
		tag: "NEW SEPT 2026",
		tagColor: "bg-amber-500 text-slate-950",
		gradient: "from-amber-600 via-orange-700 to-slate-950",
		title: "MF-SIF First-Mover Batch",
		subtitle: "NISM Series V-D • Preamble + 22 Ch • 175 Micro-Lessons",
		courseIdForVideo: "nism-vd",
		priceInr: 599,
		mrpInr: 1199,
		validity: "60 Days",
		highlights: ["306+ MCQs (-0.10 Neg CBT)", "₹10L SIF & Long-Short Math", "Free YouTube HD Playlist"],
		feeback: true,
	},
	{
		id: "batch-ria",
		tag: "BESTSELLER",
		tagColor: "bg-emerald-400 text-slate-950",
		gradient: "from-emerald-700 via-teal-800 to-slate-950",
		title: "SEBI RIA 2026 Dual Batch",
		subtitle: "Series X-A (L1) + Series X-B (L2) • 100% Live Videos",
		courseIdForVideo: "nism-xa",
		priceInr: 999,
		mrpInr: 1499,
		validity: "120 Days",
		highlights: ["IAASB Deposits & ₹1.51L Cap", "Budget 2026 §87A / §50AA", "Wrong-Only + Heatmap"],
		feeback: true,
	},
	{
		id: "batch-alts",
		tag: "HNI & INSTITUTIONAL",
		tagColor: "bg-violet-300 text-slate-950",
		gradient: "from-indigo-700 via-purple-800 to-slate-950",
		title: "Wealth & Alternatives Pro",
		subtitle: "SIF (V-D) + PMS (XXI-A/B) + AIF (XIX-A/B/C)",
		courseIdForVideo: "nism-xxia",
		priceInr: 1499,
		mrpInr: 2999,
		validity: "180 Days",
		highlights: ["6 Specialist Series Unlocked", "PRIM ₹25L, HWM & Reg 29B", "100% Partner Fee-Back"],
		feeback: true,
	},
	{
		id: "batch-deriv",
		tag: "BUDGET 2026 STT",
		tagColor: "bg-sky-300 text-slate-950",
		gradient: "from-sky-700 via-blue-800 to-slate-950",
		title: "Derivatives Mastery Pack",
		subtitle: "Series VIII + IV (IRD) + I (FX) + XIII (Common)",
		courseIdForVideo: "nism-viii",
		priceInr: 999,
		mrpInr: 1596,
		validity: "120 Days",
		highlights: ["260+ Composed MCQs", "-0.25 Neg CBT Simulator", "FBIL SORR & RBI 2025/26"],
		feeback: false,
	},
];

function getCourseVisualTheme(category: string, courseId: string) {
	const cid = courseId.toLowerCase();
	const cat = (category || "").toLowerCase();
	if (cid === "nism-vd" || cid.startsWith("nism-xxi") || cid.startsWith("nism-xix")) {
		return {
			gradient: "from-amber-600/90 via-orange-800/90 to-slate-950",
			accent: "text-amber-300",
			badge: cid === "nism-vd" ? "Sept 2026 SIF" : cid.startsWith("nism-xxi") ? "2026 PMS Regs" : "SEBI AIF 2026",
		};
	}
	if (cat.includes("advisory") || cat.includes("research") || cid.startsWith("nism-x")) {
		return {
			gradient: "from-indigo-700/90 via-violet-900/90 to-slate-950",
			accent: "text-indigo-200",
			badge: "2024–26 SEBI Updated",
		};
	}
	if (cat.includes("trading") || cid === "nism-viii" || cid === "nism-iv" || cid === "nism-i" || cid === "nism-xiii") {
		return {
			gradient: "from-sky-700/90 via-slate-900 to-slate-950",
			accent: "text-sky-200",
			badge: "Budget 2026 STT",
		};
	}
	if (cat.includes("distribut")) {
		return {
			gradient: "from-emerald-700/90 via-teal-900/90 to-slate-950",
			accent: "text-emerald-200",
			badge: "High Demand",
		};
	}
	return {
		gradient: "from-slate-700/90 via-slate-900 to-slate-950",
		accent: "text-slate-200",
		badge: "Official NISM",
	};
}

interface FintekProAcademyStorefrontProps {
	allCourses: AcademyCourseItem[];
	filteredCourses: AcademyCourseItem[];
	isLoading: boolean;
	searchQuery: string;
	onSearchChange: (val: string) => void;
	categoryFilter: string;
	onCategoryChange: (cat: string) => void;
	launchingCourseId: string | null;
	hasProForCourse: (courseId: string) => boolean;
	onWatchVideos: (courseId: string) => void;
	onOpenStudyNotes: (courseId: string) => void;
	onOpenCurriculum: (courseId: string) => void;
	onStartPracticeTest: (courseId: string, paper: string, mode: "practice" | "exam") => void;
	onOpenProModal: (courseId: string, courseTitle: string, tab: "plans" | "analytics") => void;
	onLaunchLms: (courseId: string) => void;
	onOpenSyllabus: (url?: string) => void;
}

export function FintekProAcademyStorefront({
	allCourses,
	filteredCourses,
	isLoading,
	searchQuery,
	onSearchChange,
	categoryFilter,
	onCategoryChange,
	launchingCourseId,
	hasProForCourse,
	onWatchVideos,
	onOpenStudyNotes,
	onOpenCurriculum,
	onStartPracticeTest,
	onOpenProModal,
	onLaunchLms,
	onOpenSyllabus,
}: FintekProAcademyStorefrontProps) {
	const [videoOnly, setVideoOnly] = useState(false);
	const [trapIndex, setTrapIndex] = useState(0);
	const [selectedTrapOption, setSelectedTrapOption] = useState<number | null>(null);

	const activeTrap = DAILY_EXAM_TRAPS[trapIndex % DAILY_EXAM_TRAPS.length];

	const categoryTabs = useMemo(
		() => [
			{ id: "all", label: "All Series", count: allCourses.length },
			{
				id: "Distribution",
				label: "MF & Distribution",
				count: allCourses.filter((c) => (c.category || "").toLowerCase().includes("distribut")).length,
			},
			{
				id: "Advisory",
				label: "RIA & Research",
				count: allCourses.filter(
					(c) =>
						(c.category || "").toLowerCase().includes("advisory") ||
						(c.category || "").toLowerCase().includes("research"),
				).length,
			},
			{
				id: "Trading",
				label: "Derivatives",
				count: allCourses.filter((c) => (c.category || "").toLowerCase().includes("trading")).length,
			},
			{
				id: "Fund Management",
				label: "PMS & AIF",
				count: allCourses.filter(
					(c) =>
						(c.category || "").toLowerCase().includes("fund") ||
						(c.category || "").toLowerCase().includes("investment banking"),
				).length,
			},
			{
				id: "Operations",
				label: "Operations & SORM",
				count: allCourses.filter((c) => (c.category || "").toLowerCase().includes("operation")).length,
			},
			{
				id: "Compliance",
				label: "Compliance",
				count: allCourses.filter((c) => (c.category || "").toLowerCase().includes("compliance")).length,
			},
			{
				id: "Foundation",
				label: "Foundation & CPE",
				count: allCourses.filter(
					(c) =>
						(c.category || "").toLowerCase().includes("foundation") ||
						(c.category || "").toLowerCase().includes("education") ||
						(c.category || "").toLowerCase().includes("cpe"),
				).length,
			},
		],
		[allCourses],
	);

	const displayedCourses = useMemo(() => {
		return filteredCourses.filter((c) => {
			if (videoOnly && !VIDEO_BACKED_COURSES.has((c.courseId || "").toLowerCase())) {
				return false;
			}
			return true;
		});
	}, [filteredCourses, videoOnly]);

	return (
		<div className="space-y-6">
			{/* 1. UDEMY + PHYSICS WALLAH FLAGSHIP HERO + DAILY EXAM-TRAP CHALLENGE */}
			<div className="relative overflow-hidden rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 text-white shadow-lg">
				<div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-amber-500/15 blur-3xl pointer-events-none" />
				<div className="absolute -left-16 -bottom-24 h-64 w-64 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />

				<div className="relative grid grid-cols-1 lg:grid-cols-12 gap-6 p-5 sm:p-7 items-center">
					{/* Left Hero Copy + Udemy Search */}
					<div className="lg:col-span-7 space-y-4">
						<div className="flex items-center gap-2 flex-wrap">
							<Badge className="bg-amber-500 text-slate-950 font-extrabold text-[10px] tracking-wide px-2.5 py-0.5">
								FINTEKPRO ACADEMY • 2026 EDITION
							</Badge>
							<Badge
								variant="outline"
								className="border-emerald-400/40 bg-emerald-500/15 text-emerald-200 text-[10px] font-semibold gap-1"
							>
								<ShieldCheck className="h-3 w-3" />
								SEBI / NISM / Budget 2026 Aligned
							</Badge>
							<Badge
								variant="outline"
								className="border-white/20 bg-white/10 text-white/90 text-[10px] font-semibold"
							>
								100% Fee-Back on Partner Empanelment
							</Badge>
						</div>

						<div className="space-y-2">
							<h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
								Master NISM Certifications with{" "}
								<span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-300 to-emerald-300">
									HD Video Masterclasses &amp; CBT Mocks
								</span>
							</h2>
							<p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
								Watch all <strong className="text-white">132+ studio chapter videos free</strong> on FintekPro YouTube, then unlock authentic negative-marked CBT mocks, Wrong-Only drills, and Chapter Weakness Heatmaps starting at <strong className="text-amber-300">₹399</strong>.
							</p>
						</div>

						{/* Udemy-style instant search inside hero */}
						<div className="flex flex-col sm:flex-row gap-2.5 max-w-xl">
							<div className="relative flex-1">
								<Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
								<Input
									placeholder="Search NISM Series V-D, X-A, PMS, AIF, Derivatives..."
									value={searchQuery}
									onChange={(e) => onSearchChange(e.target.value)}
									className="pl-9 h-10 bg-white/10 border-white/20 text-white placeholder:text-slate-400 text-xs sm:text-sm focus-visible:ring-amber-400"
								/>
							</div>
							<Button
								className="h-10 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs sm:text-sm px-4 gap-1.5 shrink-0"
								onClick={() =>
									onOpenProModal("nism-vd", "FintekPro Academy NISM Pro Passes", "plans")
								}
							>
								<Crown className="h-4 w-4" />
								<span>Explore Pro Passes</span>
							</Button>
						</div>

						{/* PW Trust Metrics Bar */}
						<div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
							{[
								{ value: "132+", label: "Live HD Videos", icon: Video },
								{ value: "15 Series", label: "Video-Backed", icon: Layers },
								{ value: "1,479+", label: "Accredited MCQs", icon: Target },
								{ value: "₹399+", label: "Pro Pass (60d)", icon: Award },
							].map((stat) => (
								<div
									key={stat.label}
									className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 backdrop-blur-xs"
								>
									<div className="flex items-center gap-1.5 text-amber-300 font-extrabold text-sm sm:text-base">
										<stat.icon className="h-3.5 w-3.5 shrink-0" />
										<span>{stat.value}</span>
									</div>
									<div className="text-[10px] text-slate-300 mt-0.5">{stat.label}</div>
								</div>
							))}
						</div>
					</div>

					{/* Right Column: Physics Wallah-Inspired Daily 1-Mark Exam Trap Widget */}
					<div className="lg:col-span-5">
						<div className="rounded-xl bg-slate-900/90 border border-amber-500/40 p-4 space-y-3 shadow-xl">
							<div className="flex items-center justify-between gap-2">
								<div className="flex items-center gap-1.5">
									<Flame className="h-4 w-4 text-amber-400" />
									<span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
										Daily 1-Mark Exam Trap
									</span>
								</div>
								<Badge className="bg-amber-500/20 text-amber-200 border border-amber-500/40 font-mono text-[10px]">
									{activeTrap.badge}
								</Badge>
							</div>

							<p className="text-xs sm:text-sm font-semibold text-white leading-snug">
								{activeTrap.question}
							</p>

							<div className="space-y-1.5">
								{activeTrap.options.map((opt, idx) => {
									const isPicked = selectedTrapOption === idx;
									const isAnswered = selectedTrapOption !== null;
									const isCorrectOpt = idx === activeTrap.correctIndex;
									let style =
										"bg-white/5 border-white/15 text-slate-200 hover:bg-white/10 hover:border-amber-400/50";
									if (isAnswered) {
										if (isCorrectOpt) {
											style = "bg-emerald-500/25 border-emerald-400 text-emerald-100 font-semibold";
										} else if (isPicked) {
											style = "bg-rose-500/25 border-rose-400 text-rose-100";
										} else {
											style = "bg-white/5 border-white/10 text-slate-400 opacity-70";
										}
									}
									return (
										<button
											key={opt}
											type="button"
											onClick={() => setSelectedTrapOption(idx)}
											className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-all flex items-center justify-between gap-2 ${style}`}
										>
											<span>
												<span className="font-mono font-bold mr-1.5 opacity-80">
													{String.fromCharCode(65 + idx)}.
												</span>
												{opt}
											</span>
											{isAnswered && isCorrectOpt && (
												<CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
											)}
											{isAnswered && isPicked && !isCorrectOpt && (
												<XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
											)}
										</button>
									);
								})}
							</div>

							{selectedTrapOption !== null ? (
								<div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-100 space-y-2">
									<p className="leading-relaxed">{activeTrap.explanation}</p>
									<div className="flex items-center justify-between gap-2 pt-1">
										<button
											type="button"
											onClick={() => onWatchVideos(activeTrap.courseId)}
											className="text-amber-300 hover:underline font-semibold inline-flex items-center gap-1"
										>
											<Play className="h-3 w-3 fill-current" />
											Watch {activeTrap.series}
										</button>
										<button
											type="button"
											onClick={() => {
												setTrapIndex((i) => i + 1);
												setSelectedTrapOption(null);
											}}
											className="text-white hover:text-amber-300 font-semibold inline-flex items-center gap-1"
										>
											Next Trap <ArrowRight className="h-3 w-3" />
										</button>
									</div>
								</div>
							) : (
								<div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
									<span>{activeTrap.series}</span>
									<button
										type="button"
										onClick={() => setTrapIndex((i) => i + 1)}
										className="text-amber-300 hover:underline"
									>
										Skip to next question →
									</button>
								</div>
							)}
						</div>
					</div>
				</div>
			</div>

			{/* 2. PHYSICS WALLAH-STYLE 2026 CAREER BATCHES / BUNDLES */}
			<div className="space-y-3">
				<div className="flex items-center justify-between gap-2 flex-wrap">
					<div>
						<h3 className="text-base sm:text-lg font-extrabold text-foreground flex items-center gap-2">
							<TrendingUp className="h-4 w-4 text-amber-500" />
							Featured 2026 Exam Batches &amp; Career Tracks
						</h3>
						<p className="text-xs text-muted-foreground">
							Curated multi-exam tracks designed around SEBI 2026 licensing paths — save up to 50% vs individual passes.
						</p>
					</div>
					<Button
						size="sm"
						variant="outline"
						className="text-xs h-8 border-amber-500/40 text-amber-700 dark:text-amber-400 gap-1.5"
						onClick={() =>
							onOpenProModal("nism-vd", "All FintekPro NISM Passes & Corporate Packs", "plans")
						}
					>
						<Crown className="h-3.5 w-3.5" />
						View Annual &amp; Corporate Plans
					</Button>
				</div>

				<div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
					{FEATURED_BATCHES.map((batch) => (
						<div
							key={batch.id}
							className="rounded-xl border border-border bg-card overflow-hidden shadow-xs hover:shadow-md hover:border-amber-500/50 transition-all flex flex-col justify-between"
						>
							<div>
								{/* Batch Poster Header */}
								<div className={`p-3.5 bg-gradient-to-br ${batch.gradient} text-white space-y-1.5`}>
									<div className="flex items-center justify-between gap-1.5">
										<Badge className={`${batch.tagColor} text-[9px] font-extrabold px-2 py-0.5`}>
											{batch.tag}
										</Badge>
										<span className="text-[10px] font-mono text-white/80">{batch.validity}</span>
									</div>
									<h4 className="font-extrabold text-sm leading-snug pt-0.5">{batch.title}</h4>
									<p className="text-[11px] text-white/80 line-clamp-1">{batch.subtitle}</p>
								</div>

								{/* Highlights */}
								<div className="p-3.5 space-y-2">
									<ul className="space-y-1.5">
										{batch.highlights.map((h) => (
											<li key={h} className="text-[11px] text-muted-foreground flex items-center gap-1.5">
												<CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
												<span>{h}</span>
											</li>
										))}
									</ul>
								</div>
							</div>

							{/* Price & Action Footer */}
							<div className="px-3.5 pb-3.5 pt-2 border-t border-border/60 space-y-2.5">
								<div className="flex items-baseline justify-between">
									<div className="flex items-baseline gap-1.5">
										<span className="text-lg font-extrabold text-foreground">₹{batch.priceInr}</span>
										<span className="text-xs text-muted-foreground line-through">₹{batch.mrpInr}</span>
										<span className="text-[10px] text-muted-foreground">+GST</span>
									</div>
									{batch.feeback && (
										<Badge
											variant="outline"
											className="text-[9px] border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
										>
											100% Fee-Back
										</Badge>
									)}
								</div>
								<div className="grid grid-cols-2 gap-1.5">
									<Button
										size="sm"
										variant="outline"
										className="h-8 text-[11px] font-semibold gap-1"
										onClick={() => onWatchVideos(batch.courseIdForVideo)}
									>
										<Play className="h-3 w-3 fill-current text-amber-500" />
										Free Videos
									</Button>
									<Button
										size="sm"
										className="h-8 text-[11px] font-bold bg-amber-600 hover:bg-amber-700 text-white"
										onClick={() => onOpenProModal(batch.courseIdForVideo, batch.title, "plans")}
									>
										Unlock Batch
									</Button>
								</div>
							</div>
						</div>
					))}
				</div>
			</div>

			{/* 3. UDEMY-STYLE FILTER BAR + COURSE CATALOG GRID */}
			<div className="space-y-4">
				<div className="flex flex-col gap-3 bg-card p-4 rounded-xl border border-border/80 shadow-xs">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
						<div className="flex items-center gap-2 flex-wrap">
							<h3 className="text-base font-extrabold text-foreground flex items-center gap-2">
								<GraduationCap className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
								All NISM Certification Courses
							</h3>
							<Badge variant="secondary" className="text-[11px] font-mono">
								{displayedCourses.length} Series
							</Badge>
						</div>

						<div className="flex items-center gap-2 flex-wrap">
							<button
								type="button"
								onClick={() => setVideoOnly((v) => !v)}
								className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 ${
									videoOnly
										? "bg-amber-600 text-white border-amber-600"
										: "bg-muted/40 text-muted-foreground border-border hover:text-foreground"
								}`}
							>
								<Play className="h-3 w-3 fill-current" />
								Video-Backed Only (16)
							</button>
							{searchQuery && (
								<Button
									size="sm"
									variant="ghost"
									className="h-7 text-xs"
									onClick={() => onSearchChange("")}
								>
									Clear Search ✕
								</Button>
							)}
						</div>
					</div>

					{/* Wrapping Category Pill Rail */}
					<div className="flex flex-wrap items-center gap-1.5 text-xs">
						{categoryTabs.map((cat) => {
							const active = categoryFilter === cat.id;
							return (
								<button
									key={cat.id}
									type="button"
									onClick={() => onCategoryChange(cat.id)}
									className={`px-3 py-1.5 rounded-full font-medium transition-all whitespace-nowrap flex items-center gap-1.5 border ${
										active
											? "bg-slate-900 text-white dark:bg-emerald-600 border-slate-900 dark:border-emerald-600 shadow-xs"
											: "bg-background text-muted-foreground hover:text-foreground hover:border-foreground/30 border-border/70"
									}`}
								>
									<span>{cat.label}</span>
									<span
										className={`text-[10px] px-1.5 rounded-full font-mono ${
											active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
										}`}
									>
										{cat.count}
									</span>
								</button>
							);
						})}
					</div>
				</div>

				{isLoading ? (
					<div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
						{[1, 2, 3, 4, 5, 6].map((i) => (
							<div key={i} className="h-80 rounded-xl bg-muted/40 animate-pulse border border-border" />
						))}
					</div>
				) : displayedCourses.length === 0 ? (
					<div className="text-center py-12 px-4 rounded-xl border border-dashed border-border bg-card/40 space-y-3">
						<BookOpen className="h-10 w-10 text-muted-foreground mx-auto opacity-40" />
						<div className="font-semibold text-base">No NISM certifications match your filter</div>
						<Button
							variant="outline"
							size="sm"
							className="text-xs"
							onClick={() => {
								onCategoryChange("all");
								onSearchChange("");
								setVideoOnly(false);
							}}
						>
							Reset All Filters
						</Button>
					</div>
				) : (
					<div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
						{displayedCourses.map((course) => {
							const cid = (course.courseId || "").toLowerCase();
							const hasVideos = VIDEO_BACKED_COURSES.has(cid);
							const isSpecialist = SPECIALIST_COURSES.has(cid);
							const isPro = hasProForCourse(course.courseId);
							const isCompleted = course.status === "completed" || course.status === "certified";
							const theme = getCourseVisualTheme(course.category, cid);
							const proPrice = isSpecialist ? 599 : 399;

							return (
								<div
									key={course.courseId}
									className="group rounded-2xl border border-border bg-card overflow-hidden shadow-xs hover:shadow-lg hover:border-amber-500/40 transition-all flex flex-col justify-between"
								>
									<div>
										{/* Udemy-style Visual Course Cover */}
										<div className={`relative h-32 p-4 bg-gradient-to-br ${theme.gradient} text-white flex flex-col justify-between`}>
											<div className="flex items-center justify-between gap-2">
												<Badge className="bg-black/45 backdrop-blur-xs text-white border border-white/20 font-mono text-[10px] font-bold">
													{course.seriesCode}
												</Badge>
												{isPro ? (
													<Badge className="bg-emerald-500 text-slate-950 font-extrabold text-[10px] gap-1">
														<Crown className="h-3 w-3" />
														PRO ACTIVE
													</Badge>
												) : (
													<Badge className="bg-white/15 backdrop-blur-xs text-white border border-white/20 text-[10px] font-semibold">
														{theme.badge}
													</Badge>
												)}
											</div>

											<div className="flex items-end justify-between gap-2">
												<div className="space-y-0.5 min-w-0">
													<div className={`text-[10px] font-semibold uppercase tracking-wider ${theme.accent}`}>
														{course.category}
													</div>
													<div className="text-xs text-white/90 font-medium truncate">
														FintekPro Institutional Academy
													</div>
												</div>
												{hasVideos && (
													<button
														type="button"
														onClick={() => onWatchVideos(cid)}
														className="h-9 px-3 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-[11px] flex items-center gap-1.5 shadow-md transition-transform group-hover:scale-105 shrink-0"
														title="Watch Free HD Video Masterclass"
													>
														<Play className="h-3.5 w-3.5 fill-current" />
														<span>Watch Free</span>
													</button>
												)}
											</div>
										</div>

										{/* Card Body */}
										<div className="p-4 space-y-3">
											<div>
												<h4 className="font-bold text-sm text-foreground leading-snug line-clamp-2 min-h-[2.5rem]">
													{course.title}
												</h4>
												<p className="text-[11px] text-muted-foreground line-clamp-2 mt-1 leading-relaxed">
													{course.description}
												</p>
											</div>

											{/* Udemy-style Compact Metadata Row */}
											<div className="flex items-center gap-3 text-[11px] text-muted-foreground flex-wrap">
												<span className="inline-flex items-center gap-1">
													<Clock className="h-3 w-3 text-amber-500" />
													{course.durationHours}h
												</span>
												<span className="inline-flex items-center gap-1 font-semibold text-foreground">
													<Target className="h-3 w-3 text-emerald-500" />
													{course.totalPracticeQuestions || 100} MCQs
												</span>
												<span className="inline-flex items-center gap-1">
													<CheckCircle2 className="h-3 w-3 text-sky-500" />
													{course.passingPercentage || 60}% ({course.negativeMarking ? `−${course.negativeMarking}` : "No neg"})
												</span>
											</div>

											{/* Progress Bar */}
											{course.progressPercentage > 0 && (
												<div className="space-y-1">
													<div className="flex justify-between text-[10px]">
														<span className="text-muted-foreground">LMS Progress</span>
														<span className="font-bold text-foreground">{course.progressPercentage}%</span>
													</div>
													<Progress value={course.progressPercentage} className="h-1.5" />
												</div>
											)}
										</div>
									</div>

									{/* Price + Action Footer */}
									<div className="px-4 pb-4 pt-3 border-t border-border/60 space-y-2.5 bg-muted/15">
										<div className="flex items-center justify-between gap-2">
											<div className="flex items-baseline gap-1.5">
												{isPro ? (
													<span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
														Full Pro Mock Suite Unlocked
													</span>
												) : (
													<>
														<span className="text-base font-extrabold text-foreground">₹{proPrice}</span>
														<span className="text-[11px] text-muted-foreground line-through">
															₹{proPrice === 599 ? 999 : 699}
														</span>
														<span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
															• Videos Free
														</span>
													</>
												)}
											</div>
											<div className="flex items-center gap-1">
												<button
													type="button"
													onClick={() => onOpenStudyNotes(course.courseId)}
													className="p-1.5 rounded-md text-muted-foreground hover:text-indigo-600 hover:bg-indigo-500/10"
													title="Study Guide & Formulas"
												>
													<BookOpen className="h-3.5 w-3.5" />
												</button>
												<button
													type="button"
													onClick={() => onOpenSyllabus(course.syllabusUrl)}
													className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
													title="Official NISM Syllabus"
												>
													<FileText className="h-3.5 w-3.5" />
												</button>
												{cid === "nism-vd" && (
													<button
														type="button"
														onClick={() => onOpenCurriculum("nism-vd")}
														className="p-1.5 rounded-md text-muted-foreground hover:text-emerald-600 hover:bg-emerald-500/10"
														title="22-Chapter Blueprint"
													>
														<Layers className="h-3.5 w-3.5" />
													</button>
												)}
											</div>
										</div>

										<div className="grid grid-cols-3 gap-1.5">
											<Button
												size="sm"
												variant="outline"
												className="h-8 text-[11px] font-semibold px-2 gap-1"
												onClick={() => onStartPracticeTest(course.courseId, "paper-1", "practice")}
											>
												<Target className="h-3 w-3 text-amber-500 shrink-0" />
												<span className="truncate">Mock</span>
											</Button>

											<Button
												size="sm"
												className={
													isPro
														? "h-8 text-[11px] font-bold px-2 bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
														: "h-8 text-[11px] font-bold px-2 bg-purple-600 hover:bg-purple-700 text-white gap-1"
												}
												onClick={() =>
													onOpenProModal(
														course.courseId,
														course.title,
														isPro ? "analytics" : "plans",
													)
												}
											>
												<Crown className="h-3 w-3 shrink-0" />
												<span className="truncate">{isPro ? "Heatmap" : "Pro Pass"}</span>
											</Button>

											<Button
												size="sm"
												variant="secondary"
												className="h-8 text-[11px] font-semibold px-2 gap-1"
												disabled={launchingCourseId === course.courseId}
												onClick={() => onLaunchLms(course.courseId)}
											>
												{launchingCourseId === course.courseId ? (
													<RotateCw className="h-3 w-3 animate-spin" />
												) : isCompleted ? (
													<ExternalLink className="h-3 w-3 shrink-0" />
												) : (
													<Sparkles className="h-3 w-3 shrink-0" />
												)}
												<span className="truncate">{isCompleted ? "LMS" : "NISM SSO"}</span>
											</Button>
										</div>
									</div>
								</div>
							);
						})}
					</div>
				)}
			</div>
		</div>
	);
}
