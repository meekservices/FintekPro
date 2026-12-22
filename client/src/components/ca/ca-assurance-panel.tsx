import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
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
import {
	AlertTriangle,
	CheckCircle2,
	Download,
	Lock,
	RefreshCw,
	ShieldAlert,
	ShieldCheck,
} from "lucide-react";

interface CAAssurancePanelProps {
	partnerId: string;
	caProfile?: {
		name?: string;
		firmName?: string;
	};
}

interface AssuranceControl {
	controlId: string;
	name: string;
	frameworkRef: string;
	score: number;
	maxScore: number;
	status: "COMPLIANT" | "ATTENTION" | "CRITICAL";
	summary: string;
}

interface CompliancePackData {
	packVersion: string;
	generatedAt: string;
	partnerId: string;
	packIntegrityHash: string;
	posture: {
		overallScore: number;
		grade: string;
		frameworks: {
			soc2TypeII: number;
			iso27001: number;
			dpdpAct2023: number;
		};
		controls: AssuranceControl[];
		remediationActions: string[];
		engine_version: string;
	};
	piiInventory: {
		totalIndividualClients: number;
		encryptedPanClients: number;
		dpdpConsentedClients: number;
		legacyPlaintextPanCount: number;
		partnerLegacyPanMasked: string | null;
		totalWorkpapers: number;
		wormLockedWorkpapers: number;
	};
	policy: {
		mfaEnforcedForTeam: boolean;
		allowedIpCidrs: string[];
		sessionTimeoutMinutes: number;
		requirePanMaskingInExports: boolean;
		requireHumanApprovalForAiDrafts: boolean;
		dpdpDataRetentionYears: number;
		updatedAt: string | null;
	};
	chainVerification: {
		valid: boolean;
		checkedCount: number;
		brokenAtIndex: number | null;
		reason: string | null;
	};
}

interface WormAuditEvent {
	id: string;
	eventType: string;
	entityType: string;
	entityId: string;
	outputSummary: string;
	confidenceScore: string | null;
	modelVersion: string;
	humanReviewed: boolean;
	reviewedBy: string | null;
	reviewedAt: string | null;
	prevEventHash: string;
	eventHash: string;
	createdAt: string;
}

interface AuditTrailData {
	events: WormAuditEvent[];
	chainVerification: {
		valid: boolean;
		checkedCount: number;
		brokenAtIndex: number | null;
		reason: string | null;
	};
}

const CONTROL_BADGE: Record<string, string> = {
	COMPLIANT:
		"bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
	ATTENTION:
		"bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
	CRITICAL: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
};

/**
 * Enterprise Assurance, FASP-AI v1.0 Legal Defense Governance, PII Encryption Audit
 * and SOC 2 Type II / ISO 27001 / DPDP Act 2023 Readiness Console.
 */
