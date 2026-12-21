import React, { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
	Play,
	Crown,
	CheckCircle2,
	ArrowRight,
	Sparkles,
	Bell,
	Building2,
	ShieldCheck,
	Globe,
	Layers,
	GraduationCap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
} from "@/components/ui/dialog";
import { AcademyLayout } from "@/components/layout/AcademyLayout";
import { useSubdomain } from "@/hooks/useSubdomain";
import { useToast } from "@/hooks/use-toast";
import { authedFetch } from "@/lib/queryClient";

type TrackCategory =
	| "continuing_education"
	| "student_careers"
	| "indian_regulatory"
	| "banking_valuation"
	| "global_designation"
	| "practitioner_bootcamp";

interface TrackSummary {
	slug: string;
	name: string;
	shortName: string;
	category: TrackCategory;
	status: "live" | "waitlist";
	tagline: string;
	description: string;
	governingBody: string;
	examFormat: string;
	priceFromInr: number;
	marketComparisonInr: number;
	validityLabel: string;
	feebackEligible: boolean;
	overlapPctFromExisting: number;
	launchTarget: string;
	accentGradient: string;
	badgeLabel: string;
	waitlistCount: number;
	freeStarterNismSlugs: string[];
	ceHours?: number;
	ceCategory?: string;
	circularEdition?: string;
}

