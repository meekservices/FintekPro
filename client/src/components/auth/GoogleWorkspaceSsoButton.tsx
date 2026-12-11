import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";

interface WorkspaceSsoStatus {
	success: boolean;
	data?: {
		enabled: boolean;
		domain: string;
	};
}

interface GoogleWorkspaceSsoButtonProps {
	returnTo?: string;
	className?: string;
}

/**
 * Renders a "Sign in with Google Workspace" SSO button when Google Workspace OIDC
 * is configured on the server, restricted to the organization's hosted domain.
 */
export function GoogleWorkspaceSsoButton({
	returnTo = "/admin",
	className = "",
}: GoogleWorkspaceSsoButtonProps) {
	const { data } = useQuery<WorkspaceSsoStatus>({
		queryKey: ["/api/auth/google-workspace/status"],
		retry: false,
		staleTime: 5 * 60 * 1000,
	});

	if (!data?.data?.enabled) {
		return null;
	}

	const domain = data.data.domain || "fintekpro.com";
	const href = `/api/auth/google-workspace/login?returnTo=${encodeURIComponent(returnTo)}`;

	return (
		<div className={`space-y-2 ${className}`}>
			<div className="relative flex items-center py-1">
				<div className="flex-grow border-t border-border" />
				<span className="mx-3 flex-shrink text-xs text-muted-foreground">
					Staff Workspace SSO
				</span>
				<div className="flex-grow border-t border-border" />
			</div>
			<Button
				type="button"
				variant="outline"
				className="w-full gap-2"
				onClick={() => {
					window.location.href = href;
				}}
				data-testid="button-google-workspace-sso"
			>
				<svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
					<path
						fill="#4285F4"
						d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
					/>
					<path
						fill="#34A853"
						d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
					/>
					<path
						fill="#FBBC05"
						d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.29V6.61H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1z"
					/>
					<path
						fill="#EA4335"
						d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z"
					/>
				</svg>
				Sign in with Google Workspace (@{domain})
			</Button>
		</div>
	);
}