export function CAAssurancePanel({
	partnerId,
	caProfile,
}: CAAssurancePanelProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const packQuery = useQuery<{ success: boolean; data: CompliancePackData }>({
		queryKey: [`/api/ca/assurance/${partnerId}/compliance-pack`],
		enabled: Boolean(partnerId),
	});

	const auditQuery = useQuery<{ success: boolean; data: AuditTrailData }>({
		queryKey: [`/api/ca/assurance/${partnerId}/audit-trail`],
		enabled: Boolean(partnerId),
	});

	const pack = packQuery.data?.data;
	const audit = auditQuery.data?.data;

	const [policyDraft, setPolicyDraft] = useState({
		mfaEnforcedForTeam: true,
		allowedIpCidrsText: "",
		sessionTimeoutMinutes: 30,
		requirePanMaskingInExports: true,
		requireHumanApprovalForAiDrafts: true,
		dpdpDataRetentionYears: 8,
	});

	useEffect(() => {
		if (!pack?.policy) return;
		setPolicyDraft({
			mfaEnforcedForTeam: pack.policy.mfaEnforcedForTeam,
			allowedIpCidrsText: (pack.policy.allowedIpCidrs || []).join(", "),
			sessionTimeoutMinutes: pack.policy.sessionTimeoutMinutes,
			requirePanMaskingInExports: pack.policy.requirePanMaskingInExports,
			requireHumanApprovalForAiDrafts:
				pack.policy.requireHumanApprovalForAiDrafts,
			dpdpDataRetentionYears: pack.policy.dpdpDataRetentionYears,
		});
	}, [pack?.policy]);

	const savePolicyMutation = useMutation({
		mutationFn: async () => {
			const cidrs = policyDraft.allowedIpCidrsText
				.split(",")
				.map((s) => s.trim())
				.filter(Boolean);
			return await apiRequest(
				`/api/ca/assurance/${partnerId}/security-policy`,
				{
					method: "PATCH",
					body: JSON.stringify({
						mfaEnforcedForTeam: policyDraft.mfaEnforcedForTeam,
						allowedIpCidrs: cidrs,
						sessionTimeoutMinutes: Number(policyDraft.sessionTimeoutMinutes),
						requirePanMaskingInExports: policyDraft.requirePanMaskingInExports,
						requireHumanApprovalForAiDrafts:
							policyDraft.requireHumanApprovalForAiDrafts,
						dpdpDataRetentionYears: Number(policyDraft.dpdpDataRetentionYears),
					}),
				},
			);
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: [`/api/ca/assurance/${partnerId}/compliance-pack`],
			});
			queryClient.invalidateQueries({
				queryKey: [`/api/ca/assurance/${partnerId}/audit-trail`],
			});
			toast({
				title: "Security Policy Updated",
				description:
					"Controls saved and recorded in the tamper-evident WORM audit log.",
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Policy Save Failed",
				description:
					err.message ||
					"Check IP CIDR syntax (IPv4/CIDR), timeout (5–480), and retention (8–15).",
				variant: "destructive",
			});
		},
	});

	const reviewMutation = useMutation({
		mutationFn: async (eventId: string) => {
			return await apiRequest(
				`/api/ca/assurance/${partnerId}/audit-trail/${eventId}/review`,
				{
					method: "POST",
					body: JSON.stringify({
						reviewerName: caProfile?.name || "Practicing CA",
					}),
				},
			);
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: [`/api/ca/assurance/${partnerId}/audit-trail`],
			});
			queryClient.invalidateQueries({
				queryKey: [`/api/ca/assurance/${partnerId}/compliance-pack`],
			});
			toast({
				title: "CA Review Recorded",
				description:
					"Human sign-off attached without altering the WORM hash chain.",
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Review Failed",
				description: err.message || "Could not record CA review.",
				variant: "destructive",
			});
		},
	});

	const handleDownloadPack = () => {
		if (!pack) return;
		const blob = new Blob([JSON.stringify(pack, null, 2)], {
			type: "application/json",
		});
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `fintekpro-soc2-iso-dpdp-pack-${partnerId.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.json`;
		a.click();
		URL.revokeObjectURL(url);
		toast({
			title: "Compliance Pack Downloaded",
			description: `Integrity SHA-256: ${pack.packIntegrityHash.slice(0, 16)}...`,
		});
	};

	const isLoading = packQuery.isLoading || auditQuery.isLoading;
	const chainValid = audit?.chainVerification?.valid ?? pack?.chainVerification?.valid ?? true;

	return (
		<div className="space-y-6">
			{/* Top Readiness Banner */}
			<Card>
				<CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
					<div>
						<CardTitle className="flex items-center gap-2 text-lg">
							<Lock className="h-5 w-5 text-primary" />
							Enterprise Assurance & SOC 2 / ISO 27001 / DPDP Desk
						</CardTitle>
						<CardDescription>
							FASP-AI v1.0 legal defense governance, PII encryption audit, and
							tamper-evident WORM audit log.
						</CardDescription>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<Button
							variant="outline"
							size="sm"
							onClick={() => {
								packQuery.refetch();
								auditQuery.refetch();
							}}
							disabled={isLoading}
						>
							<RefreshCw className="h-4 w-4 mr-1.5" />
							Refresh
						</Button>
						<Button
							size="sm"
							onClick={handleDownloadPack}
							disabled={!pack}
						>
							<Download className="h-4 w-4 mr-1.5" />
							Download Compliance Pack (JSON)
						</Button>
					</div>
				</CardHeader>
				<CardContent className="space-y-4">
					{isLoading && !pack ? (
						<p className="text-sm text-muted-foreground">
							Computing live compliance posture and verifying SHA-256 audit chain...
						</p>
					) : pack ? (
						<>
							<div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
								<div className="rounded-lg border p-3.5">
									<p className="text-xs text-muted-foreground">Overall Grade</p>
									<div className="mt-1 flex items-baseline gap-2">
										<span className="text-2xl font-bold">
											{pack.posture.overallScore}/100
										</span>
										<Badge variant="secondary">{pack.posture.grade}</Badge>
									</div>
								</div>
								<div className="rounded-lg border p-3.5">
									<p className="text-xs text-muted-foreground">SOC 2 Type II</p>
									<p className="mt-1 text-2xl font-bold">
										{pack.posture.frameworks.soc2TypeII}%
									</p>
									<Progress
										value={pack.posture.frameworks.soc2TypeII}
										className="h-1.5 mt-2"
									/>
								</div>
								<div className="rounded-lg border p-3.5">
									<p className="text-xs text-muted-foreground">ISO 27001</p>
									<p className="mt-1 text-2xl font-bold">
										{pack.posture.frameworks.iso27001}%
									</p>
									<Progress
										value={pack.posture.frameworks.iso27001}
										className="h-1.5 mt-2"
									/>
								</div>
								<div className="rounded-lg border p-3.5">
									<p className="text-xs text-muted-foreground">DPDP Act 2023</p>
									<p className="mt-1 text-2xl font-bold">
										{pack.posture.frameworks.dpdpAct2023}%
									</p>
									<Progress
										value={pack.posture.frameworks.dpdpAct2023}
										className="h-1.5 mt-2"
									/>
								</div>
							</div>

							<div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
								<span className="font-mono">
									Engine: {pack.posture.engine_version}
								</span>
								<span>•</span>
								<span className="font-mono">
									Seal SHA-256: {pack.packIntegrityHash.slice(0, 16)}…
								</span>
								<span>•</span>
								<Badge
									className={
										chainValid
											? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300"
											: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300"
									}
								>
									{chainValid ? (
										<>
											<ShieldCheck className="h-3 w-3 mr-1" />
											Hash Chain Verified (
											{audit?.chainVerification.checkedCount ??
												pack.chainVerification.checkedCount}{" "}
											events)
										</>
									) : (
										<>
											<ShieldAlert className="h-3 w-3 mr-1" />
											Chain Integrity Alert
										</>
									)}
								</Badge>
							</div>
						</>
					) : (
						<p className="text-sm text-destructive">
							Unable to load compliance pack. Please verify partner access.
						</p>
					)}
				</CardContent>
			</Card>

			{/* Controls Breakdown + PII Inventory & Remediation */}
			{pack && (
				<div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
					<Card className="lg:col-span-2">
						<CardHeader>
							<CardTitle className="text-base">
								5-Pillar Institutional Control Scorecard
							</CardTitle>
							<CardDescription>
								Deterministic evaluation aligned to SOC 2, ISO 27001, DPDP Act
								2023, and FASP-AI v1.0.
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-3">
							{pack.posture.controls.map((control) => (
								<div
									key={control.controlId}
									className="rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
								>
									<div className="space-y-0.5">
										<div className="flex items-center gap-2">
											<span className="font-medium text-sm">{control.name}</span>
											<Badge
												className={CONTROL_BADGE[control.status] || "bg-muted"}
											>
												{control.status}
											</Badge>
										</div>
										<p className="text-[11px] text-muted-foreground">
											{control.frameworkRef}
										</p>
										<p className="text-xs text-muted-foreground">
											{control.summary}
										</p>
									</div>
									<div className="text-right shrink-0">
										<span className="text-lg font-bold">
											{control.score}/{control.maxScore}
										</span>
									</div>
								</div>
							))}
						</CardContent>
					</Card>

					<div className="space-y-6">
						<Card>
							<CardHeader>
								<CardTitle className="text-base">
									PII Encryption Inventory
								</CardTitle>
							</CardHeader>
							<CardContent className="space-y-2.5 text-sm">
								<div className="flex justify-between">
									<span className="text-muted-foreground">Encrypted Clients</span>
									<span className="font-medium">
										{pack.piiInventory.encryptedPanClients}/
										{pack.piiInventory.totalIndividualClients}
									</span>
								</div>
								<div className="flex justify-between">
									<span className="text-muted-foreground">DPDP Consented</span>
									<span className="font-medium">
										{pack.piiInventory.dpdpConsentedClients}/
										{pack.piiInventory.totalIndividualClients}
									</span>
								</div>
								<div className="flex justify-between">
									<span className="text-muted-foreground">
										WORM-Locked Papers
									</span>
									<span className="font-medium">
										{pack.piiInventory.wormLockedWorkpapers}/
										{pack.piiInventory.totalWorkpapers}
									</span>
								</div>
								<div className="flex justify-between">
									<span className="text-muted-foreground">
										Legacy Plaintext PAN
									</span>
									<Badge
										className={
											pack.piiInventory.legacyPlaintextPanCount === 0
												? CONTROL_BADGE.COMPLIANT
												: CONTROL_BADGE.CRITICAL
										}
									>
										{pack.piiInventory.legacyPlaintextPanCount}
									</Badge>
								</div>
								{pack.piiInventory.partnerLegacyPanMasked && (
									<p className="text-[11px] text-amber-600 dark:text-amber-400">
										Masked partner ref:{" "}
										<span className="font-mono">
											{pack.piiInventory.partnerLegacyPanMasked}
										</span>{" "}
										(schedule encryption rotation)
									</p>
								)}
							</CardContent>
						</Card>

						<Card>
							<CardHeader>
								<CardTitle className="text-base flex items-center gap-1.5">
									<AlertTriangle className="h-4 w-4 text-amber-500" />
									Remediation Actions
								</CardTitle>
							</CardHeader>
							<CardContent>
								{pack.posture.remediationActions.length === 0 ? (
									<p className="text-xs text-emerald-600 flex items-center gap-1.5">
										<CheckCircle2 className="h-4 w-4" />
										No open assurance gaps detected.
									</p>
								) : (
									<ul className="space-y-2 text-xs text-muted-foreground list-disc pl-4">
										{pack.posture.remediationActions.map((item, idx) => (
											<li key={idx}>{item}</li>
										))}
									</ul>
								)}
							</CardContent>
						</Card>
					</div>
				</div>
			)}

			{/* Security & FASP-AI Governance Policy Editor */}
			<Card>
				<CardHeader>
					<CardTitle className="text-base">
						Firm Security & FASP-AI Governance Policy
					</CardTitle>
					<CardDescription>
						Every update creates an immutable SHA-256 hash-chained WORM event.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-5">
					<div className="grid grid-cols-1 md:grid-cols-3 gap-4">
						<div className="flex items-center justify-between rounded-lg border p-3">
							<div>
								<Label className="text-sm font-medium">MFA Enforced</Label>
								<p className="text-[11px] text-muted-foreground">
									Require MFA for team seats
								</p>
							</div>
							<Switch
								checked={policyDraft.mfaEnforcedForTeam}
								onCheckedChange={(checked) =>
									setPolicyDraft((d) => ({ ...d, mfaEnforcedForTeam: checked }))
								}
							/>
						</div>
						<div className="flex items-center justify-between rounded-lg border p-3">
							<div>
								<Label className="text-sm font-medium">Mask PAN Exports</Label>
								<p className="text-[11px] text-muted-foreground">
									Mask PANs in downloadable packs
								</p>
							</div>
							<Switch
								checked={policyDraft.requirePanMaskingInExports}
								onCheckedChange={(checked) =>
									setPolicyDraft((d) => ({
										...d,
										requirePanMaskingInExports: checked,
									}))
								}
							/>
						</div>
						<div className="flex items-center justify-between rounded-lg border p-3">
							<div>
								<Label className="text-sm font-medium">
									Mandatory AI CA Sign-Off
								</Label>
								<p className="text-[11px] text-muted-foreground">
									Block filing without human review
								</p>
							</div>
							<Switch
								checked={policyDraft.requireHumanApprovalForAiDrafts}
								onCheckedChange={(checked) =>
									setPolicyDraft((d) => ({
										...d,
										requireHumanApprovalForAiDrafts: checked,
									}))
								}
							/>
						</div>
					</div>

					<div className="grid grid-cols-1 md:grid-cols-3 gap-4">
						<div className="space-y-1.5">
							<Label htmlFor="session-timeout">Session Timeout (minutes)</Label>
							<Input
								id="session-timeout"
								type="number"
								min={5}
								max={480}
								value={policyDraft.sessionTimeoutMinutes}
								onChange={(e) =>
									setPolicyDraft((d) => ({
										...d,
										sessionTimeoutMinutes: Number(e.target.value),
									}))
								}
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="dpdp-retention">DPDP Retention (years)</Label>
							<Input
								id="dpdp-retention"
								type="number"
								min={8}
								max={15}
								value={policyDraft.dpdpDataRetentionYears}
								onChange={(e) =>
									setPolicyDraft((d) => ({
										...d,
										dpdpDataRetentionYears: Number(e.target.value),
									}))
								}
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="ip-cidrs">IP Allowlist CIDRs (comma-separated)</Label>
							<Input
								id="ip-cidrs"
								placeholder="203.0.113.10/32, 10.0.0.0/24"
								value={policyDraft.allowedIpCidrsText}
								onChange={(e) =>
									setPolicyDraft((d) => ({
										...d,
										allowedIpCidrsText: e.target.value,
									}))
								}
							/>
						</div>
					</div>

					<div className="flex justify-end">
						<Button
							onClick={() => savePolicyMutation.mutate()}
							disabled={savePolicyMutation.isPending}
						>
							{savePolicyMutation.isPending ? "Saving..." : "Save Security Policy"}
						</Button>
					</div>
				</CardContent>
			</Card>

			{/* Tamper-Evident WORM Audit Log */}
			<Card>
				<CardHeader>
					<CardTitle className="text-base">
						Tamper-Evident WORM Audit Trail
					</CardTitle>
					<CardDescription>
						SHA-256 hash-chained record of AI-assisted drafts, security changes,
						and practicing CA reviews.
					</CardDescription>
				</CardHeader>
				<CardContent>
					{!audit?.events || audit.events.length === 0 ? (
						<p className="text-sm text-muted-foreground py-6 text-center">
							No WORM audit events recorded yet. Save a security policy or draft
							a notice rebuttal to initialize the hash chain.
						</p>
					) : (
						<div className="overflow-x-auto">
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Event</TableHead>
										<TableHead>Entity</TableHead>
										<TableHead>Confidence</TableHead>
										<TableHead>Hash Prefix</TableHead>
										<TableHead>CA Review</TableHead>
										<TableHead className="text-right">Action</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{audit.events.map((ev) => (
										<TableRow key={ev.id}>
											<TableCell className="text-xs font-medium">
												<div>{ev.eventType.replace(/_/g, " ")}</div>
												<div className="text-[10px] text-muted-foreground">
													{new Date(ev.createdAt).toLocaleString("en-IN")}
												</div>
											</TableCell>
											<TableCell className="text-xs">
												<div className="font-mono">{ev.entityId}</div>
												<div className="text-[10px] text-muted-foreground">
													{ev.entityType}
												</div>
											</TableCell>
											<TableCell className="text-xs">
												{ev.confidenceScore !== null ? (
													<Badge
														variant="outline"
														className={
															Number(ev.confidenceScore) < 0.75
																? "border-amber-500 text-amber-600"
																: ""
														}
													>
														{Math.round(Number(ev.confidenceScore) * 100)}%
													</Badge>
												) : (
													"—"
												)}
											</TableCell>
											<TableCell className="font-mono text-[11px] text-muted-foreground">
												{ev.eventHash.slice(0, 12)}…
											</TableCell>
											<TableCell className="text-xs">
												{ev.humanReviewed ? (
													<Badge className={CONTROL_BADGE.COMPLIANT}>
														Reviewed
													</Badge>
												) : (
													<Badge className={CONTROL_BADGE.ATTENTION}>
														Pending
													</Badge>
												)}
											</TableCell>
											<TableCell className="text-right">
												{!ev.humanReviewed && (
													<Button
														variant="outline"
														size="sm"
														onClick={() => reviewMutation.mutate(ev.id)}
														disabled={reviewMutation.isPending}
													>
														Mark CA Reviewed
													</Button>
												)}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						</div>
					)}
				</CardContent>
			</Card>
		</div>
	);
}