export default function AcademyHomePage() {
	const [, setLocation] = useLocation();
	const { isAcademyPortal } = useSubdomain();
	const { toast } = useToast();
	const base = isAcademyPortal ? "" : "/academy";

	const [waitlistTrack, setWaitlistTrack] = useState<TrackSummary | null>(null);
	const [activeCategory, setActiveCategory] = useState<"all" | TrackCategory>(() => {
		if (typeof window === "undefined") return "all";
		const cat = new URLSearchParams(window.location.search).get("category");
		const allowed = new Set<string>([
			"continuing_education",
			"indian_regulatory",
			"banking_valuation",
			"global_designation",
			"practitioner_bootcamp",
			"student_careers",
		]);
		return cat && allowed.has(cat) ? (cat as TrackCategory) : "all";
	});
	const [searchQuery, setSearchQuery] = useState("");
	const [email, setEmail] = useState("");
	const [fullName, setFullName] = useState("");
	const [targetWindow, setTargetWindow] = useState("Q1–Q2 2027");
	const [submitting, setSubmitting] = useState(false);

	useEffect(() => {
		document.title =
			"FintekPro Academy — NISM, IRDAI, PFRDA, IIBF, IBBI, CFP®, FRM®, CAIA®, CFA® & Practitioner Prep";
	}, []);

	const { data: tracksRes, refetch } = useQuery<{
		success: boolean;
		data?: { items: TrackSummary[] };
	}>({
		queryKey: ["/api/academy/tracks"],
	});

	const tracks = tracksRes?.data?.items ?? [];
	const normalizedQuery = searchQuery.trim().toLowerCase();
	const filteredTracks = tracks.filter((t) => {
		if (activeCategory !== "all" && t.category !== activeCategory) return false;
		if (!normalizedQuery) return true;
		return (
			t.name.toLowerCase().includes(normalizedQuery) ||
			t.shortName.toLowerCase().includes(normalizedQuery) ||
			t.tagline.toLowerCase().includes(normalizedQuery) ||
			t.governingBody.toLowerCase().includes(normalizedQuery)
		);
	});
	const ceTracks = filteredTracks.filter((t) => t.category === "continuing_education");
	const studentTracks = filteredTracks.filter((t) => t.category === "student_careers");
	const indianTracks = filteredTracks.filter((t) => t.category === "indian_regulatory");
	const bankingTracks = filteredTracks.filter((t) => t.category === "banking_valuation");
	const globalTracks = filteredTracks.filter((t) => t.category === "global_designation");
	const practitionerTracks = filteredTracks.filter((t) => t.category === "practitioner_bootcamp");

	const handleJoinWaitlist = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!waitlistTrack || !email.trim()) return;
		setSubmitting(true);
		try {
			const res = await authedFetch("/api/academy/waitlist", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					trackSlug: waitlistTrack.slug,
					email: email.trim(),
					fullName: fullName.trim() || undefined,
					targetExamWindow: targetWindow.trim() || undefined,
					utmSource: isAcademyPortal ? "academy_subdomain" : "main_academy",
				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.message || "Could not join waitlist.");
			}
			toast({
				title: `Early-Bird Spot Reserved (${waitlistTrack.shortName})`,
				description: `Coupon ${json.data.reservedCoupon} (25% off launch) reserved for ${json.data.email}.`,
			});
			setEmail("");
			setFullName("");
			setWaitlistTrack(null);
			refetch();
		} catch (err) {
			toast({
				title: "Waitlist Error",
				description: err instanceof Error ? err.message : "Unable to register.",
				variant: "destructive",
			});
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<AcademyLayout>
			<div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-10">
				{/* Flagship Multi-Track Hero */}
				<section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 text-white border border-emerald-500/30 p-6 sm:p-10 shadow-xl">
					<div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-amber-500/15 blur-3xl pointer-events-none" />
					<div className="relative max-w-3xl space-y-5">
						<div className="flex items-center gap-2 flex-wrap">
							<Badge className="bg-amber-500 text-slate-950 font-extrabold text-[10px] px-2.5 py-0.5">
								INDIA&apos;S INSTITUTIONAL FINANCE ACADEMY
							</Badge>
							<Badge
								variant="outline"
								className="border-emerald-400/40 bg-emerald-500/15 text-emerald-200 text-[10px]"
							>
								Free HD Videos on @fintekpro • Pro Mocks from ₹399
							</Badge>
						</div>

						<h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
							From NISM, IRDAI &amp; IIBF to{" "}
							<span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-300 to-emerald-300">
								CFP®, FRM®, CAIA® &amp; CFA®
							</span>
						</h1>

						<p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
							{tracks.length || 75} continuing education, licensing, global &amp; career tracks spanning Professional Continuing Education (14 CE tracks / 42.0 hrs: CA/ICAI, CS/ICSI, CMA/ICMAI Cost Audit &amp; GST, NISM CPE, 2026 Circulars, PMLA/CSCRF, Ethics, US Equities/Schedule FA, Unlisted/ESOP, OBPP Bonds, LAS/LAMF, New IT Act, Tax Harvesting &amp; Claims Advocacy), Indian regulatory licensing (NISM III-C/XIX-D/E, IRDAI, PFRDA, REITs/SM-REITs, III, RERA, WDRA), Banking &amp; Valuation (IIBF, IBBI Trilogy, Ind AS 109 / IFRS 17, GIFT IFSC FME &amp; FEMA), Global Designations (CFP®, FRM®, CIPM®/GIPS®, Basel III/IV, UAE Tax/ADIT®, CAIA®, CFA®, CMA®, CPA®, ACCA®), CISA® / RBI FREE-AI &amp; WealthTech Ops.
						</p>

						<div className="flex items-center gap-3 flex-wrap pt-1">
							<Button
								size="lg"
								className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs sm:text-sm gap-2"
								onClick={() => {
									setActiveCategory("continuing_education");
									document.getElementById("academy-catalog-section")?.scrollIntoView({ behavior: "smooth" });
								}}
							>
								<ShieldCheck className="h-4 w-4" />
								<span>Explore Continuing Ed (CE / CPE)</span>
							</Button>
							<Button
								size="lg"
								className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs sm:text-sm gap-2"
								onClick={() => setLocation("/nism/series-vd-sif")}
							>
								<Play className="h-4 w-4 fill-current" />
								<span>Start Free NISM Masterclasses</span>
							</Button>
							<Button
								size="lg"
								variant="outline"
								className="bg-white/10 border-white/25 text-white hover:bg-white/20 text-xs sm:text-sm font-semibold gap-2"
								onClick={() => setLocation(`${base}/tracks/frm`)}
							>
								<Globe className="h-4 w-4 text-amber-300" />
								<span>Preview FRM® &amp; CFA® Roadmap</span>
							</Button>
						</div>
					</div>
				</section>

				{/* Category Filter Pills & Catalog Search */}
				<section id="academy-catalog-section" className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-card border border-border rounded-2xl p-3.5">
					<div className="flex items-center gap-1.5 flex-wrap">
						{(
							[
								{ id: "all", label: `All Tracks (${tracks.length})` },
								{ id: "continuing_education", label: "Continuing Education & CPE (Professionals)" },
								{ id: "indian_regulatory", label: "Indian Regulatory (NISM/IRDAI/PFRDA)" },
								{ id: "banking_valuation", label: "Banking & Valuation (IIBF/IBBI)" },
								{ id: "global_designation", label: "Global & Market Designations" },
								{ id: "practitioner_bootcamp", label: "Practitioner & Campus B2B" },
								{ id: "student_careers", label: "Students, Schools & B.Tech (From ₹99)" },
							] as const
						).map((tab) => (
							<Button
								key={tab.id}
								size="sm"
								variant={activeCategory === tab.id ? "default" : "outline"}
								className="h-8 text-xs font-semibold"
								onClick={() => setActiveCategory(tab.id)}
							>
								{tab.label}
							</Button>
						))}
					</div>
					<Input
						value={searchQuery}
						onChange={(e) => setSearchQuery(e.target.value)}
						placeholder="Search NISM, ICSI, ICAI, ICMAI, OBPP, REITs, GIFT City, CFP, FRM, CBSE..."
						className="h-8 text-xs md:w-80"
					/>
				</section>

				{/* Wave 11: Continuing Education & Regulatory Refreshers (Professionals First) */}
				{ceTracks.length > 0 && (
				<section className="space-y-4">
					<div className="flex items-center justify-between gap-2 flex-wrap">
						<div>
							<h2 className="text-xl sm:text-2xl font-extrabold text-foreground flex items-center gap-2">
								<ShieldCheck className="h-5 w-5 text-teal-500" />
								Continuing Education, CPE Renewal &amp; Regulatory Updates (Professionals)
							</h2>
							<p className="text-xs sm:text-sm text-muted-foreground">
								Built for licensed MFDs, RIAs, RAs, CAs, CFP® &amp; CFA® professionals — auto-posts to your Annual CE Transcript &amp; Renewal Radar.
							</p>
						</div>
						<Button
							size="sm"
							variant="outline"
							className="h-8 text-xs font-semibold border-teal-500/40 text-teal-600 dark:text-teal-400"
							onClick={() => setLocation("/agent/knowledge-hub/certifications?tab=ce")}
						>
							Open My Renewal Radar
						</Button>
					</div>

					<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
						{ceTracks.map((track) => (
							<div
								key={track.slug}
								className="rounded-2xl border border-teal-500/30 bg-card overflow-hidden shadow-sm hover:shadow-lg hover:border-teal-500/60 transition-all flex flex-col justify-between"
							>
								<div>
									<div className={`p-5 bg-gradient-to-br ${track.accentGradient} text-white space-y-2`}>
										<div className="flex items-center justify-between gap-2">
											<Badge className="bg-emerald-300 text-slate-950 font-extrabold text-[10px]">
												{track.badgeLabel}
											</Badge>
											<span className="text-[11px] font-mono text-white/80">
												{track.governingBody}
											</span>
										</div>
										<h3 className="text-lg sm:text-xl font-extrabold leading-snug">
											{track.name}
										</h3>
										<p className="text-xs text-white/85">{track.tagline}</p>
									</div>
									<div className="p-5 space-y-3">
										<p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
											{track.description}
										</p>
										<div className="text-xs font-mono text-foreground bg-muted/40 border border-border/60 rounded-lg px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
											<span>{track.examFormat}</span>
											{track.circularEdition && (
												<Badge variant="outline" className="text-[9px]">
													{track.circularEdition}
												</Badge>
											)}
										</div>
									</div>
								</div>
								<div className="px-5 pb-5 pt-3 border-t border-border/60 flex items-center justify-between gap-3 flex-wrap">
									<div>
										<div className="flex items-baseline gap-1.5">
											<span className="text-xl font-extrabold text-foreground">
												₹{track.priceFromInr.toLocaleString("en-IN")}
											</span>
											<span className="text-xs text-muted-foreground line-through">
												₹{track.marketComparisonInr.toLocaleString("en-IN")}
											</span>
											<span className="text-[11px] text-muted-foreground">+ GST / Year</span>
										</div>
										<div className="text-[10px] text-teal-600 dark:text-teal-400 font-semibold">
											{track.ceHours ? `${track.ceHours.toFixed(1)} Structured CE Hours` : track.validityLabel} • Annual CE Pass
										</div>
									</div>
									<Button
										size="sm"
										className="h-9 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs gap-1"
										onClick={() => setLocation(`${base}/tracks/${track.slug}`)}
									>
										<span>Start CE Module</span>
										<ArrowRight className="h-3.5 w-3.5" />
									</Button>
								</div>
							</div>
						))}
					</div>
				</section>
				)}

				{/* Wave 9: Students, Campus Placements & Govt Banking Exams */}
				{studentTracks.length > 0 && (
				<section className="space-y-4">
					<div className="flex items-center justify-between gap-2 flex-wrap">
						<div>
							<h2 className="text-xl sm:text-2xl font-extrabold text-foreground flex items-center gap-2">
								<GraduationCap className="h-5 w-5 text-violet-500" />
								Students, Schools (CBSE/ICSE/CUET), B.Tech Quant &amp; Placements (From ₹99)
							</h2>
							<p className="text-xs sm:text-sm text-muted-foreground">
								Built for Class 11–12 CBSE/ICSE, CUET-UG, B.Com/BBA/MBA, CA/CS/CMA &amp; B.Tech/CS students — verifiable LinkedIn certificates, live calculators &amp; exam-grade drills.
							</p>
						</div>
					</div>

					<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
						{studentTracks.map((track) => (
							<div
								key={track.slug}
								className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm hover:shadow-lg hover:border-violet-500/50 transition-all flex flex-col justify-between"
							>
								<div>
									<div className={`p-5 bg-gradient-to-br ${track.accentGradient} text-white space-y-2`}>
										<div className="flex items-center justify-between gap-2">
											<Badge className="bg-amber-300 text-slate-950 font-extrabold text-[10px]">
												{track.badgeLabel}
											</Badge>
											<span className="text-[11px] font-mono text-white/80">
												{track.governingBody}
											</span>
										</div>
										<h3 className="text-lg sm:text-xl font-extrabold leading-snug">
											{track.name}
										</h3>
										<p className="text-xs text-white/85">{track.tagline}</p>
									</div>
									<div className="p-5 space-y-3">
										<p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
											{track.description}
										</p>
										<div className="text-xs font-mono text-foreground bg-muted/40 border border-border/60 rounded-lg px-3 py-2">
											{track.examFormat}
										</div>
									</div>
								</div>
								<div className="px-5 pb-5 pt-3 border-t border-border/60 flex items-center justify-between gap-3 flex-wrap">
									<div>
										<div className="flex items-baseline gap-1.5">
											<span className="text-xl font-extrabold text-foreground">
												₹{track.priceFromInr.toLocaleString("en-IN")}
											</span>
											<span className="text-xs text-muted-foreground line-through">
												₹{track.marketComparisonInr.toLocaleString("en-IN")}
											</span>
											<span className="text-[11px] text-muted-foreground">+ GST</span>
										</div>
										<div className="text-[10px] text-violet-600 dark:text-violet-400 font-semibold">
											{track.validityLabel} • Verifiable LinkedIn Certificate
										</div>
									</div>
									<Button
										size="sm"
										className="h-9 bg-violet-600 hover:bg-violet-700 text-white font-bold text-xs gap-1"
										onClick={() => setLocation(`${base}/tracks/${track.slug}`)}
									>
										<span>Start Student Track</span>
										<ArrowRight className="h-3.5 w-3.5" />
									</Button>
								</div>
							</div>
						))}
					</div>
				</section>
				)}

				{/* Live Indian Regulatory Licensing Tracks */}
				{indianTracks.length > 0 && (
				<section className="space-y-4">
					<div className="flex items-center justify-between gap-2 flex-wrap">
						<div>
							<h2 className="text-xl sm:text-2xl font-extrabold text-foreground flex items-center gap-2">
								<ShieldCheck className="h-5 w-5 text-emerald-500" />
								Live Now — Indian Regulatory Certifications
							</h2>
							<p className="text-xs sm:text-sm text-muted-foreground">
								Free studio YouTube revision playlists + Pro CBT Mock Suites with 100% Partner Fee-Back eligibility.
							</p>
						</div>
					</div>

					<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
						{indianTracks.map((track) => (
							<div
								key={track.slug}
								className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm hover:shadow-lg hover:border-emerald-500/50 transition-all flex flex-col justify-between"
							>
								<div>
									<div className={`p-5 bg-gradient-to-br ${track.accentGradient} text-white space-y-2`}>
										<div className="flex items-center justify-between gap-2">
											<Badge className="bg-emerald-400 text-slate-950 font-extrabold text-[10px]">
												{track.badgeLabel}
											</Badge>
											<span className="text-[11px] font-mono text-white/80">
												{track.governingBody}
											</span>
										</div>
										<h3 className="text-lg sm:text-xl font-extrabold leading-snug">
											{track.name}
										</h3>
										<p className="text-xs text-white/85">{track.tagline}</p>
									</div>

									<div className="p-5 space-y-3">
										<p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
											{track.description}
										</p>
										<div className="text-xs font-mono text-foreground bg-muted/40 border border-border/60 rounded-lg px-3 py-2">
											{track.examFormat}
										</div>
									</div>
								</div>

								<div className="px-5 pb-5 pt-3 border-t border-border/60 flex items-center justify-between gap-3 flex-wrap">
									<div>
										<div className="flex items-baseline gap-1.5">
											<span className="text-xl font-extrabold text-foreground">
												₹{track.priceFromInr}
											</span>
											<span className="text-xs text-muted-foreground line-through">
												₹{track.marketComparisonInr}
											</span>
											<span className="text-[11px] text-muted-foreground">+ GST</span>
										</div>
										<div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
											{track.validityLabel} • Videos Free Forever
										</div>
									</div>

									<div className="flex items-center gap-2">
										<Button
											size="sm"
											variant="outline"
											className="h-9 text-xs font-semibold"
											onClick={() => setLocation(`${base}/tracks/${track.slug}`)}
										>
											Syllabus &amp; Free Videos
										</Button>
										<Button
											size="sm"
											className="h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-1"
											onClick={() =>
												setLocation(
													track.slug === "nism"
														? "/nism/series-vd-sif"
														: `${base}/tracks/${track.slug}`,
												)
											}
										>
											<span>Explore Track</span>
											<ArrowRight className="h-3.5 w-3.5" />
										</Button>
									</div>
								</div>
							</div>
						))}
					</div>
				</section>
				)}

				{/* Indian Banking, Credit & Valuation Tracks: IIBF & IBBI */}
				{bankingTracks.length > 0 && (
				<section className="space-y-4">
					<div>
						<h2 className="text-xl sm:text-2xl font-extrabold text-foreground flex items-center gap-2">
							<Building2 className="h-5 w-5 text-blue-500" />
							Indian Banking, Credit &amp; Statutory Valuation (IIBF &amp; IBBI)
						</h2>
						<p className="text-xs sm:text-sm text-muted-foreground">
							JAIIB, CAIIB, CCP, CTP, DRA, IBBI Registered Valuer (SFA) &amp; IBC Insolvency — backed by deterministic EMI/FOIR/DSCR and WACC/DCF calculators.
						</p>
					</div>

					<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
						{bankingTracks.map((track) => (
							<div
								key={track.slug}
								className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm hover:shadow-lg hover:border-blue-500/50 transition-all flex flex-col justify-between"
							>
								<div>
									<div className={`p-5 bg-gradient-to-br ${track.accentGradient} text-white space-y-2`}>
										<div className="flex items-center justify-between gap-2">
											<Badge className="bg-sky-400 text-slate-950 font-extrabold text-[10px]">
												{track.badgeLabel}
											</Badge>
											<span className="text-[11px] font-mono text-white/80">
												{track.governingBody}
											</span>
										</div>
										<h3 className="text-lg sm:text-xl font-extrabold leading-snug">
											{track.name}
										</h3>
										<p className="text-xs text-white/85">{track.tagline}</p>
									</div>
									<div className="p-5 space-y-3">
										<p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
											{track.description}
										</p>
										<div className="text-xs font-mono text-foreground bg-muted/40 border border-border/60 rounded-lg px-3 py-2">
											{track.examFormat}
										</div>
									</div>
								</div>
								<div className="px-5 pb-5 pt-3 border-t border-border/60 flex items-center justify-between gap-3 flex-wrap">
									<div>
										<div className="flex items-baseline gap-1.5">
											<span className="text-xl font-extrabold text-foreground">
												₹{track.priceFromInr.toLocaleString("en-IN")}
											</span>
											<span className="text-xs text-muted-foreground line-through">
												₹{track.marketComparisonInr.toLocaleString("en-IN")}
											</span>
											<span className="text-[11px] text-muted-foreground">+ GST</span>
										</div>
										<div className="text-[10px] text-blue-600 dark:text-blue-400 font-semibold">
											{track.validityLabel} • Deterministic Calculators Included
										</div>
									</div>
									<Button
										size="sm"
										className="h-9 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs gap-1"
										onClick={() => setLocation(`${base}/tracks/${track.slug}`)}
									>
										<span>Explore Track</span>
										<ArrowRight className="h-3.5 w-3.5" />
									</Button>
								</div>
							</div>
						))}
					</div>
				</section>
				)}

				{/* Global & Market Designations: CFP, FRM, CAIA, CFA, CWM, CMT, NCFM */}
				{globalTracks.length > 0 && (
				<section className="space-y-4">
					<div>
						<h2 className="text-xl sm:text-2xl font-extrabold text-foreground flex items-center gap-2">
							<Globe className="h-5 w-5 text-amber-500" />
							Global &amp; Market Designations — CFP®, FRM®, CAIA®, CWM®, CMT®, NCFM &amp; CFA®
						</h2>
						<p className="text-xs sm:text-sm text-muted-foreground">
							Original LOS question banks, 7 deterministic Exam Calculators &amp; Formula Sheets — use <strong className="font-mono text-foreground">EARLYBIRD25</strong> for 25% off!
						</p>
					</div>

					<div className="grid grid-cols-1 md:grid-cols-3 gap-5">
						{globalTracks.map((track) => (
							<div
								key={track.slug}
								className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs hover:shadow-md hover:border-amber-500/50 transition-all flex flex-col justify-between"
							>
								<div>
									<div className={`p-4 bg-gradient-to-br ${track.accentGradient} text-white space-y-1.5`}>
										<div className="flex items-center justify-between gap-1.5">
											<Badge className="bg-amber-400 text-slate-950 font-extrabold text-[9px]">
												{track.badgeLabel}
											</Badge>
											<span className="text-[10px] font-mono text-white/80">
												{track.launchTarget}
											</span>
										</div>
										<h3 className="text-base font-extrabold leading-snug pt-0.5">
											{track.name}
										</h3>
										<p className="text-[11px] text-white/80 line-clamp-2">
											{track.tagline}
										</p>
									</div>

									<div className="p-4 space-y-3">
										<p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">
											{track.description}
										</p>
										<div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg bg-muted/40 border border-border/60">
											<span className="text-muted-foreground flex items-center gap-1">
												<Layers className="h-3.5 w-3.5 text-amber-500" />
												Syllabus Overlap
											</span>
											<span className="font-bold text-emerald-600 dark:text-emerald-400">
												~{track.overlapPctFromExisting}% Live Today
											</span>
										</div>
									</div>
								</div>

								<div className="px-4 pb-4 pt-3 border-t border-border/60 space-y-2.5">
									<div className="flex items-baseline justify-between">
										<div className="flex items-baseline gap-1.5">
											<span className="text-lg font-extrabold text-foreground">
												₹{track.priceFromInr}
											</span>
											<span className="text-xs text-muted-foreground line-through">
												₹{track.marketComparisonInr.toLocaleString("en-IN")}
											</span>
										</div>
										{track.waitlistCount > 0 && (
											<span className="text-[10px] font-mono text-muted-foreground">
												{track.waitlistCount} waitlisted
											</span>
										)}
									</div>

									<div className="grid grid-cols-2 gap-2">
										<Button
											size="sm"
											variant="outline"
											className="h-8 text-xs font-semibold"
											onClick={() => setLocation(`${base}/tracks/${track.slug}`)}
										>
											{track.status === "live" ? "Free Quiz & Calc" : "Syllabus & Preview"}
										</Button>
										{track.status === "live" ? (
											<Button
												size="sm"
												className="h-8 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
												onClick={() => setLocation(`${base}/tracks/${track.slug}`)}
											>
												<span>Enroll Now</span>
												<ArrowRight className="h-3 w-3" />
											</Button>
										) : (
											<Button
												size="sm"
												className="h-8 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white gap-1"
												onClick={() => setWaitlistTrack(track)}
											>
												<Bell className="h-3 w-3" />
												Join Waitlist
											</Button>
										)}
									</div>
								</div>
							</div>
						))}
					</div>
				</section>
				)}

				{/* Applied Practitioner Bootcamps & Campus B2B */}
				{practitionerTracks.length > 0 && (
				<section className="space-y-4">
					<div>
						<h2 className="text-xl sm:text-2xl font-extrabold text-foreground flex items-center gap-2">
							<Sparkles className="h-5 w-5 text-emerald-500" />
							Applied Practitioner Bootcamps &amp; Campus B2B Placement Tracks
						</h2>
						<p className="text-xs sm:text-sm text-muted-foreground">
							Proprietary FintekPro Verified Practitioner Credentials with zero external exam fees — ideal for RIAs, CAs, Loan DSAs, Equity Analysts &amp; MBA/B.Com Colleges.
						</p>
					</div>

					<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
						{practitionerTracks.map((track) => (
							<div
								key={track.slug}
								className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm hover:shadow-lg hover:border-emerald-500/50 transition-all flex flex-col justify-between"
							>
								<div>
									<div className={`p-5 bg-gradient-to-br ${track.accentGradient} text-white space-y-2`}>
										<div className="flex items-center justify-between gap-2">
											<Badge className="bg-emerald-400 text-slate-950 font-extrabold text-[10px]">
												{track.badgeLabel}
											</Badge>
											<span className="text-[11px] font-mono text-white/80">
												{track.governingBody}
											</span>
										</div>
										<h3 className="text-lg sm:text-xl font-extrabold leading-snug">
											{track.name}
										</h3>
										<p className="text-xs text-white/85">{track.tagline}</p>
									</div>
									<div className="p-5 space-y-3">
										<p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
											{track.description}
										</p>
										<div className="text-xs font-mono text-foreground bg-muted/40 border border-border/60 rounded-lg px-3 py-2">
											{track.examFormat}
										</div>
									</div>
								</div>
								<div className="px-5 pb-5 pt-3 border-t border-border/60 flex items-center justify-between gap-3 flex-wrap">
									<div>
										<div className="flex items-baseline gap-1.5">
											<span className="text-xl font-extrabold text-foreground">
												₹{track.priceFromInr.toLocaleString("en-IN")}
											</span>
											<span className="text-xs text-muted-foreground line-through">
												₹{track.marketComparisonInr.toLocaleString("en-IN")}
											</span>
											<span className="text-[11px] text-muted-foreground">+ GST</span>
										</div>
										<div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
											{track.validityLabel}
										</div>
									</div>
									<Button
										size="sm"
										className="h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-1"
										onClick={() => setLocation(`${base}/tracks/${track.slug}`)}
									>
										<span>Explore Bootcamp</span>
										<ArrowRight className="h-3.5 w-3.5" />
									</Button>
								</div>
							</div>
						))}
					</div>
				</section>
				)}

				{/* B2B Corporate, Colleges & Partner Flywheel Strip */}
				<section className="grid grid-cols-1 md:grid-cols-2 gap-5">
					<div className="p-6 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 space-y-3">
						<Badge className="bg-emerald-600 text-white text-[10px] font-mono">
							100% PARTNER FEE-BACK
						</Badge>
						<h3 className="text-lg font-extrabold text-foreground flex items-center gap-2">
							<Crown className="h-5 w-5 text-emerald-600" />
							Pass NISM, Verify via DigiLocker &amp; Get 100% Back
						</h3>
						<p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
							Independent distributors &amp; advisors who pass NISM V-A, V-D, XXI-A, or XIX-A and empanel as FintekPro Partners receive 100% of their exam-prep base fee credited back upon crossing ₹5L AUM/SIP.
						</p>
						<Button
							size="sm"
							className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
							onClick={() => setLocation("/partner/register")}
						>
							Explore Partner Empanelment
						</Button>
					</div>

					<div className="p-6 rounded-2xl border border-indigo-500/30 bg-indigo-500/5 space-y-3">
						<Badge className="bg-indigo-600 text-white text-[10px] font-mono">
							CORPORATES &amp; B-SCHOOLS
						</Badge>
						<h3 className="text-lg font-extrabold text-foreground flex items-center gap-2">
							<Building2 className="h-5 w-5 text-indigo-600" />
							Bulk 25-Seat Packs (₹4,999) + HR Readiness Dashboard
						</h3>
						<p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
							Equip broking desks, AMC sales teams, banks, and MBA finance batches with instant redeemable seat codes (`FP-SEAT-...`) and real-time mock readiness analytics before funding proctored exam fees.
						</p>
						<Button
							size="sm"
							variant="outline"
							className="border-indigo-500/40 text-indigo-700 dark:text-indigo-300 font-bold text-xs gap-1.5"
							onClick={() => setLocation("/auth?redirect=/agent/knowledge-hub/certifications")}
						>
							<Sparkles className="h-3.5 w-3.5" />
							Get Corporate Seat Pack
						</Button>
					</div>
				</section>
			</div>

			{/* Early-Bird Waitlist Modal */}
			<Dialog
				open={Boolean(waitlistTrack)}
				onOpenChange={(open) => !open && setWaitlistTrack(null)}
			>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<Badge className="bg-amber-500 text-slate-950 font-mono text-[10px] w-fit">
							RESERVE EARLYBIRD25 (25% OFF)
						</Badge>
						<DialogTitle className="text-base font-extrabold">
							Join the {waitlistTrack?.shortName} Early-Bird Waitlist
						</DialogTitle>
						<DialogDescription className="text-xs">
							Lock in a 25% launch discount on {waitlistTrack?.name} and get notified as soon as early-access mock exams &amp; video modules go live.
						</DialogDescription>
					</DialogHeader>
					<form onSubmit={handleJoinWaitlist} className="space-y-3 pt-1">
						<div className="space-y-1">
							<label htmlFor="waitlist-full-name" className="text-xs font-semibold">
								Full Name
							</label>
							<Input
								id="waitlist-full-name"
								value={fullName}
								onChange={(e) => setFullName(e.target.value)}
								placeholder="e.g. Rohan Deshmukh"
								className="h-9 text-xs"
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="waitlist-email" className="text-xs font-semibold">
								Email Address *
							</label>
							<Input
								id="waitlist-email"
								required
								type="email"
								value={email}
								onChange={(e) => setEmail(e.target.value)}
								placeholder="you@domain.com"
								className="h-9 text-xs"
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="waitlist-window" className="text-xs font-semibold">
								Target Exam Window
							</label>
							<Input
								id="waitlist-window"
								value={targetWindow}
								onChange={(e) => setTargetWindow(e.target.value)}
								placeholder="e.g. May 2027 / Aug 2027"
								className="h-9 text-xs"
							/>
						</div>
						<Button
							type="submit"
							disabled={submitting || !email.trim()}
							className="w-full h-9 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs gap-1.5"
						>
							<CheckCircle2 className="h-4 w-4" />
							{submitting ? "Reserving Spot..." : "Reserve Early-Bird Spot (Free)"}
						</Button>
					</form>
				</DialogContent>
			</Dialog>
		</AcademyLayout>
	);
}
