import { useState, useCallback, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
	CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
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
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
	Upload,
	FileText,
	Edit2,
	Trash2,
	Plus,
	Save,
	CheckCircle2,
	AlertCircle,
	Loader2,
	RefreshCw,
	ArrowLeft,
	Sparkles,
	PenLine,
	Zap,
	Lock,
	Unlock,
	Eye,
	EyeOff,
	ShieldCheck,
	HelpCircle,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
	useSmartImport,
	useSaveImportedHoldings,
	useImportHistory,
	useRecordImportHistory,
	type ImportedHolding,
	type ImportResult,
	type AssetType,
	type ImportSource,
	type ImportHistoryEntry,
} from "@/hooks/use-portfolio";
import { authedFetch } from "@/lib/queryClient";

const ASSET_TYPE_OPTIONS: { value: AssetType; label: string }[] = [
	{ value: "equity", label: "Equity" },
	{ value: "mutual_fund", label: "Mutual Fund" },
	{ value: "etf", label: "ETF" },
	{ value: "bond", label: "Bond" },
	{ value: "gold", label: "Gold" },
	{ value: "debt", label: "Debt" },
	{ value: "hybrid", label: "Hybrid" },
	{ value: "pms", label: "PMS" },
	{ value: "aif", label: "AIF" },
	{ value: "reit", label: "REIT" },
	{ value: "invit", label: "InvIT" },
	{ value: "unlisted", label: "Unlisted" },
	{ value: "other", label: "Other" },
];

export interface DematProviderInfo {
	id: string;
	name: string;
	formats: string;
	downloadPath: string;
	passwordHint?: string;
}

export const DEMAT_PROVIDERS: DematProviderInfo[] = [
	{
		id: "auto",
		name: "Auto-Detect Provider",
		formats: "PDF, Excel, CSV, HTML",
		downloadPath: "Upload any statement; parser auto-identifies broker or depository",
		passwordHint: "If encrypted, CAS password is PAN + DOB; Demat is PAN",
	},
	{
		id: "zerodha",
		name: "Zerodha (Kite / Console)",
		formats: "XLSX, CSV, PDF",
		downloadPath: "Console → Portfolio → Holdings → Download XLSX or CSV",
	},
	{
		id: "groww",
		name: "Groww",
		formats: "PDF, Excel",
		downloadPath: "Profile → Reports → Stocks Holding / Capital Gains (PDF or Excel)",
	},
	{
		id: "upstox",
		name: "Upstox",
		formats: "Excel, CSV, PDF",
		downloadPath: "Account → Reports → Holdings or P&L statement",
	},
	{
		id: "icici",
		name: "ICICI Direct",
		formats: "PDF, Excel",
		downloadPath: "Equity → Portfolio → Demat Allocation / Holdings statement",
	},
	{
		id: "angelone",
		name: "Angel One",
		formats: "PDF, Excel",
		downloadPath: "Reports → Portfolio Holdings statement",
	},
	{
		id: "hdfc",
		name: "HDFC Securities",
		formats: "PDF, Excel",
		downloadPath: "Portfolio → Equity Holdings statement",
	},
	{
		id: "kotak",
		name: "Kotak Securities",
		formats: "PDF, Excel",
		downloadPath: "Reports → Demat Holdings statement",
	},
	{
		id: "cdsl",
		name: "CDSL (eCAS / Demat)",
		formats: "PDF",
		downloadPath: "CDSL MyEasy / eCAS portal → Download monthly statement",
		passwordHint: "Password is your 10-character PAN in UPPERCASE",
	},
	{
		id: "nsdl",
		name: "NSDL (eCAS / Demat)",
		formats: "PDF",
		downloadPath: "NSDL IDeAS / eCAS portal → Download CAS statement",
		passwordHint: "Password is your 10-character PAN in UPPERCASE",
	},
	{
		id: "cas_mf",
		name: "CAMS / KFintech CAS",
		formats: "PDF",
		downloadPath: "CAMS / KFintech / MFCentral portal → Detailed CAS Statement",
		passwordHint: "Password is PAN (UPPERCASE) + Date of Birth (DDMMYYYY), e.g. ABCDE15081990",
	},
];

interface PortfolioImportPanelProps {
	prospectId?: string;
	portfolioId?: string;
	onImportComplete?: (result: ImportResult) => void;
	onHoldingsSaved?: (count: number) => void;
	showWealthyImport?: boolean;
	showCASImport?: boolean;
	showPDFImport?: boolean;
	showURLImport?: boolean;
	showManualEntry?: boolean;
	showIrisImport?: boolean;
	compact?: boolean;
}

