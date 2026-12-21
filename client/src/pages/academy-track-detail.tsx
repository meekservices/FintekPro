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
	Clock,
	Code2,
	Copy,
	Download,
	ExternalLink,
	Flag,
	Headphones,
	ShieldCheck,
	BookOpenCheck,
} from "lucide-react";
import {
	buildColabStarterIpynb,
	buildNotebookLmStudyBriefMarkdown,
	type AcademyStudyCompanionConfig,
} from "@shared/academy-study-companion";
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
	category?: string;
	ceHours?: number;
	ceCategory?: "technical" | "ethics" | "regulatory" | "aml_compliance";
	circularEdition?: string;
	notebookLmUrl?: string;
	colabNotebookUrl?: string;
	studyCompanion?: AcademyStudyCompanionConfig;
	smeGovernance?: {
		reviewedBy: string;
		reviewerCredentials: string;
		lastReviewedAt: string;
		nextReviewDueAt: string;
		daysSinceReview: number;
		reviewCycleDays: number;
		freshnessStatus: "fresh" | "review_due_soon" | "stale_requires_sme_audit";
		effectiveEdition: string;
	};
	caseVignettes?: Array<{
		id: string;
		title: string;
		domainBadge: string;
		difficulty: "Institutional" | "Capstone" | "Compliance";
		scenarioNarrative: string;
		exhibit: {
			caption: string;
			headers: string[];
			rows: string[][];
		};
		questions: Array<{
			id: string;
			question: string;
			options: string[];
			correctIndex: number;
			explanation: string;
			bloomLevel: "Application" | "Analysis" | "Evaluation";
		}>;
	}>;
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
	const [vignetteAnswers, setVignetteAnswers] = useState<Record<string, number>>({});
	const [challengeQuestionId, setChallengeQuestionId] = useState<string | null>(null);
	const [challengeType, setChallengeType] = useState<"outdated_circular" | "ambiguous_stem" | "wrong_answer_key" | "typo">("outdated_circular");
	const [challengeRef, setChallengeRef] = useState("");
	const [challengeRationale, setChallengeRationale] = useState("");
	const [challengeSubmitting, setChallengeSubmitting] = useState(false);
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
		if (!user) {
			toast({
				title: "Sign In Required",
				description: "Sign in to mint an authenticated, registry-backed certificate and post CE hours to your transcript.",
				variant: "destructive",
			});
			setLocation(`/auth?redirect=${encodeURIComponent(`/academy/tracks/${track.slug}`)}`);
			return;
		}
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
					ceHours: track.ceHours,
					ceCategory: track.ceCategory,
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
	const handleSubmitQuestionChallenge = async (questionId: string) => {
		if (!user || !track) {
			toast({
				title: "Sign in required",
				description: "Please sign in to submit an MCQ or outdated-circular challenge.",
				variant: "destructive",
			});
			return;
		}
		if (challengeRationale.trim().length < 10) {
			toast({
				title: "More detail needed",
				description: "Please enter at least 10 characters explaining the issue.",
				variant: "destructive",
			});
			return;
		}
		setChallengeSubmitting(true);
		try {
			const r = await authedFetch("/api/academy/questions/challenge", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					trackSlug: track.slug,
					courseId: activeCourseId,
					questionId,
					challengeType,
					circularReference: challengeRef.trim() || undefined,
					rationale: challengeRationale.trim(),
				}),
			});
			const json = await r.json();
			if (!r.ok || !json.success) {
				throw new Error(json.message || "Challenge submission failed");
			}
			toast({
				title: "Challenge Submitted to SME Queue",
				description: `Ref #${json.data?.id ?? ""} logged for regulatory & editorial review.`,
			});
			setChallengeQuestionId(null);
			setChallengeRef("");
			setChallengeRationale("");
		} catch (err) {
			toast({
				title: "Submission Error",
				description: err instanceof Error ? err.message : "Could not submit challenge.",
				variant: "destructive",
			});
		} finally {
			setChallengeSubmitting(false);
		}
	};

	const activeCheatSheet =
		activeSubCourse?.cheatSheetPreview ?? track?.cheatSheetPreview;

	const handleCopyNotebookLmBrief = async () => {
		if (!track) return;
		const briefMd = buildNotebookLmStudyBriefMarkdown({
			trackSlug: track.slug,
			trackName: activeSubCourse?.title || track.name,
			governingBody: track.governingBody,
			circularEdition: track.circularEdition,
			ceHours: track.ceHours,
			syllabusModules: track.syllabusModules,
			formulas: activeCheatSheet?.formulas,
			examTraps: activeCheatSheet?.examTraps,
			customPrompts: track.studyCompanion?.notebookLmPrompts,
		});
		try {
			if (navigator?.clipboard?.writeText) {
				await navigator.clipboard.writeText(briefMd);
			} else {
				const textarea = document.createElement("textarea");
				textarea.value = briefMd;
				textarea.style.position = "fixed";
				textarea.style.opacity = "0";
				document.body.appendChild(textarea);
				textarea.select();
				document.execCommand("copy");
				document.body.removeChild(textarea);
			}
			toast({
				title: "NotebookLM Study Brief Copied",
				description:
					"Paste as a source in Google NotebookLM to generate an Audio Overview podcast or Q&A.",
			});
		} catch {
			toast({
				title: "Clipboard Unavailable",
				description: "Unable to copy automatically. Please allow clipboard access and retry.",
				variant: "destructive",
			});
		}
	};

	const handleDownloadColabNotebook = () => {
		if (!track || !track.studyCompanion?.colabLab) return;
		const lab = track.studyCompanion.colabLab;
		const ipynbJson = buildColabStarterIpynb({
			trackName: track.name,
			labTitle: lab.title,
			subtitle: lab.subtitle,
			pythonCode: lab.pythonCode,
			trackSlug: track.slug,
		});
		const blob = new Blob([ipynbJson], { type: "application/x-ipynb+json;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = lab.filename || `${track.slug}-fintekpro-lab.ipynb`;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		URL.revokeObjectURL(url);
		toast({
			title: "Colab Starter Notebook Downloaded",
			description: "Upload this .ipynb file to colab.research.google.com to run interactively for free.",
		});
	};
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

	// Verified CE Seat-Time anti-skipping heartbeat tracker (active only for signed-in CE tracks)
	const isCeTrack = track?.category === "continuing_education";
	const [seatTimeState, setSeatTimeState] = useState<{
		verifiedMinutes: number;
		requiredMinutes: number;
		seatTimePct: number;
		isCompleted: boolean;
		lastNote: string | null;
	} | null>(null);
	const [sendingHeartbeat, setSendingHeartbeat] = useState(false);

	useEffect(() => {
		if (!user || !isCeTrack || !track) {
			setSeatTimeState(null);
			return;
		}
		let cancelled = false;

		const fetchSeatTime = async () => {
			try {
				const r = await authedFetch(
					`/api/academy/ce/seat-time/${encodeURIComponent(activeCourseId)}?trackSlug=${encodeURIComponent(track.slug)}`,
				);
				if (!r.ok) return;
				const json = await r.json();
				if (!cancelled && json?.success && json?.data) {
					setSeatTimeState({
						verifiedMinutes: json.data.verifiedMinutes ?? 0,
						requiredMinutes: json.data.requiredMinutes ?? 30,
						seatTimePct: json.data.seatTimePct ?? 0,
						isCompleted: Boolean(json.data.isCompleted),
						lastNote: null,
					});
				}
			} catch {
				// Graceful degradation
			}
		};

		const sendHeartbeat = async (attentionPassed = false) => {
			const visible = document.visibilityState === "visible";
			try {
				const r = await authedFetch("/api/academy/ce/seat-time/heartbeat", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						trackSlug: track.slug,
						courseId: activeCourseId,
						tabVisible: visible,
						attentionChallengePassed: attentionPassed,
					}),
				});
				if (!r.ok) return;
				const json = await r.json();
				if (!cancelled && json?.success && json?.data?.status) {
					const st = json.data.status;
					setSeatTimeState({
						verifiedMinutes: st.verifiedMinutes,
						requiredMinutes: st.requiredMinutes,
						seatTimePct: st.seatTimePct,
						isCompleted: Boolean(st.isCompleted),
						lastNote: json.data.accepted
							? "+1 verified min logged"
							: json.data.reason === "TAB_NOT_VISIBLE"
								? "Paused while tab hidden"
								: `Active (next tick in ${json.data.retryAfterSec}s)`,
					});
				}
			} catch {
				// Non-blocking
			}
		};

		fetchSeatTime();
		const intervalId = window.setInterval(() => {
			if (document.visibilityState === "visible") {
				void sendHeartbeat(false);
			}
		}, 60_000);
		const onVisChange = () => {
			if (document.visibilityState === "hidden") {
				void sendHeartbeat(false);
			}
		};
		document.addEventListener("visibilitychange", onVisChange);

		return () => {
			cancelled = true;
			window.clearInterval(intervalId);
			document.removeEventListener("visibilitychange", onVisChange);
		};
	}, [user, isCeTrack, track?.slug, activeCourseId]);

	const handleConfirmActiveStudy = async () => {
		if (!user || !track) return;
		setSendingHeartbeat(true);
		try {
			const r = await authedFetch("/api/academy/ce/seat-time/heartbeat", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					trackSlug: track.slug,
					courseId: activeCourseId,
					tabVisible: document.visibilityState === "visible",
					attentionChallengePassed: true,
				}),
			});
			const json = await r.json();
			if (r.ok && json?.success && json?.data?.status) {
				const st = json.data.status;
				setSeatTimeState({
					verifiedMinutes: st.verifiedMinutes,
					requiredMinutes: st.requiredMinutes,
					seatTimePct: st.seatTimePct,
					isCompleted: Boolean(st.isCompleted),
					lastNote: json.data.accepted
						? "Active study confirmed (+1 min)"
						: `Wait ${json.data.retryAfterSec}s before next verified tick`,
				});
			}
		} finally {
			setSendingHeartbeat(false);
		}
	};

	const defaultCalcTab =
		track?.slug === "frm" || track?.slug === "climate-carbon" || track?.slug === "commodities-agri" || track?.slug === "basel-icaap-ecl-risk"
			? "parametric_var"
			: track?.slug === "cfa" || track?.slug === "regulatory-officers" || track?.slug === "retail-investor" || track?.slug === "trade-treasury" || track?.slug === "securitization-credit" || track?.slug === "municipal-public-finance" || track?.slug === "islamic-finance" || track?.slug === "ce-fixed-income-obpp-desk"
				? "bond_duration"
				: track?.slug === "cfp" || track?.slug === "pfrda" || track?.slug === "wealth" || track?.slug === "iii-fellowship" || track?.slug === "cross-border-gcc" || track?.slug === "step-family-office" || track?.slug === "singapore-apac-wealth" || track?.slug === "advisor-growth-behavior" || track?.slug === "global-mobility-tax"
					? "tvm"
					: track?.slug === "iibf" || track?.slug === "practitioner" || track?.slug === "bfsi-compliance" || track?.slug === "rera-infra" || track?.slug === "governance-forensic" || track?.slug === "internal-audit-erm" || track?.slug === "microfinance-sfb" || track?.slug === "gift-leasing" || track?.slug === "ce-las-lamf-credit-desk" || track?.slug === "icai-indas-bank-audit"
						? "credit_underwriting"
						: track?.slug === "ibbi" || track?.slug === "ncfm" || track?.slug === "campus" || track?.slug === "global-accounting" || track?.slug === "vc-ma-deals" || track?.slug === "ai-finance-tools" || track?.slug === "vda-rwa-compliance" || track?.slug === "distressed-arc" || track?.slug === "sector-valuation-labs" || track?.slug === "ce-unlisted-preipo-esop" || track?.slug === "reits-invits-smreits" || track?.slug === "ibbi-rv-land-plant"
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
							{typeof track.ceHours === "number" && track.ceHours > 0 && (
								<Badge className="bg-teal-400 text-slate-950 font-extrabold text-[10px]">
									{track.ceHours.toFixed(1)} CE HOURS • {(track.ceCategory || "regulatory").replace("_", " ").toUpperCase()}
								</Badge>
							)}
							{track.circularEdition && (
								<Badge variant="outline" className="border-amber-300/40 bg-amber-500/20 text-amber-100 text-[10px]">
									{track.circularEdition}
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
						{track.smeGovernance && (
							<div className="flex items-center gap-2 flex-wrap pt-1 text-[11px] text-white/90">
								<span className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/20 px-2.5 py-0.5 font-semibold">
									<ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
									Reviewed by {track.smeGovernance.reviewedBy} ({track.smeGovernance.reviewerCredentials})
								</span>
								<Badge
									className={`text-[10px] font-mono ${
										track.smeGovernance.freshnessStatus === "fresh"
											? "bg-emerald-500 text-slate-950"
											: track.smeGovernance.freshnessStatus === "review_due_soon"
												? "bg-amber-400 text-slate-950"
												: "bg-red-500 text-white"
									}`}
								>
									Freshness SLA:{" "}
									{track.smeGovernance.freshnessStatus === "fresh"
										? "FRESH"
										: track.smeGovernance.freshnessStatus === "review_due_soon"
											? "REVIEW DUE SOON"
											: "AUDIT DUE"}
								</Badge>
								<span className="text-[10px] font-mono text-white/75">
									Last Reviewed: {track.smeGovernance.lastReviewedAt} • Next: {track.smeGovernance.nextReviewDueAt}
								</span>
							</div>
						)}
					</div>

					<div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
						{/* Main Left Column */}
						<div className="lg:col-span-8 space-y-6">
							{/* Verified CE Seat-Time Anti-Skipping Tracker */}
							{user && isCeTrack && seatTimeState && (
								<div className="p-4 rounded-2xl border border-teal-500/35 bg-teal-500/5 space-y-2.5">
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<div className="flex items-center gap-2">
											<Clock className="h-4 w-4 text-teal-500" />
											<span className="text-sm font-extrabold text-foreground">
												Verified CE Seat-Time Tracker
											</span>
											<Badge
												className={
													seatTimeState.isCompleted
														? "bg-emerald-600 text-white text-[10px] font-mono"
														: "bg-teal-600 text-white text-[10px] font-mono"
												}
											>
												{seatTimeState.isCompleted ? "TIME REQUIREMENT MET" : "ANTI-SKIPPING ACTIVE"}
											</Badge>
										</div>
										<Button
											size="sm"
											variant="outline"
											disabled={sendingHeartbeat}
											className="h-7 text-[11px] font-semibold border-teal-500/40"
											onClick={handleConfirmActiveStudy}
										>
											{sendingHeartbeat ? "Confirming..." : "Confirm Active Study"}
										</Button>
									</div>
									<div className="flex items-center justify-between text-xs">
										<span className="text-muted-foreground">
											Active tab heartbeats logged automatically every 60s
											{seatTimeState.lastNote ? ` • ${seatTimeState.lastNote}` : ""}
										</span>
										<span className="font-mono font-bold text-foreground">
											{seatTimeState.verifiedMinutes} / {seatTimeState.requiredMinutes} min ({seatTimeState.seatTimePct}%)
										</span>
									</div>
									<Progress value={seatTimeState.seatTimePct} className="h-2" />
								</div>
							)}

							{/* Experienced Professional Fast-Track Diagnostic Banner */}
							{isCeTrack && (
								<div className={`p-4 rounded-2xl border space-y-2 ${
									answeredCount >= 4 && Math.round((correctCount / answeredCount) * 100) >= 80
										? "border-emerald-500/40 bg-emerald-500/10"
										: "border-amber-500/35 bg-amber-500/5"
								}`}>
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold">
											<Sparkles className="h-4 w-4 text-amber-500" />
											<span>Experienced Professional Fast-Track Diagnostic</span>
										</div>
										<Badge className={`text-[10px] font-mono ${
											answeredCount >= 4 && Math.round((correctCount / answeredCount) * 100) >= 80
												? "bg-emerald-600 text-white"
												: "bg-amber-600 text-white"
										}`}>
											{answeredCount === 0
												? "READY"
												: `${correctCount}/${answeredCount} (${Math.round((correctCount / answeredCount) * 100)}%)`}
										</Badge>
									</div>
									<p className="text-xs text-muted-foreground leading-relaxed">
										{answeredCount >= 4 && Math.round((correctCount / answeredCount) * 100) >= 80
											? "Fast-Track Diagnostic Passed (≥80%)! You have demonstrated mastery — claim your verifiable CE certificate below to auto-post credits to your transcript."
											: "Already familiar with baseline concepts? Complete at least 4 diagnostic MCQs below with ≥80% accuracy to confirm mastery and focus straight on regulatory deltas."}
									</p>
								</div>
							)}

							{/* Multi-Course Sub-Course Catalog Switcher (e.g., 5 IRDAI Courses: POSP + IC-38 Life/Health/General + BQP) */}
							{track.subCourses && track.subCourses.length > 0 && (
								<div className="p-5 rounded-2xl border border-sky-500/30 bg-card space-y-4">
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<div>
											<h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
												<GraduationCap className="h-4 w-4 text-sky-500" />
												Select Your {track.shortName} {track.category === "continuing_education" ? "CE Module" : "Course"} ({track.subCourses.length} Live {track.subCourses.length === 1 ? "Module" : "Courses"})
											</h2>
											<p className="text-xs text-muted-foreground">
												Click any module below to switch the interactive free practice quiz, watermarked cheat sheet &amp; Pro pass checkout.
											</p>
										</div>
										<Badge className="bg-sky-600 text-white font-mono text-[10px]">
											{track.circularEdition || track.launchTarget || "2026 UPDATED"}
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
														<div className="space-y-2">
															<div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-foreground leading-relaxed">
																<strong className="text-emerald-700 dark:text-emerald-400">
																	Worked Rationale:
																</strong>{" "}
																{q.explanation}
															</div>
															<div className="flex items-center justify-end">
																<button
																	type="button"
																	onClick={() => {
																		setChallengeQuestionId(
																			challengeQuestionId === q.id ? null : q.id,
																		);
																		setChallengeRef("");
																		setChallengeRationale("");
																	}}
																	className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground hover:text-amber-600 dark:hover:text-amber-400 transition-colors"
																>
																	<Flag className="h-3 w-3" />
																	Flag Outdated Circular / Challenge MCQ
																</button>
															</div>
															{challengeQuestionId === q.id && (
																<div className="p-3 rounded-lg border border-amber-500/35 bg-amber-500/5 space-y-2 text-xs">
																	<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
																		<select
																			value={challengeType}
																			onChange={(e) =>
																				setChallengeType(
																					e.target.value as
																						| "outdated_circular"
																						| "ambiguous_stem"
																						| "wrong_answer_key"
																						| "typo",
																				)
																			}
																			className="h-8 rounded-md border border-border bg-background px-2 text-xs"
																		>
																			<option value="outdated_circular">Outdated Circular / Rule</option>
																			<option value="wrong_answer_key">Wrong Answer Key</option>
																			<option value="ambiguous_stem">Ambiguous Stem</option>
																			<option value="typo">Typo / Formatting</option>
																		</select>
																		<Input
																			value={challengeRef}
																			onChange={(e) => setChallengeRef(e.target.value)}
																			placeholder="Circular / Act Ref (optional)"
																			className="h-8 text-xs"
																		/>
																	</div>
																	<Input
																		value={challengeRationale}
																		onChange={(e) => setChallengeRationale(e.target.value)}
																		placeholder="Briefly explain the correction or circular update (min 10 chars)"
																		className="h-8 text-xs"
																	/>
																	<div className="flex items-center justify-end gap-2">
																		<Button
																			size="sm"
																			variant="ghost"
																			className="h-7 text-[11px]"
																			onClick={() => setChallengeQuestionId(null)}
																		>
																			Cancel
																		</Button>
																		<Button
																			size="sm"
																			disabled={challengeSubmitting}
																			className="h-7 bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold"
																			onClick={() => void handleSubmitQuestionChallenge(q.id)}
																		>
																			{challengeSubmitting ? "Submitting..." : "Submit to SME Queue"}
																		</Button>
																	</div>
																</div>
															)}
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
							{/* Institutional Case-Study Vignettes / Item-Set Studio */}
							{track.caseVignettes && track.caseVignettes.length > 0 && (
								<div className="p-5 rounded-2xl border border-indigo-500/35 bg-card space-y-5">
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<div>
											<h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
												<BookOpenCheck className="h-5 w-5 text-indigo-500" />
												Institutional Case-Study Vignettes / Item Sets ({track.caseVignettes.length})
											</h2>
											<p className="text-xs text-muted-foreground">
												Multi-question scenario item sets with financial exhibits calibrated to CFA L2/L3, CFP Capstone &amp; Board-level governance standards.
											</p>
										</div>
										<Badge className="bg-indigo-600 text-white text-[10px] font-mono">
											VIGNETTE MODE
										</Badge>
									</div>

									{track.caseVignettes.map((vig) => (
										<div
											key={vig.id}
											className="p-4 rounded-xl border border-border bg-muted/15 space-y-4"
										>
											<div className="space-y-1.5">
												<div className="flex items-center gap-2 flex-wrap">
													<Badge variant="outline" className="font-mono text-[10px] border-indigo-500/40 text-indigo-600 dark:text-indigo-400">
														{vig.domainBadge}
													</Badge>
													<Badge variant="secondary" className="text-[10px]">
														{vig.difficulty}
													</Badge>
												</div>
												<h3 className="text-sm sm:text-base font-extrabold text-foreground">
													{vig.title}
												</h3>
												<p className="text-xs text-muted-foreground leading-relaxed">
													{vig.scenarioNarrative}
												</p>
											</div>

											<div className="overflow-x-auto rounded-lg border border-border bg-card">
												<div className="px-3 py-1.5 bg-muted/40 text-[11px] font-bold border-b border-border">
													{vig.exhibit.caption}
												</div>
												<table className="w-full text-xs">
													<thead>
														<tr className="border-b border-border bg-muted/20 text-left">
															{vig.exhibit.headers.map((h, hi) => (
																<th key={hi} className="px-3 py-2 font-semibold text-muted-foreground">
																	{h}
																</th>
															))}
														</tr>
													</thead>
													<tbody>
														{vig.exhibit.rows.map((r, ri) => (
															<tr key={ri} className="border-b border-border/50 last:border-0">
																{r.map((cell, ci) => (
																	<td key={ci} className="px-3 py-1.5 font-mono text-[11px]">
																		{cell}
																	</td>
																))}
															</tr>
														))}
													</tbody>
												</table>
											</div>

											<div className="space-y-3">
												{vig.questions.map((vq, vqi) => {
													const picked = vignetteAnswers[vq.id];
													const answered = typeof picked === "number";
													const right = picked === vq.correctIndex;
													return (
														<div key={vq.id} className="p-3 rounded-lg border border-border bg-card space-y-2">
															<div className="flex items-center justify-between gap-2 flex-wrap">
																<span className="text-xs font-bold text-foreground">
																	Item {vqi + 1}: {vq.question}
																</span>
																<Badge variant="outline" className="text-[9px] font-mono">
																	Bloom: {vq.bloomLevel}
																</Badge>
															</div>
															<div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
																{vq.options.map((opt, oi) => {
																	const showCorrect = answered && oi === vq.correctIndex;
																	const showWrong = answered && picked === oi && !right;
																	return (
																		<button
																			key={`${vq.id}-${oi}`}
																			type="button"
																			onClick={() =>
																				setVignetteAnswers((prev) => ({
																					...prev,
																					[vq.id]: oi,
																				}))
																			}
																			className={`text-left text-[11px] p-2 rounded border transition-all flex items-start gap-1.5 ${
																				showCorrect
																					? "border-emerald-500 bg-emerald-500/15 font-semibold"
																					: showWrong
																						? "border-destructive bg-destructive/10"
																						: "border-border bg-muted/20 hover:border-indigo-500/50"
																			}`}
																		>
																			<span className="font-mono font-bold shrink-0">
																				{String.fromCharCode(65 + oi)}.
																			</span>
																			<span className="flex-1">{opt}</span>
																		</button>
																	);
																})}
															</div>
															{answered && (
																<div className="p-2.5 rounded bg-indigo-500/10 border border-indigo-500/30 text-[11px] leading-relaxed">
																	<strong className="text-indigo-600 dark:text-indigo-400">
																		Solution:
																	</strong>{" "}
																	{vq.explanation}
																</div>
															)}
														</div>
													);
												})}
											</div>
										</div>
									))}
								</div>
							)}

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

							{/* Study Companion: Google NotebookLM & Colab Lab (Zero GCP Compute/Egress) */}
							{track.studyCompanion && (
								<div className="p-5 rounded-2xl border border-indigo-500/30 bg-indigo-500/5 space-y-4">
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<h3 className="text-base font-extrabold flex items-center gap-2">
											<Headphones className="h-4 w-4 text-indigo-500" />
											Study Companion: Google NotebookLM &amp; Colab Lab
										</h3>
										<Badge variant="outline" className="font-mono text-[10px]">
											Free External Tools • ₹0 Extra
										</Badge>
									</div>

									<div
										className={`grid grid-cols-1 ${
											track.colabNotebookUrl || track.studyCompanion.colabLab
												? "md:grid-cols-2"
												: ""
										} gap-3`}
									>
										{/* Google NotebookLM Card */}
										<div className="p-4 rounded-xl bg-card border border-border space-y-3 flex flex-col justify-between">
											<div className="space-y-2">
												<div className="flex items-center justify-between gap-2">
													<div className="text-sm font-extrabold flex items-center gap-1.5">
														<Headphones className="h-4 w-4 text-indigo-500" />
														Google NotebookLM (Audio &amp; Q&amp;A)
													</div>
													<Badge variant="secondary" className="text-[9px] font-mono">
														Podcast Brief
													</Badge>
												</div>
												<p className="text-xs text-muted-foreground leading-relaxed">
													{track.studyCompanion.audioBriefingFocus}
												</p>
												<details className="text-[11px] text-muted-foreground">
													<summary className="cursor-pointer font-semibold text-foreground hover:underline">
														Preview 3 curated NotebookLM prompts
													</summary>
													<ul className="mt-2 space-y-1.5 list-disc pl-4">
														{track.studyCompanion.notebookLmPrompts.map((p, idx) => (
															<li key={idx}>{p}</li>
														))}
													</ul>
												</details>
											</div>
											<div className="flex flex-wrap items-center gap-2 pt-1">
												{(track.notebookLmUrl || track.studyCompanion.notebookLmUrl) && (
													<a
														href={track.notebookLmUrl || track.studyCompanion.notebookLmUrl}
														target="_blank"
														rel="noreferrer"
													>
														<Button
															size="sm"
															className="h-8 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold gap-1"
														>
															Open Track Notebook in NotebookLM
															<ExternalLink className="h-3 w-3" />
														</Button>
													</a>
												)}
												<Button
													size="sm"
													variant="outline"
													className="h-8 text-xs font-semibold gap-1"
													onClick={handleCopyNotebookLmBrief}
												>
													<Copy className="h-3.5 w-3.5" />
													Copy Study Brief for NotebookLM
												</Button>
												<a
													href="https://notebooklm.google.com/"
													target="_blank"
													rel="noreferrer"
													className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
												>
													<span>Open NotebookLM</span>
													<ExternalLink className="h-3 w-3" />
												</a>
											</div>
										</div>

										{/* Google Colab Interactive Python Lab Card */}
										{(track.colabNotebookUrl || track.studyCompanion.colabLab) && (
											<div className="p-4 rounded-xl bg-card border border-border space-y-3 flex flex-col justify-between">
												<div className="space-y-2">
													<div className="flex items-center justify-between gap-2">
														<div className="text-sm font-extrabold flex items-center gap-1.5">
															<Code2 className="h-4 w-4 text-amber-500" />
															Google Colab Python Lab
														</div>
														<Badge variant="secondary" className="text-[9px] font-mono">
															nbformat 4.5
														</Badge>
													</div>
													<div className="text-xs font-bold text-foreground">
														{track.studyCompanion.colabLab?.title ||
															`${track.shortName} Interactive Python Lab`}
													</div>
													<p className="text-xs text-muted-foreground leading-relaxed">
														{track.studyCompanion.colabLab?.subtitle ||
															"Run hands-on calculations in Google Colab's free Python runtime with zero API keys."}
													</p>
												</div>
												<div className="flex flex-wrap items-center gap-2 pt-1">
													{track.colabNotebookUrl && (
														<a
															href={track.colabNotebookUrl}
															target="_blank"
															rel="noreferrer"
														>
															<Button
																size="sm"
																className="h-8 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold gap-1"
															>
																Launch Live Lab in Google Colab
																<ExternalLink className="h-3 w-3" />
															</Button>
														</a>
													)}
													{track.studyCompanion.colabLab && (
														<Button
															size="sm"
															variant="outline"
															className="h-8 text-xs font-semibold gap-1"
															onClick={handleDownloadColabNotebook}
														>
															<Download className="h-3.5 w-3.5" />
															Download Starter .ipynb
														</Button>
													)}
													<a
														href="https://colab.research.google.com/"
														target="_blank"
														rel="noreferrer"
														className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline"
													>
														<span>Open Google Colab</span>
														<ExternalLink className="h-3 w-3" />
													</a>
												</div>
											</div>
										)}
									</div>

									<p className="text-[10px] text-muted-foreground">
										Google NotebookLM and Google Colab are external services by Google LLC. Official CE seat-time verification, exams, and certificates remain inside FintekPro Academy.
									</p>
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
