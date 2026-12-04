import React, { useState } from "react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
	Loader2,
	Download,
	FileText,
	Presentation,
	Bot,
	Building2,
	Activity,
	ShieldAlert,
	Users,
	Sparkles,
	AlertTriangle,
	Palette,
} from "lucide-react";
import {
	ExportBrandingDialog,
	loadSavedExportBranding,
	type ExportBrandingOverrides,
} from "./ExportBrandingDialog";

export interface UnlistedTearSheetDialogProps {
	company: any | null;
	isOpen: boolean;
	onClose: () => void;
	handleOpenChat: (instrument: any) => void;
}

function fmtRs(v: number | null | undefined): string {
	if (v == null || Number.isNaN(v)) return "—";
	return `₹${Math.round(v).toLocaleString("en-IN")}`;
}

function fmtPct(v: number | null | undefined): string {
	if (v == null || Number.isNaN(v)) return "—";
	const pct = Math.abs(v) <= 1.5 && v !== 0 ? v * 100 : v;
	return `${pct.toFixed(1)}%`;
}

export function UnlistedTearSheetDialog({
	company,
	isOpen,
	onClose,
	handleOpenChat,
}: UnlistedTearSheetDialogProps) {
	const { toast } = useToast();
	const [downloadingType, setDownloadingType] = useState<"pdf" | "ppt" | "onepager" | null>(null);
	const [customBranding, setCustomBranding] = useState<ExportBrandingOverrides | undefined>(() =>
		loadSavedExportBranding(),
	);
	const [isBrandDialogOpen, setIsBrandDialogOpen] = useState(false);

	const identifier = company?.cin || company?.id || "";

	const { data: preview, isLoading } = useQuery<any>({
		queryKey: ["/api/research-note/preview-unlisted", identifier],
		queryFn: async () => {
			return apiRequest("/api/research-note/preview-unlisted", "POST", {
				cin: identifier,
			});
		},
		enabled: isOpen && !!identifier,
		staleTime: 60_000,
	});

	const exportMutation = useMutation({
		mutationFn: async (type: "pdf" | "ppt" | "onepager") => {
			if (!identifier) throw new Error("Missing CIN/ID");
			setDownloadingType(type);
			const res = (await apiRequest(
				`/api/research-note/generate/${type}-unlisted`,
				"POST",
				{
					cin: identifier,
					...(customBranding ? { branding: customBranding } : {}),
				},
			)) as Response;
			const blob = await res.blob();
			const cd = res.headers.get("Content-Disposition") || "";
			const match = cd.match(/filename="(.+?)"/);
			const filename = match
				? match[1]
				: `${(company?.name || "Unlisted").replace(/[^a-zA-Z0-9]/g, "_")}_${type}.${type === "ppt" ? "pptx" : "pdf"}`;
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = filename;
			a.click();
			URL.revokeObjectURL(url);
		},
		onSuccess: (_d, type) => {
			toast({
				title: "Unlisted Research Report Ready",
				description: `Downloaded ${type.toUpperCase()} report for ${company?.name}.`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Export Failed",
				description: err.message || "Could not generate unlisted report",
				variant: "destructive",
			});
		},
		onSettled: () => setDownloadingType(null),
	});

	if (!company) return null;

	const extras = preview?.unlistedExtras;
	const valRange = extras?.valuationRange;
	const ratios = extras?.ratios;
	const ipoDetails = extras?.ipoDetails;

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-w-4xl w-[95vw] max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4">
				<DialogHeader className="pb-3 border-b">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
						<div>
							<DialogTitle className="text-lg font-bold flex items-center gap-2 flex-wrap">
								<Building2 className="h-5 w-5 text-violet-600" />
								<span>{company.name}</span>
								<Badge variant="outline" className="text-[10px] bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30">
									{company.listingStage || "Pre-IPO"}
								</Badge>
							</DialogTitle>
							<DialogDescription className="text-xs text-muted-foreground mt-1 flex items-center gap-2 flex-wrap font-mono">
								{company.cin && <span>CIN: {company.cin}</span>}
								{company.sector && <span>· {company.sector}</span>}
								{company.publishedBuyPrice && (
									<span className="text-foreground font-semibold">
										· Buy Quote: {fmtRs(Number(company.publishedBuyPrice))}
									</span>
								)}
							</DialogDescription>
						</div>

						<div className="flex items-center gap-1.5 flex-wrap">
							<Button
								variant="outline"
								size="sm"
								className="h-8 text-xs"
								disabled={exportMutation.isPending || isLoading}
								onClick={() => exportMutation.mutate("onepager")}
							>
								{downloadingType === "onepager" ? (
									<Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
								) : (
									<Download className="h-3.5 w-3.5 mr-1 text-emerald-600" />
								)}
								1-Pager
							</Button>
							<Button
								variant="outline"
								size="sm"
								className="h-8 text-xs"
								disabled={exportMutation.isPending || isLoading}
								onClick={() => exportMutation.mutate("pdf")}
							>
								{downloadingType === "pdf" ? (
									<Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
								) : (
									<FileText className="h-3.5 w-3.5 mr-1 text-primary" />
								)}
								PDF
							</Button>
							<Button
								variant="outline"
								size="sm"
								className="h-8 text-xs"
								disabled={exportMutation.isPending || isLoading}
								onClick={() => exportMutation.mutate("ppt")}
							>
								{downloadingType === "ppt" ? (
									<Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
								) : (
									<Presentation className="h-3.5 w-3.5 mr-1 text-orange-500" />
								)}
								PPTX
							</Button>
							<Button
								variant={customBranding ? "secondary" : "ghost"}
								size="sm"
								className="h-8 text-xs"
								onClick={() => setIsBrandDialogOpen(true)}
								title="Configure RIA / Advisor white-label branding on PDF & PPTX exports"
							>
								<Palette className="h-3.5 w-3.5 mr-1 text-primary" />
								Brand
							</Button>
							<Button
								variant="secondary"
								size="sm"
								className="h-8 text-xs"
								onClick={() =>
									handleOpenChat({
										id: String(company.id ?? company.cin),
										name: company.name,
										symbol: company.cin,
										assetType: "unlisted",
										sector: company.sector,
										currentPrice: company.publishedBuyPrice,
										riskLevel: company.riskCategory,
									})
								}
							>
								<Bot className="h-3.5 w-3.5 mr-1 text-indigo-600" />
								Chat with AI
							</Button>
						</div>
					</div>
				</DialogHeader>

				{isLoading ? (
					<div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
						<Loader2 className="h-5 w-5 animate-spin text-primary" />
						Running MCA Financial Health Score, DCF & EV/EBITDA Valuation...
					</div>
				) : preview ? (
					<div className="space-y-4">
						{ipoDetails?.hasDeclaredIpoBand && (
							<div className="rounded-lg border border-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 text-xs text-emerald-800 dark:text-emerald-200">
								<strong>Declared IPO Price Band:</strong> {ipoDetails.priceRangeDisplay}
								{ipoDetails.issueSize ? ` · Issue Size: ${ipoDetails.issueSize}` : ""}
							</div>
						)}

						{/* FHS + Rating + Valuation Range */}
						<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
							<div className="border rounded-xl p-4 space-y-2.5 bg-card/70">
								<div className="flex items-center justify-between">
									<h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
										<Activity className="h-3.5 w-3.5 text-violet-600" />
										Financial Health Score (MCA)
									</h4>
									{preview.rating && (
										<Badge variant="outline" className="text-[10px] font-bold">
											{preview.rating.rating} ({preview.rating.score}/100)
										</Badge>
									)}
								</div>
								<div className="flex items-baseline justify-between">
									<span className="text-2xl font-bold font-mono">{extras?.fhs ?? "—"}<span className="text-xs text-muted-foreground">/100</span></span>
									<span className="text-[10px] text-muted-foreground">
										Source: {extras?.dataSource || "MCA DB"}
									</span>
								</div>
								{ratios && (
									<div className="grid grid-cols-3 gap-2 pt-2 border-t text-xs">
										<div>
											<span className="text-[10px] text-muted-foreground block">ROE</span>
											<span className="font-mono font-semibold">{fmtPct(ratios.roe)}</span>
										</div>
										<div>
											<span className="text-[10px] text-muted-foreground block">ROCE</span>
											<span className="font-mono font-semibold">{fmtPct(ratios.roce)}</span>
										</div>
										<div>
											<span className="text-[10px] text-muted-foreground block">D/E</span>
											<span className="font-mono font-semibold">
												{ratios.debtToEquity != null ? ratios.debtToEquity.toFixed(2) : "—"}
											</span>
										</div>
									</div>
								)}
							</div>

							<div className="border rounded-xl p-4 space-y-2.5 bg-card/70">
								<h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
									Triangulated Intrinsic Valuation Range
								</h4>
								{valRange ? (
									<>
										<div className="grid grid-cols-3 gap-2 text-center text-xs">
											<div className="p-2 rounded bg-muted/30">
												<span className="text-[10px] text-muted-foreground block">Low</span>
												<span className="font-mono font-bold">{fmtRs(valRange.low)}</span>
											</div>
											<div className="p-2 rounded bg-primary/10 border border-primary/30">
												<span className="text-[10px] text-primary block">Mid Fair Value</span>
												<span className="font-mono font-bold text-primary">{fmtRs(valRange.mid)}</span>
											</div>
											<div className="p-2 rounded bg-muted/30">
												<span className="text-[10px] text-muted-foreground block">High</span>
												<span className="font-mono font-bold">{fmtRs(valRange.high)}</span>
											</div>
										</div>
										<p className="text-[10px] text-muted-foreground font-mono">
											Method: {valRange.method}
										</p>
									</>
								) : (
									<p className="text-xs text-muted-foreground">Valuation models awaiting financial statements.</p>
								)}
							</div>
						</div>

						{/* Thesis & Risks */}
						{(preview.thesis?.length > 0 || preview.risks?.length > 0) && (
							<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
								<div className="border rounded-xl p-3.5 bg-emerald-50/40 dark:bg-emerald-950/10 space-y-1.5">
									<h4 className="text-xs font-bold uppercase text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
										<Sparkles className="h-3.5 w-3.5" /> Key Strengths & Thesis
									</h4>
									<ul className="space-y-1 text-xs">
										{(preview.thesis || []).map((t: string, i: number) => (
											<li key={i} className="text-foreground/90">• {t}</li>
										))}
									</ul>
								</div>
								<div className="border rounded-xl p-3.5 bg-red-50/40 dark:bg-red-950/10 space-y-1.5">
									<h4 className="text-xs font-bold uppercase text-red-700 dark:text-red-400 flex items-center gap-1">
										<AlertTriangle className="h-3.5 w-3.5" /> Unlisted & Liquidity Risks
									</h4>
									<ul className="space-y-1 text-xs">
										{(preview.risks || []).map((r: string, i: number) => (
											<li key={i} className="text-foreground/90">• {r}</li>
										))}
									</ul>
								</div>
							</div>
						)}

						{/* Directors & Compliance */}
						{(extras?.directors?.length > 0 || extras?.compliance) && (
							<div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
								{extras?.directors?.length > 0 && (
									<div className="border rounded-xl p-3.5 space-y-2">
										<h4 className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1.5">
											<Users className="h-3.5 w-3.5" /> Board of Directors (MCA)
										</h4>
										<div className="max-h-[150px] overflow-y-auto divide-y">
											{extras.directors.slice(0, 8).map((dir: any, idx: number) => (
												<div key={idx} className="py-1 flex justify-between gap-2">
													<span className="font-medium truncate">{dir.name}</span>
													<span className="text-muted-foreground shrink-0">{dir.designation}</span>
												</div>
											))}
										</div>
									</div>
								)}
								{extras?.compliance && (
									<div className="border rounded-xl p-3.5 space-y-2">
										<h4 className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1.5">
											<ShieldAlert className="h-3.5 w-3.5 text-amber-600" /> MCA Compliance & Charges
										</h4>
										<Badge variant="outline" className="text-[10px]">
											Overall Risk: {extras.compliance.overall_risk}
										</Badge>
										<div className="space-y-1">
											{(extras.compliance.signals || []).slice(0, 4).map((s: any, idx: number) => (
												<p key={idx} className="text-[11px] text-muted-foreground">
													• [{s.severity}] {s.description}
												</p>
											))}
										</div>
									</div>
								)}
							</div>
						)}

						<div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 p-2.5 text-[11px] text-amber-900 dark:text-amber-200">
							SEBI FASP-AI v1.0 Decision Support Notice: Unlisted & pre-IPO securities carry high illiquidity and regulatory risks. Valuations are indicative analytical estimates and not investment advice.
						</div>
					</div>
				) : (
					<p className="text-sm text-muted-foreground text-center py-8">
						Could not load unlisted research preview.
					</p>
				)}
			</DialogContent>
			<ExportBrandingDialog
				isOpen={isBrandDialogOpen}
				onClose={() => setIsBrandDialogOpen(false)}
				branding={customBranding}
				onApply={(next) => setCustomBranding(next)}
			/>
		</Dialog>
	);
}
