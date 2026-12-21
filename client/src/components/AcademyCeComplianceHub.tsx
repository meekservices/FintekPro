import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
	AlertTriangle,
	ArrowRight,
	Award,
	Calendar,
	CalendarPlus,
	CheckCircle2,
	Clock,
	Download,
	ExternalLink,
	Plus,
	ShieldCheck,
	Trash2,
} from "lucide-react";
import {
	buildAcademyIcsContent,
	buildAnnualCpeDeadlineEvents,
	buildCredentialReminderEvents,
	buildGoogleCalendarUrl,
} from "@shared/academy-calendar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { authedFetch } from "@/lib/queryClient";
import { AcademyFirmCompliancePanel } from "@/components/AcademyFirmCompliancePanel";

interface HydratedCredential {
	id: number | null;
	credentialType: string;
	credentialNumber: string;
	seriesOrSubtype: string | null;
	issuingBody: string;
	issuedDate: string | null;
	expiryDate: string | null;
	verificationStatus: string;
	autoHydratedFromAgent: boolean;
	renewal: {
		daysRemaining: number | null;
		status: "expired" | "critical_30d" | "warning_90d" | "upcoming_180d" | "active" | "no_expiry";
		inCpeWindow: boolean;
		mappedBodyCode: string;
		recommendedTrackSlugs: string[];
	};
}

interface FrameworkProgress {
	bodyCode: string;
	frameworkName: string;
	cycleYear: number;
	unitLabel: string;
	targetTotalHours: number;
	targetEthicsHours: number;
	totalHoursEarned: number;
	ethicsHoursEarned: number;
	remainingTotalHours: number;
	remainingEthicsHours: number;
	completionPct: number;
	complianceStatus: "compliant" | "on_track" | "at_risk" | "deficient";
	officialRuleNote: string;
	recommendedTrackSlugs: string[];
}

interface CeCreditEntry {
	id: number;
	bodyCode: string;
	cycleYear: number;
	moduleTitle: string;
	circularReference: string | null;
	ceHours: number;
	category: string;
	seatTimeMinutes: number;
	verificationSource: string;
	certificateId: string | null;
	earnedAt: string;
}

interface CeDashboardPayload {
	cycleYear: number;
	summary: {
		totalCredentials: number;
		expiringSoonCount: number;
		totalCeHoursEarned: number;
		ethicsHoursEarned: number;
		compliantBodiesCount: number;
	};
	renewalRadar: HydratedCredential[];
	credentials: HydratedCredential[];
	frameworkProgress: FrameworkProgress[];
	recentCredits: CeCreditEntry[];
	recommendedCeTracks: string[];
}

