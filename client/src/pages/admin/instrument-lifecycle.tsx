import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@/components/ui/tabs";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
	ShieldCheck,
	AlertTriangle,
	RefreshCw,
	CheckCircle,
	XCircle,
	ArrowRightLeft,
	History,
	Scale,
	Inbox,
	Play,
	Plus,
} from "lucide-react";

interface LifecycleSummary {
	pendingGovernance: number;
	approvedGovernance: number;
	rejectedGovernance: number;
	quarantinedActions: number;
	openIborBreaks: number;
	outboxPending: number;
	outboxFailedOrQuarantined: number;
	outboxCompleted: number;
	totalRenames: number;
	totalIsinChanges: number;
	totalLifecycleEvents: number;
}

interface GovernanceItem {
	id: string;
	event_type: string;
	isin: string | null;
	symbol: string | null;
	instrument_name: string | null;
	primary_source: string;
	secondary_source: string | null;
	payload: Record<string, unknown> | string;
	status: string;
	maker_id: string;
	checker_id: string | null;
	decision_notes: string | null;
	created_at: string;
	decided_at: string | null;
}

interface QuarantineItem {
	id: number;
	symbol: string;
	isin: string | null;
	action_type: string;
	ex_date: string;
	record_date: string | null;
	purpose: string | null;
	reason: string;
	source: string;
	status: string;
	created_at: string;
}

interface OutboxItem {
	id: string;
	event_type: string;
	instrument_uid: string | null;
	isin: string | null;
	symbol: string | null;
	status: string;
	attempts: number;
	last_error: string | null;
	created_at: string;
	processed_at: string | null;
}

interface IborBreakItem {
	id: string;
	user_id: string | null;
	portfolio_id: string | null;
	isin: string | null;
	symbol: string | null;
	break_type: string;
	external_source: string;
	internal_quantity: string;
	external_quantity: string;
	delta_quantity?: string;
	implied_ratio?: string | null;
	status: string;
	detected_at?: string;
	created_at?: string;
}

interface RenameLogItem {
	id: number | string;
	isin: string;
	old_symbol: string | null;
	new_symbol: string;
	old_name: string;
	new_name: string;
	exchange: string | null;
	effective_date: string | null;
	source: string | null;
	detected_at: string;
}

interface IsinChangeItem {
	id: number | string;
	instrumentName?: string;
	instrument_name?: string;
	oldIsin?: string;
	old_isin?: string;
	newIsin?: string;
	new_isin?: string;
	changeReason?: string;
	change_reason?: string;
	source?: string;
	detectedAt?: string;
	detected_at?: string;
}

interface LifecycleEventItem {
	id: number | string;
	instrumentId?: string;
	instrumentName?: string;
	isin?: string | null;
	fromStage?: string;
	toStage?: string;
	transitionType?: string;
	detectedBy?: string;
	exchangeSymbol?: string | null;
	picksExpired?: number;
	notes?: string | null;
	createdAt?: string;
}

