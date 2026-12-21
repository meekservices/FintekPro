import React, { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
	AlertTriangle,
	Building2,
	CalendarPlus,
	CheckCircle2,
	ClipboardList,
	Download,
	ExternalLink,
	FileCode2,
	Flame,
	Plus,
	ShieldCheck,
	Upload,
	Users,
} from "lucide-react";
import { Progress } from "@/components/ui/progress";
import {
	buildAcademyIcsContent,
	buildGoogleCalendarUrl,
	type AcademyCalendarEventInput,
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
import { useToast } from "@/hooks/use-toast";
import { authedFetch } from "@/lib/queryClient";

interface ManagedOrg {
	id: number;
	orgCode: string;
	orgName: string;
	seatsPurchased: number;
	seatsAssigned: number;
	expiresAt: string;
}

interface ComplianceMatrixPayload {
	orgCode: string;
	orgName: string;
	cycleYear: number;
	summary: {
		totalSeats: number;
		seatsAssigned: number;
		seatsActivated: number;
		compliantCount: number;
		overdueCount: number;
		expiringWithin90dCount: number;
		firmComplianceRatePct: number;
	};
	assignments: Array<{
		id: number;
		trackSlug: string;
		courseId: string;
		title: string;
		bodyCode: string;
		requiredCeHours: number;
		dueDate: string;
		isMandatory: boolean;
	}>;
	learners: Array<{
		seatCode: string;
		learnerName: string;
		learnerEmail: string;
		seatStatus: string;
		ceHoursEarned: number;
		ethicsHoursEarned: number;
		mandatoryAssigned: number;
		mandatoryCompleted: number;
		mandatoryOverdue: number;
		expiringCredentialsCount: number;
		earliestExpiryDate: string | null;
		complianceStatus: "not_activated" | "overdue" | "compliant" | "in_progress";
	}>;
}

const PRESET_CE_MODULES = [
	{
		trackSlug: "ce-pmla-aml-cscrf",
		courseId: "ce-pmla-aml-cscrf",
		title: "Annual PMLA/AML, SEBI CSCRF & DPDP Refresher",
		bodyCode: "SEBI_PMLA",
		requiredCeHours: 4,
	},
	{
		trackSlug: "ce-fiduciary-ethics-practice",
		courseId: "ce-fiduciary-ethics-practice",
		title: "Fiduciary Ethics, Suitability & AI Governance (2.0 Ethics Hrs)",
		bodyCode: "FPSB_CFP",
		requiredCeHours: 2,
	},
	{
		trackSlug: "ce-regulatory-circulars-2026",
		courseId: "ce-regulatory-circulars-2026",
		title: "2026 Regulatory Circulars to Practice Briefing",
		bodyCode: "NISM",
		requiredCeHours: 3,
	},
	{
		trackSlug: "ce-nism-cpe-renewal",
		courseId: "ce-nism-cpe-multi",
		title: "NISM Multi-Series CPE Renewal Readiness",
		bodyCode: "NISM",
		requiredCeHours: 4,
	},
	{
		trackSlug: "ce-us-equities-schedule-fa",
		courseId: "ce-us-equities-schedule-fa",
		title: "US Equities, LRS/TCS & Schedule FA Compliance",
		bodyCode: "ICAI",
		requiredCeHours: 4,
	},
	{
		trackSlug: "ce-unlisted-preipo-esop",
		courseId: "ce-unlisted-preipo-esop",
		title: "Unlisted Shares, Pre-IPO & ESOP Liquidity",
		bodyCode: "NISM",
		requiredCeHours: 3,
	},
	{
		trackSlug: "ce-fixed-income-obpp-desk",
		courseId: "ce-fixed-income-obpp-desk",
		title: "Fixed Income Desk, SEBI OBPP Bonds & §50AA MLD",
		bodyCode: "NISM",
		requiredCeHours: 3,
	},
	{
		trackSlug: "ce-las-lamf-credit-desk",
		courseId: "ce-las-lamf-credit-desk",
		title: "Loan Against Securities (LAS / LAMF) Structuring",
		bodyCode: "NISM",
		requiredCeHours: 2,
	},
	{
		trackSlug: "ce-new-income-tax-act",
		courseId: "ce-new-income-tax-act",
		title: "New Income-tax Act Transition & Faceless Assessments",
		bodyCode: "ICAI",
		requiredCeHours: 4,
	},
	{
		trackSlug: "ce-portfolio-tax-harvesting",
		courseId: "ce-portfolio-tax-harvesting",
		title: "Portfolio Diagnostics & Tax-Loss Harvesting Lab",
		bodyCode: "NISM",
		requiredCeHours: 2,
	},
	{
		trackSlug: "ce-insurance-claims-ombudsman",
		courseId: "ce-insurance-claims-ombudsman",
		title: "Insurance Claims Advocacy, Portability & Ombudsman Mastery",
		bodyCode: "IRDAI",
		requiredCeHours: 2,
	},
	{
		trackSlug: "ce-icsi-lodr-rpt-pit",
		courseId: "ce-icsi-lodr-rpt-pit",
		title: "ICSI CS Refresher: SEBI (LODR), RPTs, PIT & SDD",
		bodyCode: "ICSI",
		requiredCeHours: 3,
	},
	{
		trackSlug: "ce-icsi-secretarial-mca-v3",
		courseId: "ce-icsi-secretarial-mca-v3",
		title: "ICSI CS Refresher: Secretarial Audit (MR-3), MCA V3 & Rule 9B",
		bodyCode: "ICSI",
		requiredCeHours: 3,
	},
	{
		trackSlug: "ce-icmai-cost-audit-gst",
		courseId: "ce-icmai-cost-audit-gst",
		title: "ICMAI CMA Refresher: Cost Audit (CRA-2/3/4), CAS-4 & GSTR-9/9C",
		bodyCode: "ICMAI",
		requiredCeHours: 3,
	},
];

const STATUS_STYLES: Record<string, { label: string; className: string }> = {
	compliant: { label: "COMPLIANT", className: "bg-emerald-600 text-white" },
	in_progress: { label: "IN PROGRESS", className: "bg-sky-600 text-white" },
	overdue: { label: "OVERDUE", className: "bg-red-600 text-white" },
	not_activated: { label: "NOT ACTIVATED", className: "bg-muted text-muted-foreground" },
};

export function AcademyFirmCompliancePanel({ cycleYear }: { cycleYear: number }) {
	const [, setLocation] = useLocation();
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const [selectedOrgCode, setSelectedOrgCode] = useState<string>("");
	const [assignOpen, setAssignOpen] = useState(false);
	const [rosterOpen, setRosterOpen] = useState(false);
	const [rosterCsv, setRosterCsv] = useState("email,full_name\nadvisor1@firm.in,Riya Mehta");
	const [presetIdx, setPresetIdx] = useState(0);
	const [dueDate, setDueDate] = useState(() => `${cycleYear}-12-31`);

	const { data: orgsRes, isLoading: orgsLoading } = useQuery<{
		success: boolean;
		data?: { items: ManagedOrg[]; total: number };
	}>({
		queryKey: ["/api/academy/ce/b2b/orgs"],
		queryFn: async () => {
			const r = await authedFetch("/api/academy/ce/b2b/orgs");
			return r.json();
		},
	});

	const orgs = orgsRes?.data?.items ?? [];

	useEffect(() => {
		if (!selectedOrgCode && orgs.length > 0) {
			setSelectedOrgCode(orgs[0].orgCode);
		}
	}, [orgs, selectedOrgCode]);

	const { data: matrixRes, isLoading: matrixLoading } = useQuery<{
		success: boolean;
		data?: ComplianceMatrixPayload;
	}>({
		queryKey: [`/api/academy/ce/b2b/orgs/${selectedOrgCode}/compliance-matrix?cycleYear=${cycleYear}`],
		enabled: Boolean(selectedOrgCode),
		queryFn: async () => {
			const r = await authedFetch(
				`/api/academy/ce/b2b/orgs/${encodeURIComponent(selectedOrgCode)}/compliance-matrix?cycleYear=${cycleYear}`,
			);
			return r.json();
		},
	});

	const matrix = matrixRes?.data;

	const { data: heatmapRes } = useQuery<{
		success: boolean;
		data?: {
			activeLearnersCount: number;
			totalAttempts: number;
			overallAccuracyPct: number;
			topics: Array<{
				courseId: string;
				chapter: number;
				chapterTitle: string;
				attempts: number;
				correct: number;
				accuracyPct: number;
				status: "needs_focus" | "moderate" | "strong";
			}>;
		};
	}>({
		queryKey: [`/api/academy/ce/b2b/orgs/${selectedOrgCode}/competency-heatmap`],
		enabled: Boolean(selectedOrgCode),
		queryFn: async () => {
			const r = await authedFetch(
				`/api/academy/ce/b2b/orgs/${encodeURIComponent(selectedOrgCode)}/competency-heatmap`,
			);
			return r.json();
		},
	});
	const heatmap = heatmapRes?.data;

	const bulkRosterMutation = useMutation({
		mutationFn: async () => {
			const r = await authedFetch(
				`/api/academy/ce/b2b/orgs/${encodeURIComponent(selectedOrgCode)}/bulk-roster`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ csvText: rosterCsv }),
				},
			);
			const json = await r.json();
			if (!r.ok || !json.success) throw new Error(json.message || "Bulk import failed");
			return json.data as {
				importedCount: number;
				skippedDuplicates: number;
				shortfallSeats: number;
				rejectedRows: Array<{ line: number; reason: string }>;
			};
		},
		onSuccess: (res) => {
			queryClient.invalidateQueries({
				queryKey: [`/api/academy/ce/b2b/orgs/${selectedOrgCode}/compliance-matrix?cycleYear=${cycleYear}`],
			});
			toast({
				title: `Bulk Roster Imported (${res.importedCount} seats)`,
				description: `${res.skippedDuplicates} duplicates skipped, ${res.shortfallSeats} shortfall, ${res.rejectedRows.length} invalid rows.`,
			});
			setRosterOpen(false);
		},
		onError: (err: Error) => {
			toast({ title: "Bulk Import Error", description: err.message, variant: "destructive" });
		},
	});

	const handleExportXapi = async () => {
		if (!selectedOrgCode) return;
		try {
			const r = await authedFetch(
				`/api/academy/xapi/statements?orgCode=${encodeURIComponent(selectedOrgCode)}&format=download`,
			);
			if (!r.ok) throw new Error("xAPI export failed");
			const blob = await r.blob();
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = `fintekpro-xapi-${selectedOrgCode}-${cycleYear}.json`;
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			URL.revokeObjectURL(url);
			toast({
				title: `xAPI 1.0.3 LRS Exported (${selectedOrgCode})`,
				description: "Ready for Workday, SuccessFactors, Cornerstone or Moodle ingestion.",
			});
		} catch (err) {
			toast({
				title: "Export Error",
				description: err instanceof Error ? err.message : "Could not export xAPI statements.",
				variant: "destructive",
			});
		}
	};

	const assignMutation = useMutation({
		mutationFn: async () => {
			const preset = PRESET_CE_MODULES[presetIdx] ?? PRESET_CE_MODULES[0];
			const r = await authedFetch(
				`/api/academy/ce/b2b/orgs/${encodeURIComponent(selectedOrgCode)}/assignments`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						...preset,
						dueDate,
						isMandatory: true,
					}),
				},
			);
			const json = await r.json();
			if (!r.ok || !json.success) throw new Error(json.message || "Assignment failed");
			return json;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: [`/api/academy/ce/b2b/orgs/${selectedOrgCode}/compliance-matrix?cycleYear=${cycleYear}`],
			});
			toast({
				title: "Mandatory CE Module Assigned",
				description: `Assigned to cohort ${selectedOrgCode} with due date ${dueDate}.`,
			});
			setAssignOpen(false);
		},
		onError: (err: Error) => {
			toast({ title: "Assignment Error", description: err.message, variant: "destructive" });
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

	const buildAssignmentCalendarEvent = (a: {
		id: number;
		title: string;
		bodyCode: string;
		requiredCeHours: number;
		dueDate: string;
		isMandatory: boolean;
		courseId?: string;
	}): AcademyCalendarEventInput => ({
		uid: `b2b-assignment-${selectedOrgCode}-${a.id}-${a.dueDate}`,
		title: `[FintekPro B2B] ${a.isMandatory ? "Mandatory CE Due" : "CE Assignment Due"}: ${a.title}`,
		description: `Cohort ${selectedOrgCode} (${a.bodyCode}) — ${a.requiredCeHours} CE hrs required. Complete before ${a.dueDate} to maintain firm compliance status.`,
		dateIso: a.dueDate,
		reminderDaysBefore: [14, 7, 1],
		url: "https://academy.fintekpro.com/agent/knowledge?tab=ce",
	});

	const handleExportAuditPack = async () => {
		if (!selectedOrgCode) return;
		try {
			const r = await authedFetch(
				`/api/academy/ce/b2b/orgs/${encodeURIComponent(selectedOrgCode)}/audit-export?cycleYear=${cycleYear}&format=csv`,
			);
			if (!r.ok) throw new Error("Audit export failed");
			const seal = r.headers.get("X-Audit-Seal-SHA256") || "";
			const blob = await r.blob();
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = `fintekpro-firm-ce-audit-${selectedOrgCode}-${cycleYear}.csv`;
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			URL.revokeObjectURL(url);
			toast({
				title: `Audit Pack Exported (${selectedOrgCode})`,
				description: seal
					? `SHA-256 Seal: ${seal.slice(0, 16)}…`
					: "RFC-4180 inspection CSV downloaded.",
			});
		} catch (err) {
			toast({
				title: "Export Error",
				description: err instanceof Error ? err.message : "Unable to export audit pack.",
				variant: "destructive",
			});
		}
	};

	if (orgsLoading) {
		return (
			<div className="p-8 text-center text-sm text-muted-foreground">
				Loading Firm Compliance Officer dashboard...
			</div>
		);
	}

	if (orgs.length === 0) {
		return (
			<Card className="border-indigo-500/30 bg-indigo-500/5">
				<CardHeader>
					<CardTitle className="text-base font-extrabold flex items-center gap-2">
						<Building2 className="h-5 w-5 text-indigo-500" />
						Firm Compliance Officer (B2B) Portal
					</CardTitle>
					<CardDescription className="text-xs">
						No active B2B organization cohorts are linked to your account yet.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-3 text-xs text-muted-foreground">
					<p>
						Provision a <strong>Firm Annual CE &amp; Compliance 25-Seat Pack (₹9,999/yr + GST)</strong> to assign mandatory PMLA/AML, SEBI CSCRF &amp; NISM CPE refreshers across your advisory desk, monitor expiring licenses, and export SHA-256 sealed inspection packs.
					</p>
					<Button
						size="sm"
						className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs"
						onClick={() => setLocation("/academy/tracks/ce-pmla-aml-cscrf")}
					>
						Explore Firm Annual CE 25-Seat Pack
					</Button>
				</CardContent>
			</Card>
		);
	}

	return (
		<div className="space-y-5">
			{/* Cohort Selector & Actions */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-border rounded-2xl p-4">
				<div className="flex items-center gap-2 flex-wrap">
					<Building2 className="h-4 w-4 text-indigo-500" />
					<select
						aria-label="Select B2B Organization Cohort"
						value={selectedOrgCode}
						onChange={(e) => setSelectedOrgCode(e.target.value)}
						className="h-8 rounded-md border border-border bg-background px-2 text-xs font-semibold"
					>
						{orgs.map((o) => (
							<option key={o.orgCode} value={o.orgCode}>
								{o.orgName} ({o.orgCode})
							</option>
						))}
					</select>
					<Badge variant="outline" className="text-[10px] font-mono">
						Cycle {cycleYear}
					</Badge>
				</div>
				<div className="flex items-center gap-2 flex-wrap">
					<Button
						size="sm"
						variant="outline"
						className="h-8 text-xs gap-1"
						onClick={() => setRosterOpen(true)}
					>
						<Upload className="h-3.5 w-3.5" /> Bulk Import Roster (CSV)
					</Button>
					<Button
						size="sm"
						variant="outline"
						className="h-8 text-xs gap-1"
						onClick={handleExportXapi}
					>
						<FileCode2 className="h-3.5 w-3.5" /> Export xAPI LRS JSON
					</Button>
					<Button
						size="sm"
						variant="outline"
						className="h-8 text-xs gap-1"
						onClick={() => setAssignOpen(true)}
					>
						<Plus className="h-3.5 w-3.5" /> Assign Mandatory CE
					</Button>
					<Button
						size="sm"
						className="h-8 bg-indigo-600 hover:bg-indigo-700 text-white text-xs gap-1"
						onClick={handleExportAuditPack}
					>
						<Download className="h-3.5 w-3.5" /> Export Inspection Audit CSV
					</Button>
				</div>
			</div>

			{matrixLoading || !matrix ? (
				<div className="p-8 text-center text-sm text-muted-foreground">
					Loading team compliance matrix...
				</div>
			) : (
				<>
					{/* Firm KPI Strip */}
					<div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
						<Card>
							<CardContent className="pt-4 pb-4">
								<div className="text-[10px] uppercase text-muted-foreground font-medium flex items-center gap-1">
									<Users className="h-3.5 w-3.5" /> Activated Seats
								</div>
								<div className="text-2xl font-extrabold mt-1">
									{matrix.summary.seatsActivated} / {matrix.summary.totalSeats}
								</div>
							</CardContent>
						</Card>
						<Card>
							<CardContent className="pt-4 pb-4">
								<div className="text-[10px] uppercase text-muted-foreground font-medium flex items-center gap-1">
									<CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> Compliant Staff
								</div>
								<div className="text-2xl font-extrabold text-emerald-500 mt-1">
									{matrix.summary.compliantCount}
								</div>
							</CardContent>
						</Card>
						<Card>
							<CardContent className="pt-4 pb-4">
								<div className="text-[10px] uppercase text-muted-foreground font-medium flex items-center gap-1">
									<AlertTriangle className="h-3.5 w-3.5 text-red-500" /> Overdue Staff
								</div>
								<div className={`text-2xl font-extrabold mt-1 ${matrix.summary.overdueCount > 0 ? "text-red-500" : "text-foreground"}`}>
									{matrix.summary.overdueCount}
								</div>
							</CardContent>
						</Card>
						<Card>
							<CardContent className="pt-4 pb-4">
								<div className="text-[10px] uppercase text-muted-foreground font-medium">
									Expiring ≤90d
								</div>
								<div className={`text-2xl font-extrabold mt-1 ${matrix.summary.expiringWithin90dCount > 0 ? "text-amber-500" : "text-emerald-500"}`}>
									{matrix.summary.expiringWithin90dCount}
								</div>
							</CardContent>
						</Card>
						<Card>
							<CardContent className="pt-4 pb-4">
								<div className="text-[10px] uppercase text-muted-foreground font-medium flex items-center gap-1">
									<ShieldCheck className="h-3.5 w-3.5 text-indigo-500" /> Firm Rate
								</div>
								<div className="text-2xl font-extrabold text-indigo-500 mt-1">
									{matrix.summary.firmComplianceRatePct}%
								</div>
							</CardContent>
						</Card>
					</div>

					{/* Active Mandatory Assignments */}
					<Card>
						<CardHeader className="pb-2 flex flex-row items-center justify-between gap-2 flex-wrap">
							<CardTitle className="text-sm font-extrabold flex items-center gap-2">
								<ClipboardList className="h-4 w-4 text-indigo-500" />
								Mandatory CE Assignments ({matrix.assignments.length})
							</CardTitle>
							{matrix.assignments.length > 0 && (
								<Button
									size="sm"
									variant="outline"
									className="h-7 text-[10px] font-semibold gap-1"
									onClick={() => {
										const events: AcademyCalendarEventInput[] = [];
										for (const a of matrix.assignments) {
											if (!a.dueDate) continue;
											try {
												const ev = buildAssignmentCalendarEvent(a);
												events.push(ev);
											} catch {
												// Skip malformed dates cleanly
											}
										}
										if (events.length === 0) return;
										downloadIcsFile(
											`fintekpro-firm-ce-deadlines-${selectedOrgCode}-${cycleYear}.ics`,
											buildAcademyIcsContent(events),
										);
										toast({
											title: `Firm Deadlines Exported (${events.length})`,
											description: `Downloaded fintekpro-firm-ce-deadlines-${selectedOrgCode}-${cycleYear}.ics`,
										});
									}}
								>
									<CalendarPlus className="h-3 w-3" />
									Export Deadlines (.ics)
								</Button>
							)}
						</CardHeader>
						<CardContent>
							{matrix.assignments.length === 0 ? (
								<p className="text-xs text-muted-foreground py-2">
									No mandatory modules assigned yet. Click <strong>Assign Mandatory CE</strong> to set annual PMLA/AML or Ethics deadlines.
								</p>
							) : (
								<div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
									{matrix.assignments.map((a) => {
										let calEvent: AcademyCalendarEventInput | null = null;
										if (a.dueDate) {
											try {
												calEvent = buildAssignmentCalendarEvent(a);
											} catch {
												calEvent = null;
											}
										}
										return (
											<div key={a.id} className="p-3 rounded-xl border border-border bg-muted/20 flex items-center justify-between gap-2">
												<div className="min-w-0">
													<div className="text-xs font-bold truncate">{a.title}</div>
													<div className="text-[10px] font-mono text-muted-foreground">
														{a.bodyCode} • {a.requiredCeHours} hrs • Due: {a.dueDate}
													</div>
												</div>
												<div className="flex flex-col items-end gap-1 shrink-0">
													<Badge className="bg-indigo-600 text-white text-[9px]">
														{a.isMandatory ? "MANDATORY" : "OPTIONAL"}
													</Badge>
													{calEvent && (
														<div className="flex items-center gap-1">
															<a
																href={buildGoogleCalendarUrl(calEvent)}
																target="_blank"
																rel="noreferrer"
																className="inline-flex items-center gap-0.5 h-5 px-1.5 rounded border border-border bg-background hover:bg-muted text-[9px] font-semibold"
															>
																Google Cal
																<ExternalLink className="h-2.5 w-2.5" />
															</a>
															<Button
																size="sm"
																variant="outline"
																className="h-5 px-1.5 text-[9px] font-mono"
																onClick={() => {
																	downloadIcsFile(
																		`fintekpro-b2b-due-${a.id}-${a.dueDate}.ics`,
																		buildAcademyIcsContent([calEvent!]),
																	);
																	toast({
																		title: "Assignment Alert Downloaded",
																		description: `Saved ${a.dueDate} reminder .ics file.`,
																	});
																}}
															>
																.ics
															</Button>
														</div>
													)}
												</div>
											</div>
										);
									})}
								</div>
							)}
						</CardContent>
					</Card>

					{/* Team Compliance Matrix Table */}
					<Card>
						<CardHeader className="pb-2">
							<CardTitle className="text-sm font-extrabold">
								Team Compliance &amp; License Expiry Matrix ({matrix.learners.length})
							</CardTitle>
						</CardHeader>
						<CardContent>
							{matrix.learners.length === 0 ? (
								<p className="text-xs text-muted-foreground py-4 text-center">
									No seats assigned in this cohort yet.
								</p>
							) : (
								<div className="overflow-x-auto">
									<table className="w-full text-xs">
										<thead>
											<tr className="border-b border-border text-left text-muted-foreground">
												<th className="py-2 pr-3">Learner</th>
												<th className="py-2 pr-3">Seat</th>
												<th className="py-2 pr-3 text-right">CE Hrs</th>
												<th className="py-2 pr-3 text-right">Ethics</th>
												<th className="py-2 pr-3 text-center">Mandatory</th>
												<th className="py-2 pr-3 text-center">Expiring ≤90d</th>
												<th className="py-2">Status</th>
											</tr>
										</thead>
										<tbody>
											{matrix.learners.map((l) => {
												const st = STATUS_STYLES[l.complianceStatus] ?? STATUS_STYLES.not_activated;
												return (
													<tr key={l.seatCode} className="border-b border-border/50">
														<td className="py-2 pr-3">
															<div className="font-semibold">{l.learnerName}</div>
															<div className="text-[10px] text-muted-foreground">{l.learnerEmail}</div>
														</td>
														<td className="py-2 pr-3 font-mono text-[10px]">{l.seatCode}</td>
														<td className="py-2 pr-3 text-right font-mono font-bold text-emerald-500">
															{l.ceHoursEarned.toFixed(1)}
														</td>
														<td className="py-2 pr-3 text-right font-mono">
															{l.ethicsHoursEarned.toFixed(1)}
														</td>
														<td className="py-2 pr-3 text-center font-mono">
															{l.mandatoryCompleted}/{l.mandatoryAssigned}
															{l.mandatoryOverdue > 0 && (
																<span className="text-red-500 ml-1">({l.mandatoryOverdue} late)</span>
															)}
														</td>
														<td className="py-2 pr-3 text-center font-mono">
															{l.expiringCredentialsCount > 0 ? (
																<span className="text-amber-500 font-bold">
																	{l.expiringCredentialsCount}
																</span>
															) : (
																"0"
															)}
														</td>
														<td className="py-2">
															<Badge className={`text-[9px] font-mono ${st.className}`}>
																{st.label}
															</Badge>
														</td>
													</tr>
												);
											})}
										</tbody>
									</table>
								</div>
							)}
						</CardContent>
					</Card>

					{/* Team Topic-Weakness Competency Heatmap */}
					{heatmap && (
						<Card>
							<CardHeader className="pb-2">
								<div className="flex items-center justify-between gap-2 flex-wrap">
									<CardTitle className="text-sm font-extrabold flex items-center gap-2">
										<Flame className="h-4 w-4 text-amber-500" />
										Team Topic-Weakness Competency Heatmap
									</CardTitle>
									<Badge variant="outline" className="font-mono text-[10px]">
										Desk Accuracy: {heatmap.overallAccuracyPct}% • {heatmap.totalAttempts} Attempts
									</Badge>
								</div>
								<CardDescription className="text-xs">
									Aggregated weakest-first across {heatmap.activeLearnersCount} activated cohort learners.
								</CardDescription>
							</CardHeader>
							<CardContent>
								{heatmap.topics.length === 0 ? (
									<p className="text-xs text-muted-foreground py-3 text-center">
										No mock exam attempts recorded yet by activated seats. Topic accuracy bars populate automatically as staff practice.
									</p>
								) : (
									<div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
										{heatmap.topics.slice(0, 12).map((t) => (
											<div
												key={`${t.courseId}-${t.chapter}`}
												className="p-3 rounded-xl border border-border bg-muted/15 space-y-1.5"
											>
												<div className="flex items-center justify-between gap-2">
													<span className="text-xs font-bold truncate">
														{t.courseId.toUpperCase()} • {t.chapterTitle}
													</span>
													<Badge
														className={`text-[9px] font-mono shrink-0 ${
															t.status === "strong"
																? "bg-emerald-600 text-white"
																: t.status === "moderate"
																	? "bg-amber-500 text-slate-950"
																	: "bg-red-600 text-white"
														}`}
													>
														{t.accuracyPct}% ({t.correct}/{t.attempts})
													</Badge>
												</div>
												<Progress value={t.accuracyPct} className="h-1.5" />
											</div>
										))}
									</div>
								)}
							</CardContent>
						</Card>
					)}
				</>
			)}

			{/* Bulk Import Roster CSV Modal */}
			<Dialog open={rosterOpen} onOpenChange={setRosterOpen}>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle className="text-base font-extrabold">Bulk Import Cohort Roster (CSV)</DialogTitle>
						<DialogDescription className="text-xs">
							Paste up to 500 rows formatted as <code>email,full_name</code> for cohort <strong>{selectedOrgCode}</strong>.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<textarea
							value={rosterCsv}
							onChange={(e) => setRosterCsv(e.target.value)}
							rows={6}
							className="w-full rounded-md border border-border bg-background p-2.5 font-mono text-xs"
							placeholder={"email,full_name\nadvisor1@firm.in,Riya Mehta\nadvisor2@firm.in,Karan Shah"}
						/>
						<Button
							className="w-full h-9 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
							disabled={bulkRosterMutation.isPending || rosterCsv.trim().length < 5}
							onClick={() => bulkRosterMutation.mutate()}
						>
							{bulkRosterMutation.isPending ? "Importing..." : "Validate & Import Seats"}
						</Button>
					</div>
				</DialogContent>
			</Dialog>

			{/* Assign Mandatory CE Modal */}
			<Dialog open={assignOpen} onOpenChange={setAssignOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle className="text-base font-extrabold">Assign Mandatory CE Module</DialogTitle>
						<DialogDescription className="text-xs">
							Applies across all seats in cohort <strong>{selectedOrgCode}</strong>.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1">
							<Label className="text-xs">CE Module</Label>
							<select
								value={presetIdx}
								onChange={(e) => setPresetIdx(Number(e.target.value))}
								className="w-full h-9 rounded-md border border-border bg-background px-2 text-xs"
							>
								{PRESET_CE_MODULES.map((m, idx) => (
									<option key={m.courseId} value={idx}>
										{m.title} ({m.requiredCeHours} hrs)
									</option>
								))}
							</select>
						</div>
						<div className="space-y-1">
							<Label className="text-xs">Completion Due Date</Label>
							<Input
								type="date"
								value={dueDate}
								onChange={(e) => setDueDate(e.target.value)}
								className="h-9 text-xs"
							/>
						</div>
						<Button
							className="w-full h-9 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
							disabled={assignMutation.isPending || !dueDate}
							onClick={() => assignMutation.mutate()}
						>
							{assignMutation.isPending ? "Assigning..." : "Assign to Firm Cohort"}
						</Button>
					</div>
				</DialogContent>
			</Dialog>
		</div>
	);
}
