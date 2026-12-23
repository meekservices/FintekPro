import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import type { TaxMemoryOwnerRef } from "./ca-tax-memory-dialog";
import {
	Copy,
	Eye,
	FileKey2,
	KeyRound,
	Plus,
	ShieldAlert,
	Trash2,
} from "lucide-react";

interface CredentialItem {
	id: string;
	portalType: string;
	accessMode: string;
	usernameMasked: string | null;
	hasPassword: boolean;
	clientConsentConfirmed: boolean;
	expiresAt: string | null;
	notes: string | null;
	updatedAt: string;
}

interface CredentialsListPayload {
	owner: {
		displayName: string;
		maskedPan: string;
		ownerTrack: "INDIVIDUAL_HUF" | "NON_INDIVIDUAL";
		panEntityCode: string;
		entityLabel: string;
	};
	allowedPortals: string[];
	canDeriveAisPassword: boolean;
	items: CredentialItem[];
}

interface RevealedSecret {
	key: string;
	label: string;
	username?: string | null;
	password?: string | null;
	secondsLeft: number;
}

const PORTAL_LABELS: Record<string, string> = {
	ITD_EFILING: "Income Tax e-Filing (ITD)",
	GST: "GST Portal",
	TDS_TRACES: "TDS / TRACES",
	MCA_V3: "MCA v3 Portal",
	EPF_ESIC: "EPF / ESIC",
	OTHER: "Other Statutory Portal",
};

const ACCESS_MODE_LABELS: Record<string, string> = {
	MY_CA_AUTHORIZED: "My CA Authorized (Recommended)",
	ERI_OTP_LINKED: "ERI OTP Linked",
	CLIENT_UPLOAD_JSON: "Client Uploads JSON",
	VAULT_CREDENTIAL: "Encrypted Vault Credential",
};

