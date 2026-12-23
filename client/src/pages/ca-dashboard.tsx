import { useEffect, useState, useRef } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { ScrollableTabsList } from "@/components/ScrollableTabsList";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
	TableDensityToggle,
	type TableDensity,
} from "@/components/ui/table";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient as qc } from "@/lib/queryClient";
import {
	ResponsiveContainer,
	BarChart,
	Bar,
	XAxis,
	YAxis,
	Tooltip,
	CartesianGrid,
} from "recharts";
import {
	BarChart3,
	Briefcase,
	Calendar,
	CheckCircle2,
	IndianRupee,
	Star,
	TrendingUp,
	Users,
	Eye,
	MessageSquare,
	Upload,
	RefreshCw,
	Settings,
	Award,
	Target,
	Shield as LucideShield,
	UserPlus,
	Copy,
	Link2,
	CheckCircle,
	Scale,
	Receipt,
	Building2,
	Sparkles,
	FileDiff,
	ShieldCheck,
	Globe,
	Send,
	PanelLeftClose,
	PanelLeftOpen,
	Lock,
	Calculator,
	ChevronDown,
	ChevronRight,
	Search,
	AlertTriangle,
} from "lucide-react";
import { CaseWorkspaceDrawer } from "@/components/ca/case-workspace-drawer";
import { CAFirmGovernancePanel } from "@/components/ca/ca-firm-governance-panel";
import { CAAssurancePanel } from "@/components/ca/ca-assurance-panel";
import { CAInternationalDeskPanel } from "@/components/ca/ca-international-desk-panel";
import { CAClientChasingPanel } from "@/components/ca/ca-client-chasing-panel";
import { CACertificationsPanel } from "@/components/ca/ca-certifications-panel";
import { CANoticeResolutionPanel } from "@/components/ca/ca-notice-resolution-panel";
import { CAScrutinyShieldAndCopilotPanel } from "@/components/ca/ca-scrutiny-shield-and-copilot-panel";
import { CAAdvanceTaxPanel } from "@/components/ca/ca-advance-tax-panel";
import { CAGstPanel } from "@/components/ca/ca-gst-panel";
import { CAMsmePanel } from "@/components/ca/ca-msme-panel";
import { CAComplianceRadarPanel } from "@/components/ca/ca-compliance-radar-panel";
import { CAPracticeSaasPanel } from "@/components/ca/ca-practice-saas-panel";
import { CACompanyCompliancePanel } from "@/components/ca/ca-company-compliance-panel";
import { CAIndividualClientsPanel } from "@/components/ca/ca-individual-clients-panel";
import {
	CAThreeWayReconWorkbench,
} from "@/components/ca/ca-three-way-recon-dialog";
import { CARevisedItrPanel } from "@/components/ca/ca-revised-itr-panel";
import { CARegimeAndCgWorkbench } from "@/components/ca/ca-regime-and-cg-workbench";
import {
	CAClient360Drawer,
	type Client360Ref,
} from "@/components/ca/ca-client-360-drawer";
import { CACommandPaletteDialog } from "@/components/ca/ca-command-palette-dialog";

interface DashboardStats {
	activeCases: number;
	completedCases: number;
	pendingCases: number;
	avgRating: number;
	totalEarnings: number;
	thisMonthEarnings: number;
	pendingEarnings?: number;
	monthlyEarnings?: Array<{
		month: string;
		earnings: number;
		completedCases: number;
	}>;
	casesByType: Record<string, number>;
}

interface FeeSchedule {
	baseFeeItr1: number;
	baseFeeItr2: number;
	baseFeeItr3: number;
	baseFeeItr4: number;
	baseFeeGstMonthly: number;
	baseFeeNoticeReply: number;
	baseFeeForm15cb: number;
}

interface CAProfile {
	id: string;
	name: string;
	email: string;
	icaiNumber: string;
	membershipType: string;
	firmName?: string;
	responseTime?: string;
	bio?: string;
	specializations: string[];
	city: string;
	state: string;
	availability: string;
	maxCases: number;
	verificationStatus: string;
}

interface Case {
	id: string;
	caseNumber: string;
	clientName: string;
	clientEmail: string;
	caseType: string;
	itrFormType?: string;
	status: string;
	priority: string;
	createdAt: string;
	dueDate?: string;
	fee: number;
	progress: number;
}

const AVAILABILITY_OPTIONS = [
	{
		value: "available",
		label: "Available",
		color:
			"bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300",
	},
	{
		value: "busy",
		label: "Busy",
		color:
			"bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300",
	},
	{
		value: "on_leave",
		label: "On Leave",
		color:
			"bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300",
	},
	{
		value: "unavailable",
		label: "Unavailable",
		color: "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300",
	},
];

const STATUS_COLORS: Record<string, string> = {
	initiated: "bg-muted text-muted-foreground",
	documents_pending:
		"bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300",
	documents_received:
		"bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300",
	under_review:
		"bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300",
	ca_assigned:
		"bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300",
	processing:
		"bg-cyan-100 dark:bg-cyan-900/30 text-cyan-700 dark:text-cyan-300",
	filed:
		"bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300",
	acknowledged:
		"bg-teal-100 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300",
	completed:
		"bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300",
};

const PRIORITY_COLORS: Record<string, string> = {
	low: "bg-muted text-muted-foreground",
	normal: "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300",
	high: "bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300",
	urgent: "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300",
};

const COCKPIT_NAV_GROUPS = [
	{
		group: "Command & Practice Ops",
		items: [
			{ value: "overview", label: "Overview", icon: BarChart3 },
			{ value: "cases", label: "My Cases", icon: Briefcase },
			{ value: "clients", label: "My Clients", icon: Users },
			{ value: "pbc_branding", label: "PBC Chasing & Brand", icon: Send },
		],
	},
	{
		group: "Individual & HNI Tax",
		items: [
			{ value: "ai_copilot", label: "AI Co-Pilot & Notice Protect", icon: Sparkles },
			{ value: "revised_itr", label: "Revised ITR (139(5))", icon: FileDiff },
			{ value: "three_way_recon", label: "3-Way AIS / 26AS Recon", icon: Scale },
			{ value: "regime_cg", label: "Regime & CG Matrix", icon: Calculator },
			{ value: "advance_tax", label: "Advance Tax", icon: Calendar },
			{ value: "notices", label: "Notice Resolution", icon: Scale },
		],
	},
	{
		group: "Corporate & Indirect",
		items: [
			{ value: "companies", label: "Company Compliance", icon: Building2 },
			{ value: "gst", label: "GST Hub (2B)", icon: Receipt },
			{ value: "msme", label: "MSME § 43B(h)", icon: Building2 },
			{ value: "radar", label: "Compliance Radar", icon: Calendar },
		],
	},
	{
		group: "International Desk",
		items: [
			{ value: "international", label: "International Desk", icon: Globe },
			{ value: "certifications", label: "Certificates & UDIN", icon: Award },
		],
	},
	{
		group: "Quality & Audit (ISQM 1)",
		items: [
			{ value: "governance", label: "Firm & Quality", icon: ShieldCheck },
			{ value: "assurance", label: "Security & SOC 2", icon: Lock },
		],
	},
	{
		group: "Billing & Practice SaaS",
		items: [
			{ value: "earnings", label: "Earnings", icon: IndianRupee },
			{ value: "performance", label: "Performance", icon: TrendingUp },
			{ value: "practice_saas", label: "SaaS Plan & Billing", icon: Sparkles },
		],
	},
];

