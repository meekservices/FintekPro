/**
 * E*TRADE from Morgan Stanley — RSU / Stock Plan & Indian ITR Schedule FA Wizard
 *
 * 4-step workflow for Indian MNC employees, NRIs, SEBI RIAs, and Chartered Accountants:
 *   1. Connect E*TRADE Stock Plan Account & audit W-8BEN 3-year DTAA validity
 *   2. Upload / parse E*TRADE Benefit History or Gain & Loss CSV statements (idempotent)
 *   3. Generate deterministic Indian ITR Schedule FA (Table A3) & Form 67 DTAA report
 *   4. Run FASP-AI v1.0 Employer Concentration Risk Decision-Support evaluation
 */

import { useState, type ChangeEvent } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
	Building2,
	Upload,
	FileSpreadsheet,
	ShieldAlert,
	CheckCircle2,
	AlertTriangle,
	Download,
	RefreshCw,
	Link2,
	Calculator,
	Scale,
} from "lucide-react";

interface LinkedEtradeAccount {
	id: string;
	connectionMode: string;
	accountNumberMasked: string;
	accountName: string;
	accountType: string;
	employerName?: string | null;
	employerTicker?: string | null;
	w8benStatus?: string | null;
	w8benExpiresAt?: string | null;
	dtaaDividendWithholdingPct?: string | null;
	status: string;
	lastSyncAt?: string | null;
}

interface ParsedCsvResponse {
	dryRun: boolean;
	detectedFormat: string;
	totalRowsScanned: number;
	validLotsCount: number;
	skippedRowsCount: number;
	imported: number;
	skippedDuplicates: number;
	warnings: Array<{ rowNumber: number; reason: string }>;
	lots: Array<{
		symbol: string;
		grantType: string;
		grantNumber?: string;
		acquisitionDate: string;
		quantity: number;
		costBasisPerShareUsd: number;
		currentPriceUsd?: number;
		dividendsReceivedUsd?: number;
		usTaxWithheldUsd?: number;
	}>;
}

interface ScheduleFaRow {
	lotId: string;
	entityName: string;
	symbol: string;
	grantType: string;
	dateOfAcquiringInterest: string;
	quantity: number;
	initialValueInr: number;
	peakValueInr: number;
	closingValueInr: number;
	grossDividendsInr: number;
	usTaxWithheldInr: number;
	eligibleDtaaCreditInr: number;
	excessWithholdingWarning: string | null;
}

interface ScheduleFaReport {
	engine_version: string;
	calculation_timestamp: string;
	calendarYear: number;
	assessmentYear: string;
	summary: {
		totalInitialValueInr: number;
		totalPeakValueInr: number;
		totalClosingValueInr: number;
		totalDividendsInr: number;
		totalUsTaxWithheldInr: number;
		eligibleForm67CreditInr: number;
	};
	tableA3Rows: ScheduleFaRow[];
	complianceAlerts: string[];
	usEstateTaxAudit?: {
		isExposed: boolean;
		exemptionThresholdUsd: number;
		totalActiveUsSitusUsd: number;
		taxableExcessUsd: number;
		estimatedMaxTaxExposureUsd: number;
		estimatedMaxTaxExposureInr: number;
		riskLevel: "LOW" | "MODERATE" | "HIGH";
		advisoryNote: string;
	};
	persistedReportId?: string;
}

interface ConcentrationAdvisory {
	model_version: string;
	timestamp: string;
	recommendation: string;
	confidence_score: number;
	human_advisor_review_recommended: boolean;
	factors_considered: string[];
	inputs_used: {
		totalEtradeEmployerEquityInr: number;
		totalLiquidNetWorthInr: number;
		concentrationPct: number;
		policyThresholdPct: number;
		activeLotsCount: number;
	};
	disclaimers: {
		advisory_nature: string;
		market_volatility: string;
		tax_and_regulatory: string;
	};
}

const SAMPLE_ETRADE_CSV = `Symbol,Plan Type,Grant Number,Vest Date,Quantity,Vest FMV,Current Price,Peak Price,Dividends,US Tax Withheld
MSFT,RSU,GR-2024-001,05/15/2024,45,$416.50,$438.20,$468.35,$135.00,$33.75
MSFT,RSU,GR-2024-002,11/15/2024,45,$415.00,$438.20,$468.35,$135.00,$33.75
MSFT,ESPP,ESPP-2025-H1,06/30/2025,28,$395.00,$438.20,$468.35,$64.00,$16.00`;

const SAMPLE_INDMONEY_CSV = `Stock Name,Ticker,Buy Date,Units,Avg Buy Price ($),Current Price ($),Dividend ($),Tax Withheld ($)
Apple Inc,AAPL,2024-03-18,15,172.50,228.40,14.40,3.60
NVIDIA Corp,NVDA,2024-08-12,30,109.00,136.50,1.20,0.30`;

function formatInr(value: number): string {
	return new Intl.NumberFormat("en-IN", {
		style: "currency",
		currency: "INR",
		maximumFractionDigits: 2,
	}).format(value);
}

