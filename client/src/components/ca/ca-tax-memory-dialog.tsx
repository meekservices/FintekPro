import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import {
	AlertTriangle,
	CheckCircle2,
	Database,
	FileSpreadsheet,
	History,
	Layers,
	Plus,
	RefreshCw,
	ShieldAlert,
	Sparkles,
	Upload,
} from "lucide-react";

export type TaxMemoryOwnerRef =
	| { ownerType: "individual"; id: string; label?: string }
	| { ownerType: "company"; id: string; label?: string };

interface TrackProfile {
	ownerType: "individual" | "company";
	ownerId: string;
	displayName: string;
	maskedPan: string;
	ownerTrack: "INDIVIDUAL_HUF" | "NON_INDIVIDUAL";
	panEntityCode: string;
	entityLabel: string;
	shortLabel: string;
	allowedLotTypes: string[];
	allowedItemTypes: string[];
	defaultTabs: Array<"lots" | "schedule_fa" | "reinvestment" | "carry_forward">;
	explanation: string;
	disclaimer: string;
	engineVersion: string;
}

interface LotRecord {
	id: string;
	assetClass: string;
	symbol: string;
	issuerName: string;
	custodianName: string;
	custodianAccountMasked: string | null;
	qtyAcquired: number;
	qtyOpen: number;
	acquisitionDate: string;
	acquisitionCostInr: number;
	indiaLongTermDate: string;
	status: string;
}

interface CarryForwardItemRecord {
	id: string;
	originTaxYear: string;
	targetTaxYear: string;
	category: string;
	title: string;
	amountInr: string | null;
	dueDate: string | null;
	status: "OPEN" | "DONE" | "WAIVED";
	priority: string;
}

interface ScheduleFaSnapshotRecord {
	id: string;
	calendarYear: number;
	assessmentYear: string;
	ackNo: string | null;
	createdAt: string;
}

const TAB_LABELS: Record<
	"lots" | "schedule_fa" | "reinvestment" | "carry_forward",
	string
> = {
	lots: "Foreign / Investment Lots",
	schedule_fa: "Schedule FA",
	reinvestment: "Reinvestment (54F/86)",
	carry_forward: "Carry-Forward",
};

const REINVESTMENT_CATEGORIES = new Set([
	"EXEMPTION_54F_86",
	"CGAS",
	"HOUSE_LOCKIN",
]);

function formatCategoryLabel(value: string): string {
	return value
		.toLowerCase()
		.split("_")
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join(" ");
}