interface CAPortalCredentialsDialogProps {
	owner: TaxMemoryOwnerRef | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/**
 * Audited Encrypted Portal Credential Vault Dialog (ITD / GST / TRACES / MCA)
 * + On-Demand AIS / ITR-V PDF Password Helper (`lowercase(PAN) + DDMMYYYY`).
 * Every secret reveal is WORM-audited and automatically cleared after 15 seconds.
 */
export function CAPortalCredentialsDialog({
	owner,
	open,
	onOpenChange,
}: CAPortalCredentialsDialogProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const baseUrl = useMemo(() => {
		if (!owner) return null;
		return owner.ownerType === "individual"
			? `/api/ca/individual-clients/${owner.id}/portal-credentials`
			: `/api/ca/company-entities/${owner.id}/portal-credentials`;
	}, [owner]);

	const [portalType, setPortalType] = useState("ITD_EFILING");
	const [accessMode, setAccessMode] = useState("MY_CA_AUTHORIZED");
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [expiresAt, setExpiresAt] = useState("");
	const [clientConsentConfirmed, setClientConsentConfirmed] = useState(false);
	const [revealed, setRevealed] = useState<RevealedSecret | null>(null);

	// Auto-mask revealed secret after 15 seconds
	useEffect(() => {
		if (!revealed) return;
		if (revealed.secondsLeft <= 0) {
			setRevealed(null);
			return;
		}
		const timer = setTimeout(() => {
			setRevealed((prev) =>
				prev ? { ...prev, secondsLeft: prev.secondsLeft - 1 } : null,
			);
		}, 1000);
		return () => clearTimeout(timer);
	}, [revealed]);

	// Clear revealed secrets whenever dialog closes
	useEffect(() => {
		if (!open) {
			setRevealed(null);
		}
	}, [open]);

	const { data: listRes, isLoading } = useQuery<{
		success: boolean;
		data: CredentialsListPayload;
	}>({
		queryKey: [baseUrl],
		enabled: Boolean(open && baseUrl),
		queryFn: () => apiRequest(`${baseUrl}?page=1&limit=20`),
	});

	const payload = listRes?.data;

	const saveMutation = useMutation({
		mutationFn: () =>
			apiRequest(`${baseUrl}`, {
				method: "POST",
				headers: {
					"x-idempotency-key": `cred-${owner?.id}-${portalType}-${Date.now()}`,
				},
				body: JSON.stringify({
					portalType,
					accessMode,
					username: username.trim() || undefined,
					password: password || undefined,
					clientConsentConfirmed,
					expiresAt: expiresAt || undefined,
				}),
			}),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: [baseUrl] });
			setUsername("");
			setPassword("");
			setExpiresAt("");
			setClientConsentConfirmed(false);
			toast({ title: "Portal credential saved & WORM-audited" });
		},
		onError: (err: Error) => {
			toast({
				title: "Could not save credential",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const revealMutation = useMutation({
		mutationFn: (item: CredentialItem) =>
			apiRequest(`${baseUrl}/${item.id}/reveal`, {
				method: "POST",
				body: JSON.stringify({
					reason: `CA compliance access (${item.portalType})`,
				}),
			}),
		onSuccess: (res: {
			data: {
				id: string;
				portalType: string;
				username: string | null;
				password: string | null;
				autoMaskSeconds: number;
			};
		}) => {
			setRevealed({
				key: res.data.id,
				label: PORTAL_LABELS[res.data.portalType] || res.data.portalType,
				username: res.data.username,
				password: res.data.password,
				secondsLeft: res.data.autoMaskSeconds || 15,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Reveal failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const aisPasswordMutation = useMutation({
		mutationFn: () =>
			apiRequest(`${baseUrl}/ais-pdf-password`, {
				method: "POST",
				body: JSON.stringify({
					reason: "Open client AIS / ITR-V PDF for verification",
				}),
			}),
		onSuccess: (res: {
			data: { password: string; formatRule: string; autoMaskSeconds: number };
		}) => {
			setRevealed({
				key: "ais-pdf",
				label: `AIS / ITR-V PDF Password (${res.data.formatRule})`,
				password: res.data.password,
				secondsLeft: res.data.autoMaskSeconds || 15,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Could not derive AIS password",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const deleteMutation = useMutation({
		mutationFn: (credentialId: string) =>
			apiRequest(`${baseUrl}/${credentialId}`, { method: "DELETE" }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: [baseUrl] });
			setRevealed(null);
			toast({ title: "Portal credential deleted & WORM-audited" });
		},
		onError: (err: Error) => {
			toast({
				title: "Delete failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const copyText = async (value: string, label: string) => {
		try {
			await navigator.clipboard.writeText(value);
			toast({ title: `${label} copied to clipboard` });
		} catch {
			toast({ title: "Copy failed", variant: "destructive" });
		}
	};

	const requiresConsent =
		accessMode === "VAULT_CREDENTIAL" || password.length > 0;
	const allowedPortals = payload?.allowedPortals ?? ["ITD_EFILING", "GST", "OTHER"];
	const items = payload?.items ?? [];

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle className="flex flex-wrap items-center gap-2">
						<KeyRound className="h-5 w-5 text-indigo-600" />
						<span>
							Portal Credential Vault —{" "}
							{payload?.owner.displayName || owner?.label || "Client"}
						</span>
						{payload && (
							<Badge variant="outline" className="text-xs font-normal">
								{payload.owner.entityLabel} ({payload.owner.panEntityCode}) •{" "}
								<span className="font-mono ml-1">{payload.owner.maskedPan}</span>
							</Badge>
						)}
					</DialogTitle>
					<DialogDescription>
						Encrypted AES-256-GCM vault for ITD / GST / TRACES / MCA portals
						plus on-demand AIS / ITR-V PDF password derivation.
					</DialogDescription>
				</DialogHeader>

				<div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-2.5 text-xs text-amber-900 dark:text-amber-200">
					<ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
					<span>
						<strong>SOC 2 / WORM Audit Notice:</strong> Prefer{" "}
						<em>My CA Authorized</em> delegation where possible. Every credential
						save, reveal, or AIS password derivation is permanently logged in the
						firm&apos;s tamper-evident WORM audit trail and auto-masked after 15s.
					</span>
				</div>

				{/* AIS / ITR-V PDF Password Helper */}
				{payload?.canDeriveAisPassword && (
					<div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 bg-muted/20">
						<div className="flex items-center gap-2 text-xs">
							<FileKey2 className="h-4 w-4 text-indigo-600" />
							<span>
								<strong>AIS / ITR-V PDF Open Password</strong> (derived in memory
								from PAN + DOB — never persisted)
							</span>
						</div>
						<Button
							size="sm"
							variant="outline"
							className="h-8 text-xs gap-1"
							disabled={aisPasswordMutation.isPending}
							onClick={() => aisPasswordMutation.mutate()}
						>
							<Eye className="h-3.5 w-3.5" /> Reveal AIS PDF Password (15s)
						</Button>
					</div>
				)}

				{/* Ephemeral 15s Revealed Secret Banner */}
				{revealed && (
					<div className="rounded-md border border-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 p-3 space-y-2 text-xs">
						<div className="flex items-center justify-between">
							<span className="font-semibold text-indigo-900 dark:text-indigo-200">
								{revealed.label}
							</span>
							<Badge variant="secondary" className="font-mono text-[10px]">
								Auto-hiding in {revealed.secondsLeft}s
							</Badge>
						</div>
						<div className="flex flex-wrap items-center gap-3">
							{revealed.username && (
								<div className="flex items-center gap-1.5">
									<span className="text-muted-foreground">Username:</span>
									<code className="px-1.5 py-0.5 rounded bg-background border font-mono">
										{revealed.username}
									</code>
									<Button
										size="sm"
										variant="ghost"
										className="h-6 px-1.5"
										onClick={() => copyText(revealed.username!, "Username")}
									>
										<Copy className="h-3 w-3" />
									</Button>
								</div>
							)}
							{revealed.password && (
								<div className="flex items-center gap-1.5">
									<span className="text-muted-foreground">Password:</span>
									<code className="px-1.5 py-0.5 rounded bg-background border font-mono">
										{revealed.password}
									</code>
									<Button
										size="sm"
										variant="ghost"
										className="h-6 px-1.5"
										onClick={() => copyText(revealed.password!, "Password")}
									>
										<Copy className="h-3 w-3" />
									</Button>
								</div>
							)}
						</div>
					</div>
				)}

				{/* Add / Update Portal Entry Form */}
				<div className="grid grid-cols-1 md:grid-cols-6 gap-2.5 rounded-md border p-3 bg-muted/20">
					<div className="md:col-span-2 space-y-1">
						<Label className="text-xs">Portal</Label>
						<Select value={portalType} onValueChange={setPortalType}>
							<SelectTrigger className="h-8 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{allowedPortals.map((p) => (
									<SelectItem key={p} value={p} className="text-xs">
										{PORTAL_LABELS[p] || p}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="md:col-span-2 space-y-1">
						<Label className="text-xs">Access Mode</Label>
						<Select value={accessMode} onValueChange={setAccessMode}>
							<SelectTrigger className="h-8 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{Object.entries(ACCESS_MODE_LABELS).map(([k, lbl]) => (
									<SelectItem key={k} value={k} className="text-xs">
										{lbl}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="md:col-span-2 space-y-1">
						<Label className="text-xs">Rotation / Expiry Date</Label>
						<Input
							className="h-8 text-xs"
							type="date"
							value={expiresAt}
							onChange={(e) => setExpiresAt(e.target.value)}
						/>
					</div>

					<div className="md:col-span-3 space-y-1">
						<Label className="text-xs">Portal Username</Label>
						<Input
							className="h-8 text-xs"
							placeholder={
								portalType === "ITD_EFILING"
									? "Leave blank to auto-fill Client PAN (UPPERCASE)"
									: "Portal user ID / GSTIN / TAN"
							}
							value={username}
							onChange={(e) => setUsername(e.target.value)}
						/>
					</div>

					<div className="md:col-span-3 space-y-1">
						<Label className="text-xs">
							Portal Password {accessMode !== "VAULT_CREDENTIAL" && "(optional)"}
						</Label>
						<Input
							className="h-8 text-xs"
							type="password"
							autoComplete="new-password"
							placeholder="Case-sensitive, AES-256-GCM encrypted"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
						/>
					</div>

					<div className="md:col-span-4 flex items-center gap-2 pt-1">
						<Checkbox
							id="vault-dpdp-consent"
							checked={clientConsentConfirmed}
							onCheckedChange={(v) => setClientConsentConfirmed(Boolean(v))}
						/>
						<Label
							htmlFor="vault-dpdp-consent"
							className="text-xs font-normal cursor-pointer"
						>
							Client explicitly authorized storing this portal credential under
							DPDP Act 2023 {requiresConsent ? "(required)" : "(optional)"}
						</Label>
					</div>

					<div className="md:col-span-2 flex justify-end items-end">
						<Button
							size="sm"
							className="h-8 text-xs gap-1 w-full"
							disabled={
								saveMutation.isPending ||
								(requiresConsent && !clientConsentConfirmed)
							}
							onClick={() => saveMutation.mutate()}
						>
							<Plus className="h-3.5 w-3.5" /> Save to Vault
						</Button>
					</div>
				</div>

				{/* Stored Credentials Table */}
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead className="text-xs">Portal</TableHead>
							<TableHead className="text-xs">Access Mode</TableHead>
							<TableHead className="text-xs">Username (Masked)</TableHead>
							<TableHead className="text-xs">Password</TableHead>
							<TableHead className="text-xs">Expiry</TableHead>
							<TableHead className="text-xs text-right">Actions</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{isLoading ? (
							<TableRow>
								<TableCell
									colSpan={6}
									className="text-center text-xs text-muted-foreground py-6"
								>
									Loading encrypted vault entries...
								</TableCell>
							</TableRow>
						) : items.length === 0 ? (
							<TableRow>
								<TableCell
									colSpan={6}
									className="text-center text-xs text-muted-foreground py-6"
								>
									No portal entries configured yet.
								</TableCell>
							</TableRow>
						) : (
							items.map((item) => (
								<TableRow key={item.id}>
									<TableCell className="text-xs font-medium">
										{PORTAL_LABELS[item.portalType] || item.portalType}
									</TableCell>
									<TableCell className="text-xs">
										<Badge variant="outline" className="text-[10px]">
											{item.accessMode.replace(/_/g, " ")}
										</Badge>
									</TableCell>
									<TableCell className="text-xs font-mono">
										{item.usernameMasked || "—"}
									</TableCell>
									<TableCell className="text-xs">
										{item.hasPassword ? (
											<Badge variant="secondary" className="text-[10px]">
												Encrypted
											</Badge>
										) : (
											<span className="text-muted-foreground">None</span>
										)}
									</TableCell>
									<TableCell className="text-xs font-mono">
										{item.expiresAt || "—"}
									</TableCell>
									<TableCell className="text-right">
										<div className="flex items-center justify-end gap-1">
											{(item.hasPassword || item.usernameMasked) && (
												<Button
													size="sm"
													variant="ghost"
													className="h-7 text-xs gap-1"
													disabled={revealMutation.isPending}
													onClick={() => revealMutation.mutate(item)}
												>
													<Eye className="h-3.5 w-3.5" /> Reveal
												</Button>
											)}
											<Button
												size="sm"
												variant="ghost"
												className="h-7 w-7 p-0 text-destructive"
												onClick={() => deleteMutation.mutate(item.id)}
											>
												<Trash2 className="h-3.5 w-3.5" />
											</Button>
										</div>
									</TableCell>
								</TableRow>
							))
						)}
					</TableBody>
				</Table>
			</DialogContent>
		</Dialog>
	);
}
