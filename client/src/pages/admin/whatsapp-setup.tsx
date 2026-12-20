import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
	RefreshCw,
	CheckCircle2,
	AlertCircle,
	Info,
	Mail,
	MessageSquare,
	Phone,
	Save,
	ListOrdered,
	ShieldCheck,
	Cloud,
} from "lucide-react";

interface SmsTransportStatus {
	isReady: boolean;
	isFast2Sms: boolean;
	isTwilioSms: boolean;
	providerOrder: string[];
	dltConfigured: boolean;
	senderId: string;
}

interface WhatsAppStatus {
	isReady: boolean;
	hasQrCode: boolean;
	qrDataUrl: string | null;
	isTwilio?: boolean;
	isMetaCloudApi?: boolean;
	isIris?: boolean;
	provider?: "meta" | "iris" | "twilio" | "none";
	businessNumber?: string;
	whatsappProviderOrder?: string[];
	webhookPath?: string;
	sms?: SmsTransportStatus;
}

interface OtpPriorityData {
	success: boolean;
	channels: string[];
}

const CHANNEL_LABELS: Record<
	string,
	{ label: string; icon: typeof Mail; color: string }
> = {
	email: { label: "Email", icon: Mail, color: "text-blue-500" },
	whatsapp: { label: "WhatsApp", icon: MessageSquare, color: "text-green-500" },
	sms: { label: "SMS", icon: Phone, color: "text-orange-500" },
};

const ALL_CHANNELS = ["email", "whatsapp", "sms"];

const PROVIDER_DISPLAY: Record<string, string> = {
	meta: "META CLOUD API",
	iris: "IRIS KFINTECH",
	twilio: "TWILIO",
	fast2sms: "FAST2SMS",
	none: "UNCONFIGURED",
};