export default function CADashboard() {
	const { toast } = useToast();
	const [, setLocation] = useLocation();
	const queryClient = useQueryClient();
	const { user, isLoading: authLoading } = useAuth();
	const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
	const [activeTab, setActiveTab] = useState(() => {
		if (typeof window !== "undefined") {
			const p = new URLSearchParams(window.location.search).get("tab");
			return p || "overview";
		}
		return "overview";
	});
	const [statusFilter, setStatusFilter] = useState("all");
	const [casesDensity, setCasesDensity] = useState<TableDensity>("normal");
	const [clientsDensity, setClientsDensity] = useState<TableDensity>("normal");
	const [inviteOpen, setInviteOpen] = useState(false);
	const [inviteName, setInviteName] = useState("");
	const [inviteEmail, setInviteEmail] = useState("");
	const [inviteMobile, setInviteMobile] = useState("");
	const [inviteLink, setInviteLink] = useState("");
	const linkRef = useRef<HTMLInputElement>(null);

	const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
	const [workspaceOpen, setWorkspaceOpen] = useState<boolean>(false);
	const [workspaceTab, setWorkspaceTab] = useState<string>("computation");
	const [feesDialogOpen, setFeesDialogOpen] = useState(false);
	const [feeDraft, setFeeDraft] = useState<FeeSchedule>({
		baseFeeItr1: 500,
		baseFeeItr2: 1500,
		baseFeeItr3: 3000,
		baseFeeItr4: 2000,
		baseFeeGstMonthly: 1500,
		baseFeeNoticeReply: 2999,
		baseFeeForm15cb: 3499,
	});
	const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
	const [globalAy, setGlobalAy] = useState("2026-27");
	const [commandOpen, setCommandOpen] = useState(false);
	const [client360Open, setClient360Open] = useState(false);
	const [client360Target, setClient360Target] = useState<Client360Ref | null>(
		null,
	);
	const [collapsedGroups, setCollapsedGroups] = useState<
		Record<string, boolean>
	>({
		"Quality & Audit (ISQM 1)": true,
		"Billing & Practice SaaS": true,
	});
	const [settingsDraft, setSettingsDraft] = useState({
		caFirmName: "",
		caMaxCasesPerMonth: 50,
		caResponseTime: "24h" as "4h" | "12h" | "24h" | "48h",
		caBio: "",
	});

	const openCaseWorkspace = (caseId: string, tab: string = "computation") => {
		setSelectedCaseId(caseId);
		setWorkspaceTab(tab);
		setWorkspaceOpen(true);
	};

	const openClient360 = (client: Client360Ref) => {
		setClient360Target(client);
		setClient360Open(true);
	};

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				setCommandOpen((prev) => !prev);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	const { data: caPartnerData } = useQuery<{
		success: boolean;
		partnerId: string;
	}>({
		queryKey: ["/api/ca/my-profile"],
		enabled: !!user,
	});

	const partnerId = caPartnerData?.partnerId || "";

	const { data: cockpitRes } = useQuery<{
		success: boolean;
		data: {
			badges: {
				openCases: number;
				pendingConsents: number;
				openPbc: number;
				openNotices: number;
				openTaxMemoryAlerts: number;
			};
			funnel: {
				pbcPending: number;
				inReviewAndRecon: number;
				draftReady: number;
				filedAndVerified: number;
				total: number;
			};
			statutoryMilestones: Array<{
				id: string;
				date: string;
				title: string;
				regime: string;
				priority: "CRITICAL" | "HIGH" | "MEDIUM";
			}>;
			taxMemoryAlerts: Array<{
				id: string;
				title: string;
				priority: string;
				dueDate: string | null;
				targetTaxYear: string;
			}>;
			pendingConsents: Array<{
				id: string;
				fullName: string;
				maskedPan: string;
			}>;
			urgentPbc: Array<{
				id: string;
				clientName: string;
				assessmentOrFy: string;
				dueDate: string;
				receivedCount: number;
				totalDocs: number;
				isOverdue: boolean;
			}>;
			overduePbcCount: number;
			openNotices: Array<{
				id: string;
				regime: string;
				noticeSection: string;
				responseDueDate: string;
			}>;
		};
	}>({
		queryKey: [`/api/ca/cockpit-summary/${partnerId}`, globalAy],
		queryFn: () =>
			apiRequest(
				`/api/ca/cockpit-summary/${partnerId}?assessmentYear=${encodeURIComponent(globalAy)}`,
			),
		enabled: !!partnerId,
	});
	const cockpit = cockpitRes?.data;

	const { data: dashboardData, isLoading } = useQuery<{
		success: boolean;
		profile: CAProfile;
		stats: DashboardStats;
	}>({
		queryKey: [`/api/ca/dashboard/${partnerId}`],
		enabled: !!partnerId,
	});

	const { data: casesData, isLoading: casesLoading } = useQuery<{
		success: boolean;
		cases: Case[];
	}>({
		queryKey: [`/api/ca/cases/${partnerId}`, statusFilter],
		queryFn: () =>
			apiRequest(
				`/api/ca/cases/${partnerId}?status=${encodeURIComponent(statusFilter)}`,
			),
		enabled: !!partnerId,
	});

	const { data: clientsData, isLoading: clientsLoading } = useQuery<{
		success: boolean;
		clients: {
			clientId: string;
			name: string;
			email: string;
			totalCases: number;
			activeCases: number;
			completedCases: number;
			totalFees: number;
			latestStatus: string;
			joinedAt: string;
		}[];
		totalCases: number;
	}>({
		queryKey: [`/api/ca/clients/${partnerId}`],
		enabled: !!partnerId,
	});

	const { data: feeScheduleData } = useQuery<{
		success: boolean;
		data: FeeSchedule;
	}>({
		queryKey: [`/api/ca/fees/${partnerId}`],
		enabled: !!partnerId,
	});

	const feeSchedule: FeeSchedule = feeScheduleData?.data || {
		baseFeeItr1: 500,
		baseFeeItr2: 1500,
		baseFeeItr3: 3000,
		baseFeeItr4: 2000,
		baseFeeGstMonthly: 1500,
		baseFeeNoticeReply: 2999,
		baseFeeForm15cb: 3499,
	};

	const updateFeesMutation = useMutation({
		mutationFn: async (payload: FeeSchedule) => {
			return await apiRequest(`/api/ca/fees/${partnerId}`, {
				method: "PATCH",
				body: JSON.stringify(payload),
			});
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: [`/api/ca/fees/${partnerId}`],
			});
			setFeesDialogOpen(false);
			toast({
				title: "Fee Structure Updated",
				description: "Your published service fees have been saved.",
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Update Failed",
				description: err.message || "Could not update fee schedule.",
				variant: "destructive",
			});
		},
	});

	const updateProfileMutation = useMutation({
		mutationFn: async (payload: typeof settingsDraft) => {
			return await apiRequest(`/api/ca/profile/${partnerId}`, {
				method: "PATCH",
				body: JSON.stringify(payload),
			});
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: [`/api/ca/dashboard/${partnerId}`],
			});
			setSettingsDialogOpen(false);
			toast({
				title: "Practice Settings Saved",
				description: "Your capacity and response SLA settings were updated.",
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Update Failed",
				description: err.message || "Could not update practice settings.",
				variant: "destructive",
			});
		},
	});

	const inviteMutation = useMutation({
		mutationFn: async (data: {
			name: string;
			email: string;
			mobile: string;
		}) => {
			return await apiRequest("/api/ca/clients/invite", {
				method: "POST",
				body: JSON.stringify(data),
			});
		},
		onSuccess: (data: any) => {
			setInviteLink(data.inviteLink || "");
			toast({
				title: "Invite Link Ready",
				description: "Share this link with your client to get started.",
			});
		},
		onError: () => {
			toast({
				title: "Failed",
				description: "Could not generate invite link. Try again.",
				variant: "destructive",
			});
		},
	});

	const updateAvailabilityMutation = useMutation({
		mutationFn: async (availability: string) => {
			return await apiRequest(`/api/ca/availability/${partnerId}`, {
				method: "PATCH",
				body: JSON.stringify({ availability }),
			});
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: [`/api/ca/dashboard/${partnerId}`],
			});
			toast({
				title: "Availability Updated",
				description: "Your availability status has been updated.",
			});
		},
		onError: () => {
			toast({
				title: "Update Failed",
				description: "Failed to update availability. Please try again.",
				variant: "destructive",
			});
		},
	});

	const profile = dashboardData?.profile;
	const stats = dashboardData?.stats || {
		activeCases: 0,
		completedCases: 0,
		pendingCases: 0,
		avgRating: 5.0,
		totalEarnings: 0,
		thisMonthEarnings: 0,
		casesByType: {},
	};
	const cases = casesData?.cases || [];

	const utilizationRate = profile
		? Math.round((stats.activeCases / (profile.maxCases || 50)) * 100)
		: 0;

	if (authLoading) {
		return (
			<div className="flex items-center justify-center min-h-screen">
				<RefreshCw className="h-8 w-8 animate-spin text-blue-600" />
			</div>
		);
	}

	if (!user) {
		return (
			<div className="flex flex-col items-center justify-center min-h-screen gap-4">
				<LucideShield className="h-16 w-16 text-muted-foreground" />
				<h2 className="text-xl font-semibold text-muted-foreground">
					Authentication Required
				</h2>
				<p className="text-muted-foreground">
					Please log in to access your CA Dashboard
				</p>
				<Button onClick={() => setLocation("/login")}>Go to Login</Button>
			</div>
		);
	}

	if (isLoading) {
		return (
			<div className="flex items-center justify-center min-h-screen">
				<RefreshCw className="h-8 w-8 animate-spin text-blue-600" />
			</div>
		);
	}

	return (
		<div className="min-h-screen bg-muted text-foreground">
			<div className="border-b bg-card">
				<div className="max-w-[1600px] mx-auto px-4 py-2.5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-2.5 min-w-0">
							<Avatar className="h-8 w-8 shrink-0">
								<AvatarFallback className="bg-blue-100 dark:bg-blue-900/30 text-blue-600 text-xs font-semibold">
									{profile?.name
										?.split(" ")
										.map((n) => n[0])
										.join("") || "CA"}
								</AvatarFallback>
							</Avatar>
							<h1 className="text-base font-semibold text-foreground truncate">
								{profile?.firmName || profile?.name || "CA Practice Cockpit"}
							</h1>
							{Boolean(profile?.icaiNumber?.trim()) && (
								<Badge
									variant="outline"
									className="font-mono text-[11px] whitespace-nowrap shrink-0"
								>
									ICAI {profile?.icaiNumber}
								</Badge>
							)}
							{Boolean(profile?.membershipType?.trim()) && (
								<Badge
									variant="secondary"
									className="text-[11px] whitespace-nowrap shrink-0"
								>
									{profile?.membershipType}
								</Badge>
							)}
						</div>

						<div className="flex flex-wrap items-center gap-2">
							<Button
								variant="outline"
								size="sm"
								className="h-8 gap-2 text-xs text-muted-foreground min-w-[180px] justify-between"
								onClick={() => setCommandOpen(true)}
								data-testid="button-command-palette"
							>
								<span className="flex items-center gap-1.5">
									<Search className="h-3.5 w-3.5" />
									Search PAN / Client
								</span>
								<Badge variant="secondary" className="text-[10px] font-mono px-1.5">
									⌘K
								</Badge>
							</Button>

							<Select value={globalAy} onValueChange={setGlobalAy}>
								<SelectTrigger
									className="w-[122px] h-8 text-xs font-medium"
									data-testid="select-global-ay"
								>
									<SelectValue placeholder="AY" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="2027-28">AY 2027-28</SelectItem>
									<SelectItem value="2026-27">AY 2026-27</SelectItem>
									<SelectItem value="2025-26">AY 2025-26</SelectItem>
								</SelectContent>
							</Select>

							<Select
								value={profile?.availability || "available"}
								onValueChange={(value) =>
									updateAvailabilityMutation.mutate(value)
								}
							>
								<SelectTrigger
									className="w-[136px] h-8 text-xs"
									data-testid="select-availability"
								>
									<SelectValue placeholder="Status" />
								</SelectTrigger>
								<SelectContent>
									{AVAILABILITY_OPTIONS.map((option) => (
										<SelectItem key={option.value} value={option.value}>
											<div className="flex items-center gap-2">
												<div
													className={`w-2 h-2 rounded-full ${option.color.split(" ")[0]}`}
												/>
												{option.label}
											</div>
										</SelectItem>
									))}
								</SelectContent>
							</Select>

							<Button
								variant="outline"
								size="sm"
								className="h-8 px-2.5 text-xs gap-1.5"
								data-testid="button-settings"
								onClick={() => {
									setSettingsDraft({
										caFirmName: profile?.firmName || "",
										caMaxCasesPerMonth: profile?.maxCases || 50,
										caResponseTime:
											(profile?.responseTime as "4h" | "12h" | "24h" | "48h") ||
											"24h",
										caBio: profile?.bio || "",
									});
									setSettingsDialogOpen(true);
								}}
							>
								<Settings className="h-3.5 w-3.5" />
								<span className="hidden xl:inline">Practice SLA</span>
							</Button>
						</div>
					</div>
				</div>
			</div>

			<div className="max-w-[1600px] mx-auto px-4 py-4">
				<Tabs value={activeTab} onValueChange={setActiveTab}>
					{/* Mobile Compact Switcher */}
					<div className="lg:hidden mb-4">
						<Select value={activeTab} onValueChange={setActiveTab}>
							<SelectTrigger className="w-full">
								<SelectValue placeholder="Navigate CA Cockpit" />
							</SelectTrigger>
							<SelectContent>
								{COCKPIT_NAV_GROUPS.flatMap((g) =>
									g.items.map((it) => (
										<SelectItem key={it.value} value={it.value}>
											{g.group} — {it.label}
										</SelectItem>
									)),
								)}
							</SelectContent>
						</Select>
					</div>

					<div
						className={`lg:grid gap-4 items-start ${sidebarCollapsed ? "lg:grid-cols-[60px_1fr]" : "lg:grid-cols-[220px_1fr]"}`}
					>
						{/* Desktop 6-Domain Institutional Sidebar */}
						<aside className="hidden lg:block sticky top-4 rounded-xl border bg-card p-2.5 space-y-4">
							<div className="flex items-center justify-between px-1.5">
								{!sidebarCollapsed && (
									<span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
										CA Cockpit
									</span>
								)}
								<Button
									variant="ghost"
									size="icon"
									className="h-7 w-7 ml-auto"
									onClick={() => setSidebarCollapsed((c) => !c)}
									title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
								>
									{sidebarCollapsed ? (
										<PanelLeftOpen className="h-4 w-4" />
									) : (
										<PanelLeftClose className="h-4 w-4" />
									)}
								</Button>
							</div>
							{COCKPIT_NAV_GROUPS.map((group) => {
								const isCollapsed = Boolean(collapsedGroups[group.group]);
								const isCollapsible =
									group.group === "Quality & Audit (ISQM 1)" ||
									group.group === "Billing & Practice SaaS";
								return (
									<div key={group.group} className="space-y-1">
										{!sidebarCollapsed && (
											<button
												type="button"
												onClick={() =>
													isCollapsible &&
													setCollapsedGroups((prev) => ({
														...prev,
														[group.group]: !prev[group.group],
													}))
												}
												className={`w-full flex items-center justify-between px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground ${isCollapsible ? "hover:text-foreground cursor-pointer" : "cursor-default"}`}
											>
												<span className="truncate">{group.group}</span>
												{isCollapsible &&
													(isCollapsed ? (
														<ChevronRight className="h-3 w-3 shrink-0" />
													) : (
														<ChevronDown className="h-3 w-3 shrink-0" />
													))}
											</button>
										)}
										{(!isCollapsible || !isCollapsed || sidebarCollapsed) &&
											group.items.map((item) => {
												const Icon = item.icon;
												const isActive = activeTab === item.value;
												const badgeCount =
													item.value === "cases"
														? cockpit?.badges.openCases
														: item.value === "clients"
															? cockpit?.badges.pendingConsents
															: item.value === "pbc_branding"
																? cockpit?.badges.openPbc
																: item.value === "notices"
																	? cockpit?.badges.openNotices
																	: 0;
												return (
													<button
														key={item.value}
														type="button"
														data-testid={`tab-${item.value}`}
														onClick={() => setActiveTab(item.value)}
														title={item.label}
														className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
															isActive
																? "bg-primary text-primary-foreground shadow-sm"
																: "text-muted-foreground hover:bg-muted hover:text-foreground"
														}`}
													>
														<Icon className="h-4 w-4 shrink-0" />
														{!sidebarCollapsed && (
															<>
																<span className="truncate flex-1 text-left">
																	{item.label}
																</span>
																{Boolean(badgeCount && badgeCount > 0) && (
																	<span
																		className={`rounded-full px-1.5 py-0.5 text-[10px] font-mono leading-none ${
																			isActive
																				? "bg-primary-foreground/20 text-primary-foreground"
																				: item.value === "notices"
																					? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
																					: "bg-muted text-foreground"
																		}`}
																	>
																		{badgeCount}
																	</span>
																)}
															</>
														)}
													</button>
												);
											})}
									</div>
								);
							})}
						</aside>

						<div className="min-w-0">

					<TabsContent value="pbc_branding" className="mt-0 lg:mt-0 space-y-6">
						<CAClientChasingPanel
							partnerId={partnerId}
							caProfile={dashboardData?.profile}
						/>
					</TabsContent>

					<TabsContent value="overview" className="mt-0 space-y-6">
						<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
							<Card>
								<CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
									<CardTitle className="text-sm font-medium">
										Active Cases
									</CardTitle>
									<Briefcase className="h-4 w-4 text-blue-600" />
								</CardHeader>
								<CardContent>
									<div className="text-2xl font-bold">{stats.activeCases}</div>
									<div className="flex items-center gap-2 mt-2">
										<Progress value={utilizationRate} className="h-2 flex-1" />
										<span className="text-xs text-muted-foreground">
											{utilizationRate}% capacity
										</span>
									</div>
								</CardContent>
							</Card>

							<Card>
								<CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
									<CardTitle className="text-sm font-medium">
										Completed This Month
									</CardTitle>
									<CheckCircle2 className="h-4 w-4 text-green-600" />
								</CardHeader>
								<CardContent>
									<div className="text-2xl font-bold">
										{stats.completedCases}
									</div>
									<p className="text-xs text-muted-foreground mt-1">
										Total: {stats.completedCases} cases
									</p>
								</CardContent>
							</Card>

							<Card>
								<CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
									<CardTitle className="text-sm font-medium">
										This Month Earnings
									</CardTitle>
									<IndianRupee className="h-4 w-4 text-emerald-600" />
								</CardHeader>
								<CardContent>
									<div className="text-2xl font-bold">
										₹{stats.thisMonthEarnings.toLocaleString()}
									</div>
									<p className="text-xs text-muted-foreground mt-1">
										Total: ₹{stats.totalEarnings.toLocaleString()}
									</p>
								</CardContent>
							</Card>

							<Card>
								<CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
									<CardTitle className="text-sm font-medium">
										Average Rating
									</CardTitle>
									<Star className="h-4 w-4 text-yellow-500" />
								</CardHeader>
								<CardContent>
									<div className="text-2xl font-bold flex items-center gap-1">
										{stats.avgRating.toFixed(1)}
										<Star className="h-5 w-5 fill-yellow-400 text-yellow-400" />
									</div>
									<p className="text-xs text-muted-foreground mt-1">
										Based on client reviews
									</p>
								</CardContent>
							</Card>
						</div>

						<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
							<Card>
								<CardHeader>
									<CardTitle>Recent Cases</CardTitle>
									<CardDescription>
										Your most recent assigned cases
									</CardDescription>
								</CardHeader>
								<CardContent>
									{cases.length === 0 ? (
										<div className="text-center py-8 text-muted-foreground">
											<Briefcase className="h-12 w-12 mx-auto mb-3 opacity-50" />
											<p>No cases assigned yet</p>
										</div>
									) : (
										<div className="space-y-4">
											{cases.slice(0, 5).map((caseItem) => (
												<div
													key={caseItem.id}
													className="flex items-center justify-between p-3 border rounded-lg"
												>
													<div>
														<p className="font-medium">{caseItem.clientName}</p>
														<div className="flex items-center gap-2 text-sm text-muted-foreground">
															<span>{caseItem.caseType}</span>
															{caseItem.itrFormType && (
																<>
																	<span>•</span>
																	<span>{caseItem.itrFormType}</span>
																</>
															)}
														</div>
													</div>
													<div className="flex items-center gap-2">
														<Badge
															className={
																STATUS_COLORS[caseItem.status] || "bg-muted"
															}
														>
															{caseItem.status.replace(/_/g, " ")}
														</Badge>
														<Button
															variant="ghost"
															size="sm"
															data-testid={`button-view-case-${caseItem.id}`}
															onClick={() => openCaseWorkspace(caseItem.id, "computation")}
														>
															<Eye className="h-4 w-4" />
														</Button>
													</div>
												</div>
											))}
										</div>
									)}
								</CardContent>
							</Card>

							<Card>
								<CardHeader className="pb-3">
									<CardTitle className="text-base flex items-center gap-2">
										<AlertTriangle className="h-4 w-4 text-amber-500" />
										Statutory Deadlines &amp; Action Required
									</CardTitle>
									<CardDescription className="text-xs">
										Filing pipeline funnel, urgent compliance cutoffs &amp;
										open Tax Memory alerts for AY {globalAy}
									</CardDescription>
								</CardHeader>
								<CardContent className="space-y-4">
									{/* Pipeline Funnel */}
									<div className="grid grid-cols-4 gap-2 text-center text-xs">
										<button
											type="button"
											onClick={() => setActiveTab("pbc_branding")}
											className="rounded-lg border p-2 hover:bg-muted/60"
										>
											<p className="text-lg font-bold font-mono text-amber-600">
												{cockpit?.funnel.pbcPending ?? 0}
											</p>
											<p className="text-[10px] text-muted-foreground">
												PBC Pending
											</p>
										</button>
										<button
											type="button"
											onClick={() => setActiveTab("three_way_recon")}
											className="rounded-lg border p-2 hover:bg-muted/60"
										>
											<p className="text-lg font-bold font-mono text-blue-600">
												{cockpit?.funnel.inReviewAndRecon ?? 0}
											</p>
											<p className="text-[10px] text-muted-foreground">
												Recon / Review
											</p>
										</button>
										<button
											type="button"
											onClick={() => setActiveTab("cases")}
											className="rounded-lg border p-2 hover:bg-muted/60"
										>
											<p className="text-lg font-bold font-mono text-indigo-600">
												{cockpit?.funnel.draftReady ?? 0}
											</p>
											<p className="text-[10px] text-muted-foreground">
												Draft Ready
											</p>
										</button>
										<button
											type="button"
											onClick={() => setActiveTab("cases")}
											className="rounded-lg border p-2 hover:bg-muted/60"
										>
											<p className="text-lg font-bold font-mono text-emerald-600">
												{cockpit?.funnel.filedAndVerified ?? 0}
											</p>
											<p className="text-[10px] text-muted-foreground">
												Filed / Done
											</p>
										</button>
									</div>

									{/* Statutory Milestones */}
									<div className="space-y-1.5">
										<p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
											Upcoming Statutory Milestones
										</p>
										{(cockpit?.statutoryMilestones || []).slice(0, 3).map((m) => (
											<div
												key={m.id}
												className="flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-xs"
											>
												<span className="truncate font-medium">{m.title}</span>
												<Badge
													variant={
														m.priority === "CRITICAL"
															? "destructive"
															: "outline"
													}
													className="text-[10px] font-mono shrink-0"
												>
													{m.date}
												</Badge>
											</div>
										))}
									</div>

									{/* Tax Memory & Consent / PBC Quick Queue */}
									<div className="flex flex-wrap gap-2 pt-1 text-[11px]">
										<Button
											size="sm"
											variant="outline"
											className="h-7 text-xs gap-1"
											onClick={() => setActiveTab("clients")}
										>
											Pending Consents:{" "}
											<strong className="font-mono">
												{cockpit?.badges.pendingConsents ?? 0}
											</strong>
										</Button>
										<Button
											size="sm"
											variant="outline"
											className="h-7 text-xs gap-1"
											onClick={() => setActiveTab("pbc_branding")}
										>
											Open PBCs:{" "}
											<strong className="font-mono">
												{cockpit?.badges.openPbc ?? 0}
											</strong>
										</Button>
										<Button
											size="sm"
											variant="outline"
											className="h-7 text-xs gap-1"
											onClick={() => setActiveTab("clients")}
										>
											Tax Memory Alerts:{" "}
											<strong className="font-mono">
												{cockpit?.badges.openTaxMemoryAlerts ?? 0}
											</strong>
										</Button>
										<Button
											size="sm"
											variant="outline"
											className="h-7 text-xs gap-1"
											onClick={() => setActiveTab("notices")}
										>
											Open Notices:{" "}
											<strong className="font-mono">
												{cockpit?.badges.openNotices ?? 0}
											</strong>
										</Button>
									</div>
								</CardContent>
							</Card>
						</div>
					</TabsContent>

					<TabsContent value="cases" className="mt-6">
						<Card>
							<CardHeader>
								<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
									<div>
										<CardTitle>My Cases</CardTitle>
										<CardDescription>
											All your assigned tax cases
										</CardDescription>
									</div>
									<div className="flex items-center gap-3">
										<TableDensityToggle density={casesDensity} onDensityChange={setCasesDensity} />
										<Select value={statusFilter} onValueChange={setStatusFilter}>
											<SelectTrigger
												className="w-[180px]"
												data-testid="select-case-filter"
											>
												<SelectValue placeholder="Filter by status" />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="all">All Cases</SelectItem>
												<SelectItem value="active">Active</SelectItem>
												<SelectItem value="pending">Pending Review</SelectItem>
												<SelectItem value="completed">Completed</SelectItem>
											</SelectContent>
										</Select>
									</div>
								</div>
							</CardHeader>
							<CardContent>
								{casesLoading ? (
									<div className="flex justify-center py-8">
										<RefreshCw className="h-6 w-6 animate-spin" />
									</div>
								) : cases.length === 0 ? (
									<div className="text-center py-12 text-muted-foreground">
										<Briefcase className="h-16 w-16 mx-auto mb-4 opacity-50" />
										<h3 className="text-lg font-medium mb-1">No cases found</h3>
										<p>Cases will appear here once assigned to you</p>
									</div>
								) : (
									<Table density={casesDensity}>
										<TableHeader>
											<TableRow>
												<TableHead>Client</TableHead>
												<TableHead>Case Type</TableHead>
												<TableHead>Status</TableHead>
												<TableHead>Priority</TableHead>
												<TableHead>Due Date</TableHead>
												<TableHead className="text-right">Fee</TableHead>
												<TableHead>Actions</TableHead>
											</TableRow>
										</TableHeader>
										<TableBody>
											{cases.map((caseItem) => (
												<TableRow key={caseItem.id}>
													<TableCell>
														<div>
															<p className="font-medium">
																{caseItem.clientName}
															</p>
															<p className="text-sm text-muted-foreground">
																{caseItem.clientEmail}
															</p>
														</div>
													</TableCell>
													<TableCell>
														<div>
															<p>{caseItem.caseType}</p>
															{caseItem.itrFormType && (
																<p className="text-sm text-muted-foreground">
																	{caseItem.itrFormType}
																</p>
															)}
														</div>
													</TableCell>
													<TableCell>
														<Badge
															className={
																STATUS_COLORS[caseItem.status] || "bg-muted"
															}
														>
															{caseItem.status.replace(/_/g, " ")}
														</Badge>
													</TableCell>
													<TableCell>
														<Badge
															className={
																PRIORITY_COLORS[caseItem.priority] || "bg-muted"
															}
														>
															{caseItem.priority}
														</Badge>
													</TableCell>
													<TableCell>
														{caseItem.dueDate
															? new Date(caseItem.dueDate).toLocaleDateString()
															: "-"}
													</TableCell>
													<TableCell className="text-right font-mono tabular-nums font-medium">
														₹{caseItem.fee?.toLocaleString("en-IN") || 0}
													</TableCell>
													<TableCell>
														<div className="flex items-center gap-1">
															<Button
																variant="ghost"
																size="icon"
																title="View Details"
																data-testid={`button-view-${caseItem.id}`}
																onClick={() => openCaseWorkspace(caseItem.id, "computation")}
															>
																<Eye className="h-4 w-4" />
															</Button>
															<Button
																variant="ghost"
																size="icon"
																title="Messages"
																data-testid={`button-message-${caseItem.id}`}
																onClick={() => openCaseWorkspace(caseItem.id, "queries")}
															>
																<MessageSquare className="h-4 w-4" />
															</Button>
															<Button
																variant="ghost"
																size="icon"
																title="Upload Document"
																data-testid={`button-upload-${caseItem.id}`}
																onClick={() => openCaseWorkspace(caseItem.id, "documents")}
															>
																<Upload className="h-4 w-4" />
															</Button>
														</div>
													</TableCell>
												</TableRow>
											))}
										</TableBody>
									</Table>
								)}
							</CardContent>
						</Card>
					</TabsContent>

					<TabsContent value="earnings" className="mt-6">
						<div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
							<Card className="lg:col-span-2">
								<CardHeader>
									<CardTitle>Earnings Summary</CardTitle>
									<CardDescription>
										Your commission earnings from completed cases
									</CardDescription>
								</CardHeader>
								<CardContent>
									<div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
										<div className="p-4 bg-green-50 dark:bg-green-900/20 rounded-lg">
											<p className="text-sm text-muted-foreground">
												This Month
											</p>
											<p className="text-2xl font-bold text-green-600">
												₹{stats.thisMonthEarnings.toLocaleString()}
											</p>
										</div>
										<div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
											<p className="text-sm text-muted-foreground">
												Total Earnings
											</p>
											<p className="text-2xl font-bold text-blue-600">
												₹{stats.totalEarnings.toLocaleString()}
											</p>
										</div>
										<div className="p-4 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg">
											<p className="text-sm text-muted-foreground">Pending</p>
											<p className="text-2xl font-bold text-yellow-600">
												₹{(stats.pendingEarnings ?? 0).toLocaleString("en-IN")}
											</p>
										</div>
										<div className="p-4 bg-purple-50 dark:bg-purple-900/20 rounded-lg">
											<p className="text-sm text-muted-foreground">
												Avg per Case
											</p>
											<p className="text-2xl font-bold text-purple-600">
												₹
												{stats.completedCases > 0
													? Math.round(
															stats.totalEarnings / stats.completedCases,
														).toLocaleString("en-IN")
													: 0}
											</p>
										</div>
									</div>

									{stats.monthlyEarnings &&
									stats.monthlyEarnings.some((m) => m.earnings > 0) ? (
										<div className="h-64 w-full border rounded-lg p-3">
											<ResponsiveContainer width="100%" height="100%">
												<BarChart data={stats.monthlyEarnings}>
													<CartesianGrid strokeDasharray="3 3" opacity={0.2} />
													<XAxis dataKey="month" fontSize={12} />
													<YAxis fontSize={12} />
													<Tooltip
														formatter={(val: number) => [
															`₹${Number(val).toLocaleString("en-IN")}`,
															"Earnings",
														]}
													/>
													<Bar
														dataKey="earnings"
														fill="#10b981"
														radius={[4, 4, 0, 0]}
													/>
												</BarChart>
											</ResponsiveContainer>
										</div>
									) : (
										<div className="text-center py-8 text-muted-foreground border rounded-lg">
											<BarChart3 className="h-12 w-12 mx-auto mb-3 opacity-50" />
											<p className="text-sm">
												No completed billing recorded in the last 6 months yet
											</p>
										</div>
									)}
								</CardContent>
							</Card>

							<Card>
								<CardHeader>
									<CardTitle>Fee Structure</CardTitle>
									<CardDescription>
										Your base fees by service type
									</CardDescription>
								</CardHeader>
								<CardContent className="space-y-3">
									<div className="flex justify-between items-center p-3 bg-muted rounded-lg">
										<span>ITR-1</span>
										<span className="font-semibold font-mono">
											₹{feeSchedule.baseFeeItr1.toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between items-center p-3 bg-muted rounded-lg">
										<span>ITR-2</span>
										<span className="font-semibold font-mono">
											₹{feeSchedule.baseFeeItr2.toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between items-center p-3 bg-muted rounded-lg">
										<span>ITR-3</span>
										<span className="font-semibold font-mono">
											₹{feeSchedule.baseFeeItr3.toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between items-center p-3 bg-muted rounded-lg">
										<span>ITR-4</span>
										<span className="font-semibold font-mono">
											₹{feeSchedule.baseFeeItr4.toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between items-center p-3 bg-muted rounded-lg">
										<span>GST (Monthly)</span>
										<span className="font-semibold font-mono">
											₹{feeSchedule.baseFeeGstMonthly.toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between items-center p-3 bg-muted rounded-lg">
										<span>Form 15CB</span>
										<span className="font-semibold font-mono">
											₹{feeSchedule.baseFeeForm15cb.toLocaleString("en-IN")}
										</span>
									</div>
									<Separator />
									<Button
										variant="outline"
										className="w-full"
										data-testid="button-update-fees"
										onClick={() => {
											setFeeDraft(feeSchedule);
											setFeesDialogOpen(true);
										}}
									>
										Update Fee Structure
									</Button>
								</CardContent>
							</Card>
						</div>
					</TabsContent>

					<TabsContent value="performance" className="mt-6">
						<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
							<Card>
								<CardHeader>
									<CardTitle>Performance Metrics</CardTitle>
									<CardDescription>
										Your key performance indicators
									</CardDescription>
								</CardHeader>
								<CardContent className="space-y-6">
									<div className="space-y-2">
										<div className="flex justify-between text-sm">
											<span>Case Completion Rate</span>
											<span className="font-medium">
												{stats.activeCases + stats.completedCases > 0
													? Math.round(
															(stats.completedCases /
																(stats.activeCases + stats.completedCases)) *
																100,
														)
													: 100}
												%
											</span>
										</div>
										<Progress
											value={
												stats.activeCases + stats.completedCases > 0
													? (stats.completedCases /
															(stats.activeCases + stats.completedCases)) *
														100
													: 100
											}
											className="h-2"
										/>
									</div>

									<div className="space-y-2">
										<div className="flex justify-between text-sm">
											<span>Capacity Utilization</span>
											<span className="font-medium">{utilizationRate}%</span>
										</div>
										<Progress value={utilizationRate} className="h-2" />
									</div>

									<div className="space-y-2">
										<div className="flex justify-between text-sm">
											<span>Client Satisfaction</span>
											<span className="font-medium">
												{((stats.avgRating / 5) * 100).toFixed(0)}%
											</span>
										</div>
										<Progress
											value={(stats.avgRating / 5) * 100}
											className="h-2"
										/>
									</div>
								</CardContent>
							</Card>

							<Card>
								<CardHeader>
									<CardTitle>Achievements</CardTitle>
									<CardDescription>Your milestones and badges</CardDescription>
								</CardHeader>
								<CardContent>
									<div className="grid grid-cols-2 gap-4">
										<div className="flex items-center gap-3 p-3 border rounded-lg">
											<div className="p-2 bg-yellow-100 dark:bg-yellow-900/30 rounded-full">
												<Star className="h-5 w-5 text-yellow-600" />
											</div>
											<div>
												<p className="font-medium">Top Rated</p>
												<p className="text-xs text-muted-foreground">
													5.0 Rating
												</p>
											</div>
										</div>

										<div className="flex items-center gap-3 p-3 border rounded-lg">
											<div className="p-2 bg-green-100 dark:bg-green-900/30 rounded-full">
												<CheckCircle2 className="h-5 w-5 text-green-600" />
											</div>
											<div>
												<p className="font-medium">Verified</p>
												<p className="text-xs text-muted-foreground">
													ICAI Verified
												</p>
											</div>
										</div>

										<div className="flex items-center gap-3 p-3 border rounded-lg">
											<div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-full">
												<Target className="h-5 w-5 text-blue-600" />
											</div>
											<div>
												<p className="font-medium">Goal Setter</p>
												<p className="text-xs text-muted-foreground">
													{stats.completedCases}+ Cases
												</p>
											</div>
										</div>

										<div className="flex items-center gap-3 p-3 border rounded-lg">
											<div className="p-2 bg-purple-100 dark:bg-purple-900/30 rounded-full">
												<Award className="h-5 w-5 text-purple-600" />
											</div>
											<div>
												<p className="font-medium">Expert</p>
												<p className="text-xs text-muted-foreground">
													{profile?.membershipType || "ACA"}
												</p>
											</div>
										</div>
									</div>
								</CardContent>
							</Card>
						</div>
					</TabsContent>
					<TabsContent value="clients" className="mt-6 space-y-6">
						<CAIndividualClientsPanel
							partnerId={partnerId}
							globalAy={globalAy}
							onOpenCaseWorkspace={openCaseWorkspace}
							onOpenClient360={openClient360}
							onSwitchToCompanies={() => setActiveTab("companies")}
							onOpenInviteDialog={() => setInviteOpen(true)}
						/>

						{/* Invite Client Dialog (triggered from CAIndividualClientsPanel) */}
						<Dialog
							open={inviteOpen}
							onOpenChange={(v) => {
								setInviteOpen(v);
								if (!v) {
									setInviteLink("");
									setInviteName("");
									setInviteEmail("");
									setInviteMobile("");
								}
							}}
						>
							<DialogContent className="sm:max-w-md">
									<DialogHeader>
										<DialogTitle className="flex items-center gap-2">
											<UserPlus className="h-5 w-5 text-violet-600" />
											Invite a Client
										</DialogTitle>
									</DialogHeader>

									{!inviteLink ? (
										<div className="space-y-4 pt-2">
											<p className="text-sm text-muted-foreground">
												Generate a personalised invite link to share with your
												client. They'll land directly on the ITR filing page
												attributed to you.
											</p>
											<div className="space-y-3">
												<div>
													<Label htmlFor="invite-name">Client Name</Label>
													<Input
														id="invite-name"
														placeholder="Rajesh Kumar"
														value={inviteName}
														onChange={(e) => setInviteName(e.target.value)}
														data-testid="input-invite-name"
													/>
												</div>
												<div>
													<Label htmlFor="invite-email">Email Address</Label>
													<Input
														id="invite-email"
														type="email"
														placeholder="rajesh@example.com"
														value={inviteEmail}
														onChange={(e) => setInviteEmail(e.target.value)}
														data-testid="input-invite-email"
													/>
												</div>
												<div>
													<Label htmlFor="invite-mobile">
														Mobile Number (optional)
													</Label>
													<Input
														id="invite-mobile"
														placeholder="9876543210"
														value={inviteMobile}
														onChange={(e) => setInviteMobile(e.target.value)}
														data-testid="input-invite-mobile"
													/>
												</div>
											</div>
											<Button
												className="w-full gap-2"
												disabled={
													(!inviteEmail && !inviteMobile) ||
													inviteMutation.isPending
												}
												onClick={() =>
													inviteMutation.mutate({
														name: inviteName,
														email: inviteEmail,
														mobile: inviteMobile,
													})
												}
												data-testid="btn-generate-invite"
											>
												{inviteMutation.isPending ? (
													<RefreshCw className="h-4 w-4 animate-spin" />
												) : (
													<Link2 className="h-4 w-4" />
												)}
												Generate Invite Link
											</Button>
										</div>
									) : (
										<div className="space-y-4 pt-2">
											<div className="flex items-center gap-2 text-green-600 dark:text-green-400">
												<CheckCircle className="h-5 w-5" />
												<span className="font-medium">Invite link ready!</span>
											</div>
											<p className="text-sm text-muted-foreground">
												Share this link with{" "}
												<strong>
													{inviteName || inviteEmail || inviteMobile}
												</strong>
												. When they sign up and file through this link, the case
												will be tracked under your CA dashboard.
											</p>
											<div className="flex gap-2">
												<Input
													ref={linkRef}
													value={inviteLink}
													readOnly
													className="font-mono text-xs"
													data-testid="input-invite-link"
												/>
												<Button
													variant="outline"
													size="icon"
													onClick={() => {
														navigator.clipboard.writeText(inviteLink);
														toast({
															title: "Copied!",
															description: "Invite link copied to clipboard.",
														});
													}}
													data-testid="btn-copy-link"
												>
													<Copy className="h-4 w-4" />
												</Button>
											</div>
											<Button
												variant="outline"
												className="w-full"
												onClick={() => {
													setInviteLink("");
													setInviteName("");
													setInviteEmail("");
													setInviteMobile("");
												}}
											>
												Invite Another Client
											</Button>
										</div>
									)}
								</DialogContent>
							</Dialog>

						{/* Summary cards */}
						<div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
							<Card>
								<CardContent className="pt-5">
									<p className="text-sm text-muted-foreground">Total Clients</p>
									<p className="text-3xl font-bold mt-1">
										{clientsData?.clients?.length ?? 0}
									</p>
								</CardContent>
							</Card>
							<Card>
								<CardContent className="pt-5">
									<p className="text-sm text-muted-foreground">Active Cases</p>
									<p className="text-3xl font-bold mt-1 text-blue-600 dark:text-blue-400">
										{clientsData?.clients?.reduce(
											(s, c) => s + c.activeCases,
											0,
										) ?? 0}
									</p>
								</CardContent>
							</Card>
							<Card>
								<CardContent className="pt-5">
									<p className="text-sm text-muted-foreground">
										Total Fees Billed
									</p>
									<p className="text-3xl font-bold mt-1 text-green-600 dark:text-green-400">
										₹
										{(
											clientsData?.clients?.reduce(
												(s, c) => s + c.totalFees,
												0,
											) ?? 0
										).toLocaleString("en-IN")}
									</p>
								</CardContent>
							</Card>
						</div>

						{/* Client table */}
						{clientsLoading ? (
							<div className="flex justify-center py-12">
								<RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
							</div>
						) : !clientsData?.clients?.length ? (
							<Card>
								<CardContent className="py-16 text-center">
									<Users className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
									<h3 className="font-semibold text-lg mb-2">No clients yet</h3>
									<p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
										Use the "Invite Client" button above to share a personalised
										link. When a client files through your link, they'll appear
										here.
									</p>
									<Button onClick={() => setInviteOpen(true)} className="gap-2">
										<UserPlus className="h-4 w-4" />
										Invite Your First Client
									</Button>
								</CardContent>
							</Card>
						) : (
							<Card>
								<div className="p-4 pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-3">
									<div>
										<h4 className="text-sm font-semibold">Client Directory</h4>
										<p className="text-xs text-muted-foreground">Manage client relationships, filings, and billed revenue</p>
									</div>
									<TableDensityToggle density={clientsDensity} onDensityChange={setClientsDensity} />
								</div>
								<Table density={clientsDensity}>
									<TableHeader>
										<TableRow>
											<TableHead>Client</TableHead>
											<TableHead className="text-center">Total Cases</TableHead>
											<TableHead className="text-center">Active</TableHead>
											<TableHead className="text-center">Completed</TableHead>
											<TableHead className="text-right">Fees Billed</TableHead>
											<TableHead>Latest Status</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{clientsData.clients.map((client) => (
											<TableRow key={client.clientId}>
												<TableCell>
													<div className="flex items-center gap-3">
														<Avatar className="h-8 w-8">
															<AvatarFallback className="text-xs bg-violet-100 dark:bg-violet-900 text-violet-700 dark:text-violet-300">
																{(client.name || "C").charAt(0).toUpperCase()}
															</AvatarFallback>
														</Avatar>
														<div>
															<p className="font-medium text-sm">
																{client.name}
															</p>
															<p className="text-xs text-muted-foreground">
																{client.email}
															</p>
														</div>
													</div>
												</TableCell>
												<TableCell className="text-center font-mono tabular-nums font-medium">
													{client.totalCases}
												</TableCell>
												<TableCell className="text-center">
													<Badge
														variant="secondary"
														className="bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-mono tabular-nums"
													>
														{client.activeCases}
													</Badge>
												</TableCell>
												<TableCell className="text-center">
													<Badge
														variant="secondary"
														className="bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 font-mono tabular-nums"
													>
														{client.completedCases}
													</Badge>
												</TableCell>
												<TableCell className="text-right font-mono tabular-nums font-semibold">
													₹{client.totalFees.toLocaleString("en-IN")}
												</TableCell>
												<TableCell>
													<Badge
														variant="outline"
														className="capitalize text-xs"
													>
														{(client.latestStatus || "").replace(/_/g, " ")}
													</Badge>
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							</Card>
						)}
					</TabsContent>

					<TabsContent value="certifications" className="mt-6">
						<CACertificationsPanel partnerId={partnerId} caProfile={dashboardData?.profile} />
					</TabsContent>

					<TabsContent value="notices" className="mt-6">
						<CANoticeResolutionPanel
							caProfile={dashboardData?.profile}
							partnerId={partnerId}
						/>
					</TabsContent>
					<TabsContent value="ai_copilot" className="mt-6">
						<CAScrutinyShieldAndCopilotPanel
							partnerId={partnerId}
							globalAy={globalAy}
						/>
					</TabsContent>

					<TabsContent value="advance_tax" className="mt-6">
						<CAAdvanceTaxPanel />
					</TabsContent>

					<TabsContent value="gst" className="mt-6">
						<CAGstPanel />
					</TabsContent>

					<TabsContent value="msme" className="mt-6">
						<CAMsmePanel />
					</TabsContent>

					<TabsContent value="radar" className="mt-6">
						<CAComplianceRadarPanel />
					</TabsContent>

					<TabsContent value="practice_saas" className="mt-6">
						<CAPracticeSaasPanel />
					</TabsContent>

					<TabsContent value="governance" className="mt-6">
						<CAFirmGovernancePanel
							partnerId={partnerId}
							caProfile={dashboardData?.profile}
						/>
					</TabsContent>

					<TabsContent value="assurance" className="mt-0 space-y-6">
						<CAAssurancePanel
							partnerId={partnerId}
							caProfile={dashboardData?.profile}
						/>
					</TabsContent>

					<TabsContent value="international" className="mt-6">
						<CAInternationalDeskPanel />
					</TabsContent>

					<TabsContent value="companies" className="mt-6">
						<CACompanyCompliancePanel />
					</TabsContent>

					<TabsContent value="revised_itr" className="mt-6">
						<CARevisedItrPanel
							partnerId={partnerId}
							cases={cases}
							onCaseUpdated={() => {
								qc.invalidateQueries({
									queryKey: [`/api/ca/cases/${partnerId}`],
								});
								qc.invalidateQueries({
									queryKey: [`/api/ca/dashboard/${partnerId}`],
								});
								qc.invalidateQueries({
									queryKey: ["/api/ca/individual-clients"],
								});
							}}
						/>
					</TabsContent>

					<TabsContent value="three_way_recon" className="mt-6">
						<Card>
							<CardHeader>
								<CardTitle className="flex items-center gap-2 text-lg">
									<Scale className="h-5 w-5 text-indigo-600" />
									AIS / TIS / Form 26AS — 3-Way Reconciliation Workbench
								</CardTitle>
								<CardDescription>
									Compare ITD AIS/TIS JSON exports, Form 26AS TDS/TCS credits,
									and Books/ITR figures side-by-side to catch s.143(1)(a)
									omission risks and lock snapshots to 8-year working papers.
								</CardDescription>
							</CardHeader>
							<CardContent>
								<CAThreeWayReconWorkbench
									partnerId={partnerId}
									defaultAssessmentYear={globalAy}
								/>
							</CardContent>
						</Card>
					</TabsContent>

					<TabsContent value="regime_cg" className="mt-6">
						<CARegimeAndCgWorkbench defaultAssessmentYear={globalAy} />
					</TabsContent>
						</div>
					</div>
				</Tabs>
			</div>

			<CAClient360Drawer
				open={client360Open}
				onOpenChange={setClient360Open}
				partnerId={partnerId}
				globalAy={globalAy}
				client={client360Target}
				onOpenCaseWorkspace={openCaseWorkspace}
			/>

			<CACommandPaletteDialog
				open={commandOpen}
				onOpenChange={setCommandOpen}
				partnerId={partnerId}
				navItems={COCKPIT_NAV_GROUPS.flatMap((g) =>
					g.items.map((it) => ({
						value: it.value,
						label: it.label,
						group: g.group,
					})),
				)}
				onSelectTab={setActiveTab}
				onSelectIndividual={(ind) =>
					openClient360({
						id: ind.id,
						fullName: ind.fullName,
						maskedPan: ind.maskedPan,
						taxpayerCategory: ind.taxpayerCategory,
						residentialStatus: ind.residentialStatus,
						consentStatus: ind.consentStatus,
						email: ind.email,
						mobile: ind.mobile,
						defaultItrForm: ind.defaultItrForm,
						assessmentYear: ind.assessmentYear,
					})
				}
				onSelectCompany={() => setActiveTab("companies")}
				onSelectCase={(caseId) => openCaseWorkspace(caseId, "computation")}
			/>

			<CaseWorkspaceDrawer
				caseId={selectedCaseId}
				partnerId={partnerId}
				isOpen={workspaceOpen}
				onClose={() => setWorkspaceOpen(false)}
				initialTab={workspaceTab}
				onCaseUpdated={() => {
					qc.invalidateQueries({ queryKey: [`/api/ca/cases/${partnerId}`] });
					qc.invalidateQueries({ queryKey: [`/api/ca/dashboard/${partnerId}`] });
					qc.invalidateQueries({ queryKey: ["/api/ca/individual-clients"] });
				}}
			/>

			{/* Edit Fee Structure Dialog */}
			<Dialog open={feesDialogOpen} onOpenChange={setFeesDialogOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Update Fee Structure (INR)</DialogTitle>
					</DialogHeader>
					<div className="grid grid-cols-2 gap-3 py-2">
						{(
							[
								["baseFeeItr1", "ITR-1"],
								["baseFeeItr2", "ITR-2"],
								["baseFeeItr3", "ITR-3"],
								["baseFeeItr4", "ITR-4"],
								["baseFeeGstMonthly", "GST (Monthly)"],
								["baseFeeNoticeReply", "Notice Reply"],
								["baseFeeForm15cb", "Form 15CB"],
							] as Array<[keyof FeeSchedule, string]>
						).map(([key, label]) => (
							<div key={key}>
								<Label htmlFor={`fee-${key}`} className="text-xs">
									{label}
								</Label>
								<Input
									id={`fee-${key}`}
									type="number"
									min={0}
									value={feeDraft[key]}
									onChange={(e) =>
										setFeeDraft((prev) => ({
											...prev,
											[key]: Number(e.target.value || 0),
										}))
									}
									className="h-8 text-xs mt-1 font-mono"
								/>
							</div>
						))}
					</div>
					<Button
						className="w-full"
						disabled={updateFeesMutation.isPending}
						onClick={() => updateFeesMutation.mutate(feeDraft)}
					>
						{updateFeesMutation.isPending ? "Saving..." : "Save Fee Structure"}
					</Button>
				</DialogContent>
			</Dialog>

			{/* Practice Settings Dialog */}
			<Dialog open={settingsDialogOpen} onOpenChange={setSettingsDialogOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Practice Settings</DialogTitle>
					</DialogHeader>
					<div className="space-y-3 py-2">
						<div>
							<Label htmlFor="settings-firm" className="text-xs">
								Firm Name
							</Label>
							<Input
								id="settings-firm"
								value={settingsDraft.caFirmName}
								onChange={(e) =>
									setSettingsDraft((prev) => ({
										...prev,
										caFirmName: e.target.value,
									}))
								}
								placeholder="e.g. Mohanty & Associates"
								className="h-9 text-sm mt-1"
							/>
						</div>
						<div className="grid grid-cols-2 gap-3">
							<div>
								<Label htmlFor="settings-max-cases" className="text-xs">
									Max Cases / Month
								</Label>
								<Input
									id="settings-max-cases"
									type="number"
									min={1}
									max={1000}
									value={settingsDraft.caMaxCasesPerMonth}
									onChange={(e) =>
										setSettingsDraft((prev) => ({
											...prev,
											caMaxCasesPerMonth: Number(e.target.value || 50),
										}))
									}
									className="h-9 text-sm mt-1"
								/>
							</div>
							<div>
								<Label className="text-xs">Response SLA</Label>
								<Select
									value={settingsDraft.caResponseTime}
									onValueChange={(v) =>
										setSettingsDraft((prev) => ({
											...prev,
											caResponseTime: v as "4h" | "12h" | "24h" | "48h",
										}))
									}
								>
									<SelectTrigger className="h-9 text-sm mt-1">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="4h">4 hours</SelectItem>
										<SelectItem value="12h">12 hours</SelectItem>
										<SelectItem value="24h">24 hours</SelectItem>
										<SelectItem value="48h">48 hours</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
						<div>
							<Label htmlFor="settings-bio" className="text-xs">
								Practice Bio
							</Label>
							<Textarea
								id="settings-bio"
								rows={3}
								value={settingsDraft.caBio}
								onChange={(e) =>
									setSettingsDraft((prev) => ({
										...prev,
										caBio: e.target.value,
									}))
								}
								placeholder="Brief summary of your practice & specializations"
								className="text-sm mt-1"
							/>
						</div>
					</div>
					<Button
						className="w-full"
						disabled={updateProfileMutation.isPending}
						onClick={() => updateProfileMutation.mutate(settingsDraft)}
					>
						{updateProfileMutation.isPending
							? "Saving..."
							: "Save Practice Settings"}
					</Button>
				</DialogContent>
			</Dialog>
		</div>
	);
}