export function PortfolioImportPanel({
	prospectId,
	portfolioId,
	onImportComplete,
	onHoldingsSaved,
	showWealthyImport = true,
	showCASImport = true,
	showPDFImport = true,
	showURLImport = true,
	showManualEntry = true,
	showIrisImport = true,
	compact = false,
}: PortfolioImportPanelProps) {
	const { toast } = useToast();
	const fileInputRef = useRef<HTMLInputElement>(null);

	const [mode, setMode] = useState<"choose" | "smart" | "manual" | "iris">(
		"choose",
	);
	const [previewMode, setPreviewMode] = useState(false);
	const [previewHoldings, setPreviewHoldings] = useState<ImportedHolding[]>([]);
	const [editingIndex, setEditingIndex] = useState<number | null>(null);
	const [replaceExisting, setReplaceExisting] = useState(false);
	const [importSource, setImportSource] = useState<ImportSource>("broker_pdf");

	const [selectedFile, setSelectedFile] = useState<File | null>(null);
	const [urlInput, setUrlInput] = useState("");
	const [dragActive, setDragActive] = useState(false);

	// Password handling for protected statements
	const [pdfPassword, setPdfPassword] = useState("");
	const [showPassword, setShowPassword] = useState(false);
	const [requiresPassword, setRequiresPassword] = useState(false);
	const [selectedBroker, setSelectedBroker] = useState<string>("auto");

	// IRIS auto-fetch state
	const [irisError, setIrisError] = useState<string | null>(null);

	const smartImport = useSmartImport();
	const saveHoldings = useSaveImportedHoldings();
	const importHistory = useImportHistory(prospectId);
	const recordHistory = useRecordImportHistory();
	const [showHistory, setShowHistory] = useState(false);

	// IRIS auto-fetch mutation — calls POST /api/portfolio/iris-fetch
	const irisFetch = useMutation({
		mutationFn: async () => {
			const res = await authedFetch("/api/portfolio/iris-fetch", {
				method: "POST",
				credentials: "include",
				headers: { "Content-Type": "application/json" },
			});
			const data = await res.json();
			if (!res.ok || !data.success) {
				throw new Error(data.message || "IRIS fetch failed");
			}
			return data as ImportResult & {
				investor: { name: string; pan: string };
				source: string;
			};
		},
		onSuccess: (data) => {
			if (!data.holdings || data.holdings.length === 0) {
				toast({
					title: "No Holdings Found",
					description:
						"IRIS returned zero holdings for your PAN. Try manual upload instead.",
					variant: "destructive",
				});
				return;
			}
			handleParseSuccess(data as unknown as ImportResult, "broker_pdf");
			setImportSource("iris_kfintech" as ImportSource);
			toast({
				title: `✅ ${data.holdings.length} Holdings Fetched`,
				description: `Auto-fetched from KFintech/IRIS via CAS registry for ${data.investor?.name || "your account"}.`,
			});
		},
		onError: (err: Error) => {
			setIrisError(err.message);
			toast({
				title: "IRIS Fetch Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const handleIrisFetch = useCallback(() => {
		setIrisError(null);
		irisFetch.mutate();
	}, [irisFetch]);

	const resetPreview = useCallback(() => {
		setPreviewMode(false);
		setPreviewHoldings([]);
		setEditingIndex(null);
		setSelectedFile(null);
		setUrlInput("");
		setPdfPassword("");
		setRequiresPassword(false);
		setShowPassword(false);
		setSelectedBroker("auto");
		setMode("choose");
		irisFetch.reset(); // clear any pending/error IRIS state on back navigation
	}, [irisFetch]);

	const isLoading =
		smartImport.isPending || saveHoldings.isPending || irisFetch.isPending;

	const handleParseSuccess = useCallback(
		(result: ImportResult, source: ImportSource) => {
			if (result.success && result.holdings?.length > 0) {
				// Transform holdings to ensure fields are properly mapped from various backend field names
				const transformedHoldings = result.holdings.map((h: any, i: number) => {
					// LOT-FIRST ARCHITECTURE: Extract EARLIEST date from ALL lots
					const lots = h.lots || [];
					let purchaseDate = h.purchaseDate || h.firstPurchaseDate || "";

					// If we have lots with transactionDate/transactionDateStr, find the EARLIEST date
					if (lots.length > 0) {
						const lotDates: string[] = lots
							.map((lot: any) => {
								return (
									lot.transactionDateStr ||
									(lot.transactionDate instanceof Date
										? lot.transactionDate.toISOString().split("T")[0]
										: typeof lot.transactionDate === "string"
											? lot.transactionDate.split("T")[0]
											: "") ||
									lot.purchaseDate ||
									""
								);
							})
							.filter((d: string) => d && d.length > 0);

						// Sort dates and get the earliest one as the canonical purchaseDate
						if (lotDates.length > 0) {
							lotDates.sort();
							purchaseDate = lotDates[0];
						}
					}

					// Build lot summary for display
					const lotCount = h.lotCount || lots.length || 0;
					const lotSummary =
						h.lotSummary ||
						(lotCount > 0 ? `${lotCount} lot${lotCount !== 1 ? "s" : ""}` : "");

					return {
						...h,
						id: h.id || `temp-${i}`,
						// Map various backend field names to avgPrice
						avgPrice: String(
							h.avgPrice ||
								h.averagePrice ||
								h.avgCostPerUnit ||
								h.averageCost ||
								0,
						),
						quantity: String(h.quantity || h.units || 0),
						currentValue: String(h.currentValue || 0),
						// LOT-FIRST: Use EARLIEST purchaseDate derived from lots
						purchaseDate,
						// Preserve lots array for expandable view
						lots,
						lotCount,
						lotSummary,
					};
				});
				setPreviewHoldings(transformedHoldings);
				setPreviewMode(true);
				setImportSource(source);
				onImportComplete?.(result);
			} else {
				toast({
					title: "No Holdings Found",
					description:
						result.errors?.[0] ||
						"Could not extract any holdings from the file.",
					variant: "destructive",
				});
			}
		},
		[onImportComplete, toast],
	);

	const handleSmartImport = useCallback(async () => {
		if (!selectedFile && !urlInput.trim()) return;

		const source: ImportSource = urlInput.trim()
			? /wealthy\.in/i.test(urlInput)
				? "wealthy_url"
				: "url_import"
			: "broker_pdf";

		smartImport.mutate(
			{
				file: selectedFile || undefined,
				url: urlInput.trim() || undefined,
				prospectId,
				password: pdfPassword.trim() || undefined,
			},
			{
				onSuccess: (result) => {
					setRequiresPassword(false);
					setPdfPassword("");
					handleParseSuccess(result, source);
				},
				onError: (error: any) => {
					const isPwd =
						error.isPasswordProtected ||
						error.errorCode === "PASSWORD_PROTECTED" ||
						error.errorCode === "INCORRECT_PASSWORD" ||
						error.message?.toLowerCase().includes("password") ||
						error.message?.toLowerCase().includes("decrypt") ||
						error.message?.toLowerCase().includes("encrypted");

					if (isPwd) {
						setRequiresPassword(true);
						toast({
							title: "Password Required",
							description:
								error.message ||
								"This statement is password-protected. Please enter the password to unlock.",
							variant: "destructive",
						});
					} else {
						toast({
							title: "Import Failed",
							description: error.message,
							variant: "destructive",
						});
					}
				},
			},
		);
	}, [
		selectedFile,
		urlInput,
		prospectId,
		pdfPassword,
		smartImport,
		handleParseSuccess,
		toast,
	]);

	const handleDrag = useCallback((e: React.DragEvent) => {
		e.preventDefault();
		e.stopPropagation();
		if (e.type === "dragenter" || e.type === "dragover") setDragActive(true);
		else if (e.type === "dragleave") setDragActive(false);
	}, []);

	const handleDrop = useCallback((e: React.DragEvent) => {
		e.preventDefault();
		e.stopPropagation();
		setDragActive(false);
		if (e.dataTransfer.files?.[0]) {
			setSelectedFile(e.dataTransfer.files[0]);
		}
	}, []);

	const handleSaveHoldings = useCallback(async () => {
		const holdingsWithIsin = previewHoldings.filter((h) => h.isin);
		const totalValue = previewHoldings.reduce((sum, h) => {
			return sum + (Number.parseFloat(h.currentValue as string) || 0);
		}, 0);

		saveHoldings.mutate(
			{
				holdings: previewHoldings,
				prospectId,
				portfolioId,
				source: importSource,
				replaceExisting,
			},
			{
				onSuccess: (result) => {
					toast({
						title: "Holdings Saved",
						description: `Successfully saved ${result.savedCount} holdings.`,
					});

					// Record import history for tracking
					if (prospectId) {
						recordHistory.mutate({
							clientId: prospectId,
							data: {
								source: importSource,
								provider: null,
								holdingsCount: result.savedCount,
								totalValue: totalValue,
								isinMatchedCount: holdingsWithIsin.length,
								confidenceScore:
									holdingsWithIsin.length / Math.max(previewHoldings.length, 1),
								status:
									holdingsWithIsin.length === previewHoldings.length
										? "success"
										: "partial",
								errors: [],
							},
						});
					}

					setPreviewMode(false);
					setPreviewHoldings([]);
					onHoldingsSaved?.(result.savedCount);
				},
				onError: (error) => {
					toast({
						title: "Save Failed",
						description: error.message,
						variant: "destructive",
					});
				},
			},
		);
	}, [
		previewHoldings,
		prospectId,
		portfolioId,
		importSource,
		replaceExisting,
		saveHoldings,
		recordHistory,
		toast,
		onHoldingsSaved,
	]);

	const updateHolding = useCallback(
		(index: number, updates: Partial<ImportedHolding>) => {
			setPreviewHoldings((prev) =>
				prev.map((h, i) => (i === index ? { ...h, ...updates } : h)),
			);
		},
		[],
	);

	const deleteHolding = useCallback((index: number) => {
		setPreviewHoldings((prev) => prev.filter((_, i) => i !== index));
	}, []);

	const addNewHolding = useCallback(() => {
		const newHolding: ImportedHolding = {
			id: `temp-new-${Date.now()}`,
			name: "",
			assetType: "mutual_fund",
			quantity: "0",
			avgPrice: "0",
		};
		setPreviewHoldings((prev) => [...prev, newHolding]);
		setEditingIndex(previewHoldings.length);
	}, [previewHoldings.length]);

	const formatCurrency = (amount: number) => {
		if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2)} Cr`;
		if (amount >= 100000) return `₹${(amount / 100000).toFixed(2)} L`;
		return new Intl.NumberFormat("en-IN", {
			style: "currency",
			currency: "INR",
			minimumFractionDigits: 0,
		}).format(amount);
	};

	if (previewMode) {
		const totalValue = previewHoldings.reduce((sum, h) => {
			return sum + (Number.parseFloat(h.currentValue || "0") || 0);
		}, 0);

		return (
			<Card>
				<CardHeader>
					<div className="flex items-center justify-between">
						<div>
							<CardTitle className="flex items-center gap-2">
								<Edit2 className="w-5 h-5" />
								Review & Edit Holdings
							</CardTitle>
							<CardDescription>
								Review the parsed holdings below. You can edit, add, or remove
								entries before saving.
							</CardDescription>
						</div>
						<div className="flex gap-2">
							<Button variant="outline" size="sm" onClick={resetPreview}>
								<ArrowLeft className="w-4 h-4 mr-2" /> Back
							</Button>
							<Button variant="outline" size="sm" onClick={addNewHolding}>
								<Plus className="w-4 h-4 mr-2" /> Add Row
							</Button>
						</div>
					</div>
				</CardHeader>
				<CardContent className="space-y-4">
					<div className="flex items-center justify-between p-3 bg-muted rounded-lg">
						<div className="flex gap-6">
							<div>
								<p className="text-xs text-muted-foreground">Total Holdings</p>
								<p className="text-lg font-bold">{previewHoldings.length}</p>
							</div>
							<div>
								<p className="text-xs text-muted-foreground">Estimated Value</p>
								<p className="text-lg font-bold">
									{formatCurrency(totalValue)}
								</p>
							</div>
							<div className="border-l pl-4">
								<p className="text-xs text-muted-foreground">ISIN Enrichment</p>
								<div className="flex items-center gap-2 mt-0.5">
									<span className="text-sm font-medium text-green-600">
										{previewHoldings.filter((h) => h.isin).length} matched
									</span>
									<span className="text-sm text-muted-foreground">/</span>
									<span className="text-sm text-amber-600">
										{previewHoldings.filter((h) => !h.isin && h.symbol).length}{" "}
										partial
									</span>
									<span className="text-sm text-muted-foreground">/</span>
									<span className="text-sm text-muted-foreground">
										{previewHoldings.filter((h) => !h.isin && !h.symbol).length}{" "}
										unknown
									</span>
								</div>
							</div>
						</div>
						<Badge variant="secondary">{importSource.replace("_", " ")}</Badge>
					</div>

					<div className="border rounded-lg overflow-hidden max-h-[400px] overflow-y-auto">
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead className="w-[250px]">Name / Symbol</TableHead>
									<TableHead>Asset Type</TableHead>
									<TableHead className="w-[70px]">ISIN</TableHead>
									<TableHead className="text-right">Quantity</TableHead>
									<TableHead className="text-right">Avg Price</TableHead>
									<TableHead className="w-[120px]">Purchase Date</TableHead>
									<TableHead className="text-right">Value</TableHead>
									<TableHead className="w-[80px]">Actions</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{previewHoldings.map((holding, index) => {
									const isEditing = editingIndex === index;
									const value =
										Number.parseFloat(holding.currentValue || "0") || 0;

									return (
										<TableRow key={holding.id || index}>
											<TableCell>
												{isEditing ? (
													<Input
														value={holding.name}
														onChange={(e) =>
															updateHolding(index, { name: e.target.value })
														}
														placeholder="Fund/Stock Name"
														className="h-8"
													/>
												) : (
													<div>
														<p
															className="font-medium text-sm truncate max-w-[280px]"
															title={holding.name}
														>
															{holding.name || "Unnamed"}
														</p>
														{holding.symbol && (
															<p className="text-xs text-muted-foreground">
																{holding.symbol}
															</p>
														)}
													</div>
												)}
											</TableCell>
											<TableCell>
												{isEditing ? (
													<Select
														value={holding.assetType}
														onValueChange={(val) =>
															updateHolding(index, {
																assetType: val as AssetType,
															})
														}
													>
														<SelectTrigger className="h-8 w-[120px]">
															<SelectValue />
														</SelectTrigger>
														<SelectContent>
															{ASSET_TYPE_OPTIONS.map((opt) => (
																<SelectItem key={opt.value} value={opt.value}>
																	{opt.label}
																</SelectItem>
															))}
														</SelectContent>
													</Select>
												) : (
													<Badge variant="outline" className="text-xs">
														{ASSET_TYPE_OPTIONS.find(
															(o) => o.value === holding.assetType,
														)?.label || holding.assetType}
													</Badge>
												)}
											</TableCell>
											<TableCell>
												{holding.isin ? (
													<Badge
														variant="default"
														className="text-xs bg-green-600 hover:bg-green-700"
													>
														<CheckCircle2 className="w-3 h-3 mr-1" />
														Matched
													</Badge>
												) : holding.symbol ? (
													<Badge
														variant="secondary"
														className="text-xs bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-800/30"
													>
														<AlertCircle className="w-3 h-3 mr-1" />
														Partial
													</Badge>
												) : (
													<Badge
														variant="outline"
														className="text-xs text-muted-foreground"
													>
														Unknown
													</Badge>
												)}
											</TableCell>
											<TableCell className="text-right">
												{isEditing ? (
													<Input
														type="number"
														value={holding.quantity}
														onChange={(e) =>
															updateHolding(index, { quantity: e.target.value })
														}
														className="h-8 w-24 text-right"
													/>
												) : (
													<span>
														{Number.parseFloat(
															holding.quantity,
														).toLocaleString()}
													</span>
												)}
											</TableCell>
											<TableCell className="text-right">
												{isEditing ? (
													<Input
														type="number"
														value={holding.avgPrice}
														onChange={(e) =>
															updateHolding(index, { avgPrice: e.target.value })
														}
														className="h-8 w-24 text-right"
													/>
												) : (
													<span>
														₹
														{Number.parseFloat(
															holding.avgPrice,
														).toLocaleString()}
													</span>
												)}
											</TableCell>
											<TableCell>
												{isEditing ? (
													<Input
														type="date"
														value={holding.purchaseDate || ""}
														onChange={(e) =>
															updateHolding(index, {
																purchaseDate: e.target.value,
															})
														}
														className="h-8 w-[110px]"
														max={new Date().toISOString().split("T")[0]}
													/>
												) : (
													<span className="text-sm">
														{/* LOT-FIRST: Show earliest date + lot count indicator */}
														{holding.purchaseDate ? (
															<span>
																{new Date(
																	holding.purchaseDate,
																).toLocaleDateString("en-IN", {
																	day: "2-digit",
																	month: "short",
																	year: "numeric",
																})}
																{holding.lots && holding.lots.length > 1 && (
																	<span className="text-xs text-muted-foreground ml-1">
																		(+{holding.lots.length - 1} more)
																	</span>
																)}
															</span>
														) : holding.lotSummary ? (
															<span className="text-muted-foreground text-xs">
																{holding.lotSummary}
															</span>
														) : (
															<span className="text-muted-foreground text-xs">
																Not set
															</span>
														)}
													</span>
												)}
											</TableCell>
											<TableCell className="text-right font-medium">
												{formatCurrency(value)}
											</TableCell>
											<TableCell>
												<div className="flex gap-1">
													{isEditing ? (
														<Button
															variant="ghost"
															size="icon"
															className="h-7 w-7"
															onClick={() => setEditingIndex(null)}
														>
															<CheckCircle2 className="h-4 w-4 text-green-600" />
														</Button>
													) : (
														<Button
															variant="ghost"
															size="icon"
															className="h-7 w-7"
															onClick={() => setEditingIndex(index)}
														>
															<Edit2 className="h-4 w-4" />
														</Button>
													)}
													<Button
														variant="ghost"
														size="icon"
														className="h-7 w-7 text-red-600"
														onClick={() => deleteHolding(index)}
													>
														<Trash2 className="h-4 w-4" />
													</Button>
												</div>
											</TableCell>
										</TableRow>
									);
								})}
							</TableBody>
						</Table>
					</div>

					<div className="flex items-center gap-4 pt-2">
						<div className="flex items-center gap-2">
							<Switch
								id="replace-existing-save"
								checked={replaceExisting}
								onCheckedChange={setReplaceExisting}
							/>
							<Label htmlFor="replace-existing-save" className="text-sm">
								Replace existing holdings from this source
							</Label>
						</div>
						<div className="flex-1" />
						<Button variant="outline" onClick={resetPreview}>
							Cancel
						</Button>
						<Button
							onClick={handleSaveHoldings}
							disabled={saveHoldings.isPending || previewHoldings.length === 0}
						>
							{saveHoldings.isPending ? (
								<>
									<Loader2 className="w-4 h-4 mr-2 animate-spin" /> Saving...
								</>
							) : (
								<>
									<Save className="w-4 h-4 mr-2" /> Save{" "}
									{previewHoldings.length} Holdings
								</>
							)}
						</Button>
					</div>
				</CardContent>
			</Card>
		);
	}

	const fileExtLabel = selectedFile
		? selectedFile.name.split(".").pop()?.toUpperCase() || "FILE"
		: null;

	return (
		<Card>
			<CardHeader className={compact ? "pb-2" : ""}>
				<CardTitle className="flex items-center gap-2">
					<Upload className="w-5 h-5" />
					Import Portfolio
				</CardTitle>
				{!compact && (
					<CardDescription>
						Upload a file or paste a URL to instantly import your holdings
					</CardDescription>
				)}
			</CardHeader>
			<CardContent>
				{mode === "choose" && (
					<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
						{/* ── IRIS Auto-Fetch (NEW) ── */}
						{showIrisImport && (
							<button
								onClick={() => setMode("iris")}
								className="group relative flex flex-col items-center gap-3 p-6 rounded-xl border-2 border-dashed border-violet-300 dark:border-violet-700 hover:border-violet-500 hover:bg-violet-50 dark:hover:bg-violet-950/30 transition-all cursor-pointer text-center"
								data-testid="btn-iris-import"
							>
								<div className="absolute top-2 right-2">
									<Badge className="text-[10px] px-1.5 py-0 bg-violet-600 text-white">
										KFintech
									</Badge>
								</div>
								<div className="w-12 h-12 rounded-full bg-violet-100 dark:bg-violet-900/40 flex items-center justify-center group-hover:bg-violet-200 dark:group-hover:bg-violet-800/40 transition-colors">
									<Zap className="w-6 h-6 text-violet-600 dark:text-violet-400" />
								</div>
								<div>
									<p className="font-semibold text-base">Auto-Fetch via IRIS</p>
									<p className="text-xs text-muted-foreground mt-1">
										Live fetch from KFintech/IRIS using your PAN — no upload
										needed
									</p>
								</div>
								<div className="flex flex-wrap justify-center gap-1 mt-1">
									{["Mutual Funds", "CAS", "Live"].map((fmt) => (
										<Badge
											key={fmt}
											variant="secondary"
											className="text-[10px] px-1.5 py-0"
										>
											{fmt}
										</Badge>
									))}
								</div>
							</button>
						)}

						<button
							onClick={() => setMode("smart")}
							className="group relative flex flex-col items-center gap-3 p-6 rounded-xl border-2 border-dashed border-muted-foreground/25 hover:border-primary/50 hover:bg-primary/5 transition-all cursor-pointer text-center"
						>
							<div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center group-hover:bg-primary/20 transition-colors">
								<Sparkles className="w-6 h-6 text-primary" />
							</div>
							<div>
								<p className="font-semibold text-base">Smart Import</p>
								<p className="text-xs text-muted-foreground mt-1">
									Auto-detects PDF, CAS, CSV, Excel, HTML, or URL
								</p>
							</div>
							<div className="flex flex-wrap justify-center gap-1 mt-1">
								{["PDF", "CAS", "CSV", "Excel", "HTML", "URL"].map((fmt) => (
									<Badge
										key={fmt}
										variant="secondary"
										className="text-[10px] px-1.5 py-0"
									>
										{fmt}
									</Badge>
								))}
							</div>
						</button>

						{showManualEntry && (
							<button
								onClick={() => {
									setPreviewHoldings([
										{
											id: `temp-new-${Date.now()}`,
											name: "",
											assetType: "mutual_fund",
											quantity: "0",
											avgPrice: "0",
										},
									]);
									setPreviewMode(true);
									setImportSource("manual_entry");
									setEditingIndex(0);
									setMode("manual");
								}}
								className="group relative flex flex-col items-center gap-3 p-6 rounded-xl border-2 border-dashed border-muted-foreground/25 hover:border-primary/50 hover:bg-primary/5 transition-all cursor-pointer text-center"
							>
								<div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center group-hover:bg-primary/20 transition-colors">
									<PenLine className="w-6 h-6 text-primary" />
								</div>
								<div>
									<p className="font-semibold text-base">Manual Entry</p>
									<p className="text-xs text-muted-foreground mt-1">
										Add holdings one by one with full edit capability
									</p>
								</div>
							</button>
						)}
					</div>
				)}

				{/* ── IRIS Auto-Fetch Mode ── */}
				{mode === "iris" && (
					<div className="space-y-5">
						<div className="flex items-center gap-2 mb-2">
							<Button
								variant="ghost"
								size="sm"
								onClick={() => {
									setMode("choose");
									setIrisError(null);
								}}
							>
								<ArrowLeft className="w-4 h-4 mr-1" /> Back
							</Button>
							<span className="text-sm font-medium text-muted-foreground">
								Auto-Fetch via IRIS / KFintech
							</span>
						</div>

						<div className="rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/20 p-6 space-y-4">
							<div className="flex items-center gap-3">
								<div className="w-10 h-10 rounded-full bg-violet-100 dark:bg-violet-900/40 flex items-center justify-center">
									<Zap className="w-5 h-5 text-violet-600" />
								</div>
								<div>
									<p className="font-semibold">
										Live Fetch from KFintech CAS Registry
									</p>
									<p className="text-xs text-muted-foreground mt-0.5">
										Your Mutual Fund portfolio will be fetched directly using
										your KYC-verified PAN. No file upload required.
									</p>
								</div>
							</div>

							<div className="grid grid-cols-2 gap-3 text-sm">
								<div className="flex items-center gap-2 text-muted-foreground">
									<CheckCircle2 className="w-4 h-4 text-green-500" />
									All AMCs covered
								</div>
								<div className="flex items-center gap-2 text-muted-foreground">
									<CheckCircle2 className="w-4 h-4 text-green-500" />
									Real-time NAV
								</div>
								<div className="flex items-center gap-2 text-muted-foreground">
									<CheckCircle2 className="w-4 h-4 text-green-500" />
									ISIN-matched
								</div>
								<div className="flex items-center gap-2 text-muted-foreground">
									<CheckCircle2 className="w-4 h-4 text-green-500" />
									Review before saving
								</div>
							</div>

							{irisError && (
								<Alert variant="destructive">
									<AlertCircle className="h-4 w-4" />
									<AlertDescription>{irisError}</AlertDescription>
								</Alert>
							)}

							<Button
								className="w-full bg-violet-600 hover:bg-violet-700 text-white"
								size="lg"
								onClick={handleIrisFetch}
								disabled={irisFetch.isPending}
								data-testid="btn-iris-fetch-now"
							>
								{irisFetch.isPending ? (
									<>
										<Loader2 className="w-4 h-4 mr-2 animate-spin" /> Fetching
										from KFintech...
									</>
								) : (
									<>
										<Zap className="w-4 h-4 mr-2" /> Fetch My Portfolio Now
									</>
								)}
							</Button>

							<p className="text-[11px] text-muted-foreground text-center">
								Powered by IRIS KFintech API. Data fetched is read-only and
								requires your explicit save to store.
							</p>
						</div>
					</div>
				)}

				{mode === "smart" && (
					<div className="space-y-5">
						<div className="flex items-center gap-2 mb-2">
							<Button
								variant="ghost"
								size="sm"
								onClick={() => {
									setMode("choose");
									setSelectedFile(null);
									setUrlInput("");
									setPdfPassword("");
									setRequiresPassword(false);
								}}
							>
								<ArrowLeft className="w-4 h-4 mr-1" /> Back
							</Button>
							<span className="text-sm font-medium text-muted-foreground">
								Smart Import
							</span>
						</div>

						{/* Demat Provider / Broker Selection */}
						<div className="space-y-2 p-3 rounded-lg border bg-muted/20">
							<div className="flex items-center justify-between">
								<Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
									<ShieldCheck className="w-3.5 h-3.5 text-primary" />
									Demat Account / Broker Provider
								</Label>
								<span className="text-[10px] text-muted-foreground">
									Multi-broker demat support
								</span>
							</div>

							<Select
								value={selectedBroker}
								onValueChange={(val) => {
									setSelectedBroker(val);
								}}
							>
								<SelectTrigger className="w-full text-xs h-9 bg-background">
									<SelectValue placeholder="Auto-Detect (Zerodha, Groww, Upstox, CDSL, NSDL...)" />
								</SelectTrigger>
								<SelectContent>
									{DEMAT_PROVIDERS.map((p) => (
										<SelectItem key={p.id} value={p.id} className="text-xs">
											{p.name} ({p.formats})
										</SelectItem>
									))}
								</SelectContent>
							</Select>

							{selectedBroker !== "auto" && (
								<div className="p-2.5 rounded-md bg-muted/40 border border-border/50 text-[11px] space-y-1 text-muted-foreground">
									<p className="font-medium text-foreground">
										📌 How to download:{" "}
										{
											DEMAT_PROVIDERS.find((p) => p.id === selectedBroker)
												?.downloadPath
										}
									</p>
									{DEMAT_PROVIDERS.find((p) => p.id === selectedBroker)
										?.passwordHint && (
										<p className="text-amber-600 dark:text-amber-400 font-medium">
											🔑 Default Password:{" "}
											{
												DEMAT_PROVIDERS.find((p) => p.id === selectedBroker)
													?.passwordHint
											}
										</p>
									)}
								</div>
							)}
						</div>

						<div
							role="button"
							tabIndex={0}
							className={`relative flex flex-col items-center justify-center gap-3 p-8 rounded-xl border-2 border-dashed transition-all cursor-pointer ${
								dragActive
									? "border-primary bg-primary/10"
									: selectedFile
										? "border-green-500/50 bg-green-50 dark:bg-green-950/20"
										: "border-muted-foreground/25 hover:border-primary/40 hover:bg-muted/50"
							}`}
							onDragEnter={handleDrag}
							onDragLeave={handleDrag}
							onDragOver={handleDrag}
							onDrop={handleDrop}
							onClick={() => fileInputRef.current?.click()}
							onKeyDown={(e) => {
								if (e.key === "Enter" || e.key === " ") {
									e.preventDefault();
									fileInputRef.current?.click();
								}
							}}
						>
							<input
								ref={fileInputRef}
								id="portfolio-file-upload"
								type="file"
								accept=".pdf,.csv,.xlsx,.xls,.html,.htm"
								className="hidden"
								aria-label="Upload portfolio file"
								onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
							/>
							{selectedFile ? (
								<>
									<div className="w-10 h-10 rounded-full bg-green-100 dark:bg-green-900/40 flex items-center justify-center">
										<FileText className="w-5 h-5 text-green-600" />
									</div>
									<div className="text-center">
										<p className="font-medium text-sm">{selectedFile.name}</p>
										<p className="text-xs text-muted-foreground mt-0.5">
											{(selectedFile.size / 1024).toFixed(1)} KB
											{fileExtLabel && (
												<Badge variant="outline" className="ml-2 text-[10px]">
													{fileExtLabel}
												</Badge>
											)}
										</p>
									</div>
									<Button
										variant="ghost"
										size="sm"
										className="text-xs text-muted-foreground"
										onClick={(e) => {
											e.stopPropagation();
											setSelectedFile(null);
											setPdfPassword("");
											setRequiresPassword(false);
										}}
									>
										Choose a different file
									</Button>
								</>
							) : (
								<>
									<Upload
										className={`w-8 h-8 ${dragActive ? "text-primary" : "text-muted-foreground"}`}
									/>
									<div className="text-center">
										<p className="font-medium text-sm">
											Drop your file here or click to browse
										</p>
										<p className="text-xs text-muted-foreground mt-1">
											PDF, CAS, CSV, Excel, HTML statements from any broker or demat
										</p>
									</div>
								</>
							)}
						</div>

						{/* Password Input for Encrypted PDF Statements */}
						{selectedFile &&
							(selectedFile.name.toLowerCase().endsWith(".pdf") ||
								requiresPassword) && (
								<div
									className={`p-4 rounded-xl border transition-all space-y-2.5 ${
										requiresPassword
											? "border-amber-500/60 bg-amber-500/10 dark:bg-amber-950/20"
											: "border-border bg-muted/20"
									}`}
								>
									<div className="flex items-center justify-between">
										<div className="flex items-center gap-2">
											<Lock
												className={`w-4 h-4 ${
													requiresPassword ? "text-amber-500" : "text-primary"
												}`}
											/>
											<Label
												htmlFor="pdf-statement-password"
												className="text-xs font-semibold"
											>
												{requiresPassword
													? "PDF Password Required to Unlock"
													: "PDF Password (if statement is protected)"}
											</Label>
										</div>
										{requiresPassword ? (
											<Badge
												variant="outline"
												className="text-[10px] text-amber-600 dark:text-amber-400 border-amber-500/50 bg-amber-500/10"
											>
												Encrypted Statement
											</Badge>
										) : (
											<span className="text-[10px] text-muted-foreground">
												Optional if unprotected
											</span>
										)}
									</div>

									<div className="relative flex items-center">
										<Input
											id="pdf-statement-password"
											type={showPassword ? "text" : "password"}
											placeholder="Enter statement password (e.g. PAN or PAN+DOB)"
											value={pdfPassword}
											onChange={(e) => setPdfPassword(e.target.value)}
											className="pr-10 h-9 text-xs bg-background"
											autoFocus={requiresPassword}
											onKeyDown={(e) => {
												if (e.key === "Enter") {
													e.preventDefault();
													handleSmartImport();
												}
											}}
										/>
										<Button
											type="button"
											variant="ghost"
											size="sm"
											className="absolute right-1 h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
											onClick={() => setShowPassword(!showPassword)}
											tabIndex={-1}
										>
											{showPassword ? (
												<EyeOff className="w-3.5 h-3.5" />
											) : (
												<Eye className="w-3.5 h-3.5" />
											)}
											<span className="sr-only">
												{showPassword ? "Hide password" : "Show password"}
											</span>
										</Button>
									</div>

									<div className="text-[11px] text-muted-foreground space-y-0.5">
										<p>
											💡 <strong>CAS Statements (CAMS / KFintech):</strong> First 5 chars of PAN (UPPERCASE) + DOB DDMMYYYY (e.g., <code className="text-[10px] bg-muted px-1 py-0.5 rounded">ABCDE15081990</code>).
										</p>
										<p>
											💡 <strong>Demat Statements (CDSL / NSDL):</strong> Usually your 10-digit PAN in UPPERCASE.
										</p>
									</div>
								</div>
							)}

						<div className="flex items-center gap-3">
							<div className="flex-1 h-px bg-border" />
							<span className="text-xs text-muted-foreground font-medium">
								OR
							</span>
							<div className="flex-1 h-px bg-border" />
						</div>

						<div className="space-y-2">
							<Label className="text-sm">Import from URL</Label>
							<div className="flex gap-2">
								<Input
									placeholder="https://reports.wealthy.in/... or any portfolio URL"
									value={urlInput}
									onChange={(e) => setUrlInput(e.target.value)}
									className="flex-1"
								/>
							</div>
							<p className="text-xs text-muted-foreground">
								Supports Wealthy.in reports and other shareable portfolio URLs
							</p>
						</div>

						<Button
							className="w-full"
							size="lg"
							onClick={handleSmartImport}
							disabled={
								(!selectedFile && !urlInput.trim()) || smartImport.isPending
							}
						>
							{smartImport.isPending ? (
								<>
									<Loader2 className="w-4 h-4 mr-2 animate-spin" /> Analyzing statement...
								</>
							) : requiresPassword ? (
								<>
									<Unlock className="w-4 h-4 mr-2" /> Unlock & Import Portfolio
								</>
							) : (
								<>
									<Sparkles className="w-4 h-4 mr-2" /> Import Portfolio
								</>
							)}
						</Button>

						{requiresPassword && (
							<Alert className="border-amber-500/50 text-amber-800 dark:text-amber-300 bg-amber-500/10">
								<Lock className="h-4 w-4 text-amber-500" />
								<AlertDescription className="text-xs">
									{smartImport.isError
										? smartImport.error.message
										: "This PDF statement is password-protected. Please enter the password above and click Unlock & Import."}
								</AlertDescription>
							</Alert>
						)}

						{smartImport.isError && !requiresPassword && (
							<Alert variant="destructive">
								<AlertCircle className="h-4 w-4" />
								<AlertDescription>{smartImport.error.message}</AlertDescription>
							</Alert>
						)}
					</div>
				)}

				{prospectId && (
					<div className="mt-6 pt-4 border-t">
						<Button
							variant="ghost"
							size="sm"
							className="w-full justify-between text-muted-foreground"
							onClick={() => setShowHistory(!showHistory)}
						>
							<span className="flex items-center gap-2">
								<RefreshCw className="w-4 h-4" />
								Import History
								{importHistory.data?.count
									? ` (${importHistory.data.count})`
									: ""}
							</span>
							{showHistory ? (
								<ArrowLeft className="w-4 h-4 rotate-90" />
							) : (
								<ArrowLeft className="w-4 h-4 -rotate-90" />
							)}
						</Button>

						{showHistory && (
							<div className="mt-3 space-y-2 max-h-[200px] overflow-auto">
								{importHistory.isLoading ? (
									<div className="flex items-center justify-center p-4">
										<Loader2 className="w-4 h-4 animate-spin mr-2" />
										<span className="text-sm text-muted-foreground">
											Loading history...
										</span>
									</div>
								) : !importHistory.data?.history?.length ? (
									<p className="text-sm text-muted-foreground text-center py-4">
										No import history yet
									</p>
								) : (
									importHistory.data.history.map((entry) => (
										<div
											key={entry.id}
											className="flex items-center justify-between p-2 bg-muted/50 rounded text-sm"
										>
											<div className="flex items-center gap-2">
												<Badge
													variant={
														entry.status === "success"
															? "default"
															: entry.status === "partial"
																? "secondary"
																: "destructive"
													}
													className="text-xs"
												>
													{entry.status}
												</Badge>
												<span className="font-medium">
													{entry.source.replace(/_/g, " ")}
												</span>
												{entry.provider && (
													<span className="text-muted-foreground">
														via {entry.provider}
													</span>
												)}
											</div>
											<div className="flex items-center gap-3 text-muted-foreground text-xs">
												<span>{entry.holdingsCount} holdings</span>
												<span className="text-green-600">
													{entry.isinMatchedCount} matched
												</span>
												<span>
													{new Date(entry.timestamp).toLocaleDateString()}
												</span>
											</div>
										</div>
									))
								)}
							</div>
						)}
					</div>
				)}
			</CardContent>
		</Card>
	);
}

export default PortfolioImportPanel;
