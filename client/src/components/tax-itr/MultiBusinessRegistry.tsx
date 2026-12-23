import React, { useEffect, useState } from "react";
import {
	Briefcase,
	Coins,
	Download,
	Plus,
	Trash2,
	Upload,
} from "lucide-react";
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
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { authedFetch } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type IncomeType =
	| "regular"
	| "presumptive"
	| "speculative"
	| "partner_remuneration"
	| "no_accounts"
	| "specified_35ad";

interface SectorGroup {
	sector: string;
	codes: Array<{ code: string; description: string }>;
}

export interface BusinessItem {
	id: string;
	name: string;
	tradeName?: string;
	sector: string;
	businessCode: string;
	description: string;
	incomeType: IncomeType;
	presumptiveSection?: "44AD" | "44ADA" | "44AE";
	turnover: number;
	digitalReceiptsPercent: number;
	netProfit: number;
	grossProfit: number;
	expenses: number;
	partnerRemuneration: number;
	partnerInterest: number;
	partnerExemptProfitShare: number;
	sundryDebtors: number;
	sundryCreditors: number;
	inventories: number;
	cashInHand: number;
	capexDeduction35AD: number;
}

export interface VdaRow {
	id: string;
	selected?: boolean;
	assetName: string;
	acquisitionDate: string;
	transferDate: string;
	costOfAcquisition: number;
	saleConsideration: number;
}

const INCOME_TYPE_CARDS: Array<{
	id: IncomeType;
	title: string;
	badge: string;
	summary: string;
}> = [
	{
		id: "regular",
		title: "Regular (Books)",
		badge: "ITR-3",
		summary: "Maintains books & P&L; suits >₹3 Cr business, >₹75L profession, or F&O.",
	},
	{
		id: "presumptive",
		title: "Presumptive (44AD/44ADA/44AE)",
		badge: "ITR-4",
		summary: "Business ≤₹3 Cr (44AD) or profession ≤₹75L (44ADA); no books needed.",
	},
	{
		id: "speculative",
		title: "Speculative Income",
		badge: "Ring-fenced",
		summary: "Intraday / non-delivery trades; losses carry forward up to 4 AYs only.",
	},
	{
		id: "partner_remuneration",
		title: "Partner Rem. & Interest",
		badge: "Sec 10(2A)",
		summary: "Firm salary/interest taxed in BP; exempt profit share routed to Schedule EI.",
	},
	{
		id: "no_accounts",
		title: "No-Account Case",
		badge: "Below 44AA",
		summary: "Direct summary of turnover, gross/net profit, debtors, creditors, stock & cash.",
	},
	{
		id: "specified_35ad",
		title: "Specified Business (35AD)",
		badge: "100% Capex",
		summary: "Notified capital-intensive businesses (cold chain, warehousing, hospitals).",
	},
];

const fmt = (v: number) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;

interface MultiBusinessRegistryProps {
	onConsolidatedChange?: (totalScheduleBp: number, requiresItr3: boolean) => void;
	onBrokerPnlImported?: (data: {
		fnoNonSpeculativePnl: number;
		intradaySpeculativePnl: number;
		stcg: number;
		ltcg: number;
	}) => void;
}

