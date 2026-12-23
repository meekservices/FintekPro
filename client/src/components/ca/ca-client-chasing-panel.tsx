import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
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
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
	Palette,
	Send,
	Mail,
	Plus,
	MessageCircle,
	CheckCircle2,
	Link2,
} from "lucide-react";

interface CAClientChasingPanelProps {
	partnerId: string;
	caProfile?: {
		name?: string;
		firmName?: string;
	};
}

export function CAClientChasingPanel({
	partnerId,
	caProfile,
}: CAClientChasingPanelProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const [pbcOpen, setPbcOpen] = useState(false);
	const [pbcForm, setPbcForm] = useState({
		clientName: "",
		clientEmail: "",
		clientMobile: "",
		assessmentOrFy: "AY 2026-27",
		dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString().split("T")[0],
	});

	const [brandingForm, setBrandingForm] = useState({
		firmDisplayName: caProfile?.firmName || caProfile?.name || "",
		customSubdomainSlug: "",
		icaiFrn: "",
		primaryColorHex: "#4f46e5",
		letterheadAddress: "",
		whatsappSenderName: "",
		autoChaseEnabled: true,
		chaseCadenceDays: 3,
	});

	const { data: brandingRes } = useQuery<{ success: boolean; data: any }>({
		queryKey: [`/api/ca/branding/${partnerId}`],
		enabled: !!partnerId,
	});

	const { data: pbcRes } = useQuery<{ success: boolean; data: any[] }>({
		queryKey: [`/api/ca/pbc/${partnerId}`],
		enabled: !!partnerId,
	});

	useEffect(() => {
		const b = brandingRes?.data;
		if (b) {
			setBrandingForm({
				firmDisplayName: b.firmDisplayName || "",
				customSubdomainSlug: b.customSubdomainSlug || "",
				icaiFrn: b.icaiFrn || "",
				primaryColorHex: b.primaryColorHex || "#4f46e5",
				letterheadAddress: b.letterheadAddress || "",
				whatsappSenderName: b.whatsappSenderName || "",
				autoChaseEnabled: b.autoChaseEnabled ?? true,
				chaseCadenceDays: b.chaseCadenceDays ?? 3,
			});
		}
	}, [brandingRes]);

	const saveBrandingMutation = useMutation({
		mutationFn: () =>
			apiRequest(`/api/ca/branding/${partnerId}`, {
				method: "PATCH",
				body: JSON.stringify(brandingForm),
			}),
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: [`/api/ca/branding/${partnerId}`],
			});
			toast({ title: "White-Label Branding Saved" });
		},
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const createPbcMutation = useMutation({
		mutationFn: () =>
			apiRequest(`/api/ca/pbc/${partnerId}`, {
				method: "POST",
				body: JSON.stringify(pbcForm),
			}),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: [`/api/ca/pbc/${partnerId}`] });
			setPbcOpen(false);
			setPbcForm({
				clientName: "",
				clientEmail: "",
				clientMobile: "",
				assessmentOrFy: "AY 2026-27",
				dueDate: new Date(Date.now() + 7 * 86_400_000)
					.toISOString()
					.split("T")[0],
			});
			toast({ title: "PBC Document Request Created" });
		},
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const toggleDocMutation = useMutation({
		mutationFn: (p: { requestId: string; docId: string; received: boolean }) =>
			apiRequest(`/api/ca/pbc/${partnerId}/${p.requestId}/documents`, {
				method: "PATCH",
				body: JSON.stringify({ docId: p.docId, received: p.received }),
			}),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: [`/api/ca/pbc/${partnerId}`] }),
	});

	const chaseMutation = useMutation({
		mutationFn: (p: { requestId: string; channel: "WHATSAPP" | "EMAIL" }) =>
			apiRequest(`/api/ca/pbc/${partnerId}/${p.requestId}/chase`, {
				method: "POST",
				body: JSON.stringify({
					channel: p.channel,
					baseUrl: window.location.origin,
				}),
			}),
		onSuccess: (res: any, vars) => {
			queryClient.invalidateQueries({ queryKey: [`/api/ca/pbc/${partnerId}`] });
			const msg = res?.data?.message;
			if (vars.channel === "WHATSAPP" && msg?.whatsAppUrl) {
				window.open(msg.whatsAppUrl, "_blank", "noopener,noreferrer");
				toast({
					title: `${msg.escalationLabel} Ready`,
					description: "Opened branded WhatsApp follow-up link with upload portal.",
				});
			} else if (msg?.emailBody) {
				navigator.clipboard?.writeText(`${msg.subject}\n\n${msg.emailBody}`);
				toast({
					title: "Email Reminder Copied",
					description: `${msg.escalationLabel} copied to clipboard with upload portal link.`,
				});
			}
		},
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const issueUploadLinkMutation = useMutation({
		mutationFn: (requestId: string) =>
			apiRequest(`/api/ca/pbc/${partnerId}/${requestId}/upload-link`, {
				method: "POST",
				body: JSON.stringify({ expiresInDays: 14 }),
			}),
		onSuccess: (res: any) => {
			const url = res?.data?.uploadUrl;
			if (url) {
				navigator.clipboard?.writeText(url);
				toast({
					title: "Self-Serve Upload Link Copied",
					description: "Valid for 14 days. Share directly with the client.",
				});
			}
		},
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const pbcRequests = pbcRes?.data || [];

	return (
		<div className="space-y-6">
			{/* Automated PBC Document Chasing */}
			<Card>
				<CardHeader className="flex flex-row items-center justify-between pb-3">
					<div>
						<CardTitle className="text-base flex items-center gap-2">
							<Send className="h-4 w-4 text-indigo-600" />
							Automated PBC Document Chasing (L0–L3 Escalations)
						</CardTitle>
						<CardDescription className="text-xs">
							Track pending client tax documents and send branded WhatsApp / email reminders
						</CardDescription>
					</div>
					<Button size="sm" className="gap-1.5" onClick={() => setPbcOpen(true)}>
						<Plus className="h-3.5 w-3.5" /> New PBC Request
					</Button>
				</CardHeader>
				<CardContent className="space-y-4">
					{pbcRequests.length === 0 ? (
						<div className="text-center py-8 text-xs text-muted-foreground border rounded-lg">
							No active PBC requests. Create one to start automated document chasing.
						</div>
					) : (
						pbcRequests.map((req) => {
							const docs = req.requestedDocuments || [];
							const receivedCount = docs.filter((d: any) => d.received).length;
							return (
								<div key={req.id} className="p-4 border rounded-lg space-y-3">
									<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
										<div>
											<p className="font-semibold text-sm flex items-center gap-2">
												{req.clientName}
												<Badge variant={req.status === "COMPLETED" ? "default" : "secondary"} className="text-[10px]">
													{req.status.replace(/_/g, " ")}
												</Badge>
												<Badge variant="outline" className="text-[10px] font-mono">
													L{req.escalationLevel} • {req.chaseCount} chase(s)
												</Badge>
											</p>
											<p className="text-xs text-muted-foreground">
												{req.assessmentOrFy} • Due {req.dueDate} • {receivedCount}/{docs.length} received
											</p>
										</div>
										{req.status !== "COMPLETED" && (
											<div className="flex flex-wrap gap-2">
												<Button
													size="sm"
													variant="outline"
													className="h-7 text-xs gap-1"
													disabled={issueUploadLinkMutation.isPending}
													onClick={() => issueUploadLinkMutation.mutate(req.id)}
												>
													<Link2 className="h-3.5 w-3.5 text-indigo-600" />
													Copy Upload Link
												</Button>
												<Button
													size="sm"
													variant="outline"
													className="h-7 text-xs gap-1"
													onClick={() =>
														chaseMutation.mutate({
															requestId: req.id,
															channel: "WHATSAPP",
														})
													}
												>
													<MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
													Chase WhatsApp
												</Button>
												<Button
													size="sm"
													variant="outline"
													className="h-7 text-xs gap-1"
													onClick={() =>
														chaseMutation.mutate({
															requestId: req.id,
															channel: "EMAIL",
														})
													}
												>
													<Mail className="h-3.5 w-3.5" />
													Copy Email
												</Button>
											</div>
										)}
									</div>
									<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
										{docs.map((doc: any) => (
											<label
												key={doc.docId}
												className="flex items-center gap-2 p-2 rounded border text-xs cursor-pointer hover:bg-muted/40"
											>
												<Checkbox
													checked={doc.received}
													onCheckedChange={(v) =>
														toggleDocMutation.mutate({
															requestId: req.id,
															docId: doc.docId,
															received: v === true,
														})
													}
												/>
												<span className={doc.received ? "line-through text-muted-foreground" : ""}>
													{doc.label}
												</span>
												{doc.received && (
													<CheckCircle2 className="h-3 w-3 text-emerald-600 ml-auto shrink-0" />
												)}
											</label>
										))}
									</div>
									{Array.isArray(req.clientNotes) && req.clientNotes.length > 0 && (
										<div className="rounded-md bg-muted/40 border px-3 py-2 space-y-1">
											<p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
												Latest Client Note
											</p>
											<p className="text-xs">
												{req.clientNotes[req.clientNotes.length - 1]?.message}
											</p>
										</div>
									)}
								</div>
							);
						})
					)}
				</CardContent>
			</Card>

			{/* White-Label Firm Branding */}
			<Card>
				<CardHeader className="pb-3">
					<CardTitle className="text-base flex items-center gap-2">
						<Palette className="h-4 w-4 text-purple-600" />
						White-Label Firm Portal Branding
					</CardTitle>
					<CardDescription className="text-xs">
						Customize client-facing reminders, computation sheets, and automated chasing cadence
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4 text-xs">
					<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
						<div>
							<Label>Firm Display Name</Label>
							<Input
								value={brandingForm.firmDisplayName}
								onChange={(e) =>
									setBrandingForm({ ...brandingForm, firmDisplayName: e.target.value })
								}
								placeholder="Mohanty & Associates CA"
								className="h-8 mt-1"
							/>
						</div>
						<div>
							<Label>Portal Subdomain Slug</Label>
							<Input
								value={brandingForm.customSubdomainSlug}
								onChange={(e) =>
									setBrandingForm({
										...brandingForm,
										customSubdomainSlug: e.target.value.toLowerCase(),
									})
								}
								placeholder="mohanty-ca"
								className="h-8 mt-1 font-mono"
							/>
						</div>
						<div>
							<Label>ICAI FRN</Label>
							<Input
								value={brandingForm.icaiFrn}
								onChange={(e) =>
									setBrandingForm({ ...brandingForm, icaiFrn: e.target.value })
								}
								placeholder="123456W"
								className="h-8 mt-1 font-mono"
							/>
						</div>
						<div>
							<Label>WhatsApp Sender Signature</Label>
							<Input
								value={brandingForm.whatsappSenderName}
								onChange={(e) =>
									setBrandingForm({ ...brandingForm, whatsappSenderName: e.target.value })
								}
								placeholder="Mohanty & Associates Tax Desk"
								className="h-8 mt-1"
							/>
						</div>
						<div>
							<Label>Brand Accent Hex</Label>
							<Input
								value={brandingForm.primaryColorHex}
								onChange={(e) =>
									setBrandingForm({ ...brandingForm, primaryColorHex: e.target.value })
								}
								className="h-8 mt-1 font-mono"
							/>
						</div>
						<div>
							<Label>Auto-Chase Cadence (Days)</Label>
							<Input
								type="number"
								min={1}
								max={30}
								value={brandingForm.chaseCadenceDays}
								onChange={(e) =>
									setBrandingForm({
										...brandingForm,
										chaseCadenceDays: Number(e.target.value || 3),
									})
								}
								className="h-8 mt-1"
							/>
						</div>
					</div>
					<div className="flex items-center justify-between pt-2">
						<label className="flex items-center gap-2 cursor-pointer">
							<Checkbox
								checked={brandingForm.autoChaseEnabled}
								onCheckedChange={(v) =>
									setBrandingForm({ ...brandingForm, autoChaseEnabled: v === true })
								}
							/>
							Enable Automated PBC Escalation Reminders
						</label>
						<Button
							size="sm"
							disabled={!brandingForm.firmDisplayName || saveBrandingMutation.isPending}
							onClick={() => saveBrandingMutation.mutate()}
						>
							{saveBrandingMutation.isPending ? "Saving..." : "Save Branding Profile"}
						</Button>
					</div>
				</CardContent>
			</Card>

			<Dialog open={pbcOpen} onOpenChange={setPbcOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>New PBC Document Request</DialogTitle>
					</DialogHeader>
					<div className="space-y-3 py-2 text-xs">
						<div>
							<Label>Client Name</Label>
							<Input
								value={pbcForm.clientName}
								onChange={(e) => setPbcForm({ ...pbcForm, clientName: e.target.value })}
								className="h-8 mt-1"
							/>
						</div>
						<div className="grid grid-cols-2 gap-2">
							<div>
								<Label>Email</Label>
								<Input
									type="email"
									value={pbcForm.clientEmail}
									onChange={(e) => setPbcForm({ ...pbcForm, clientEmail: e.target.value })}
									className="h-8 mt-1"
								/>
							</div>
							<div>
								<Label>Mobile (WhatsApp)</Label>
								<Input
									value={pbcForm.clientMobile}
									onChange={(e) => setPbcForm({ ...pbcForm, clientMobile: e.target.value })}
									placeholder="919876543210"
									className="h-8 mt-1"
								/>
							</div>
						</div>
						<div className="grid grid-cols-2 gap-2">
							<div>
								<Label>AY / FY</Label>
								<Input
									value={pbcForm.assessmentOrFy}
									onChange={(e) => setPbcForm({ ...pbcForm, assessmentOrFy: e.target.value })}
									className="h-8 mt-1"
								/>
							</div>
							<div>
								<Label>Due Date</Label>
								<Input
									type="date"
									value={pbcForm.dueDate}
									onChange={(e) => setPbcForm({ ...pbcForm, dueDate: e.target.value })}
									className="h-8 mt-1"
								/>
							</div>
						</div>
						<Button
							className="w-full"
							disabled={!pbcForm.clientName || createPbcMutation.isPending}
							onClick={() => createPbcMutation.mutate()}
						>
							Create with Standard Checklist
						</Button>
					</div>
				</DialogContent>
			</Dialog>
		</div>
	);
}
