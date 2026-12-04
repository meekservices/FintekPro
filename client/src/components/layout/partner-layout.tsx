import { useAuth } from "@/hooks/useAuth";
import { Link, useLocation } from "wouter";
import { PortalLogo } from "@/components/portal/PortalLogo";
import { FloatingChatWidget } from "@/components/FloatingChatWidget";
import { Button } from "@/components/ui/button";
import { getPortalQueryParams, useSubdomain } from "@/hooks/useSubdomain";
import {
	Home,
	Bell,
	LogOut,
	Menu,
	X,
	Settings,
	Users,
	HelpCircle,
	UserCheck,
	Wallet,
	ChevronDown,
	ChevronRight,
	AlertCircle,
	GitBranch,
	Receipt,
	UserCircle,
	Briefcase,
	TrendingUp,
	LineChart,
	DollarSign,
	UserCog,
	Palette,
	ShieldCheck,
	Headphones,
	Target,
	MessageSquare,
	Megaphone,
	Building2,
	Send,
	Scale,
	BookOpen,
	Gavel,
	Compass,
	FileText,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Badge } from "@/components/ui/badge";
import { MobileBottomNav } from "./mobile-bottom-nav";

interface PartnerLayoutProps {
	children: React.ReactNode;
}

interface NavItem {
	title: string;
	href?: string;
	icon: LucideIcon;
	description: string;
	badge?: string;
	children?: { title: string; href: string; description?: string }[];
}

interface NavSection {
	id: string;
	section: string;
	items: NavItem[];
}

const partnerNavSections: NavSection[] = [
	{
		id: "overview",
		section: "Overview",
		items: [
			{
				title: "Practice Dashboard",
				href: "/partner-portal",
				icon: Home,
				description: "Key metrics, filings & revenue overview",
			},
			{
				title: "Ask Iris (CA & CS Co-pilot)",
				href: "/partner/chat",
				icon: MessageSquare,
				description: "Iris by FintekPro tax, ROC & advisory assistant",
			},
		],
	},
	{
		id: "ca-services",
		section: "CA & CS Professional Services",
		items: [
			{
				title: "CA & CS Dashboard",
				href: "/partner/ca-dashboard",
				icon: Briefcase,
				description: "Audit cases, ROC/MCA filings & professional earnings",
			},
			{
				title: "Client Matters & Filings",
				href: "/partner/ca-clients",
				icon: UserCog,
				description: "Manage CA & CS assigned client cases",
			},
			{
				title: "CA & CS Management",
				href: "/partner/ca-management",
				icon: UserCheck,
				description: "Onboard CAs & CSs and assign matters",
			},
			{
				title: "Professional Support",
				href: "/partner/ca-support",
				icon: Headphones,
				description: "Technical, tax & secretarial assistance",
			},
		],
	},
	{
		id: "marketing-growth",
		section: "Practice Growth & Marketing",
		items: [
			{
				title: "Marketing Studio",
				href: "/partner/bulk-communication",
				icon: Megaphone,
				description: "Tax season alerts, advance tax & client acquisition campaigns",
				badge: "Growth",
			},
			{
				title: "Client Leads & Inquiries",
				href: "/partner/leads",
				icon: Target,
				description: "Track & convert audit, tax & corporate advisory leads",
				badge: "Active",
			},
			{
				title: "Corporate Prospects",
				href: "/partner/lead-prospecting",
				icon: Building2,
				description: "MCA director intelligence & corporate tax prospects",
				badge: "Cold",
			},
		],
	},
	{
		id: "partner-network",
		section: "Professional Network",
		items: [
			{
				title: "My Team",
				href: "/partner/my-team?tab=team",
				icon: GitBranch,
				description: "Associate CAs, CSs, articled staff & revenue splits",
			},
			{
				title: "Professional Payouts",
				href: "/partner/payouts",
				icon: DollarSign,
				description: "Fee payouts, disbursements & settlements",
			},
		],
	},
	{
		id: "earnings",
		section: "Earnings & Compliance",
		items: [
			{
				title: "Revenue Sheet",
				href: "/partner/revenue-sheet",
				icon: Receipt,
				description: "Case-wise monthly earnings",
			},
			{
				title: "Payout Statement",
				href: "/partner-portal?tab=statement",
				icon: Wallet,
				description: "Auditable payout records",
			},
			{
				title: "Earnings Model",
				href: "/partner-portal?tab=earnings",
				icon: TrendingUp,
				description: "How your earnings are calculated",
			},
			{
				title: "Compliance",
				href: "/partner-portal?tab=compliance",
				icon: ShieldCheck,
				description: "Regulatory disclosures & obligations",
			},
		],
	},
	{
		id: "account",
		section: "Account",
		items: [
			{
				title: "My Profile",
				href: "/partner/my-profile",
				icon: UserCircle,
				description: "Credentials, KYC & bank details",
			},
			{
				title: "Support",
				href: "/partner-portal?tab=support",
				icon: HelpCircle,
				description: "Your support requests",
			},
			{
				title: "Settings",
				href: "/settings",
				icon: Settings,
				description: "Password, PIN & security",
			},
			{
				title: "Theme & Display",
				href: "/theme-settings",
				icon: Palette,
				description: "Preferences & visual customization",
			},
		],
	},
];

