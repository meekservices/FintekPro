import * as React from "react";
import {
	AlertTriangle,
	CheckCircle2,
	ChevronDown,
	ChevronUp,
	Clock,
	Cpu,
	FileSpreadsheet,
	Scale,
	ShieldAlert,
	ShieldCheck,
	UserCheck,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";

export interface FaspFactorAttribution {
	/** Factor name (e.g., "60d Sharpe Ratio", "Debt-to-Equity", "Duration Convexity"). */
	name: string;
	/** Quantitative or categorical reading used by the model. */
	value?: string | number;
	/** Optional relative weight (0–100%). */
	weightPct?: number;
	/** Directional contribution toward recommendation. */
	impact?: "positive" | "negative" | "neutral";
}

export interface FinancialExplainabilityTrace {
	/** Deterministic engine version string (GCR v1.0 mandatory `engine_version`). */
	engine_version: string;
	/** ISO-8601 calculation timestamp (GCR v1.0 mandatory `calculation_timestamp`). */
	calculation_timestamp: string;
	/** Exact inputs consumed by the pricing or quantitative engine. */
	inputs_used: Record<string, string | number | boolean | null>;
	/** Explicit mathematical formula or methodology applied. */
	formula_applied: string;
	/** Ordered intermediate steps for glass-box auditability. */
	intermediate_steps: Array<{
		step: string;
		expression?: string;
		result: string | number;
	}>;
}

export interface FaspAdvisoryEnvelopeProps {
	/** Non-promissory decision-support headline / recommendation summary. */
	recommendation: string;
	/** Calibrated model confidence score (`0` to `100`). */
	confidence_score: number;
	/** Confidence threshold below which recommendation is downgraded to human RIA/CA review (default `70`). */
	confidenceThreshold?: number;
	/** Factors evaluated by the AI / quantitative engine. */
	factors_considered: Array<string | FaspFactorAttribution>;
	/** Model identifier (FASP-AI v1.0 mandatory `model_version`). */
	model_version: string;
	/** ISO-8601 generation timestamp (FASP-AI v1.0 mandatory `timestamp`). */
	timestamp: string;
	/** Suitability binding: client risk profile. */
	risk_profile: string;
	/** Suitability binding: target investment horizon. */
	investment_horizon: string;
	/** Suitability binding: investor / client segment. */
	user_segment: string;
	/** Optional deterministic calculation explainability trace (GCR v1.0). */
	explainability?: FinancialExplainabilityTrace;
	/** Optional custom children rendered inside the advisory body. */
	children?: React.ReactNode;
	/** Explicit human-confirmation callback — never triggers without user opt-in checkbox. */
	onConfirmDecision?: () => void;
	/** Label for the human-confirmed action button. */
	confirmActionLabel?: string;
	/** Callback to escalate to a SEBI-registered RIA or Chartered Accountant. */
	onRequestHumanAdvisor?: () => void;
	/** Additional CSS classes. */
	className?: string;
}

/**
 * Formats an ISO-8601 timestamp deterministically in UTC for institutional audit logs.
 *
 * @purpose Ensures consistent timestamp formatting across timezones without locale drift.
 * @param iso - ISO-8601 timestamp string.
 * @returns Human-readable UTC timestamp (`YYYY-MM-DD HH:MM:SS UTC`).
 * @edgeCases Returns `"Timestamp unavailable"` if the input string is malformed.
 */
function formatInstitutionalUtc(iso: string): string {
	const parsed = new Date(iso);
	if (Number.isNaN(parsed.getTime())) {
		return "Timestamp unavailable";
	}
	return `${parsed.toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

/**
 * Standardized FASP-AI v1.0 & GCR v1.0 Institutional Decision-Support & Glass-Box Explainability Envelope.
 *
 * @purpose Wraps AI advisory and quantitative outputs in a SEBI/MiFID-aligned governance shell
 *          exposing confidence calibration, suitability bindings (`risk_profile`, `investment_horizon`,
 *          `user_segment`), model & engine provenance, glass-box formula traces, automatic downgrade
 *          below confidence threshold, human-in-the-loop confirmation gate, and mandatory risk disclosures.
 * @param props - `FaspAdvisoryEnvelopeProps` strictly enforcing FASP-AI v1.0 metadata.
 * @returns Institutional governance card with expandable attribution & formula audit drawer.
 * @edgeCases Clamps `confidence_score` to `[0, 100]`, automatically downgrades posture when
 *            `confidence_score < confidenceThreshold`, and blocks action confirmation until explicit consent is checked.
 */
export function FaspAdvisoryEnvelope({
	recommendation,
	confidence_score,
	confidenceThreshold = 70,
	factors_considered,
	model_version,
	timestamp,
	risk_profile,
	investment_horizon,
	user_segment,
	explainability,
	children,
	onConfirmDecision,
	confirmActionLabel = "Proceed to Advisor / User Confirmation",
	onRequestHumanAdvisor,
	className,
}: FaspAdvisoryEnvelopeProps) {
	const [isTraceOpen, setIsTraceOpen] = React.useState(false);
	const [userAcknowledged, setUserAcknowledged] = React.useState(false);
	const confirmCheckboxId = React.useId();

	const clampedConfidence = Math.max(
		0,
		Math.min(100, Number.isFinite(confidence_score) ? confidence_score : 0),
	);
	const isLowConfidence = clampedConfidence < confidenceThreshold;

	const normalizedFactors: FaspFactorAttribution[] = factors_considered.map(
		(factor) => (typeof factor === "string" ? { name: factor } : factor),
	);

	return (
		<Card
			className={cn(
				"border-border/90 bg-card shadow-sm",
				isLowConfidence && "border-amber-500/50",
				className,
			)}
			data-testid="fasp-advisory-envelope"
		>
			<CardHeader className="pb-3 space-y-3 border-b border-border/60 bg-muted/20">
				{/* Governance Provenance Header */}
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex flex-wrap items-center gap-1.5">
						<Badge variant="info" className="gap-1 font-mono text-[10.5px]">
							<Cpu className="h-3 w-3" />
							Decision Support Only
						</Badge>
						<Badge variant="outline" className="font-mono text-[10.5px]">
							Model: {model_version}
						</Badge>
						{explainability?.engine_version && (
							<Badge variant="outline" className="font-mono text-[10.5px]">
								Engine: {explainability.engine_version}
							</Badge>
						)}
					</div>

					<div className="flex items-center gap-2 text-[11px] font-mono text-muted-foreground tabular-nums">
						<Clock className="h-3 w-3" />
						<span>{formatInstitutionalUtc(timestamp)}</span>
					</div>
				</div>

				{/* Suitability Triad + Confidence Calibration */}
				<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
					<div className="flex flex-wrap items-center gap-1.5 text-xs">
						<span className="kpi-label mr-1">Suitability:</span>
						<Badge variant="secondary" className="text-[11px] font-medium">
							Risk: {risk_profile}
						</Badge>
						<Badge variant="secondary" className="text-[11px] font-medium">
							Horizon: {investment_horizon}
						</Badge>
						<Badge variant="secondary" className="text-[11px] font-medium">
							Segment: {user_segment}
						</Badge>
					</div>

					<div
						className="flex items-center gap-2 shrink-0"
						data-testid="fasp-confidence-score"
					>
						<span className="kpi-label">Confidence</span>
						<Badge
							variant={
								isLowConfidence
									? "warning"
									: clampedConfidence >= 85
										? "success"
										: "info"
							}
							className="font-mono tabular-nums text-xs"
						>
							{clampedConfidence.toFixed(0)}%
						</Badge>
					</div>
				</div>
			</CardHeader>

			<CardContent className="pt-4 space-y-4">
				{/* Automatic Downgrade Alert when Confidence < Threshold (FASP-AI v1.0 Mandatory Rule) */}
				{isLowConfidence && (
					<div
						role="alert"
						className="rounded-md border border-amber-500/40 bg-status-warning/60 px-3.5 py-2.5 text-xs text-status-warning-fg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
						data-testid="fasp-low-confidence-banner"
					>
						<div className="flex items-start gap-2">
							<AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
							<div>
								<p className="font-semibold">
									Advisory Downgraded — Human RIA / CA Review Recommended
								</p>
								<p className="opacity-90 mt-0.5">
									Model confidence ({clampedConfidence.toFixed(0)}%) is below
									the {confidenceThreshold}% institutional certainty threshold.
									Consult a certified advisor before acting.
								</p>
							</div>
						</div>
						{onRequestHumanAdvisor && (
							<Button
								type="button"
								size="sm"
								variant="outline"
								onClick={onRequestHumanAdvisor}
								className="h-8 shrink-0 gap-1.5 text-xs border-amber-600/40"
								data-testid="fasp-request-advisor-btn"
							>
								<UserCheck className="h-3.5 w-3.5" />
								Consult RIA / CA
							</Button>
						)}
					</div>
				)}

				{/* Primary Non-Promissory Recommendation */}
				<div className="space-y-1.5">
					<div className="kpi-label flex items-center gap-1.5">
						<Scale className="h-3.5 w-3.5 text-primary" />
						Analytical Assessment
					</div>
					<p className="text-sm leading-relaxed text-foreground font-medium">
						{recommendation}
					</p>
				</div>

				{children && <div>{children}</div>}

				{/* Factors Considered */}
				{normalizedFactors.length > 0 && (
					<div className="space-y-2">
						<div className="kpi-label">
							Factors Considered ({normalizedFactors.length})
						</div>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
							{normalizedFactors.map((factor, idx) => (
								<div
									key={`${factor.name}-${idx}`}
									className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/25 px-2.5 py-1.5 text-xs"
								>
									<span className="truncate font-medium text-foreground">
										{factor.name}
									</span>
									<div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums">
										{factor.value !== undefined && (
											<span className="text-muted-foreground">
												{factor.value}
											</span>
										)}
										{factor.weightPct !== undefined && (
											<Badge
												variant={
													factor.impact === "positive"
														? "success"
														: factor.impact === "negative"
															? "destructive"
															: "outline"
												}
												className="text-[10px] px-1.5 py-0"
											>
												{factor.weightPct}%
											</Badge>
										)}
									</div>
								</div>
							))}
						</div>
					</div>
				)}

				{/* Expandable Glass-Box Calculation & Formula Explainability Layer (GCR v1.0) */}
				{explainability && (
					<div className="rounded-md border border-border/80 bg-muted/15 overflow-hidden">
						<button
							type="button"
							onClick={() => setIsTraceOpen((prev) => !prev)}
							className="w-full px-3 py-2 flex items-center justify-between text-xs font-medium text-foreground hover:bg-muted/40 transition-colors"
							data-testid="fasp-toggle-explainability"
						>
							<span className="flex items-center gap-1.5">
								<FileSpreadsheet className="h-3.5 w-3.5 text-primary" />
								Glass-Box Calculation Audit (Inputs, Formula &amp; Steps)
							</span>
							{isTraceOpen ? (
								<ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
							) : (
								<ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
							)}
						</button>

						{isTraceOpen && (
							<div className="p-3 border-t border-border/70 space-y-3 text-xs">
								<div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-muted-foreground">
									<span>Engine: {explainability.engine_version}</span>
									<span>
										Computed:{" "}
										{formatInstitutionalUtc(
											explainability.calculation_timestamp,
										)}
									</span>
								</div>

								<div>
									<div className="kpi-label mb-1">Formula Applied</div>
									<pre className="rounded bg-background border border-border/70 px-2.5 py-1.5 font-mono text-[11px] text-foreground overflow-x-auto">
										{explainability.formula_applied}
									</pre>
								</div>

								<div>
									<div className="kpi-label mb-1">Inputs Used</div>
									<div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
										{Object.entries(explainability.inputs_used).map(
											([key, val]) => (
												<div
													key={key}
													className="rounded bg-background border border-border/60 px-2 py-1 font-mono text-[11px]"
												>
													<span className="text-muted-foreground">{key}: </span>
													<span className="font-semibold text-foreground tabular-nums">
														{String(val ?? "—")}
													</span>
												</div>
											),
										)}
									</div>
								</div>

								{explainability.intermediate_steps.length > 0 && (
									<div>
										<div className="kpi-label mb-1">Intermediate Steps</div>
										<ol className="space-y-1 font-mono text-[11px]">
											{explainability.intermediate_steps.map((step, sIdx) => (
												<li
													key={`${step.step}-${sIdx}`}
													className="flex items-center justify-between gap-2 rounded bg-background border border-border/60 px-2.5 py-1"
												>
													<span className="text-muted-foreground truncate">
														{sIdx + 1}. {step.step}
														{step.expression ? ` (${step.expression})` : ""}
													</span>
													<span className="font-semibold text-foreground tabular-nums shrink-0">
														{step.result}
													</span>
												</li>
											))}
										</ol>
									</div>
								)}
							</div>
						)}
					</div>
				)}

				{/* Explicit Human-in-the-Loop Confirmation Gate */}
				{onConfirmDecision && (
					<div className="rounded-md border border-border bg-muted/20 p-3 space-y-2.5">
						<div className="flex items-start gap-2.5">
							<Checkbox
								id={confirmCheckboxId}
								checked={userAcknowledged}
								onCheckedChange={(checked) =>
									setUserAcknowledged(checked === true)
								}
								className="mt-0.5"
								data-testid="fasp-human-confirm-checkbox"
							/>
							<label
								htmlFor={confirmCheckboxId}
								className="cursor-pointer text-xs text-muted-foreground leading-relaxed"
							>
								I acknowledge this output is automated decision-support analysis,
								does not guarantee investment returns, and requires my explicit
								confirmation (or certified RIA / CA sign-off) prior to execution.
							</label>
						</div>
						<div className="flex flex-wrap items-center justify-end gap-2">
							{onRequestHumanAdvisor && (
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={onRequestHumanAdvisor}
									className="h-8 text-xs gap-1.5"
								>
									<UserCheck className="h-3.5 w-3.5" />
									Request RIA / CA Review
								</Button>
							)}
							<Button
								type="button"
								size="sm"
								disabled={!userAcknowledged}
								onClick={onConfirmDecision}
								className="h-8 text-xs gap-1.5"
								data-testid="fasp-confirm-decision-btn"
							>
								<CheckCircle2 className="h-3.5 w-3.5" />
								{confirmActionLabel}
							</Button>
						</div>
					</div>
				)}

				{/* Mandatory SEBI & Market Volatility Regulatory Disclosure Footer */}
				<div
					className="pt-2.5 border-t border-border/60 flex items-start gap-2 text-[11px] leading-relaxed text-muted-foreground"
					data-testid="fasp-regulatory-disclaimer"
				>
					<ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5 text-muted-foreground/80" />
					<p>
						<strong className="font-semibold text-foreground/90">
							Regulatory &amp; Market Risk Disclosure:
						</strong>{" "}
						Investments in securities, mutual funds, fixed-income instruments, and
						derivatives are subject to market volatility and liquidity risks. Read
						all scheme and offer documents carefully before investing. Past
						performance and quantitative models are not indicative of future
						returns. FintekPro AI operates strictly as a non-autonomous Decision
						Support System under FASP-AI v1.0 governance.
					</p>
				</div>
			</CardContent>
		</Card>
	);
}

/**
 * Compact inline GCR v1.0 Provenance Pill for deterministic financial & tax calculations.
 *
 * @purpose Surfaces `engine_version` and `calculation_timestamp` inline beside valuation,
 *          tax, XIRR, or margin figures.
 * @param props - `engine_version` and `calculation_timestamp` strings.
 * @returns Compact monospace badge strip.
 * @edgeCases Safely handles invalid ISO dates via `formatInstitutionalUtc`.
 */
export function FinancialCalculationProvenance({
	engine_version,
	calculation_timestamp,
	className,
}: {
	engine_version: string;
	calculation_timestamp: string;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"inline-flex flex-wrap items-center gap-1.5 rounded-md border border-border/70 bg-muted/30 px-2 py-0.5 text-[10.5px] font-mono text-muted-foreground tabular-nums",
				className,
			)}
			data-testid="financial-calculation-provenance"
		>
			<ShieldCheck className="h-3 w-3 text-emerald-500 shrink-0" />
			<span>Engine {engine_version}</span>
			<span className="text-border">·</span>
			<span>{formatInstitutionalUtc(calculation_timestamp)}</span>
		</div>
	);
}
