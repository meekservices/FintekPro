import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { CARegimeAndCgWorkbench } from "./ca-regime-and-cg-workbench";
import { CAThreeWayReconWorkbench } from "./ca-three-way-recon-dialog";
import { CATaxMemoryDialog } from "./ca-tax-memory-dialog";
import { CAPortalCredentialsDialog } from "./ca-portal-credentials-dialog";
import { CAClientRelationshipsDialog } from "./ca-client-relationships-dialog";
import { CAScrutinyShieldAndCopilotPanel } from "./ca-scrutiny-shield-and-copilot-panel";
import {
	Briefcase,
	Database,
	ExternalLink,
	FolderLock,
	GitFork,
	KeyRound,
	Link2,
	Lock,
	Plus,
	RefreshCw,
	Scale,
	Send,
	Sparkles,
} from "lucide-react";

export interface Client360Ref {
	id: string;
	fullName: string;
	maskedPan: string;
	taxpayerCategory: "INDIVIDUAL" | "HUF";
	residentialStatus: "RESIDENT" | "NRI" | "RNOR";
	consentStatus: string;
	email?: string | null;
	mobile?: string | null;
	dateOfBirth?: string | null;
	defaultItrForm?: string | null;
	assessmentYear?: string | null;
}

interface Client360Response {
	success: boolean;
	data: {
		profile: {
			id: string;
			name: string;
			maskedPan: string;
			category: string;
			residentialStatus: string;
			consentStatus: string;
		};
		cases: Array<{
			id: string;
			assessmentYear: string;
			itrFormType: string | null;
			filingType: string | null;
			status: string;
			itrAcknowledgementNo: string | null;
			salaryIncome: number;
			interestIncome: number;
			dividendIncome: number;
			capitalGainsStcg: number;
			capitalGainsLtcg: number;
			tdsPaid: number;
		}>;
		pbcRequests: Array<{
			id: string;
			assessmentOrFy: string;
			dueDate: string;
			status: string;
			requestedDocuments: Array<{
				docId: string;
				label: string;
				received: boolean;
				aiVerification?: {
					verified: boolean;
					status: string;
					detectedDocType: string;
					detectedAssessmentYear: string | null;
					warnings: string[];
				};
			}>;
		}>;
		workingPapers: Array<{
			id: string;
			title: string;
			fileName: string;
			folderSection: string;
			financialYear: string;
			wormLocked: boolean;
			retentionUntil: string;
		}>;
		taxMemorySummary: {
			totalLots: number;
			openAlertsCount: number;
			openAlerts: Array<{
				id: string;
				title: string;
				priority: string;
				dueDate: string | null;
			}>;
			foreignDisposalStcgInr: number;
			foreignDisposalLtcgInr: number;
		};
		reconPrefill: {
			salary: number;
			domesticDividends: number;
			savingsInterest: number;
			stcg: number;
			ltcg: number;
			tdsTotal: number;
		};
	};
}

interface CAClient360DrawerProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	partnerId: string;
	globalAy: string;
	client: Client360Ref | null;
	onOpenCaseWorkspace: (caseId: string, tab?: string) => void;
}

/**
 * Unified Client 360° Workspace consolidating Regime Comparison, 3-Way Recon,
 * Tax Memory, PBC & Working Papers, Cases, Portal Vault, and Family/Entity Graph
 * under a single pinned KDK-style client header.
 */
