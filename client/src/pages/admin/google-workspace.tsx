import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
	CheckCircle2,
	XCircle,
	RefreshCw,
	ShieldCheck,
	Mail,
	Calendar,
	HardDrive,
	MessageSquare,
	Database,
	BellRing,
} from "lucide-react";

interface WorkspaceHealthPayload {
	domain: string;
	defaultSenderEmail: string;
	dwdConfigured: boolean;
	oidcSsoConfigured: boolean;
	chatWebhookConfigured: boolean;
	sharedDriveConfigured: boolean;
	complianceCalendarConfigured: boolean;
	vaultRetentionNote: string;
	cloudIapEnabled?: boolean;
	gmailWatch?: {
		topicConfigured: boolean;
		lastRegisteredAt: string | null;
		expiration: string | null;
		historyId: string | null;
		emailAddress: string | null;
	};
}

function StatusBadge({ ok, label }: { ok?: boolean; label?: string }) {
	return ok ? (
		<Badge className="bg-emerald-600 text-white gap-1">
			<CheckCircle2 className="h-3 w-3" /> {label || "Configured"}
		</Badge>
	) : (
		<Badge variant="secondary" className="gap-1">
			<XCircle className="h-3 w-3" /> {label || "Not Configured"}
		</Badge>
	);
}