export const MultiBusinessRegistry: React.FC<MultiBusinessRegistryProps> = ({
	onConsolidatedChange,
	onBrokerPnlImported,
}) => {
	const { toast } = useToast();
	const [sectors, setSectors] = useState<SectorGroup[]>([]);
	const [businesses, setBusinesses] = useState<BusinessItem[]>([]);
	const [consolidated, setConsolidated] = useState<any | null>(null);
	const [addOpen, setAddOpen] = useState(false);

	// New business modal state
	const [name, setName] = useState("");
	const [tradeName, setTradeName] = useState("");
	const [selectedSector, setSelectedSector] = useState("");
	const [selectedCode, setSelectedCode] = useState("");
	const [desc, setDesc] = useState("");
	const [incomeType, setIncomeType] = useState<IncomeType>("presumptive");
	const [presumptiveSection, setPresumptiveSection] = useState<"44AD" | "44ADA" | "44AE">("44AD");
	const [turnover, setTurnover] = useState(0);
	const [netProfit, setNetProfit] = useState(0);
	const [grossProfit, setGrossProfit] = useState(0);
	const [expenses, setExpenses] = useState(0);
	const [partnerRem, setPartnerRem] = useState(0);
	const [partnerInt, setPartnerInt] = useState(0);
	const [partnerExempt, setPartnerExempt] = useState(0);
	const [debtors, setDebtors] = useState(0);
	const [creditors, setCreditors] = useState(0);
	const [stock, setStock] = useState(0);
	const [cash, setCash] = useState(0);
	const [capex35AD, setCapex35AD] = useState(0);

	// VDA §115BBH modal state
	const [vdaOpen, setVdaOpen] = useState(false);
	const [vdaRows, setVdaRows] = useState<VdaRow[]>([]);
	const [vdaSummary, setVdaSummary] = useState<any | null>(null);

	useEffect(() => {
		authedFetch("/api/tax/cockpit/business-codes")
			.then((r) => r.json())
			.then((json) => {
				if (json?.success && Array.isArray(json.data)) {
					setSectors(json.data);
					if (json.data[0]) {
						setSelectedSector(json.data[0].sector);
						setSelectedCode(json.data[0].codes[0]?.code || "");
						setDesc(json.data[0].codes[0]?.description || "");
					}
				}
			})
			.catch(() => {});
	}, []);

	useEffect(() => {
		if (businesses.length === 0) {
			setConsolidated(null);
			return;
		}
		authedFetch("/api/tax/cockpit/consolidate-bp", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ businesses }),
		})
			.then((r) => r.json())
			.then((json) => {
				if (json?.success) {
					setConsolidated(json.data);
					onConsolidatedChange?.(
						Number(json.data.totalTaxableScheduleBP || 0),
						Boolean(json.data.requiresItr3),
					);
				}
			})
			.catch(() => {});
	}, [businesses]);

	const activeSectorCodes =
		sectors.find((s) => s.sector === selectedSector)?.codes || [];

	const handleAddBusiness = () => {
		if (!name.trim()) {
			toast({ title: "Business name required", variant: "destructive" });
			return;
		}
		const item: BusinessItem = {
			id: `biz_${Date.now()}`,
			name: name.trim(),
			tradeName: tradeName.trim(),
			sector: selectedSector,
			businessCode: selectedCode || "20001",
			description: desc.trim(),
			incomeType,
			presumptiveSection: incomeType === "presumptive" ? presumptiveSection : undefined,
			turnover,
			digitalReceiptsPercent: 100,
			netProfit,
			grossProfit,
			expenses,
			partnerRemuneration: partnerRem,
			partnerInterest: partnerInt,
			partnerExemptProfitShare: partnerExempt,
			sundryDebtors: debtors,
			sundryCreditors: creditors,
			inventories: stock,
			cashInHand: cash,
			capexDeduction35AD: capex35AD,
		};
		setBusinesses((prev) => [...prev, item]);
		setAddOpen(false);
		setName("");
		setTradeName("");
		setTurnover(0);
		setNetProfit(0);
	};

	const recalcVda = async (rows: VdaRow[]) => {
		try {
			const r = await authedFetch("/api/tax/cockpit/vda-115bbh", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ entries: rows }),
			});
			const json = await r.json();
			if (json?.success) setVdaSummary(json.data);
		} catch {
			// ignore transient failure
		}
	};

	const handleBrokerUpload = async (file: File) => {
		try {
			const fd = new FormData();
			fd.append("file", file);
			const r = await authedFetch("/api/tax/cockpit/import/domestic-broker-pnl", {
				method: "POST",
				body: fd,
			});
			const json = await r.json();
			if (json?.success) {
				onBrokerPnlImported?.(json.data);
				toast({
					title: `Imported ${json.data.detectedRows} trade rows`,
					description: `F&O: ${fmt(json.data.fnoNonSpeculativePnl)} · Intraday: ${fmt(json.data.intradaySpeculativePnl)}`,
				});
			}
		} catch {
			toast({
				title: "Broker P&L Import Failed",
				description: "Upload a valid CSV or XLSX statement.",
				variant: "destructive",
			});
		}
	};

	return (
		<Card className="border-indigo-200 dark:border-indigo-900">
			<CardHeader className="pb-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<CardTitle className="text-base flex items-center gap-2">
							<Briefcase className="h-4 w-4 text-indigo-600" /> Multi-Business
							Registry & Consolidated Schedule BP
						</CardTitle>
						<CardDescription className="text-xs">
							Manage multiple businesses across 6 statutory income types, VDA
							(§115BBH), and domestic broker F&O P&L imports.
						</CardDescription>
					</div>
					<div className="flex flex-wrap gap-2">
						<Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => setVdaOpen(true)}>
							<Coins className="h-3.5 w-3.5" /> Add VDA (§115BBH)
						</Button>
						<label className="cursor-pointer">
							<input
								type="file"
								accept=".csv,.xlsx,.xls"
								className="hidden"
								onChange={(e) => {
									const f = e.target.files?.[0];
									if (f) handleBrokerUpload(f);
								}}
							/>
							<span className="inline-flex items-center gap-1 h-8 px-3 rounded-md border text-xs font-medium hover:bg-muted">
								<Upload className="h-3.5 w-3.5" /> Broker P&L (F&O)
							</span>
						</label>
						<a href="/api/tax/cockpit/templates/broker-pnl.csv" download>
							<Button size="sm" variant="ghost" className="h-8 text-xs gap-1">
								<Download className="h-3.5 w-3.5" /> CSV Template
							</Button>
						</a>
						<Button size="sm" className="h-8 text-xs gap-1" onClick={() => setAddOpen(true)}>
							<Plus className="h-3.5 w-3.5" /> Add Business
						</Button>
					</div>
				</div>
			</CardHeader>

			<CardContent className="space-y-3">
				{businesses.length === 0 ? (
					<p className="text-xs text-muted-foreground">
						Add one or more businesses/professions to build a consolidated
						Schedule BP (supports Regular, Presumptive 44AD/44ADA/44AE,
						Speculative, Partner Remuneration, No-Account Case, and Sec 35AD).
					</p>
				) : (
					<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
						{businesses.map((b) => (
							<div key={b.id} className="p-3 rounded border text-xs space-y-1 bg-background">
								<div className="flex items-start justify-between">
									<div>
										<p className="font-semibold">{b.name}</p>
										<p className="text-[10px] text-muted-foreground font-mono">
											Code {b.businessCode} · {b.description}
										</p>
									</div>
									<Button
										variant="ghost"
										size="icon"
										className="h-6 w-6"
										onClick={() => setBusinesses((prev) => prev.filter((x) => x.id !== b.id))}
									>
										<Trash2 className="h-3.5 w-3.5 text-destructive" />
									</Button>
								</div>
								<div className="flex items-center gap-2 pt-1">
									<Badge variant="outline" className="text-[10px] uppercase">
										{b.incomeType.replace("_", " ")}
										{b.presumptiveSection ? ` (${b.presumptiveSection})` : ""}
									</Badge>
									{b.turnover > 0 && <span>Turnover: {fmt(b.turnover)}</span>}
								</div>
							</div>
						))}
					</div>
				)}

				{consolidated && (
					<div className="p-3 rounded border bg-indigo-50/50 dark:bg-indigo-950/30 flex flex-wrap items-center justify-between gap-2 text-xs">
						<div className="space-y-0.5">
							<span className="font-semibold">
								Consolidated Schedule BP: {fmt(consolidated.totalTaxableScheduleBP)}
							</span>
							<p className="text-[11px] text-muted-foreground">
								Non-Spec: {fmt(consolidated.totalNonSpeculativeProfit)} · Spec: {fmt(consolidated.speculativeProfit)} · Exempt Firm Share → Sch. EI: {fmt(consolidated.exemptPartnerProfitToScheduleEI)}
							</p>
						</div>
						<Badge>{consolidated.recommendedForm} Required</Badge>
					</div>
				)}
			</CardContent>

			{/* Add Business Modal */}
			<Dialog open={addOpen} onOpenChange={setAddOpen}>
				<DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle>Add Business / Profession</DialogTitle>
						<DialogDescription>
							Select your CBDT Nature-of-Business code and choose one of 6 guided income types.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-4 text-xs">
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
							<div>
								<Label className="text-xs">Business / Firm Name *</Label>
								<Input className="h-8 text-xs mt-1" value={name} onChange={(e) => setName(e.target.value)} />
							</div>
							<div>
								<Label className="text-xs">Trade Name (Optional)</Label>
								<Input className="h-8 text-xs mt-1" value={tradeName} onChange={(e) => setTradeName(e.target.value)} />
							</div>
							<div>
								<Label className="text-xs">Sector / Category</Label>
								<Select
									value={selectedSector}
									onValueChange={(val) => {
										setSelectedSector(val);
										const first = sectors.find((s) => s.sector === val)?.codes[0];
										if (first) {
											setSelectedCode(first.code);
											setDesc(first.description);
										}
									}}
								>
									<SelectTrigger className="h-8 text-xs mt-1">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{sectors.map((s) => (
											<SelectItem key={s.sector} value={s.sector}>
												{s.sector}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div>
								<Label className="text-xs">CBDT Business Code</Label>
								<Select
									value={selectedCode}
									onValueChange={(code) => {
										setSelectedCode(code);
										const found = activeSectorCodes.find((c) => c.code === code);
										if (found) setDesc(found.description);
									}}
								>
									<SelectTrigger className="h-8 text-xs mt-1">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{activeSectorCodes.map((c) => (
											<SelectItem key={c.code} value={c.code}>
												{c.code} — {c.description}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</div>

						<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
							{INCOME_TYPE_CARDS.map((card) => (
								<button
									key={card.id}
									type="button"
									onClick={() => setIncomeType(card.id)}
									className={`text-left p-2.5 rounded border transition-colors ${
										incomeType === card.id
											? "border-primary bg-primary/5 ring-1 ring-primary/30"
											: "hover:bg-muted/40"
									}`}
								>
									<div className="flex items-center justify-between mb-1">
										<span className="font-semibold text-[11px]">{card.title}</span>
										<Badge variant="outline" className="text-[9px]">{card.badge}</Badge>
									</div>
									<p className="text-[10px] text-muted-foreground">{card.summary}</p>
								</button>
							))}
						</div>

						{incomeType === "presumptive" && (
							<div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded border bg-muted/20">
								<div>
									<Label className="text-xs">Section</Label>
									<Select value={presumptiveSection} onValueChange={(v) => setPresumptiveSection(v as "44AD" | "44ADA" | "44AE")}>
										<SelectTrigger className="h-8 text-xs mt-1"><SelectValue /></SelectTrigger>
										<SelectContent>
											<SelectItem value="44AD">44AD (Business)</SelectItem>
											<SelectItem value="44ADA">44ADA (Profession)</SelectItem>
											<SelectItem value="44AE">44AE (Transport)</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div>
									<Label className="text-xs">Turnover / Receipts (₹)</Label>
									<Input type="number" className="h-8 text-xs mt-1" value={turnover || ""} onChange={(e) => setTurnover(Number(e.target.value) || 0)} />
								</div>
								<div>
									<Label className="text-xs">Declared Profit (₹, 0 = auto floor)</Label>
									<Input type="number" className="h-8 text-xs mt-1" value={netProfit || ""} onChange={(e) => setNetProfit(Number(e.target.value) || 0)} />
								</div>
							</div>
						)}

						{incomeType === "partner_remuneration" && (
							<div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded border bg-muted/20">
								<div>
									<Label className="text-xs">Remuneration from Firm (₹)</Label>
									<Input type="number" className="h-8 text-xs mt-1" value={partnerRem || ""} onChange={(e) => setPartnerRem(Number(e.target.value) || 0)} />
								</div>
								<div>
									<Label className="text-xs">Interest on Capital (₹)</Label>
									<Input type="number" className="h-8 text-xs mt-1" value={partnerInt || ""} onChange={(e) => setPartnerInt(Number(e.target.value) || 0)} />
								</div>
								<div>
									<Label className="text-xs">Exempt Profit Share → Sch. EI (₹)</Label>
									<Input type="number" className="h-8 text-xs mt-1" value={partnerExempt || ""} onChange={(e) => setPartnerExempt(Number(e.target.value) || 0)} />
								</div>
							</div>
						)}

						{incomeType === "no_accounts" && (
							<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded border bg-muted/20">
								<div>
									<Label className="text-[11px]">Turnover (₹)</Label>
									<Input type="number" className="h-7 text-xs mt-1" value={turnover || ""} onChange={(e) => setTurnover(Number(e.target.value) || 0)} />
								</div>
								<div>
									<Label className="text-[11px]">Gross Profit (₹)</Label>
									<Input type="number" className="h-7 text-xs mt-1" value={grossProfit || ""} onChange={(e) => setGrossProfit(Number(e.target.value) || 0)} />
								</div>
								<div>
									<Label className="text-[11px]">Expenses (₹)</Label>
									<Input type="number" className="h-7 text-xs mt-1" value={expenses || ""} onChange={(e) => setExpenses(Number(e.target.value) || 0)} />
								</div>
								<div>
									<Label className="text-[11px]">Net Profit (₹)</Label>
									<Input type="number" className="h-7 text-xs mt-1" value={netProfit || ""} onChange={(e) => setNetProfit(Number(e.target.value) || 0)} />
								</div>
								<div>
									<Label className="text-[11px]">Debtors (₹)</Label>
									<Input type="number" className="h-7 text-xs mt-1" value={debtors || ""} onChange={(e) => setDebtors(Number(e.target.value) || 0)} />
								</div>
								<div>
									<Label className="text-[11px]">Creditors (₹)</Label>
									<Input type="number" className="h-7 text-xs mt-1" value={creditors || ""} onChange={(e) => setCreditors(Number(e.target.value) || 0)} />
								</div>
								<div>
									<Label className="text-[11px]">Stock (₹)</Label>
									<Input type="number" className="h-7 text-xs mt-1" value={stock || ""} onChange={(e) => setStock(Number(e.target.value) || 0)} />
								</div>
								<div>
									<Label className="text-[11px]">Cash (₹)</Label>
									<Input type="number" className="h-7 text-xs mt-1" value={cash || ""} onChange={(e) => setCash(Number(e.target.value) || 0)} />
								</div>
							</div>
						)}

						{(incomeType === "regular" || incomeType === "speculative" || incomeType === "specified_35ad") && (
							<div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded border bg-muted/20">
								<div>
									<Label className="text-xs">Turnover / Gross Receipts (₹)</Label>
									<Input type="number" className="h-8 text-xs mt-1" value={turnover || ""} onChange={(e) => setTurnover(Number(e.target.value) || 0)} />
								</div>
								<div>
									<Label className="text-xs">Net Profit / (Loss) (₹)</Label>
									<Input type="number" className="h-8 text-xs mt-1" value={netProfit || ""} onChange={(e) => setNetProfit(Number(e.target.value) || 0)} />
								</div>
								{incomeType === "specified_35ad" && (
									<div>
										<Label className="text-xs">Capex Deduction u/s 35AD (₹)</Label>
										<Input type="number" className="h-8 text-xs mt-1" value={capex35AD || ""} onChange={(e) => setCapex35AD(Number(e.target.value) || 0)} />
									</div>
								)}
							</div>
						)}

						<Button className="w-full" onClick={handleAddBusiness}>
							Save Business Entry
						</Button>
					</div>
				</DialogContent>
			</Dialog>

			{/* VDA §115BBH Modal */}
			<Dialog open={vdaOpen} onOpenChange={setVdaOpen}>
				<DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle>Schedule VDA — Virtual Digital Assets (u/s 115BBH)</DialogTitle>
						<DialogDescription>
							Flat 30% tax + 4% cess. Transfer losses cannot offset gains on other VDA transfers.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3 text-xs">
						<div className="flex items-center justify-between">
							<Button
								size="sm"
								variant="outline"
								onClick={() => {
									const next = [
										...vdaRows,
										{
											id: `vda_${Date.now()}`,
											assetName: "Crypto / VDA",
											acquisitionDate: "",
											transferDate: "",
											costOfAcquisition: 0,
											saleConsideration: 0,
										},
									];
									setVdaRows(next);
									recalcVda(next);
								}}
							>
								<Plus className="h-3.5 w-3.5 mr-1" /> Add Row
							</Button>
							{vdaRows.some((r) => r.selected) && (
								<Button
									size="sm"
									variant="destructive"
									onClick={() => {
										const next = vdaRows.filter((r) => !r.selected);
										setVdaRows(next);
										recalcVda(next);
									}}
								>
									Delete Selected
								</Button>
							)}
						</div>

						{vdaRows.length > 0 && (
							<div className="border rounded overflow-x-auto">
								<table className="w-full">
									<thead className="bg-muted">
										<tr>
											<th className="p-2 w-8" />
											<th className="p-2 text-left">Acq Date</th>
											<th className="p-2 text-left">Transfer Date</th>
											<th className="p-2 text-right">Cost (₹)</th>
											<th className="p-2 text-right">Consideration (₹)</th>
											<th className="p-2 text-right">Taxable Gain</th>
										</tr>
									</thead>
									<tbody>
										{vdaRows.map((row, idx) => {
											const taxable = Math.max(0, row.saleConsideration - row.costOfAcquisition);
											return (
												<tr key={row.id} className="border-t">
													<td className="p-2">
														<Checkbox
															checked={Boolean(row.selected)}
															onCheckedChange={(c) => {
																const next = [...vdaRows];
																next[idx] = { ...row, selected: !!c };
																setVdaRows(next);
															}}
														/>
													</td>
													<td className="p-2">
														<Input
															type="date"
															className="h-7 text-xs"
															value={row.acquisitionDate}
															onChange={(e) => {
																const next = [...vdaRows];
																next[idx] = { ...row, acquisitionDate: e.target.value };
																setVdaRows(next);
															}}
														/>
													</td>
													<td className="p-2">
														<Input
															type="date"
															className="h-7 text-xs"
															value={row.transferDate}
															onChange={(e) => {
																const next = [...vdaRows];
																next[idx] = { ...row, transferDate: e.target.value };
																setVdaRows(next);
															}}
														/>
													</td>
													<td className="p-2">
														<Input
															type="number"
															className="h-7 text-xs text-right w-28 ml-auto"
															value={row.costOfAcquisition || ""}
															onChange={(e) => {
																const next = [...vdaRows];
																next[idx] = { ...row, costOfAcquisition: Number(e.target.value) || 0 };
																setVdaRows(next);
																recalcVda(next);
															}}
														/>
													</td>
													<td className="p-2">
														<Input
															type="number"
															className="h-7 text-xs text-right w-28 ml-auto"
															value={row.saleConsideration || ""}
															onChange={(e) => {
																const next = [...vdaRows];
																next[idx] = { ...row, saleConsideration: Number(e.target.value) || 0 };
																setVdaRows(next);
																recalcVda(next);
															}}
														/>
													</td>
													<td className="p-2 text-right font-mono font-semibold">
														{fmt(taxable)}
													</td>
												</tr>
											);
										})}
									</tbody>
								</table>
							</div>
						)}

						{vdaSummary && (
							<div className="p-3 rounded border bg-muted/30 flex flex-wrap justify-between gap-2">
								<span>Taxable VDA Gain: <strong>{fmt(vdaSummary.totalTaxableVdaIncome)}</strong></span>
								<span>Disallowed Losses: <strong>{fmt(vdaSummary.totalDisallowedLosses)}</strong></span>
								<span>Tax (30% + 4% Cess): <strong>{fmt(vdaSummary.totalTaxPayable)}</strong></span>
							</div>
						)}
					</div>
				</DialogContent>
			</Dialog>
		</Card>
	);
};