export default function WhatsAppSetupPage() {
	const { toast } = useToast();
	const [priority, setPriority] = useState<string[]>([
		"email",
		"whatsapp",
		"sms",
	]);

	const {
		data: status,
		isLoading,
		refetch,
	} = useQuery<WhatsAppStatus>({
		queryKey: ["/api/admin/whatsapp/status"],
	});

	const { data: otpPriority, isLoading: priorityLoading } =
		useQuery<OtpPriorityData>({
			queryKey: ["/api/admin/settings/otp-priority"],
		});

	useEffect(() => {
		if (otpPriority?.channels && otpPriority.channels.length === 3) {
			setPriority(otpPriority.channels);
		}
	}, [otpPriority]);

	const initMutation = useMutation({
		mutationFn: async () => {
			const res = await apiRequest("/api/admin/whatsapp/init", "POST");
			return (await res.json()) as {
				success: boolean;
				provider?: string;
				isReady?: boolean;
				message?: string;
			};
		},
		onSuccess: (data) => {
			toast({
				title: data.isReady
					? "Cloud Transport Verified"
					: "Cloud Transport Unconfigured",
				description:
					data.message ?? "Checked WhatsApp Cloud API provider readiness.",
			});
			refetch();
		},
		onError: (err: Error) => {
			toast({
				title: "Verification failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const priorityMutation = useMutation({
		mutationFn: (channels: string[]) =>
			apiRequest("/api/admin/settings/otp-priority", "PUT", { channels }),
		onSuccess: () => {
			toast({
				title: "OTP priority saved",
				description: `Order set to: ${priority.join(" → ")}`,
			});
			queryClient.invalidateQueries({
				queryKey: ["/api/admin/settings/otp-priority"],
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Save failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const handlePriorityChange = (slot: number, value: string) => {
		const next = [...priority];
		const displaced = next[slot];
		const swapIdx = next.indexOf(value);
		next[swapIdx] = displaced;
		next[slot] = value;
		setPriority(next);
	};

	const isDirty =
		JSON.stringify(priority) !==
		JSON.stringify(otpPriority?.channels ?? ["email", "whatsapp", "sms"]);

	const handleRefresh = () => {
		refetch();
		queryClient.invalidateQueries({ queryKey: ["/api/admin/whatsapp/status"] });
	};

	const primaryProvider = status?.provider ?? "none";
	const waOrder = status?.whatsappProviderOrder ?? ["meta", "iris", "twilio"];
	const smsOrder = status?.sms?.providerOrder ?? ["fast2sms", "twilio"];

	return (
		<div className="p-6 max-w-3xl mx-auto space-y-6">
			<div className="flex items-center justify-between gap-4">
				<div>
					<h1 className="text-2xl font-bold text-foreground">
						WhatsApp, SMS &amp; OTP Setup
					</h1>
					<p className="text-muted-foreground mt-1">
						Stateless Cloud Run messaging failover — Meta WhatsApp Cloud API,
						Fast2SMS India DLT, and global OTP priority.
					</p>
				</div>
				<Button
					type="button"
					variant="outline"
					size="sm"
					onClick={handleRefresh}
					disabled={isLoading}
				>
					<RefreshCw
						className={`h-4 w-4 mr-2 ${isLoading ? "animate-spin" : ""}`}
					/>
					Refresh
				</Button>
			</div>

			{/* ── Card 1: OTP Channel Priority ─────────────────────────────── */}
			<Card>
				<CardHeader className="pb-3">
					<CardTitle className="flex items-center gap-2 text-base">
						<ListOrdered className="h-5 w-5" />
						OTP Channel Priority
					</CardTitle>
					<CardDescription>
						Global default delivery order for login and registration OTPs. Users
						can override this in their communication settings.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					{priorityLoading ? (
						<div className="flex items-center gap-2 text-muted-foreground text-sm">
							<RefreshCw className="h-4 w-4 animate-spin" />
							Loading…
						</div>
					) : (
						<>
							<div className="grid grid-cols-3 gap-3">
								{[0, 1, 2].map((slot) => {
									const ch = priority[slot];
									const meta = CHANNEL_LABELS[ch];
									const Icon = meta?.icon;
									return (
										<div key={slot} className="space-y-1">
											<p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
												Priority {slot + 1}
											</p>
											<Select
												value={ch}
												onValueChange={(v) => handlePriorityChange(slot, v)}
											>
												<SelectTrigger className="w-full">
													<SelectValue>
														<span className="flex items-center gap-2">
															{Icon && (
																<Icon className={`h-4 w-4 ${meta.color}`} />
															)}
															{meta?.label ?? ch}
														</span>
													</SelectValue>
												</SelectTrigger>
												<SelectContent>
													{ALL_CHANNELS.map((c) => {
														const m = CHANNEL_LABELS[c];
														const MIcon = m.icon;
														return (
															<SelectItem key={c} value={c}>
																<span className="flex items-center gap-2">
																	<MIcon className={`h-4 w-4 ${m.color}`} />
																	{m.label}
																</span>
															</SelectItem>
														);
													})}
												</SelectContent>
											</Select>
										</div>
									);
								})}
							</div>
							<div className="flex items-center justify-between pt-1">
								<p className="text-xs text-muted-foreground">
									Current order: <strong>{priority.join(" → ")}</strong>
								</p>
								<Button
									type="button"
									size="sm"
									disabled={!isDirty || priorityMutation.isPending}
									onClick={() => priorityMutation.mutate(priority)}
								>
									{priorityMutation.isPending ? (
										<RefreshCw className="h-4 w-4 mr-2 animate-spin" />
									) : (
										<Save className="h-4 w-4 mr-2" />
									)}
									Save Priority
								</Button>
							</div>
						</>
					)}
				</CardContent>
			</Card>

			<Separator />

			{/* ── Card 2: WhatsApp Cloud API Failover ──────────────────────── */}
			<Card>
				<CardHeader className="pb-3">
					<div className="flex items-center justify-between gap-2">
						<CardTitle className="flex items-center gap-2 text-base">
							<MessageSquare className="h-5 w-5 text-green-600" />
							WhatsApp Cloud API Failover
						</CardTitle>
						<Badge
							variant={status?.isReady ? "default" : "secondary"}
							className={
								status?.isReady
									? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
									: ""
							}
						>
							{status?.isReady ? (
								<CheckCircle2 className="h-3 w-3 mr-1" />
							) : (
								<AlertCircle className="h-3 w-3 mr-1" />
							)}
							{PROVIDER_DISPLAY[primaryProvider] ?? "UNCONFIGURED"}
						</Badge>
					</div>
					<CardDescription>
						Direct HTTPS Graph API transport with automatic multi-provider
						failover — zero browser sessions or QR linking required.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					{isLoading ? (
						<div className="flex items-center gap-2 text-muted-foreground text-sm">
							<RefreshCw className="h-4 w-4 animate-spin" />
							Checking Cloud API status…
						</div>
					) : (
						<>
							<div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
								<div className="rounded-lg border border-border p-3">
									<div className="text-xs text-muted-foreground">
										Meta Graph API v22.0
									</div>
									<div className="mt-1 flex items-center gap-1.5 text-sm font-medium">
										{status?.isMetaCloudApi ? (
											<>
												<CheckCircle2 className="h-4 w-4 text-emerald-600" />
												<span>Ready</span>
											</>
										) : (
											<>
												<AlertCircle className="h-4 w-4 text-amber-500" />
												<span>Unconfigured</span>
											</>
										)}
									</div>
								</div>
								<div className="rounded-lg border border-border p-3">
									<div className="text-xs text-muted-foreground">
										IRIS KFintech
									</div>
									<div className="mt-1 flex items-center gap-1.5 text-sm font-medium">
										{status?.isIris ? (
											<>
												<CheckCircle2 className="h-4 w-4 text-emerald-600" />
												<span>Ready</span>
											</>
										) : (
											<>
												<AlertCircle className="h-4 w-4 text-muted-foreground" />
												<span>Standby</span>
											</>
										)}
									</div>
								</div>
								<div className="rounded-lg border border-border p-3">
									<div className="text-xs text-muted-foreground">
										Twilio Fallback
									</div>
									<div className="mt-1 flex items-center gap-1.5 text-sm font-medium">
										{status?.isTwilio ? (
											<>
												<CheckCircle2 className="h-4 w-4 text-emerald-600" />
												<span>Ready</span>
											</>
										) : (
											<>
												<AlertCircle className="h-4 w-4 text-muted-foreground" />
												<span>Unconfigured</span>
											</>
										)}
									</div>
								</div>
							</div>

							<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg bg-muted/40 p-3 text-xs">
								<div className="space-y-1">
									<div>
										Business Number:{" "}
										<strong className="font-mono">
											{status?.businessNumber ?? "+919686854321"}
										</strong>
									</div>
									<div>
										Failover Order:{" "}
										<strong className="uppercase">
											{waOrder.join(" → ")}
										</strong>
									</div>
									<div className="flex items-center gap-1.5">
										<ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
										<span>Signed HMAC Webhook:</span>
										<code className="bg-background px-1.5 py-0.5 rounded border border-border">
											{status?.webhookPath ?? "/api/webhooks/meta-whatsapp"}
										</code>
									</div>
								</div>
								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={initMutation.isPending}
									onClick={() => initMutation.mutate()}
								>
									{initMutation.isPending ? (
										<RefreshCw className="h-4 w-4 mr-2 animate-spin" />
									) : (
										<Cloud className="h-4 w-4 mr-2" />
									)}
									Verify Cloud Transport
								</Button>
							</div>
						</>
					)}
				</CardContent>
			</Card>

			{/* ── Card 3: India SMS Failover (Fast2SMS → Twilio) ───────────── */}
			<Card>
				<CardHeader className="pb-3">
					<div className="flex items-center justify-between gap-2">
						<CardTitle className="flex items-center gap-2 text-base">
							<Phone className="h-5 w-5 text-orange-500" />
							India SMS Failover (Fast2SMS → Twilio)
						</CardTitle>
						<Badge
							variant="outline"
							className={
								status?.sms?.dltConfigured
									? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
									: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
							}
						>
							{status?.sms?.dltConfigured
								? "DLT Route Active"
								: "Quick/OTP Route Active — DLT Pending"}
						</Badge>
					</div>
					<CardDescription>
						Cost-effective primary SMS transport for India (+91) with automatic
						failover to Twilio for fallback and international numbers.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-3">
					<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
						<div className="rounded-lg border border-border p-3">
							<div className="text-xs text-muted-foreground">
								Fast2SMS (India +91 Primary)
							</div>
							<div className="mt-1 flex items-center gap-1.5 text-sm font-medium">
								{status?.sms?.isFast2Sms ? (
									<>
										<CheckCircle2 className="h-4 w-4 text-emerald-600" />
										<span>Configured</span>
									</>
								) : (
									<>
										<AlertCircle className="h-4 w-4 text-amber-500" />
										<span>Unconfigured</span>
									</>
								)}
							</div>
						</div>
						<div className="rounded-lg border border-border p-3">
							<div className="text-xs text-muted-foreground">
								Twilio SMS (Fallback &amp; International)
							</div>
							<div className="mt-1 flex items-center gap-1.5 text-sm font-medium">
								{status?.sms?.isTwilioSms ? (
									<>
										<CheckCircle2 className="h-4 w-4 text-emerald-600" />
										<span>Configured</span>
									</>
								) : (
									<>
										<AlertCircle className="h-4 w-4 text-muted-foreground" />
										<span>Unconfigured</span>
									</>
								)}
							</div>
						</div>
					</div>
					<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 p-3 text-xs">
						<div>
							Failover Order:{" "}
							<strong className="uppercase">{smsOrder.join(" → ")}</strong>
						</div>
						<div>
							TRAI DLT Sender ID:{" "}
							<code className="bg-background px-1.5 py-0.5 rounded border border-border">
								{status?.sms?.senderId ?? "FNTKPR"}
							</code>
						</div>
					</div>
				</CardContent>
			</Card>

			<Alert>
				<Info className="h-4 w-4" />
				<AlertDescription className="text-xs space-y-1">
					<p>
						<strong>GCP Cloud Run &amp; Secret Manager Architecture:</strong>
					</p>
					<ul className="list-disc list-inside space-y-1 mt-1">
						<li>
							WhatsApp secrets auto-wired via{" "}
							<code className="bg-muted px-1 rounded">
								bash scripts/gcp-deploy.sh
							</code>
							:{" "}
							<code className="bg-muted px-1 rounded">
								META_WHATSAPP_PHONE_NUMBER_ID
							</code>
							,{" "}
							<code className="bg-muted px-1 rounded">
								META_WHATSAPP_ACCESS_TOKEN
							</code>
							,{" "}
							<code className="bg-muted px-1 rounded">
								META_WHATSAPP_APP_SECRET
							</code>
							,{" "}
							<code className="bg-muted px-1 rounded">
								META_WHATSAPP_VERIFY_TOKEN
							</code>
							.
						</li>
						<li>
							SMS secrets auto-wired:{" "}
							<code className="bg-muted px-1 rounded">FAST2SMS_API_KEY</code>{" "}
							plus optional TRAI DLT keys (
							<code className="bg-muted px-1 rounded">
								FAST2SMS_DLT_SENDER_ID
							</code>
							,{" "}
							<code className="bg-muted px-1 rounded">
								FAST2SMS_DLT_ENTITY_ID
							</code>
							,{" "}
							<code className="bg-muted px-1 rounded">
								FAST2SMS_DLT_OTP_TEMPLATE_ID
							</code>
							).
						</li>
					</ul>
				</AlertDescription>
			</Alert>
		</div>
	);
}
