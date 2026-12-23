import React, { useEffect, useState } from "react";
import { AlertTriangle, FileSpreadsheet, LayoutDashboard, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { authedFetch } from "@/lib/queryClient";

interface ITRLiveRegimeBarProps {
	assessmentYear: string;
	taxRegime: "old" | "new";
	priorYearRegime?: "old" | "new";
	isAlreadyFiled?: boolean;
	grossSalary: number;
	housePropertyIncome: number;
	stcg: number;
	ltcg: number;
	otherSourcesIncome: number;
	businessIncome?: number;
	presumptiveSection?: "none" | "44AD" | "44ADA" | "44AE";
	businessTurnover?: number;
	hasBusinessIncome?: boolean;
	deductionsOld: number;
	onToggleRegime: (regime: "old" | "new") => void;
	onOpenCockpit: () => void;
	onOpenComputation: () => void;
	onOpenReview: () => void;
}

function fmtCompact(val: number | null): string {
	if (val === null || !Number.isFinite(val)) return "—";
	return `₹${Math.round(val).toLocaleString("en-IN")}`;
}

export const ITRLiveRegimeBar: React.FC<ITRLiveRegimeBarProps> = ({
	assessmentYear,
	taxRegime,
	priorYearRegime = "new",
	isAlreadyFiled = false,
	grossSalary,
	housePropertyIncome,
	stcg,
	ltcg,
	otherSourcesIncome,
	businessIncome = 0,
	presumptiveSection = "none",
	businessTurnover = 0,
	hasBusinessIncome = false,
	deductionsOld,
	onToggleRegime,
	onOpenCockpit,
	onOpenComputation,
	onOpenReview,
}) => {
	const [newTax, setNewTax] = useState<number | null>(null);
	const [oldTax, setOldTax] = useState<number | null>(null);
	const [loading, setLoading] = useState(false);

	useEffect(() => {
		const timer = setTimeout(async () => {
			setLoading(true);
			try {
				const supportedAy =
					assessmentYear === "2024-25" ||
					assessmentYear === "2025-26" ||
					assessmentYear === "2026-27"
						? assessmentYear
						: "2026-27";
				const resp = await authedFetch("/api/tax/compare-regimes", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						assessmentYear: supportedAy,
						regime: taxRegime,
						entityType: "individual",
						ageCategory: "below_60",
						salary: {
							basicSalary: Math.max(0, grossSalary),
							dearnessAllowance: 0,
							hraReceived: 0,
							rentPaidPerYear: 0,
							isMetroCity: false,
							specialAllowance: 0,
							ltaReceived: 0,
							employerNps80CCD2: 0,
							otherAllowances: 0,
							perquisites: 0,
							professionalTax: 0,
						},
						houseProperty: {
							isSelfOccupied: housePropertyIncome < 0,
							grossAnnualRent: Math.max(0, housePropertyIncome),
							municipalTaxesPaid: 0,
							homeLoanInterestSec24b: Math.max(0, -housePropertyIncome),
						},
						capitalGains: {
							stcgEquity111A: Math.max(0, stcg),
							ltcgEquity112A: Math.max(0, ltcg),
							stcgSlabRate: 0,
							ltcgNormal20: 0,
							ltcgNormal12_5: 0,
						},
						business: {
							netProfit: Math.max(0, businessIncome),
							presumptiveSection,
							grossReceiptsOrTurnover: Math.max(0, businessTurnover),
						},
						otherSources: {
							savingsBankInterest: 0,
							fixedDepositInterest: Math.max(0, otherSourcesIncome),
							dividendIncome: 0,
							familyPension: 0,
							lotteryWinningsSec115BB: 0,
							vdaCryptoSec115BBH: 0,
							anyOtherIncome: 0,
						},
						deductions: {
							section80C: Math.min(150000, Math.max(0, deductionsOld)),
							section80DSelf: 0,
							section80DParents: 0,
							isParentsSeniorCitizen: false,
							section80CCD1B_NPS: 0,
							section80E_EducationLoan: 0,
							section80G_Donations: 0,
							section80TTA_Savings: 0,
							section80TTB_SeniorSavings: 0,
							otherDeductions: Math.max(0, deductionsOld - 150000),
						},
					}),
				});
				if (resp.ok) {
					const json = await resp.json();
					if (json?.success) {
						setNewTax(Number(json.newRegime?.totalTax ?? 0));
						setOldTax(Number(json.oldRegime?.totalTax ?? 0));
					}
				}
			} catch {
				// Leave previous values intact on transient network failure
			} finally {
				setLoading(false);
			}
		}, 350);
		return () => clearTimeout(timer);
	}, [
		assessmentYear,
		taxRegime,
		grossSalary,
		housePropertyIncome,
		stcg,
		ltcg,
		otherSourcesIncome,
		businessIncome,
		presumptiveSection,
		businessTurnover,
		deductionsOld,
	]);

	const lowerRegime =
		newTax !== null && oldTax !== null
			? newTax <= oldTax
				? "new"
				: "old"
			: null;

	return (
		<div className="space-y-2 sticky top-0 z-20 bg-background/95 backdrop-blur border-b py-2 -mx-4 px-4 sm:-mx-6 sm:px-6">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex flex-wrap items-center gap-2">
					<Badge variant="outline" className="text-[11px] font-medium">
						PY Regime: {priorYearRegime === "new" ? "New" : "Old"}
					</Badge>
					<div className="inline-flex items-center rounded-md border bg-muted/40 p-0.5 text-xs">
						<button
							type="button"
							onClick={() => onToggleRegime("new")}
							className={`px-2.5 py-1 rounded transition-colors flex items-center gap-1.5 ${
								taxRegime === "new"
									? "bg-primary text-primary-foreground shadow-sm font-semibold"
									: "text-muted-foreground hover:text-foreground"
							}`}
							data-testid="live-regime-toggle-new"
						>
							<span>New</span>
							<span className="font-mono text-[11px]">
								{loading && newTax === null ? "..." : fmtCompact(newTax)}
							</span>
							{lowerRegime === "new" && (
								<span className="text-[9px] px-1 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-200">
									Lower
								</span>
							)}
						</button>
						<button
							type="button"
							onClick={() => onToggleRegime("old")}
							className={`px-2.5 py-1 rounded transition-colors flex items-center gap-1.5 ${
								taxRegime === "old"
									? "bg-primary text-primary-foreground shadow-sm font-semibold"
									: "text-muted-foreground hover:text-foreground"
							}`}
							data-testid="live-regime-toggle-old"
						>
							<span>Old</span>
							<span className="font-mono text-[11px]">
								{loading && oldTax === null ? "..." : fmtCompact(oldTax)}
							</span>
							{lowerRegime === "old" && (
								<span className="text-[9px] px-1 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-200">
									Lower
								</span>
							)}
						</button>
					</div>
				</div>

				<div className="flex items-center gap-1.5">
					<Button
						variant="ghost"
						size="sm"
						className="h-7 text-xs gap-1"
						onClick={onOpenCockpit}
					>
						<LayoutDashboard className="h-3.5 w-3.5" /> Cockpit
					</Button>
					<Button
						variant="outline"
						size="sm"
						className="h-7 text-xs gap-1"
						onClick={onOpenComputation}
						data-testid="btn-open-computation-studio"
					>
						<FileSpreadsheet className="h-3.5 w-3.5" /> Computation
					</Button>
					<Button
						variant="default"
						size="sm"
						className="h-7 text-xs gap-1"
						onClick={onOpenReview}
					>
						<ShieldCheck className="h-3.5 w-3.5" /> Review & e-File
					</Button>
				</div>
			</div>

			{isAlreadyFiled && (
				<Alert className="py-1.5 border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200">
					<AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
					<AlertDescription className="text-xs">
						You have already filed the IT return for AY {assessmentYear}.
						Updating any data here may overwrite your original return snapshot
						and computation. File a Revised Return u/s 139(5) to preserve the
						original record.
					</AlertDescription>
				</Alert>
			)}

			{hasBusinessIncome && taxRegime === "old" && (
				<Alert className="py-1.5 border-orange-400 bg-orange-50 dark:bg-orange-950/40 text-orange-900 dark:text-orange-200">
					<AlertTriangle className="h-3.5 w-3.5 text-orange-600" />
					<AlertDescription className="text-xs">
						<strong>Form 10-IEA Required (Sec 115BAC(6)):</strong> Taxpayers
						with business or profession income opting into the Old Regime must
						submit Form 10-IEA on/before the Sec 139(1) due date. Re-entry is
						allowed only once in a lifetime.
					</AlertDescription>
				</Alert>
			)}
		</div>
	);
};
