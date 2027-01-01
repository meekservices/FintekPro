import { Suspense } from "react";
import { Redirect, Route, Switch, Link } from "wouter";
import { LoadingState } from "@/components/LoadingState";
import { PartnerLayout } from "@/components/layout/partner-layout";
import { lazyWithRetry } from "@/lib/lazy-with-retry";
import { AIChat } from "@/routes/lazy-pages";
import { useAuth } from "@/hooks/useAuth";
import { useSubdomain } from "@/hooks/useSubdomain";
import { Button } from "@/components/ui/button";
import { ShieldAlert } from "lucide-react";
import AuthPage from "@/pages/auth-page";
import NotFound from "@/pages/not-found";

const CADashboard = lazyWithRetry(() => import("@/pages/ca-dashboard"));
const TaxLawHubPage = lazyWithRetry(() => import("@/pages/tax-law-hub"));
const LegalLibraryPortal = lazyWithRetry(
	() => import("@/pages/legal-library-portal"),
);

const AgentPortal = lazyWithRetry(() => import("@/pages/agent-portal"));
const AgentPayoutClaims = lazyWithRetry(
	() => import("@/pages/agent/payout-claims"),
);
const BiometricSettingsPage = lazyWithRetry(
	() => import("@/pages/biometric-settings"),
);
const Bonds = lazyWithRetry(() => import("@/pages/bonds"));
const CASupportDashboard = lazyWithRetry(
	() => import("@/pages/ca-support-dashboard"),
);
const AgentLeadPipeline = lazyWithRetry(
	() => import("@/pages/agent-lead-pipeline"),
);
const CASupportDetail = lazyWithRetry(
	() => import("@/pages/ca-support-detail"),
);
const DistributionPartnerPortal = lazyWithRetry(
	() => import("@/pages/distribution-partner-portal"),
);
const MutualFunds = lazyWithRetry(() => import("@/pages/mutual-funds"));
const OnboardingPage = lazyWithRetry(() => import("@/pages/onboarding"));
const PartnerAgentDashboard = lazyWithRetry(
	() => import("@/pages/partner-agent-dashboard"),
);
const PartnerCAManagement = lazyWithRetry(
	() => import("@/pages/partner-ca-management"),
);
const PartnerMyProfile = lazyWithRetry(
	() => import("@/pages/partner/my-profile"),
);
const PartnerPortal = lazyWithRetry(() => import("@/pages/partner-portal"));
const PartnerRegister = lazyWithRetry(() => import("@/pages/partner-register"));
const PartnerRevenueSheet = lazyWithRetry(
	() => import("@/pages/partner/revenue-sheet"),
);
const PartnerTeamManagement = lazyWithRetry(
	() => import("@/pages/partner-team-management"),
);
const Profile = lazyWithRetry(() => import("@/pages/profile"));
const PublicProposalPage = lazyWithRetry(
	() => import("@/pages/public-proposal"),
);
const SettingsPage = lazyWithRetry(() => import("@/pages/settings"));
const ThemeSettings = lazyWithRetry(() => import("@/pages/theme-settings"));
const Unlisted = lazyWithRetry(() => import("@/pages/unlisted"));
const VideoKYC = lazyWithRetry(() => import("@/pages/video-kyc"));
const PartnerCRM = lazyWithRetry(() => import("@/pages/agent-zoho-crm"));
const AgentBulkCommunication = lazyWithRetry(
	() => import("@/pages/agent-bulk-communication"),
);
const FestivalGreetingPreview = lazyWithRetry(
	() => import("@/pages/agent/festival-greeting-preview"),
);
const LeadProspecting = lazyWithRetry(
	() => import("@/pages/admin/lead-prospecting"),
);

function PartnerLoading() {
	return <LoadingState variant="partner-dashboard" />;
}

function PartnerShell({ children }: { children: React.ReactNode }) {
	return <PartnerLayout>{children}</PartnerLayout>;
}

function getNormalizedPortalRoles(user: any): string[] {
	const raw: string[] = Array.isArray(user?.roles)
		? user.roles
		: user?.role
			? [user.role]
			: [];
	const set = new Set(raw);
	if (set.has("chartered_accountant")) set.add("ca");
	if (set.has("company_secretary")) set.add("cs");
	if (set.has("super_admin")) set.add("superadmin");
	return Array.from(set);
}

