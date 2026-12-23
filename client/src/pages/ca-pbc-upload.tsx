import { useState } from "react";
import { useRoute } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
	AlertTriangle,
	CheckCircle2,
	FileCheck2,
	MessageSquare,
	RefreshCw,
	ShieldCheck,
	Upload,
} from "lucide-react";

interface PbcDocAiVerification {
	verified: boolean;
	status: "VERIFIED_MATCH" | "NEEDS_CA_REVIEW" | "MISMATCH_WARNING" | "SKIPPED";
	detectedDocType: string;
	detectedAssessmentYear: string | null;
	detectedMaskedPan: string | null;
	warnings: string[];
}

interface PbcDocItem {
	docId: string;
	label: string;
	received: boolean;
	receivedAt?: string;
	uploadedFileName?: string;
	uploadedBy?: "CLIENT" | "CA";
	sha256Checksum?: string;
	clientRemark?: string;
	aiVerification?: PbcDocAiVerification;
}

interface PbcNoteItem {
	id: string;
	author: "CLIENT" | "CA";
	message: string;
	createdAt: string;
}

interface PublicPbcPortalData {
	requestId: string;
	clientName: string;
	assessmentOrFy: string;
	dueDate: string;
	status: string;
	isExpired: boolean;
	expiresAt: string | null;
	requestedDocuments: PbcDocItem[];
	clientNotes: PbcNoteItem[];
	firm: {
		displayName: string;
		icaiFrn: string | null;
		primaryColorHex: string;
		footerDisclaimer: string;
	};
}

async function computeSha256Hex(file: File): Promise<string | undefined> {
	try {
		if (!window.crypto?.subtle) return undefined;
		const buf = await file.arrayBuffer();
		const digest = await window.crypto.subtle.digest("SHA-256", buf);
		return Array.from(new Uint8Array(digest))
			.map((b) => b.toString(16).padStart(2, "0"))
			.join("");
	} catch {
		return undefined;
	}
}

/**
 * Public magic-link portal allowing CA clients to securely upload requested PBC
 * tax documents item-by-item with client-side SHA-256 checksum verification and
 * leave notes/questions for their Chartered Accountant.
 */
