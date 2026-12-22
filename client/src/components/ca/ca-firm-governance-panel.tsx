import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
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
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
	FIRM_SEAT_CAPABILITIES,
	scoreClientAcceptanceRisk,
	computeEngagementWipSummary,
	type FirmSeatRoleKey,
} from "@shared/ca-governance-engine";
import {
	ShieldCheck,
	Users,
	ClipboardCheck,
	Fingerprint,
	FolderLock,
	Clock,
	Download,
	Plus,
	Lock,
	CheckCircle2,
	AlertTriangle,
	FileText,
	RefreshCw,
} from "lucide-react";

interface CAFirmGovernancePanelProps {
	partnerId: string;
	caProfile?: {
		name?: string;
		icaiNumber?: string;
		firmName?: string;
	};
}

const FOLDER_OPTIONS = [
	"PBC_CLIENT_DOCS",
	"TRIAL_BALANCE",
	"TAX_COMPUTATION",
	"AUDIT_WORKPAPERS",
	"SIGNED_DELIVERABLES",
	"CORRESPONDENCE",
] as const;

export function CAFirmGovernancePanel({
	partnerId,
	caProfile,
}: CAFirmGovernancePanelProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();
	const [subTab, setSubTab] = useState("peer_review");

	// Dialog states
	const [memberOpen, setMemberOpen] = useState(false);
	const [memberForm, setMemberForm] = useState({
		fullName: "",
		email: "",
		icaiMembershipNumber: "",
		seatRole: "MANAGER" as FirmSeatRoleKey,
		department: "DIRECT_TAX",
		hourlyBillingRateInr: 2500,
		weeklyCapacityHours: 40,
	});

	const [signoffOpen, setSignoffOpen] = useState(false);
	const [signoffForm, setSignoffForm] = useState({
		clientName: "",
		engagementType: "ITR_FILING",
		assessmentOrFy: "AY 2026-27",
		eqcrRequired: false,
	});

	const [udinOpen, setUdinOpen] = useState(false);
	const [udinForm, setUdinForm] = useState({
		udin: "",
		icaiMembershipNumber: caProfile?.icaiNumber || "",
		documentCategory: "CERTIFICATES",
		documentDescription: "",
		clientName: "",
		clientPan: "",
		financialYear: "2025-26",
		documentDate: new Date().toISOString().split("T")[0],
		udinGeneratedDate: new Date().toISOString().split("T")[0],
	});

	const [qualityOpen, setQualityOpen] = useState(false);
	const [qualityForm, setQualityForm] = useState({
		recordType: "ENGAGEMENT_LETTER_SA210",
		clientName: "",
		clientPan: "",
		financialYear: "2026-27",
		engagementScope: "ITR Filing & Statutory Tax Advisory",
		feeAgreedInr: 15000,
		independenceConfirmed: true,
		isListedEntity: false,
		hasCrossBorderFema: false,
		hasPriorTaxLitigation: false,
		isHighRiskSector: false,
		feeDependencePercent: 5,
		kycAndPanVerified: true,
	});

	const [wpOpen, setWpOpen] = useState(false);
	const [wpFolderFilter, setWpFolderFilter] = useState("ALL");
	const [wpForm, setWpForm] = useState({
		clientName: "",
		financialYear: "2026-27",
		folderSection: "TAX_COMPUTATION",
		indexCode: "WP-A1",
		title: "",
		fileName: "",
		uploadedBy: caProfile?.name || "Engagement Partner",
		notes: "",
	});

	const [timeOpen, setTimeOpen] = useState(false);
	const [timeForm, setTimeForm] = useState({
		memberName: caProfile?.name || "Engagement Partner",
		clientName: "",
		workCategory: "TAX_PREP",
		workDate: new Date().toISOString().split("T")[0],
		durationMinutes: 60,
		billable: true,
		hourlyRateInr: 2500,
		notes: "",
	});
	const [invoiceNo, setInvoiceNo] = useState("INV-2026-001");

	// Queries
	const { data: packRes, isLoading: packLoading } = useQuery<{
		success: boolean;
		data: any;
	}>({
		queryKey: [`/api/ca/governance/${partnerId}/peer-review-pack`],
		enabled: !!partnerId,
	});

	const { data: membersRes } = useQuery<{ success: boolean; data: any[] }>({
		queryKey: [`/api/ca/governance/${partnerId}/members`],
		enabled: !!partnerId,
	});

	const { data: signoffsRes } = useQuery<{ success: boolean; data: any[] }>({
		queryKey: [`/api/ca/governance/${partnerId}/signoffs`],
		enabled: !!partnerId,
	});

	const { data: udinRes } = useQuery<{ success: boolean; data: any[] }>({
		queryKey: [`/api/ca/governance/${partnerId}/udin`],
		enabled: !!partnerId,
	});

	const { data: qualityRes } = useQuery<{ success: boolean; data: any[] }>({
		queryKey: [`/api/ca/governance/${partnerId}/quality`],
		enabled: !!partnerId,
	});

	const { data: workpapersRes } = useQuery<{ success: boolean; data: any[] }>({
		queryKey: [`/api/ca/governance/${partnerId}/workpapers`],
		enabled: !!partnerId,
	});

	const { data: timeRes } = useQuery<{ success: boolean; data: any[] }>({
		queryKey: [`/api/ca/governance/${partnerId}/time-entries`],
		enabled: !!partnerId,
	});

	const invalidateAll = () => {
		for (const seg of [
			"peer-review-pack",
			"members",
			"signoffs",
			"udin",
			"quality",
			"workpapers",
			"time-entries",
		]) {
			queryClient.invalidateQueries({
				queryKey: [`/api/ca/governance/${partnerId}/${seg}`],
			});
		}
	};

	// Mutations
	const addMemberMutation = useMutation({
		mutationFn: async () =>
			apiRequest(`/api/ca/governance/${partnerId}/members`, {
				method: "POST",
				body: JSON.stringify(memberForm),
			}),
		onSuccess: () => {
			invalidateAll();
			setMemberOpen(false);
			toast({ title: "Team Member Added" });
		},
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const addSignoffMutation = useMutation({
		mutationFn: async () =>
			apiRequest(`/api/ca/governance/${partnerId}/signoffs`, {
				method: "POST",
				body: JSON.stringify(signoffForm),
			}),
		onSuccess: () => {
			invalidateAll();
			setSignoffOpen(false);
			toast({ title: "Engagement Sign-Off Created" });
		},
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const advanceSignoffMutation = useMutation({
		mutationFn: async (payload: {
			id: string;
			targetAction: string;
			actorRole: FirmSeatRoleKey;
		}) =>
			apiRequest(
				`/api/ca/governance/${partnerId}/signoffs/${payload.id}/advance`,
				{
					method: "PATCH",
					body: JSON.stringify({
						targetAction: payload.targetAction,
						actorId: partnerId,
						actorName: caProfile?.name || "Engagement Partner",
						actorRole: payload.actorRole,
						allowSoloOverride: true,
					}),
				},
			),
		onSuccess: () => {
			invalidateAll();
			toast({ title: "Sign-Off Stage Updated" });
		},
		onError: (e: Error) =>
			toast({
				title: "Governance Gate Blocked",
				description: e.message,
				variant: "destructive",
			}),
	});

	const registerUdinMutation = useMutation({
		mutationFn: async () =>
			apiRequest(`/api/ca/governance/${partnerId}/udin`, {
				method: "POST",
				body: JSON.stringify(udinForm),
			}),
		onSuccess: (res: any) => {
			invalidateAll();
			setUdinOpen(false);
			toast({
				title: "UDIN Registered",
				description: res.data?.lateGenerationFlag
					? "Flagged: Generated >15 days after document date."
					: "Generated within ICAI 15-day SLA.",
			});
		},
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const revokeUdinMutation = useMutation({
		mutationFn: async (id: string) =>
			apiRequest(`/api/ca/governance/${partnerId}/udin/${id}/revoke`, {
				method: "PATCH",
				body: JSON.stringify({ reason: "Revoked from CA Governance Register" }),
			}),
		onSuccess: () => {
			invalidateAll();
			toast({ title: "UDIN Revoked" });
		},
		onError: (e: Error) =>
			toast({ title: "Revocation Blocked", description: e.message, variant: "destructive" }),
	});

	const createQualityMutation = useMutation({
		mutationFn: async () =>
			apiRequest(`/api/ca/governance/${partnerId}/quality`, {
				method: "POST",
				body: JSON.stringify({
					recordType: qualityForm.recordType,
					clientName: qualityForm.clientName,
					clientPan: qualityForm.clientPan || undefined,
					financialYear: qualityForm.financialYear,
					engagementScope: qualityForm.engagementScope,
					feeAgreedInr: qualityForm.feeAgreedInr,
					independenceConfirmed: qualityForm.independenceConfirmed,
					riskInputs: {
						isListedEntity: qualityForm.isListedEntity,
						hasCrossBorderFema: qualityForm.hasCrossBorderFema,
						hasPriorTaxLitigation: qualityForm.hasPriorTaxLitigation,
						isHighRiskSector: qualityForm.isHighRiskSector,
						feeDependencePercent: qualityForm.feeDependencePercent,
						kycAndPanVerified: qualityForm.kycAndPanVerified,
					},
				}),
			}),
		onSuccess: () => {
			invalidateAll();
			setQualityOpen(false);
			toast({ title: "Quality Record Saved" });
		},
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const executeQualityMutation = useMutation({
		mutationFn: async (id: string) =>
			apiRequest(`/api/ca/governance/${partnerId}/quality/${id}/execute`, {
				method: "PATCH",
				body: JSON.stringify({ signedByClient: true, signedByPartner: true }),
			}),
		onSuccess: () => {
			invalidateAll();
			toast({ title: "Marked Executed" });
		},
	});

	const addWpMutation = useMutation({
		mutationFn: async () =>
			apiRequest(`/api/ca/governance/${partnerId}/workpapers`, {
				method: "POST",
				body: JSON.stringify(wpForm),
			}),
		onSuccess: () => {
			invalidateAll();
			setWpOpen(false);
			toast({ title: "Working Paper Indexed" });
		},
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const lockWormMutation = useMutation({
		mutationFn: async (wpId: string) =>
			apiRequest(
				`/api/ca/governance/${partnerId}/workpapers/${wpId}/lock-worm`,
				{ method: "POST" },
			),
		onSuccess: () => {
			invalidateAll();
			toast({
				title: "WORM Lock Applied",
				description: "Document locked for mandatory 8-year retention.",
			});
		},
	});

	const logTimeMutation = useMutation({
		mutationFn: async () =>
			apiRequest(`/api/ca/governance/${partnerId}/time-entries`, {
				method: "POST",
				body: JSON.stringify(timeForm),
			}),
		onSuccess: () => {
			invalidateAll();
			setTimeOpen(false);
			toast({ title: "Time Entry Logged" });
		},
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const billWipMutation = useMutation({
		mutationFn: async (entryIds: string[]) =>
			apiRequest(`/api/ca/governance/${partnerId}/time-entries/bill`, {
				method: "POST",
				body: JSON.stringify({ entryIds, invoiceNumber: invoiceNo }),
			}),
		onSuccess: () => {
			invalidateAll();
			toast({ title: "WIP Billed", description: `Tagged invoice ${invoiceNo}` });
		},
	});

	const pack = packRes?.data;
	const readiness = pack?.readiness;
	const members = membersRes?.data || [];
	const signoffs = signoffsRes?.data || [];
	const udins = udinRes?.data || [];
	const qualityRecords = qualityRes?.data || [];
	const allWorkpapers = workpapersRes?.data || [];
	const workpapers =
		wpFolderFilter === "ALL"
			? allWorkpapers
			: allWorkpapers.filter((w) => w.folderSection === wpFolderFilter);
	const timeEntries = timeRes?.data || [];
	const wipIds = timeEntries
		.filter((t) => t.billedStatus === "WIP")
		.map((t) => t.id);
	const wipSummary = computeEngagementWipSummary(timeEntries);

	const liveRiskPreview = scoreClientAcceptanceRisk({
		isListedEntity: qualityForm.isListedEntity,
		hasCrossBorderFema: qualityForm.hasCrossBorderFema,
		hasPriorTaxLitigation: qualityForm.hasPriorTaxLitigation,
		isHighRiskSector: qualityForm.isHighRiskSector,
		feeDependencePercent: qualityForm.feeDependencePercent,
		kycAndPanVerified: qualityForm.kycAndPanVerified,
	});

	const exportPeerReviewPack = () => {
		if (!pack) return;
		const blob = new Blob([JSON.stringify(pack, null, 2)], {
			type: "application/json",
		});
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `icai-peer-review-pack-${new Date().toISOString().split("T")[0]}.json`;
		a.click();
		URL.revokeObjectURL(url);
		toast({
			title: "Peer Review Pack Exported",
			description: `Integrity SHA-256: ${String(pack.packIntegrityHash || "").slice(0, 12)}...`,
		});
	};

	return (
		<div className="space-y-6">
			{/* Top Banner */}
			<Card>
				<CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-4">
					<div>
						<div className="flex items-center gap-2">
							<ShieldCheck className="h-5 w-5 text-emerald-600" />
							<CardTitle className="text-lg">
								Firm Governance, Quality Control (ISQM 1 / SQC 1) &amp; Peer Review
							</CardTitle>
						</div>
						<CardDescription>
							Multi-seat RBAC, Maker-Checker &amp; EQCR sign-offs, ICAI UDIN register,
							8-year WORM working papers vault, and SAC 998221 WIP billing.
						</CardDescription>
					</div>
					<Button
						variant="outline"
						size="sm"
						className="gap-2"
						disabled={!pack}
						onClick={exportPeerReviewPack}
					>
						<Download className="h-4 w-4" />
						Export Peer Review Pack (JSON)
					</Button>
				</CardHeader>
			</Card>

			<Tabs value={subTab} onValueChange={setSubTab}>
				<TabsList className="grid grid-cols-2 sm:grid-cols-5 w-full h-auto gap-1">
					<TabsTrigger value="peer_review" className="text-xs gap-1">
						<ShieldCheck className="h-3.5 w-3.5" /> Peer Review
					</TabsTrigger>
					<TabsTrigger value="team" className="text-xs gap-1">
						<Users className="h-3.5 w-3.5" /> Firm Team
					</TabsTrigger>
					<TabsTrigger value="signoffs" className="text-xs gap-1">
						<ClipboardCheck className="h-3.5 w-3.5" /> Sign-Offs &amp; EQCR
					</TabsTrigger>
					<TabsTrigger value="udin" className="text-xs gap-1">
						<Fingerprint className="h-3.5 w-3.5" /> UDIN Register
					</TabsTrigger>
					<TabsTrigger value="vault_wip" className="text-xs gap-1">
						<FolderLock className="h-3.5 w-3.5" /> Vault &amp; WIP
					</TabsTrigger>
				</TabsList>

				{/* 1. PEER REVIEW & ISQM 1 */}
				<TabsContent value="peer_review" className="mt-4 space-y-4">
					<Card>
						<CardHeader className="pb-3">
							<div className="flex items-center justify-between">
								<div>
									<CardTitle className="text-base">
										ICAI Peer Review Readiness Score
									</CardTitle>
									<CardDescription className="text-xs">
										5-pillar score across SA 210, Independence, Maker-Checker, UDIN &amp; WORM Archival
									</CardDescription>
								</div>
								{readiness && (
									<Badge
										variant={
											readiness.grade === "PEER_REVIEW_READY"
												? "default"
												: "secondary"
										}
										className="text-xs"
									>
										{readiness.score}/100 • {readiness.grade.replace(/_/g, " ")}
									</Badge>
								)}
							</div>
						</CardHeader>
						<CardContent className="space-y-4">
							{packLoading ? (
								<div className="flex items-center gap-2 text-xs text-muted-foreground">
									<RefreshCw className="h-4 w-4 animate-spin" /> Loading audit pack...
								</div>
							) : (
								<>
									<Progress value={readiness?.score ?? 0} className="h-2.5" />
									<div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
										{(readiness?.pillars || []).map((p: any) => (
											<div key={p.key} className="p-3 rounded-lg border text-xs space-y-1">
												<p className="font-medium leading-snug">{p.label}</p>
												<p className="text-lg font-bold font-mono">
													{p.score}/{p.maxScore}
												</p>
												<p className="text-[11px] text-muted-foreground">{p.detail}</p>
											</div>
										))}
									</div>
								</>
							)}
						</CardContent>
					</Card>

					<Card>
						<CardHeader className="flex flex-row items-center justify-between pb-3">
							<div>
								<CardTitle className="text-base">
									SA 210 Letters, Independence &amp; Risk Assessments
								</CardTitle>
								<CardDescription className="text-xs">
									ISQM 1 / SQC 1 client acceptance records with deterministic risk scoring
								</CardDescription>
							</div>
							<Button size="sm" className="gap-1.5" onClick={() => setQualityOpen(true)}>
								<Plus className="h-3.5 w-3.5" /> New Quality Record
							</Button>
						</CardHeader>
						<CardContent>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Client</TableHead>
										<TableHead>Record Type</TableHead>
										<TableHead>Risk</TableHead>
										<TableHead>EQCR</TableHead>
										<TableHead>Status</TableHead>
										<TableHead>Action</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{qualityRecords.length === 0 ? (
										<TableRow>
											<TableCell colSpan={6} className="text-center text-xs text-muted-foreground py-8">
												No SA 210 or ISQM 1 records yet.
											</TableCell>
										</TableRow>
									) : (
										qualityRecords.map((r) => (
											<TableRow key={r.id}>
												<TableCell className="text-xs font-medium">
													{r.clientName}
													<span className="block text-[10px] text-muted-foreground font-mono">
														{r.maskedClientPan || r.financialYear}
													</span>
												</TableCell>
												<TableCell className="text-xs">
													{r.recordType.replace(/_/g, " ")}
												</TableCell>
												<TableCell>
													<Badge variant={r.riskRating === "HIGH" || r.riskRating === "PROHIBITED" ? "destructive" : "outline"} className="text-[10px]">
														{r.riskRating} ({r.riskScore})
													</Badge>
												</TableCell>
												<TableCell className="text-xs">
													{r.eqcrTriggered ? "Required" : "—"}
												</TableCell>
												<TableCell>
													<Badge variant={r.status === "EXECUTED" ? "default" : "secondary"} className="text-[10px]">
														{r.status}
													</Badge>
												</TableCell>
												<TableCell>
													{r.status !== "EXECUTED" && (
														<Button
															size="sm"
															variant="outline"
															className="h-7 text-xs"
															onClick={() => executeQualityMutation.mutate(r.id)}
														>
															Mark Executed
														</Button>
													)}
												</TableCell>
											</TableRow>
										))
									)}
								</TableBody>
							</Table>
						</CardContent>
					</Card>
				</TabsContent>

				{/* 2. FIRM TEAM & RBAC */}
				<TabsContent value="team" className="mt-4">
					<Card>
						<CardHeader className="flex flex-row items-center justify-between pb-3">
							<div>
								<CardTitle className="text-base">Firm Team &amp; Multi-Seat RBAC</CardTitle>
								<CardDescription className="text-xs">
									Assign partners, managers, seniors, article clerks, and external EQCR reviewers
								</CardDescription>
							</div>
							<Button size="sm" className="gap-1.5" onClick={() => setMemberOpen(true)}>
								<Plus className="h-3.5 w-3.5" /> Add Team Member
							</Button>
						</CardHeader>
						<CardContent>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Member</TableHead>
										<TableHead>Role</TableHead>
										<TableHead>Department</TableHead>
										<TableHead className="text-right">Rate (₹/hr)</TableHead>
										<TableHead className="text-center">Approve / Sign</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{members.length === 0 ? (
										<TableRow>
											<TableCell colSpan={5} className="text-center text-xs text-muted-foreground py-8">
												No firm team members added yet.
											</TableCell>
										</TableRow>
									) : (
										members.map((m) => (
											<TableRow key={m.id}>
												<TableCell className="text-xs">
													<p className="font-medium">{m.fullName}</p>
													<p className="text-[11px] text-muted-foreground">{m.email}</p>
												</TableCell>
												<TableCell>
													<Badge variant="outline" className="text-[10px]">
														{m.seatRole.replace(/_/g, " ")}
													</Badge>
												</TableCell>
												<TableCell className="text-xs">{m.department.replace(/_/g, " ")}</TableCell>
												<TableCell className="text-right font-mono text-xs">
													₹{Number(m.hourlyBillingRateInr).toLocaleString("en-IN")}
												</TableCell>
												<TableCell className="text-center text-xs">
													{m.canApproveFilings ? "Approve ✓" : "—"} /{" "}
													{m.canSignCertificates ? "UDIN ✓" : "—"}
												</TableCell>
											</TableRow>
										))
									)}
								</TableBody>
							</Table>
						</CardContent>
					</Card>
				</TabsContent>

				{/* 3. MAKER-CHECKER & EQCR */}
				<TabsContent value="signoffs" className="mt-4">
					<Card>
						<CardHeader className="flex flex-row items-center justify-between pb-3">
							<div>
								<CardTitle className="text-base">Maker-Checker &amp; EQCR Sign-Offs</CardTitle>
								<CardDescription className="text-xs">
									Preparer → Reviewer → EQCR (if required) → Engagement Partner approval with SHA-256 seal
								</CardDescription>
							</div>
							<Button size="sm" className="gap-1.5" onClick={() => setSignoffOpen(true)}>
								<Plus className="h-3.5 w-3.5" /> New Sign-Off
							</Button>
						</CardHeader>
						<CardContent>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Engagement</TableHead>
										<TableHead>Status</TableHead>
										<TableHead>EQCR</TableHead>
										<TableHead>Seal</TableHead>
										<TableHead>Advance</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{signoffs.length === 0 ? (
										<TableRow>
											<TableCell colSpan={5} className="text-center text-xs text-muted-foreground py-8">
												No engagement sign-offs created yet.
											</TableCell>
										</TableRow>
									) : (
										signoffs.map((s) => (
											<TableRow key={s.id}>
												<TableCell className="text-xs">
													<p className="font-medium">{s.clientName}</p>
													<p className="text-[11px] text-muted-foreground">
														{s.engagementType.replace(/_/g, " ")} • {s.assessmentOrFy}
													</p>
												</TableCell>
												<TableCell>
													<Badge
														variant={s.status === "PARTNER_APPROVED" ? "default" : "secondary"}
														className="text-[10px]"
													>
														{s.status.replace(/_/g, " ")}
													</Badge>
												</TableCell>
												<TableCell className="text-xs">
													{s.eqcrRequired
														? s.eqcrCompletedAt
															? "Done ✓"
															: "Pending"
														: "N/A"}
												</TableCell>
												<TableCell className="font-mono text-[10px] text-muted-foreground">
													{s.signoffHash ? `${s.signoffHash.slice(0, 10)}…` : "—"}
												</TableCell>
												<TableCell className="space-x-1">
													{s.status === "DRAFT" && (
														<Button
															size="sm"
															variant="outline"
															className="h-7 text-[11px]"
															onClick={() =>
																advanceSignoffMutation.mutate({
																	id: s.id,
																	targetAction: "PREPARE",
																	actorRole: "SENIOR",
																})
															}
														>
															Mark Prepared
														</Button>
													)}
													{s.status === "PREPARED" && (
														<Button
															size="sm"
															variant="outline"
															className="h-7 text-[11px]"
															onClick={() =>
																advanceSignoffMutation.mutate({
																	id: s.id,
																	targetAction: "REVIEW",
																	actorRole: "MANAGER",
																})
															}
														>
															Review
														</Button>
													)}
													{s.status === "EQCR_PENDING" && (
														<Button
															size="sm"
															variant="outline"
															className="h-7 text-[11px]"
															onClick={() =>
																advanceSignoffMutation.mutate({
																	id: s.id,
																	targetAction: "COMPLETE_EQCR",
																	actorRole: "EXTERNAL_REVIEWER",
																})
															}
														>
															Complete EQCR
														</Button>
													)}
													{s.status === "REVIEWED" && (
														<Button
															size="sm"
															className="h-7 text-[11px]"
															onClick={() =>
																advanceSignoffMutation.mutate({
																	id: s.id,
																	targetAction: "PARTNER_APPROVE",
																	actorRole: "ENGAGEMENT_PARTNER",
																})
															}
														>
															Partner Approve
														</Button>
													)}
												</TableCell>
											</TableRow>
										))
									)}
								</TableBody>
							</Table>
						</CardContent>
					</Card>
				</TabsContent>

				{/* 4. UDIN REGISTER */}
				<TabsContent value="udin" className="mt-4">
					<Card>
						<CardHeader className="flex flex-row items-center justify-between pb-3">
							<div>
								<CardTitle className="text-base">Centralized ICAI UDIN Register</CardTitle>
								<CardDescription className="text-xs">
									Tracks 15-day generation SLA &amp; 60-day revocation window for all attested reports
								</CardDescription>
							</div>
							<Button size="sm" className="gap-1.5" onClick={() => setUdinOpen(true)}>
								<Plus className="h-3.5 w-3.5" /> Register UDIN
							</Button>
						</CardHeader>
						<CardContent>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>UDIN</TableHead>
										<TableHead>Client &amp; Category</TableHead>
										<TableHead>15-Day SLA</TableHead>
										<TableHead>Revocation Window</TableHead>
										<TableHead>Status</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{udins.length === 0 ? (
										<TableRow>
											<TableCell colSpan={5} className="text-center text-xs text-muted-foreground py-8">
												No UDIN entries recorded yet.
											</TableCell>
										</TableRow>
									) : (
										udins.map((u) => (
											<TableRow key={u.id}>
												<TableCell className="font-mono text-xs font-semibold">
													{u.udin}
												</TableCell>
												<TableCell className="text-xs">
													<p className="font-medium">{u.clientName}</p>
													<p className="text-[11px] text-muted-foreground">
														{u.documentCategory.replace(/_/g, " ")} • FY {u.financialYear}
													</p>
												</TableCell>
												<TableCell>
													{u.lateGenerationFlag ? (
														<Badge variant="destructive" className="text-[10px] gap-1">
															<AlertTriangle className="h-3 w-3" /> Late ({u.generationLagDays}d)
														</Badge>
													) : (
														<Badge variant="outline" className="text-[10px] text-emerald-600 gap-1">
															<CheckCircle2 className="h-3 w-3" /> On Time ({u.generationLagDays}d)
														</Badge>
													)}
												</TableCell>
												<TableCell className="text-xs">
													{u.verificationStatus === "REVOKED"
														? "Revoked"
														: u.canRevoke
															? `${u.daysLeftToRevoke}d left`
															: "Locked (>60d)"}
												</TableCell>
												<TableCell className="flex items-center gap-2">
													<Badge variant="secondary" className="text-[10px]">
														{u.verificationStatus}
													</Badge>
													{u.canRevoke && (
														<Button
															size="sm"
															variant="ghost"
															className="h-6 text-[10px] text-destructive"
															onClick={() => revokeUdinMutation.mutate(u.id)}
														>
															Revoke
														</Button>
													)}
												</TableCell>
											</TableRow>
										))
									)}
								</TableBody>
							</Table>
						</CardContent>
					</Card>
				</TabsContent>

				{/* 5. WORKING PAPERS VAULT & WIP BILLING */}
				<TabsContent value="vault_wip" className="mt-4 space-y-4">
					<Card>
						<CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3">
							<div>
								<CardTitle className="text-base">
									Indexed Working Papers Vault (8-Year WORM)
								</CardTitle>
								<CardDescription className="text-xs">
									SHA-256 integrity checksums and immutable Companies Act § 128 / SQC 1 archival
								</CardDescription>
							</div>
							<div className="flex items-center gap-2">
								<Select value={wpFolderFilter} onValueChange={setWpFolderFilter}>
									<SelectTrigger className="w-[170px] h-8 text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="ALL">All Folders</SelectItem>
										{FOLDER_OPTIONS.map((f) => (
											<SelectItem key={f} value={f}>
												{f.replace(/_/g, " ")}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<Button size="sm" className="h-8 gap-1.5" onClick={() => setWpOpen(true)}>
									<Plus className="h-3.5 w-3.5" /> Add Paper
								</Button>
							</div>
						</CardHeader>
						<CardContent>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Index</TableHead>
										<TableHead>Document</TableHead>
										<TableHead>SHA-256</TableHead>
										<TableHead>Retain Until</TableHead>
										<TableHead>Lock</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{workpapers.length === 0 ? (
										<TableRow>
											<TableCell colSpan={5} className="text-center text-xs text-muted-foreground py-8">
												No working papers indexed in this folder.
											</TableCell>
										</TableRow>
									) : (
										workpapers.map((w) => (
											<TableRow key={w.id}>
												<TableCell className="font-mono text-xs font-semibold">
													{w.indexCode}
												</TableCell>
												<TableCell className="text-xs">
													<p className="font-medium flex items-center gap-1">
														<FileText className="h-3.5 w-3.5 text-muted-foreground" />
														{w.title}
													</p>
													<p className="text-[11px] text-muted-foreground">
														{w.clientName} • {w.folderSection.replace(/_/g, " ")}
													</p>
												</TableCell>
												<TableCell className="font-mono text-[10px] text-muted-foreground">
													{w.sha256Checksum.slice(0, 12)}…
												</TableCell>
												<TableCell className="font-mono text-xs">{w.retentionUntil}</TableCell>
												<TableCell>
													{w.wormLocked ? (
														<Badge className="text-[10px] gap-1 bg-emerald-600">
															<Lock className="h-3 w-3" /> WORM Locked
														</Badge>
													) : (
														<Button
															size="sm"
															variant="outline"
															className="h-7 text-[11px] gap-1"
															onClick={() => lockWormMutation.mutate(w.id)}
														>
															<Lock className="h-3 w-3" /> Lock 8-Yr
														</Button>
													)}
												</TableCell>
											</TableRow>
										))
									)}
								</TableBody>
							</Table>
						</CardContent>
					</Card>

					<Card>
						<CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3">
							<div>
								<CardTitle className="text-base flex items-center gap-2">
									<Clock className="h-4 w-4" /> Time, WIP &amp; Engagement Billing (SAC 998221)
								</CardTitle>
								<CardDescription className="text-xs">
									Realization {wipSummary.realizationPercent}% • Unbilled WIP ₹
									{wipSummary.wipAmountInr.toLocaleString("en-IN")} (+18% GST = ₹
									{wipSummary.wipTotalWithGstInr.toLocaleString("en-IN")})
								</CardDescription>
							</div>
							<div className="flex items-center gap-2">
								{wipIds.length > 0 && (
									<>
										<Input
											value={invoiceNo}
											onChange={(e) => setInvoiceNo(e.target.value)}
											className="h-8 w-36 text-xs font-mono"
											placeholder="INV-2026-001"
										/>
										<Button
											size="sm"
											variant="secondary"
											className="h-8 text-xs"
											onClick={() => billWipMutation.mutate(wipIds)}
										>
											Bill WIP ({wipIds.length})
										</Button>
									</>
								)}
								<Button size="sm" className="h-8 gap-1.5" onClick={() => setTimeOpen(true)}>
									<Plus className="h-3.5 w-3.5" /> Log Time
								</Button>
							</div>
						</CardHeader>
						<CardContent>
							<div className="grid grid-cols-3 gap-3 mb-4 text-xs">
								<div className="p-3 rounded border">
									<p className="text-muted-foreground">Billable Hours</p>
									<p className="text-lg font-bold font-mono">{wipSummary.billableHours}h</p>
								</div>
								<div className="p-3 rounded border">
									<p className="text-muted-foreground">Unbilled WIP</p>
									<p className="text-lg font-bold font-mono text-amber-600">
										₹{wipSummary.wipAmountInr.toLocaleString("en-IN")}
									</p>
								</div>
								<div className="p-3 rounded border">
									<p className="text-muted-foreground">Billed Total</p>
									<p className="text-lg font-bold font-mono text-emerald-600">
										₹{wipSummary.billedAmountInr.toLocaleString("en-IN")}
									</p>
								</div>
							</div>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Date</TableHead>
										<TableHead>Client &amp; Category</TableHead>
										<TableHead>Member</TableHead>
										<TableHead className="text-right">Mins</TableHead>
										<TableHead className="text-right">Amount</TableHead>
										<TableHead>Status</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{timeEntries.length === 0 ? (
										<TableRow>
											<TableCell colSpan={6} className="text-center text-xs text-muted-foreground py-6">
												No time entries logged yet.
											</TableCell>
										</TableRow>
									) : (
										timeEntries.map((t) => (
											<TableRow key={t.id}>
												<TableCell className="font-mono text-xs">{t.workDate}</TableCell>
												<TableCell className="text-xs">
													<p className="font-medium">{t.clientName}</p>
													<p className="text-[11px] text-muted-foreground">
														{t.workCategory.replace(/_/g, " ")}
													</p>
												</TableCell>
												<TableCell className="text-xs">{t.memberName}</TableCell>
												<TableCell className="text-right font-mono text-xs">
													{t.durationMinutes}
												</TableCell>
												<TableCell className="text-right font-mono text-xs">
													₹{Number(t.billableAmountInr).toLocaleString("en-IN")}
												</TableCell>
												<TableCell>
													<Badge
														variant={t.billedStatus === "BILLED" ? "default" : "outline"}
														className="text-[10px]"
													>
														{t.billedStatus}
														{t.invoiceNumber ? ` (${t.invoiceNumber})` : ""}
													</Badge>
												</TableCell>
											</TableRow>
										))
									)}
								</TableBody>
							</Table>
						</CardContent>
					</Card>
				</TabsContent>
			</Tabs>

			{/* Dialogs */}
			<Dialog open={memberOpen} onOpenChange={setMemberOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader><DialogTitle>Add Firm Team Member</DialogTitle></DialogHeader>
					<div className="space-y-3 py-2 text-xs">
						<div><Label>Full Name</Label><Input value={memberForm.fullName} onChange={(e) => setMemberForm({ ...memberForm, fullName: e.target.value })} className="h-8 mt-1" /></div>
						<div><Label>Email</Label><Input type="email" value={memberForm.email} onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })} className="h-8 mt-1" /></div>
						<div className="grid grid-cols-2 gap-2">
							<div>
								<Label>Seat Role</Label>
								<Select value={memberForm.seatRole} onValueChange={(v) => setMemberForm({ ...memberForm, seatRole: v as FirmSeatRoleKey })}>
									<SelectTrigger className="h-8 mt-1 text-xs"><SelectValue /></SelectTrigger>
									<SelectContent>
										{(Object.keys(FIRM_SEAT_CAPABILITIES) as FirmSeatRoleKey[]).map((k) => (
											<SelectItem key={k} value={k}>{FIRM_SEAT_CAPABILITIES[k].label}</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div>
								<Label>Hourly Rate (₹)</Label>
								<Input type="number" value={memberForm.hourlyBillingRateInr} onChange={(e) => setMemberForm({ ...memberForm, hourlyBillingRateInr: Number(e.target.value) })} className="h-8 mt-1" />
							</div>
						</div>
						<Button className="w-full" disabled={!memberForm.fullName || !memberForm.email || addMemberMutation.isPending} onClick={() => addMemberMutation.mutate()}>Save Member</Button>
					</div>
				</DialogContent>
			</Dialog>

			<Dialog open={signoffOpen} onOpenChange={setSignoffOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader><DialogTitle>New Engagement Sign-Off</DialogTitle></DialogHeader>
					<div className="space-y-3 py-2 text-xs">
						<div><Label>Client Name</Label><Input value={signoffForm.clientName} onChange={(e) => setSignoffForm({ ...signoffForm, clientName: e.target.value })} className="h-8 mt-1" /></div>
						<div className="grid grid-cols-2 gap-2">
							<div>
								<Label>Engagement Type</Label>
								<Select value={signoffForm.engagementType} onValueChange={(v) => setSignoffForm({ ...signoffForm, engagementType: v })}>
									<SelectTrigger className="h-8 mt-1 text-xs"><SelectValue /></SelectTrigger>
									<SelectContent>
										{["ITR_FILING", "TAX_AUDIT_3CD", "FORM_15CB", "GST_ANNUAL_9C", "STATUTORY_AUDIT", "NOTICE_DEFENSE"].map((t) => (
											<SelectItem key={t} value={t}>{t.replace(/_/g, " ")}</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div><Label>AY / FY</Label><Input value={signoffForm.assessmentOrFy} onChange={(e) => setSignoffForm({ ...signoffForm, assessmentOrFy: e.target.value })} className="h-8 mt-1" /></div>
						</div>
						<div className="flex items-center gap-2 pt-1">
							<Checkbox checked={signoffForm.eqcrRequired} onCheckedChange={(v) => setSignoffForm({ ...signoffForm, eqcrRequired: v === true })} id="eqcr-req" />
							<Label htmlFor="eqcr-req" className="cursor-pointer font-normal">Require independent EQCR sign-off (ISQM 1 / Listed / High Risk)</Label>
						</div>
						<Button className="w-full" disabled={!signoffForm.clientName || addSignoffMutation.isPending} onClick={() => addSignoffMutation.mutate()}>Create Sign-Off</Button>
					</div>
				</DialogContent>
			</Dialog>

			<Dialog open={udinOpen} onOpenChange={setUdinOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader><DialogTitle>Register ICAI UDIN</DialogTitle></DialogHeader>
					<div className="space-y-3 py-2 text-xs">
						<div className="grid grid-cols-2 gap-2">
							<div><Label>18-Char UDIN</Label><Input value={udinForm.udin} maxLength={18} onChange={(e) => setUdinForm({ ...udinForm, udin: e.target.value.toUpperCase() })} placeholder="26123456ABCDE12345" className="h-8 mt-1 font-mono" /></div>
							<div><Label>ICAI M.No (6 digits)</Label><Input value={udinForm.icaiMembershipNumber} maxLength={6} onChange={(e) => setUdinForm({ ...udinForm, icaiMembershipNumber: e.target.value })} className="h-8 mt-1 font-mono" /></div>
						</div>
						<div><Label>Client Name</Label><Input value={udinForm.clientName} onChange={(e) => setUdinForm({ ...udinForm, clientName: e.target.value })} className="h-8 mt-1" /></div>
						<div><Label>Document Description</Label><Input value={udinForm.documentDescription} onChange={(e) => setUdinForm({ ...udinForm, documentDescription: e.target.value })} className="h-8 mt-1" /></div>
						<div className="grid grid-cols-2 gap-2">
							<div><Label>Document Date</Label><Input type="date" value={udinForm.documentDate} onChange={(e) => setUdinForm({ ...udinForm, documentDate: e.target.value })} className="h-8 mt-1" /></div>
							<div><Label>UDIN Generated Date</Label><Input type="date" value={udinForm.udinGeneratedDate} onChange={(e) => setUdinForm({ ...udinForm, udinGeneratedDate: e.target.value })} className="h-8 mt-1" /></div>
						</div>
						<Button className="w-full" disabled={udinForm.udin.length !== 18 || !udinForm.clientName || registerUdinMutation.isPending} onClick={() => registerUdinMutation.mutate()}>Register UDIN</Button>
					</div>
				</DialogContent>
			</Dialog>

			<Dialog open={qualityOpen} onOpenChange={setQualityOpen}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader><DialogTitle>New ISQM 1 / SA 210 Quality Record</DialogTitle></DialogHeader>
					<div className="space-y-3 py-2 text-xs">
						<div className="grid grid-cols-2 gap-2">
							<div>
								<Label>Record Type</Label>
								<Select value={qualityForm.recordType} onValueChange={(v) => setQualityForm({ ...qualityForm, recordType: v })}>
									<SelectTrigger className="h-8 mt-1 text-xs"><SelectValue /></SelectTrigger>
									<SelectContent>
										<SelectItem value="ENGAGEMENT_LETTER_SA210">SA 210 Engagement Letter</SelectItem>
										<SelectItem value="INDEPENDENCE_DECLARATION">Independence Declaration</SelectItem>
										<SelectItem value="CLIENT_ACCEPTANCE_SQC1">SQC 1 Client Acceptance</SelectItem>
										<SelectItem value="ISQM1_RISK_ASSESSMENT">ISQM 1 Risk Assessment</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div><Label>Client Name</Label><Input value={qualityForm.clientName} onChange={(e) => setQualityForm({ ...qualityForm, clientName: e.target.value })} className="h-8 mt-1" /></div>
						</div>
						<div className="grid grid-cols-2 gap-2 p-2.5 rounded border bg-muted/30">
							<label className="flex items-center gap-2"><Checkbox checked={qualityForm.isListedEntity} onCheckedChange={(v) => setQualityForm({ ...qualityForm, isListedEntity: v === true })} /> Listed Entity (+30)</label>
							<label className="flex items-center gap-2"><Checkbox checked={qualityForm.hasCrossBorderFema} onCheckedChange={(v) => setQualityForm({ ...qualityForm, hasCrossBorderFema: v === true })} /> Cross-Border FEMA (+20)</label>
							<label className="flex items-center gap-2"><Checkbox checked={qualityForm.hasPriorTaxLitigation} onCheckedChange={(v) => setQualityForm({ ...qualityForm, hasPriorTaxLitigation: v === true })} /> Prior Litigation (+20)</label>
							<label className="flex items-center gap-2"><Checkbox checked={qualityForm.kycAndPanVerified} onCheckedChange={(v) => setQualityForm({ ...qualityForm, kycAndPanVerified: v === true })} /> KYC &amp; PAN Verified</label>
						</div>
						<div className="flex items-center justify-between p-2.5 rounded border">
							<span>Live Risk Score: <strong className="font-mono">{liveRiskPreview.riskScore}/100 ({liveRiskPreview.riskRating})</strong></span>
							<Badge variant={liveRiskPreview.eqcrTriggered ? "destructive" : "outline"} className="text-[10px]">
								{liveRiskPreview.eqcrTriggered ? "EQCR Mandatory" : "Standard Review"}
							</Badge>
						</div>
						<Button className="w-full" disabled={!qualityForm.clientName || createQualityMutation.isPending} onClick={() => createQualityMutation.mutate()}>Save Quality Record</Button>
					</div>
				</DialogContent>
			</Dialog>

			<Dialog open={wpOpen} onOpenChange={setWpOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader><DialogTitle>Index Working Paper</DialogTitle></DialogHeader>
					<div className="space-y-3 py-2 text-xs">
						<div className="grid grid-cols-2 gap-2">
							<div><Label>Index Code</Label><Input value={wpForm.indexCode} onChange={(e) => setWpForm({ ...wpForm, indexCode: e.target.value })} placeholder="WP-B1" className="h-8 mt-1 font-mono" /></div>
							<div><Label>Financial Year</Label><Input value={wpForm.financialYear} onChange={(e) => setWpForm({ ...wpForm, financialYear: e.target.value })} className="h-8 mt-1" /></div>
						</div>
						<div><Label>Client Name</Label><Input value={wpForm.clientName} onChange={(e) => setWpForm({ ...wpForm, clientName: e.target.value })} className="h-8 mt-1" /></div>
						<div><Label>Title</Label><Input value={wpForm.title} onChange={(e) => setWpForm({ ...wpForm, title: e.target.value })} placeholder="Trial Balance Sign-Off" className="h-8 mt-1" /></div>
						<div className="grid grid-cols-2 gap-2">
							<div>
								<Label>Folder</Label>
								<Select value={wpForm.folderSection} onValueChange={(v) => setWpForm({ ...wpForm, folderSection: v })}>
									<SelectTrigger className="h-8 mt-1 text-xs"><SelectValue /></SelectTrigger>
									<SelectContent>
										{FOLDER_OPTIONS.map((f) => (
											<SelectItem key={f} value={f}>{f.replace(/_/g, " ")}</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div><Label>File Name</Label><Input value={wpForm.fileName} onChange={(e) => setWpForm({ ...wpForm, fileName: e.target.value })} placeholder="tb_fy27.pdf" className="h-8 mt-1" /></div>
						</div>
						<Button className="w-full" disabled={!wpForm.clientName || !wpForm.title || !wpForm.fileName || addWpMutation.isPending} onClick={() => addWpMutation.mutate()}>Index Paper</Button>
					</div>
				</DialogContent>
			</Dialog>

			<Dialog open={timeOpen} onOpenChange={setTimeOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader><DialogTitle>Log Engagement Time</DialogTitle></DialogHeader>
					<div className="space-y-3 py-2 text-xs">
						<div><Label>Client Name</Label><Input value={timeForm.clientName} onChange={(e) => setTimeForm({ ...timeForm, clientName: e.target.value })} className="h-8 mt-1" /></div>
						<div className="grid grid-cols-2 gap-2">
							<div><Label>Duration (mins)</Label><Input type="number" value={timeForm.durationMinutes} onChange={(e) => setTimeForm({ ...timeForm, durationMinutes: Number(e.target.value) })} className="h-8 mt-1" /></div>
							<div><Label>Rate (₹/hr)</Label><Input type="number" value={timeForm.hourlyRateInr} onChange={(e) => setTimeForm({ ...timeForm, hourlyRateInr: Number(e.target.value) })} className="h-8 mt-1" /></div>
						</div>
						<div className="grid grid-cols-2 gap-2">
							<div><Label>Date</Label><Input type="date" value={timeForm.workDate} onChange={(e) => setTimeForm({ ...timeForm, workDate: e.target.value })} className="h-8 mt-1" /></div>
							<div>
								<Label>Category</Label>
								<Select value={timeForm.workCategory} onValueChange={(v) => setTimeForm({ ...timeForm, workCategory: v })}>
									<SelectTrigger className="h-8 mt-1 text-xs"><SelectValue /></SelectTrigger>
									<SelectContent>
										{["TAX_PREP", "REVIEW", "AUDIT_FIELDWORK", "ADVISORY", "NOTICE_LITIGATION", "COMPLIANCE_FILING"].map((c) => (
											<SelectItem key={c} value={c}>{c.replace(/_/g, " ")}</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</div>
						<Button className="w-full" disabled={!timeForm.clientName || logTimeMutation.isPending} onClick={() => logTimeMutation.mutate()}>Log Entry</Button>
					</div>
				</DialogContent>
			</Dialog>
		</div>
	);
}
