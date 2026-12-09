import React, { useState, useEffect } from "react";
import { useRoute, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
	CheckCircle2,
	Play,
	ArrowRight,
	Bell,
	Layers,
	ShieldCheck,
	AlertCircle,
	GraduationCap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { AcademyLayout } from "@/components/layout/AcademyLayout";
import { useToast } from "@/hooks/use-toast";

interface TrackDetailPayload {
	slug: "nism" | "irdai" | "cfp" | "frm" | "cfa";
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

	const { data: res, isLoading, refetch } = useQuery<{
		success: boolean;
		data?: TrackDetailPayload;
	}>({
		queryKey: [`/api/academy/tracks/${trackSlug}`],
	});

	const track = res?.data;

	useEffect(() => {
		if (track) {
			document.title = `${track.name} — Syllabus, Free Videos & Mocks | FintekPro Academy`;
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
						{/* Syllabus Topic Weightage Breakdown */}
						<div className="lg:col-span-8 space-y-6">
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

						{/* Right Sticky Card: Live CTA or Early-Bird Waitlist */}
						<aside className="lg:col-span-4 lg:sticky lg:top-20">
							<div className="p-5 rounded-2xl border-2 border-amber-500/40 bg-card shadow-md space-y-4">
								<div className="flex items-center justify-between">
									<Badge className="bg-amber-600 text-white text-[10px] font-mono">
										{track.status === "live" ? "LIVE NOW" : "EARLY-BIRD ACCESS"}
									</Badge>
									<span className="text-xs text-muted-foreground">{track.validityLabel}</span>
								</div>

								<div className="flex items-baseline gap-2">
									<span className="text-3xl font-extrabold">₹{track.priceFromInr}</span>
									<span className="text-sm text-muted-foreground line-through">
										₹{track.marketComparisonInr.toLocaleString("en-IN")}
									</span>
									<span className="text-xs text-muted-foreground">+ GST</span>
								</div>

								{track.status === "live" ? (
									<div className="space-y-2.5">
										<Button
											className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs gap-1.5"
											onClick={() =>
												setLocation(
													track.slug === "nism"
														? "/nism/series-vd-sif"
														: "/auth?redirect=/agent/knowledge-hub/certifications",
												)
											}
										>
											<GraduationCap className="h-4 w-4" />
											<span>Launch {track.shortName} Courses</span>
											<ArrowRight className="h-4 w-4" />
										</Button>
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
											className="h-9 text-xs"
										/>
										<Input
											required
											type="email"
											value={email}
											onChange={(e) => setEmail(e.target.value)}
											placeholder="Email Address *"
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
		</AcademyLayout>
	);
}