export default function CAPbcUploadPage() {
	const [, params] = useRoute("/ca-pbc-upload/:token");
	const { toast } = useToast();
	const token = params?.token || "";

	const [uploadingDocId, setUploadingDocId] = useState<string | null>(null);
	const [noteDraft, setNoteDraft] = useState("");

	const {
		data: portalRes,
		isLoading,
		error,
		refetch,
	} = useQuery<{ success: boolean; data: PublicPbcPortalData }>({
		queryKey: [`/api/ca/pbc-portal/${token}`],
		enabled: Boolean(token),
		retry: false,
	});

	const uploadMutation = useMutation({
		mutationFn: async (payload: {
			docId: string;
			fileName: string;
			mimeType: string;
			fileSizeBytes: number;
			sha256Checksum?: string;
			fileBase64?: string;
		}) =>
			apiRequest(`/api/ca/pbc-portal/${token}/upload`, {
				method: "POST",
				body: JSON.stringify(payload),
			}),
		onSuccess: (res: any) => {
			setUploadingDocId(null);
			refetch();
			const v = res?.data?.aiVerification as PbcDocAiVerification | null;
			toast({
				title:
					v?.status === "MISMATCH_WARNING"
						? "Document received (please check warning)"
						: "Document received",
				description:
					v?.status === "MISMATCH_WARNING" && v.warnings?.length
						? v.warnings[0]
						: v?.status === "VERIFIED_MATCH"
							? `AI verified as ${v.detectedDocType.replace(/_/g, " ")} and logged in your CA's vault.`
							: "Your file checksum has been verified and logged in your CA's working-paper vault.",
				variant: v?.status === "MISMATCH_WARNING" ? "destructive" : "default",
			});
		},
		onError: (err: Error) => {
			setUploadingDocId(null);
			toast({
				title: "Upload failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const noteMutation = useMutation({
		mutationFn: async (message: string) =>
			apiRequest(`/api/ca/pbc-portal/${token}/notes`, {
				method: "POST",
				body: JSON.stringify({ message }),
			}),
		onSuccess: () => {
			setNoteDraft("");
			refetch();
			toast({ title: "Note sent to your CA" });
		},
		onError: (err: Error) => {
			toast({
				title: "Could not send note",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const handleFileSelected = async (docId: string, file?: File | null) => {
		if (!file) return;
		if (file.size > 15 * 1024 * 1024) {
			toast({
				title: "File too large",
				description: "Maximum allowed size is 15 MB per document.",
				variant: "destructive",
			});
			return;
		}
		setUploadingDocId(docId);
		const sha256Checksum = await computeSha256Hex(file);
		let fileBase64: string | undefined;
		const mimeType = file.type || "application/octet-stream";
		if (
			file.size <= 5 * 1024 * 1024 &&
			(mimeType === "application/pdf" || mimeType.startsWith("image/"))
		) {
			try {
				fileBase64 = await new Promise<string>((resolve, reject) => {
					const reader = new FileReader();
					reader.onload = () => resolve(String(reader.result || ""));
					reader.onerror = () => reject(new Error("read failed"));
					reader.readAsDataURL(file);
				});
			} catch {
				fileBase64 = undefined;
			}
		}
		uploadMutation.mutate({
			docId,
			fileName: file.name,
			mimeType,
			fileSizeBytes: Math.max(1, file.size),
			sha256Checksum,
			fileBase64,
		});
	};

	const portal = portalRes?.data;
	const docs = portal?.requestedDocuments || [];
	const receivedCount = docs.filter((d) => d.received).length;
	const progressPct =
		docs.length > 0 ? Math.round((receivedCount / docs.length) * 100) : 0;

	if (isLoading) {
		return (
			<div className="min-h-screen flex items-center justify-center bg-muted/40">
				<RefreshCw className="h-7 w-7 animate-spin text-primary" />
			</div>
		);
	}

	if (error || !portal) {
		return (
			<div className="min-h-screen flex items-center justify-center bg-muted/40 p-4">
				<Card className="w-full max-w-md text-center">
					<CardHeader>
						<AlertTriangle className="h-10 w-10 text-amber-500 mx-auto mb-2" />
						<CardTitle>Upload Link Invalid</CardTitle>
						<CardDescription>
							This document upload link may have expired or been replaced.
							Please request a fresh link from your Chartered Accountant.
						</CardDescription>
					</CardHeader>
				</Card>
			</div>
		);
	}

	return (
		<div className="min-h-screen bg-muted/30 py-8 px-4">
			<div className="max-w-3xl mx-auto space-y-5">
				<Card>
					<CardHeader className="pb-4">
						<div className="flex flex-wrap items-center justify-between gap-2 mb-2">
							<div className="flex items-center gap-2">
								<ShieldCheck
									className="h-5 w-5"
									style={{ color: portal.firm.primaryColorHex }}
								/>
								<span className="font-semibold text-sm">
									{portal.firm.displayName}
								</span>
								{portal.firm.icaiFrn && (
									<Badge variant="outline" className="text-[10px]">
										FRN: {portal.firm.icaiFrn}
									</Badge>
								)}
							</div>
							<Badge
								variant={
									portal.isExpired
										? "destructive"
										: portal.status === "COMPLETED"
											? "default"
											: "secondary"
								}
							>
								{portal.isExpired
									? "LINK EXPIRED"
									: portal.status.replace(/_/g, " ")}
							</Badge>
						</div>
						<CardTitle className="text-xl">
							Document Checklist — {portal.assessmentOrFy}
						</CardTitle>
						<CardDescription>
							Dear {portal.clientName}, please upload the requested records
							below. Target due date:{" "}
							<strong className="text-foreground">{portal.dueDate}</strong>.
						</CardDescription>
						<div className="pt-3 space-y-1.5">
							<div className="flex justify-between text-xs text-muted-foreground">
								<span>
									{receivedCount} of {docs.length} documents uploaded
								</span>
								<span className="font-medium text-foreground">
									{progressPct}%
								</span>
							</div>
							<Progress value={progressPct} className="h-2" />
						</div>
					</CardHeader>

					<CardContent className="space-y-3">
						{portal.isExpired && (
							<div className="rounded-md border border-red-200 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
								<AlertTriangle className="h-4 w-4 shrink-0" />
								This upload link expired on{" "}
								{portal.expiresAt?.split("T")[0]}. Ask your CA to generate a
								new link.
							</div>
						)}

						{docs.map((doc) => (
							<div
								key={doc.docId}
								className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border p-3.5 bg-card"
							>
								<div className="space-y-0.5 min-w-0">
									<p className="text-sm font-medium flex items-center gap-2">
										{doc.received ? (
											<CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
										) : (
											<FileCheck2 className="h-4 w-4 text-muted-foreground shrink-0" />
										)}
										<span className="truncate">{doc.label}</span>
									</p>
									{doc.received && (
										<p className="text-xs text-muted-foreground pl-6 truncate">
											{doc.uploadedFileName || "Marked received"}
											{doc.receivedAt
												? ` • ${new Date(doc.receivedAt).toLocaleDateString("en-IN")}`
												: ""}
											{doc.sha256Checksum
												? ` • SHA-256 ${doc.sha256Checksum.slice(0, 10)}…`
												: ""}
										</p>
									)}
									{doc.aiVerification && (
										<div className="pl-6 pt-0.5 flex flex-wrap items-center gap-1.5">
											<Badge
												variant={
													doc.aiVerification.status === "MISMATCH_WARNING"
														? "destructive"
														: doc.aiVerification.status === "VERIFIED_MATCH"
															? "default"
															: "secondary"
												}
												className="text-[10px]"
											>
												AI Check:{" "}
												{doc.aiVerification.status.replace(/_/g, " ")}
											</Badge>
											{doc.aiVerification.warnings?.[0] && (
												<span className="text-[10px] text-amber-700 dark:text-amber-300">
													{doc.aiVerification.warnings[0]}
												</span>
											)}
										</div>
									)}
								</div>
								{!portal.isExpired && (
									<label className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium cursor-pointer hover:bg-muted shrink-0">
										{uploadingDocId === doc.docId ? (
											<>
												<RefreshCw className="h-3.5 w-3.5 animate-spin" />
												Uploading…
											</>
										) : (
											<>
												<Upload className="h-3.5 w-3.5" />
												{doc.received ? "Replace File" : "Upload File"}
											</>
										)}
										<input
											type="file"
											accept=".pdf,.xlsx,.xls,.csv,.json,.jpg,.jpeg,.png"
											className="hidden"
											disabled={uploadingDocId === doc.docId}
											onChange={(e) =>
												handleFileSelected(doc.docId, e.target.files?.[0])
											}
										/>
									</label>
								)}
							</div>
						))}
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-3">
						<CardTitle className="text-base flex items-center gap-2">
							<MessageSquare className="h-4 w-4 text-primary" />
							Notes &amp; Questions for Your CA
						</CardTitle>
					</CardHeader>
					<CardContent className="space-y-3">
						{portal.clientNotes.length > 0 && (
							<div className="space-y-2 max-h-52 overflow-y-auto pr-1">
								{portal.clientNotes.map((n) => (
									<div
										key={n.id}
										className="rounded-md border bg-muted/30 p-2.5 text-xs"
									>
										<div className="flex justify-between text-[10px] text-muted-foreground mb-1">
											<span className="font-semibold">
												{n.author === "CLIENT" ? "You" : portal.firm.displayName}
											</span>
											<span>
												{new Date(n.createdAt).toLocaleString("en-IN")}
											</span>
										</div>
										<p>{n.message}</p>
									</div>
								))}
							</div>
						)}
						{!portal.isExpired && (
							<div className="space-y-2">
								<Textarea
									rows={2}
									placeholder="Share context (e.g. password hint, missing dividend note, or house sale date)..."
									value={noteDraft}
									onChange={(e) => setNoteDraft(e.target.value)}
									className="text-xs"
								/>
								<Button
									size="sm"
									disabled={
										noteDraft.trim().length < 2 || noteMutation.isPending
									}
									onClick={() => noteMutation.mutate(noteDraft.trim())}
								>
									{noteMutation.isPending ? "Sending..." : "Send Note to CA"}
								</Button>
							</div>
						)}
						<p className="text-[11px] text-muted-foreground pt-2 border-t">
							{portal.firm.footerDisclaimer}
						</p>
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