export default function GoogleWorkspaceAdminPage() {
	const { toast } = useToast();
	const [bqInstructions, setBqInstructions] = useState<string | null>(null);

	const {
		data: healthResp,
		isLoading,
		refetch,
	} = useQuery<{ success: boolean; data: WorkspaceHealthPayload }>({
		queryKey: ["/api/google-workspace/health"],
	});

	const health = healthResp?.data;

	const testChatMutation = useMutation({
		mutationFn: async () =>
			apiRequest("POST", "/api/google-workspace/chat/alert", {
				space: "ops",
				severity: "info",
				title: "FintekPro Workspace Connectivity Test",
				message:
					"Google Workspace Chat operational alerts are connected and ready.",
			}),
		onSuccess: () => {
			toast({
				title: "Chat Alert Dispatched",
				description: "Test card sent to the configured Google Chat Ops Space.",
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Chat Alert Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const syncComplianceMutation = useMutation({
		mutationFn: async () =>
			apiRequest(
				"POST",
				"/api/google-workspace/compliance-calendar/sync-current-month",
				{},
			),
		onSuccess: (data: any) => {
			const synced = data?.data?.synced ?? 0;
			toast({
				title: "Compliance Calendar Synced",
				description: `Synced ${synced} statutory CA/SEBI deadline(s) to Google Calendar.`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Compliance Sync Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const registerGmailWatchMutation = useMutation({
		mutationFn: async () =>
			apiRequest("POST", "/api/google-workspace/gmail/watch", {}),
		onSuccess: () => {
			refetch();
			toast({
				title: "Gmail Push Watch Active",
				description:
					"Real-time Gmail Pub/Sub watch registered (auto-renews every 6 days).",
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Gmail Watch Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const provisionBqViewsMutation = useMutation({
		mutationFn: async () =>
			apiRequest("POST", "/api/google-workspace/bigquery/provision-views", {}),
		onSuccess: (data: any) => {
			const info = data?.data;
			if (info?.connectedSheetsInstructions) {
				setBqInstructions(info.connectedSheetsInstructions);
			}
			toast({
				title: "BigQuery Connected Sheets Views Ready",
				description: `Provisioned ${info?.views?.length ?? 3} PII-masked BI views in ${info?.datasetId || "fintekpro_analytics"}.`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "BigQuery View Provisioning Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	return (
		<div className="p-6 space-y-6 max-w-6xl mx-auto">
			<div className="flex items-center justify-between flex-wrap gap-4">
				<div>
					<h1 className="text-2xl font-bold tracking-tight">
						Google Workspace Integration
					</h1>
					<p className="text-sm text-muted-foreground">
						Unified identity (OIDC SSO + Cloud IAP), Gmail API, Calendar/Meet,
						Google Chat Spaces, Shared Drives, and BigQuery Connected Sheets for{" "}
						<span className="font-medium">
							{health?.domain || "fintekpro.com"}
						</span>
						.
					</p>
				</div>
				<Button
					variant="outline"
					size="sm"
					onClick={() => refetch()}
					disabled={isLoading}
				>
					<RefreshCw
						className={`h-4 w-4 mr-2 ${isLoading ? "animate-spin" : ""}`}
					/>
					Refresh Status
				</Button>
			</div>

			<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-base flex items-center justify-between">
							<span className="flex items-center gap-2">
								<ShieldCheck className="h-4 w-4 text-blue-600" />
								Identity & Zero-Trust
							</span>
							<StatusBadge ok={health?.oidcSsoConfigured} />
						</CardTitle>
						<CardDescription>
							Domain-restricted OIDC SSO (`hd={health?.domain || "fintekpro.com"}`)
						</CardDescription>
					</CardHeader>
					<CardContent className="text-xs space-y-1 text-muted-foreground">
						<div className="flex justify-between">
							<span>Domain-Wide Delegation (DWD)</span>
							<StatusBadge ok={health?.dwdConfigured} />
						</div>
						<div className="flex justify-between pt-1">
							<span>Cloud IAP Perimeter</span>
							<StatusBadge
								ok={health?.cloudIapEnabled}
								label={health?.cloudIapEnabled ? "Enforced" : "Standby"}
							/>
						</div>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-base flex items-center justify-between">
							<span className="flex items-center gap-2">
								<Mail className="h-4 w-4 text-red-500" />
								Gmail API & Pub/Sub
							</span>
							<StatusBadge ok={health?.dwdConfigured} />
						</CardTitle>
						<CardDescription>
							Sender: {health?.defaultSenderEmail || "support@fintekpro.com"}
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-3">
						<div className="text-xs text-muted-foreground flex justify-between">
							<span>Pub/Sub Watch Topic</span>
							<StatusBadge ok={health?.gmailWatch?.topicConfigured} />
						</div>
						<Button
							size="sm"
							variant="outline"
							className="w-full"
							disabled={registerGmailWatchMutation.isPending}
							onClick={() => registerGmailWatchMutation.mutate()}
						>
							<BellRing className="h-3.5 w-3.5 mr-2" />
							Register / Renew Gmail Watch
						</Button>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-base flex items-center justify-between">
							<span className="flex items-center gap-2">
								<Calendar className="h-4 w-4 text-green-600" />
								Calendar, Meet & Compliance
							</span>
							<StatusBadge ok={health?.complianceCalendarConfigured} />
						</CardTitle>
						<CardDescription>
							Google Meet primary + automated CA/SEBI deadline sync
						</CardDescription>
					</CardHeader>
					<CardContent>
						<Button
							size="sm"
							variant="outline"
							className="w-full"
							disabled={syncComplianceMutation.isPending}
							onClick={() => syncComplianceMutation.mutate()}
						>
							<Calendar className="h-3.5 w-3.5 mr-2" />
							Sync This Month&apos;s Deadlines
						</Button>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-base flex items-center justify-between">
							<span className="flex items-center gap-2">
								<MessageSquare className="h-4 w-4 text-emerald-600" />
								Google Chat Ops Alerts
							</span>
							<StatusBadge ok={health?.chatWebhookConfigured} />
						</CardTitle>
						<CardDescription>
							Ops, KYC, Compliance & FASP-AI Approval Cards
						</CardDescription>
					</CardHeader>
					<CardContent>
						<Button
							size="sm"
							variant="outline"
							className="w-full"
							disabled={testChatMutation.isPending}
							onClick={() => testChatMutation.mutate()}
						>
							<MessageSquare className="h-3.5 w-3.5 mr-2" />
							Send Test Ops Card
						</Button>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-base flex items-center justify-between">
							<span className="flex items-center gap-2">
								<HardDrive className="h-4 w-4 text-amber-500" />
								Shared Drives (Slides / Sheets)
							</span>
							<StatusBadge ok={health?.sharedDriveConfigured} />
						</CardTitle>
						<CardDescription>
							Editable advisor decks & sheets while GCS keeps immutable SEBI
							snapshots.
						</CardDescription>
					</CardHeader>
					<CardContent className="text-xs text-muted-foreground">
						{health?.vaultRetentionNote}
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-base flex items-center justify-between">
							<span className="flex items-center gap-2">
								<Database className="h-4 w-4 text-indigo-600" />
								BigQuery Connected Sheets
							</span>
							<Badge variant="outline">BI Views</Badge>
						</CardTitle>
						<CardDescription>
							PII-masked BigQuery views for live Google Sheets BI
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-2">
						<Button
							size="sm"
							variant="outline"
							className="w-full"
							disabled={provisionBqViewsMutation.isPending}
							onClick={() => provisionBqViewsMutation.mutate()}
						>
							<Database className="h-3.5 w-3.5 mr-2" />
							Provision BI Views
						</Button>
						{bqInstructions && (
							<p className="text-xs text-muted-foreground bg-muted p-2 rounded">
								{bqInstructions}
							</p>
						)}
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
