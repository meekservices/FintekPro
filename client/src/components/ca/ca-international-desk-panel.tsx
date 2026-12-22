import { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
	Globe,
	Download,
	Scale,
	AlertTriangle,
	Calculator,
	Building2,
	ShieldAlert,
	ExternalLink,
	Search,
} from "lucide-react";

interface TreatyRow {
	isoCode: string;
	itdCountryCode: string;
	countryName: string;
	defaultCurrency: string;
	mliCoveredTaxAgreement: boolean;
	dividendRatePercent: number;
	interestRatePercent: number;
	royaltyRatePercent: number;
	ftsRatePercent: number;
	dividendArticle: string;
	reliefArticle: string;
	notes: string;
}

export function CAInternationalDeskPanel() {
	const { toast } = useToast();
	const [, navigate] = useLocation();
	const [subTab, setSubTab] = useState("residency_dtaa");
	const [treatySearch, setTreatySearch] = useState("");

	// 1. Residency State
	const [resForm, setResForm] = useState({
		taxYear: 2026,
		daysInIndiaCurrentFY: 190,
		daysInIndiaPreceding4Years: 750,
		isIndianCitizenOrPIO: true,
		indianSourceIncomeInr: 2500000,
		isLiableToTaxInOtherCountry: true,
		isUsCitizen: false,
		isUsGreenCardHolder: false,
		daysInUsCurrentYear: 130,
		daysInUsYearMinus1: 120,
		daysInUsYearMinus2: 120,
	});
	const [resResult, setResResult] = useState<any>(null);

	// 2. Schedule FA Full (A1–G) State
	const [faForm, setFaForm] = useState({
		calendarYear: 2025,
		sbiTtBuyingRate: 86.5,
		indianTaxSlabRatePercent: 30,
		countryIsoCode: "US",
		symbol: "AAPL",
		companyName: "Apple Inc.",
		initialCostUsd: 10000,
		peakValueUsd: 18000,
		closingValueUsd: 16500,
		grossDividendsUsd: 400,
		usWithholdingTaxUsd: 100,
		acquisitionFxRate: 83.2,
		peakFxRate: 85.4,
		closingFxRate: 86.5,
		dividendFxRate: 84.9,
		bankName: "Citibank NA",
		bankCountryIso: "SG",
		bankPeakFc: 12000,
		bankClosingFc: 8000,
		bankInterestFc: 200,
	});
	const [faResult, setFaResult] = useState<any>(null);

	// 3. FBAR/FATCA & PFIC State
	const [fbarForm, setFbarForm] = useState({
		filingStatus: "SINGLE_DOMESTIC",
		maxAggregateBalanceUsd: 18000,
		yearEndBalanceUsd: 15000,
		hasForeignBankAccount: true,
		hasIndianMutualFunds: true,
	});
	const [fbarResult, setFbarResult] = useState<any>(null);

	// 4. Transfer Pricing & Pillar Two State
	const [tpForm, setTpForm] = useState({
		financialYear: "2025-26",
		consolidatedGroupRevenueInrCr: 8500,
		consolidatedGroupRevenueEurM: 920,
		yearsMeetingEur750mInLast4: 3,
		internationalRelatedPartyTxnInrCr: 120,
		intangibleRelatedPartyTxnInrCr: 15,
		specifiedDomesticTxnInrCr: 5,
		lowTaxCountry: "UAE",
		lowTaxEtr: 9,
		lowTaxIncomeEurM: 12,
	});
	const [tpResult, setTpResult] = useState<any>(null);

	// 5. Rule 11UA Valuation State
	const [valForm, setValForm] = useState({
		unlistedCompanyName: "Example Tech Pvt Ltd",
		valuationDate: new Date().toISOString().split("T")[0],
		bookValueOfAssets: 50000000,
		bookValueOfLiabilities: 12000000,
		paidUpEquityCapital: 1000000,
		faceValueOfShare: 10,
		sharesToBeValued: 5000,
	});
	const [valResult, setValResult] = useState<any>(null);

	const { data: treatyRes } = useQuery<{
		success: boolean;
		data: {
			treaties: TreatyRow[];
			crsJurisdictions: string[];
			usIndiciaTypes: string[];
		};
	}>({
		queryKey: ["/api/ca/international/treaties"],
	});

	const treaties = (treatyRes?.data?.treaties || []).filter((t) => {
		const q = treatySearch.trim().toLowerCase();
		if (!q) return true;
		return (
			t.countryName.toLowerCase().includes(q) ||
			t.isoCode.toLowerCase().includes(q) ||
			t.defaultCurrency.toLowerCase().includes(q)
		);
	});
	const crsJurisdictions = treatyRes?.data?.crsJurisdictions || [];

	const residencyMutation = useMutation({
		mutationFn: () =>
			apiRequest("/api/ca/international/residency", {
				method: "POST",
				body: JSON.stringify(resForm),
			}),
		onSuccess: (res: any) => setResResult(res.data),
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const faMutation = useMutation({
		mutationFn: () =>
			apiRequest("/api/ca/international/schedule-fa/full", {
				method: "POST",
				body: JSON.stringify({
					calendarYear: faForm.calendarYear,
					sbiTtBuyingRate: faForm.sbiTtBuyingRate,
					indianTaxSlabRatePercent: faForm.indianTaxSlabRatePercent,
					holdings: [
						{
							symbol: faForm.symbol,
							companyName: faForm.companyName,
							countryIsoCode: faForm.countryIsoCode,
							initialCostUsd: faForm.initialCostUsd,
							peakValueUsd: faForm.peakValueUsd,
							closingValueUsd: faForm.closingValueUsd,
							grossDividendsUsd: faForm.grossDividendsUsd,
							usWithholdingTaxUsd: faForm.usWithholdingTaxUsd,
							acquisitionFxRate: faForm.acquisitionFxRate,
							peakFxRate: faForm.peakFxRate,
							closingFxRate: faForm.closingFxRate,
							dividendFxRate: faForm.dividendFxRate,
						},
					],
					tableA1Accounts: faForm.bankName
						? [
								{
									countryIsoCode: faForm.bankCountryIso,
									bankName: faForm.bankName,
									accountNumber: "ACCT-EXT-001",
									peakBalanceFc: faForm.bankPeakFc,
									closingBalanceFc: faForm.bankClosingFc,
									grossInterestFc: faForm.bankInterestFc,
								},
							]
						: [],
				}),
			}),
		onSuccess: (res: any) => {
			setFaResult(res.data);
			toast({ title: "Schedule FA (A1–G) Generated" });
		},
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const fbarMutation = useMutation({
		mutationFn: () =>
			apiRequest("/api/ca/international/fbar-fatca", {
				method: "POST",
				body: JSON.stringify({
					filingStatus: fbarForm.filingStatus,
					aggregatePeakBalanceUsd: fbarForm.maxAggregateBalanceUsd,
					yearEndBalanceUsd: fbarForm.yearEndBalanceUsd,
					accounts: fbarForm.hasForeignBankAccount
						? [
								{
									institutionName: "Indian Bank Account",
									accountType: "BANK_DEPOSIT",
									peakBalanceUsd: fbarForm.maxAggregateBalanceUsd,
									yearEndBalanceUsd: fbarForm.yearEndBalanceUsd,
									isPfic: false,
								},
							]
						: [],
				}),
			}),
		onSuccess: (res: any) => setFbarResult(res.data),
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const tpMutation = useMutation({
		mutationFn: () =>
			apiRequest("/api/ca/international/tp-beps-pillar2", {
				method: "POST",
				body: JSON.stringify({
					financialYear: tpForm.financialYear,
					consolidatedGroupRevenueInrCr: tpForm.consolidatedGroupRevenueInrCr,
					consolidatedGroupRevenueEurM: tpForm.consolidatedGroupRevenueEurM,
					yearsMeetingEur750mInLast4: tpForm.yearsMeetingEur750mInLast4,
					internationalRelatedPartyTxnInrCr:
						tpForm.internationalRelatedPartyTxnInrCr,
					intangibleRelatedPartyTxnInrCr: tpForm.intangibleRelatedPartyTxnInrCr,
					specifiedDomesticTxnInrCr: tpForm.specifiedDomesticTxnInrCr,
					jurisdictionEffectiveTaxRates: [
						{
							country: tpForm.lowTaxCountry,
							etrPercent: tpForm.lowTaxEtr,
							globeIncomeEurM: tpForm.lowTaxIncomeEurM,
						},
					],
				}),
			}),
		onSuccess: (res: any) => setTpResult(res.data),
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const valMutation = useMutation({
		mutationFn: () =>
			apiRequest("/api/ca/international/tax-law/valuation-11ua", {
				method: "POST",
				body: JSON.stringify(valForm),
			}),
		onSuccess: (res: any) => setValResult(res.data),
		onError: (e: Error) =>
			toast({ title: "Error", description: e.message, variant: "destructive" }),
	});

	const downloadFaJson = () => {
		if (!faResult?.itdScheduleFaJson) return;
		const blob = new Blob(
			[JSON.stringify(faResult.itdScheduleFaJson, null, 2)],
			{ type: "application/json" },
		);
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `scheduleFA_AY${faResult.assessmentYear}.json`;
		a.click();
		URL.revokeObjectURL(url);
	};

	return (
		<div className="space-y-6">
			<Card>
				<CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-3">
					<div>
						<div className="flex items-center gap-2">
							<Globe className="h-5 w-5 text-blue-600" />
							<CardTitle className="text-lg">
								International &amp; Cross-Border Institutional Tax Desk
							</CardTitle>
						</div>
						<CardDescription>
							Dual-jurisdiction residency, 15-country DTAA/MLI matrix, multi-country
							Schedule FA (Tables A1–G) with Rule 115 FX rates, FBAR/FATCA/CRS,
							Transfer Pricing / BEPS Pillar Two &amp; Rule 11UA valuation.
						</CardDescription>
					</div>
					<Button
						variant="outline"
						size="sm"
						className="gap-1.5"
						onClick={() => navigate("/tax/law-hub")}
					>
						<ExternalLink className="h-3.5 w-3.5" /> Full Tax Law Hub
					</Button>
				</CardHeader>
			</Card>

			<Tabs value={subTab} onValueChange={setSubTab}>
				<TabsList className="grid grid-cols-2 sm:grid-cols-5 w-full h-auto gap-1">
					<TabsTrigger value="residency_dtaa" className="text-xs gap-1">
						<Globe className="h-3.5 w-3.5" /> Residency &amp; DTAA
					</TabsTrigger>
					<TabsTrigger value="schedule_fa" className="text-xs gap-1">
						<Download className="h-3.5 w-3.5" /> Schedule FA (A1–G)
					</TabsTrigger>
					<TabsTrigger value="fbar_fatca" className="text-xs gap-1">
						<ShieldAlert className="h-3.5 w-3.5" /> FBAR / FATCA / CRS
					</TabsTrigger>
					<TabsTrigger value="tp_beps" className="text-xs gap-1">
						<Building2 className="h-3.5 w-3.5" /> TP &amp; Pillar Two
					</TabsTrigger>
					<TabsTrigger value="tax_law" className="text-xs gap-1">
						<Scale className="h-3.5 w-3.5" /> Rule 11UA / Law
					</TabsTrigger>
				</TabsList>

				{/* 1. RESIDENCY & DTAA MATRIX */}
				<TabsContent value="residency_dtaa" className="mt-4 space-y-4">
					<Card>
						<CardHeader className="pb-3">
							<CardTitle className="text-base">
								Dual-Jurisdiction Tax Residency Classifier (India § 6 &amp; US § 7701(b))
							</CardTitle>
						</CardHeader>
						<CardContent className="space-y-4 text-xs">
							<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
								<div>
									<Label>Days in India (FY)</Label>
									<Input
										type="number"
										value={resForm.daysInIndiaCurrentFY}
										onChange={(e) =>
											setResForm({ ...resForm, daysInIndiaCurrentFY: Number(e.target.value) })
										}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>India Days (Prev 4 FY)</Label>
									<Input
										type="number"
										value={resForm.daysInIndiaPreceding4Years}
										onChange={(e) =>
											setResForm({ ...resForm, daysInIndiaPreceding4Years: Number(e.target.value) })
										}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Days in US (Current Yr)</Label>
									<Input
										type="number"
										value={resForm.daysInUsCurrentYear}
										onChange={(e) =>
											setResForm({ ...resForm, daysInUsCurrentYear: Number(e.target.value) })
										}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Days in US (Yr-1 / Yr-2)</Label>
									<Input
										type="number"
										value={resForm.daysInUsYearMinus1}
										onChange={(e) =>
											setResForm({
												...resForm,
												daysInUsYearMinus1: Number(e.target.value),
												daysInUsYearMinus2: Number(e.target.value),
											})
										}
										className="h-8 mt-1"
									/>
								</div>
							</div>
							<div className="flex flex-wrap items-center gap-4">
								<label className="flex items-center gap-2">
									<Checkbox
										checked={resForm.isUsCitizen}
										onCheckedChange={(v) => setResForm({ ...resForm, isUsCitizen: v === true })}
									/>{" "}
									US Citizen
								</label>
								<label className="flex items-center gap-2">
									<Checkbox
										checked={resForm.isUsGreenCardHolder}
										onCheckedChange={(v) =>
											setResForm({ ...resForm, isUsGreenCardHolder: v === true })
										}
									/>{" "}
									Green Card
								</label>
								<Button size="sm" onClick={() => residencyMutation.mutate()} disabled={residencyMutation.isPending}>
									Classify Dual Residency
								</Button>
							</div>
							{resResult && (
								<div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-muted/40 border">
									<div>
										<p className="text-muted-foreground">India (§ 6)</p>
										<p className="text-base font-bold">{resResult.indianResidency?.status}</p>
										<p className="text-[11px]">{resResult.indianResidency?.statutorySection}</p>
									</div>
									<div>
										<p className="text-muted-foreground">United States (IRC § 7701(b))</p>
										<p className="text-base font-bold">{resResult.usResidency?.status}</p>
										<p className="text-[11px]">
											SPT Weighted Days: {resResult.usResidency?.substantialPresenceDays}
										</p>
									</div>
								</div>
							)}
						</CardContent>
					</Card>

					<Card>
						<CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3">
							<div>
								<CardTitle className="text-base">
									Global DTAA Treaty &amp; MLI Matrix (15 Jurisdictions)
								</CardTitle>
								<CardDescription className="text-xs">
									Standard withholding rates (Dividend / Interest / Royalty / FTS) &amp; MLI status
								</CardDescription>
							</div>
							<div className="relative w-56">
								<Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
								<Input
									placeholder="Search country / currency..."
									value={treatySearch}
									onChange={(e) => setTreatySearch(e.target.value)}
									className="h-8 pl-8 text-xs"
								/>
							</div>
						</CardHeader>
						<CardContent>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Country</TableHead>
										<TableHead>ITD / ISO</TableHead>
										<TableHead className="text-right">Div %</TableHead>
										<TableHead className="text-right">Int %</TableHead>
										<TableHead className="text-right">Roy / FTS %</TableHead>
										<TableHead>MLI CTA</TableHead>
										<TableHead>Relief Art.</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{treaties.map((t) => (
										<TableRow key={t.isoCode}>
											<TableCell className="text-xs font-medium">
												{t.countryName}
												<span className="block text-[10px] text-muted-foreground">
													{t.defaultCurrency}
												</span>
											</TableCell>
											<TableCell className="font-mono text-xs">
												{t.itdCountryCode} / {t.isoCode}
											</TableCell>
											<TableCell className="text-right font-mono text-xs">
												{t.dividendRatePercent}%
											</TableCell>
											<TableCell className="text-right font-mono text-xs">
												{t.interestRatePercent}%
											</TableCell>
											<TableCell className="text-right font-mono text-xs">
												{t.royaltyRatePercent}% / {t.ftsRatePercent}%
											</TableCell>
											<TableCell>
												<Badge
													variant={t.mliCoveredTaxAgreement ? "default" : "outline"}
													className="text-[10px]"
												>
													{t.mliCoveredTaxAgreement ? "MLI" : "Non-MLI"}
												</Badge>
											</TableCell>
											<TableCell className="text-xs">{t.reliefArticle}</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						</CardContent>
					</Card>
				</TabsContent>

				{/* 2. SCHEDULE FA (A1–G) & FORM 67 */}
				<TabsContent value="schedule_fa" className="mt-4">
					<Card>
						<CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3">
							<div>
								<CardTitle className="text-base">
									Multi-Country Schedule FA (Tables A1–G) &amp; Rule 115 FX
								</CardTitle>
								<CardDescription className="text-xs">
									Generates CBDT ITR-2/ITR-3 offline utility JSON and Form 67 FTC draft
								</CardDescription>
							</div>
							{faResult && (
								<Button size="sm" variant="outline" className="gap-1.5" onClick={downloadFaJson}>
									<Download className="h-3.5 w-3.5" /> Download ITD Schedule FA JSON
								</Button>
							)}
						</CardHeader>
						<CardContent className="space-y-4 text-xs">
							<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
								<div>
									<Label>Equity Country</Label>
									<Select
										value={faForm.countryIsoCode}
										onValueChange={(v) => setFaForm({ ...faForm, countryIsoCode: v })}
									>
										<SelectTrigger className="h-8 mt-1 text-xs">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{(treatyRes?.data?.treaties || []).map((t) => (
												<SelectItem key={t.isoCode} value={t.isoCode}>
													{t.countryName} ({t.defaultCurrency})
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
								<div>
									<Label>Entity Name (A3)</Label>
									<Input
										value={faForm.companyName}
										onChange={(e) => setFaForm({ ...faForm, companyName: e.target.value })}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Peak Value (FC)</Label>
									<Input
										type="number"
										value={faForm.peakValueUsd}
										onChange={(e) => setFaForm({ ...faForm, peakValueUsd: Number(e.target.value) })}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Closing FX (Rule 115)</Label>
									<Input
										type="number"
										step="0.01"
										value={faForm.closingFxRate}
										onChange={(e) => setFaForm({ ...faForm, closingFxRate: Number(e.target.value) })}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Bank Name (Table A1)</Label>
									<Input
										value={faForm.bankName}
										onChange={(e) => setFaForm({ ...faForm, bankName: e.target.value })}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Bank Country</Label>
									<Input
										value={faForm.bankCountryIso}
										onChange={(e) =>
											setFaForm({ ...faForm, bankCountryIso: e.target.value.toUpperCase() })
										}
										className="h-8 mt-1 font-mono"
									/>
								</div>
								<div>
									<Label>Bank Peak Bal (FC)</Label>
									<Input
										type="number"
										value={faForm.bankPeakFc}
										onChange={(e) => setFaForm({ ...faForm, bankPeakFc: Number(e.target.value) })}
										className="h-8 mt-1"
									/>
								</div>
								<div className="flex items-end">
									<Button className="w-full h-8" onClick={() => faMutation.mutate()} disabled={faMutation.isPending}>
										Generate A1–G Pack
									</Button>
								</div>
							</div>

							{faResult && (
								<div className="space-y-3">
									<div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-start gap-2">
										<AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
										<span>{faResult.statutoryWarning}</span>
									</div>
									<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
										<div className="p-3 rounded border">
											<p className="text-muted-foreground">Total Peak (INR)</p>
											<p className="text-base font-bold font-mono">
												₹{faResult.summary.totalPeakValueInr.toLocaleString("en-IN")}
											</p>
										</div>
										<div className="p-3 rounded border">
											<p className="text-muted-foreground">Closing Value (INR)</p>
											<p className="text-base font-bold font-mono">
												₹{faResult.summary.totalClosingValueInr.toLocaleString("en-IN")}
											</p>
										</div>
										<div className="p-3 rounded border">
											<p className="text-muted-foreground">Foreign Income (INR)</p>
											<p className="text-base font-bold font-mono">
												₹{faResult.summary.totalForeignIncomeInr.toLocaleString("en-IN")}
											</p>
										</div>
										<div className="p-3 rounded border">
											<p className="text-muted-foreground">Form 67 Eligible FTC</p>
											<p className="text-base font-bold font-mono text-emerald-600">
												₹{faResult.form67Draft.eligibleForeignTaxCreditInr.toLocaleString("en-IN")}
											</p>
										</div>
									</div>
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				{/* 3. FBAR / FATCA / CRS */}
				<TabsContent value="fbar_fatca" className="mt-4 space-y-4">
					<Card>
						<CardHeader className="pb-3">
							<CardTitle className="text-base">
								FBAR (FinCEN 114) &amp; FATCA (IRS Form 8938) Threshold Radar
							</CardTitle>
						</CardHeader>
						<CardContent className="space-y-4 text-xs">
							<div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
								<div>
									<Label>IRS Filing Status</Label>
									<Select
										value={fbarForm.filingStatus}
										onValueChange={(v) => setFbarForm({ ...fbarForm, filingStatus: v })}
									>
										<SelectTrigger className="h-8 mt-1 text-xs">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="SINGLE_DOMESTIC">Single (Domestic)</SelectItem>
											<SelectItem value="MFJ_DOMESTIC">MFJ (Domestic)</SelectItem>
											<SelectItem value="SINGLE_EXPAT">Single (Expat)</SelectItem>
											<SelectItem value="MFJ_EXPAT">MFJ (Expat)</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div>
									<Label>Aggregate Peak Balance ($)</Label>
									<Input
										type="number"
										value={fbarForm.maxAggregateBalanceUsd}
										onChange={(e) =>
											setFbarForm({ ...fbarForm, maxAggregateBalanceUsd: Number(e.target.value) })
										}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Year-End Balance ($)</Label>
									<Input
										type="number"
										value={fbarForm.yearEndBalanceUsd}
										onChange={(e) =>
											setFbarForm({ ...fbarForm, yearEndBalanceUsd: Number(e.target.value) })
										}
										className="h-8 mt-1"
									/>
								</div>
								<div className="flex items-end">
									<Button className="w-full h-8" onClick={() => fbarMutation.mutate()}>
										Run Threshold Scan
									</Button>
								</div>
							</div>
							{fbarResult && (
								<div className="p-3 rounded-lg bg-muted/40 border space-y-2">
									<div className="flex flex-wrap gap-2">
										<Badge variant={fbarResult.fbar?.required ? "destructive" : "outline"}>
											FBAR: {fbarResult.fbar?.required ? "REQUIRED" : "Not Required"}
										</Badge>
										<Badge variant={fbarResult.fatca?.required ? "destructive" : "outline"}>
											Form 8938: {fbarResult.fatca?.required ? "REQUIRED" : "Not Required"}
										</Badge>
									</div>
								</div>
							)}
						</CardContent>
					</Card>

					<Card>
						<CardHeader className="pb-2">
							<CardTitle className="text-sm">
								CRS Participating Jurisdictions ({crsJurisdictions.length})
							</CardTitle>
						</CardHeader>
						<CardContent className="flex flex-wrap gap-1.5">
							{crsJurisdictions.map((code) => (
								<Badge key={code} variant="outline" className="font-mono text-[10px]">
									{code}
								</Badge>
							))}
						</CardContent>
					</Card>
				</TabsContent>

				{/* 4. TRANSFER PRICING, BEPS & PILLAR TWO */}
				<TabsContent value="tp_beps" className="mt-4">
					<Card>
						<CardHeader className="pb-3">
							<CardTitle className="text-base">
								Transfer Pricing (3CEB / 3CEAA / CbCR) &amp; OECD Pillar Two GloBE
							</CardTitle>
						</CardHeader>
						<CardContent className="space-y-4 text-xs">
							<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
								<div>
									<Label>Group Rev (₹ Cr)</Label>
									<Input
										type="number"
										value={tpForm.consolidatedGroupRevenueInrCr}
										onChange={(e) =>
											setTpForm({ ...tpForm, consolidatedGroupRevenueInrCr: Number(e.target.value) })
										}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Group Rev (€ M)</Label>
									<Input
										type="number"
										value={tpForm.consolidatedGroupRevenueEurM}
										onChange={(e) =>
											setTpForm({ ...tpForm, consolidatedGroupRevenueEurM: Number(e.target.value) })
										}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Intl RPT (₹ Cr)</Label>
									<Input
										type="number"
										value={tpForm.internationalRelatedPartyTxnInrCr}
										onChange={(e) =>
											setTpForm({
												...tpForm,
												internationalRelatedPartyTxnInrCr: Number(e.target.value),
											})
										}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Low-Tax ETR (%)</Label>
									<Input
										type="number"
										step="0.5"
										value={tpForm.lowTaxEtr}
										onChange={(e) => setTpForm({ ...tpForm, lowTaxEtr: Number(e.target.value) })}
										className="h-8 mt-1"
									/>
								</div>
							</div>
							<Button size="sm" onClick={() => tpMutation.mutate()}>
								Screen TP &amp; GloBE Exposure
							</Button>
							{tpResult && (
								<div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
									<div className="p-3 rounded border">
										<p className="text-muted-foreground">Form 3CEB (§ 92E)</p>
										<p className="font-bold mt-1">
											{tpResult.form3ceb.applicable ? `MANDATORY (${tpResult.form3ceb.dueDate})` : "Exempt"}
										</p>
									</div>
									<div className="p-3 rounded border">
										<p className="text-muted-foreground">Master File (3CEAA)</p>
										<p className="font-bold mt-1">
											{tpResult.masterFile3ceaa.partBApplicable ? "Part A + B Mandatory" : "Part A Check"}
										</p>
									</div>
									<div className="p-3 rounded border">
										<p className="text-muted-foreground">CbCR (3CEAD)</p>
										<p className="font-bold mt-1">
											{tpResult.cbcr3cead.applicable ? "MANDATORY" : "Below Threshold"}
										</p>
									</div>
									<div className="p-3 rounded border">
										<p className="text-muted-foreground">Pillar Two Top-Up</p>
										<p className="font-bold font-mono text-amber-600 mt-1">
											{tpResult.pillarTwoGlobe.inScope
												? `€${tpResult.pillarTwoGlobe.totalEstimatedTopUpTaxEurM}M`
												: "Out of Scope"}
										</p>
									</div>
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				{/* 5. RULE 11UA VALUATION */}
				<TabsContent value="tax_law" className="mt-4">
					<Card>
						<CardHeader className="pb-3">
							<CardTitle className="text-base flex items-center gap-2">
								<Calculator className="h-4 w-4" /> Rule 11UA Unlisted Equity FMV Valuation
							</CardTitle>
							<CardDescription className="text-xs">
								NAV formula: (A − L) × (PV / PE) powered by FintekPro Tax Law Engine
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-4 text-xs">
							<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
								<div>
									<Label>Book Assets (A, ₹)</Label>
									<Input
										type="number"
										value={valForm.bookValueOfAssets}
										onChange={(e) =>
											setValForm({ ...valForm, bookValueOfAssets: Number(e.target.value) })
										}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Book Liabilities (L, ₹)</Label>
									<Input
										type="number"
										value={valForm.bookValueOfLiabilities}
										onChange={(e) =>
											setValForm({ ...valForm, bookValueOfLiabilities: Number(e.target.value) })
										}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Paid-Up Equity (PE, ₹)</Label>
									<Input
										type="number"
										value={valForm.paidUpEquityCapital}
										onChange={(e) =>
											setValForm({ ...valForm, paidUpEquityCapital: Number(e.target.value) })
										}
										className="h-8 mt-1"
									/>
								</div>
								<div>
									<Label>Face Value (PV, ₹)</Label>
									<Input
										type="number"
										value={valForm.faceValueOfShare}
										onChange={(e) =>
											setValForm({ ...valForm, faceValueOfShare: Number(e.target.value) })
										}
										className="h-8 mt-1"
									/>
								</div>
							</div>
							<Button size="sm" onClick={() => valMutation.mutate()}>
								Compute Rule 11UA FMV
							</Button>
							{valResult && (
								<div className="p-4 rounded-lg border bg-muted/30 space-y-1.5">
									<div className="flex justify-between text-sm font-bold">
										<span>Certified FMV per Share</span>
										<span className="font-mono text-emerald-600">
											₹{Number(valResult.fmv_per_share).toLocaleString("en-IN")}
										</span>
									</div>
									<p className="text-[11px] font-mono text-muted-foreground">
										{valResult.formula_applied}
									</p>
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>
			</Tabs>
		</div>
	);
}
