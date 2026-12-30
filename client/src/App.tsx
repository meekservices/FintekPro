import { Switch, Route, useLocation, Redirect } from "wouter";
import { lazy, Suspense, useEffect } from "react";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { SonnerToaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { DpdpCookieConsentBanner } from "@/components/regulatory/DpdpCookieConsentBanner";
import { ThemeProvider } from "@/contexts/theme-context";
import { PortalThemeProvider } from "@/components/portal/PortalThemeProvider";
import { LowDataProvider } from "@/contexts/LowDataContext";
import { UnifiedCartProvider } from "@/contexts/UnifiedCartContext";
import { UserPreferencesProvider } from "@/hooks/use-user-preferences";
import { NetworkProvider } from "@/hooks/use-network-state";
import { NetworkStatusBanner } from "@/components/NetworkStatusBanner";
import { UpdateNotificationBanner } from "@/components/UpdateNotificationBanner";
import { VersionCheckModal } from "@/components/VersionCheckModal";
import { DSCBackgroundSync } from "@/components/DSCBackgroundSync";
import { GlobalActionQueueMonitor } from "@/components/GlobalActionQueueMonitor";
import { LoadingState } from "@/components/LoadingState";
const AdminRoutes = lazy(() =>
	import("@/routes/admin.routes").then((m) => ({ default: m.AdminRoutes })),
);
const AgentRoutes = lazy(() =>
	import("@/routes/agent.routes").then((m) => ({ default: m.AgentRoutes })),
);
const PartnerRoutes = lazy(() =>
	import("@/routes/partner.routes").then((m) => ({ default: m.PartnerRoutes })),
);
function UprankExternalRedirect({
	targetPath,
}: {
	targetPath: string;
}) {
	const search = typeof window !== "undefined" ? window.location.search : "";
	const destination = `https://uprank.fintekpro.com${targetPath}${search}`;
	if (typeof window !== "undefined") {
		window.location.replace(destination);
	}
	return (
		<div className="min-h-screen flex items-center justify-center bg-background p-6 text-center">
			<div className="max-w-md space-y-3">
				<h1 className="text-lg font-semibold">Redirecting to UpRank Continuing Education…</h1>
				<p className="text-sm text-muted-foreground">
					Continuing education and certification tracks have moved outside FintekPro to our independent platform.
				</p>
				<a
					href={destination}
					className="inline-block text-sm font-semibold text-primary underline"
				>
					Continue to {destination}
				</a>
			</div>
		</div>
	);
}
function TaxLegalExternalRedirect({
	targetPath,
}: {
	targetPath: string;
}) {
	const search = typeof window !== "undefined" ? window.location.search : "";
	const destination = `https://taxlegal.fintekpro.com${targetPath}${search}`;
	if (typeof window !== "undefined") {
		window.location.replace(destination);
	}
	return (
		<div className="min-h-screen flex items-center justify-center bg-background p-6 text-center">
			<div className="max-w-md space-y-3">
				<h1 className="text-lg font-semibold">Redirecting to TaxLegal by FintekPro…</h1>
				<p className="text-sm text-muted-foreground">
					CA, CS, and Legal Practice workflows run on our isolated TaxLegal platform.
				</p>
				<a
					href={destination}
					className="inline-block text-sm font-semibold text-primary underline"
				>
					Continue to {destination}
				</a>
			</div>
		</div>
	);
}
const UserProtectedRoutes = lazy(() =>
	import("@/routes/user.routes").then((m) => ({ default: m.UserProtectedRoutes })),
);
const AuthPage = lazy(() => import("@/pages/auth-page"));
const AdminLayout = lazy(() =>
	import("@/components/layout/admin-layout").then((m) => ({ default: m.AdminLayout })),
);
import { LayoutResolver } from "@/components/layout/LayoutResolver";
import { useSubdomain } from "@/hooks/useSubdomain";
import { useAuth } from "@/hooks/useAuth";
import { IdleTimeoutManager } from "@/components/IdleTimeoutManager";
import { UniversalKYCWall } from "@/components/UniversalKYCWall";
import {
	LandingPage,
	ExcelAddin,
	Profile,
	PublicProfilePage,
	PublicPortfolioXRayPage,
	PublicProposalPage,
	OnboardingPage,
	CARegistration,
	PartnerRegister,
	ManualKYCPage,
	KYCProductEligibility,
	VideoKYC,
	KycRejectionRekyc,
	NetWorthPage,
	PricingPage,
	Contact,
	Privacy,
	Terms,
	RefundPolicy,
	InvestmentDisclaimer,
	AiGovernancePage,
	AlgoTradingPolicyPage,
	TesterDiagnostics,
	AdminProposalsPage,
	UnlistedCompaniesAdmin,
	UnlistedNegotiations,
	AdminPanel,
	AgentDashboard,
	ReitInvitPage,
} from "@/routes/lazy-pages";

function IdleTimeoutWrapper() {
	const { user } = useAuth();
	return <IdleTimeoutManager isAuthenticated={!!user} timeoutMinutes={60} />;
}

function Router() {
	const { isAdminPortal, isCaPortal, isPartnerPortal, isAcademyPortal } =
		useSubdomain();

	// Standalone CE & Academy portal moved off FintekPro to uprank.fintekpro.com
	if (isAcademyPortal) {
		return <UprankExternalRedirect targetPath={typeof window !== "undefined" ? window.location.pathname : "/"} />;
	}

	// Render admin portal on admin subdomain
	if (isAdminPortal) {
		return (
			<ErrorBoundary>
				<Suspense fallback={<LoadingState />}>
					<IdleTimeoutWrapper />
					<AdminRoutes />
				</Suspense>
			</ErrorBoundary>
		);
	}

	// Standalone TaxLegal platform (taxlegal.fintekpro.com) runs on isolated taxlegal-app service
	if (isCaPortal) {
		if (
			typeof window !== "undefined" &&
			window.location.hostname.toLowerCase() !== "taxlegal.fintekpro.com" &&
			!window.location.hostname.toLowerCase().includes("localhost")
		) {
			return <TaxLegalExternalRedirect targetPath={window.location.pathname} />;
		}
		return (
			<ErrorBoundary>
				<Suspense fallback={<LoadingState />}>
					<IdleTimeoutWrapper />
					<PartnerRoutes />
				</Suspense>
			</ErrorBoundary>
		);
	}

	// Render partner portal on partner subdomain (partner.fintekpro.com)
	if (isPartnerPortal) {
		return (
			<ErrorBoundary>
				<Suspense fallback={<LoadingState />}>
					<IdleTimeoutWrapper />
					<AgentRoutes />
				</Suspense>
			</ErrorBoundary>
		);
	}

	// Render client portal on main domain
	return (
		<Suspense fallback={<LoadingState />}>
			<LayoutResolver>
				<IdleTimeoutWrapper />
				<ErrorBoundary>
				<Switch>
					{/* Public routes - no authentication or profile completion required */}
					<Route path="/" component={LandingPage} />
					<Route path="/auth" component={AuthPage} />
					<Route path="/register">
						<Redirect to="/auth?mode=register" />
					</Route>
					<Route path="/excel-addin" component={ExcelAddin} />
					<Route path="/profile" component={Profile} />
					<Route path="/tools/portfolio-xray" component={PublicPortfolioXRayPage} />
					<Route path="/p/:code/xray" component={PublicPortfolioXRayPage} />
					<Route path="/profile/p/:code" component={PublicProfilePage} />
					<Route path="/proposal/:shareToken" component={PublicProposalPage} />
					<Route path="/advisory/proposal/:shareToken" component={PublicProposalPage} />
					<Route path="/onboarding" component={OnboardingPage} />
					<Route path="/ca-registration" component={CARegistration} />
					<Route path="/partner/register" component={PartnerRegister} />
					<Route path="/partner-register" component={PartnerRegister} />
					<Route path="/manual-kyc" component={ManualKYCPage} />
					<Route path="/kyc-dashboard">
						<Redirect to="/profile?tab=kyc-dashboard" />
					</Route>
					<Route path="/kyc/complete">
						<Redirect to="/profile?tab=kyc-dashboard" />
					</Route>
					<Route
						path="/product-eligibility"
						component={KYCProductEligibility}
					/>
					<Route path="/video-kyc" component={VideoKYC} />
					<Route path="/kyc-rejections" component={KycRejectionRekyc} />
					<Route path="/net-worth" component={NetWorthPage} />
					<Route path="/pricing" component={PricingPage} />
					<Route path="/contact" component={Contact} />
					<Route path="/academy">
						{() => <UprankExternalRedirect targetPath="/" />}
					</Route>
					<Route path="/academy/tracks/:trackSlug">
						{(params) => (
							<UprankExternalRedirect targetPath={`/tracks/${params.trackSlug}`} />
						)}
					</Route>
					<Route path="/nism">
						{() => <UprankExternalRedirect targetPath="/nism" />}
					</Route>
					<Route path="/nism/:slug">
						{(params) => (
							<UprankExternalRedirect targetPath={`/nism/${params.slug}`} />
						)}
					</Route>
					<Route path="/privacy" component={Privacy} />
					<Route path="/privacy-policy" component={Privacy} />
					<Route path="/terms" component={Terms} />
					<Route path="/terms-of-service" component={Terms} />
					<Route path="/refund-policy" component={RefundPolicy} />
					<Route path="/disclaimer" component={InvestmentDisclaimer} />
					<Route path="/ai-governance" component={AiGovernancePage} />
					<Route path="/ai-policy" component={AiGovernancePage} />
					<Route path="/algo-trading-policy" component={AlgoTradingPolicyPage} />
					<Route path="/client-algo-policy" component={AlgoTradingPolicyPage} />
					<Route path="/reit-invit" component={ReitInvitPage} />

					{/* Agent/Admin routes - bypass profile completion but require authentication */}
					<Route path="/tester-diagnostics" component={TesterDiagnostics} />
					<Route path="/admin/proposals" component={AdminProposalsPage} />
					<Route path="/admin/unlisted/companies">
						{() => (
							<AdminLayout>
								<UnlistedCompaniesAdmin />
							</AdminLayout>
						)}
					</Route>
					<Route path="/admin/unlisted/negotiations">
						{() => (
							<AdminLayout>
								<UnlistedNegotiations />
							</AdminLayout>
						)}
					</Route>
					<Route path="/admin" component={AdminPanel} />
					<Route path="/agent" component={AgentDashboard} />

					<Route path="/p/:code" component={PublicProfilePage} />
					{/* User routes - require both authentication and profile completion */}
					<Route component={UserProtectedRoutes} />
				</Switch>
				</ErrorBoundary>
			</LayoutResolver>
		</Suspense>
	);
}

function App() {
	useEffect(() => {
		const loader = document.getElementById("initial-loader");
		if (loader) loader.remove();
		// Clear all stale-chunk reload guards so every portal recovers cleanly after a deploy.
		// These are set by lazyWithRetry and the vite:preloadError handler.
		sessionStorage.removeItem("preload-err-reload");
		for (const key of Object.keys(sessionStorage)) {
			if (key.startsWith("chunk-reload-")) sessionStorage.removeItem(key);
		}
	}, []);
	return (
		<ErrorBoundary>
			<NetworkProvider>
				<LowDataProvider>
					<ThemeProvider>
						<QueryClientProvider client={queryClient}>
							<PortalThemeProvider>
								<UserPreferencesProvider>
									<UnifiedCartProvider>
										<TooltipProvider>
											<VersionCheckModal />
											<UpdateNotificationBanner />
											<NetworkStatusBanner />
											<GlobalActionQueueMonitor />
											<DSCBackgroundSync />
											<Toaster />
											<SonnerToaster />
											<DpdpCookieConsentBanner />
											<UniversalKYCWall>
												<Router />
											</UniversalKYCWall>
										</TooltipProvider>
									</UnifiedCartProvider>
								</UserPreferencesProvider>
							</PortalThemeProvider>
						</QueryClientProvider>
					</ThemeProvider>
				</LowDataProvider>
			</NetworkProvider>
		</ErrorBoundary>
	);
}

export default App;
