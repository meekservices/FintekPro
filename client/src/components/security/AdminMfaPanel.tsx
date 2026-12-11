import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
	CheckCircle2,
	Copy,
	Fingerprint,
	KeyRound,
	Loader2,
	Lock,
	RefreshCw,
	ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

interface MfaStatusResponse {
	success: boolean;
	required?: boolean;
	verified?: boolean;
	verifiedAt?: string | null;
	expiresAt?: string | null;
	totpConfigured?: boolean;
	twoFactorEnabled?: boolean;
}

interface TotpSetupPayload {
	otpauthUri: string;
	secret: string;
	note?: string;
}

interface WebAuthnStatusResponse {
	enrolled?: boolean;
	hasCredentials?: boolean;
}

function base64urlToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
	const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
	const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
	const binary = atob(padded);
	const out = new Uint8Array(new ArrayBuffer(binary.length));
	for (let i = 0; i < binary.length; i++) {
		out[i] = binary.charCodeAt(i);
	}
	return out;
}

function bufferToBase64url(buf: ArrayBuffer): string {
	const bytes = new Uint8Array(buf);
	let str = "";
	for (let i = 0; i < bytes.byteLength; i++) {
		str += String.fromCharCode(bytes[i]);
	}
	return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

export interface AdminMfaPanelProps {
	/** Called immediately after a successful TOTP verify/confirm so parent pages can refetch protected data. */
	onVerified?: () => void;
	/** Compact mode for inline embedding inside locked admin pages like Algo Test Centre. */
	compact?: boolean;
}

/**
 * SEBI CSCRF 2023 Clause 4.3 Multi-Factor Authentication (TOTP + WebAuthn Passkey) Panel.
 * Supports first-time TOTP setup (/api/mfa/setup-totp + /api/mfa/confirm-totp) and
 * 8-hour session verification (/api/mfa/verify-totp).
 */
export function AdminMfaPanel({ onVerified, compact = false }: AdminMfaPanelProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();
	const [totpCode, setTotpCode] = useState("");
	const [setupData, setSetupData] = useState<TotpSetupPayload | null>(null);

	const {
		data: mfaStatus,
		isLoading: loadingStatus,
		refetch: refetchStatus,
	} = useQuery<MfaStatusResponse>({
		queryKey: ["/api/mfa/status"],
		retry: false,
	});

	const { data: webauthnStatus } = useQuery<WebAuthnStatusResponse>({
		queryKey: ["/api/webauthn/status"],
		retry: false,
	});

	const hasPasskey = Boolean(webauthnStatus?.enrolled || webauthnStatus?.hasCredentials);
	const webauthnSupported =
		typeof window !== "undefined" && Boolean(window.PublicKeyCredential && navigator.credentials);

	const passkeyVerifyMutation = useMutation({
		mutationFn: async () => {
			const optionsRes = (await apiRequest("/api/webauthn/authenticate/options", {
				method: "POST",
			})) as {
				challenge: string;
				timeout?: number;
				rpId?: string;
				userVerification?: UserVerificationRequirement;
				allowCredentials?: Array<{ id: string; type: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }>;
			};

			const assertion = (await navigator.credentials.get({
				publicKey: {
					...optionsRes,
					challenge: base64urlToUint8Array(optionsRes.challenge),
					allowCredentials: (optionsRes.allowCredentials ?? []).map((c) => ({
						...c,
						id: base64urlToUint8Array(c.id),
					})),
				},
			})) as PublicKeyCredential | null;

			if (!assertion) throw new Error("Biometric verification cancelled");
			const resp = assertion.response as AuthenticatorAssertionResponse;
			const payload = {
				id: assertion.id,
				rawId: bufferToBase64url(assertion.rawId),
				type: assertion.type,
				response: {
					authenticatorData: bufferToBase64url(resp.authenticatorData),
					clientDataJSON: bufferToBase64url(resp.clientDataJSON),
					signature: bufferToBase64url(resp.signature),
					userHandle: resp.userHandle ? bufferToBase64url(resp.userHandle) : null,
				},
				clientExtensionResults: assertion.getClientExtensionResults(),
			};

			return apiRequest("/api/webauthn/authenticate/verify", {
				method: "POST",
				body: JSON.stringify(payload),
			});
		},
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: ["/api/mfa/status"] });
			void queryClient.invalidateQueries();
			toast({
				title: "Biometric Verified (8-Hour Session Unlocked)",
				description: "SEBI CSCRF Clause 4.3 passkey verification succeeded.",
			});
			onVerified?.();
		},
		onError: (err: unknown) => {
			const isCancelled = err instanceof Error && err.name === "NotAllowedError";
			toast({
				title: isCancelled ? "Verification Cancelled" : "Passkey Verification Failed",
				description: isCancelled
					? "Biometric prompt was dismissed. Try again or use TOTP."
					: err instanceof Error
						? err.message
						: "Could not verify biometric passkey.",
				variant: "destructive",
			});
		},
	});

	const setupMutation = useMutation({
		mutationFn: async () => {
			const res = await apiRequest("/api/mfa/setup-totp", { method: "POST" });
			return (res?.data ?? res) as TotpSetupPayload;
		},
		onSuccess: (data) => {
			setSetupData(data);
			setTotpCode("");
			toast({
				title: "Authenticator Setup Ready",
				description:
					"Scan the QR code or enter the secret key in Google Authenticator / Authy, then enter the 6-digit code below.",
			});
		},
		onError: (err: unknown) => {
			toast({
				title: "Failed to initiate TOTP setup",
				description: err instanceof Error ? err.message : "Please try again.",
				variant: "destructive",
			});
		},
	});

	const confirmOrVerifyMutation = useMutation({
		mutationFn: async (code: string) => {
			const endpoint = setupData ? "/api/mfa/confirm-totp" : "/api/mfa/verify-totp";
			return apiRequest(endpoint, {
				method: "POST",
				body: JSON.stringify({ code }),
			});
		},
		onSuccess: () => {
			setTotpCode("");
			setSetupData(null);
			void queryClient.invalidateQueries({ queryKey: ["/api/mfa/status"] });
			toast({
				title: "MFA Verified (8-Hour Session Unlocked)",
				description: "SEBI CSCRF Clause 4.3 verification succeeded.",
			});
			onVerified?.();
		},
		onError: (err: unknown) => {
			toast({
				title: "Invalid or Expired Code",
				description:
					err instanceof Error
						? err.message
						: "Enter the current 6-digit code from your authenticator app.",
				variant: "destructive",
			});
		},
	});

	const handleSubmitCode = (e: React.FormEvent) => {
		e.preventDefault();
		const cleaned = totpCode.replace(/\s+/g, "");
		if (!/^\d{6}$/.test(cleaned)) {
			toast({
				title: "6-Digit Code Required",
				description: "Please enter the 6-digit code from your authenticator app.",
				variant: "destructive",
			});
			return;
		}
		confirmOrVerifyMutation.mutate(cleaned);
	};

	const copySecret = async () => {
		if (!setupData?.secret) return;
		try {
			await navigator.clipboard.writeText(setupData.secret);
			toast({ title: "Secret Key Copied", description: "Paste into your authenticator app." });
		} catch {
			toast({ title: "Copy Failed", description: "Select and copy the key manually.", variant: "destructive" });
		}
	};

	const isVerified = Boolean(mfaStatus?.verified);
	const totpConfigured = Boolean(mfaStatus?.totpConfigured);

	return (
		<Card className={compact ? "border-amber-500/40 bg-amber-500/5" : undefined}>
			<CardHeader>
				<div className="flex flex-wrap items-center justify-between gap-2">
					<CardTitle className="flex items-center gap-2 text-lg">
						{isVerified ? (
							<ShieldCheck className="h-5 w-5 text-emerald-500" />
						) : (
							<Lock className="h-5 w-5 text-amber-500" />
						)}
						Two-Factor Authentication (SEBI CSCRF Clause 4.3)
					</CardTitle>
					<div className="flex items-center gap-2">
						{loadingStatus ? (
							<Badge variant="outline">Checking…</Badge>
						) : isVerified ? (
							<Badge className="bg-emerald-600 text-white">
								<CheckCircle2 className="h-3.5 w-3.5 mr-1" />
								Session MFA Verified (8h TTL)
							</Badge>
						) : (
							<Badge variant="destructive">MFA Verification Required</Badge>
						)}
						<Button
							type="button"
							variant="ghost"
							size="icon"
							onClick={() => void refetchStatus()}
							title="Refresh MFA status"
						>
							<RefreshCw className="h-4 w-4" />
						</Button>
					</div>
				</div>
				<CardDescription>
					Super Admin &amp; Compliance sessions require TOTP (Google Authenticator / Authy) or WebAuthn Passkey verification once every 8 hours to access privileged trading and risk endpoints.
				</CardDescription>
			</CardHeader>

			<CardContent className="space-y-4">
				{isVerified && mfaStatus?.expiresAt && (
					<div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
						Your privileged session is unlocked until{" "}
						<strong>{new Date(mfaStatus.expiresAt).toLocaleString("en-IN")}</strong>.
					</div>
				)}

				{/* Setup QR / Manual Secret Flow */}
				{setupData && (
					<div className="rounded-lg border bg-background p-4 space-y-3">
						<p className="text-sm font-medium">
							Step 1: Scan this QR code in Google Authenticator, Authy, or Apple Passwords
						</p>
						<div className="flex flex-wrap items-center gap-4">
							<img
								src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(setupData.otpauthUri)}`}
								alt="TOTP Authenticator QR Code"
								className="h-44 w-44 rounded-md border bg-white p-2"
							/>
							<div className="space-y-2 flex-1 min-w-[220px]">
								<p className="text-xs text-muted-foreground">
									Or enter this Base32 manual setup key:
								</p>
								<div className="flex items-center gap-2">
									<code className="rounded bg-muted px-2.5 py-1.5 text-xs font-mono tracking-wider break-all">
										{setupData.secret}
									</code>
									<Button type="button" size="sm" variant="outline" onClick={copySecret}>
										<Copy className="h-3.5 w-3.5 mr-1" />
										Copy
									</Button>
								</div>
								<p className="text-xs text-muted-foreground">
									Step 2: Enter the 6-digit code shown in your app below to activate and unlock your session.
								</p>
							</div>
						</div>
					</div>
				)}

				{/* Primary 1-Click WebAuthn Biometric Passkey Unlock */}
				{hasPasskey && webauthnSupported && !isVerified && (
					<div className="flex flex-wrap items-center gap-3">
						<Button
							type="button"
							onClick={() => passkeyVerifyMutation.mutate()}
							disabled={passkeyVerifyMutation.isPending}
							className="bg-blue-600 hover:bg-blue-700 text-white font-semibold"
							data-testid="button-verify-mfa-passkey"
						>
							{passkeyVerifyMutation.isPending ? (
								<Loader2 className="h-4 w-4 mr-2 animate-spin" />
							) : (
								<Fingerprint className="h-4 w-4 mr-2" />
							)}
							Verify with Face ID / Touch ID (Unlock 8h)
						</Button>
						<span className="text-xs text-muted-foreground">
							Recommended — SEBI CSCRF Clause 4.3 hardware passkey
						</span>
					</div>
				)}

				{/* 6-Digit Code Entry Form (shown when TOTP is configured OR during setup confirmation) */}
				{(totpConfigured || setupData) && !isVerified && (
					<form onSubmit={handleSubmitCode} className="flex flex-wrap items-center gap-3">
						<div className="flex-1 min-w-[200px] max-w-xs">
							<Input
								type="text"
								inputMode="numeric"
								maxLength={6}
								placeholder="Enter 6-digit TOTP code"
								value={totpCode}
								onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
								className="font-mono tracking-widest text-center text-base"
								data-testid="input-mfa-totp-code"
							/>
						</div>
						<Button
							type="submit"
							disabled={confirmOrVerifyMutation.isPending || totpCode.length !== 6}
							data-testid="button-verify-mfa-totp"
						>
							{confirmOrVerifyMutation.isPending ? (
								<Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
							) : (
								<KeyRound className="h-4 w-4 mr-1.5" />
							)}
							{setupData ? "Confirm & Unlock 8h Session" : "Verify TOTP & Unlock"}
						</Button>
					</form>
				)}

				{/* Action buttons for Setup / Reconfigure / Passkeys */}
				<div className="flex flex-wrap items-center gap-3 pt-1">
					{!setupData && (
						<Button
							type="button"
							variant={totpConfigured ? "outline" : "default"}
							onClick={() => setupMutation.mutate()}
							disabled={setupMutation.isPending}
							data-testid="button-setup-mfa-totp"
						>
							{setupMutation.isPending ? (
								<Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
							) : (
								<KeyRound className="h-4 w-4 mr-1.5" />
							)}
							{totpConfigured ? "Reconfigure Authenticator App" : "Set Up Authenticator App (TOTP)"}
						</Button>
					)}
					<Button type="button" variant="outline" asChild>
						<Link href="/biometric-settings">
							<Fingerprint className="h-4 w-4 mr-1.5" />
							Manage WebAuthn Passkeys
						</Link>
					</Button>
				</div>
			</CardContent>
		</Card>
	);
}
