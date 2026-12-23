import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, FileText } from "lucide-react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { authedFetch } from "@/lib/queryClient";
import type { DockLedgerItem } from "./FloatingTrialBalanceDock";

const fmt = (v: number) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;

interface DualFinancialStatementsPanelProps {
	mode: "schedule3" | "itr_part_a";
	financials: any | null;
	ledgers: DockLedgerItem[];
	assesseeName: string;
	onDropLedgerToGroup?: (ledgerId: string, schedule3Group: string) => void;
}

export const DualFinancialStatementsPanel: React.FC<
	DualFinancialStatementsPanelProps
> = ({ mode, financials, ledgers, assesseeName, onDropLedgerToGroup }) => {
	const [framework, setFramework] = useState<"AS" | "INDAS">("AS");
	const [responseStyle, setResponseStyle] = useState<"concise" | "detailed">(
		"detailed",
	);
	const [policies, setPolicies] = useState<any | null>(null);

	const handleGeneratePolicies = async () => {
		try {
			const r = await authedFetch("/api/tax/cockpit/audit/accounting-policies", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ framework, responseStyle, assesseeName }),
			});
			const json = await r.json();
			if (json?.success) setPolicies(json.data);
		} catch {
			// ignore transient error
		}
	};

	if (!financials) {
		return (
			<Card>
				<CardContent className="py-10 text-center text-xs text-muted-foreground">
					Upload a Trial Balance in Step 1 to populate Schedule III and ITR-3
					Part A statements.
				</CardContent>
			</Card>
		);
	}

	const s3 = financials.schedule3;
	const pa = financials.itrPartA;
	const cyDiff = Number(s3?.cyBalanceSheetDiff || 0);
	const pyDiff = Number(s3?.pyBalanceSheetDiff || 0);

	if (mode === "schedule3") {
		return (
			<div className="space-y-4">
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
					<Alert
						className={
							cyDiff === 0
								? "py-2 border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30"
								: "py-2 border-amber-300 bg-amber-50 dark:bg-amber-950/30"
						}
					>
						{cyDiff === 0 ? (
							<CheckCircle2 className="h-4 w-4 text-emerald-600" />
						) : (
							<AlertTriangle className="h-4 w-4 text-amber-600" />
						)}
						<AlertDescription className="text-xs">
							<strong>CY Balance Sheet Diff:</strong> {fmt(cyDiff)}
						</AlertDescription>
					</Alert>
					<Alert
						className={
							pyDiff === 0
								? "py-2 border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30"
								: "py-2 border-amber-300 bg-amber-50 dark:bg-amber-950/30"
						}
					>
						<AlertDescription className="text-xs">
							<strong>PY Balance Sheet Diff:</strong> {fmt(pyDiff)}
						</AlertDescription>
					</Alert>
				</div>

				<div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
					<Card>
						<CardHeader className="pb-2">
							<CardTitle className="text-sm">
								Equity & Liabilities (ICAI Non-Corporate / Schedule III)
							</CardTitle>
						</CardHeader>
						<CardContent className="space-y-1.5">
							{[
								["capital", "Capital Account", s3.liabilities.capital],
								["reserves", "Reserves & Surplus", s3.liabilities.reserves],
								["lt_borrowings", "Long-Term Borrowings", s3.liabilities.ltBorrowings],
								["st_borrowings", "Short-Term Borrowings", s3.liabilities.stBorrowings],
								["trade_payables", "Trade Payables", s3.liabilities.tradePayables],
								["other_liabilities", "Other Liabilities", s3.liabilities.otherLiabilities],
							].map(([grp, label, val]) => (
								<div
									key={String(grp)}
									onDragOver={(e) => e.preventDefault()}
									onDrop={(e) => {
										const id = e.dataTransfer.getData("text/plain");
										if (id) onDropLedgerToGroup?.(id, String(grp));
									}}
									className="p-2 rounded border flex justify-between hover:bg-muted/40"
								>
									<span>{label}</span>
									<span className="font-mono font-medium">{fmt(Number(val))}</span>
								</div>
							))}
							<div className="p-2 rounded bg-muted font-bold flex justify-between">
								<span>Total Equity & Liabilities (CY)</span>
								<span className="font-mono">{fmt(s3.liabilities.totalCy)}</span>
							</div>
						</CardContent>
					</Card>

					<Card>
						<CardHeader className="pb-2">
							<CardTitle className="text-sm">
								Assets (ICAI Non-Corporate / Schedule III)
							</CardTitle>
						</CardHeader>
						<CardContent className="space-y-1.5">
							{[
								["ppe_intangibles", "PPE & Intangibles", s3.assets.ppeIntangibles],
								["investments", "Investments", s3.assets.investments],
								["inventories", "Inventories", s3.assets.inventories],
								["trade_receivables", "Trade Receivables", s3.assets.tradeReceivables],
								["cash_bank", "Cash & Bank Balances", s3.assets.cashBank],
								["other_assets", "Other Assets", s3.assets.otherAssets],
							].map(([grp, label, val]) => (
								<div
									key={String(grp)}
									onDragOver={(e) => e.preventDefault()}
									onDrop={(e) => {
										const id = e.dataTransfer.getData("text/plain");
										if (id) onDropLedgerToGroup?.(id, String(grp));
									}}
									className="p-2 rounded border flex justify-between hover:bg-muted/40"
								>
									<span>{label}</span>
									<span className="font-mono font-medium">{fmt(Number(val))}</span>
								</div>
							))}
							<div className="p-2 rounded bg-muted font-bold flex justify-between">
								<span>Total Assets (CY)</span>
								<span className="font-mono">{fmt(s3.assets.totalCy)}</span>
							</div>
						</CardContent>
					</Card>
				</div>

				{/* Accounting Policies Generator */}
				<Card>
					<CardHeader className="pb-2">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div>
								<CardTitle className="text-sm flex items-center gap-1.5">
									<FileText className="h-4 w-4 text-primary" /> Accounting
									Policies Generator
								</CardTitle>
								<CardDescription className="text-xs">
									Generate structured Notes to Accounts under AS or Ind AS.
								</CardDescription>
							</div>
							<div className="flex items-center gap-2">
								<Select
									value={framework}
									onValueChange={(v) => setFramework(v as "AS" | "INDAS")}
								>
									<SelectTrigger className="h-7 w-24 text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="AS">AS</SelectItem>
										<SelectItem value="INDAS">Ind AS</SelectItem>
									</SelectContent>
								</Select>
								<Select
									value={responseStyle}
									onValueChange={(v) =>
										setResponseStyle(v as "concise" | "detailed")
									}
								>
									<SelectTrigger className="h-7 w-28 text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="detailed">Detailed</SelectItem>
										<SelectItem value="concise">Concise</SelectItem>
									</SelectContent>
								</Select>
								<Button size="sm" className="h-7 text-xs" onClick={handleGeneratePolicies}>
									Generate
								</Button>
							</div>
						</div>
					</CardHeader>
					{policies && (
						<CardContent className="space-y-2 text-xs">
							{policies.sections.map((sec: any) => (
								<div key={sec.heading} className="p-2.5 rounded border bg-muted/20">
									<p className="font-semibold">{sec.heading}</p>
									<p className="text-muted-foreground mt-0.5">{sec.body}</p>
								</div>
							))}
						</CardContent>
					)}
				</Card>
			</div>
		);
	}

	// ITR-3 Part A View
	return (
		<Card className="text-xs">
			<CardHeader className="pb-2">
				<CardTitle className="text-base">
					ITR-3 Part A — Manufacturing, Trading, P&L & Notes
				</CardTitle>
				<CardDescription className="text-xs">
					Synchronized from Trial Balance ledgers ({ledgers.length} mapped).
				</CardDescription>
			</CardHeader>
			<CardContent>
				<Tabs defaultValue="trading">
					<TabsList className="grid grid-cols-4 h-8">
						<TabsTrigger value="manufacturing" className="text-xs">Manufacturing</TabsTrigger>
						<TabsTrigger value="trading" className="text-xs">Trading</TabsTrigger>
						<TabsTrigger value="pnl" className="text-xs">Profit & Loss</TabsTrigger>
						<TabsTrigger value="notes" className="text-xs">Notes & Bad Debts</TabsTrigger>
					</TabsList>

					<TabsContent value="manufacturing" className="mt-3 space-y-2">
						<div className="p-3 rounded border flex justify-between">
							<span>Raw Material Consumed</span>
							<span className="font-mono font-semibold">{fmt(pa.manufacturing.rawMaterialConsumed)}</span>
						</div>
					</TabsContent>

					<TabsContent value="trading" className="mt-3 space-y-2">
						<div className="p-2 rounded border flex justify-between"><span>Sales / Turnover</span><span className="font-mono">{fmt(pa.trading.sales)}</span></div>
						<div className="p-2 rounded border flex justify-between"><span>Purchases & Direct Exp.</span><span className="font-mono">{fmt(pa.trading.purchases)}</span></div>
						<div className="p-2 rounded border flex justify-between"><span>Closing Stock (Line 17)</span><span className="font-mono">{fmt(pa.trading.closingStock)}</span></div>
						<div className="p-2 rounded bg-muted font-bold flex justify-between"><span>Gross Profit (CY / PY)</span><span className="font-mono">{fmt(pa.trading.grossProfitCy)} / {fmt(pa.trading.grossProfitPy)}</span></div>
					</TabsContent>

					<TabsContent value="pnl" className="mt-3 space-y-2">
						<div className="p-2 rounded border flex justify-between"><span>Total Income (CY / PY)</span><span className="font-mono">{fmt(pa.profitAndLoss.totalIncomeCy)} / {fmt(pa.profitAndLoss.totalIncomePy)}</span></div>
						<div className="p-2 rounded border flex justify-between"><span>Total Expenses (CY / PY)</span><span className="font-mono">{fmt(pa.profitAndLoss.totalExpensesCy)} / {fmt(pa.profitAndLoss.totalExpensesPy)}</span></div>
						<div className="p-2 rounded bg-emerald-50 dark:bg-emerald-950/30 font-bold flex justify-between"><span>Net Profit Before Tax (CY / PY)</span><span className="font-mono">{fmt(pa.profitAndLoss.netProfitBeforeTaxCy)} / {fmt(pa.profitAndLoss.netProfitBeforeTaxPy)}</span></div>
					</TabsContent>

					<TabsContent value="notes" className="mt-3 space-y-2">
						<div className="flex flex-wrap gap-2">
							<Badge variant="outline">Capital Ledgers: {pa.notes.capitalAccount.length}</Badge>
							<Badge variant="outline">Sundry Debtors: {pa.notes.sundryDebtors.length}</Badge>
							<Badge variant="outline">Sundry Creditors: {pa.notes.sundryCreditors.length}</Badge>
						</div>
						{pa.notes.badDebtsGe1LRequiringPan.length > 0 && (
							<Alert className="py-2 border-amber-400 bg-amber-50 dark:bg-amber-950/30">
								<AlertTriangle className="h-4 w-4 text-amber-600" />
								<AlertDescription className="text-xs">
									{pa.notes.badDebtsGe1LRequiringPan.length} Bad Debt ledger(s) ≥ ₹1,00,000 detected — PAN/Aadhaar schedule required in ITR-3 Part A-P&L (Line 47).
								</AlertDescription>
							</Alert>
						)}
					</TabsContent>
				</Tabs>
			</CardContent>
		</Card>
	);
};