export function PartnerLayout({ children }: PartnerLayoutProps) {
	const { user, isLoading } = useAuth();
	const { isCaPortal } = useSubdomain();
	const [location] = useLocation();
	const [sidebarOpen, setSidebarOpen] = useState(true);
	const [expandedItems, setExpandedItems] = useState<string[]>([]);

	const { data: caStatus } = useQuery<{ isCaQualified: boolean }>({
		queryKey: ["/api/partner/ca-status"],
		enabled: !!user,
		staleTime: 5 * 60 * 1000,
	});
	const isCaQualified = caStatus?.isCaQualified ?? false;

	const { data: deskStatusData } = useQuery<{
		success: boolean;
		data: {
			mode: "TEST_SANDBOX" | "PRODUCTION_LIVE";
			tier: "TIER_1_BASIC_LEAD_GEN" | "TIER_2_EXECUTION_READY" | "TIER_3_FULL_POWERHOUSE";
			config: {
				isAmfiMfdActive: boolean;
				isUpstoxDirectActive: boolean;
				isBondDistributionActive: boolean;
				isAlpacaUsActive: boolean;
				isSebiRiaActive: boolean;
			};
		};
	}>({
		queryKey: ["/api/admin/desks/status"],
		staleTime: 60 * 1000,
	});
	const deskStatus = deskStatusData?.data;

	const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
	const isAdminRole =
		roles.includes("admin") ||
		roles.includes("superadmin") ||
		roles.includes("super_admin");
	const isAdvocateRole = roles.includes("advocate");
	const isCaRole =
		isCaQualified ||
		roles.includes("ca") ||
		roles.includes("chartered_accountant");
	const isCsRole =
		roles.includes("cs") ||
		roles.includes("company_secretary");

	const accountSection =
		partnerNavSections.find((s) => s.id === "account") || partnerNavSections[partnerNavSections.length - 1];

	const advocateNavSections: NavSection[] = [
		{
			id: "advocate-practice",
			section: "Advocate Legal Portal",
			items: [
				{
					title: "AI Problem Solver",
					href: "/legal-library?view=problem-solver",
					icon: Scale,
					description: "Civil, Criminal, Commercial & Writ strategy solver",
					badge: "BCI",
				},
				{
					title: "Bare Acts & BNS/IPC Crosswalk",
					href: "/legal-library?view=statutes",
					icon: BookOpen,
					description: "BNS/BNSS/BSA <-> IPC/CrPC/IEA, CPC, NI Act, IBC & SEBI",
				},
				{
					title: "Precedents & Citator",
					href: "/legal-library?view=precedents",
					icon: Gavel,
					description: "SC/HC digest with Good Law & Overruled status",
				},
				{
					title: "Playbooks & Limitation",
					href: "/legal-library?view=playbooks",
					icon: Compass,
					description: "Procedural playbooks & Limitation Act calculator",
				},
				{
					title: "Pleading & Notice Drafter",
					href: "/legal-library?view=drafter",
					icon: FileText,
					description: "Bail pleas, quashing, Sec 138 notices & plaints",
				},
				{
					title: "My Matters & Hearing Diary",
					href: "/legal-library?view=matters",
					icon: Briefcase,
					description: "Private advocate docket & hearing tracker",
				},
			],
		},
		accountSection,
	];

	const caRoleNavSections: NavSection[] = [
		{
			id: "ca-practice",
			section: "CA Practice Portal",
			items: [
				{
					title: "CA Practice Dashboard",
					href: "/ca",
					icon: Briefcase,
					description: "Assigned ITR, 3CD tax audit & certification cases",
				},
				{
					title: "Tax Law & 3CD Audit Hub",
					href: "/tax-law",
					icon: BookOpen,
					description: "Income-tax Act, Form 3CD & Notice Advisor",
				},
				{
					title: "Legal Reference Library",
					href: "/legal-library?view=statutes",
					icon: Scale,
					description: "Bare Acts, Citator & Limitation reference",
				},
				{
					title: "Professional Support",
					href: "/ca-support",
					icon: Headphones,
					description: "Technical & tax support tickets",
				},
			],
		},
		accountSection,
	];

	const csRoleNavSections: NavSection[] = [
		{
			id: "cs-practice",
			section: "CS Corporate Governance Portal",
			items: [
				{
					title: "CS Corporate & ROC Desk",
					href: "/cs",
					icon: Building2,
					description: "Companies Act, Rule 11UA FMV & SEBI/MCA modules",
				},
				{
					title: "Legal Reference Library",
					href: "/legal-library?view=statutes",
					icon: Scale,
					description: "Bare Acts, IBC, Arbitration & Citator reference",
				},
			],
		},
		accountSection,
	];

	const isCaOrCs = isCaRole || isCsRole || roles.includes("partner") || isAdminRole;

	const caOnlySections = ["CA & CS Professional Services", "CA Services"];
	let visibleNavSections = partnerNavSections.filter(
		(s) => !caOnlySections.includes(s.section) || isCaOrCs,
	);

	if (isCaPortal || (isAdvocateRole && !isAdminRole && !roles.includes("partner"))) {
		if (isAdminRole) {
			visibleNavSections = [
				caRoleNavSections[0],
				csRoleNavSections[0],
				advocateNavSections[0],
				accountSection,
			];
		} else if (isAdvocateRole && !isCaRole && !isCsRole) {
			visibleNavSections = advocateNavSections;
		} else if (isCsRole && !isCaRole && !isAdvocateRole) {
			visibleNavSections = csRoleNavSections;
		} else if (isCaRole) {
			visibleNavSections = caRoleNavSections;
		}
	}

	const toggleExpanded = (title: string) => {
		setExpandedItems((prev) =>
			prev.includes(title) ? prev.filter((t) => t !== title) : [...prev, title],
		);
	};

	const logoutMutation = useMutation({
		mutationFn: () => apiRequest("/api/logout", { method: "POST" }),
		onSuccess: () => {
			// Clear all client-side auth artifacts so X-Session-ID cannot re-authenticate
			try {
				localStorage.removeItem("fintekpro_sid");
			} catch {}
			try {
				sessionStorage.removeItem("fintekpro_was_authenticated");
			} catch {}
			// Hard redirect to auth page on the correct subdomain
			window.location.href = "/auth" + getPortalQueryParams();
		},
	});

	if (isLoading) {
		return (
			<div className="min-h-screen bg-indigo-950 flex items-center justify-center">
				<div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-violet-500" />
			</div>
		);
	}

	if (!user) {
		if (typeof window !== "undefined") {
			window.location.href = "/auth" + getPortalQueryParams();
		}
		return (
			<div className="min-h-screen bg-indigo-950 flex items-center justify-center">
				<div className="text-center">
					<div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-violet-500 mx-auto mb-4" />
					<p className="text-indigo-300">Redirecting to login...</p>
				</div>
			</div>
		);
	}

	const isCaPortalAuthorized =
		isCaRole ||
		isCsRole ||
		isAdvocateRole ||
		isAdminRole;

	const isPartner = isCaPortal
		? isCaPortalAuthorized
		: isCaPortalAuthorized ||
			user.roles?.includes("partner") ||
			user.roles?.includes("master_agent") ||
			user.roles?.includes("sub_agent") ||
			user.roles?.includes("agent");

	if (!isPartner) {
		return (
			<div className="min-h-screen bg-gradient-to-br from-red-50 to-orange-50 dark:from-red-950 dark:to-orange-950 flex items-center justify-center p-4">
				<div className="bg-background rounded-lg shadow-xl p-8 max-w-md w-full text-center">
					<AlertCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
					<h1 className="text-2xl font-bold text-foreground mb-2">
						Access Denied
					</h1>
					<p className="text-muted-foreground mb-2">
						{isCaPortal
							? "ca.fintekpro.com is restricted strictly to registered Chartered Accountants (CA), Company Secretaries (CS), and Advocates."
							: "This portal is restricted to registered Chartered Accountants (CAs), Company Secretaries (CSs), Advocates, and Professional Partners."}
					</p>
					{user.email && (
						<p className="text-sm text-muted-foreground mb-6">
							You are signed in as <strong>{user.email}</strong>, which does not
							have partner access.
						</p>
					)}
					<div className="space-y-3">
						<Button
							className="w-full"
							onClick={async () => {
								try {
									await fetch("/api/logout", {
										method: "POST",
										credentials: "include",
									});
								} catch {}
								window.location.href = "/auth";
							}}
						>
							Sign Out and Switch Account
						</Button>
						<Button
							asChild
							className="w-full bg-indigo-600 hover:bg-indigo-700 text-white"
						>
							<a href="/partner/register">Register as Partner</a>
						</Button>
						<Button variant="outline" asChild className="w-full">
							<a href="https://fintekpro.com">Go to Main Portal</a>
						</Button>
					</div>
				</div>
			</div>
		);
	}

	return (
		<div className="min-h-screen bg-indigo-950 text-white">
			<header className="bg-indigo-900 border-b border-indigo-800 sticky top-0 z-50">
				<div className="flex items-center justify-between px-4 py-3">
					<div className="flex items-center gap-4">
						<Button
							variant="ghost"
							size="icon"
							onClick={() => setSidebarOpen(!sidebarOpen)}
							className="text-indigo-300 hover:text-foreground"
						>
							{sidebarOpen ? (
								<X className="h-5 w-5" />
							) : (
								<Menu className="h-5 w-5" />
							)}
						</Button>
						<div className="flex items-center gap-3">
							<PortalLogo size="md" showTagline />
							<div className="hidden sm:block">
								<h1 className="text-sm font-bold text-foreground">
									FintekPro CA & CS
								</h1>
								<p className="text-[10px] text-indigo-300">
									Chartered Accountant & Company Secretary Portal
								</p>
							</div>
						</div>
					</div>

					<div className="flex items-center gap-4">
						{deskStatus && (
							<div className="flex items-center gap-2">
								{deskStatus.mode === "TEST_SANDBOX" ? (
									<Badge
										variant="outline"
										className="border-amber-500/50 bg-amber-500/10 text-amber-300 font-mono text-[11px] flex items-center gap-1.5 py-0.5 px-2"
										title="FintekPro Financial Services LLP operating in simulated test conditions"
									>
										<span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
										SANDBOX MODE
									</Badge>
								) : (
									<Badge
										variant="outline"
										className="border-emerald-500/50 bg-emerald-500/10 text-emerald-300 font-mono text-[11px] flex items-center gap-1.5 py-0.5 px-2"
										title="FintekPro Live Production Desk"
									>
										<span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
										LIVE PRODUCTION
									</Badge>
								)}
								<Badge
									variant="secondary"
									className="hidden lg:inline-flex bg-indigo-900/60 text-indigo-200 border border-indigo-700/50 text-[10px]"
								>
									{deskStatus.tier === "TIER_3_FULL_POWERHOUSE"
										? "Tier 3: Powerhouse"
										: deskStatus.tier === "TIER_2_EXECUTION_READY"
										? "Tier 2: Execution Ready"
										: "Tier 1: Lead Gen"}
								</Badge>
							</div>
						)}
						<Link href="/theme-settings">
							<Button
								variant="ghost"
								size="icon"
								className="text-indigo-300 hover:text-foreground"
								data-testid="btn-theme-settings"
								title="Theme & Accessibility"
							>
								<Settings className="h-5 w-5" />
							</Button>
						</Link>
						<Button
							variant="ghost"
							size="icon"
							className="text-indigo-300 hover:text-foreground relative"
						>
							<Bell className="h-5 w-5" />
						</Button>

						<div className="flex items-center gap-3 border-l border-indigo-800 pl-4">
							<div className="text-right">
								<p className="text-sm font-medium text-white">
									{user?.firstName && user?.lastName
										? `${user.firstName} ${user.lastName}`
										: user?.email?.split("@")[0] || "Partner"}
								</p>
								<p className="text-xs text-indigo-400 capitalize">
									{user?.roles?.includes("master_agent")
										? "Master Partner"
										: user?.roles?.includes("sales_support")
										? "Sales Support"
										: user?.roles?.includes("client_support")
										? "Client Support"
										: "Partner"}
								</p>
							</div>
							<Button
								variant="ghost"
								size="icon"
								asChild
								className="text-indigo-300 hover:text-emerald-400"
								data-testid="button-partner-advisor-portal"
								title="Advisor / Wealth Portal"
							>
								<a
									href="https://partner.fintekpro.com"
									title="Advisor / Wealth Portal"
									aria-label="Advisor / Wealth Portal"
								>
									<Briefcase className="h-5 w-5" />
									<span className="sr-only">Advisor / Wealth Portal</span>
								</a>
							</Button>
							<Button
								variant="ghost"
								size="icon"
								asChild
								className="text-indigo-300 hover:text-blue-400"
								data-testid="button-partner-client-portal"
								title="Client Portal"
							>
								<a
									href="https://fintekpro.com"
									title="Client Portal"
									aria-label="Client Portal"
								>
									<Home className="h-5 w-5" />
									<span className="sr-only">Client Portal</span>
								</a>
							</Button>
							{user?.roles?.some((r: string) => r === "admin" || r === "super_admin") && (
								<Button
									variant="ghost"
									size="icon"
									asChild
									className="text-indigo-300 hover:text-orange-400"
									data-testid="button-partner-admin-portal"
									title="Admin Panel"
								>
									<a
										href="https://admin.fintekpro.com"
										title="Admin Panel"
										aria-label="Admin Panel"
									>
										<ShieldCheck className="h-5 w-5" />
										<span className="sr-only">Admin Panel</span>
									</a>
								</Button>
							)}
							<Button
								variant="ghost"
								size="icon"
								onClick={() => logoutMutation.mutate()}
								className="text-indigo-300 hover:text-red-400"
								data-testid="button-partner-logout"
								title="Sign Out"
							>
								<LogOut className="h-5 w-5" />
							</Button>
						</div>
					</div>
				</div>
			</header>

			{deskStatus?.mode === "TEST_SANDBOX" && (
				<div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-xs text-amber-200 flex items-center justify-between">
					<div className="flex items-center gap-2">
						<AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
						<span>
							<strong>Test Sandbox Active:</strong> FintekPro Financial Services LLP is currently operating in test sandbox mode. Client orders, lead dispatches, and mock commissions are simulated.
						</span>
					</div>
					<span className="text-[10px] text-amber-300/80 font-mono hidden md:inline">
						Progressive Activation Desk v1.0
					</span>
				</div>
			)}

			<div className="flex min-h-0">
				{/* Mobile backdrop overlay */}
				{sidebarOpen && (
					<button
						type="button"
						aria-label="Close sidebar"
						className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 md:hidden border-none p-0 cursor-pointer"
						onClick={() => setSidebarOpen(false)}
					/>
				)}

				<aside
					className={cn(
						"bg-indigo-900 border-r border-indigo-800 transition-all duration-300 overflow-y-auto",
						"md:sticky md:top-[73px] md:h-[calc(100vh-73px)]",
						"max-md:fixed max-md:top-[73px] max-md:left-0 max-md:h-[calc(100vh-73px)] max-md:z-50 max-md:shadow-2xl",
						sidebarOpen
							? "md:w-72 max-md:w-72 max-md:translate-x-0"
							: "md:w-0 md:border-0 max-md:-translate-x-full max-md:w-72",
					)}
				>
					{sidebarOpen && (
						<nav className="p-4 space-y-4">
							{visibleNavSections.map((section) => (
								<div key={section.id}>
									<h3 className="px-3 mb-2 text-xs font-semibold text-indigo-400 uppercase tracking-wider">
										{section.section}
									</h3>
									<div className="space-y-1">
										{section.items.map((item) => {
											const Icon = item.icon;
											const itemHref = item.href || "";
											const itemPath = itemHref.split("?")[0];
											const itemQuery = itemHref.includes("?")
												? itemHref.split("?")[1]
												: null;
											const currentPath = location.split("?")[0];
											const currentQuery =
												typeof window !== "undefined"
													? window.location.search.slice(1)
													: "";
											const isActive =
												item.href &&
												(itemQuery
													? currentPath === itemPath &&
														currentQuery === itemQuery
													: location === itemHref || currentPath === itemPath);
											const hasChildren =
												item.children && item.children.length > 0;
											const isExpanded = expandedItems.includes(item.title);

											if (hasChildren) {
												return (
													<div key={item.title}>
														<button
															onClick={() => toggleExpanded(item.title)}
															className={cn(
																"w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-colors group text-left",
																"text-indigo-300 hover:bg-indigo-800 hover:text-white",
															)}
														>
															<Icon className="h-4 w-4 flex-shrink-0" />
															<span className="flex-1 text-sm font-medium text-indigo-200 group-hover:text-foreground">
																{item.title}
															</span>
															{isExpanded ? (
																<ChevronDown className="h-4 w-4 text-indigo-400" />
															) : (
																<ChevronRight className="h-4 w-4 text-indigo-400" />
															)}
														</button>
														{isExpanded && (
															<div className="ml-7 mt-1 space-y-1">
																{item.children!.map((child) => {
																	const hasQueryParam =
																		child.href.includes("?");
																	const childActive = hasQueryParam
																		? location === child.href
																		: location === child.href ||
																			location.startsWith(child.href);
																	return (
																		<Link
																			key={child.href}
																			href={child.href}
																			className={cn(
																				"block px-3 py-2 rounded-md text-sm transition-colors",
																				childActive
																					? "bg-violet-600 text-white"
																					: "text-indigo-400 hover:bg-indigo-800 hover:text-white",
																			)}
																		>
																			{child.title}
																		</Link>
																	);
																})}
															</div>
														)}
													</div>
												);
											}

											return (
												<Link
													key={item.href}
													href={item.href!}
													className={cn(
														"flex items-center gap-3 px-3 py-2 rounded-lg transition-colors group",
														isActive
															? "bg-violet-600 text-white"
															: "text-indigo-300 hover:bg-indigo-800 hover:text-white",
													)}
													data-testid={`link-partner-${item.href!.split("/").pop() || "home"}`}
												>
													<Icon className="h-4 w-4 flex-shrink-0" />
													<span
														className={cn(
															"text-sm font-medium flex-1",
															isActive
																? "text-foreground"
																: "text-indigo-200 group-hover:text-foreground",
														)}
													>
														{item.title}
													</span>
													{item.badge && (
														<Badge
															variant="outline"
															className="text-[10px] px-1.5 py-0 h-4 bg-violet-500/20 text-violet-300 border-violet-500/30 font-medium"
														>
															{item.badge}
														</Badge>
													)}
												</Link>
											);
										})}
									</div>
								</div>
							))}
						</nav>
					)}
				</aside>

				<main className="flex-1 min-w-0 overflow-x-hidden overflow-y-auto px-3 py-4 sm:p-6 pb-20 md:pb-6">
					<div className="w-full max-w-7xl mx-auto">{children}</div>
				</main>
			</div>

			<MobileBottomNav />
			<FloatingChatWidget />
		</div>
	);
}