const STATUS_BADGE_MAP: Record<string, { label: string; className: string }> = {
	expired: { label: "EXPIRED", className: "bg-red-600 text-white" },
	critical_30d: { label: "≤30 DAYS", className: "bg-red-500/20 text-red-400 border-red-500/40" },
	warning_90d: { label: "≤90 DAYS", className: "bg-amber-500/20 text-amber-400 border-amber-500/40" },
	upcoming_180d: { label: "≤180 DAYS", className: "bg-sky-500/20 text-sky-400 border-sky-500/40" },
	active: { label: "ACTIVE", className: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40" },
	no_expiry: { label: "ONGOING CE", className: "bg-muted text-muted-foreground" },
};

const COMPLIANCE_BADGE_MAP: Record<string, { label: string; className: string }> = {
	compliant: { label: "COMPLIANT", className: "bg-emerald-600 text-white" },
	on_track: { label: "ON TRACK", className: "bg-sky-600 text-white" },
	at_risk: { label: "ACTION NEEDED", className: "bg-amber-600 text-white" },
	deficient: { label: "SHORTFALL", className: "bg-red-600 text-white" },
};

export function AcademyCeComplianceHub() {
	const [, setLocation] = useLocation();
	const { toast } = useToast();
	const queryClient = useQueryClient();
	const currentYear = new Date().getUTCFullYear();
	const [cycleYear, setCycleYear] = useState<number>(currentYear);
	const [viewMode, setViewMode] = useState<"personal" | "firm_b2b">("personal");
	const [ceModuleFilter, setCeModuleFilter] = useState<"all" | "nism" | "ca_cs_cma" | "irdai_aml">("all");
	const [addCredOpen, setAddCredOpen] = useState(false);
	const [logCreditOpen, setLogCreditOpen] = useState(false);

	// Credential form state
	const [credType, setCredType] = useState("NISM");
	const [credNum, setCredNum] = useState("");
	const [credSubtype, setCredSubtype] = useState("Series V-A / V-D");
	const [credIssuer, setCredIssuer] = useState("NISM / SEBI");
	const [credExpiry, setCredExpiry] = useState("");

	// External CE credit form state
	const [creditBody, setCreditBody] = useState("ICAI");
	const [creditTitle, setCreditTitle] = useState("");
	const [creditHours, setCreditHours] = useState("2");
	const [creditCategory, setCreditCategory] = useState("technical");
	const [creditRef, setCreditRef] = useState("");

	const { data: res, isLoading } = useQuery<{
		success: boolean;
		data?: CeDashboardPayload;
	}>({
		queryKey: [`/api/academy/ce/dashboard?cycleYear=${cycleYear}`],
		queryFn: async () => {
			const r = await authedFetch(`/api/academy/ce/dashboard?cycleYear=${cycleYear}`);
			return r.json();
		},
	});

	const dashboard = res?.data;

	const addCredMutation = useMutation({
		mutationFn: async () => {
			const r = await authedFetch("/api/academy/ce/credentials", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					credentialType: credType,
					credentialNumber: credNum.trim(),
					seriesOrSubtype: credSubtype.trim() || undefined,
					issuingBody: credIssuer.trim(),
					expiryDate: credExpiry || undefined,
				}),
			});
			const json = await r.json();
			if (!r.ok || !json.success) throw new Error(json.message || "Could not save credential");
			return json;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: [`/api/academy/ce/dashboard?cycleYear=${cycleYear}`] });
			toast({ title: "License Added to Renewal Radar", description: `${credType} (${credNum}) saved.` });
			setCredNum("");
			setCredExpiry("");
			setAddCredOpen(false);
		},
		onError: (err: Error) => {
			toast({ title: "Error", description: err.message, variant: "destructive" });
		},
	});

	const deleteCredMutation = useMutation({
		mutationFn: async (id: number) => {
			const r = await authedFetch(`/api/academy/ce/credentials/${id}`, { method: "DELETE" });
			const json = await r.json();
			if (!r.ok || !json.success) throw new Error(json.message || "Could not delete credential");
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: [`/api/academy/ce/dashboard?cycleYear=${cycleYear}`] });
			toast({ title: "Credential Removed" });
		},
	});

	const logCreditMutation = useMutation({
		mutationFn: async () => {
			const r = await authedFetch("/api/academy/ce/credits", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					bodyCode: creditBody,
					cycleYear,
					moduleTitle: creditTitle.trim(),
					ceHours: Number(creditHours) || 1,
					category: creditCategory,
					circularReference: creditRef.trim() || undefined,
					verificationSource: "external_self_declared",
				}),
			});
			const json = await r.json();
			if (!r.ok || !json.success) throw new Error(json.message || "Could not log CE credit");
			return json;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: [`/api/academy/ce/dashboard?cycleYear=${cycleYear}`] });
			toast({ title: "CE Credit Logged", description: `${creditHours} hrs posted to ${creditBody} ledger.` });
			setCreditTitle("");
			setCreditRef("");
			setLogCreditOpen(false);
		},
		onError: (err: Error) => {
			toast({ title: "Error", description: err.message, variant: "destructive" });
		},
	});

	const downloadIcsFile = (filename: string, content: string) => {
		const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = filename;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		URL.revokeObjectURL(url);
	};

	const handleSyncAllCalendar = () => {
		try {
			const credEvents = (dashboard?.credentials ?? []).flatMap((cred) => {
				if (!cred.expiryDate) return [];
				try {
					return buildCredentialReminderEvents({
						credentialType: cred.credentialType,
						credentialNumber: cred.credentialNumber,
						issuingBody: cred.issuingBody,
						seriesOrSubtype: cred.seriesOrSubtype,
						expiryDate: cred.expiryDate,
						recommendedTrackSlug: cred.renewal.recommendedTrackSlugs[0],
					});
				} catch {
					return [];
				}
			});
			const annualEvents = buildAnnualCpeDeadlineEvents(cycleYear);
			const allEvents = [...credEvents, ...annualEvents];
			downloadIcsFile(
				`fintekpro-ce-deadlines-${cycleYear}.ics`,
				buildAcademyIcsContent(allEvents),
			);
			toast({
				title: `Calendar Synced (${allEvents.length} Events)`,
				description: `Downloaded fintekpro-ce-deadlines-${cycleYear}.ics for Google, Apple & Outlook Calendar.`,
			});
		} catch (err) {
			toast({
				title: "Calendar Export Error",
				description: err instanceof Error ? err.message : "Could not generate .ics file.",
				variant: "destructive",
			});
		}
	};

	const handleExportTranscript = async () => {
		try {
			const r = await authedFetch(`/api/academy/ce/transcript?cycleYear=${cycleYear}&format=csv`);
			if (!r.ok) throw new Error("Transcript export failed");
			const blob = await r.blob();
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = `fintekpro-ce-transcript-${cycleYear}.csv`;
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			URL.revokeObjectURL(url);
			toast({
				title: `CE Transcript Exported (${cycleYear})`,
				description: "Audit-ready RFC-4180 CSV downloaded with SHA-256 integrity hash header.",
			});
		} catch (err) {
			toast({
				title: "Export Error",
				description: err instanceof Error ? err.message : "Could not export transcript.",
				variant: "destructive",
			});
		}
	};

	if (isLoading) {
		return (
			<div className="p-8 text-center text-sm text-muted-foreground">
				Loading Continuing Education &amp; Renewal Radar...
			</div>
		);
	}

	const summary = dashboard?.summary ?? {
		totalCredentials: 0,
		expiringSoonCount: 0,
		totalCeHoursEarned: 0,
		ethicsHoursEarned: 0,
		compliantBodiesCount: 0,
	};

	return (
		<div className="space-y-6">
			{/* Personal vs Firm Compliance Officer View Switch */}
			<div className="flex items-center gap-2 flex-wrap">
				<Button
					size="sm"
					variant={viewMode === "personal" ? "default" : "outline"}
					className="h-8 text-xs font-bold"
					onClick={() => setViewMode("personal")}
				>
					My CE &amp; Renewal Radar
				</Button>
				<Button
					size="sm"
					variant={viewMode === "firm_b2b" ? "default" : "outline"}
					className="h-8 text-xs font-bold"
					onClick={() => setViewMode("firm_b2b")}
				>
					Firm Compliance Officer (B2B)
				</Button>
			</div>

			{viewMode === "firm_b2b" ? (
				<AcademyFirmCompliancePanel cycleYear={cycleYear} />
			) : (
				<>
			{/* Top Action Bar */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-border rounded-2xl p-4">
				<div>
					<h2 className="text-lg font-extrabold flex items-center gap-2">
						<ShieldCheck className="h-5 w-5 text-emerald-500" />
						Continuing Education (CE / CPE) &amp; License Renewal Radar
					</h2>
					<p className="text-xs text-muted-foreground">
						Unified multi-regulator wallet tracking NISM, AMFI ARN/EUIN, IRDAI, SEBI RIA/RA, ICAI, FPSB CFP® &amp; CFA® PL cycles.
					</p>
				</div>
				<div className="flex items-center gap-2 flex-wrap">
					<select
						aria-label="CE Cycle Year"
						value={cycleYear}
						onChange={(e) => setCycleYear(Number(e.target.value))}
						className="h-8 rounded-md border border-border bg-background px-2 text-xs font-mono"
					>
						{[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
							<option key={yr} value={yr}>
								Cycle {yr}
							</option>
						))}
					</select>
					<Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => setAddCredOpen(true)}>
						<Plus className="h-3.5 w-3.5" /> Add License
					</Button>
					<Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => setLogCreditOpen(true)}>
						<Clock className="h-3.5 w-3.5" /> Log External CE
					</Button>
					<Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={handleSyncAllCalendar}>
						<CalendarPlus className="h-3.5 w-3.5" /> Sync Calendar (.ics)
					</Button>
					<Button size="sm" className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1" onClick={handleExportTranscript}>
						<Download className="h-3.5 w-3.5" /> Export Transcript CSV
					</Button>
				</div>
			</div>

			{/* KPI Summary */}
			<div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
				<Card>
					<CardContent className="pt-4 pb-4">
						<div className="text-xs text-muted-foreground uppercase font-medium">Tracked Licenses</div>
						<div className="text-2xl font-extrabold mt-1">{summary.totalCredentials}</div>
						<div className="text-[11px] text-muted-foreground">ARN/EUIN auto-synced</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="pt-4 pb-4">
						<div className="text-xs text-muted-foreground uppercase font-medium">Expiring ≤90 Days</div>
						<div className={`text-2xl font-extrabold mt-1 ${summary.expiringSoonCount > 0 ? "text-amber-500" : "text-emerald-500"}`}>
							{summary.expiringSoonCount}
						</div>
						<div className="text-[11px] text-muted-foreground">Renewal action alerts</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="pt-4 pb-4">
						<div className="text-xs text-muted-foreground uppercase font-medium">CE Hours ({cycleYear})</div>
						<div className="text-2xl font-extrabold text-emerald-500 mt-1">{summary.totalCeHoursEarned.toFixed(1)} hrs</div>
						<div className="text-[11px] text-muted-foreground">{summary.ethicsHoursEarned.toFixed(1)} Ethics hrs logged</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="pt-4 pb-4">
						<div className="text-xs text-muted-foreground uppercase font-medium">Compliant Frameworks</div>
						<div className="text-2xl font-extrabold text-sky-500 mt-1">
							{summary.compliantBodiesCount} / {dashboard?.frameworkProgress.length || 10}
						</div>
						<div className="text-[11px] text-muted-foreground">Total + Ethics quotas</div>
					</CardContent>
				</Card>
			</div>

			{/* Quick Recommended Professional CE Courses */}
			<Card className="border-emerald-500/30 bg-emerald-500/5">
				<CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
					<div className="space-y-1.5">
						<CardTitle className="text-sm font-extrabold flex items-center gap-2">
							<Award className="h-4 w-4 text-emerald-500" />
							All 14 Continuing Education Modules (Waves 11–15 • 42.0 CE Hrs • Auto-Post)
						</CardTitle>
						<div className="flex items-center gap-1.5 flex-wrap">
							{(
								[
									{ id: "all", label: "All (14)" },
									{ id: "nism", label: "NISM & Markets" },
									{ id: "ca_cs_cma", label: "CA / CS / CMA" },
									{ id: "irdai_aml", label: "IRDAI & AML" },
								] as const
							).map((f) => (
								<Button
									key={f.id}
									size="sm"
									variant={ceModuleFilter === f.id ? "default" : "outline"}
									className="h-6 px-2.5 text-[10px] font-semibold"
									onClick={() => setCeModuleFilter(f.id)}
								>
									{f.label}
								</Button>
							))}
						</div>
					</div>
					<Button
						size="sm"
						variant="outline"
						className="h-7 text-[11px] font-semibold border-emerald-500/40 shrink-0"
						onClick={() => setLocation("/agent/training")}
					>
						Open Advisor Growth Playbooks
					</Button>
				</CardHeader>
				<CardContent className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
					{[
						{ slug: "ce-nism-cpe-renewal", title: "NISM Multi-Series CPE", hrs: "4.0 hrs • Regulatory", group: "nism" },
						{ slug: "ce-regulatory-circulars-2026", title: "2026 Circulars Briefing", hrs: "3.0 hrs • Tax/IRDAI", group: "nism" },
						{ slug: "ce-pmla-aml-cscrf", title: "PMLA/AML & CSCRF", hrs: "4.0 hrs • Annual Mandate", group: "irdai_aml" },
						{ slug: "ce-fiduciary-ethics-practice", title: "Fiduciary Ethics & SER", hrs: "2.0 hrs • Ethics Quota", group: "irdai_aml" },
						{ slug: "ce-us-equities-schedule-fa", title: "US Equities & Schedule FA", hrs: "4.0 hrs • LRS / DTAA", group: "ca_cs_cma" },
						{ slug: "ce-unlisted-preipo-esop", title: "Unlisted, Pre-IPO & ESOP", hrs: "3.0 hrs • Rule 11UA", group: "nism" },
						{ slug: "ce-fixed-income-obpp-desk", title: "Fixed Income & OBPP Bonds", hrs: "3.0 hrs • §193 / §50AA", group: "nism" },
						{ slug: "ce-las-lamf-credit-desk", title: "LAS / LAMF Credit Desk", hrs: "2.0 hrs • RBI 50% LTV", group: "nism" },
						{ slug: "ce-new-income-tax-act", title: "New Income-tax Act CE", hrs: "4.0 hrs • Tax Year / ITR-U", group: "ca_cs_cma" },
						{ slug: "ce-portfolio-tax-harvesting", title: "Tax-Loss Harvesting Lab", hrs: "2.0 hrs • §112A / SWP", group: "nism" },
						{ slug: "ce-insurance-claims-ombudsman", title: "Claims & Ombudsman CE", hrs: "2.0 hrs • IRDAI ₹50L", group: "irdai_aml" },
						{ slug: "ce-icsi-lodr-rpt-pit", title: "ICSI LODR, RPT & SDD", hrs: "3.0 credits • CS CPE", group: "ca_cs_cma" },
						{ slug: "ce-icsi-secretarial-mca-v3", title: "ICSI MR-3 & MCA V3", hrs: "3.0 credits • CS CPE", group: "ca_cs_cma" },
						{ slug: "ce-icmai-cost-audit-gst", title: "ICMAI Cost Audit & GST", hrs: "3.0 hrs • CMA CEP", group: "ca_cs_cma" },
					]
						.filter((item) => ceModuleFilter === "all" || item.group === ceModuleFilter)
						.map((item) => (
						<button
							key={item.slug}
							type="button"
							onClick={() => setLocation(`/academy/tracks/${item.slug}`)}
							className="text-left p-3 rounded-xl border border-border bg-card hover:border-emerald-500/50 transition-all space-y-1"
						>
							<div className="text-xs font-bold text-foreground flex items-center justify-between gap-1">
								<span>{item.title}</span>
								<ArrowRight className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
							</div>
							<div className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
								{item.hrs}
							</div>
						</button>
					))}
				</CardContent>
			</Card>

			{/* Credentials Wallet & Renewal Radar */}
			<Card>
				<CardHeader className="pb-3">
					<CardTitle className="text-base font-extrabold flex items-center gap-2">
						<Calendar className="h-4 w-4 text-amber-500" />
						Credential Wallet &amp; Expiry Countdown
					</CardTitle>
					<CardDescription className="text-xs">
						Add NISM, IRDAI, SEBI RIA/RA, ICAI, CFP®, CFA® or FRM® credentials to monitor CPE renewal windows.
					</CardDescription>
				</CardHeader>
				<CardContent>
					{(dashboard?.credentials ?? []).length === 0 ? (
						<div className="p-6 text-center rounded-xl border border-dashed border-border text-xs text-muted-foreground space-y-2">
							<AlertTriangle className="h-6 w-6 text-amber-500 mx-auto" />
							<p>No licenses added yet. Click <strong>Add License</strong> to enable automatic renewal alerts.</p>
						</div>
					) : (
						<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
							{dashboard!.credentials.map((cred, idx) => {
								const badge = STATUS_BADGE_MAP[cred.renewal.status] ?? STATUS_BADGE_MAP.active;
								return (
									<div
										key={cred.id ?? `${cred.credentialType}-${cred.credentialNumber}-${idx}`}
										className="p-3.5 rounded-xl border border-border bg-muted/20 flex items-start justify-between gap-3"
									>
										<div className="space-y-1 min-w-0">
											<div className="flex items-center gap-2 flex-wrap">
												<Badge variant="outline" className="font-mono text-[10px]">
													{cred.credentialType}
												</Badge>
												<Badge className={`text-[10px] font-mono ${badge.className}`}>
													{badge.label}
													{cred.renewal.daysRemaining !== null ? ` (${cred.renewal.daysRemaining}d)` : ""}
												</Badge>
												{cred.autoHydratedFromAgent && (
													<Badge variant="secondary" className="text-[9px]">
														Auto-Synced
													</Badge>
												)}
											</div>
											<div className="text-sm font-bold text-foreground font-mono truncate">
												{cred.credentialNumber}
											</div>
											<div className="text-[11px] text-muted-foreground">
												{cred.seriesOrSubtype || cred.issuingBody}
												{cred.expiryDate ? ` • Exp: ${cred.expiryDate}` : ""}
											</div>
											{cred.renewal.inCpeWindow && (
												<div className="text-[11px] font-semibold text-amber-500">
													CPE renewal window open now
												</div>
											)}
										</div>
										<div className="flex flex-col items-end gap-1.5 shrink-0">
											<Button
												size="sm"
												variant="outline"
												className="h-7 text-[10px]"
												onClick={() =>
													setLocation(
														`/academy/tracks/${cred.renewal.recommendedTrackSlugs[0] || "ce-nism-cpe-renewal"}`,
													)
												}
											>
												Renew
											</Button>
											{cred.expiryDate && (() => {
												let credEvents: ReturnType<typeof buildCredentialReminderEvents> = [];
												try {
													credEvents = buildCredentialReminderEvents({
														credentialType: cred.credentialType,
														credentialNumber: cred.credentialNumber,
														issuingBody: cred.issuingBody,
														seriesOrSubtype: cred.seriesOrSubtype,
														expiryDate: cred.expiryDate,
														recommendedTrackSlug: cred.renewal.recommendedTrackSlugs[0],
													});
												} catch {
													return null;
												}
												const expiryEvent = credEvents[1];
												if (!expiryEvent) return null;
												return (
													<div className="flex items-center gap-1">
														<a
															href={buildGoogleCalendarUrl(expiryEvent)}
															target="_blank"
															rel="noreferrer"
															className="inline-flex items-center gap-0.5 h-6 px-1.5 rounded-md border border-border bg-background hover:bg-muted text-[9px] font-semibold"
															title="Add expiry deadline to Google Calendar"
														>
															Google Cal
															<ExternalLink className="h-2.5 w-2.5" />
														</a>
														<Button
															size="sm"
															variant="outline"
															className="h-6 px-1.5 text-[9px] font-mono"
															title="Download 90-day prep & expiry .ics"
															onClick={() => {
																downloadIcsFile(
																	`fintekpro-renewal-${cred.credentialType.toLowerCase()}-${cred.expiryDate}.ics`,
																	buildAcademyIcsContent(credEvents),
																);
																toast({
																	title: "Renewal Alert Downloaded",
																	description: `Saved 90-day prep & ${cred.expiryDate} expiry reminders.`,
																});
															}}
														>
															.ics
														</Button>
													</div>
												);
											})()}
											{cred.id !== null && (
												<Button
													size="icon"
													variant="ghost"
													className="h-6 w-6 text-muted-foreground hover:text-destructive"
													onClick={() => deleteCredMutation.mutate(cred.id!)}
												>
													<Trash2 className="h-3.5 w-3.5" />
												</Button>
											)}
										</div>
									</div>
								);
							})}
						</div>
					)}
				</CardContent>
			</Card>

			{/* Multi-Body CE Cycle Progress */}
			<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
				{(dashboard?.frameworkProgress ?? []).map((fw) => {
					const badge = COMPLIANCE_BADGE_MAP[fw.complianceStatus] ?? COMPLIANCE_BADGE_MAP.on_track;
					return (
						<Card key={fw.bodyCode} className="flex flex-col justify-between">
							<CardHeader className="pb-2">
								<div className="flex items-center justify-between gap-2">
									<Badge variant="outline" className="font-mono text-[10px]">
										{fw.bodyCode}
									</Badge>
									<Badge className={`text-[9px] font-mono ${badge.className}`}>
										{badge.label}
									</Badge>
								</div>
								<CardTitle className="text-xs font-extrabold leading-snug pt-1">
									{fw.frameworkName}
								</CardTitle>
							</CardHeader>
							<CardContent className="space-y-2.5 text-xs">
								<div>
									<div className="flex justify-between text-[11px] mb-1">
										<span>Total Progress</span>
										<span className="font-mono font-bold">
											{fw.totalHoursEarned} / {fw.targetTotalHours} {fw.unitLabel}
										</span>
									</div>
									<Progress value={fw.completionPct} className="h-1.5" />
								</div>
								{fw.targetEthicsHours > 0 && (
									<div className="flex justify-between text-[10px] text-amber-600 dark:text-amber-400 font-mono">
										<span>Ethics Sub-Quota:</span>
										<span>
											{fw.ethicsHoursEarned} / {fw.targetEthicsHours} {fw.unitLabel}
										</span>
									</div>
								)}
								<p className="text-[10px] text-muted-foreground leading-relaxed">
									{fw.officialRuleNote}
								</p>
							</CardContent>
						</Card>
					);
				})}
			</div>

			{/* Recent CE Credits Ledger */}
			<Card>
				<CardHeader className="pb-3">
					<CardTitle className="text-base font-extrabold flex items-center gap-2">
						<CheckCircle2 className="h-4 w-4 text-emerald-500" />
						{cycleYear} Continuing Education Credits Ledger ({dashboard?.recentCredits.length ?? 0})
					</CardTitle>
				</CardHeader>
				<CardContent>
					{(dashboard?.recentCredits ?? []).length === 0 ? (
						<p className="text-xs text-muted-foreground py-4 text-center">
							No CE credits recorded for {cycleYear} yet. Complete a Wave 11 CE module or log an external seminar above.
						</p>
					) : (
						<div className="overflow-x-auto">
							<table className="w-full text-xs">
								<thead>
									<tr className="border-b border-border text-left text-muted-foreground">
										<th className="py-2 pr-3">Date</th>
										<th className="py-2 pr-3">Body</th>
										<th className="py-2 pr-3">Module / Event</th>
										<th className="py-2 pr-3">Category</th>
										<th className="py-2 pr-3 text-right">Hours</th>
										<th className="py-2">Source</th>
									</tr>
								</thead>
								<tbody>
									{dashboard!.recentCredits.map((c) => (
										<tr key={c.id} className="border-b border-border/50">
											<td className="py-2 pr-3 font-mono whitespace-nowrap">{c.earnedAt.slice(0, 10)}</td>
											<td className="py-2 pr-3 font-mono">{c.bodyCode}</td>
											<td className="py-2 pr-3 font-medium">
												{c.moduleTitle}
												{c.circularReference && (
													<span className="block text-[10px] text-muted-foreground">{c.circularReference}</span>
												)}
											</td>
											<td className="py-2 pr-3 uppercase text-[10px]">{c.category.replace("_", " ")}</td>
											<td className="py-2 pr-3 text-right font-mono font-bold text-emerald-500">
												{c.ceHours.toFixed(1)}
											</td>
											<td className="py-2">
												<Badge variant="outline" className="text-[9px] font-mono">
													{c.verificationSource}
												</Badge>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
				</CardContent>
			</Card>

			{/* Add Credential Dialog */}
			<Dialog open={addCredOpen} onOpenChange={setAddCredOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle className="text-base font-extrabold">Add License / Credential</DialogTitle>
						<DialogDescription className="text-xs">
							Track expiry dates and unlock proactive CPE renewal recommendations.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<Label className="text-xs">Credential Type</Label>
							<select
								value={credType}
								onChange={(e) => setCredType(e.target.value)}
								className="w-full h-9 rounded-md border border-border bg-background px-2 text-xs"
							>
								<option value="NISM">NISM Certification</option>
								<option value="AMFI_ARN">AMFI ARN</option>
								<option value="EUIN">AMFI EUIN</option>
								<option value="IRDAI_POSP">IRDAI POSP</option>
								<option value="IRDAI_AGENT">IRDAI Agent / Broker</option>
								<option value="SEBI_RIA">SEBI RIA</option>
								<option value="SEBI_RA">SEBI Research Analyst</option>
								<option value="ICAI_CA">ICAI Chartered Accountant</option>
								<option value="ICSI_CS">ICSI Company Secretary (PCS / ACS / FCS)</option>
								<option value="ICMAI_CMA">ICMAI Cost Accountant (CMA India)</option>
								<option value="FPSB_CFP">FPSB CFP®</option>
								<option value="CFA">CFA® Charterholder</option>
								<option value="GARP_FRM">GARP® FRM®</option>
							</select>
						</div>
						<div className="space-y-1">
							<Label className="text-xs">Certificate / Registration Number *</Label>
							<Input value={credNum} onChange={(e) => setCredNum(e.target.value)} placeholder="e.g. NISM-20240012345" className="h-9 text-xs" />
						</div>
						<div className="space-y-1">
							<Label className="text-xs">Series / Subtype</Label>
							<Input value={credSubtype} onChange={(e) => setCredSubtype(e.target.value)} placeholder="e.g. Series V-A / X-A" className="h-9 text-xs" />
						</div>
						<div className="space-y-1">
							<Label className="text-xs">Issuing Body *</Label>
							<Input value={credIssuer} onChange={(e) => setCredIssuer(e.target.value)} placeholder="e.g. NISM / SEBI" className="h-9 text-xs" />
						</div>
						<div className="space-y-1">
							<Label className="text-xs">Expiry Date (YYYY-MM-DD)</Label>
							<Input type="date" value={credExpiry} onChange={(e) => setCredExpiry(e.target.value)} className="h-9 text-xs" />
						</div>
						<Button
							className="w-full h-9 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
							disabled={addCredMutation.isPending || !credNum.trim() || !credIssuer.trim()}
							onClick={() => addCredMutation.mutate()}
						>
							{addCredMutation.isPending ? "Saving..." : "Save to Renewal Radar"}
						</Button>
					</div>
				</DialogContent>
			</Dialog>

			{/* Log External CE Credit Dialog */}
			<Dialog open={logCreditOpen} onOpenChange={setLogCreditOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle className="text-base font-extrabold">Log External / Self-Declared CE Credit</DialogTitle>
						<DialogDescription className="text-xs">
							Keep ICAI seminars, live webinars, or accredited CPE sessions unified in one annual transcript.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="grid grid-cols-2 gap-3">
							<div className="space-y-1">
								<Label className="text-xs">Body Code</Label>
								<select
									value={creditBody}
									onChange={(e) => setCreditBody(e.target.value)}
									className="w-full h-9 rounded-md border border-border bg-background px-2 text-xs"
								>
									<option value="NISM">NISM</option>
									<option value="AMFI">AMFI</option>
									<option value="IRDAI">IRDAI</option>
									<option value="FPSB_CFP">FPSB CFP®</option>
									<option value="ICAI">ICAI</option>
									<option value="ICSI">ICSI (CS — FY Apr–Mar)</option>
									<option value="ICMAI">ICMAI (CMA — FY Apr–Mar)</option>
									<option value="CFA_PL">CFA® PL</option>
									<option value="GARP_CPD">GARP® CPD</option>
									<option value="SEBI_PMLA">SEBI / PMLA</option>
								</select>
							</div>
							<div className="space-y-1">
								<Label className="text-xs">Category</Label>
								<select
									value={creditCategory}
									onChange={(e) => setCreditCategory(e.target.value)}
									className="w-full h-9 rounded-md border border-border bg-background px-2 text-xs"
								>
									<option value="technical">Technical</option>
									<option value="ethics">Ethics / SER</option>
									<option value="regulatory">Regulatory</option>
									<option value="aml_compliance">AML / CSCRF</option>
								</select>
							</div>
						</div>
						<div className="space-y-1">
							<Label className="text-xs">Session / Module Title *</Label>
							<Input value={creditTitle} onChange={(e) => setCreditTitle(e.target.value)} placeholder="e.g. ICAI Budget 2026 Seminar" className="h-9 text-xs" />
						</div>
						<div className="grid grid-cols-2 gap-3">
							<div className="space-y-1">
								<Label className="text-xs">Hours / Credits *</Label>
								<Input type="number" step="0.5" min="0.5" value={creditHours} onChange={(e) => setCreditHours(e.target.value)} className="h-9 text-xs" />
							</div>
							<div className="space-y-1">
								<Label className="text-xs">Ref / Circular No.</Label>
								<Input value={creditRef} onChange={(e) => setCreditRef(e.target.value)} placeholder="Optional" className="h-9 text-xs" />
							</div>
						</div>
						<Button
							className="w-full h-9 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
							disabled={logCreditMutation.isPending || !creditTitle.trim()}
							onClick={() => logCreditMutation.mutate()}
						>
							{logCreditMutation.isPending ? "Logging..." : "Post Credit to Ledger"}
						</Button>
					</div>
				</DialogContent>
			</Dialog>
				</>
			)}
		</div>
	);
}