interface CATaxMemoryDialogProps {
	owner: TaxMemoryOwnerRef | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/**
 * PAN-type-aware Tax Carry-Forward Register ("Tax Memory") Dialog.
 * Automatically adapts visible tabs, allowed lot asset classes, and carry-forward
 * categories based on the resolved PAN entity profile from the server.
 */
export function CATaxMemoryDialog({
	owner,
	open,
	onOpenChange,
}: CATaxMemoryDialogProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const baseUrl = useMemo(() => {
		if (!owner) return null;
		return owner.ownerType === "individual"
			? `/api/ca/individual-clients/${owner.id}/tax-memory`
			: `/api/ca/company-entities/${owner.id}/tax-memory`;
	}, [owner]);

	const [activeTab, setActiveTab] = useState<string>("carry_forward");

	// Quick Add Lot form
	const [lotAssetClass, setLotAssetClass] = useState("PURCHASE");
	const [lotSymbol, setLotSymbol] = useState("");
	const [lotIssuer, setLotIssuer] = useState("");
	const [lotCustodian, setLotCustodian] = useState("");
	const [lotAccount, setLotAccount] = useState("");
	const [lotQty, setLotQty] = useState("");
	const [lotDate, setLotDate] = useState("");
	const [lotFmvFx, setLotFmvFx] = useState("");
	const [lotFxRate, setLotFxRate] = useState("85");

	// Quick Add Carry-Forward Item form
	const [itemCategory, setItemCategory] = useState("OTHER");
	const [itemTitle, setItemTitle] = useState("");
	const [itemOriginYear, setItemOriginYear] = useState("FY 2025-26");
	const [itemTargetYear, setItemTargetYear] = useState("FY 2026-27");
	const [itemAmount, setItemAmount] = useState("");
	const [itemDueDate, setItemDueDate] = useState("");
	const [cfStatusFilter, setCfStatusFilter] = useState<"ALL" | "OPEN" | "DONE">(
		"ALL",
	);

	// Inline Record Disposal form state
	const [sellingLot, setSellingLot] = useState<LotRecord | null>(null);
	const [saleDate, setSaleDate] = useState("");
	const [saleQty, setSaleQty] = useState("");
	const [saleProceedsFx, setSaleProceedsFx] = useState("");
	const [saleFxRate, setSaleFxRate] = useState("89");

	// P2 Broker Importer + Rollover state
	const [brokerType, setBrokerType] = useState<
		"ETRADE_XLSX" | "INDMONEY_CSV" | "CARTA_CSV"
	>("ETRADE_XLSX");
	const [brokerFxRate, setBrokerFxRate] = useState("89");
	const [brokerFileBase64, setBrokerFileBase64] = useState("");
	const [brokerFileName, setBrokerFileName] = useState("");
	const [rolloverTargetYear, setRolloverTargetYear] = useState("AY 2027-28");
	const [rolloverData, setRolloverData] = useState<{
		diffSummary: string[];
		carriedOpenLots: Array<{ id: string; symbol: string; qtyOpen: number; indiaLongTermDate: string }>;
		openCarryForwardItems: Array<{ id: string; title: string; dueDate: string | null }>;
	} | null>(null);

	const { data: profileRes, isLoading: profileLoading } = useQuery<{
		success: boolean;
		data: TrackProfile;
	}>({
		queryKey: [baseUrl, "profile"],
		enabled: Boolean(open && baseUrl),
		queryFn: () => apiRequest(`${baseUrl}/profile`),
	});

	const profile = profileRes?.data;

	useEffect(() => {
		if (!profile) return;
		if (profile.defaultTabs.length > 0) {
			setActiveTab(profile.defaultTabs[0]);
		}
		if (
			profile.allowedLotTypes.length > 0 &&
			!profile.allowedLotTypes.includes(lotAssetClass)
		) {
			setLotAssetClass(profile.allowedLotTypes[0]);
		}
		if (
			profile.allowedItemTypes.length > 0 &&
			!profile.allowedItemTypes.includes(itemCategory)
		) {
			setItemCategory(profile.allowedItemTypes[0]);
		}
	}, [profile]);

	const { data: lotsRes } = useQuery<{ success: boolean; data: LotRecord[] }>({
		queryKey: [baseUrl, "lots"],
		enabled: Boolean(open && baseUrl && profile),
		queryFn: () => apiRequest(`${baseUrl}/lots?page=1&limit=50`),
	});

	const { data: itemsRes } = useQuery<{
		success: boolean;
		data: CarryForwardItemRecord[];
	}>({
		queryKey: [baseUrl, "items"],
		enabled: Boolean(open && baseUrl && profile),
		queryFn: () => apiRequest(`${baseUrl}/items?page=1&limit=50`),
	});

	const { data: faRes } = useQuery<{
		success: boolean;
		data: ScheduleFaSnapshotRecord[];
	}>({
		queryKey: [baseUrl, "schedule-fa-snapshots"],
		enabled: Boolean(
			open && baseUrl && profile?.defaultTabs.includes("schedule_fa"),
		),
		queryFn: () => apiRequest(`${baseUrl}/schedule-fa-snapshots?page=1&limit=20`),
	});

	const { data: alertsRes } = useQuery<{
		success: boolean;
		data: {
			result: Array<{
				code: string;
				severity: "INFO" | "WARNING" | "CRITICAL";
				title: string;
				detail: string;
				dueDate?: string;
			}>;
		};
	}>({
		queryKey: [baseUrl, "alerts"],
		enabled: Boolean(open && baseUrl && profile),
		queryFn: () => apiRequest(`${baseUrl}/alerts`),
	});

	const importBrokerMutation = useMutation({
		mutationFn: (dryRun: boolean) =>
			apiRequest(`${baseUrl}/import-broker`, {
				method: "POST",
				headers: {
					"x-idempotency-key": `brk-${owner?.id}-${brokerType}-${Date.now()}`,
				},
				body: JSON.stringify({
					brokerType,
					fileBase64: brokerFileBase64,
					defaultFxRate: Number(brokerFxRate) || 89,
					dryRun,
				}),
			}),
		onSuccess: (res: {
			data: {
				dryRun: boolean;
				summary: { totalLots: number; totalDisposals: number; usVsIndiaTermConflicts: number };
				committedLots: number;
			};
		}) => {
			if (!res.data.dryRun) {
				queryClient.invalidateQueries({ queryKey: [baseUrl, "lots"] });
				queryClient.invalidateQueries({ queryKey: [baseUrl, "alerts"] });
			}
			toast({
				title: res.data.dryRun
					? `Preview: ${res.data.summary.totalLots} lots, ${res.data.summary.totalDisposals} disposals`
					: `Imported ${res.data.committedLots} lots into Tax Memory`,
				description:
					res.data.summary.usVsIndiaTermConflicts > 0
						? `Flagged ${res.data.summary.usVsIndiaTermConflicts} US 'Long' vs Indian ST conflict(s).`
						: undefined,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Broker import failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const rolloverMutation = useMutation({
		mutationFn: () =>
			apiRequest(`${baseUrl}/rollover-preview`, {
				method: "POST",
				body: JSON.stringify({ targetTaxYear: rolloverTargetYear }),
			}),
		onSuccess: (res: {
			data: {
				result: {
					diffSummary: string[];
					carriedOpenLots: Array<{ id: string; symbol: string; qtyOpen: number; indiaLongTermDate: string }>;
					openCarryForwardItems: Array<{ id: string; title: string; dueDate: string | null }>;
				};
			};
		}) => {
			if (res?.data?.result) setRolloverData(res.data.result);
		},
		onError: (err: Error) => {
			toast({
				title: "Rollover preview failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const organizerMutation = useMutation({
		mutationFn: () =>
			apiRequest(`${baseUrl}/organizer`, {
				method: "POST",
				headers: {
					"x-idempotency-key": `org-${owner?.id}-${rolloverTargetYear}-${Date.now()}`,
				},
				body: JSON.stringify({ targetTaxYear: rolloverTargetYear }),
			}),
		onSuccess: (res: { data: { docsCount: number } }) => {
			toast({
				title: "PBC Organizer Created",
				description: `Generated ${res.data.docsCount} tailored document requests for ${rolloverTargetYear}.`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Organizer failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const handleBrokerFileSelect = async (file?: File | null) => {
		if (!file) return;
		const buf = await file.arrayBuffer();
		let binary = "";
		const bytes = new Uint8Array(buf);
		for (let i = 0; i < bytes.length; i++) {
			binary += String.fromCharCode(bytes[i]);
		}
		setBrokerFileBase64(btoa(binary));
		setBrokerFileName(file.name);
	};

	const createLotMutation = useMutation({
		mutationFn: () =>
			apiRequest(`${baseUrl}/lots`, {
				method: "POST",
				headers: {
					"x-idempotency-key": `lot-${owner?.id}-${lotSymbol}-${lotDate}-${Date.now()}`,
				},
				body: JSON.stringify({
					assetClass: lotAssetClass,
					symbol: lotSymbol,
					issuerName: lotIssuer || lotSymbol,
					custodianName: lotCustodian,
					custodianAccount: lotAccount || undefined,
					qtyAcquired: Number(lotQty),
					acquisitionDate: lotDate,
					acquisitionFmvPerShareFx: Number(lotFmvFx),
					acquisitionFxRate: Number(lotFxRate),
				}),
			}),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: [baseUrl, "lots"] });
			setLotSymbol("");
			setLotIssuer("");
			setLotAccount("");
			setLotQty("");
			setLotDate("");
			setLotFmvFx("");
			toast({ title: "Lot added to Tax Memory" });
		},
		onError: (err: Error) => {
			toast({
				title: "Could not add lot",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const createItemMutation = useMutation({
		mutationFn: () =>
			apiRequest(`${baseUrl}/items`, {
				method: "POST",
				headers: {
					"x-idempotency-key": `cf-${owner?.id}-${itemCategory}-${Date.now()}`,
				},
				body: JSON.stringify({
					originTaxYear: itemOriginYear,
					targetTaxYear: itemTargetYear,
					category: itemCategory,
					title: itemTitle,
					amountInr: itemAmount ? Number(itemAmount) : undefined,
					dueDate: itemDueDate || undefined,
				}),
			}),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: [baseUrl, "items"] });
			setItemTitle("");
			setItemAmount("");
			setItemDueDate("");
			toast({ title: "Carry-forward item saved" });
		},
		onError: (err: Error) => {
			toast({
				title: "Could not save item",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const updateItemStatusMutation = useMutation({
		mutationFn: ({
			itemId,
			status,
		}: {
			itemId: string;
			status: "OPEN" | "DONE" | "WAIVED";
		}) =>
			apiRequest(`${baseUrl}/items/${itemId}`, {
				method: "PATCH",
				body: JSON.stringify({ status }),
			}),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: [baseUrl, "items"] });
		},
		onError: (err: Error) => {
			toast({
				title: "Status update failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const recordDisposalMutation = useMutation({
		mutationFn: () =>
			apiRequest(`${baseUrl}/lots/${sellingLot?.id}/disposals`, {
				method: "POST",
				headers: {
					"x-idempotency-key": `disp-${sellingLot?.id}-${saleDate}-${Date.now()}`,
				},
				body: JSON.stringify({
					saleDate,
					qty: Number(saleQty),
					proceedsFx: Number(saleProceedsFx),
					rule115FxRate: Number(saleFxRate),
				}),
			}),
		onSuccess: (res: {
			data: { disposal: { indiaTerm: string; gainInr: string } };
		}) => {
			queryClient.invalidateQueries({ queryKey: [baseUrl, "lots"] });
			queryClient.invalidateQueries({ queryKey: [baseUrl, "alerts"] });
			setSellingLot(null);
			setSaleDate("");
			setSaleQty("");
			setSaleProceedsFx("");
			toast({
				title: `Disposal recorded (${res.data.disposal.indiaTerm})`,
				description: `Computed Indian gain: ₹${Number(res.data.disposal.gainInr).toLocaleString("en-IN")}`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Could not record disposal",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const getLtPill = (ltDateStr: string) => {
		const today = new Date().toISOString().slice(0, 10);
		if (today >= ltDateStr) {
			return (
				<Badge className="text-[10px] bg-emerald-600 hover:bg-emerald-600 text-white">
					LT Eligible ✓
				</Badge>
			);
		}
		const days = Math.ceil(
			(Date.parse(ltDateStr) - Date.parse(today)) / (24 * 60 * 60 * 1000),
		);
		if (days <= 60) {
			return (
				<Badge
					variant="secondary"
					className="text-[10px] bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
				>
					LT in {days}d
				</Badge>
			);
		}
		return (
			<Badge variant="outline" className="text-[10px]">
				ST ({days}d)
			</Badge>
		);
	};

	const lots = lotsRes?.data ?? [];
	const items = itemsRes?.data ?? [];
	const filteredItems =
		cfStatusFilter === "ALL"
			? items
			: items.filter((item) => item.status === cfStatusFilter);
	const reinvestmentItems = items.filter((item) =>
		REINVESTMENT_CATEGORIES.has(item.category),
	);
	const faSnapshots = faRes?.data ?? [];

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle className="flex flex-wrap items-center gap-2">
						<Database className="h-5 w-5 text-indigo-600" />
						<span>Tax Memory — {profile?.displayName || owner?.label || "Client"}</span>
						{profile && (
							<Badge variant="outline" className="text-xs font-normal">
								{profile.entityLabel} ({profile.panEntityCode}) •{" "}
								{profile.ownerTrack === "INDIVIDUAL_HUF"
									? "Individual/HUF Track"
									: "Non-Individual Track"}
							</Badge>
						)}
					</DialogTitle>
					<DialogDescription>
						{profile ? (
							<>
								PAN: <span className="font-mono">{profile.maskedPan}</span> •{" "}
								{profile.explanation}
							</>
						) : (
							"Loading PAN-type track configuration..."
						)}
					</DialogDescription>
				</DialogHeader>

				{profileLoading && (
					<p className="text-sm text-muted-foreground py-6">
						Resolving PAN entity track...
					</p>
				)}

				{profile && (
					<>
						<div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-2.5 text-xs text-amber-900 dark:text-amber-200">
							<ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
							<span>{profile.disclaimer}</span>
						</div>

						<Tabs value={activeTab} onValueChange={setActiveTab} className="mt-2">
							<TabsList className="flex flex-wrap h-auto">
								{profile.defaultTabs.map((tab) => (
									<TabsTrigger key={tab} value={tab} className="text-xs gap-1">
										{tab === "lots" && <Layers className="h-3.5 w-3.5" />}
										{tab === "schedule_fa" && (
											<FileSpreadsheet className="h-3.5 w-3.5" />
										)}
										{tab === "carry_forward" && (
											<History className="h-3.5 w-3.5" />
										)}
										{TAB_LABELS[tab]}
									</TabsTrigger>
								))}
								<TabsTrigger value="alerts_rollover" className="text-xs gap-1">
									<Sparkles className="h-3.5 w-3.5" /> Alerts & Rollover (
									{alertsRes?.data?.result?.length ?? 0})
								</TabsTrigger>
							</TabsList>

							{/* Lots Tab */}
							{profile.defaultTabs.includes("lots") && (
								<TabsContent value="lots" className="space-y-4 mt-3">
									<div className="grid grid-cols-2 md:grid-cols-4 gap-2 rounded-md border p-3 bg-muted/20">
										<div className="space-y-1">
											<Label className="text-xs">Asset Class</Label>
											<Select
												value={lotAssetClass}
												onValueChange={setLotAssetClass}
											>
												<SelectTrigger className="h-8 text-xs">
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													{profile.allowedLotTypes.map((type) => (
														<SelectItem key={type} value={type} className="text-xs">
															{type}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
										</div>
										<div className="space-y-1">
											<Label className="text-xs">Symbol</Label>
											<Input
												className="h-8 text-xs"
												placeholder="e.g. PANW"
												value={lotSymbol}
												onChange={(e) => setLotSymbol(e.target.value)}
											/>
										</div>
										<div className="space-y-1">
											<Label className="text-xs">Custodian</Label>
											<Input
												className="h-8 text-xs"
												placeholder="e.g. E*TRADE"
												value={lotCustodian}
												onChange={(e) => setLotCustodian(e.target.value)}
											/>
										</div>
										<div className="space-y-1">
											<Label className="text-xs">Account (masked on save)</Label>
											<Input
												className="h-8 text-xs"
												placeholder="Optional"
												value={lotAccount}
												onChange={(e) => setLotAccount(e.target.value)}
											/>
										</div>
										<div className="space-y-1">
											<Label className="text-xs">Issuer</Label>
											<Input
												className="h-8 text-xs"
												placeholder="Issuer name"
												value={lotIssuer}
												onChange={(e) => setLotIssuer(e.target.value)}
											/>
										</div>
										<div className="space-y-1">
											<Label className="text-xs">Qty</Label>
											<Input
												className="h-8 text-xs"
												type="number"
												step="any"
												value={lotQty}
												onChange={(e) => setLotQty(e.target.value)}
											/>
										</div>
										<div className="space-y-1">
											<Label className="text-xs">Acq. Date</Label>
											<Input
												className="h-8 text-xs"
												type="date"
												value={lotDate}
												onChange={(e) => setLotDate(e.target.value)}
											/>
										</div>
										<div className="space-y-1">
											<Label className="text-xs">FMV (FX) / FX Rate</Label>
											<div className="flex gap-1">
												<Input
													className="h-8 text-xs"
													type="number"
													step="any"
													placeholder="FMV"
													value={lotFmvFx}
													onChange={(e) => setLotFmvFx(e.target.value)}
												/>
												<Input
													className="h-8 text-xs w-20"
													type="number"
													step="any"
													placeholder="FX"
													value={lotFxRate}
													onChange={(e) => setLotFxRate(e.target.value)}
												/>
											</div>
										</div>
										<div className="col-span-2 md:col-span-4 flex justify-end">
											<Button
												size="sm"
												className="h-8 text-xs gap-1"
												disabled={
													createLotMutation.isPending ||
													!lotSymbol ||
													!lotCustodian ||
													!lotQty ||
													!lotDate ||
													!lotFmvFx
												}
												onClick={() => createLotMutation.mutate()}
											>
												<Plus className="h-3.5 w-3.5" /> Add Lot
											</Button>
										</div>
									</div>

									{sellingLot && (
										<div className="rounded-md border border-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/30 p-3 space-y-2">
											<div className="flex items-center justify-between text-xs font-medium">
												<span>
													Record Disposal — {sellingLot.symbol} (Open:{" "}
													{sellingLot.qtyOpen})
												</span>
												<Button
													size="sm"
													variant="ghost"
													className="h-6 text-xs"
													onClick={() => setSellingLot(null)}
												>
													Cancel
												</Button>
											</div>
											<div className="grid grid-cols-2 md:grid-cols-5 gap-2">
												<Input
													className="h-8 text-xs"
													type="date"
													value={saleDate}
													onChange={(e) => setSaleDate(e.target.value)}
												/>
												<Input
													className="h-8 text-xs"
													type="number"
													step="any"
													placeholder={`Qty (max ${sellingLot.qtyOpen})`}
													value={saleQty}
													onChange={(e) => setSaleQty(e.target.value)}
												/>
												<Input
													className="h-8 text-xs"
													type="number"
													step="any"
													placeholder="Proceeds (FX)"
													value={saleProceedsFx}
													onChange={(e) => setSaleProceedsFx(e.target.value)}
												/>
												<Input
													className="h-8 text-xs"
													type="number"
													step="any"
													placeholder="Rule 115 FX"
													value={saleFxRate}
													onChange={(e) => setSaleFxRate(e.target.value)}
												/>
												<Button
													size="sm"
													className="h-8 text-xs"
													disabled={
														recordDisposalMutation.isPending ||
														!saleDate ||
														!saleQty ||
														!saleProceedsFx
													}
													onClick={() => recordDisposalMutation.mutate()}
												>
													Save Sale
												</Button>
											</div>
										</div>
									)}

									<Table>
										<TableHeader>
											<TableRow>
												<TableHead className="text-xs">Symbol / Class</TableHead>
												<TableHead className="text-xs">Custodian</TableHead>
												<TableHead className="text-xs">Acq. Date</TableHead>
												<TableHead className="text-xs">India LT Date</TableHead>
												<TableHead className="text-xs text-right">Open / Acq</TableHead>
												<TableHead className="text-xs text-right">Cost (INR)</TableHead>
												<TableHead className="text-xs">Status</TableHead>
												<TableHead className="text-xs text-right">Action</TableHead>
											</TableRow>
										</TableHeader>
										<TableBody>
											{lots.length === 0 ? (
												<TableRow>
													<TableCell
														colSpan={8}
														className="text-center text-xs text-muted-foreground py-6"
													>
														No lots recorded yet.
													</TableCell>
												</TableRow>
											) : (
												lots.map((lot) => (
													<TableRow key={lot.id}>
														<TableCell className="text-xs">
															<div className="font-medium">{lot.symbol}</div>
															<div className="text-muted-foreground text-[11px]">
																{lot.assetClass}
															</div>
														</TableCell>
														<TableCell className="text-xs">
															{lot.custodianName}
															{lot.custodianAccountMasked && (
																<div className="font-mono text-[11px] text-muted-foreground">
																	{lot.custodianAccountMasked}
																</div>
															)}
														</TableCell>
														<TableCell className="text-xs font-mono">
															{lot.acquisitionDate}
														</TableCell>
														<TableCell className="text-xs">
															<div className="font-mono">
																{lot.indiaLongTermDate}
															</div>
															<div className="mt-0.5">
																{getLtPill(lot.indiaLongTermDate)}
															</div>
														</TableCell>
														<TableCell className="text-xs text-right font-mono">
															{lot.qtyOpen} / {lot.qtyAcquired}
														</TableCell>
														<TableCell className="text-xs text-right font-mono">
															{Number(lot.acquisitionCostInr).toLocaleString("en-IN")}
														</TableCell>
														<TableCell className="text-xs">
															<Badge variant="outline" className="text-[10px]">
																{lot.status}
															</Badge>
														</TableCell>
														<TableCell className="text-right">
															{lot.status !== "CLOSED" && lot.qtyOpen > 0 && (
																<Button
																	size="sm"
																	variant="ghost"
																	className="h-7 text-xs"
																	onClick={() => {
																		setSellingLot(lot);
																		setSaleQty(String(lot.qtyOpen));
																	}}
																>
																	Sell
																</Button>
															)}
														</TableCell>
													</TableRow>
												))
											)}
										</TableBody>
									</Table>
								</TabsContent>
							)}

							{/* Schedule FA Tab (Individual / HUF only) */}
							{profile.defaultTabs.includes("schedule_fa") && (
								<TabsContent value="schedule_fa" className="space-y-3 mt-3">
									<Table>
										<TableHeader>
											<TableRow>
												<TableHead className="text-xs">Calendar Year</TableHead>
												<TableHead className="text-xs">Assessment Year</TableHead>
												<TableHead className="text-xs">Ack No.</TableHead>
												<TableHead className="text-xs">Captured At</TableHead>
											</TableRow>
										</TableHeader>
										<TableBody>
											{faSnapshots.length === 0 ? (
												<TableRow>
													<TableCell
														colSpan={4}
														className="text-center text-xs text-muted-foreground py-6"
													>
														No Schedule FA snapshots stored yet.
													</TableCell>
												</TableRow>
											) : (
												faSnapshots.map((snap) => (
													<TableRow key={snap.id}>
														<TableCell className="text-xs font-mono">
															CY {snap.calendarYear}
														</TableCell>
														<TableCell className="text-xs">
															{snap.assessmentYear}
														</TableCell>
														<TableCell className="text-xs font-mono">
															{snap.ackNo || "Draft"}
														</TableCell>
														<TableCell className="text-xs text-muted-foreground">
															{new Date(snap.createdAt).toLocaleDateString()}
														</TableCell>
													</TableRow>
												))
											)}
										</TableBody>
									</Table>
								</TabsContent>
							)}

							{/* Reinvestment Tab (Individual / HUF only) */}
							{profile.defaultTabs.includes("reinvestment") && (
								<TabsContent value="reinvestment" className="space-y-3 mt-3">
									<Table>
										<TableHeader>
											<TableRow>
												<TableHead className="text-xs">Category</TableHead>
												<TableHead className="text-xs">Title</TableHead>
												<TableHead className="text-xs">Target FY</TableHead>
												<TableHead className="text-xs">Due Date</TableHead>
												<TableHead className="text-xs text-right">Amount (INR)</TableHead>
												<TableHead className="text-xs">Status</TableHead>
											</TableRow>
										</TableHeader>
										<TableBody>
											{reinvestmentItems.length === 0 ? (
												<TableRow>
													<TableCell
														colSpan={6}
														className="text-center text-xs text-muted-foreground py-6"
													>
														No s.54F/86, CGAS, or house lock-in items yet. Add them in Carry-Forward.
													</TableCell>
												</TableRow>
											) : (
												reinvestmentItems.map((item) => (
													<TableRow key={item.id}>
														<TableCell className="text-xs">
															{formatCategoryLabel(item.category)}
														</TableCell>
														<TableCell className="text-xs font-medium">
															{item.title}
														</TableCell>
														<TableCell className="text-xs">
															{item.targetTaxYear}
														</TableCell>
														<TableCell className="text-xs font-mono">
															{item.dueDate || "—"}
														</TableCell>
														<TableCell className="text-xs text-right font-mono">
															{item.amountInr
																? Number(item.amountInr).toLocaleString("en-IN")
																: "—"}
														</TableCell>
														<TableCell className="text-xs">
															<Badge variant="outline" className="text-[10px]">
																{item.status}
															</Badge>
														</TableCell>
													</TableRow>
												))
											)}
										</TableBody>
									</Table>
								</TabsContent>
							)}

							{/* Carry-Forward Checklist Tab */}
							<TabsContent value="carry_forward" className="space-y-4 mt-3">
								<div className="grid grid-cols-2 md:grid-cols-6 gap-2 rounded-md border p-3 bg-muted/20">
									<div className="col-span-2 md:col-span-2 space-y-1">
										<Label className="text-xs">Category ({profile.shortLabel})</Label>
										<Select value={itemCategory} onValueChange={setItemCategory}>
											<SelectTrigger className="h-8 text-xs">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												{profile.allowedItemTypes.map((cat) => (
													<SelectItem key={cat} value={cat} className="text-xs">
														{formatCategoryLabel(cat)}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>
									<div className="col-span-2 md:col-span-2 space-y-1">
										<Label className="text-xs">Title</Label>
										<Input
											className="h-8 text-xs"
											placeholder="e.g. Carry-forward STCL / MAT Credit"
											value={itemTitle}
											onChange={(e) => setItemTitle(e.target.value)}
										/>
									</div>
									<div className="space-y-1">
										<Label className="text-xs">Origin FY</Label>
										<Input
											className="h-8 text-xs"
											value={itemOriginYear}
											onChange={(e) => setItemOriginYear(e.target.value)}
										/>
									</div>
									<div className="space-y-1">
										<Label className="text-xs">Target FY</Label>
										<Input
											className="h-8 text-xs"
											value={itemTargetYear}
											onChange={(e) => setItemTargetYear(e.target.value)}
										/>
									</div>
									<div className="space-y-1">
										<Label className="text-xs">Amount (INR)</Label>
										<Input
											className="h-8 text-xs"
											type="number"
											value={itemAmount}
											onChange={(e) => setItemAmount(e.target.value)}
										/>
									</div>
									<div className="space-y-1">
										<Label className="text-xs">Due Date</Label>
										<Input
											className="h-8 text-xs"
											type="date"
											value={itemDueDate}
											onChange={(e) => setItemDueDate(e.target.value)}
										/>
									</div>
									<div className="col-span-2 md:col-span-4 flex items-end justify-end">
										<Button
											size="sm"
											className="h-8 text-xs gap-1"
											disabled={createItemMutation.isPending || !itemTitle.trim()}
											onClick={() => createItemMutation.mutate()}
										>
											<Plus className="h-3.5 w-3.5" /> Add Carry-Forward Item
										</Button>
									</div>
								</div>

								<div className="flex items-center gap-1.5">
									{(["ALL", "OPEN", "DONE"] as const).map((statusKey) => (
										<Button
											key={statusKey}
											size="sm"
											variant={
												cfStatusFilter === statusKey ? "default" : "outline"
											}
											className="h-7 text-xs px-2.5"
											onClick={() => setCfStatusFilter(statusKey)}
										>
											{statusKey === "ALL"
												? `All (${items.length})`
												: statusKey === "OPEN"
													? `Open (${items.filter((i) => i.status === "OPEN").length})`
													: `Done (${items.filter((i) => i.status === "DONE").length})`}
										</Button>
									))}
								</div>

								<Table>
									<TableHeader>
										<TableRow>
											<TableHead className="text-xs">Category</TableHead>
											<TableHead className="text-xs">Title</TableHead>
											<TableHead className="text-xs">Years</TableHead>
											<TableHead className="text-xs">Due</TableHead>
											<TableHead className="text-xs text-right">Amount (INR)</TableHead>
											<TableHead className="text-xs">Status</TableHead>
											<TableHead className="text-xs text-right">Action</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{filteredItems.length === 0 ? (
											<TableRow>
												<TableCell
													colSpan={7}
													className="text-center text-xs text-muted-foreground py-6"
												>
													No carry-forward items matching filter.
												</TableCell>
											</TableRow>
										) : (
											filteredItems.map((item) => (
												<TableRow key={item.id}>
													<TableCell className="text-xs">
														{formatCategoryLabel(item.category)}
													</TableCell>
													<TableCell className="text-xs font-medium">
														{item.title}
													</TableCell>
													<TableCell className="text-xs whitespace-nowrap">
														{item.originTaxYear} → {item.targetTaxYear}
													</TableCell>
													<TableCell className="text-xs font-mono">
														{item.dueDate || "—"}
													</TableCell>
													<TableCell className="text-xs text-right font-mono">
														{item.amountInr
															? Number(item.amountInr).toLocaleString("en-IN")
															: "—"}
													</TableCell>
													<TableCell className="text-xs">
														<Badge
															variant={item.status === "DONE" ? "default" : "outline"}
															className="text-[10px]"
														>
															{item.status}
														</Badge>
													</TableCell>
													<TableCell className="text-right">
														{item.status === "OPEN" && (
															<Button
																variant="ghost"
																size="sm"
																className="h-7 text-xs gap-1"
																onClick={() =>
																	updateItemStatusMutation.mutate({
																		itemId: item.id,
																		status: "DONE",
																	})
																}
															>
																<CheckCircle2 className="h-3.5 w-3.5" /> Done
															</Button>
														)}
													</TableCell>
												</TableRow>
											))
										)}
									</TableBody>
								</Table>
							</TabsContent>

							{/* P2 Alerts, Broker Importer & Pro-Forma Rollover Tab */}
							<TabsContent value="alerts_rollover" className="space-y-4 mt-3">
								{/* Diagnostic Alerts */}
								<div className="space-y-2">
									<h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
										Diagnostic Alerts
									</h4>
									{(alertsRes?.data?.result?.length ?? 0) === 0 ? (
										<p className="text-xs text-muted-foreground">
											No active diagnostic alerts.
										</p>
									) : (
										<div className="space-y-1.5">
											{alertsRes!.data.result.map((a, idx) => (
												<div
													key={`${a.code}-${idx}`}
													className="flex items-start gap-2 rounded-md border p-2.5 text-xs"
												>
													<AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
													<div>
														<div className="font-medium flex items-center gap-2">
															{a.title}
															<Badge
																variant={
																	a.severity === "CRITICAL"
																		? "destructive"
																		: "secondary"
																}
																className="text-[10px]"
															>
																{a.severity}
															</Badge>
														</div>
														<p className="text-muted-foreground mt-0.5">
															{a.detail}
														</p>
													</div>
												</div>
											))}
										</div>
									)}
								</div>

								{/* Broker File Importer */}
								<div className="rounded-md border p-3 bg-muted/20 space-y-2">
									<div className="text-xs font-semibold">
										Import Broker File (In-Memory — E*TRADE .xlsx / INDmoney / Carta CSV)
									</div>
									<div className="flex flex-wrap items-center gap-2">
										<Select
											value={brokerType}
											onValueChange={(v) =>
												setBrokerType(
													v as "ETRADE_XLSX" | "INDMONEY_CSV" | "CARTA_CSV",
												)
											}
										>
											<SelectTrigger className="h-8 text-xs w-44">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="ETRADE_XLSX" className="text-xs">
													E*TRADE G&amp;L (.xlsx)
												</SelectItem>
												<SelectItem value="INDMONEY_CSV" className="text-xs">
													INDmoney / Alpaca (.csv)
												</SelectItem>
												<SelectItem value="CARTA_CSV" className="text-xs">
													Carta Holdings (.csv)
												</SelectItem>
											</SelectContent>
										</Select>
										<Input
											className="h-8 text-xs w-24"
											type="number"
											value={brokerFxRate}
											onChange={(e) => setBrokerFxRate(e.target.value)}
											placeholder="FX ₹"
										/>
										<label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs cursor-pointer hover:bg-muted/60">
											<Upload className="h-3.5 w-3.5" />
											{brokerFileName || "Choose File"}
											<input
												type="file"
												accept=".xlsx,.csv"
												className="hidden"
												onChange={(e) =>
													handleBrokerFileSelect(e.target.files?.[0])
												}
											/>
										</label>
										<Button
											size="sm"
											variant="outline"
											className="h-8 text-xs"
											disabled={!brokerFileBase64 || importBrokerMutation.isPending}
											onClick={() => importBrokerMutation.mutate(true)}
										>
											Preview
										</Button>
										<Button
											size="sm"
											className="h-8 text-xs"
											disabled={!brokerFileBase64 || importBrokerMutation.isPending}
											onClick={() => importBrokerMutation.mutate(false)}
										>
											Import Lots
										</Button>
									</div>
								</div>

								{/* Pro-Forma Rollover & Organizer */}
								<div className="rounded-md border p-3 bg-muted/20 space-y-2">
									<div className="flex flex-wrap items-center justify-between gap-2">
										<div className="flex items-center gap-2">
											<Label className="text-xs">Target Tax Year:</Label>
											<Input
												className="h-8 text-xs w-28"
												value={rolloverTargetYear}
												onChange={(e) => setRolloverTargetYear(e.target.value)}
											/>
										</div>
										<div className="flex items-center gap-2">
											<Button
												size="sm"
												variant="outline"
												className="h-8 text-xs gap-1"
												disabled={rolloverMutation.isPending}
												onClick={() => rolloverMutation.mutate()}
											>
												<RefreshCw className="h-3.5 w-3.5" /> Preview Rollover
											</Button>
											<Button
												size="sm"
												className="h-8 text-xs gap-1"
												disabled={organizerMutation.isPending}
												onClick={() => organizerMutation.mutate()}
											>
												<FileSpreadsheet className="h-3.5 w-3.5" /> Generate PBC
												Organizer
											</Button>
										</div>
									</div>
									{rolloverData && (
										<ul className="list-disc pl-5 text-xs space-y-1 text-muted-foreground pt-1">
											{rolloverData.diffSummary.map((line, i) => (
												<li key={i}>{line}</li>
											))}
										</ul>
									)}
								</div>
							</TabsContent>
						</Tabs>
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}
