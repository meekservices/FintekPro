import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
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
	CheckCircle2,
	FileSpreadsheet,
	Upload,
	AlertTriangle,
} from "lucide-react";

interface PreviewRow {
	rowNumber: number;
	maskedPan: string;
	name: string;
	workflowTrack: "INDIVIDUAL_HUF" | "COMPANY_COMPLIANCE" | null;
	shortLabel: string;
	defaultItrForm: string | null;
	status: "READY" | "DUPLICATE_IN_BATCH" | "DUPLICATE_IN_DB" | "INVALID";
	duplicateLocation?: "INDIVIDUAL_ROSTER" | "COMPANY_COMPLIANCE";
	issues: string[];
}

interface PreviewSummary {
	total: number;
	ready: number;
	invalid: number;
	duplicateInBatch: number;
	duplicateInDb: number;
	individualHufCount: number;
	companyComplianceCount: number;
}

interface PreviewResponse {
	success: boolean;
	data: {
		summary: PreviewSummary;
		rows: PreviewRow[];
	};
}

interface CommitResponse {
	success: boolean;
	data: {
		createdCount: number;
		skippedDuplicateCount: number;
		failedCount: number;
	};
}

const SAMPLE_CSV = `pan,name,email,mobile,state
AAAPA1234A,Aarav Sharma,aarav@example.com,9876543210,Maharashtra
AAAHA1234B,Sharma HUF,huf@example.com,,Karnataka
AAACA1234C,"Acme FinTech Pvt Ltd",ops@acme.in,,Karnataka`;

interface CABulkImportDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/**
 * PAN-Auto-Detecting Bulk CSV Client Import Dialog.
 * Parses & previews rows with cross-table PAN-hash duplicate checks before committing
 * each valid row to either the Individual/HUF or Company Compliance roster.
 */