function CaPortalRoleGate({
	allowed,
	portalName,
	children,
}: {
	allowed: string[];
	portalName: string;
	children: React.ReactNode;
}) {
	const { user } = useAuth();
	const roles = getNormalizedPortalRoles(user);
	const isAdmin = roles.includes("admin") || roles.includes("superadmin");
	const hasRole = isAdmin || allowed.some((r) => roles.includes(r));

	if (!hasRole) {
		return (
			<div className="container mx-auto max-w-lg py-16 px-4 text-center space-y-4">
				<ShieldAlert className="w-14 h-14 text-amber-500 mx-auto" />
				<h2 className="text-xl font-bold">Role-Restricted Portal</h2>
				<p className="text-sm text-muted-foreground">
					The <strong>{portalName}</strong> workspace is restricted to{" "}
					{allowed.map((r) => r.toUpperCase()).join(" / ")} role accounts on taxlegal.fintekpro.com.
				</p>
				<Button asChild>
					<Link href="/">Return to Your Portal</Link>
				</Button>
			</div>
		);
	}

	return <>{children}</>;
}

function CaPortalLanding() {
	const { user, isLoading } = useAuth();
	if (isLoading) return <PartnerLoading />;
	if (!user) return <AuthPage />;

	const roles = getNormalizedPortalRoles(user);
	const isAdmin = roles.includes("admin") || roles.includes("superadmin");
	const isAdvocate = roles.includes("advocate");
	const isCa = roles.includes("ca");
	const isCs = roles.includes("cs");

	if (isAdvocate && !isCa && !isCs && !isAdmin) {
		return (
			<PartnerShell>
				<Suspense fallback={<PartnerLoading />}>
					<LegalLibraryPortal />
				</Suspense>
			</PartnerShell>
		);
	}

	if (isCs && !isCa && !isAdvocate && !isAdmin) {
		return (
			<PartnerShell>
				<Suspense fallback={<PartnerLoading />}>
					<TaxLawHubPage />
				</Suspense>
			</PartnerShell>
		);
	}

	if (isCa || isAdmin) {
		return (
			<PartnerShell>
				<Suspense fallback={<PartnerLoading />}>
					<CADashboard />
				</Suspense>
			</PartnerShell>
		);
	}

	return (
		<PartnerShell>
			<div />
		</PartnerShell>
	);
}

