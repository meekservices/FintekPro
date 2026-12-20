import { useState } from "react";
import { Calculator, Sparkles, CheckCircle2, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { authedFetch } from "@/lib/queryClient";

type CalcTab =
	| "tvm"
	| "bond_duration"
	| "parametric_var"
	| "portfolio_ratios"
	| "credit_underwriting"
	| "dcf_wacc"
	| "option_greeks";

interface CalcResponsePayload {
	engine_version: string;
	calculation_timestamp: string;
	calculator_type: CalcTab;
	formula_applied: string;
	intermediate_steps: string[];
	result: Record<string, string | number>;
}

interface AcademyFinancialCalculatorProps {
	defaultTab?: CalcTab;
}

export function AcademyFinancialCalculator({
	defaultTab = "tvm",
}: AcademyFinancialCalculatorProps) {
	const [activeTab, setActiveTab] = useState<CalcTab>(defaultTab);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [output, setOutput] = useState<CalcResponsePayload | null>(null);

	// TVM state (defaults: ₹25,000/mo SIP for 15 yrs at 12% p.a. = 1%/mo, 180 periods)
	const [tvmSolveFor, setTvmSolveFor] = useState<"fv" | "pv" | "pmt">("fv");
	const [tvmRate, setTvmRate] = useState("1");
	const [tvmPeriods, setTvmPeriods] = useState("180");
	const [tvmPv, setTvmPv] = useState("0");
	const [tvmPmt, setTvmPmt] = useState("25000");
	const [tvmFv, setTvmFv] = useState("10000000");
	const [tvmDue, setTvmDue] = useState(true);

	// Bond Duration state
	const [bondFace, setBondFace] = useState("1000");
	const [bondCoupon, setBondCoupon] = useState("7.5");
	const [bondYtm, setBondYtm] = useState("7.0");
	const [bondYears, setBondYears] = useState("10");
	const [bondShock, setBondShock] = useState("100");

	// Parametric VaR state
	const [varPortfolio, setVarPortfolio] = useState("10000000");
	const [varAnnVol, setVarAnnVol] = useState("19.05");
	const [varConf, setVarConf] = useState<95 | 99>(99);
	const [varHorizon, setVarHorizon] = useState("10");

	// CAPM / Portfolio Ratios state
	const [capmRp, setCapmRp] = useState("15.6");
	const [capmRf, setCapmRf] = useState("7.0");
	const [capmRm, setCapmRm] = useState("13.5");
	const [capmStd, setCapmStd] = useState("14.0");
	const [capmBeta, setCapmBeta] = useState("1.2");

	// Credit Underwriting (EMI / FOIR / DSCR) state
	const [credLoan, setCredLoan] = useState("5000000");
	const [credRate, setCredRate] = useState("8.75");
	const [credMonths, setCredMonths] = useState("240");
	const [credIncome, setCredIncome] = useState("120000");
	const [credExisting, setCredExisting] = useState("15000");
	const [credNoi, setCredNoi] = useState("1200000");

	// WACC & DCF state
	const [dcfRf, setDcfRf] = useState("7.0");
	const [dcfBeta, setDcfBeta] = useState("1.1");
	const [dcfErp, setDcfErp] = useState("6.0");
	const [dcfKd, setDcfKd] = useState("9.0");
	const [dcfTax, setDcfTax] = useState("25");
	const [dcfEqW, setDcfEqW] = useState("70");
	const [dcfFcf, setDcfFcf] = useState("100");
	const [dcfGrow, setDcfGrow] = useState("12");
	const [dcfTermG, setDcfTermG] = useState("5");

	// Option Greeks (Black-Scholes) state
	const [optSpot, setOptSpot] = useState("24000");
	const [optStrike, setOptStrike] = useState("24000");
	const [optTime, setOptTime] = useState("0.25");
	const [optRf, setOptRf] = useState("6.5");
	const [optVol, setOptVol] = useState("16");
	const [optType, setOptType] = useState<"call" | "put">("call");

	const compute = async (tab: CalcTab = activeTab) => {
		setLoading(true);
		setError(null);
		try {
			let body: Record<string, unknown>;
			if (tab === "tvm") {
				body = {
					type: "tvm",
					solveFor: tvmSolveFor,
					ratePctPerPeriod: Number(tvmRate),
					periods: Number(tvmPeriods),
					pv: Number(tvmPv) || 0,
					pmt: Number(tvmPmt) || 0,
					fv: Number(tvmFv) || 0,
					annuityDue: tvmDue,
				};
			} else if (tab === "bond_duration") {
				body = {
					type: "bond_duration",
					faceValue: Number(bondFace),
					couponRatePct: Number(bondCoupon),
					ytmPct: Number(bondYtm),
					yearsToMaturity: Number(bondYears),
					frequency: 2,
					yieldShockBps: Number(bondShock),
				};
			} else if (tab === "parametric_var") {
				body = {
					type: "parametric_var",
					portfolioValue: Number(varPortfolio),
					annualVolatilityPct: Number(varAnnVol),
					confidenceLevel: varConf,
					horizonDays: Number(varHorizon),
					tradingDaysPerYear: 252,
				};
			} else if (tab === "portfolio_ratios") {
				body = {
					type: "portfolio_ratios",
					portfolioReturnPct: Number(capmRp),
					riskFreeRatePct: Number(capmRf),
					marketReturnPct: Number(capmRm),
					portfolioStdDevPct: Number(capmStd),
					portfolioBeta: Number(capmBeta),
				};
			} else if (tab === "credit_underwriting") {
				body = {
					type: "credit_underwriting",
					loanAmount: Number(credLoan),
					annualInterestRatePct: Number(credRate),
					tenureMonths: Number(credMonths),
					monthlyNetIncome: Number(credIncome),
					existingMonthlyObligations: Number(credExisting) || 0,
					annualNetOperatingIncome: Number(credNoi) || undefined,
					maxFoirPct: 50,
				};
			} else if (tab === "dcf_wacc") {
				body = {
					type: "dcf_wacc",
					riskFreeRatePct: Number(dcfRf),
					beta: Number(dcfBeta),
					equityRiskPremiumPct: Number(dcfErp),
					preTaxCostOfDebtPct: Number(dcfKd),
					taxRatePct: Number(dcfTax),
					equityWeightPct: Number(dcfEqW),
					nextYearFcf: Number(dcfFcf),
					explicitGrowthPct: Number(dcfGrow),
					explicitYears: 5,
					terminalGrowthPct: Number(dcfTermG),
				};
			} else {
				body = {
					type: "option_greeks",
					spotPrice: Number(optSpot),
					strikePrice: Number(optStrike),
					timeToExpiryYears: Number(optTime),
					riskFreeRatePct: Number(optRf),
					volatilityPct: Number(optVol),
					optionType: optType,
				};
			}

			const res = await authedFetch("/api/academy/calculator", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.message || "Calculation failed.");
			}
			setOutput(json.data);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Could not compute.");
		} finally {
			setLoading(false);
		}
	};

	return (
		<div className="p-5 rounded-2xl border border-indigo-500/30 bg-card space-y-4">
			<div className="flex items-center justify-between gap-2 flex-wrap">
				<div>
					<h3 className="text-base font-extrabold flex items-center gap-2 text-foreground">
						<Calculator className="h-4 w-4 text-indigo-500" />
						Deterministic Exam Financial Calculator (BA II Plus Style)
					</h3>
					<p className="text-xs text-muted-foreground">
						Verify TVM/SIP, Bond Duration &amp; Convexity, Parametric VaR/ES, and CAPM/Sharpe numericals with step-by-step formulas.
					</p>
				</div>
				<Badge variant="outline" className="font-mono text-[10px] border-indigo-500/40 text-indigo-600 dark:text-indigo-400">
					academy-fin-calc-v1.0.0
				</Badge>
			</div>

			<div className="flex items-center gap-1.5 flex-wrap">
				<span className="text-[10px] font-mono uppercase text-muted-foreground mr-1">
					1-Click Exam Presets:
				</span>
				<button
					type="button"
					onClick={() => {
						setActiveTab("tvm");
						setTvmSolveFor("fv");
						setTvmRate("1");
						setTvmPeriods("180");
						setTvmPv("0");
						setTvmPmt("25000");
						setTvmDue(true);
						setOutput(null);
					}}
					className="px-2 py-1 rounded-md border border-border bg-muted/40 hover:border-indigo-500/50 text-[10px] font-semibold"
				>
					CFP ₹25k SIP (BGN)
				</button>
				<button
					type="button"
					onClick={() => {
						setActiveTab("bond_duration");
						setBondFace("1000");
						setBondCoupon("7.5");
						setBondYtm("7.0");
						setBondYears("10");
						setBondShock("100");
						setOutput(null);
					}}
					className="px-2 py-1 rounded-md border border-border bg-muted/40 hover:border-indigo-500/50 text-[10px] font-semibold"
				>
					RBI 10Y G-Sec (+100bps)
				</button>
				<button
					type="button"
					onClick={() => {
						setActiveTab("parametric_var");
						setVarPortfolio("10000000");
						setVarAnnVol("19.05");
						setVarConf(99);
						setVarHorizon("10");
						setOutput(null);
					}}
					className="px-2 py-1 rounded-md border border-border bg-muted/40 hover:border-indigo-500/50 text-[10px] font-semibold"
				>
					FRM Basel 99% 10-Day VaR
				</button>
				<button
					type="button"
					onClick={() => {
						setActiveTab("option_greeks");
						setOptSpot("24000");
						setOptStrike("24000");
						setOptTime("0.25");
						setOptRf("6.5");
						setOptVol("16");
						setOptType("call");
						setOutput(null);
					}}
					className="px-2 py-1 rounded-md border border-border bg-muted/40 hover:border-indigo-500/50 text-[10px] font-semibold"
				>
					NISM VIII ATM Nifty Call
				</button>
			</div>

			<Tabs
				value={activeTab}
				onValueChange={(v) => {
					const next = v as CalcTab;
					setActiveTab(next);
					setOutput(null);
					setError(null);
				}}
			>
				<TabsList className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 h-auto gap-1">
					<TabsTrigger value="tvm" className="text-xs py-1.5">TVM / SIP</TabsTrigger>
					<TabsTrigger value="bond_duration" className="text-xs py-1.5">Duration &amp; Bond</TabsTrigger>
					<TabsTrigger value="parametric_var" className="text-xs py-1.5">VaR &amp; ES</TabsTrigger>
					<TabsTrigger value="portfolio_ratios" className="text-xs py-1.5">CAPM &amp; Sharpe</TabsTrigger>
					<TabsTrigger value="credit_underwriting" className="text-xs py-1.5">EMI / FOIR / DSCR</TabsTrigger>
					<TabsTrigger value="dcf_wacc" className="text-xs py-1.5">WACC &amp; DCF</TabsTrigger>
					<TabsTrigger value="option_greeks" className="text-xs py-1.5">Option Greeks</TabsTrigger>
				</TabsList>

				<TabsContent value="tvm" className="space-y-3 pt-2">
					<div className="flex items-center gap-2 flex-wrap">
						{(["fv", "pv", "pmt"] as const).map((mode) => (
							<Button
								key={mode}
								type="button"
								size="sm"
								variant={tvmSolveFor === mode ? "default" : "outline"}
								className="h-7 text-[11px] font-mono uppercase"
								onClick={() => setTvmSolveFor(mode)}
							>
								Solve {mode}
							</Button>
						))}
						<Button
							type="button"
							size="sm"
							variant="outline"
							className="h-7 text-[11px] ml-auto"
							onClick={() => setTvmDue((d) => !d)}
						>
							Mode: {tvmDue ? "BGN (Annuity Due)" : "END (Ordinary)"}
						</Button>
					</div>
					<div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
						<div className="space-y-1">
							<label htmlFor="calc-tvm-rate" className="text-[11px] font-medium text-muted-foreground">
								Rate % / Period
							</label>
							<Input id="calc-tvm-rate" type="number" step="0.01" value={tvmRate} onChange={(e) => setTvmRate(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-tvm-n" className="text-[11px] font-medium text-muted-foreground">
								Periods (N)
							</label>
							<Input id="calc-tvm-n" type="number" value={tvmPeriods} onChange={(e) => setTvmPeriods(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						{tvmSolveFor !== "pv" && (
							<div className="space-y-1">
								<label htmlFor="calc-tvm-pv" className="text-[11px] font-medium text-muted-foreground">
									Present Value (PV)
								</label>
								<Input id="calc-tvm-pv" type="number" value={tvmPv} onChange={(e) => setTvmPv(e.target.value)} className="h-8 text-xs font-mono" />
							</div>
						)}
						{tvmSolveFor !== "pmt" && (
							<div className="space-y-1">
								<label htmlFor="calc-tvm-pmt" className="text-[11px] font-medium text-muted-foreground">
									Periodic PMT
								</label>
								<Input id="calc-tvm-pmt" type="number" value={tvmPmt} onChange={(e) => setTvmPmt(e.target.value)} className="h-8 text-xs font-mono" />
							</div>
						)}
						{tvmSolveFor !== "fv" && (
							<div className="space-y-1">
								<label htmlFor="calc-tvm-fv" className="text-[11px] font-medium text-muted-foreground">
									Target FV
								</label>
								<Input id="calc-tvm-fv" type="number" value={tvmFv} onChange={(e) => setTvmFv(e.target.value)} className="h-8 text-xs font-mono" />
							</div>
						)}
					</div>
				</TabsContent>

				<TabsContent value="bond_duration" className="space-y-3 pt-2">
					<div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
						<div className="space-y-1">
							<label htmlFor="calc-bond-fv" className="text-[11px] font-medium text-muted-foreground">Face Value</label>
							<Input id="calc-bond-fv" type="number" value={bondFace} onChange={(e) => setBondFace(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-bond-cpn" className="text-[11px] font-medium text-muted-foreground">Coupon %</label>
							<Input id="calc-bond-cpn" type="number" step="0.1" value={bondCoupon} onChange={(e) => setBondCoupon(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-bond-ytm" className="text-[11px] font-medium text-muted-foreground">YTM %</label>
							<Input id="calc-bond-ytm" type="number" step="0.1" value={bondYtm} onChange={(e) => setBondYtm(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-bond-yrs" className="text-[11px] font-medium text-muted-foreground">Years</label>
							<Input id="calc-bond-yrs" type="number" value={bondYears} onChange={(e) => setBondYears(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-bond-bps" className="text-[11px] font-medium text-muted-foreground">ΔYield (bps)</label>
							<Input id="calc-bond-bps" type="number" value={bondShock} onChange={(e) => setBondShock(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
					</div>
				</TabsContent>

				<TabsContent value="parametric_var" className="space-y-3 pt-2">
					<div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
						<div className="space-y-1">
							<label htmlFor="calc-var-val" className="text-[11px] font-medium text-muted-foreground">Portfolio Value</label>
							<Input id="calc-var-val" type="number" value={varPortfolio} onChange={(e) => setVarPortfolio(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-var-vol" className="text-[11px] font-medium text-muted-foreground">Annual Vol %</label>
							<Input id="calc-var-vol" type="number" step="0.01" value={varAnnVol} onChange={(e) => setVarAnnVol(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-var-days" className="text-[11px] font-medium text-muted-foreground">Horizon (Days)</label>
							<Input id="calc-var-days" type="number" value={varHorizon} onChange={(e) => setVarHorizon(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<span className="text-[11px] font-medium text-muted-foreground block">Confidence</span>
							<div className="grid grid-cols-2 gap-1.5">
								<Button type="button" size="sm" variant={varConf === 95 ? "default" : "outline"} className="h-8 text-xs font-mono" onClick={() => setVarConf(95)}>95%</Button>
								<Button type="button" size="sm" variant={varConf === 99 ? "default" : "outline"} className="h-8 text-xs font-mono" onClick={() => setVarConf(99)}>99%</Button>
							</div>
						</div>
					</div>
				</TabsContent>

				<TabsContent value="portfolio_ratios" className="space-y-3 pt-2">
					<div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
						<div className="space-y-1">
							<label htmlFor="calc-capm-rp" className="text-[11px] font-medium text-muted-foreground">Return Rp %</label>
							<Input id="calc-capm-rp" type="number" step="0.1" value={capmRp} onChange={(e) => setCapmRp(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-capm-rf" className="text-[11px] font-medium text-muted-foreground">Risk-Free Rf %</label>
							<Input id="calc-capm-rf" type="number" step="0.1" value={capmRf} onChange={(e) => setCapmRf(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-capm-rm" className="text-[11px] font-medium text-muted-foreground">Market Rm %</label>
							<Input id="calc-capm-rm" type="number" step="0.1" value={capmRm} onChange={(e) => setCapmRm(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-capm-std" className="text-[11px] font-medium text-muted-foreground">Std Dev σ %</label>
							<Input id="calc-capm-std" type="number" step="0.1" value={capmStd} onChange={(e) => setCapmStd(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-capm-beta" className="text-[11px] font-medium text-muted-foreground">Beta (β)</label>
							<Input id="calc-capm-beta" type="number" step="0.05" value={capmBeta} onChange={(e) => setCapmBeta(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
					</div>
				</TabsContent>

				<TabsContent value="credit_underwriting" className="space-y-3 pt-2">
					<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
						<div className="space-y-1">
							<label htmlFor="calc-cred-loan" className="text-[11px] font-medium text-muted-foreground">Loan (₹)</label>
							<Input id="calc-cred-loan" type="number" value={credLoan} onChange={(e) => setCredLoan(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-cred-rate" className="text-[11px] font-medium text-muted-foreground">Rate % p.a.</label>
							<Input id="calc-cred-rate" type="number" step="0.05" value={credRate} onChange={(e) => setCredRate(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-cred-months" className="text-[11px] font-medium text-muted-foreground">Tenure (Mo)</label>
							<Input id="calc-cred-months" type="number" value={credMonths} onChange={(e) => setCredMonths(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-cred-inc" className="text-[11px] font-medium text-muted-foreground">Net Income/Mo</label>
							<Input id="calc-cred-inc" type="number" value={credIncome} onChange={(e) => setCredIncome(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-cred-exist" className="text-[11px] font-medium text-muted-foreground">Existing EMI</label>
							<Input id="calc-cred-exist" type="number" value={credExisting} onChange={(e) => setCredExisting(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-cred-noi" className="text-[11px] font-medium text-muted-foreground">Annual NOI</label>
							<Input id="calc-cred-noi" type="number" value={credNoi} onChange={(e) => setCredNoi(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
					</div>
				</TabsContent>

				<TabsContent value="dcf_wacc" className="space-y-3 pt-2">
					<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
						<div className="space-y-1">
							<label htmlFor="calc-dcf-rf" className="text-[11px] font-medium text-muted-foreground">Rf %</label>
							<Input id="calc-dcf-rf" type="number" step="0.1" value={dcfRf} onChange={(e) => setDcfRf(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-dcf-beta" className="text-[11px] font-medium text-muted-foreground">Beta (β)</label>
							<Input id="calc-dcf-beta" type="number" step="0.05" value={dcfBeta} onChange={(e) => setDcfBeta(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-dcf-erp" className="text-[11px] font-medium text-muted-foreground">ERP %</label>
							<Input id="calc-dcf-erp" type="number" step="0.1" value={dcfErp} onChange={(e) => setDcfErp(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-dcf-kd" className="text-[11px] font-medium text-muted-foreground">Pre-Tax Kd %</label>
							<Input id="calc-dcf-kd" type="number" step="0.1" value={dcfKd} onChange={(e) => setDcfKd(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-dcf-eqw" className="text-[11px] font-medium text-muted-foreground">Equity Wt %</label>
							<Input id="calc-dcf-eqw" type="number" value={dcfEqW} onChange={(e) => setDcfEqW(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-dcf-tax" className="text-[11px] font-medium text-muted-foreground">Tax Rate %</label>
							<Input id="calc-dcf-tax" type="number" value={dcfTax} onChange={(e) => setDcfTax(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-dcf-fcf" className="text-[11px] font-medium text-muted-foreground">Yr-1 FCF (Cr)</label>
							<Input id="calc-dcf-fcf" type="number" value={dcfFcf} onChange={(e) => setDcfFcf(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-dcf-grow" className="text-[11px] font-medium text-muted-foreground">5-Yr Growth %</label>
							<Input id="calc-dcf-grow" type="number" step="0.5" value={dcfGrow} onChange={(e) => setDcfGrow(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-dcf-tg" className="text-[11px] font-medium text-muted-foreground">Terminal g %</label>
							<Input id="calc-dcf-tg" type="number" step="0.25" value={dcfTermG} onChange={(e) => setDcfTermG(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
					</div>
				</TabsContent>

				<TabsContent value="option_greeks" className="space-y-3 pt-2">
					<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
						<div className="space-y-1">
							<label htmlFor="calc-opt-spot" className="text-[11px] font-medium text-muted-foreground">Spot (S)</label>
							<Input id="calc-opt-spot" type="number" value={optSpot} onChange={(e) => setOptSpot(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-opt-strike" className="text-[11px] font-medium text-muted-foreground">Strike (K)</label>
							<Input id="calc-opt-strike" type="number" value={optStrike} onChange={(e) => setOptStrike(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-opt-time" className="text-[11px] font-medium text-muted-foreground">Time (Yrs)</label>
							<Input id="calc-opt-time" type="number" step="0.05" value={optTime} onChange={(e) => setOptTime(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-opt-rf" className="text-[11px] font-medium text-muted-foreground">Risk-Free %</label>
							<Input id="calc-opt-rf" type="number" step="0.1" value={optRf} onChange={(e) => setOptRf(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<label htmlFor="calc-opt-vol" className="text-[11px] font-medium text-muted-foreground">Vol (σ) %</label>
							<Input id="calc-opt-vol" type="number" step="0.5" value={optVol} onChange={(e) => setOptVol(e.target.value)} className="h-8 text-xs font-mono" />
						</div>
						<div className="space-y-1">
							<span className="text-[11px] font-medium text-muted-foreground block">Type</span>
							<div className="grid grid-cols-2 gap-1.5">
								<Button type="button" size="sm" variant={optType === "call" ? "default" : "outline"} className="h-8 text-xs font-mono" onClick={() => setOptType("call")}>Call</Button>
								<Button type="button" size="sm" variant={optType === "put" ? "default" : "outline"} className="h-8 text-xs font-mono" onClick={() => setOptType("put")}>Put</Button>
							</div>
						</div>
					</div>
				</TabsContent>
			</Tabs>

			<div className="flex items-center gap-2">
				<Button
					type="button"
					size="sm"
					disabled={loading}
					onClick={() => compute(activeTab)}
					className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs gap-1.5"
				>
					<Sparkles className="h-3.5 w-3.5" />
					{loading ? "Computing..." : "Compute with Step-by-Step Proof"}
				</Button>
				{output && (
					<Button
						type="button"
						size="sm"
						variant="ghost"
						className="text-xs gap-1"
						onClick={() => setOutput(null)}
					>
						<RotateCcw className="h-3 w-3" />
						Clear
					</Button>
				)}
			</div>

			{error && (
				<div className="p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-xs text-destructive">
					{error}
				</div>
			)}

			{output && (
				<div className="p-4 rounded-xl bg-muted/40 border border-indigo-500/30 space-y-3">
					<div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
						{Object.entries(output.result).map(([key, val]) => (
							<div key={key} className="p-2.5 rounded-lg bg-card border border-border">
								<div className="text-[10px] font-mono uppercase text-muted-foreground truncate">
									{key.replace(/([A-Z])/g, " $1").trim()}
								</div>
								<div className="text-sm font-extrabold font-mono text-indigo-600 dark:text-indigo-400">
									{typeof val === "number" ? val.toLocaleString("en-IN") : String(val)}
								</div>
							</div>
						))}
					</div>
					<div className="text-[11px] font-mono bg-background/80 border border-border rounded-lg px-3 py-2 text-foreground">
						Formula: {output.formula_applied}
					</div>
					<ul className="space-y-1 text-xs text-muted-foreground">
						{output.intermediate_steps.map((step, i) => (
							<li key={`${i}-${step.slice(0, 12)}`} className="flex items-start gap-1.5">
								<CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
								<span>{step}</span>
							</li>
						))}
					</ul>
				</div>
			)}
		</div>
	);
}