export function CABulkImportDialog({
	open,
	onOpenChange,
}: CABulkImportDialogProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const [csvText, setCsvText] = useState("");
	const [preview, setPreview] = useState<{
		summary: PreviewSummary;
		rows: PreviewRow[];
	} | null>(null);

	const previewMutation = useMutation({
		mutationFn: async () =>
			(await apiRequest("/api/ca/clients/bulk-import/preview", {
				method: "POST",
				body: JSON.stringify({ csvText }),
			})) as PreviewResponse,
		onSuccess: (res) => {
			if (res?.data) {
				setPreview(res.data);
			}
		},
		onError: (err: Error) => {
			toast({
				title: "Preview failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const commitMutation = useMutation({
		mutationFn: async () =>
			(await apiRequest("/api/ca/clients/bulk-import/commit", {
				method: "POST",
				headers: {
					"x-idempotency-key": `bulk-ui-${Date.now()}`,
				},
				body: JSON.stringify({ csvText, skipDuplicates: true }),
			})) as CommitResponse,
		onSuccess: (res) => {
			queryClient.invalidateQueries({
				queryKey: ["/api/ca/individual-clients"],
			});
			queryClient.invalidateQueries({ queryKey: ["/api/ca/companies"] });
			toast({
				title: "Bulk import complete",
				description: `Created ${res.data.createdCount}, skipped duplicates ${res.data.skippedDuplicateCount}, failed ${res.data.failedCount}.`,
			});
			setPreview(null);
			setCsvText("");
			onOpenChange(false);
		},
		onError: (err: Error) => {
			toast({
				title: "Import failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const handleFileChange = async (file?: File | null) => {
		if (!file) return;
		const text = await file.text();
		setCsvText(text);
		setPreview(null);
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<FileSpreadsheet className="h-5 w-5 text-indigo-600" />
						Bulk Client Import (PAN Auto-Detect)
					</DialogTitle>
					<DialogDescription>
						Upload a CSV (max 200 rows) with <code>pan</code> and{" "}
						<code>name</code> columns. Each row is auto-classified by PAN 4th
						character and checked for duplicates across both Individual/HUF and
						Company rosters.
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-3">
					<div className="flex flex-wrap items-center gap-2">
						<label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs font-medium cursor-pointer hover:bg-muted/50">
							<Upload className="h-3.5 w-3.5" />
							Upload CSV
							<input
								type="file"
								accept=".csv,text/csv"
								className="hidden"
								onChange={(e) => handleFileChange(e.target.files?.[0])}
							/>
						</label>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-8 text-xs"
							onClick={() => {
								setCsvText(SAMPLE_CSV);
								setPreview(null);
							}}
						>
							Load Sample CSV
						</Button>
					</div>

					<Textarea
						rows={6}
						className="font-mono text-xs"
						placeholder="pan,name,email,mobile,state"
						value={csvText}
						onChange={(e) => {
							setCsvText(e.target.value);
							setPreview(null);
						}}
					/>

					<div className="flex items-center justify-end gap-2">
						<Button
							variant="outline"
							size="sm"
							disabled={!csvText.trim() || previewMutation.isPending}
							onClick={() => previewMutation.mutate()}
						>
							{previewMutation.isPending ? "Checking..." : "Preview & Deduplicate"}
						</Button>
						<Button
							size="sm"
							disabled={
								!preview ||
								preview.summary.ready === 0 ||
								commitMutation.isPending
							}
							onClick={() => commitMutation.mutate()}
						>
							{commitMutation.isPending
								? "Importing..."
								: `Import ${preview?.summary.ready ?? 0} Valid Clients`}
						</Button>
					</div>
				</div>

				{preview && (
					<div className="space-y-3 pt-2 border-t">
						<div className="flex flex-wrap gap-2 text-xs">
							<Badge variant="default">
								Ready: {preview.summary.ready}
							</Badge>
							<Badge variant="secondary">
								IND/HUF: {preview.summary.individualHufCount}
							</Badge>
							<Badge variant="secondary">
								Non-IND: {preview.summary.companyComplianceCount}
							</Badge>
							<Badge variant="outline">
								DB Dup: {preview.summary.duplicateInDb}
							</Badge>
							<Badge variant="outline">
								Batch Dup: {preview.summary.duplicateInBatch}
							</Badge>
							{preview.summary.invalid > 0 && (
								<Badge variant="destructive">
									Invalid: {preview.summary.invalid}
								</Badge>
							)}
						</div>

						<Table>
							<TableHeader>
								<TableRow>
									<TableHead className="text-xs">Row</TableHead>
									<TableHead className="text-xs">PAN (Masked)</TableHead>
									<TableHead className="text-xs">Name</TableHead>
									<TableHead className="text-xs">Detected Track</TableHead>
									<TableHead className="text-xs">Status</TableHead>
									<TableHead className="text-xs">Notes</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{preview.rows.map((row) => (
									<TableRow key={`${row.rowNumber}-${row.maskedPan}`}>
										<TableCell className="text-xs font-mono">
											{row.rowNumber}
										</TableCell>
										<TableCell className="text-xs font-mono">
											{row.maskedPan}
										</TableCell>
										<TableCell className="text-xs font-medium">
											{row.name || "—"}
										</TableCell>
										<TableCell className="text-xs">
											<Badge variant="outline" className="text-[10px]">
												{row.shortLabel}
												{row.defaultItrForm ? ` • ${row.defaultItrForm}` : ""}
											</Badge>
										</TableCell>
										<TableCell className="text-xs">
											{row.status === "READY" ? (
												<Badge className="text-[10px] gap-1">
													<CheckCircle2 className="h-3 w-3" /> READY
												</Badge>
											) : row.status === "INVALID" ? (
												<Badge variant="destructive" className="text-[10px] gap-1">
													<AlertTriangle className="h-3 w-3" /> INVALID
												</Badge>
											) : (
												<Badge variant="secondary" className="text-[10px]">
													{row.status}
												</Badge>
											)}
										</TableCell>
										<TableCell className="text-xs text-muted-foreground">
											{row.issues.join("; ") || "—"}
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