export function PartnerRoutes() {
	const { isCaPortal } = useSubdomain();

	return (
		<Switch>
			<Route path="/auth" component={AuthPage} />
			<Route path="/partner/auth" component={AuthPage} />
			<Route path="/ca-registration" component={lazyWithRetry(() => import("@/pages/ca-registration"))} />
			<Route path="/partner/register">
				{() => (
					<Suspense
						fallback={
							<div className="min-h-screen bg-indigo-950 flex items-center justify-center">
								<div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-violet-500" />
							</div>
						}
					>
						<PartnerRegister />
					</Suspense>
				)}
			</Route>
			<Route path="/proposal/:shareToken" component={PublicProposalPage} />
			<Route path="/advisory/proposal/:shareToken" component={PublicProposalPage} />
			<Route path="/">
				{() =>
					isCaPortal ? (
						<CaPortalLanding />
					) : (
						<PartnerShell>
							<Suspense fallback={<PartnerLoading />}>
								<DistributionPartnerPortal />
							</Suspense>
						</PartnerShell>
					)
				}
			</Route>
			<Route path="/ca">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate allowed={["ca"]} portalName="Chartered Accountant">
							<Suspense fallback={<PartnerLoading />}>
								<CADashboard />
							</Suspense>
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/cs">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate allowed={["cs"]} portalName="Company Secretary">
							<Suspense fallback={<PartnerLoading />}>
								<TaxLawHubPage />
							</Suspense>
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/legal">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate
							allowed={["advocate", "ca", "cs"]}
							portalName="Legal Portal"
						>
							<Suspense fallback={<PartnerLoading />}>
								<LegalLibraryPortal />
							</Suspense>
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/advocate">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate allowed={["advocate"]} portalName="Legal Portal">
							<Suspense fallback={<PartnerLoading />}>
								<LegalLibraryPortal />
							</Suspense>
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/legal-library">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate
							allowed={["advocate", "ca", "cs"]}
							portalName="Institutional Legal Library"
						>
							<Suspense fallback={<PartnerLoading />}>
								<LegalLibraryPortal />
							</Suspense>
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/tax-law">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate allowed={["ca", "cs"]} portalName="CA & CS Tax Law Hub">
							<Suspense fallback={<PartnerLoading />}>
								<TaxLawHubPage />
							</Suspense>
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<DistributionPartnerPortal />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner-portal">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<DistributionPartnerPortal />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/chat">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<AIChat />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner-portal/chat">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<AIChat />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/revenue-sheet">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<PartnerRevenueSheet />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/products">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<PartnerPortal />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/agents">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<PartnerAgentDashboard />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/partners">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<PartnerAgentDashboard />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/leads">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<AgentLeadPipeline />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/bulk-communication">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<AgentBulkCommunication />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/festival-greetings">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<FestivalGreetingPreview />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/agent/festival-greetings">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<FestivalGreetingPreview />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/marketing">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<AgentBulkCommunication />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/marketing-studio">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<AgentBulkCommunication />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/lead-prospecting">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<LeadProspecting />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/prospects">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<LeadProspecting />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/my-team">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<PartnerTeamManagement />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/my-profile">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<PartnerMyProfile />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/ca-support">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate allowed={["ca"]} portalName="CA Support">
							<CASupportDashboard />
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/ca-support/:id">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate allowed={["ca"]} portalName="CA Support">
							<CASupportDetail />
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/ca-support">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate allowed={["ca"]} portalName="CA Support">
							<Suspense fallback={<PartnerLoading />}>
								<CASupportDashboard />
							</Suspense>
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/ca-support/:id">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate allowed={["ca"]} portalName="CA Support">
							<Suspense fallback={<PartnerLoading />}>
								<CASupportDetail />
							</Suspense>
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/crm">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<PartnerCRM />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/payouts">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<AgentPayoutClaims />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/agent-performance">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<PartnerAgentDashboard />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/performance">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<PartnerAgentDashboard />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/ca-management">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate allowed={["ca"]} portalName="CA Management">
							<Suspense fallback={<PartnerLoading />}>
								<PartnerCAManagement />
							</Suspense>
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/ca-dashboard">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate allowed={["ca"]} portalName="CA Dashboard">
							<Suspense fallback={<PartnerLoading />}>
								<PartnerCAManagement />
							</Suspense>
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/partner/ca-clients">
				{() => (
					<PartnerShell>
						<CaPortalRoleGate allowed={["ca"]} portalName="CA Clients">
							<Suspense fallback={<PartnerLoading />}>
								<PartnerCAManagement />
							</Suspense>
						</CaPortalRoleGate>
					</PartnerShell>
				)}
			</Route>
			<Route path="/mutual-funds">
				{() => (
					<PartnerShell>
						<MutualFunds />
					</PartnerShell>
				)}
			</Route>
			<Route path="/bonds">
				{() => (
					<PartnerShell>
						<Bonds />
					</PartnerShell>
				)}
			</Route>
			<Route path="/unlisted">
				{() => (
					<PartnerShell>
						<Unlisted />
					</PartnerShell>
				)}
			</Route>
			<Route path="/theme-settings">
				{() => (
					<PartnerShell>
						<ThemeSettings />
					</PartnerShell>
				)}
			</Route>
			<Route path="/settings">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<SettingsPage />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/biometric-settings">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<BiometricSettingsPage />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/profile">
				{() => (
					<PartnerShell>
						<Suspense fallback={<PartnerLoading />}>
							<Profile />
						</Suspense>
					</PartnerShell>
				)}
			</Route>
			<Route path="/onboarding" component={OnboardingPage} />
			<Route path="/video-kyc" component={VideoKYC} />
			<Route path="/kyc-dashboard">
				<Redirect to="/profile?tab=kyc-dashboard" />
			</Route>
			<Route path="/kyc/complete">
				<Redirect to="/profile?tab=kyc-dashboard" />
			</Route>
			<Route>
				{() => (
					<PartnerShell>
						<NotFound />
					</PartnerShell>
				)}
			</Route>
		</Switch>
	);
}
