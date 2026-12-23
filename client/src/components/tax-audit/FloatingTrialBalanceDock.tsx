import React, { useState } from "react";
import { ChevronDown, ChevronUp, GripVertical, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";

export interface DockLedgerItem {
	id: string;
	ledgerName: string;
	cyAmount: number;
	pyAmount: number;
	side: "DR" | "CR";
	schedule3Group: string;
	itrPartALine: string;
}

const SCHEDULE3_GROUPS = [
	{ value: "capital", label: "Capital Account" },
	{ value: "reserves", label: "Reserves & Surplus" },
	{ value: "lt_borrowings", label: "Long-Term Borrowings" },
	{ value: "st_borrowings", label: "Short-Term Borrowings" },
	{ value: "trade_payables", label: "Trade Payables / Creditors" },
	{ value: "other_liabilities", label: "Other Liabilities" },
	{ value: "ppe_intangibles", label: "PPE & Intangibles" },
	{ value: "investments", label: "Investments" },
	{ value: "inventories", label: "Inventories" },
	{ value: "trade_receivables", label: "Trade Receivables / Debtors" },
	{ value: "cash_bank", label: "Cash & Bank Balances" },
	{ value: "other_assets", label: "Other Assets" },
	{ value: "revenue_ops", label: "Revenue from Operations" },
	{ value: "other_income", label: "Other Income" },
	{ value: "cogs_purchases", label: "Purchases / COGS" },
	{ value: "employee_benefits", label: "Employee Benefits" },
	{ value: "finance_costs", label: "Finance Costs" },
	{ value: "depreciation", label: "Depreciation" },
	{ value: "other_expenses", label: "Other Expenses" },
];

const fmt = (v: number) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;

interface FloatingTrialBalanceDockProps {
	ledgers: DockLedgerItem[];
	onRemapLedger: (ledgerId: string, schedule3Group: string) => void;
}

export const FloatingTrialBalanceDock: React.FC<FloatingTrialBalanceDockProps> = ({
	ledgers,
	onRemapLedger,
}) => {
	const [collapsed, setCollapsed] = useState(false);
	const [showPy, setShowPy] = useState(false);

	if (ledgers.length === 0) return null;

	return (
		<div
			className="fixed bottom-4 right-4 z-30 w-80 sm:w-96 rounded-lg border bg-card shadow-2xl overflow-hidden"
			data-testid="floating-tb-dock"
		>
			<div className="bg-primary text-primary-foreground px-3 py-2 flex items-center justify-between text-xs font-semibold">
				<span className="flex items-center gap-1.5">
					<Layers className="h-3.5 w-3.5" />
					Trial Balance Dock ({ledgers.length})
				</span>
				<div className="flex items-center gap-2">
					<label className="flex items-center gap-1 text-[10px] font-normal cursor-pointer">
						<Checkbox
							checked={showPy}
							onCheckedChange={(c) => setShowPy(!!c)}
							className="h-3 w-3 border-white/60"
						/>
						PY
					</label>
					<Button
						variant="ghost"
						size="icon"
						className="h-5 w-5 text-primary-foreground hover:bg-primary-foreground/20"
						onClick={() => setCollapsed((p) => !p)}
					>
						{collapsed ? (
							<ChevronUp className="h-3.5 w-3.5" />
						) : (
							<ChevronDown className="h-3.5 w-3.5" />
						)}
					</Button>
				</div>
			</div>
			{!collapsed && (
				<div className="max-h-64 overflow-y-auto divide-y text-xs">
					{ledgers.map((l) => (
						<div
							key={l.id}
							draggable
							onDragStart={(e) => {
								e.dataTransfer.setData("text/plain", l.id);
							}}
							className="p-2 flex flex-col gap-1 hover:bg-muted/40 cursor-grab"
						>
							<div className="flex items-center justify-between gap-2">
								<span className="flex items-center gap-1 font-medium truncate">
									<GripVertical className="h-3 w-3 text-muted-foreground shrink-0" />
									{l.ledgerName}
								</span>
								<div className="flex items-center gap-1 font-mono text-[11px] shrink-0">
									<Badge variant="outline" className="text-[9px] px-1">
										{l.side}
									</Badge>
									<span>{fmt(l.cyAmount)}</span>
									{showPy && (
										<span className="text-muted-foreground">
											/ {fmt(l.pyAmount)}
										</span>
									)}
								</div>
							</div>
							<Select
								value={l.schedule3Group}
								onValueChange={(val) => onRemapLedger(l.id, val)}
							>
								<SelectTrigger className="h-6 text-[10px]">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{SCHEDULE3_GROUPS.map((g) => (
										<SelectItem key={g.value} value={g.value} className="text-xs">
											{g.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					))}
				</div>
			)}
		</div>
	);
};
