import { lazy } from "react";
import { Switch, Route, Redirect } from "wouter";

const AcademyHomePage = lazy(() => import("@/pages/academy-home"));
const AcademyTrackDetailPage = lazy(() => import("@/pages/academy-track-detail"));
const AcademyCertificateVerifyPage = lazy(
	() => import("@/pages/academy-certificate-verify"),
);
const PublicNismCoursePage = lazy(() => import("@/pages/public-nism-course"));
const AuthPage = lazy(() => import("@/pages/auth-page"));
const AgentKnowledgeCertifications = lazy(
	() => import("@/pages/agent-knowledge-certifications"),
);
const AgentTrainingPage = lazy(() => import("@/pages/agent-training"));

/**
 * Dedicated route tree for academy.fintekpro.com (?academy=true in dev/staging).
 * Zero CRM/Loans/AUM clutter — pure student & institutional exam-prep experience.
 */
export function AcademyRoutes() {
	return (
		<Switch>
			<Route path="/" component={AcademyHomePage} />
			<Route path="/academy" component={AcademyHomePage} />
			<Route path="/tracks/:trackSlug" component={AcademyTrackDetailPage} />
			<Route path="/academy/tracks/:trackSlug" component={AcademyTrackDetailPage} />
			<Route path="/verify/:certId" component={AcademyCertificateVerifyPage} />
			<Route path="/academy/verify/:certId" component={AcademyCertificateVerifyPage} />
			<Route path="/nism" component={PublicNismCoursePage} />
			<Route path="/nism/:slug" component={PublicNismCoursePage} />
			<Route path="/auth" component={AuthPage} />
			<Route path="/my-learning" component={AgentKnowledgeCertifications} />
			<Route path="/agent/knowledge-hub/certifications" component={AgentKnowledgeCertifications} />
			<Route path="/agent/training" component={AgentTrainingPage} />
			<Route>
				<Redirect to="/" />
			</Route>
		</Switch>
	);
}