export default function AdminInstrumentLifecyclePage() {
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const [activeTab, setActiveTab] = useState("governance");
	const [govStatusFilter, setGovStatusFilter] = useState("pending_checker");
	const [quarantineStatusFilter, setQuarantineStatusFilter] = useState("quarantined");
	const [outboxStatusFilter, setOutboxStatusFilter] = useState("all");
	const [reconStatusFilter, setReconStatusFilter] = useState("open");

	const [sweepRunning, setSweepRunning] = useState<string | null>(null);
	const [decisionNotesMap, setDecisionNotesMap] = useState<Record<string, string>>({});
	const [showProposeModal, setShowProposeModal] = useState(false);

	// Propose governance action state
	const [propEventType, setPropEventType] = useState("DELISTING");
	const [propIsin, setPropIsin] = useState("");
	const [propSymbol, setPropSymbol] = useState("");
	const [propName, setPropName] = useState("");
	const [propNewSymbol, setPropNewSymbol] = useState("");
	const [propNewIsin, setPropNewIsin] = useState("");
	const [propActionType, setPropActionType] = useState("SPLIT");
	const [propExDate, setPropExDate] = useState("");
	const [propRatio, setPropRatio] = useState("");
	const [submittingProposal, setSubmittingProposal] = useState(false);

	// Corporate rename form state
	const [renameIsin, setRenameIsin] = useState("");
	const [renameOldSymbol, setRenameOldSymbol] = useState("");
	const [renameNewSymbol, setRenameNewSymbol] = useState("");
	const [renameOldName, setRenameOldName] = useState("");
	const [renameNewName, setRenameNewName] = useState("");
	const [renameEffectiveDate, setRenameEffectiveDate] = useState("");
	const [renameReason, setRenameReason] = useState("");
	const [submittingRename, setSubmittingRename] = useState(false);

	// Manual stage override form state
	const [overrideId, setOverrideId] = useState("");
	const [overrideStage, setOverrideStage] = useState("suspended");
	const [overrideNotes, setOverrideNotes] = useState("");
	const [submittingOverride, setSubmittingOverride] = useState(false);

	const { data: summaryRes, isLoading: summaryLoading } = useQuery<{
		success: boolean;
		data: LifecycleSummary;
	}>({
		queryKey: ["/api/admin/instruments/lifecycle/summary"],
	});
	const summary = summaryRes?.data;

	const { data: govRes, isLoading: govLoading } = useQuery<{
		success: boolean;
		data: GovernanceItem[];
		meta?: { total?: number };
	}>({
		queryKey: ["/api/admin/instruments/lifecycle/governance", govStatusFilter],
		queryFn: async () => {
			const qs = govStatusFilter === "all" ? "?limit=50" : `?status=${encodeURIComponent(govStatusFilter)}&limit=50`;
			const res = await fetch(`/api/admin/instruments/lifecycle/governance${qs}`, {
				credentials: "include",
			});
			return res.json();
		},
	});

	const { data: quarantineRes, isLoading: quarantineLoading } = useQuery<{
		success: boolean;
		data: QuarantineItem[];
	}>({
		queryKey: ["/api/admin/instruments/lifecycle/quarantine", quarantineStatusFilter],
		queryFn: async () => {
			const res = await fetch(
				`/api/admin/instruments/lifecycle/quarantine?status=${encodeURIComponent(quarantineStatusFilter)}&limit=50`,
				{ credentials: "include" },
			);
			return res.json();
		},
		enabled: activeTab === "quarantine",
	});

	const { data: outboxRes, isLoading: outboxLoading } = useQuery<{
		success: boolean;
		data: OutboxItem[];
	}>({
		queryKey: ["/api/admin/instruments/lifecycle/outbox", outboxStatusFilter],
		queryFn: async () => {
			const res = await fetch(
				`/api/admin/instruments/lifecycle/outbox?status=${encodeURIComponent(outboxStatusFilter)}&limit=50`,
				{ credentials: "include" },
			);
			return res.json();
		},
		enabled: activeTab === "quarantine",
	});

	const { data: reconRes, isLoading: reconLoading } = useQuery<{
		success: boolean;
		data: IborBreakItem[];
	}>({
		queryKey: ["/api/admin/instruments/lifecycle/reconciliation", reconStatusFilter],
		queryFn: async () => {
			const res = await fetch(
				`/api/admin/instruments/lifecycle/reconciliation?status=${encodeURIComponent(reconStatusFilter)}&limit=50`,
				{ credentials: "include" },
			);
			return res.json();
		},
		enabled: activeTab === "reconciliation",
	});

	const { data: renamesRes } = useQuery<{
		success: boolean;
		data: RenameLogItem[];
	}>({
		queryKey: ["/api/admin/instruments/lifecycle/renames"],
		enabled: activeTab === "renames",
	});

	const { data: isinChangesRes } = useQuery<{
		success: boolean;
		data: IsinChangeItem[];
	}>({
		queryKey: ["/api/admin/instruments/lifecycle/isin-changes"],
		enabled: activeTab === "renames",
	});

	const { data: eventsRes, isLoading: eventsLoading } = useQuery<{
		success: boolean;
		data: LifecycleEventItem[];
	}>({
		queryKey: ["/api/admin/instruments/lifecycle/events"],
		enabled: activeTab === "events",
	});

	const invalidateAllLifecycle = () => {
		queryClient.invalidateQueries({ queryKey: ["/api/admin/instruments/lifecycle/summary"] });
		queryClient.invalidateQueries({ queryKey: ["/api/admin/instruments/lifecycle/governance"] });
		queryClient.invalidateQueries({ queryKey: ["/api/admin/instruments/lifecycle/quarantine"] });
		queryClient.invalidateQueries({ queryKey: ["/api/admin/instruments/lifecycle/outbox"] });
		queryClient.invalidateQueries({ queryKey: ["/api/admin/instruments/lifecycle/reconciliation"] });
		queryClient.invalidateQueries({ queryKey: ["/api/admin/instruments/lifecycle/renames"] });
		queryClient.invalidateQueries({ queryKey: ["/api/admin/instruments/lifecycle/isin-changes"] });
		queryClient.invalidateQueries({ queryKey: ["/api/admin/instruments/lifecycle/events"] });
		queryClient.invalidateQueries({ queryKey: ["/api/admin/data-sufficiency/status"] });
	};

	const handleRunSweep = async (kind: "full" | "pre-ipo" | "listing") => {
		const endpoint =
			kind === "full"
				? "/api/admin/instruments/lifecycle/sweep"
				: kind === "pre-ipo"
					? "/api/admin/instruments/lifecycle/sweep/pre-ipo"
					: "/api/admin/instruments/lifecycle/sweep/listing";
		try {
			setSweepRunning(kind);
			const res = await apiRequest("POST", endpoint);
			const json = await res.json();
			if (json.success) {
				toast({
					title: "Lifecycle Sweep Completed",
					description:
						kind === "full"
							? `Promoted: ${json.data?.promoted ?? 0}, Listed: ${json.data?.listed ?? 0}, Renames: ${json.data?.nameChanges ?? 0}, ISINs: ${json.data?.isinChanges ?? 0}`
							: `Processed ${json.data?.promoted ?? json.data?.listed ?? 0} transition(s).`,
				});
				invalidateAllLifecycle();
			}
		} catch (err: any) {
			toast({
				title: "Lifecycle Sweep Failed",
				description: err?.message || "Failed to execute sweep.",
				variant: "destructive",
			});
		} finally {
			setSweepRunning(null);
		}
	};

	const handleGovernanceDecision = async (id: string, decision: "approved" | "rejected") => {
		try {
			const res = await apiRequest("POST", `/api/admin/instruments/lifecycle/governance/${id}/decision`, {
				decision,
				decisionNotes: decisionNotesMap[id] || undefined,
			});
			const json = await res.json();
			if (json.success) {
				toast({
					title: decision === "approved" ? "Proposal Approved & Executed" : "Proposal Rejected",
					description: json.data?.message || "Governance action updated.",
				});
				invalidateAllLifecycle();
			} else {
				toast({
					title: "Decision Blocked",
					description: json.error?.message || "Maker cannot approve their own proposal (Four-Eyes rule).",
					variant: "destructive",
				});
			}
		} catch (err: any) {
			toast({
				title: "Governance Decision Error",
				description: err?.message || "Maker-Checker enforcement blocked this decision.",
				variant: "destructive",
			});
		}
	};

	const handleSubmitProposal = async () => {
		try {
			setSubmittingProposal(true);
			const payload: Record<string, unknown> = {
				isin: propIsin.trim().toUpperCase() || undefined,
				symbol: propSymbol.trim().toUpperCase() || undefined,
				companyName: propName.trim() || undefined,
				instrumentName: propName.trim() || undefined,
			};
			if (propEventType === "RENAME") {
				payload.oldSymbol = propSymbol.trim().toUpperCase();
				payload.newSymbol = propNewSymbol.trim().toUpperCase();
				payload.oldName = propName.trim();
				payload.newName = propName.trim();
			} else if (propEventType === "ISIN_CHANGE") {
				payload.oldIsin = propIsin.trim().toUpperCase();
				payload.newIsin = propNewIsin.trim().toUpperCase();
				payload.sourceTable = "listed_stocks";
			} else if (propEventType === "CORP_ACTION_OVERRIDE") {
				payload.actionType = propActionType;
				payload.exDate = propExDate;
				payload.ratio = propRatio || undefined;
			}

			const res = await apiRequest("POST", "/api/admin/instruments/lifecycle/governance/propose", {
				eventType: propEventType,
				isin: propIsin.trim().toUpperCase() || null,
				symbol: propSymbol.trim().toUpperCase() || null,
				instrumentName: propName.trim() || null,
				primarySource: "admin_console_maker",
				payload,
			});
			const json = await res.json();
			if (json.success) {
				toast({
					title: "Proposal Queued for Checker Review",
					description: "A second admin (Checker) must approve this mutation before IBOR execution.",
				});
				setShowProposeModal(false);
				setPropIsin("");
				setPropSymbol("");
				setPropName("");
				setPropNewSymbol("");
				setPropNewIsin("");
				setPropRatio("");
				invalidateAllLifecycle();
			}
		} catch (err: any) {
			toast({
				title: "Proposal Submission Failed",
				description: err?.message || "Unable to submit governance proposal.",
				variant: "destructive",
			});
		} finally {
			setSubmittingProposal(false);
		}
	};

	const handleResolveQuarantine = async (id: number, action: "resolved" | "dismissed") => {
		try {
			const res = await apiRequest("POST", `/api/admin/instruments/lifecycle/quarantine/${id}/resolve`, {
				action,
				notes: `Marked ${action} via Lifecycle Governance Console`,
			});
			const json = await res.json();
			if (json.success) {
				toast({
					title: "Quarantine Updated",
					description: json.data?.message,
				});
				invalidateAllLifecycle();
			}
		} catch (err: any) {
			toast({
				title: "Quarantine Action Failed",
				description: err?.message || "Failed to update quarantine item.",
				variant: "destructive",
			});
		}
	};

	const handleRetryOutbox = async (id: string) => {
		try {
			const res = await apiRequest("POST", `/api/admin/instruments/lifecycle/outbox/${id}/retry`);
			const json = await res.json();
			if (json.success) {
				toast({
					title: "Outbox Event Retried",
					description: `Processed: ${json.data?.drainSummary?.processed ?? 0}, Succeeded: ${json.data?.drainSummary?.succeeded ?? 0}`,
				});
				invalidateAllLifecycle();
			}
		} catch (err: any) {
			toast({
				title: "Outbox Retry Failed",
				description: err?.message || "Unable to retry outbox cascade event.",
				variant: "destructive",
			});
		}
	};

	const handleRunIborRecon = async () => {
		try {
			setSweepRunning("recon");
			const res = await apiRequest("POST", "/api/admin/instruments/lifecycle/reconciliation/run");
			const json = await res.json();
			if (json.success) {
				toast({
					title: "IBOR Reconciliation Completed",
					description: `Compared ${json.data?.positionsCompared ?? 0} positions • Detected ${json.data?.breaksDetected ?? 0} break(s).`,
				});
				invalidateAllLifecycle();
			}
		} catch (err: any) {
			toast({
				title: "IBOR Reconciliation Failed",
				description: err?.message || "Failed to run reconciliation.",
				variant: "destructive",
			});
		} finally {
			setSweepRunning(null);
		}
	};

	const handleSubmitRename = async () => {
		if (!renameIsin.trim() || !renameNewSymbol.trim() || !renameOldName.trim() || !renameNewName.trim()) {
			toast({
				title: "Missing Required Fields",
				description: "ISIN, New Symbol, Old Name, and New Name are required.",
				variant: "destructive",
			});
			return;
		}
		try {
			setSubmittingRename(true);
			const res = await apiRequest("POST", "/api/admin/instruments/lifecycle/rename", {
				isin: renameIsin.trim().toUpperCase(),
				oldSymbol: renameOldSymbol.trim().toUpperCase() || undefined,
				newSymbol: renameNewSymbol.trim().toUpperCase(),
				oldName: renameOldName.trim(),
				newName: renameNewName.trim(),
				effectiveDate: renameEffectiveDate || undefined,
				reason: renameReason.trim() || "Admin corporate rename propagation",
			});
			const json = await res.json();
			if (json.success) {
				toast({
					title: "Corporate Rename Propagated",
					description: `${renameNewSymbol.toUpperCase()} (${renameIsin.toUpperCase()}) propagated across catalog, holdings, and caches.`,
				});
				setRenameIsin("");
				setRenameOldSymbol("");
				setRenameNewSymbol("");
				setRenameOldName("");
				setRenameNewName("");
				setRenameReason("");
				invalidateAllLifecycle();
			}
		} catch (err: any) {
			toast({
				title: "Rename Propagation Failed",
				description: err?.message || "Unable to apply corporate rename.",
				variant: "destructive",
			});
		} finally {
			setSubmittingRename(false);
		}
	};

	const handleSubmitOverride = async () => {
		if (!overrideId.trim()) {
			toast({
				title: "Missing Instrument Identifier",
				description: "Provide an Unlisted Company ID, Listed Stock Symbol, or 12-char ISIN.",
				variant: "destructive",
			});
			return;
		}
		try {
			setSubmittingOverride(true);
			const res = await apiRequest("POST", "/api/admin/instruments/lifecycle/override", {
				instrumentId: overrideId.trim(),
				toStage: overrideStage,
				notes: overrideNotes.trim() || "Manual admin lifecycle override",
			});
			const json = await res.json();
			if (json.success) {
				toast({
					title: "Lifecycle Override Applied",
					description: json.data?.message,
				});
				setOverrideId("");
				setOverrideNotes("");
				invalidateAllLifecycle();
			} else {
				toast({
					title: "Override Rejected",
					description: json.data?.message || json.error?.message || "Instrument not found.",
					variant: "destructive",
				});
			}
		} catch (err: any) {
			toast({
				title: "Lifecycle Override Failed",
				description: err?.message || "Unable to override instrument stage.",
				variant: "destructive",
			});
		} finally {
			setSubmittingOverride(false);
		}
	};

	return (
		<div className="space-y-6">
			{/* Header & Operational Sweeps */}
			<div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
				<div>
					<h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
						<ShieldCheck className="h-6 w-6 text-primary" />
						Instrument Lifecycle & IBOR Governance
					</h1>
					<p className="text-xs text-muted-foreground mt-1">
						Four-Eyes Maker-Checker approvals, corporate action quarantine, transactional outbox cascade, IBOR breaks, and catalog transitions
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button
						size="sm"
						variant="outline"
						onClick={() => setShowProposeModal(true)}
						className="text-xs"
					>
						<Plus className="h-3.5 w-3.5 mr-1.5" />
						New Proposal
					</Button>
					<Button
						size="sm"
						variant="outline"
						disabled={sweepRunning !== null}
						onClick={() => handleRunSweep("pre-ipo")}
						className="text-xs"
					>
						<Play className="h-3.5 w-3.5 mr-1.5" />
						{sweepRunning === "pre-ipo" ? "Running..." : "Pre-IPO Sweep"}
					</Button>
					<Button
						size="sm"
						variant="outline"
						disabled={sweepRunning !== null}
						onClick={() => handleRunSweep("listing")}
						className="text-xs"
					>
						<Play className="h-3.5 w-3.5 mr-1.5" />
						{sweepRunning === "listing" ? "Running..." : "Listing Sweep"}
					</Button>
					<Button
						size="sm"
						disabled={sweepRunning !== null}
						onClick={() => handleRunSweep("full")}
						className="text-xs"
					>
						<RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${sweepRunning === "full" ? "animate-spin" : ""}`} />
						{sweepRunning === "full" ? "Sweeping..." : "Run Full Sweep"}
					</Button>
				</div>
			</div>

			{/* Live Operational KPI Cards */}
			<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
				<Card className="border-l-4 border-l-amber-500">
					<CardHeader className="pb-2">
						<CardTitle className="text-xs font-medium text-muted-foreground">
							Pending Checker Approvals
						</CardTitle>
					</CardHeader>
					<CardContent>
						{summaryLoading ? (
							<Skeleton className="h-7 w-16" />
						) : (
							<div className="flex items-baseline justify-between">
								<span className="text-2xl font-bold text-foreground">
									{summary?.pendingGovernance ?? 0}
								</span>
								<span className="text-[11px] text-muted-foreground">
									{summary?.approvedGovernance ?? 0} approved • {summary?.rejectedGovernance ?? 0} rejected
								</span>
							</div>
						)}
					</CardContent>
				</Card>

				<Card className="border-l-4 border-l-red-500">
					<CardHeader className="pb-2">
						<CardTitle className="text-xs font-medium text-muted-foreground">
							Quarantined Corp Actions
						</CardTitle>
					</CardHeader>
					<CardContent>
						{summaryLoading ? (
							<Skeleton className="h-7 w-16" />
						) : (
							<div className="flex items-baseline justify-between">
								<span className="text-2xl font-bold text-foreground">
									{summary?.quarantinedActions ?? 0}
								</span>
								<span className="text-[11px] text-muted-foreground">
									Unparsed ratios / extreme factors
								</span>
							</div>
						)}
					</CardContent>
				</Card>

				<Card className="border-l-4 border-l-blue-500">
					<CardHeader className="pb-2">
						<CardTitle className="text-xs font-medium text-muted-foreground">
							Open IBOR Recon Breaks
						</CardTitle>
					</CardHeader>
					<CardContent>
						{summaryLoading ? (
							<Skeleton className="h-7 w-16" />
						) : (
							<div className="flex items-baseline justify-between">
								<span className="text-2xl font-bold text-foreground">
									{summary?.openIborBreaks ?? 0}
								</span>
								<span className="text-[11px] text-muted-foreground">
									DP / CAS vs internal lots
								</span>
							</div>
						)}
					</CardContent>
				</Card>

				<Card className="border-l-4 border-l-emerald-500">
					<CardHeader className="pb-2">
						<CardTitle className="text-xs font-medium text-muted-foreground">
							Outbox Cascade Health
						</CardTitle>
					</CardHeader>
					<CardContent>
						{summaryLoading ? (
							<Skeleton className="h-7 w-16" />
						) : (
							<div className="flex items-baseline justify-between">
								<span className="text-2xl font-bold text-foreground">
									{summary?.outboxFailedOrQuarantined ?? 0}
								</span>
								<span className="text-[11px] text-muted-foreground">
									DLQ • {summary?.outboxPending ?? 0} pending • {summary?.outboxCompleted ?? 0} done
								</span>
							</div>
						)}
					</CardContent>
				</Card>
			</div>

			{/* 5 Governance & Lifecycle Tabs */}
			<Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
				<TabsList className="flex flex-wrap h-auto gap-1">
					<TabsTrigger value="governance" className="text-xs">
						<ShieldCheck className="h-3.5 w-3.5 mr-1.5" />
						Maker-Checker Queue ({summary?.pendingGovernance ?? 0})
					</TabsTrigger>
					<TabsTrigger value="quarantine" className="text-xs">
						<Inbox className="h-3.5 w-3.5 mr-1.5" />
						CA Quarantine & Outbox ({(summary?.quarantinedActions ?? 0) + (summary?.outboxFailedOrQuarantined ?? 0)})
					</TabsTrigger>
					<TabsTrigger value="reconciliation" className="text-xs">
						<Scale className="h-3.5 w-3.5 mr-1.5" />
						IBOR Reconciliation ({summary?.openIborBreaks ?? 0})
					</TabsTrigger>
					<TabsTrigger value="renames" className="text-xs">
						<ArrowRightLeft className="h-3.5 w-3.5 mr-1.5" />
						Renames, ISINs & Overrides
					</TabsTrigger>
					<TabsTrigger value="events" className="text-xs">
						<History className="h-3.5 w-3.5 mr-1.5" />
						Audit Trail ({summary?.totalLifecycleEvents ?? 0})
					</TabsTrigger>
				</TabsList>

				{/* TAB 1: Maker-Checker Governance Queue */}
				<TabsContent value="governance">
					<Card>
						<CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
							<div>
								<CardTitle className="text-base">Four-Eyes Governance Queue</CardTitle>
								<CardDescription className="text-xs">
									Single-source delistings, ISIN migrations, mergers, and corporate action overrides require independent Checker sign-off (`Maker !== Checker`).
								</CardDescription>
							</div>
							<Select value={govStatusFilter} onValueChange={setGovStatusFilter}>
								<SelectTrigger className="w-44 h-8 text-xs">
									<SelectValue placeholder="Filter status" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="pending_checker">Pending Checker</SelectItem>
									<SelectItem value="approved">Approved</SelectItem>
									<SelectItem value="rejected">Rejected</SelectItem>
									<SelectItem value="all">All Proposals</SelectItem>
								</SelectContent>
							</Select>
						</CardHeader>
						<CardContent>
							{govLoading ? (
								<div className="space-y-2">
									<Skeleton className="h-16 w-full" />
									<Skeleton className="h-16 w-full" />
								</div>
							) : !govRes?.data?.length ? (
								<div className="p-8 text-center text-sm text-muted-foreground border border-dashed border-border rounded-lg">
									No governance proposals in `{govStatusFilter}` state.
								</div>
							) : (
								<div className="divide-y divide-border border border-border rounded-lg">
									{govRes.data.map((item) => (
										<div key={item.id} className="p-4 space-y-2 hover:bg-muted/20">
											<div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
												<div className="space-y-1">
													<div className="flex flex-wrap items-center gap-2">
														<Badge variant="outline" className="text-[10px] font-mono">
															{item.event_type}
														</Badge>
														{item.symbol && (
															<span className="font-mono font-semibold text-xs text-foreground">
																{item.symbol}
															</span>
														)}
														{item.isin && (
															<span className="font-mono text-xs text-muted-foreground">
																{item.isin}
															</span>
														)}
														<Badge
															variant="outline"
															className={`text-[10px] ${
																item.status === "approved"
																	? "text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
																	: item.status === "rejected"
																		? "text-red-600 dark:text-red-400 border-red-500/30 bg-red-500/10"
																		: "text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/10"
															}`}
														>
															{item.status}
														</Badge>
													</div>
													<p className="text-xs font-medium text-foreground">
														{item.instrument_name || item.symbol || item.isin || "Instrument Proposal"}
													</p>
													<p className="text-[11px] text-muted-foreground">
														Source: <span className="font-mono">{item.primary_source}</span> • Maker:{" "}
														<span className="font-mono">{item.maker_id}</span> • Created:{" "}
														{new Date(item.created_at).toLocaleString()}
													</p>
												</div>

												{item.status === "pending_checker" && (
													<div className="flex flex-wrap items-center gap-2">
														<Input
															placeholder="Checker notes (optional)..."
															value={decisionNotesMap[item.id] || ""}
															onChange={(e) =>
																setDecisionNotesMap((prev) => ({
																	...prev,
																	[item.id]: e.target.value,
																}))
															}
															className="h-8 w-48 text-xs"
														/>
														<Button
															size="sm"
															variant="outline"
															className="h-8 text-xs text-emerald-600 dark:text-emerald-400 border-emerald-500/40 hover:bg-emerald-500/10"
															onClick={() => handleGovernanceDecision(item.id, "approved")}
														>
															<CheckCircle className="h-3.5 w-3.5 mr-1" />
															Approve
														</Button>
														<Button
															size="sm"
															variant="outline"
															className="h-8 text-xs text-red-600 dark:text-red-400 border-red-500/40 hover:bg-red-500/10"
															onClick={() => handleGovernanceDecision(item.id, "rejected")}
														>
															<XCircle className="h-3.5 w-3.5 mr-1" />
															Reject
														</Button>
													</div>
												)}
											</div>
											<pre className="text-[10px] font-mono bg-muted/40 p-2 rounded overflow-x-auto text-muted-foreground">
												{typeof item.payload === "string"
													? item.payload
													: JSON.stringify(item.payload, null, 2)}
											</pre>
										</div>
									))}
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				{/* TAB 2: Corporate Actions Quarantine & Outbox DLQ */}
				<TabsContent value="quarantine" className="space-y-4">
					<Card>
						<CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
							<div>
								<CardTitle className="text-base flex items-center gap-2">
									<AlertTriangle className="h-4 w-4 text-amber-500" />
									Corporate Actions Quarantine
								</CardTitle>
								<CardDescription className="text-xs">
									Exchange corporate actions held back due to unresolved ISINs, unparsed split/bonus ratios, or extreme adjustment factors.
								</CardDescription>
							</div>
							<Select value={quarantineStatusFilter} onValueChange={setQuarantineStatusFilter}>
								<SelectTrigger className="w-40 h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="quarantined">Quarantined</SelectItem>
									<SelectItem value="resolved">Resolved</SelectItem>
									<SelectItem value="dismissed">Dismissed</SelectItem>
								</SelectContent>
							</Select>
						</CardHeader>
						<CardContent>
							{quarantineLoading ? (
								<Skeleton className="h-20 w-full" />
							) : !quarantineRes?.data?.length ? (
								<div className="p-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-lg">
									No corporate actions in `{quarantineStatusFilter}` status.
								</div>
							) : (
								<div className="divide-y divide-border border border-border rounded-lg">
									{quarantineRes.data.map((q) => (
										<div key={q.id} className="p-3 flex flex-col md:flex-row md:items-center justify-between gap-2">
											<div>
												<div className="flex flex-wrap items-center gap-2">
													<span className="font-mono font-semibold text-xs">{q.symbol}</span>
													{q.isin && <span className="font-mono text-xs text-muted-foreground">{q.isin}</span>}
													<Badge variant="outline" className="text-[10px]">
														{q.action_type}
													</Badge>
													<Badge variant="outline" className="text-[10px] text-amber-600 dark:text-amber-400 border-amber-500/30">
														{q.reason}
													</Badge>
													<span className="text-[11px] text-muted-foreground">Ex-Date: {q.ex_date}</span>
												</div>
												<p className="text-xs text-muted-foreground mt-1">{q.purpose || "No purpose string"}</p>
											</div>
											{q.status === "quarantined" && (
												<div className="flex items-center gap-2 shrink-0">
													<Button
														size="sm"
														variant="outline"
														className="h-7 text-xs"
														onClick={() => {
															setPropEventType("CORP_ACTION_OVERRIDE");
															setPropSymbol(q.symbol);
															setPropIsin(q.isin || "");
															setPropExDate(String(q.ex_date).slice(0, 10));
															setShowProposeModal(true);
														}}
													>
														Propose Override
													</Button>
													<Button
														size="sm"
														variant="outline"
														className="h-7 text-xs text-emerald-600 dark:text-emerald-400"
														onClick={() => handleResolveQuarantine(q.id, "resolved")}
													>
														Resolve
													</Button>
													<Button
														size="sm"
														variant="ghost"
														className="h-7 text-xs text-muted-foreground"
														onClick={() => handleResolveQuarantine(q.id, "dismissed")}
													>
														Dismiss
													</Button>
												</div>
											)}
										</div>
									))}
								</div>
							)}
						</CardContent>
					</Card>

					<Card>
						<CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
							<div>
								<CardTitle className="text-base">Transactional Outbox & Cascade DLQ</CardTitle>
								<CardDescription className="text-xs">
									Multi-table IBOR & FIFO tax-lot cascade events (`holding_lots_v2`, `portfolio_holdings`, `daily_picks`, watchlists, proposals).
								</CardDescription>
							</div>
							<Select value={outboxStatusFilter} onValueChange={setOutboxStatusFilter}>
								<SelectTrigger className="w-40 h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="all">All Events</SelectItem>
									<SelectItem value="quarantined">Quarantined (DLQ)</SelectItem>
									<SelectItem value="failed">Failed (Retrying)</SelectItem>
									<SelectItem value="pending">Pending</SelectItem>
									<SelectItem value="completed">Completed</SelectItem>
								</SelectContent>
							</Select>
						</CardHeader>
						<CardContent>
							{outboxLoading ? (
								<Skeleton className="h-20 w-full" />
							) : !outboxRes?.data?.length ? (
								<div className="p-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-lg">
									No outbox events matching `{outboxStatusFilter}`.
								</div>
							) : (
								<div className="divide-y divide-border border border-border rounded-lg">
									{outboxRes.data.map((ob) => (
										<div key={ob.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
											<div>
												<div className="flex flex-wrap items-center gap-2">
													<Badge variant="outline" className="text-[10px] font-mono">
														{ob.event_type}
													</Badge>
													{ob.symbol && <span className="font-mono font-semibold text-xs">{ob.symbol}</span>}
													{ob.isin && <span className="font-mono text-xs text-muted-foreground">{ob.isin}</span>}
													<Badge
														variant="outline"
														className={`text-[10px] ${
															ob.status === "completed"
																? "text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
																: ob.status === "quarantined" || ob.status === "failed"
																	? "text-red-600 dark:text-red-400 border-red-500/30"
																	: "text-amber-600 dark:text-amber-400 border-amber-500/30"
														}`}
													>
														{ob.status} ({ob.attempts}/3)
													</Badge>
												</div>
												{ob.last_error && (
													<p className="text-[11px] text-red-600 dark:text-red-400 mt-1 font-mono">
														Error: {ob.last_error}
													</p>
												)}
											</div>
											{(ob.status === "failed" || ob.status === "quarantined" || ob.status === "pending") && (
												<Button
													size="sm"
													variant="outline"
													className="h-7 text-xs"
													onClick={() => handleRetryOutbox(ob.id)}
												>
													<RefreshCw className="h-3 w-3 mr-1" />
													Retry & Drain
												</Button>
											)}
										</div>
									))}
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				{/* TAB 3: IBOR Reconciliation */}
				<TabsContent value="reconciliation">
					<Card>
						<CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
							<div>
								<CardTitle className="text-base">T+1 IBOR Depository & CAS Reconciliation</CardTitle>
								<CardDescription className="text-xs">
									Compares internal `portfolio_holdings` / `holding_lots_v2` quantities against CDSL/NSDL/CAS/Broker external holdings to flag unrecorded splits or bonuses.
								</CardDescription>
							</div>
							<div className="flex items-center gap-2">
								<Select value={reconStatusFilter} onValueChange={setReconStatusFilter}>
									<SelectTrigger className="w-36 h-8 text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="open">Open Breaks</SelectItem>
										<SelectItem value="resolved">Resolved</SelectItem>
									</SelectContent>
								</Select>
								<Button
									size="sm"
									variant="outline"
									disabled={sweepRunning === "recon"}
									onClick={handleRunIborRecon}
									className="h-8 text-xs"
								>
									<RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${sweepRunning === "recon" ? "animate-spin" : ""}`} />
									Run Recon Now
								</Button>
							</div>
						</CardHeader>
						<CardContent>
							{reconLoading ? (
								<Skeleton className="h-24 w-full" />
							) : !reconRes?.data?.length ? (
								<div className="p-8 text-center text-xs text-muted-foreground border border-dashed border-border rounded-lg">
									Zero `{reconStatusFilter}` IBOR quantity breaks detected across internal and depository positions.
								</div>
							) : (
								<div className="divide-y divide-border border border-border rounded-lg">
									{reconRes.data.map((brk) => (
										<div key={brk.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
											<div>
												<div className="flex flex-wrap items-center gap-2">
													<span className="font-mono font-semibold text-xs">{brk.symbol || brk.isin}</span>
													{brk.isin && <span className="font-mono text-xs text-muted-foreground">{brk.isin}</span>}
													<Badge variant="outline" className="text-[10px]">
														{brk.break_type}
													</Badge>
													<Badge variant="outline" className="text-[10px]">
														{brk.external_source}
													</Badge>
												</div>
												<p className="text-xs text-muted-foreground mt-1">
													Internal Qty: <span className="font-mono">{brk.internal_quantity}</span> • External Qty:{" "}
													<span className="font-mono">{brk.external_quantity}</span>
													{brk.implied_ratio ? ` • Implied Ratio: ${brk.implied_ratio}` : ""}
												</p>
											</div>
											<Badge variant="outline" className="text-[10px] w-fit">
												{brk.status}
											</Badge>
										</div>
									))}
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				{/* TAB 4: Renames, ISINs & Manual Overrides */}
				<TabsContent value="renames" className="space-y-4">
					<div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
						<Card>
							<CardHeader className="pb-3">
								<CardTitle className="text-base">Propagate Corporate Name / Symbol Change</CardTitle>
								<CardDescription className="text-xs">
									Atomically updates `listed_stocks`, `instrument_master`, `isin_registry`, `golden_prices`, `portfolio_holdings`, `daily_picks`, and cross-pod caches.
								</CardDescription>
							</CardHeader>
							<CardContent className="space-y-3">
								<div className="grid grid-cols-2 gap-3">
									<div className="space-y-1">
										<Label className="text-xs">ISIN *</Label>
										<Input
											value={renameIsin}
											onChange={(e) => setRenameIsin(e.target.value)}
											placeholder="INE..."
											className="h-8 text-xs font-mono"
										/>
									</div>
									<div className="space-y-1">
										<Label className="text-xs">Effective Date</Label>
										<Input
											type="date"
											value={renameEffectiveDate}
											onChange={(e) => setRenameEffectiveDate(e.target.value)}
											className="h-8 text-xs"
										/>
									</div>
								</div>
								<div className="grid grid-cols-2 gap-3">
									<div className="space-y-1">
										<Label className="text-xs">Old Symbol</Label>
										<Input
											value={renameOldSymbol}
											onChange={(e) => setRenameOldSymbol(e.target.value)}
											placeholder="e.g. ZOMATO"
											className="h-8 text-xs font-mono"
										/>
									</div>
									<div className="space-y-1">
										<Label className="text-xs">New Symbol *</Label>
										<Input
											value={renameNewSymbol}
											onChange={(e) => setRenameNewSymbol(e.target.value)}
											placeholder="e.g. ETERNAL"
											className="h-8 text-xs font-mono"
										/>
									</div>
								</div>
								<div className="grid grid-cols-2 gap-3">
									<div className="space-y-1">
										<Label className="text-xs">Old Company Name *</Label>
										<Input
											value={renameOldName}
											onChange={(e) => setRenameOldName(e.target.value)}
											placeholder="Previous legal name"
											className="h-8 text-xs"
										/>
									</div>
									<div className="space-y-1">
										<Label className="text-xs">New Company Name *</Label>
										<Input
											value={renameNewName}
											onChange={(e) => setRenameNewName(e.target.value)}
											placeholder="Updated legal name"
											className="h-8 text-xs"
										/>
									</div>
								</div>
								<div className="space-y-1">
									<Label className="text-xs">Circular / Audit Note</Label>
									<Input
										value={renameReason}
										onChange={(e) => setRenameReason(e.target.value)}
										placeholder="NSE/CML circular reference..."
										className="h-8 text-xs"
									/>
								</div>
								<Button
									size="sm"
									disabled={submittingRename}
									onClick={handleSubmitRename}
									className="w-full text-xs"
								>
									{submittingRename ? "Propagating..." : "Execute Corporate Rename"}
								</Button>
							</CardContent>
						</Card>

						<Card>
							<CardHeader className="pb-3">
								<CardTitle className="text-base">Manual Stage / Suspension / Delisting Override</CardTitle>
								<CardDescription className="text-xs">
									Supports both `unlisted_companies` (by ID) and `listed_stocks` (by Symbol, ISIN, or ID) with full audit logging and pick expiry.
								</CardDescription>
							</CardHeader>
							<CardContent className="space-y-3">
								<div className="space-y-1">
									<Label className="text-xs">Instrument Symbol, ISIN, or ID *</Label>
									<Input
										value={overrideId}
										onChange={(e) => setOverrideId(e.target.value)}
										placeholder="e.g. DHFL or INE202B01012 or unlisted UUID"
										className="h-8 text-xs font-mono"
									/>
								</div>
								<div className="space-y-1">
									<Label className="text-xs">Target Lifecycle Stage *</Label>
									<Select value={overrideStage} onValueChange={setOverrideStage}>
										<SelectTrigger className="h-8 text-xs">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="suspended">Suspended (Pause Trading & Expire Picks)</SelectItem>
											<SelectItem value="delisted">Delisted (Full Catalog & Snapshot Deactivation)</SelectItem>
											<SelectItem value="listed">Listed (Active Exchange Trading)</SelectItem>
											<SelectItem value="ipo">Live IPO Window</SelectItem>
											<SelectItem value="pre_ipo">Pre-IPO (DRHP Filed)</SelectItem>
											<SelectItem value="unlisted">Unlisted Private Equity</SelectItem>
											<SelectItem value="merged">Merged</SelectItem>
											<SelectItem value="matured">Matured</SelectItem>
											<SelectItem value="inactive">Inactive</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1">
									<Label className="text-xs">Regulatory Justification / Notes *</Label>
									<Input
										value={overrideNotes}
										onChange={(e) => setOverrideNotes(e.target.value)}
										placeholder="Exchange notice / NCLT / SEBI circular reference..."
										className="h-8 text-xs"
									/>
								</div>
								<Button
									size="sm"
									variant="outline"
									disabled={submittingOverride}
									onClick={handleSubmitOverride}
									className="w-full text-xs"
								>
									{submittingOverride ? "Applying Override..." : "Apply Lifecycle Stage Override"}
								</Button>
							</CardContent>
						</Card>
					</div>

					<div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm">Recent Corporate Renames ({renamesRes?.data?.length ?? 0})</CardTitle>
							</CardHeader>
							<CardContent>
								<div className="max-h-72 overflow-y-auto divide-y divide-border border border-border rounded-lg">
									{!renamesRes?.data?.length ? (
										<div className="p-4 text-xs text-muted-foreground text-center">No corporate renames logged yet.</div>
									) : (
										renamesRes.data.map((r) => (
											<div key={r.id} className="p-2.5 text-xs">
												<div className="flex items-center justify-between">
													<span className="font-mono font-semibold">
														{r.old_symbol || "—"} → {r.new_symbol}
													</span>
													<span className="font-mono text-[10px] text-muted-foreground">{r.isin}</span>
												</div>
												<p className="text-[11px] text-muted-foreground truncate">
													{r.old_name} → {r.new_name}
												</p>
											</div>
										))
									)}
								</div>
							</CardContent>
						</Card>

						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm">Recent ISIN Migrations ({isinChangesRes?.data?.length ?? 0})</CardTitle>
							</CardHeader>
							<CardContent>
								<div className="max-h-72 overflow-y-auto divide-y divide-border border border-border rounded-lg">
									{!isinChangesRes?.data?.length ? (
										<div className="p-4 text-xs text-muted-foreground text-center">No ISIN migrations logged yet.</div>
									) : (
										isinChangesRes.data.map((c) => (
											<div key={c.id} className="p-2.5 text-xs">
												<div className="flex items-center justify-between">
													<span className="font-medium truncate max-w-[200px]">
														{c.instrumentName || c.instrument_name || "Instrument"}
													</span>
													<Badge variant="outline" className="text-[10px]">
														{c.changeReason || c.change_reason || "restructuring"}
													</Badge>
												</div>
												<p className="font-mono text-[11px] text-muted-foreground mt-0.5">
													{c.oldIsin || c.old_isin} → {c.newIsin || c.new_isin}
												</p>
											</div>
										))
									)}
								</div>
							</CardContent>
						</Card>
					</div>
				</TabsContent>

				{/* TAB 5: Immutable Lifecycle Audit Trail */}
				<TabsContent value="events">
					<Card>
						<CardHeader className="pb-3">
							<CardTitle className="text-base">Immutable Lifecycle Event Audit Log</CardTitle>
							<CardDescription className="text-xs">
								SEBI-compliant provenance log of every automated and manual instrument transition across unlisted, Pre-IPO, listed equities, bonds, and mutual funds.
							</CardDescription>
						</CardHeader>
						<CardContent>
							{eventsLoading ? (
								<Skeleton className="h-24 w-full" />
							) : !eventsRes?.data?.length ? (
								<div className="p-8 text-center text-xs text-muted-foreground border border-dashed border-border rounded-lg">
									No lifecycle events recorded yet.
								</div>
							) : (
								<div className="divide-y divide-border border border-border rounded-lg max-h-[520px] overflow-y-auto">
									{eventsRes.data.map((ev) => (
										<div key={ev.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
											<div>
												<div className="flex flex-wrap items-center gap-2">
													<span className="font-semibold text-xs text-foreground">
														{ev.instrumentName || ev.instrumentId}
													</span>
													{ev.exchangeSymbol && (
														<span className="font-mono text-xs text-muted-foreground">({ev.exchangeSymbol})</span>
													)}
													{ev.isin && <span className="font-mono text-[11px] text-muted-foreground">{ev.isin}</span>}
													<Badge variant="outline" className="text-[10px]">
														{ev.fromStage} → {ev.toStage}
													</Badge>
													<Badge variant="outline" className="text-[10px] font-mono">
														{ev.transitionType}
													</Badge>
												</div>
												{ev.notes && <p className="text-xs text-muted-foreground mt-0.5">{ev.notes}</p>}
											</div>
											<div className="text-right text-[11px] text-muted-foreground shrink-0">
												<div>By: {ev.detectedBy || "system"}</div>
												{ev.createdAt && <div>{new Date(ev.createdAt).toLocaleString()}</div>}
											</div>
										</div>
									))}
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>
			</Tabs>

			{/* New Maker Proposal Dialog */}
			<Dialog open={showProposeModal} onOpenChange={setShowProposeModal}>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle>Propose Four-Eyes Governance Action</DialogTitle>
						<DialogDescription>
							Submits a Maker proposal into `lifecycle_governance_queue`. An independent Checker admin must approve it before execution.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3 py-2">
						<div className="space-y-1">
							<Label className="text-xs">Event Type</Label>
							<Select value={propEventType} onValueChange={setPropEventType}>
								<SelectTrigger className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="DELISTING">DELISTING (Deactivate Listed Security)</SelectItem>
									<SelectItem value="ISIN_CHANGE">ISIN_CHANGE (Migrate ISIN Across IBOR)</SelectItem>
									<SelectItem value="RENAME">RENAME (Symbol / Legal Name Change)</SelectItem>
									<SelectItem value="CORP_ACTION_OVERRIDE">CORP_ACTION_OVERRIDE (Split / Bonus / Dividend)</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="grid grid-cols-2 gap-3">
							<div className="space-y-1">
								<Label className="text-xs">ISIN</Label>
								<Input
									value={propIsin}
									onChange={(e) => setPropIsin(e.target.value)}
									placeholder="INE..."
									className="h-8 text-xs font-mono"
								/>
							</div>
							<div className="space-y-1">
								<Label className="text-xs">Symbol</Label>
								<Input
									value={propSymbol}
									onChange={(e) => setPropSymbol(e.target.value)}
									placeholder="NSE/BSE Symbol"
									className="h-8 text-xs font-mono"
								/>
							</div>
						</div>
						<div className="space-y-1">
							<Label className="text-xs">Instrument / Company Name</Label>
							<Input
								value={propName}
								onChange={(e) => setPropName(e.target.value)}
								placeholder="Legal entity name"
								className="h-8 text-xs"
							/>
						</div>
						{propEventType === "RENAME" && (
							<div className="space-y-1">
								<Label className="text-xs">New Symbol</Label>
								<Input
									value={propNewSymbol}
									onChange={(e) => setPropNewSymbol(e.target.value)}
									placeholder="Target symbol"
									className="h-8 text-xs font-mono"
								/>
							</div>
						)}
						{propEventType === "ISIN_CHANGE" && (
							<div className="space-y-1">
								<Label className="text-xs">New 12-Character ISIN</Label>
								<Input
									value={propNewIsin}
									onChange={(e) => setPropNewIsin(e.target.value)}
									placeholder="INE..."
									className="h-8 text-xs font-mono"
								/>
							</div>
						)}
						{propEventType === "CORP_ACTION_OVERRIDE" && (
							<div className="grid grid-cols-3 gap-2">
								<div className="space-y-1">
									<Label className="text-xs">Action</Label>
									<Select value={propActionType} onValueChange={setPropActionType}>
										<SelectTrigger className="h-8 text-xs">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="SPLIT">SPLIT</SelectItem>
											<SelectItem value="BONUS">BONUS</SelectItem>
											<SelectItem value="DIVIDEND">DIVIDEND</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1">
									<Label className="text-xs">Ex-Date</Label>
									<Input
										type="date"
										value={propExDate}
										onChange={(e) => setPropExDate(e.target.value)}
										className="h-8 text-xs"
									/>
								</div>
								<div className="space-y-1">
									<Label className="text-xs">Ratio (e.g. 1:2)</Label>
									<Input
										value={propRatio}
										onChange={(e) => setPropRatio(e.target.value)}
										placeholder="1:2"
										className="h-8 text-xs font-mono"
									/>
								</div>
							</div>
						)}
					</div>
					<DialogFooter>
						<Button size="sm" variant="ghost" onClick={() => setShowProposeModal(false)} className="text-xs">
							Cancel
						</Button>
						<Button size="sm" disabled={submittingProposal} onClick={handleSubmitProposal} className="text-xs">
							{submittingProposal ? "Submitting..." : "Submit Maker Proposal"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