export default function EtradeStockPlanPage() {
	const { toast } = useToast();
	const [activeTab, setActiveTab] = useState("connect");
	const [selectedAccountId, setSelectedAccountId] = useState<string>("");

	// Link Account Form State
	const [accountNumber, setAccountNumber] = useState("");
	const [employerName, setEmployerName] = useState("");
	const [employerTicker, setEmployerTicker] = useState("");
	const [w8benSubmittedAt, setW8benSubmittedAt] = useState("");
	const [snaptradeBroker, setSnaptradeBroker] = useState<string>("ETRADE");

	// CSV Import State
	const [csvText, setCsvText] = useState("");
	const [csvPreview, setCsvPreview] = useState<ParsedCsvResponse | null>(null);

	// Schedule FA Form State
	const [calendarYear, setCalendarYear] = useState<number>(2025);
	const [sbiTtRate, setSbiTtRate] = useState<number>(85.5);
	const [scheduleFaReport, setScheduleFaReport] =
		useState<ScheduleFaReport | null>(null);

	// Concentration Risk Advisory State
	const [riskProfile, setRiskProfile] = useState<
		"conservative" | "moderate" | "aggressive"
	>("moderate");
	const [investmentHorizon, setInvestmentHorizon] = useState<
		"short_term" | "medium_term" | "long_term"
	>("long_term");
	const [userSegment, setUserSegment] = useState<
		"retail" | "hni" | "uhni" | "nri"
	>("hni");
	const [totalLiquidNetWorthInr, setTotalLiquidNetWorthInr] =
		useState<number>(15000000);
	const [advisoryResult, setAdvisoryResult] =
		useState<ConcentrationAdvisory | null>(null);

	// Inbound ACATS Migration State (INDmoney / Vested / IBKR -> FintekPro Alpaca)
	const [acatsBrokerId, setAcatsBrokerId] = useState<string>("INDMONEY_ALPACA");
	const [contraAccountNumber, setContraAccountNumber] = useState<string>("");
	const [ackWholeShares, setAckWholeShares] = useState<boolean>(false);
	const [ackFeeBuffer, setAckFeeBuffer] = useState<boolean>(false);

	// Queries
	const { data: capabilitiesRes } = useQuery<{
		success: boolean;
		data: {
			channels: Record<string, { enabled: boolean; note: string }>;
			newAccountOpeningAlternative: string;
		};
	}>({
		queryKey: ["/api/etrade-stock-plan/capabilities"],
	});

	const { data: accountsRes, isLoading: loadingAccounts } = useQuery<{
		success: boolean;
		data: { items: LinkedEtradeAccount[]; total: number };
	}>({
		queryKey: ["/api/etrade-stock-plan/accounts"],
	});

	const { data: acatsBrokersRes } = useQuery<{
		success: boolean;
		data: {
			brokers: Array<{
				id: string;
				name: string;
				dtcNumber: string;
				clearingFirm: string;
				estimatedOutboundFeeUsd: string;
				notes: string;
			}>;
		};
	}>({
		queryKey: ["/api/etrade-stock-plan/acats/brokers"],
	});

	const acatsBrokers = acatsBrokersRes?.data?.brokers || [];
	const selectedAcatsBroker = acatsBrokers.find((b) => b.id === acatsBrokerId);

	const accounts = accountsRes?.data?.items || [];
	const effectiveAccountId = selectedAccountId || accounts[0]?.id || "";

	// Mutations
	const linkAccountMutation = useMutation({
		mutationFn: async () => {
			return apiRequest("/api/etrade-stock-plan/accounts/link", {
				method: "POST",
				body: JSON.stringify({
					connectionMode: "STATEMENT_IMPORT",
					accountNumber,
					employerName: employerName || undefined,
					employerTicker: employerTicker || undefined,
					accountType: "STOCK_PLAN",
					w8benSubmittedAt: w8benSubmittedAt || undefined,
				}),
			});
		},
		onSuccess: (res: { data?: { id?: string } }) => {
			queryClient.invalidateQueries({
				queryKey: ["/api/etrade-stock-plan/accounts"],
			});
			if (res?.data?.id) setSelectedAccountId(res.data.id);
			setAccountNumber("");
			toast({
				title: "E*TRADE Stock Plan Linked",
				description:
					"Account linked with masked storage and W-8BEN DTAA audit enabled.",
			});
			setActiveTab("import");
		},
		onError: (err: Error) => {
			toast({
				title: "Link Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const parseCsvMutation = useMutation({
		mutationFn: async (dryRun: boolean) => {
			if (!effectiveAccountId) {
				throw new Error("Please link or select an E*TRADE account first.");
			}
			return apiRequest(
				`/api/etrade-stock-plan/accounts/${effectiveAccountId}/lots/parse-csv`,
				{
					method: "POST",
					body: JSON.stringify({
						csvText,
						defaultSymbol: employerTicker || undefined,
						defaultCompanyName: employerName || undefined,
						dryRun,
					}),
				},
			);
		},
		onSuccess: (res: { data: ParsedCsvResponse }) => {
			setCsvPreview(res.data);
			if (!res.data.dryRun) {
				queryClient.invalidateQueries({
					queryKey: ["/api/etrade-stock-plan/lots"],
				});
				toast({
					title: "E*TRADE Lots Imported",
					description: `Imported ${res.data.imported} new lot(s) (${res.data.skippedDuplicates} duplicates skipped).`,
				});
			}
		},
		onError: (err: Error) => {
			toast({
				title: "CSV Parse Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const scheduleFaMutation = useMutation({
		mutationFn: async () => {
			return apiRequest("/api/etrade-stock-plan/schedule-fa", {
				method: "POST",
				body: JSON.stringify({
					calendarYear,
					defaultSbiTtRateInrPerUsd: sbiTtRate,
					accountId: effectiveAccountId || undefined,
					persist: true,
				}),
			});
		},
		onSuccess: (res: { data: ScheduleFaReport }) => {
			setScheduleFaReport(res.data);
			toast({
				title: `Schedule FA (CY ${res.data.calendarYear}) Generated`,
				description: `Computed ${res.data.tableA3Rows.length} Table A3 row(s) for AY ${res.data.assessmentYear}.`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Schedule FA Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const concentrationMutation = useMutation({
		mutationFn: async () => {
			return apiRequest("/api/etrade-stock-plan/advisory/concentration", {
				method: "POST",
				body: JSON.stringify({
					risk_profile: riskProfile,
					investment_horizon: investmentHorizon,
					user_segment: userSegment,
					totalLiquidNetWorthInr,
					usdInrRate: sbiTtRate,
					accountId: effectiveAccountId || undefined,
				}),
			});
		},
		onSuccess: (res: { data: ConcentrationAdvisory }) => {
			setAdvisoryResult(res.data);
		},
		onError: (err: Error) => {
			toast({
				title: "Advisory Evaluation Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const snaptradeConnectMutation = useMutation({
		mutationFn: async () => {
			return apiRequest("/api/etrade-stock-plan/snaptrade/connect-url", {
				method: "POST",
				body: JSON.stringify({
					broker: snaptradeBroker,
				}),
			});
		},
		onSuccess: (res: { data?: { redirectUrl?: string } }) => {
			if (res?.data?.redirectUrl) {
				window.open(res.data.redirectUrl, "_blank", "noopener,noreferrer");
				toast({
					title: "SnapTrade Connection Portal Opened",
					description:
						"Complete read-only broker authorization in the new tab, then click Sync Live Holdings.",
				});
			}
		},
		onError: (err: Error) => {
			toast({
				title: "SnapTrade Portal Error",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const snaptradeSyncMutation = useMutation({
		mutationFn: async () => {
			return apiRequest("/api/etrade-stock-plan/snaptrade/sync", {
				method: "POST",
			});
		},
		onSuccess: (res: {
			data?: { accountsSynced: number; lotsImported: number; duplicatesSkipped: number };
		}) => {
			queryClient.invalidateQueries({
				queryKey: ["/api/etrade-stock-plan/accounts"],
			});
			queryClient.invalidateQueries({
				queryKey: ["/api/etrade-stock-plan/lots"],
			});
			toast({
				title: "SnapTrade Sync Complete",
				description: `Synced ${res?.data?.accountsSynced ?? 0} account(s) and imported ${res?.data?.lotsImported ?? 0} holding(s).`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "SnapTrade Sync Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const snaptradeDisconnectMutation = useMutation({
		mutationFn: async () => {
			return apiRequest("/api/etrade-stock-plan/snaptrade/disconnect", {
				method: "DELETE",
			});
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: ["/api/etrade-stock-plan/accounts"],
			});
			toast({
				title: "SnapTrade Disconnected",
				description:
					"Live brokerage sync disconnected and SnapTrade seat released.",
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Disconnect Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const acatsTransferMutation = useMutation({
		mutationFn: async () => {
			return apiRequest("/api/etrade-stock-plan/acats/inbound", {
				method: "POST",
				body: JSON.stringify({
					contraBrokerId: acatsBrokerId,
					contraAccountNumber,
					transferAll: true,
					acknowledgedWholeSharesOnly: ackWholeShares,
					acknowledgedOutboundFeeBuffer: ackFeeBuffer,
				}),
			});
		},
		onSuccess: (res: {
			data?: { transferId: string; status: string; estimatedCompletionDays: string };
		}) => {
			setContraAccountNumber("");
			toast({
				title: "Inbound ACATS Transfer Submitted",
				description: `Transfer ${res?.data?.transferId || ""} queued (${res?.data?.estimatedCompletionDays || "5–7 US business days"}).`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "ACATS Transfer Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;
		const reader = new FileReader();
		reader.onload = (ev) => {
			setCsvText(String(ev.target?.result || ""));
			setCsvPreview(null);
		};
		reader.readAsText(file);
	};

	const exportScheduleFaCsv = () => {
		if (!scheduleFaReport) return;
		const headers = [
			"Country",
			"Entity Name",
			"Symbol",
			"Grant Type",
			"Date Acquired",
			"Quantity",
			"Initial Value (INR)",
			"Peak Value (INR)",
			"Closing Value (INR)",
			"Dividends (INR)",
			"US Tax Withheld (INR)",
			"Eligible Form 67 Credit (INR)",
		];
		const rows = scheduleFaReport.tableA3Rows.map((r) => [
			"United States of America",
			`"${r.entityName}"`,
			r.symbol,
			r.grantType,
			r.dateOfAcquiringInterest,
			r.quantity,
			r.initialValueInr,
			r.peakValueInr,
			r.closingValueInr,
			r.grossDividendsInr,
			r.usTaxWithheldInr,
			r.eligibleDtaaCreditInr,
		]);
		const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
		const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `FintekPro_Schedule_FA_CY${scheduleFaReport.calendarYear}.csv`;
		a.click();
		URL.revokeObjectURL(url);
	};

	return (
		<div className="container mx-auto max-w-6xl space-y-6 p-6">
			{/* Header */}
			<div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
				<div>
					<div className="flex items-center gap-2">
						<Building2 className="h-6 w-6 text-primary" />
						<h1 className="text-2xl font-bold tracking-tight">
							E*TRADE Stock Plan &amp; Schedule FA Connector
						</h1>
					</div>
					<p className="text-sm text-muted-foreground">
						Sync MNC RSU / ESPP holdings from E*TRADE (Morgan Stanley at Work),
						audit W-8BEN DTAA status, and generate Indian ITR Schedule FA (Table
						A3) &amp; Form 67 reports.
					</p>
				</div>
				<div className="flex flex-wrap gap-2">
					<Badge variant="outline">New US LRS Accounts: Alpaca</Badge>
					<Badge variant="secondary">RSU / Tax Sync: E*TRADE</Badge>
				</div>
			</div>

			{/* Active Connector Channels Bar */}
			{capabilitiesRes?.data?.channels && (
				<div className="grid grid-cols-1 gap-3 md:grid-cols-3">
					{Object.entries(capabilitiesRes.data.channels).map(([key, ch]) => (
						<Card key={key} className="border-muted">
							<CardContent className="flex items-start justify-between p-4">
								<div className="space-y-1">
									<div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
										{key.replace(/_/g, " ")}
									</div>
									<p className="text-xs text-muted-foreground">{ch.note}</p>
								</div>
								<Badge variant={ch.enabled ? "default" : "secondary"}>
									{ch.enabled ? "Active" : "Standby"}
								</Badge>
							</CardContent>
						</Card>
					))}
				</div>
			)}

			{/* Main 4-Step Wizard */}
			<Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
				<TabsList className="grid w-full grid-cols-2 md:grid-cols-5">
					<TabsTrigger value="connect" className="gap-1.5">
						<Link2 className="h-4 w-4" /> 1. Connect &amp; W-8BEN
					</TabsTrigger>
					<TabsTrigger value="import" className="gap-1.5">
						<Upload className="h-4 w-4" /> 2. Import CSV
					</TabsTrigger>
					<TabsTrigger value="schedule-fa" className="gap-1.5">
						<FileSpreadsheet className="h-4 w-4" /> 3. Schedule FA
					</TabsTrigger>
					<TabsTrigger value="advisory" className="gap-1.5">
						<Scale className="h-4 w-4" /> 4. Advisory
					</TabsTrigger>
					<TabsTrigger value="acats" className="gap-1.5">
						<Building2 className="h-4 w-4" /> 5. Migrate (ACATS)
					</TabsTrigger>
				</TabsList>

				{/* TAB 1: CONNECT ACCOUNT */}
				<TabsContent value="connect" className="space-y-4">
					<Card className="border-primary/25 bg-primary/[0.02]">
						<CardHeader>
							<div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
								<div>
									<CardTitle className="text-base">
										Live Brokerage Sync via SnapTrade (Read-Only OAuth)
									</CardTitle>
									<CardDescription>
										Connect E*TRADE Retail, Interactive Brokers, Charles Schwab,
										Fidelity, or Zerodha in seconds. (For corporate E*TRADE RSU
										Stock Plans, use Tab 2 CSV Import below.)
									</CardDescription>
								</div>
								<Badge variant="default">SnapTrade Active</Badge>
							</div>
						</CardHeader>
						<CardContent className="flex flex-wrap items-center gap-3">
							<Select
								value={snaptradeBroker}
								onValueChange={setSnaptradeBroker}
							>
								<SelectTrigger className="w-56">
									<SelectValue placeholder="Select Brokerage" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="ETRADE">E*TRADE (Morgan Stanley)</SelectItem>
									<SelectItem value="INTERACTIVE-BROKERS">Interactive Brokers</SelectItem>
									<SelectItem value="SCHWAB">Charles Schwab</SelectItem>
									<SelectItem value="FIDELITY">Fidelity</SelectItem>
									<SelectItem value="ROBINHOOD">Robinhood</SelectItem>
									<SelectItem value="VANGUARD">Vanguard</SelectItem>
									<SelectItem value="ZERODHA">Zerodha (India)</SelectItem>
								</SelectContent>
							</Select>
							<Button
								disabled={snaptradeConnectMutation.isPending}
								onClick={() => snaptradeConnectMutation.mutate()}
							>
								<Link2 className="mr-2 h-4 w-4" />
								{snaptradeConnectMutation.isPending
									? "Opening Portal..."
									: "Open SnapTrade Connection Portal"}
							</Button>
							<Button
								variant="outline"
								disabled={snaptradeSyncMutation.isPending}
								onClick={() => snaptradeSyncMutation.mutate()}
							>
								<RefreshCw
									className={`mr-2 h-4 w-4 ${
										snaptradeSyncMutation.isPending ? "animate-spin" : ""
									}`}
								/>
								{snaptradeSyncMutation.isPending
									? "Syncing..."
									: "Sync Live Holdings"}
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={snaptradeDisconnectMutation.isPending}
								onClick={() => snaptradeDisconnectMutation.mutate()}
							>
								Disconnect
							</Button>
						</CardContent>
					</Card>

					<div className="grid grid-cols-1 gap-6 md:grid-cols-2">
						<Card>
							<CardHeader>
								<CardTitle>Link E*TRADE Stock Plan Account</CardTitle>
								<CardDescription>
									Account numbers are masked immediately (****1234) per FintekPro
									security policy.
								</CardDescription>
							</CardHeader>
							<CardContent className="space-y-4">
								<div className="space-y-1.5">
									<Label htmlFor="acct-num">E*TRADE Account Number</Label>
									<Input
										id="acct-num"
										placeholder="e.g. 1234-5678"
										value={accountNumber}
										onChange={(e) => setAccountNumber(e.target.value)}
									/>
								</div>
								<div className="grid grid-cols-2 gap-3">
									<div className="space-y-1.5">
										<Label htmlFor="emp-name">Employer Name</Label>
										<Input
											id="emp-name"
											placeholder="e.g. Microsoft Corp"
											value={employerName}
											onChange={(e) => setEmployerName(e.target.value)}
										/>
									</div>
									<div className="space-y-1.5">
										<Label htmlFor="emp-ticker">US Ticker</Label>
										<Input
											id="emp-ticker"
											placeholder="e.g. MSFT"
											value={employerTicker}
											onChange={(e) =>
												setEmployerTicker(e.target.value.toUpperCase())
											}
										/>
									</div>
								</div>
								<div className="space-y-1.5">
									<Label htmlFor="w8ben-date">
										Form W-8BEN Last Signed Date (Optional)
									</Label>
									<Input
										id="w8ben-date"
										type="date"
										value={w8benSubmittedAt}
										onChange={(e) => setW8benSubmittedAt(e.target.value)}
									/>
								</div>
								<Button
									className="w-full"
									disabled={
										accountNumber.trim().length < 4 ||
										linkAccountMutation.isPending
									}
									onClick={() => linkAccountMutation.mutate()}
								>
									{linkAccountMutation.isPending
										? "Linking..."
										: "Link Stock Plan Account"}
								</Button>
							</CardContent>
						</Card>

						<Card>
							<CardHeader>
								<CardTitle>Linked E*TRADE Accounts ({accounts.length})</CardTitle>
								<CardDescription>
									Select an account to import RSU lots or generate Schedule FA.
								</CardDescription>
							</CardHeader>
							<CardContent className="space-y-3">
								{loadingAccounts ? (
									<p className="text-sm text-muted-foreground">
										Loading linked accounts...
									</p>
								) : accounts.length === 0 ? (
									<p className="text-sm text-muted-foreground">
										No E*TRADE accounts linked yet. Link your Stock Plan account
										on the left to begin.
									</p>
								) : (
									accounts.map((acct) => (
										<button
											type="button"
											key={acct.id}
											onClick={() => setSelectedAccountId(acct.id)}
											className={`w-full cursor-pointer rounded-lg border p-3 text-left transition-colors ${
												effectiveAccountId === acct.id
													? "border-primary bg-primary/5"
													: "hover:bg-muted/50"
											}`}
										>
											<div className="flex items-center justify-between">
												<div className="font-medium">
													{acct.employerName || acct.accountName}{" "}
													<span className="text-xs text-muted-foreground">
														({acct.accountNumberMasked})
													</span>
												</div>
												<Badge
													variant={
														acct.w8benStatus === "VALID"
															? "default"
															: "destructive"
													}
												>
													W-8BEN: {acct.w8benStatus || "UNKNOWN"}
												</Badge>
											</div>
											<div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
												<span>
													Ticker: {acct.employerTicker || "Multi"} • Mode:{" "}
													{acct.connectionMode}
												</span>
												<span>
													DTAA Dividend Cap: {acct.dtaaDividendWithholdingPct || "25"}%
												</span>
											</div>
										</button>
									))
								)}
							</CardContent>
						</Card>
					</div>
				</TabsContent>

				{/* TAB 2: CSV STATEMENT IMPORT */}
				<TabsContent value="import" className="space-y-4">
					<Card>
						<CardHeader>
							<div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
								<div>
									<CardTitle>
										Import E*TRADE Benefit History / Gain &amp; Loss CSV
									</CardTitle>
									<CardDescription>
										Upload or paste CSV exported from E*TRADE Stock Plan Portal.
										Duplicate lots are safely ignored via SHA-256 idempotency keys.
									</CardDescription>
								</div>
								<div className="flex flex-wrap gap-2">
									<Button
										variant="outline"
										size="sm"
										onClick={() => {
											setCsvText(SAMPLE_ETRADE_CSV);
											setCsvPreview(null);
										}}
									>
										Sample E*TRADE RSU CSV
									</Button>
									<Button
										variant="outline"
										size="sm"
										onClick={() => {
											setCsvText(SAMPLE_INDMONEY_CSV);
											setCsvPreview(null);
										}}
									>
										Sample INDmoney US CSV
									</Button>
								</div>
							</div>
						</CardHeader>
						<CardContent className="space-y-4">
							<div className="flex flex-wrap items-center gap-3">
								<Input
									type="file"
									accept=".csv,text/csv"
									onChange={handleFileUpload}
									className="max-w-xs"
								/>
								<Button
									variant="secondary"
									disabled={!csvText.trim() || parseCsvMutation.isPending}
									onClick={() => parseCsvMutation.mutate(true)}
								>
									Preview CSV (Dry Run)
								</Button>
								<Button
									disabled={
										!csvText.trim() ||
										!effectiveAccountId ||
										parseCsvMutation.isPending
									}
									onClick={() => parseCsvMutation.mutate(false)}
								>
									{parseCsvMutation.isPending ? (
										<RefreshCw className="mr-2 h-4 w-4 animate-spin" />
									) : (
										<Upload className="mr-2 h-4 w-4" />
									)}
									Import Lots Idempotently
								</Button>
							</div>

							<Textarea
								rows={6}
								placeholder="Paste E*TRADE Benefit History or Gain & Loss CSV here..."
								value={csvText}
								onChange={(e) => setCsvText(e.target.value)}
								className="font-mono text-xs"
							/>

							{csvPreview && (
								<div className="space-y-3 rounded-lg border p-4">
									<div className="flex flex-wrap items-center gap-2">
										<Badge>Format: {csvPreview.detectedFormat}</Badge>
										<Badge variant="outline">
											Valid Lots: {csvPreview.validLotsCount}
										</Badge>
										<Badge variant="secondary">
											Skipped Rows: {csvPreview.skippedRowsCount}
										</Badge>
										{!csvPreview.dryRun && (
											<Badge variant="default">
												Saved: {csvPreview.imported} (Duplicates Skipped:{" "}
												{csvPreview.skippedDuplicates})
											</Badge>
										)}
									</div>

									{csvPreview.warnings.length > 0 && (
										<Alert variant="destructive">
											<AlertTriangle className="h-4 w-4" />
											<AlertTitle>Row Warnings</AlertTitle>
											<AlertDescription>
												<ul className="list-disc pl-4 text-xs">
													{csvPreview.warnings.map((w, idx) => (
														<li key={idx}>
															Row {w.rowNumber}: {w.reason}
														</li>
													))}
												</ul>
											</AlertDescription>
										</Alert>
									)}

									{csvPreview.lots.length > 0 && (
										<div className="overflow-x-auto">
											<table className="w-full text-left text-xs">
												<thead>
													<tr className="border-b text-muted-foreground">
														<th className="py-2 pr-3">Symbol</th>
														<th className="py-2 pr-3">Type</th>
														<th className="py-2 pr-3">Vest / Acq Date</th>
														<th className="py-2 pr-3">Qty</th>
														<th className="py-2 pr-3">FMV Cost (USD)</th>
														<th className="py-2 pr-3">Dividends (USD)</th>
														<th className="py-2">US Tax (USD)</th>
													</tr>
												</thead>
												<tbody>
													{csvPreview.lots.map((lot, idx) => (
														<tr key={idx} className="border-b last:border-0">
															<td className="py-2 pr-3 font-medium">
																{lot.symbol}
															</td>
															<td className="py-2 pr-3">{lot.grantType}</td>
															<td className="py-2 pr-3">
																{lot.acquisitionDate}
															</td>
															<td className="py-2 pr-3">{lot.quantity}</td>
															<td className="py-2 pr-3">
																${lot.costBasisPerShareUsd.toFixed(2)}
															</td>
															<td className="py-2 pr-3">
																${(lot.dividendsReceivedUsd || 0).toFixed(2)}
															</td>
															<td className="py-2">
																${(lot.usTaxWithheldUsd || 0).toFixed(2)}
															</td>
														</tr>
													))}
												</tbody>
											</table>
										</div>
									)}
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				{/* TAB 3: SCHEDULE FA & FORM 67 */}
				<TabsContent value="schedule-fa" className="space-y-4">
					<Card>
						<CardHeader>
							<CardTitle>
								Indian ITR Schedule FA (Table A3) &amp; Form 67 Generator
							</CardTitle>
							<CardDescription>
								Schedule FA follows the Foreign Calendar Year (Jan 1 – Dec 31)
								converted at SBI TT Buying Rate under Rule 115.
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-4">
							<div className="flex flex-wrap items-end gap-4">
								<div className="space-y-1.5">
									<Label htmlFor="cy">Calendar Year</Label>
									<Input
										id="cy"
										type="number"
										className="w-32"
										value={calendarYear}
										onChange={(e) => setCalendarYear(Number(e.target.value))}
									/>
								</div>
								<div className="space-y-1.5">
									<Label htmlFor="fx">Default SBI TT Rate (INR/USD)</Label>
									<Input
										id="fx"
										type="number"
										step="0.05"
										className="w-40"
										value={sbiTtRate}
										onChange={(e) => setSbiTtRate(Number(e.target.value))}
									/>
								</div>
								<Button
									disabled={scheduleFaMutation.isPending}
									onClick={() => scheduleFaMutation.mutate()}
								>
									<Calculator className="mr-2 h-4 w-4" />
									{scheduleFaMutation.isPending
										? "Computing..."
										: "Generate Schedule FA Report"}
								</Button>
								{scheduleFaReport && (
									<Button variant="outline" onClick={exportScheduleFaCsv}>
										<Download className="mr-2 h-4 w-4" /> Export ITR CSV
									</Button>
								)}
							</div>

							{scheduleFaReport && (
								<div className="space-y-4 pt-2">
									<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
										<Card>
											<CardContent className="p-4">
												<div className="text-xs text-muted-foreground">
													Initial Value (INR)
												</div>
												<div className="text-lg font-bold">
													{formatInr(
														scheduleFaReport.summary.totalInitialValueInr,
													)}
												</div>
											</CardContent>
										</Card>
										<Card>
											<CardContent className="p-4">
												<div className="text-xs text-muted-foreground">
													Peak Value CY {scheduleFaReport.calendarYear}
												</div>
												<div className="text-lg font-bold">
													{formatInr(scheduleFaReport.summary.totalPeakValueInr)}
												</div>
											</CardContent>
										</Card>
										<Card>
											<CardContent className="p-4">
												<div className="text-xs text-muted-foreground">
													Closing Value (Dec 31)
												</div>
												<div className="text-lg font-bold">
													{formatInr(
														scheduleFaReport.summary.totalClosingValueInr,
													)}
												</div>
											</CardContent>
										</Card>
										<Card>
											<CardContent className="p-4">
												<div className="text-xs text-muted-foreground">
													Eligible Form 67 Credit
												</div>
												<div className="text-lg font-bold text-emerald-600">
													{formatInr(
														scheduleFaReport.summary.eligibleForm67CreditInr,
													)}
												</div>
											</CardContent>
										</Card>
									</div>

									{scheduleFaReport.usEstateTaxAudit && (
										<Alert
											variant={
												scheduleFaReport.usEstateTaxAudit.isExposed
													? "destructive"
													: "default"
											}
										>
											<ShieldAlert className="h-4 w-4" />
											<AlertTitle className="flex items-center gap-2 text-sm">
												US Federal Estate Tax Check ($60,000 NRA Threshold)
												<Badge
													variant={
														scheduleFaReport.usEstateTaxAudit.isExposed
															? "destructive"
															: "secondary"
													}
												>
													{scheduleFaReport.usEstateTaxAudit.riskLevel} RISK
												</Badge>
											</AlertTitle>
											<AlertDescription className="text-xs">
												{scheduleFaReport.usEstateTaxAudit.advisoryNote}
											</AlertDescription>
										</Alert>
									)}

									{scheduleFaReport.complianceAlerts.map((alertText, idx) => (
										<Alert key={idx}>
											<ShieldAlert className="h-4 w-4" />
											<AlertDescription className="text-xs">
												{alertText}
											</AlertDescription>
										</Alert>
									))}

									<div className="overflow-x-auto rounded-md border">
										<table className="w-full text-left text-xs">
											<thead className="bg-muted/50">
												<tr>
													<th className="p-2.5">Entity / Ticker</th>
													<th className="p-2.5">Acquired</th>
													<th className="p-2.5">Qty</th>
													<th className="p-2.5">Initial (INR)</th>
													<th className="p-2.5">Peak (INR)</th>
													<th className="p-2.5">Closing (INR)</th>
													<th className="p-2.5">Form 67 Credit</th>
												</tr>
											</thead>
											<tbody>
												{scheduleFaReport.tableA3Rows.map((row) => (
													<tr key={row.lotId} className="border-t">
														<td className="p-2.5 font-medium">
															{row.entityName} ({row.symbol})
															<div className="text-[11px] text-muted-foreground">
																{row.grantType}
															</div>
														</td>
														<td className="p-2.5">
															{row.dateOfAcquiringInterest}
														</td>
														<td className="p-2.5">{row.quantity}</td>
														<td className="p-2.5">
															{formatInr(row.initialValueInr)}
														</td>
														<td className="p-2.5">
															{formatInr(row.peakValueInr)}
														</td>
														<td className="p-2.5">
															{formatInr(row.closingValueInr)}
														</td>
														<td className="p-2.5">
															{formatInr(row.eligibleDtaaCreditInr)}
														</td>
													</tr>
												))}
											</tbody>
										</table>
									</div>

									<p className="text-[11px] text-muted-foreground">
										Engine: {scheduleFaReport.engine_version} • Calculated:{" "}
										{scheduleFaReport.calculation_timestamp} • AY{" "}
										{scheduleFaReport.assessmentYear}
									</p>
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				{/* TAB 4: FASP-AI CONCENTRATION RISK ADVISORY */}
				<TabsContent value="advisory" className="space-y-4">
					<Card>
						<CardHeader>
							<CardTitle>
								Employer Equity Concentration Risk (FASP-AI v1.0 Decision Support)
							</CardTitle>
							<CardDescription>
								Non-autonomous risk diagnostic. FintekPro never places trades on
								E*TRADE automatically; all actions require client confirmation
								and SEBI RIA / CA review.
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-4">
							<div className="grid grid-cols-1 gap-4 md:grid-cols-4">
								<div className="space-y-1.5">
									<Label>Risk Profile</Label>
									<Select
										value={riskProfile}
										onValueChange={(v) =>
											setRiskProfile(
												v as "conservative" | "moderate" | "aggressive",
											)
										}
									>
										<SelectTrigger>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="conservative">Conservative (10% cap)</SelectItem>
											<SelectItem value="moderate">Moderate (15% cap)</SelectItem>
											<SelectItem value="aggressive">Aggressive (25% cap)</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1.5">
									<Label>Investment Horizon</Label>
									<Select
										value={investmentHorizon}
										onValueChange={(v) =>
											setInvestmentHorizon(
												v as "short_term" | "medium_term" | "long_term",
											)
										}
									>
										<SelectTrigger>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="short_term">Short Term</SelectItem>
											<SelectItem value="medium_term">Medium Term</SelectItem>
											<SelectItem value="long_term">Long Term</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1.5">
									<Label>Client Segment</Label>
									<Select
										value={userSegment}
										onValueChange={(v) =>
											setUserSegment(v as "retail" | "hni" | "uhni" | "nri")
										}
									>
										<SelectTrigger>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="retail">Retail</SelectItem>
											<SelectItem value="hni">HNI</SelectItem>
											<SelectItem value="uhni">UHNI</SelectItem>
											<SelectItem value="nri">NRI</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1.5">
									<Label htmlFor="networth">Total Liquid Net Worth (INR)</Label>
									<Input
										id="networth"
										type="number"
										value={totalLiquidNetWorthInr}
										onChange={(e) =>
											setTotalLiquidNetWorthInr(Number(e.target.value))
										}
									/>
								</div>
							</div>

							<Button
								disabled={concentrationMutation.isPending}
								onClick={() => concentrationMutation.mutate()}
							>
								{concentrationMutation.isPending
									? "Evaluating..."
									: "Run Concentration Diagnostic"}
							</Button>

							{advisoryResult && (
								<div className="space-y-3 rounded-lg border p-4">
									<div className="flex flex-wrap items-center justify-between gap-2">
										<div className="flex items-center gap-2">
											{advisoryResult.human_advisor_review_recommended ? (
												<AlertTriangle className="h-5 w-5 text-amber-500" />
											) : (
												<CheckCircle2 className="h-5 w-5 text-emerald-600" />
											)}
											<span className="font-semibold">
												Employer Equity Concentration:{" "}
												{advisoryResult.inputs_used.concentrationPct}% (Policy
												Limit: {advisoryResult.inputs_used.policyThresholdPct}%)
											</span>
										</div>
										<Badge variant="outline">
											Confidence: {(advisoryResult.confidence_score * 100).toFixed(0)}%
										</Badge>
									</div>

									<p className="text-sm leading-relaxed">
										{advisoryResult.recommendation}
									</p>

									<div className="space-y-1 rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
										<p>
											<strong>Advisory Disclosure:</strong>{" "}
											{advisoryResult.disclaimers.advisory_nature}
										</p>
										<p>
											<strong>Market Volatility:</strong>{" "}
											{advisoryResult.disclaimers.market_volatility}
										</p>
										<p>
											<strong>Tax &amp; Regulatory:</strong>{" "}
											{advisoryResult.disclaimers.tax_and_regulatory}
										</p>
									</div>
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				{/* TAB 5: INBOUND ACATS MIGRATION (INDmoney / Vested / IBKR -> FintekPro Alpaca) */}
				<TabsContent value="acats" className="space-y-4">
					<Card>
						<CardHeader>
							<CardTitle>
								Migrate US Stocks to FintekPro–Alpaca (Tax-Free ACATS Transfer)
							</CardTitle>
							<CardDescription>
								Move whole US shares in-kind from INDmoney (Alpaca / DriveWealth),
								Vested, E*TRADE, IBKR, or Schwab without selling — zero capital
								gains tax in India or the US. Inbound ACATS to FintekPro is free.
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-4">
							<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
								<div className="space-y-1.5">
									<Label>Source Brokerage (Contra Broker)</Label>
									<Select
										value={acatsBrokerId}
										onValueChange={setAcatsBrokerId}
									>
										<SelectTrigger>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{acatsBrokers.map((b) => (
												<SelectItem key={b.id} value={b.id}>
													{b.name} (DTC #{b.dtcNumber})
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1.5">
									<Label htmlFor="contra-acct">
										Source Broker Account Number (from official US statement)
									</Label>
									<Input
										id="contra-acct"
										placeholder="e.g. 901234567 (from monthly statement)"
										value={contraAccountNumber}
										onChange={(e) => setContraAccountNumber(e.target.value)}
									/>
								</div>
							</div>

							{selectedAcatsBroker && (
								<Alert>
									<ShieldAlert className="h-4 w-4" />
									<AlertTitle className="text-sm">
										{selectedAcatsBroker.clearingFirm} • DTC #
										{selectedAcatsBroker.dtcNumber} • Est. Outbound Fee:{" "}
										{selectedAcatsBroker.estimatedOutboundFeeUsd}
									</AlertTitle>
									<AlertDescription className="text-xs">
										{selectedAcatsBroker.notes}
									</AlertDescription>
								</Alert>
							)}

							<div className="space-y-2 rounded-md border p-3 text-xs">
								<label className="flex items-start gap-2 cursor-pointer">
									<input
										type="checkbox"
										checked={ackWholeShares}
										onChange={(e) => setAckWholeShares(e.target.checked)}
										className="mt-0.5"
									/>
									<span>
										I confirm fractional shares have been liquidated at my source
										broker (ACATS moves whole integer shares only) and my account
										name matches FintekPro–Alpaca exactly.
									</span>
								</label>
								<label className="flex items-start gap-2 cursor-pointer">
									<input
										type="checkbox"
										checked={ackFeeBuffer}
										onChange={(e) => setAckFeeBuffer(e.target.checked)}
										className="mt-0.5"
									/>
									<span>
										I confirm sufficient USD cash buffer ($25–$100) is available
										in my source brokerage wallet to cover any outbound ACATS /
										cross-correspondent transfer fee.
									</span>
								</label>
							</div>

							<Button
								disabled={
									contraAccountNumber.trim().length < 4 ||
									!ackWholeShares ||
									!ackFeeBuffer ||
									acatsTransferMutation.isPending
								}
								onClick={() => acatsTransferMutation.mutate()}
							>
								{acatsTransferMutation.isPending
									? "Submitting ACATS..."
									: "Initiate In-Kind Inbound ACATS Transfer"}
							</Button>
						</CardContent>
					</Card>
				</TabsContent>
			</Tabs>
		</div>
	);
}