export function CAClient360Drawer({
	open,
	onOpenChange,
	partnerId,
	globalAy,
	client,
	onOpenCaseWorkspace,
}: CAClient360DrawerProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();
	const [subTab, setSubTab] = useState("ai_shield");
	const [taxMemoryOpen, setTaxMemoryOpen] = useState(false);
	const [vaultOpen, setVaultOpen] = useState(false);
	const [relationsOpen, setRelationsOpen] = useState(false);

	const { data: res, isLoading, refetch } = useQuery<Client360Response>({
		queryKey: [`/api/ca/client-360/${partnerId}/individual/${client?.id}`, globalAy],
		queryFn: () =>
			apiRequest(
				`/api/ca/client-360/${partnerId}/individual/${client?.id}?assessmentYear=${encodeURIComponent(globalAy)}`,
			),
		enabled: open && Boolean(partnerId && client?.id),
	});

	const createPbcMutation = useMutation({
		mutationFn: async () => {
			if (!client) return null;
			return apiRequest(`/api/ca/pbc/${partnerId}`, {
				method: "POST",
				body: JSON.stringify({
					individualClientId: client.id,
					clientName: client.fullName,
					clientEmail: client.email || undefined,
					clientMobile: client.mobile || undefined,
					assessmentOrFy: `AY ${globalAy}`,
					dueDate: new Date(Date.now() + 14 * 86_400_000)
						.toISOString()
						.split("T")[0],
				}),
			});
		},
		onSuccess: () => {
			toast({ title: "PBC Checklist created for client" });
			refetch();
			queryClient.invalidateQueries({ queryKey: [`/api/ca/pbc/${partnerId}`] });
		},
		onError: (err: Error) =>
			toast({ title: "Error", description: err.message, variant: "destructive" }),
	});

	const copyPbcLinkMutation = useMutation({
		mutationFn: async (requestId: string) =>
			apiRequest(`/api/ca/pbc/${partnerId}/${requestId}/upload-link`, {
				method: "POST",
				body: JSON.stringify({ expiresInDays: 14 }),
			}),
		onSuccess: (out: any) => {
			if (out?.data?.uploadUrl) {
				navigator.clipboard?.writeText(out.data.uploadUrl);
				toast({
					title: "Self-Serve Upload Link Copied",
					description: "Client can upload documents directly without logging in.",
				});
			}
		},
	});

	if (!client) return null;

	const data = res?.data;
	const latestCase = data?.cases?.[0] || null;

	return (
		<>
			<Dialog open={open} onOpenChange={onOpenChange}>
				<DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto p-0">
					{/* Pinned KDK-Style Client Header */}
					<DialogHeader className="sticky top-0 z-10 bg-card border-b px-6 py-4 space-y-2">
						<div className="flex flex-wrap items-center justify-between gap-3">
							<div>
								<DialogTitle className="text-lg flex flex-wrap items-center gap-2">
									<span>{client.fullName}</span>
									<Badge variant="outline" className="font-mono text-xs">
										{client.maskedPan}
									</Badge>
									<Badge variant="secondary" className="text-[10px]">
										{client.taxpayerCategory} | {client.residentialStatus}
									</Badge>
									<Badge className="text-[10px]">AY {globalAy}</Badge>
								</DialogTitle>
								<p className="text-xs text-muted-foreground mt-0.5">
									Consent:{" "}
									<strong>{client.consentStatus.replace(/_/g, " ")}</strong>
									{client.defaultItrForm ? ` • Default ${client.defaultItrForm}` : ""}
									{latestCase?.itrAcknowledgementNo
										? ` • Last Ack: ${latestCase.itrAcknowledgementNo}`
										: ""}
								</p>
							</div>
							<div className="flex flex-wrap items-center gap-1.5 text-[11px]">
								<Badge
									variant={
										(data?.taxMemorySummary.openAlertsCount || 0) > 0
											? "destructive"
											: "outline"
									}
								>
									Alerts: {data?.taxMemorySummary.openAlertsCount ?? "—"}
								</Badge>
								<Badge variant="outline">
									Lots: {data?.taxMemorySummary.totalLots ?? "—"}
								</Badge>
								<Badge variant="outline">
									Cases: {data?.cases.length ?? "—"}
								</Badge>
								<Badge variant="outline">
									Docs: {data?.workingPapers.length ?? "—"}
								</Badge>
							</div>
						</div>
					</DialogHeader>

					<div className="p-5">
						{isLoading ? (
							<div className="flex items-center justify-center py-12">
								<RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
							</div>
						) : (
							<Tabs value={subTab} onValueChange={setSubTab} className="space-y-4">
								<TabsList className="flex flex-wrap h-auto gap-1">
									<TabsTrigger value="ai_shield" className="text-xs gap-1">
										<Sparkles className="h-3.5 w-3.5 text-indigo-600" /> Notice Protect &amp; AI
									</TabsTrigger>
									<TabsTrigger value="regime" className="text-xs gap-1">
										<Scale className="h-3.5 w-3.5" /> Regime &amp; CG
									</TabsTrigger>
									<TabsTrigger value="recon" className="text-xs gap-1">
										<Scale className="h-3.5 w-3.5" /> 3-Way Recon
									</TabsTrigger>
									<TabsTrigger value="memory" className="text-xs gap-1">
										<Database className="h-3.5 w-3.5" /> Tax Memory
									</TabsTrigger>
									<TabsTrigger value="pbc" className="text-xs gap-1">
										<Send className="h-3.5 w-3.5" /> PBC &amp; Papers
									</TabsTrigger>
									<TabsTrigger value="cases" className="text-xs gap-1">
										<Briefcase className="h-3.5 w-3.5" /> Cases
									</TabsTrigger>
									<TabsTrigger value="vault" className="text-xs gap-1">
										<KeyRound className="h-3.5 w-3.5" /> Vault
									</TabsTrigger>
									<TabsTrigger value="relations" className="text-xs gap-1">
										<GitFork className="h-3.5 w-3.5" /> Group / Family
									</TabsTrigger>
								</TabsList>

								<TabsContent value="ai_shield">
									<CAScrutinyShieldAndCopilotPanel
										partnerId={partnerId}
										globalAy={globalAy}
										compact
										prefill={{
											individualClientId: client.id,
											caseId: latestCase?.id,
											clientName: client.fullName,
											maskedPan: client.maskedPan,
											taxpayerCategory: client.taxpayerCategory,
											residentialStatus: client.residentialStatus,
											grossSalary: data?.reconPrefill.salary ?? 0,
											otherIncomeSavingsFd: data?.reconPrefill.savingsInterest ?? 0,
											dividendIncome: data?.reconPrefill.domesticDividends ?? 0,
											stcg111a: data?.reconPrefill.stcg ?? 0,
											ltcg112aGross: data?.reconPrefill.ltcg ?? 0,
											foreignStcgInr: data?.taxMemorySummary.foreignDisposalStcgInr ?? 0,
											foreignLtcgInr: data?.taxMemorySummary.foreignDisposalLtcgInr ?? 0,
											tdsClaimedInItr: data?.reconPrefill.tdsTotal ?? 0,
											tdsIn26As: data?.reconPrefill.tdsTotal ?? 0,
											holdsForeignAssetsOrSigningAuthority:
												(data?.taxMemorySummary.totalLots ?? 0) > 0,
											pbcProofsRequiredCount: (data?.pbcRequests || []).reduce(
												(acc, r) => acc + (r.requestedDocuments || []).length,
												0,
											),
											pbcProofsReceivedCount: (data?.pbcRequests || []).reduce(
												(acc, r) =>
													acc +
													(r.requestedDocuments || []).filter((d) => d.received)
														.length,
												0,
											),
										}}
									/>
								</TabsContent>

								<TabsContent value="regime">
									<CARegimeAndCgWorkbench
										defaultAssessmentYear={globalAy}
										clientLabel={client.fullName}
										maskedPan={client.maskedPan}
										compact
										initialPrefill={{
											taxpayerCategory: client.taxpayerCategory,
											residentialStatus: client.residentialStatus,
											grossSalary: data?.reconPrefill.salary ?? 0,
											otherIncomeSavingsFd:
												(data?.reconPrefill.savingsInterest ?? 0) +
												(data?.reconPrefill.domesticDividends ?? 0),
											ltcgOther12_5:
												data?.taxMemorySummary.foreignDisposalLtcgInr ?? 0,
											tdsAndTcsTotal: data?.reconPrefill.tdsTotal ?? 0,
										}}
									/>
								</TabsContent>

								<TabsContent value="recon">
									<CAThreeWayReconWorkbench
										partnerId={partnerId}
										defaultAssessmentYear={globalAy}
										boundOwner={{
											ownerType: "individual",
											id: client.id,
											name: client.fullName,
											maskedPan: client.maskedPan,
											caseId: latestCase?.id || null,
										}}
										onLockedToWorkpapers={() => refetch()}
									/>
								</TabsContent>

								<TabsContent value="memory" className="space-y-4">
									<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
										<Card>
											<CardHeader className="pb-1 pt-3">
												<CardTitle className="text-xs text-muted-foreground">
													Tracked Lots
												</CardTitle>
											</CardHeader>
											<CardContent className="pb-3 text-xl font-bold">
												{data?.taxMemorySummary.totalLots ?? 0}
											</CardContent>
										</Card>
										<Card>
											<CardHeader className="pb-1 pt-3">
												<CardTitle className="text-xs text-muted-foreground">
													Open Alerts
												</CardTitle>
											</CardHeader>
											<CardContent className="pb-3 text-xl font-bold text-amber-600">
												{data?.taxMemorySummary.openAlertsCount ?? 0}
											</CardContent>
										</Card>
										<Card>
											<CardHeader className="pb-1 pt-3">
												<CardTitle className="text-xs text-muted-foreground">
													Foreign STCG
												</CardTitle>
											</CardHeader>
											<CardContent className="pb-3 text-lg font-bold font-mono">
												₹
												{(
													data?.taxMemorySummary.foreignDisposalStcgInr ?? 0
												).toLocaleString("en-IN")}
											</CardContent>
										</Card>
										<Card>
											<CardHeader className="pb-1 pt-3">
												<CardTitle className="text-xs text-muted-foreground">
													Foreign LTCG
												</CardTitle>
											</CardHeader>
											<CardContent className="pb-3 text-lg font-bold font-mono">
												₹
												{(
													data?.taxMemorySummary.foreignDisposalLtcgInr ?? 0
												).toLocaleString("en-IN")}
											</CardContent>
										</Card>
									</div>

									{(data?.taxMemorySummary.openAlerts || []).length > 0 && (
										<Card>
											<CardHeader className="pb-2">
												<CardTitle className="text-sm">
													Priority Carry-Forward Alerts
												</CardTitle>
											</CardHeader>
											<CardContent className="space-y-2 text-xs">
												{data!.taxMemorySummary.openAlerts.map((a) => (
													<div
														key={a.id}
														className="flex items-center justify-between border rounded px-3 py-2"
													>
														<span className="font-medium">{a.title}</span>
														<span className="flex items-center gap-2">
															{a.dueDate && (
																<span className="text-muted-foreground">
																	Due {a.dueDate}
																</span>
															)}
															<Badge variant="outline" className="text-[10px]">
																{a.priority}
															</Badge>
														</span>
													</div>
												))}
											</CardContent>
										</Card>
									)}

									<Button
										className="gap-2"
										onClick={() => setTaxMemoryOpen(true)}
									>
										<Database className="h-4 w-4" />
										Open Full Tax Memory Register (Lots, Disposals, Schedule FA
										&amp; Broker Importers)
									</Button>
								</TabsContent>

								<TabsContent value="pbc" className="space-y-4">
									<div className="flex items-center justify-between">
										<h3 className="text-sm font-semibold">
											PBC Checklists &amp; Client Upload Links
										</h3>
										<Button
											size="sm"
											className="h-8 text-xs gap-1"
											disabled={createPbcMutation.isPending}
											onClick={() => createPbcMutation.mutate()}
										>
											<Plus className="h-3.5 w-3.5" /> New PBC Request
										</Button>
									</div>
									{(data?.pbcRequests || []).length === 0 ? (
										<p className="text-xs text-muted-foreground border rounded-lg p-4 text-center">
											No PBC requests linked to this client yet.
										</p>
									) : (
										<div className="space-y-2">
											{data!.pbcRequests.map((req) => {
												const rec = (req.requestedDocuments || []).filter(
													(d) => d.received,
												).length;
												return (
													<div
														key={req.id}
														className="flex flex-wrap items-center justify-between gap-2 border rounded-lg p-3 text-xs"
													>
														<div>
															<p className="font-medium">
																{req.assessmentOrFy} • Due {req.dueDate}
															</p>
															<p className="text-muted-foreground">
																{rec}/{(req.requestedDocuments || []).length}{" "}
																received • {req.status.replace(/_/g, " ")}
															</p>
															{(req.requestedDocuments || []).some(
																(d) => d.aiVerification,
															) && (
																<div className="flex flex-wrap gap-1 mt-1">
																	{(req.requestedDocuments || [])
																		.filter((d) => d.aiVerification)
																		.map((d) => (
																			<Badge
																				key={d.docId}
																				variant={
																					d.aiVerification?.status ===
																					"MISMATCH_WARNING"
																						? "destructive"
																						: d.aiVerification?.status ===
																								"VERIFIED_MATCH"
																							? "default"
																							: "secondary"
																				}
																				className="text-[10px]"
																			>
																				{d.label}:{" "}
																				{d.aiVerification?.status.replace(
																					/_/g,
																					" ",
																				)}
																			</Badge>
																		))}
																</div>
															)}
														</div>
														<Button
															size="sm"
															variant="outline"
															className="h-7 text-xs gap-1"
															onClick={() => copyPbcLinkMutation.mutate(req.id)}
														>
															<Link2 className="h-3.5 w-3.5" />
															Copy Self-Serve Upload Link
														</Button>
													</div>
												);
											})}
										</div>
									)}

									<div className="pt-2 border-t space-y-2">
										<h3 className="text-sm font-semibold flex items-center gap-1.5">
											<FolderLock className="h-4 w-4 text-indigo-600" />
											8-Year Working Papers Vault
										</h3>
										{(data?.workingPapers || []).length === 0 ? (
											<p className="text-xs text-muted-foreground border rounded-lg p-4 text-center">
												No working papers archived yet. Lock a 3-Way Recon or
												share a PBC upload link to populate automatically.
											</p>
										) : (
											<div className="space-y-1.5">
												{data!.workingPapers.map((wp) => (
													<div
														key={wp.id}
														className="flex flex-wrap items-center justify-between gap-2 border rounded p-2.5 text-xs"
													>
														<div>
															<p className="font-medium">{wp.title}</p>
															<p className="text-muted-foreground">
																{wp.fileName} • {wp.folderSection} • Retain till{" "}
																{wp.retentionUntil}
															</p>
														</div>
														<Badge
															variant={wp.wormLocked ? "default" : "secondary"}
															className="text-[10px] gap-1"
														>
															{wp.wormLocked && <Lock className="h-3 w-3" />}
															{wp.wormLocked ? "WORM LOCKED" : "OPEN"}
														</Badge>
													</div>
												))}
											</div>
										)}
									</div>
								</TabsContent>

								<TabsContent value="cases" className="space-y-3">
									{(data?.cases || []).length === 0 ? (
										<p className="text-xs text-muted-foreground border rounded-lg p-6 text-center">
											No ITR cases linked to this client yet.
										</p>
									) : (
										data!.cases.map((c) => (
											<div
												key={c.id}
												className="flex flex-wrap items-center justify-between gap-2 border rounded-lg p-3 text-xs"
											>
												<div>
													<p className="font-semibold">
														{c.itrFormType || "ITR"} — AY {c.assessmentYear} (
														{c.filingType || "original"})
													</p>
													<p className="text-muted-foreground">
														Status: {c.status.replace(/_/g, " ")}
														{c.itrAcknowledgementNo
															? ` • Ack ${c.itrAcknowledgementNo}`
															: ""}
													</p>
												</div>
												<Button
													size="sm"
													variant="outline"
													className="h-7 text-xs gap-1"
													onClick={() => {
														onOpenChange(false);
														onOpenCaseWorkspace(c.id, "computation");
													}}
												>
													<ExternalLink className="h-3.5 w-3.5" /> Open
													Computation Drawer
												</Button>
											</div>
										))
									)}
								</TabsContent>

								<TabsContent value="vault" className="space-y-3 text-xs">
									<div className="rounded-lg border bg-muted/20 p-4 space-y-2">
										<p className="font-semibold">
											Audited Portal Credential Vault &amp; AIS Password Helper
										</p>
										<p className="text-muted-foreground">
											Store encrypted ITD / GST / TRACES portal credentials with
											DPDP consent gating, WORM audit logging, and 15-second
											auto-mask reveal. AIS / ITR-V PDF password pattern:{" "}
											<code className="font-mono bg-muted px-1 py-0.5 rounded">
												lowercase(PAN) + DDMMYYYY
											</code>
											.
										</p>
										<Button
											size="sm"
											className="gap-1.5"
											onClick={() => setVaultOpen(true)}
										>
											<KeyRound className="h-3.5 w-3.5" /> Open Credential Vault
										</Button>
									</div>
								</TabsContent>

								<TabsContent value="relations" className="space-y-3 text-xs">
									<div className="rounded-lg border bg-muted/20 p-4 space-y-2">
										<p className="font-semibold">
											Family &amp; Entity Relationship Graph
										</p>
										<p className="text-muted-foreground">
											Link spouse, HUF, parents, minors (s.64 clubbing), or
											companies/LLPs where this client is a director or partner.
										</p>
										<Button
											size="sm"
											className="gap-1.5"
											onClick={() => setRelationsOpen(true)}
										>
											<GitFork className="h-3.5 w-3.5" /> Open Relationship
											Graph
										</Button>
									</div>
								</TabsContent>
							</Tabs>
						)}
					</div>
				</DialogContent>
			</Dialog>

			<CATaxMemoryDialog
				open={taxMemoryOpen}
				onOpenChange={setTaxMemoryOpen}
				owner={{
					ownerType: "individual",
					id: client.id,
					label: `${client.fullName} (${client.maskedPan})`,
				}}
			/>

			<CAPortalCredentialsDialog
				open={vaultOpen}
				onOpenChange={setVaultOpen}
				owner={{
					ownerType: "individual",
					id: client.id,
					label: `${client.fullName} (${client.maskedPan})`,
				}}
			/>

			<CAClientRelationshipsDialog
				open={relationsOpen}
				onOpenChange={setRelationsOpen}
				node={{
					nodeType: "INDIVIDUAL",
					id: client.id,
					name: client.fullName,
					maskedPan: client.maskedPan,
				}}
			/>
		</>
	);
}
