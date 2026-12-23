import React, { useState } from "react";
import { ChevronLeft, ChevronRight, ListTree, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { Step } from "@/pages/tax-itr/types";

interface ITRFloatingDrawersProps {
	steps: Step[];
	currentStepId: string;
	onSelectStep: (stepId: string) => void;
	taxRegime: "old" | "new";
	onSelectRegime: (regime: "old" | "new") => void;
	grossTotalIncome: number;
	totalDeductions: number;
	hasSalary?: boolean;
}

export const ITRFloatingDrawers: React.FC<ITRFloatingDrawersProps> = ({
	steps,
	currentStepId,
	onSelectStep,
	taxRegime,
	onSelectRegime,
	grossTotalIncome,
	totalDeductions,
	hasSalary = false,
}) => {
	const [leftOpen, setLeftOpen] = useState(false);
	const [rightOpen, setRightOpen] = useState(false);

	const fmt = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
	const taxableNew = Math.max(0, grossTotalIncome - (hasSalary ? 75000 : 0));
	const taxableOld = Math.max(
		0,
		grossTotalIncome - (hasSalary ? 50000 : 0) - totalDeductions,
	);

	return (
		<>
			{/* Left Edge — Income Heads Quick-Jump Drawer */}
			<div className="fixed left-0 top-1/3 z-30 hidden lg:flex items-start">
				{leftOpen && (
					<div className="w-60 max-h-[65vh] overflow-y-auto rounded-r-lg border bg-card shadow-xl p-3 space-y-1.5">
						<div className="flex items-center justify-between pb-2 border-b">
							<span className="text-xs font-semibold flex items-center gap-1.5">
								<ListTree className="h-3.5 w-3.5 text-primary" /> Income Heads &
								Schedules
							</span>
							<Button
								variant="ghost"
								size="icon"
								className="h-6 w-6"
								onClick={() => setLeftOpen(false)}
							>
								<ChevronLeft className="h-3.5 w-3.5" />
							</Button>
						</div>
						{steps.map((s) => {
							const Icon = s.icon;
							const active = s.id === currentStepId;
							return (
								<button
									key={s.id}
									type="button"
									onClick={() => {
										onSelectStep(s.id);
										setLeftOpen(false);
									}}
									className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-left text-xs transition-colors ${
										active
											? "bg-primary/10 text-primary font-semibold"
											: "hover:bg-muted text-muted-foreground"
									}`}
								>
									<Icon className="h-3.5 w-3.5 shrink-0" />
									<span className="truncate">{s.title}</span>
								</button>
							);
						})}
					</div>
				)}
				{!leftOpen && (
					<button
						type="button"
						onClick={() => setLeftOpen(true)}
						className="bg-primary text-primary-foreground text-[11px] font-medium px-1.5 py-3 rounded-r-md shadow-md hover:opacity-90 transition-opacity"
						style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
						data-testid="floating-tab-income-heads"
					>
						Income Heads
					</button>
				)}
			</div>

			{/* Right Edge — Old vs New Regime Summary Drawer */}
			<div className="fixed right-0 top-1/3 z-30 hidden lg:flex items-start">
				{!rightOpen && (
					<button
						type="button"
						onClick={() => setRightOpen(true)}
						className="bg-indigo-600 text-white text-[11px] font-medium px-1.5 py-3 rounded-l-md shadow-md hover:opacity-90 transition-opacity"
						style={{ writingMode: "vertical-rl" }}
						data-testid="floating-tab-regime-compare"
					>
						Old vs New Tax Regime
					</button>
				)}
				{rightOpen && (
					<div className="w-72 rounded-l-lg border bg-card shadow-xl p-4 space-y-3">
						<div className="flex items-center justify-between pb-2 border-b">
							<span className="text-xs font-semibold flex items-center gap-1.5">
								<Scale className="h-3.5 w-3.5 text-indigo-600" /> Old vs New
								Regime Snapshot
							</span>
							<Button
								variant="ghost"
								size="icon"
								className="h-6 w-6"
								onClick={() => setRightOpen(false)}
							>
								<ChevronRight className="h-3.5 w-3.5" />
							</Button>
						</div>

						<div className="space-y-2 text-xs">
							<div className="p-2.5 rounded border bg-muted/30 flex items-center justify-between">
								<div>
									<p className="font-semibold">New Regime (Default)</p>
									<p className="text-muted-foreground">
										Est. Taxable: {fmt(taxableNew)}
									</p>
								</div>
								<Button
									size="sm"
									variant={taxRegime === "new" ? "default" : "outline"}
									className="h-7 text-[11px]"
									onClick={() => onSelectRegime("new")}
								>
									{taxRegime === "new" ? "Active" : "Switch"}
								</Button>
							</div>
							<div className="p-2.5 rounded border bg-muted/30 flex items-center justify-between">
								<div>
									<p className="font-semibold">Old Regime</p>
									<p className="text-muted-foreground">
										Est. Taxable: {fmt(taxableOld)}
									</p>
								</div>
								<Button
									size="sm"
									variant={taxRegime === "old" ? "default" : "outline"}
									className="h-7 text-[11px]"
									onClick={() => onSelectRegime("old")}
								>
									{taxRegime === "old" ? "Active" : "Switch"}
								</Button>
							</div>
						</div>

						<div className="pt-2 border-t flex items-center justify-between text-[11px] text-muted-foreground">
							<span>Chapter VI-A Claimed</span>
							<Badge variant="outline" className="font-mono text-[10px]">
								{fmt(totalDeductions)}
							</Badge>
						</div>
					</div>
				)}
			</div>
		</>
	);
};
