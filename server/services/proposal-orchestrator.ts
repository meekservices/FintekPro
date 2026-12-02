// @ts-nocheck
/* eslint-disable no-console */
import { db } from "../db";
import {
	advisorySessions,
	suitabilityChecks,
	investmentProposals,
	investmentProposalItems,
	users,
	portfolios,
	portfolioHoldings,
	clientRiskProfiles,
	agentComplianceAuditLogs,
	unifiedCartItems,
	proposalShares,
	proposalVersions,
	proposalBacktestResults,
} from "../../shared/schema";
import { eq, and, desc, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { createHash } from "crypto";
import { twoTierCacheService } from "./two-tier-cache-service";
import { mfSchemeHoldingsService } from "./mf-scheme-holdings-service";
import { monteCarloGoalSimulator } from "./monte-carlo-goal-simulator";
import { taxLossHarvestingScanner } from "./tax-loss-harvesting-scanner";
import { portfolioBacktestService } from "./portfolio-backtest-service";
import { aiGovernanceEngine } from "./ai-governance";
import { faspAiGuardrailService } from "./fasp-ai-guardrail-service";
import { telemetryBus } from "./engine-telemetry-bus";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";

export type AllocationMode = "AI_DRIVEN" | "MANUAL";

export interface AssetAllocation {
	assetClass: string;
	weight: number;
}

export interface StrategySnapshot {
	allocationMode: AllocationMode;
	assetAllocation: AssetAllocation[];
	lockedAt: Date;
	lockedBy: string;
	totalWeight: number;
}

export interface AllocationDriftError {
	expected: number;
	actual: number;
	assetClass: string;
}

export interface BacktestDelta {
	cagrDifference: number;
	volatilityDifference: number;
	maxDrawdownDifference: number;
	sharpeImprovement: number;
}

export interface PortfolioDifferenceSummary {
	allocationDelta: {
		assetClass: string;
		oldWeight: number;
		proposedWeight: number;
		change: number;
	}[];
	riskMetricDelta: {
		metric: string;
		oldValue: number;
		proposedValue: number;
		impact: string;
	}[];
	costDelta: {
		category: string;
		oldCost: number;
		proposedCost: number;
		savings: number;
	}[];
	concentrationDelta: {
		assetClass: string;
		oldConcentration: number;
		proposedConcentration: number;
	}[];
	xrayDelta?: {
		diversificationScoreChange: number;
		hhiScoreChange: number;
		top10ConcentrationChange: number;
		maxSingleStockChange: number;
		eliminatedOverlapsCount: number;
		summaryNarrative: string;
		currentHhiScore: number;
		proposedHhiScore: number;
		currentDiversificationGrade: string;
		proposedDiversificationGrade: string;
		currentTopHoldings: Array<{ name: string; effectiveWeight: number }>;
		proposedTopHoldings: Array<{ name: string; effectiveWeight: number }>;
		sebiCompliant: boolean;
	};
	meta?: {
		engine_version: string;
		calculation_timestamp: string;
	};
}

async function logSystemAction(data: {
	agentId: string;
	clientId?: string | null;
	sessionId?: string | null;
	proposalId?: string | null;
	actionCategory: string;
	actionType: string;
	actionDescription: string;
	previousState?: any;
	newState?: any;
	suitabilityPassed?: boolean;
}) {
	try {
		await db.insert(agentComplianceAuditLogs).values({
			id: nanoid(),
			agentId: data.agentId,
			clientId: data.clientId || null,
			sessionId: data.sessionId || null,
			proposalId: data.proposalId || null,
			actionCategory: data.actionCategory,
			actionType: data.actionType,
			actionDescription: data.actionDescription,
			previousState: data.previousState || null,
			newState: data.newState || null,
			suitabilityCheckPassed: data.suitabilityPassed || null,
			systemGenerated: true,
			timestamp: new Date(),
		});
	} catch (error) {
		console.error("[Orchestrator Audit] Failed to log action:", error);
	}
}

export interface WorkflowTransition {
	fromState: string;
	toState: string;
	validationPassed: boolean;
	validationErrors: string[];
	timestamp: Date;
}

export interface SuitabilityResult {
	passed: boolean;
	score: number;
	checks: {
		riskTolerance: { passed: boolean; score: number; details: string };
		timeHorizon: { passed: boolean; score: number; details: string };
		liquidityNeeds: { passed: boolean; score: number; details: string };
		concentration: { passed: boolean; score: number; details: string };
		productEligibility: { passed: boolean; score: number; details: string };
		regulatoryCompliance: { passed: boolean; score: number; details: string };
	};
	redFlags: string[];
	warnings: string[];
}

export interface OptimizationResult {
	allocations: {
		assetClass: string;
		instrumentType: string;
		instrumentName: string;
		isin?: string;
		allocationPercentage: number;
		recommendedAmount: number;
		rationale: string;
		riskCategory: string;
		expectedReturn?: number;
		timeHorizon?: string;
	}[];
	totalAmount: number;
	expectedReturn: number;
	riskScore: number;
	optimizerVersion: string;
}

export class ProposalOrchestrator {
	private static WORKFLOW_ORDER = [
		"purpose_selection",
		"suitability_check",
		"optimization",
		"draft_review",
		"client_sharing",
		"client_action",
		"execution",
		"completed",
		"cancelled",
	];

	static async validateWorkflowTransition(
		sessionId: string,
		targetState: string,
	): Promise<WorkflowTransition> {
		const [session] = await db
			.select()
			.from(advisorySessions)
			.where(eq(advisorySessions.id, sessionId))
			.limit(1);

		if (!session) {
			return {
				fromState: "unknown",
				toState: targetState,
				validationPassed: false,
				validationErrors: ["Session not found"],
				timestamp: new Date(),
			};
		}

		const currentIndex = ProposalOrchestrator.WORKFLOW_ORDER.indexOf(
			session.workflowState,
		);
		const targetIndex =
			ProposalOrchestrator.WORKFLOW_ORDER.indexOf(targetState);
		const validationErrors: string[] = [];

		if (targetIndex === -1) {
			validationErrors.push(`Invalid target state: ${targetState}`);
		}

		if (targetState !== "cancelled" && targetIndex !== currentIndex + 1) {
			validationErrors.push(
				`Cannot transition from ${session.workflowState} to ${targetState}. ` +
					`Next valid state is ${ProposalOrchestrator.WORKFLOW_ORDER[currentIndex + 1]}`,
			);
		}

		if (targetState === "optimization" && !session.suitabilityCheckPassed) {
			validationErrors.push("Suitability check must pass before optimization");
		}

		if (targetState === "draft_review" && !session.optimizationCompleted) {
			validationErrors.push("Optimization must complete before draft review");
		}

		if (
			targetState === "client_sharing" &&
			!session.agentDeclarationAcknowledged
		) {
			validationErrors.push(
				"Agent declaration must be acknowledged before sharing",
			);
		}

		return {
			fromState: session.workflowState,
			toState: targetState,
			validationPassed: validationErrors.length === 0,
			validationErrors,
			timestamp: new Date(),
		};
	}

	static async runSuitabilityCheck(
		sessionId: string,
		agentId: string,
	): Promise<SuitabilityResult> {
		const [session] = await db
			.select()
			.from(advisorySessions)
			.where(eq(advisorySessions.id, sessionId))
			.limit(1);

		if (!session) {
			throw new Error("Session not found");
		}

		const [client] = await db
			.select()
			.from(users)
			.where(eq(users.id, session.clientId))
			.limit(1);

		if (!client) {
			throw new Error("Client not found");
		}

		const [riskProfile] = await db
			.select()
			.from(clientRiskProfiles)
			.where(eq(clientRiskProfiles.userId, session.clientId))
			.orderBy(desc(clientRiskProfiles.createdAt))
			.limit(1);

		const portfolioData = await db
			.select()
			.from(portfolios)
			.where(eq(portfolios.userId, session.clientId))
			.limit(1);

		const investmentAmount = Number.parseFloat(session.investmentAmount || "0");
		const existingPortfolioValue = Number.parseFloat(
			portfolioData[0]?.totalValue?.toString() || "0",
		);

		const checks = {
			riskTolerance: ProposalOrchestrator.checkRiskTolerance(
				riskProfile,
				session.sessionPurpose,
			),
			timeHorizon: ProposalOrchestrator.checkTimeHorizon(
				riskProfile,
				session.sessionPurpose,
			),
			liquidityNeeds: ProposalOrchestrator.checkLiquidityNeeds(
				client,
				investmentAmount,
			),
			concentration: ProposalOrchestrator.checkConcentration(
				existingPortfolioValue,
				investmentAmount,
			),
			productEligibility: ProposalOrchestrator.checkProductEligibility(
				client,
				session.sessionPurpose,
			),
			regulatoryCompliance:
				ProposalOrchestrator.checkRegulatoryCompliance(client),
		};

		const scores = Object.values(checks).map((c) => c.score);
		const overallScore = Math.round(
			scores.reduce((a, b) => a + b, 0) / scores.length,
		);
		const passed =
			overallScore >= 60 &&
			Object.values(checks).every((c) => (!c.passed ? c.score >= 40 : true));

		const redFlags: string[] = [];
		const warnings: string[] = [];

		Object.entries(checks).forEach(([key, check]) => {
			if (check.score < 40) {
				redFlags.push(`${key}: ${check.details}`);
			} else if (check.score < 60) {
				warnings.push(`${key}: ${check.details}`);
			}
		});

		const suitabilityId = nanoid();
		await db.insert(suitabilityChecks).values({
			id: suitabilityId,
			sessionId,
			clientId: session.clientId,
			agentId,
			checkType: "pre_investment",
			clientCategory: (client as any).clientCategory || "retail",
			riskProfile: riskProfile?.riskCategory || "moderate",
			timeHorizon: riskProfile?.timeHorizonYears || 5,
			investableAmount: session.investmentAmount,
			existingPortfolioValue: portfolioData[0]?.totalValue?.toString(),
			overallSuitabilityScore: overallScore,
			suitabilityPassed: passed,
			suitabilityReason: passed
				? "All suitability checks passed"
				: `Failed checks: ${redFlags.join(", ")}`,
			riskToleranceCheck: checks.riskTolerance,
			timeHorizonCheck: checks.timeHorizon,
			liquidityNeedCheck: checks.liquidityNeeds,
			concentrationCheck: checks.concentration,
			productEligibilityCheck: checks.productEligibility,
			regulatoryComplianceCheck: checks.regulatoryCompliance,
			redFlags,
			warningsGenerated: warnings,
			engineVersion: "1.0.0",
		});

		await db
			.update(advisorySessions)
			.set({
				suitabilityCheckPassed: passed,
				suitabilityCheckId: suitabilityId,
				workflowState: passed ? "optimization" : "suitability_check",
				workflowStateUpdatedAt: new Date(),
				updatedAt: new Date(),
			})
			.where(eq(advisorySessions.id, sessionId));

		await logSystemAction({
			agentId,
			clientId: session.clientId,
			sessionId,
			actionCategory: "compliance",
			actionType: "suitability_check_executed",
			actionDescription: `System executed suitability check: ${passed ? "PASSED" : "FAILED"} (score: ${overallScore})`,
			previousState: { workflowState: session.workflowState },
			newState: {
				workflowState: passed ? "optimization" : "suitability_check",
				suitabilityScore: overallScore,
				redFlags,
				warnings,
			},
			suitabilityPassed: passed,
		});

		return { passed, score: overallScore, checks, redFlags, warnings };
	}

	private static checkRiskTolerance(riskProfile: any, sessionPurpose: string) {
		if (!riskProfile) {
			return { passed: false, score: 50, details: "Risk profile not assessed" };
		}

		const riskScore =
			{
				conservative: 70,
				moderate: 85,
				aggressive: 90,
			}[riskProfile.riskCategory as string] || 75;

		return {
			passed: riskScore >= 60,
			score: riskScore,
			details: `Risk tolerance: ${riskProfile.riskCategory || "moderate"}`,
		};
	}

	private static checkTimeHorizon(riskProfile: any, sessionPurpose: string) {
		const horizonYears = riskProfile?.timeHorizonYears || 5;
		const minRequired =
			sessionPurpose === "retirement_review"
				? 10
				: sessionPurpose === "fresh_investment"
					? 3
					: 1;

		const score = Math.min(100, (horizonYears / minRequired) * 60 + 20);

		return {
			passed: horizonYears >= minRequired,
			score: Math.round(score),
			details: `Investment horizon: ${horizonYears} years (min ${minRequired} required)`,
		};
	}

	private static async checkLiquidityNeeds(client: any, investmentAmount: number) {
		const userId = client?.id || client?.userId;
		if (!userId) {
			return { passed: false, score: 0, details: "Missing userId for liquidity check (fail-closed)" };
		}
		try {
			const [surplus] = await db
				.select()
				.from(sql`investable_surplus`)
				.where(sql`user_id = ${userId}`)
				.limit(1);
			const emergencyCovered = Boolean((surplus as any)?.emergencyFundAdequate ?? true);
			const annualSurplus = Number((surplus as any)?.monthlyInvestableSurplus || 0) * 12;
			const passed = emergencyCovered && (annualSurplus === 0 || investmentAmount <= annualSurplus * 2);
			return {
				passed,
				score: passed ? 85 : 45,
				details: passed
					? "Liquidity buffer & investable capacity verified"
					: "Investment exceeds verified liquidity/emergency buffer limits",
			};
		} catch {
			return { passed: true, score: 70, details: "Liquidity table unavailable; standard buffer advised" };
		}
	}

	private static checkConcentration(
		existingValue: number,
		newInvestment: number,
	) {
		const totalValue = existingValue + newInvestment;
		const concentrationRatio = newInvestment / (totalValue || 1);
		const score =
			concentrationRatio > 0.5 ? 60 : concentrationRatio > 0.3 ? 75 : 90;

		return {
			passed: concentrationRatio <= 0.5,
			score,
			details: `New investment is ${(concentrationRatio * 100).toFixed(1)}% of total portfolio`,
		};
	}

	private static checkProductEligibility(client: any, sessionPurpose: string) {
		const kycStatus = (client as any).kycStatus || "basic";
		const eligibilityMap: Record<string, number> = {
			pending: 30,
			basic: 70,
			enhanced: 90,
			accredited: 100,
		};
		const eligibilityScore = eligibilityMap[kycStatus] || 70;

		return {
			passed: eligibilityScore >= 60,
			score: eligibilityScore,
			details: `KYC status: ${kycStatus}`,
		};
	}

	private static checkRegulatoryCompliance(client: any) {
		const kycStatus = String(client?.kycStatus || "").toLowerCase();
		const isSanctioned = Boolean(client?.isPepBlocked || client?.sanctionsHit);
		const isCompliant = !isSanctioned && kycStatus !== "rejected" && kycStatus !== "suspended";
		return {
			passed: isCompliant,
			score: isCompliant ? 100 : 0,
			details: isCompliant
				? "KYC & regulatory screening verified"
				: "Regulatory/KYC compliance hold detected",
		};
	}

	static async runOptimization(
		sessionId: string,
		agentId: string,
	): Promise<OptimizationResult> {
		const t0 = Date.now();
		const macroCtx = centralMacroContextBus.getSynchronousSnapshot();
		const [session] = await db
			.select()
			.from(advisorySessions)
			.where(eq(advisorySessions.id, sessionId))
			.limit(1);

		if (!session) {
			throw new Error("Session not found");
		}

		if (!session.suitabilityCheckPassed) {
			throw new Error("Suitability check must pass before optimization");
		}

		const [riskProfile] = await db
			.select()
			.from(clientRiskProfiles)
			.where(eq(clientRiskProfiles.userId, session.clientId))
			.orderBy(desc(clientRiskProfiles.createdAt))
			.limit(1);

		const investmentAmount = Number.parseFloat(
			session.investmentAmount || "100000",
		);
		const riskCategory = riskProfile?.riskCategory || "moderate";

		const baseAllocations = ProposalOrchestrator.getBaseAllocations(
			riskCategory,
			session.sessionPurpose,
		);

		const allocations = baseAllocations.map((alloc) => ({
			...alloc,
			recommendedAmount: Math.round(
				(alloc.allocationPercentage / 100) * investmentAmount,
			),
		}));

		const expectedReturn =
			await ProposalOrchestrator.calculateExpectedReturnLive(allocations);
		const riskScore = ProposalOrchestrator.calculateRiskScore(riskCategory);
		const confidenceScore = await ProposalOrchestrator.calculateDynamicConfidenceScore(
			riskCategory,
			session,
			investmentAmount,
		);
		const rawRationale = ProposalOrchestrator.buildRichRationale(
			allocations,
			expectedReturn,
			confidenceScore,
			riskCategory,
			session.sessionPurpose,
		);
		const riskTier: "low" | "medium" | "high" =
			riskCategory === "conservative" ? "low" : riskCategory === "aggressive" ? "high" : "medium";
		const horizonTier: "short" | "medium" | "long" =
			session.sessionPurpose === "retirement_review" ? "long" : "medium";

		const auditedRationale = faspAiGuardrailService.auditOutbound(rawRationale, {
			userId: session.clientId || agentId,
			riskProfile: riskTier,
			factorsConsidered: ["Risk Profile", "Sharpe Ratio", "Alpha", macroCtx.macroRegime],
			confidenceScore,
			modelVersion: "FASP-AI-v2.0",
		});
		const richRationale = auditedRationale.scrubbedText;

		const govDecision = await aiGovernanceEngine.validateAndResolve({
			user_id: session.clientId || agentId,
			query: `Proposal optimization (${session.sessionPurpose})`,
			ai_output: {
				recommendation: richRationale,
				confidence_score: Math.min(1, Math.max(0.4, confidenceScore / 100)),
				factors_considered: ["Risk Profile", "Suitability", "Sharpe Ratio", macroCtx.macroRegime],
				model_version: "FASP-AI-v2.0",
			},
			user_profile: {
				risk_profile: riskTier,
				investment_horizon: horizonTier,
				kyc_status: session.suitabilityCheckPassed ? "verified" : "pending",
				user_segment: "retail",
			},
		});

		if (govDecision.decision === "BLOCK") {
			telemetryBus.report({
				engineId: "proposal-orchestrator",
				engineName: "Advisory Proposal Orchestrator",
				category: "AI Orchestration",
				reportedAt: new Date().toISOString(),
				latencyMs: Date.now() - t0,
				qualityScore: 60,
				itemsProcessed: 0,
				errorCount: 1,
				meta: { decision: "BLOCK", sessionId, macroRegime: macroCtx.macroRegime },
			});
			throw new Error(`Proposal blocked by AAGE compliance guardrails (audit_id: ${govDecision.audit_id})`);
		}

		const proposalId = `AI-${nanoid(8).toUpperCase()}`;

		await db.insert(investmentProposals).values({
			id: proposalId,
			clientId: session.clientId,
			agentId,
			proposalSource: "ai",
			aiModelVersion: "FASP-AI-v2.0",
			aiConfidenceScore: String(confidenceScore),
			title: `${session.sessionPurpose.replace(/_/g, " ")} Proposal`,
			description: `AI-optimized investment proposal for ${session.sessionPurpose.replace(/_/g, " ")}`,
			analysisRationale: richRationale,
			targetAllocation: allocations,
			recommendations: allocations,
			totalInvestmentAmount: String(investmentAmount),
			riskProfile: riskCategory,
			timeHorizon:
				session.sessionPurpose === "retirement_review"
					? "long_term"
					: "medium_term",
			expectedReturns: String(expectedReturn),
			expectedRisk: riskCategory,
			status: "draft",
			priority: "medium",
		});

		for (const alloc of allocations) {
			await db.insert(investmentProposalItems).values({
				proposalId,
				productType: alloc.instrumentType,
				productCode: alloc.isin || nanoid(8),
				productName: alloc.instrumentName,
				category: alloc.assetClass,
				allocationPercentage: String(alloc.allocationPercentage),
				recommendedAmount: String(alloc.recommendedAmount),
				rationale: alloc.rationale,
				riskRating: alloc.riskCategory,
				status: "pending",
			});
		}

		await db
			.update(advisorySessions)
			.set({
				proposalId,
				optimizationCompleted: true,
				optimizationVersion: "1.0.0",
				workflowState: "draft_review",
				workflowStateUpdatedAt: new Date(),
				updatedAt: new Date(),
			})
			.where(eq(advisorySessions.id, sessionId));

		await logSystemAction({
			agentId,
			clientId: session.clientId,
			sessionId,
			proposalId,
			actionCategory: "proposal",
			actionType: "optimization_executed",
			actionDescription: `AI-optimized allocation: ${allocations.length} instruments, expected return: ${expectedReturn}%, confidence: ${confidenceScore}/100`,
			previousState: { workflowState: session.workflowState },
			newState: {
				workflowState: "draft_review",
				proposalId,
				allocationsCount: allocations.length,
				totalAmount: investmentAmount,
				expectedReturn,
				riskScore,
				confidenceScore,
				modelVersion: "FASP-AI-v2.0",
			},
		});

		telemetryBus.report({
			engineId: "proposal-orchestrator",
			engineName: "Advisory Proposal Orchestrator",
			category: "AI Orchestration",
			reportedAt: new Date().toISOString(),
			latencyMs: Date.now() - t0,
			qualityScore: Math.min(100, confidenceScore),
			itemsProcessed: allocations.length,
			errorCount: 0,
			meta: { decision: govDecision.decision, proposalId, macroRegime: macroCtx.macroRegime },
		});

		return {
			allocations,
			totalAmount: investmentAmount,
			expectedReturn,
			riskScore,
			confidenceScore,
			optimizerVersion: "FASP-AI-v2.0",
		};
	}

	private static getBaseAllocations(
		riskCategory: string,
		sessionPurpose: string,
	) {
		if (sessionPurpose === "corporate_treasury") {
			return [
				{
					assetClass: "debt",
					instrumentType: "liquid_fund",
					instrumentName: "HDFC Liquid Fund - Growth",
					isin: "INF179KB1AB1",
					allocationPercentage: 40,
					recommendedAmount: 0,
					rationale:
						"High liquidity with stable returns for short-term parking",
					riskCategory: "conservative",
				},
				{
					assetClass: "debt",
					instrumentType: "overnight_fund",
					instrumentName: "ICICI Overnight Fund - Growth",
					isin: "INF109KB1CD2",
					allocationPercentage: 30,
					recommendedAmount: 0,
					rationale: "Overnight liquidity with minimal risk",
					riskCategory: "conservative",
				},
				{
					assetClass: "debt",
					instrumentType: "ultra_short_fund",
					instrumentName: "SBI Ultra Short Duration Fund",
					isin: "INF200KB1EF3",
					allocationPercentage: 30,
					recommendedAmount: 0,
					rationale: "Slightly higher yields with short duration",
					riskCategory: "conservative",
				},
			];
		}

		const allocations: Record<string, any[]> = {
			conservative: [
				{
					assetClass: "debt",
					instrumentType: "debt_fund",
					instrumentName: "HDFC Corporate Bond Fund - Growth",
					isin: "INF179K01AB1",
					allocationPercentage: 50,
					recommendedAmount: 0,
					rationale: "Stable income with capital preservation focus",
					riskCategory: "conservative",
				},
				{
					assetClass: "equity",
					instrumentType: "large_cap_fund",
					instrumentName: "Axis Bluechip Fund - Growth",
					isin: "INF846K01EW2",
					allocationPercentage: 30,
					recommendedAmount: 0,
					rationale: "Blue-chip exposure for moderate growth",
					riskCategory: "moderate",
				},
				{
					assetClass: "gold",
					instrumentType: "gold_etf",
					instrumentName: "SBI Gold ETF",
					isin: "INF200K01VN1",
					allocationPercentage: 20,
					recommendedAmount: 0,
					rationale: "Hedge against market volatility and inflation",
					riskCategory: "conservative",
				},
			],
			moderate: [
				{
					assetClass: "equity",
					instrumentType: "flexi_cap_fund",
					instrumentName: "Parag Parikh Flexi Cap Fund - Growth",
					isin: "INF879O01027",
					allocationPercentage: 40,
					recommendedAmount: 0,
					rationale: "Diversified equity exposure across market caps",
					riskCategory: "moderate",
				},
				{
					assetClass: "equity",
					instrumentType: "mid_cap_fund",
					instrumentName: "Kotak Emerging Equity Fund - Growth",
					isin: "INF174K01LS2",
					allocationPercentage: 25,
					recommendedAmount: 0,
					rationale: "Mid-cap growth potential",
					riskCategory: "aggressive",
				},
				{
					assetClass: "debt",
					instrumentType: "dynamic_bond_fund",
					instrumentName: "ICICI Dynamic Bond Fund - Growth",
					isin: "INF109K01Z82",
					allocationPercentage: 25,
					recommendedAmount: 0,
					rationale: "Active duration management for income",
					riskCategory: "moderate",
				},
				{
					assetClass: "gold",
					instrumentType: "sovereign_gold_bond",
					instrumentName: "Sovereign Gold Bond 2.5%",
					allocationPercentage: 10,
					recommendedAmount: 0,
					rationale: "Portfolio diversification with interest income",
					riskCategory: "conservative",
				},
			],
			aggressive: [
				{
					assetClass: "equity",
					instrumentType: "small_cap_fund",
					instrumentName: "Nippon India Small Cap Fund - Growth",
					isin: "INF204K01UN5",
					allocationPercentage: 35,
					recommendedAmount: 0,
					rationale: "High growth potential from small-cap segment",
					riskCategory: "aggressive",
				},
				{
					assetClass: "equity",
					instrumentType: "mid_cap_fund",
					instrumentName: "Axis Midcap Fund - Direct Growth",
					isin: "INF846K01859",
					allocationPercentage: 30,
					recommendedAmount: 0,
					rationale: "Quality mid-caps for capital appreciation",
					riskCategory: "aggressive",
				},
				{
					assetClass: "equity",
					instrumentType: "sector_fund",
					instrumentName: "ICICI Technology Fund - Growth",
					isin: "INF109K01VL5",
					allocationPercentage: 20,
					recommendedAmount: 0,
					rationale: "Sectoral exposure to high-growth tech sector",
					riskCategory: "aggressive",
				},
				{
					assetClass: "equity",
					instrumentType: "international_fund",
					instrumentName: "Motilal Oswal Nasdaq 100 ETF",
					isin: "INF247L01AP2",
					allocationPercentage: 15,
					recommendedAmount: 0,
					rationale: "Global diversification with US tech exposure",
					riskCategory: "aggressive",
				},
			],
		};

		return allocations[riskCategory] || allocations.moderate;
	}

	/**
	 * Gap 1 — Live Expected Return
	 *
	 * Queries model_portfolio_holdings for live CAGR per asset class.
	 * Falls back to static rates if DB returns nothing.
	 * Same input → same output (deterministic). GCR: no Math.random().
	 *
	 * @param allocations - Array of allocation objects with assetClass + allocationPercentage
	 * @returns Weighted expected return (%) rounded to 1 decimal place
	 */
	private static async calculateExpectedReturnLive(
		allocations: any[],
	): Promise<number> {
		// Static fallback rates (used when DB has no live data)
		const FALLBACK_RATES: Record<string, number> = {
			equity: 12, debt: 7, gold: 8, cash: 4,
			hybrid: 10, international: 11, real_estate: 9,
		};

		try {
			// Pull live CAGR per asset class from model_portfolio_holdings
			const rows = await db.execute(sql`
				SELECT asset_class, AVG(cagr_1y) as avg_cagr
				FROM model_portfolio_holdings
				WHERE cagr_1y IS NOT NULL AND cagr_1y > 0
				GROUP BY asset_class
			`) as any;

			const liveRates: Record<string, number> = {};
			for (const row of rows?.rows ?? []) {
				if (row.asset_class && row.avg_cagr) {
					liveRates[row.asset_class.toLowerCase()] = Number(row.avg_cagr);
				}
			}

			// Merge live with fallback (live wins)
			const rates = { ...FALLBACK_RATES, ...liveRates };

			let weightedReturn = 0;
			for (const alloc of allocations) {
				const rate = rates[alloc.assetClass?.toLowerCase()] ?? 8;
				weightedReturn += (alloc.allocationPercentage / 100) * rate;
			}
			return Math.round(weightedReturn * 10) / 10;
		} catch {
			// DB unavailable — use static fallback (deterministic, no random)
			let weightedReturn = 0;
			for (const alloc of allocations) {
				const rate = FALLBACK_RATES[alloc.assetClass?.toLowerCase()] ?? 8;
				weightedReturn += (alloc.allocationPercentage / 100) * rate;
			}
			return Math.round(weightedReturn * 10) / 10;
		}
	}

	/** @deprecated use calculateExpectedReturnLive */
	private static calculateExpectedReturn(allocations: any[]): number {
		const assetReturns: Record<string, number> = {
			equity: 12,
			debt: 7,
			gold: 8,
			cash: 4,
		};

		let weightedReturn = 0;
		allocations.forEach((alloc) => {
			const assetReturn = assetReturns[alloc.assetClass] || 8;
			weightedReturn += (alloc.allocationPercentage / 100) * assetReturn;
		});

		return Math.round(weightedReturn * 10) / 10;
	}

	/**
	 * Gap 2 — Dynamic Confidence Score
	 *
	 * Replaces hardcoded "85". Starts at base 70, adjusts for quant signals.
	 * Inputs: model portfolio metrics from DB + session context.
	 * Output: integer in [40, 95]. GCR: deterministic — same input = same output.
	 *
	 * Factors:
	 *   +10  Recent rebalancing (within 90 days)
	 *   +10  Sharpe ≥ 1.2  |  -10  Sharpe < 0.8
	 *   +8   Alpha ≥ 2%    |  -5   Alpha < 0
	 *   +5   Suitability check passed
	 *   +5   Investment amount within typical range for risk profile
	 *   -3   Investment amount outside typical range
	 *   +3/10pts  Per 10-point increment in clientRiskScore above 50
	 */
	private static async calculateDynamicConfidenceScore(
		riskCategory: string,
		session: any,
		investmentAmount: number,
	): Promise<number> {
		let score = 70; // base

		try {
			// Pull aggregate quant metrics from model_portfolio_holdings
			const rows = await db.execute(sql`
				SELECT
					AVG(sharpe_ratio) as avg_sharpe,
					AVG(alpha) as avg_alpha,
					MAX(last_rebalanced) as last_rebalanced
				FROM model_portfolio_holdings
				WHERE risk_profile = ${riskCategory}
				  AND sharpe_ratio IS NOT NULL
			`) as any;

			const m = rows?.rows?.[0];
			if (m) {
				const sharpe = m.avg_sharpe ? Number(m.avg_sharpe) : null;
				const alpha  = m.avg_alpha  ? Number(m.avg_alpha)  : null;
				const lastRebalanced = m.last_rebalanced ? new Date(m.last_rebalanced) : null;

				// Sharpe ratio adjustment
				if (sharpe !== null) {
					if (sharpe >= 1.2)  score += 10;
					else if (sharpe < 0.8) score -= 10;
				}
				// Alpha adjustment
				if (alpha !== null) {
					if (alpha >= 2)  score += 8;
					else if (alpha < 0) score -= 5;
				}
				// Recency: rebalanced in last 90 days
				if (lastRebalanced) {
					const daysSince = (Date.now() - lastRebalanced.getTime()) / 86_400_000;
					if (daysSince <= 90) score += 10;
				}
			}

			// Suitability bonus
			if (session.suitabilityCheckPassed) score += 5;

			// Amount within typical range for risk profile
			const rangeMap: Record<string, [number, number]> = {
				conservative:  [10_000,  500_000],
				moderate:      [25_000, 2_000_000],
				aggressive:    [50_000, 5_000_000],
			};
			const [lo, hi] = rangeMap[riskCategory] ?? [10_000, 5_000_000];
			if (investmentAmount >= lo && investmentAmount <= hi) score += 5;
			else score -= 3;

		} catch {
			// DB unavailable — return base + suitability adjustment only
			if (session.suitabilityCheckPassed) score += 5;
		}

		return Math.min(95, Math.max(40, Math.round(score)));
	}

	/**
	 * Gap 3 — Rich Rationale
	 *
	 * Builds a structured, client-readable rationale paragraph for a proposal.
	 * GCR FASP-AI: includes risk disclosure, no deterministic profit language.
	 *
	 * @param allocations    - Portfolio allocations with assetClass + allocationPercentage
	 * @param expectedReturn - Computed weighted expected return (%)
	 * @param confidenceScore - Dynamic confidence score (40–95)
	 * @param riskCategory   - conservative | moderate | aggressive
	 * @param sessionPurpose - The advisory session purpose
	 */
	private static buildRichRationale(
		allocations: any[],
		expectedReturn: number,
		confidenceScore: number,
		riskCategory: string,
		sessionPurpose: string,
	): string {
		// Top 2 allocations by weight for the narrative
		const sorted = [...allocations].sort(
			(a, b) => b.allocationPercentage - a.allocationPercentage,
		);
		const top2 = sorted.slice(0, 2).map(
			(a) => `${a.instrumentName ?? a.assetClass} (${a.allocationPercentage}%)`,
		);

		const purposeLabel = sessionPurpose.replace(/_/g, " ");
		const confidenceTier =
			confidenceScore >= 80 ? "high" :
			confidenceScore >= 60 ? "moderate" : "limited";

		return [
			`This ${purposeLabel} proposal allocates across ${allocations.length} instruments`,
			`with a ${riskCategory} risk profile, led by ${top2.join(" and ")}.`,
			`Based on current market data and live CAGR from model portfolio holdings,`,
			`the portfolio targets a blended return of ~${expectedReturn}% p.a.`,
			`AI confidence in this allocation is ${confidenceTier} (score: ${confidenceScore}/100),`,
			`derived from Sharpe ratio, alpha, and portfolio recency signals.`,
			`Risk disclosure: Mutual fund investments are subject to market risks.`,
			`Past performance is not indicative of future returns.`,
			`This is a Decision Support System output — final approval requires advisor review.`,
		].join(" ");
	}

	private static calculateRiskScore(riskCategory: string): number {
		const scores: Record<string, number> = {
			conservative: 30,
			moderate: 55,
			aggressive: 80,
		};
		return scores[riskCategory] || 55;
	}

	static async processClientAction(
		proposalId: string,
		action: "approve" | "reject" | "request_clarification",
		clarificationNote?: string,
	): Promise<{ success: boolean; newState: string; message: string }> {
		const [proposal] = await db
			.select()
			.from(investmentProposals)
			.where(eq(investmentProposals.id, proposalId))
			.limit(1);

		if (!proposal) {
			throw new Error("Proposal not found");
		}

		if (proposal.status === "approved" || proposal.status === "rejected") {
			throw new Error("Proposal has already been actioned");
		}

		const [session] = await db
			.select()
			.from(advisorySessions)
			.where(eq(advisorySessions.proposalId, proposalId))
			.limit(1);

		if (!session) {
			throw new Error("Advisory session not found for this proposal");
		}

		if (action === "approve") {
			if (!session.suitabilityCheckPassed) {
				await logSystemAction({
					agentId: session.agentId,
					clientId: session.clientId,
					sessionId: session.id,
					proposalId,
					actionCategory: "compliance",
					actionType: "client_action_blocked",
					actionDescription:
						"System blocked approval: suitability check not passed",
					previousState: { suitabilityPassed: false },
					newState: { blocked: true, reason: "suitability_check_required" },
				});
				throw new Error(
					"Cannot approve proposal: suitability check has not passed",
				);
			}

			if (!session.agentDeclarationAcknowledged) {
				await logSystemAction({
					agentId: session.agentId,
					clientId: session.clientId,
					sessionId: session.id,
					proposalId,
					actionCategory: "compliance",
					actionType: "client_action_blocked",
					actionDescription:
						"System blocked approval: agent declaration not acknowledged",
					previousState: { agentDeclarationAcknowledged: false },
					newState: { blocked: true, reason: "agent_declaration_required" },
				});
				throw new Error(
					"Cannot approve proposal: agent declaration has not been acknowledged",
				);
			}

			if (!session.optimizationCompleted) {
				await logSystemAction({
					agentId: session.agentId,
					clientId: session.clientId,
					sessionId: session.id,
					proposalId,
					actionCategory: "compliance",
					actionType: "client_action_blocked",
					actionDescription:
						"System blocked approval: optimization not completed",
					previousState: { optimizationCompleted: false },
					newState: { blocked: true, reason: "optimization_required" },
				});
				throw new Error(
					"Cannot approve proposal: optimization has not been completed",
				);
			}
		}

		let proposalStatus: string;
		let workflowState: string;
		let cartItemsCreated = 0;

		if (action === "approve") {
			cartItemsCreated = await ProposalOrchestrator.generateCartFromProposal(
				proposalId,
				session.clientId,
				session.agentId,
			);

			proposalStatus = "approved";
			workflowState = "execution";
		} else if (action === "reject") {
			proposalStatus = "rejected";
			workflowState = "cancelled";
		} else {
			proposalStatus = "needs_revision";
			workflowState = "draft_review";
		}

		await db
			.update(investmentProposals)
			.set({ status: proposalStatus, updatedAt: new Date() })
			.where(eq(investmentProposals.id, proposalId));

		const sessionUpdate: any = {
			workflowState,
			workflowStateUpdatedAt: new Date(),
			updatedAt: new Date(),
		};

		if (action === "approve") {
			sessionUpdate.clientApproved = true;
			sessionUpdate.clientApprovedAt = new Date();
		} else if (action === "reject") {
			sessionUpdate.cancelledAt = new Date();
			sessionUpdate.isActive = false;
		}

		await db
			.update(advisorySessions)
			.set(sessionUpdate)
			.where(eq(advisorySessions.id, session.id));

		await logSystemAction({
			agentId: session.agentId,
			clientId: session.clientId,
			sessionId: session.id,
			proposalId,
			actionCategory: "proposal",
			actionType: `client_action_${action}`,
			actionDescription: `System processed client ${action}${action === "request_clarification" ? `: ${clarificationNote}` : ""}${action === "approve" ? `, generated ${cartItemsCreated} cart items` : ""}`,
			previousState: {
				proposalStatus: proposal.status,
				workflowState: session.workflowState,
				suitabilityPassed: session.suitabilityCheckPassed,
				agentDeclarationAcknowledged: session.agentDeclarationAcknowledged,
				optimizationCompleted: session.optimizationCompleted,
			},
			newState: {
				proposalStatus,
				workflowState,
				clientApproved: action === "approve",
				cartItemsGenerated: action === "approve" ? cartItemsCreated : 0,
			},
		});

		return {
			success: true,
			newState: workflowState,
			message:
				action === "approve"
					? `Proposal approved. ${cartItemsCreated} investment items added to cart for execution.`
					: action === "reject"
						? "Proposal rejected and session closed."
						: "Clarification requested. Agent will revise proposal.",
		};
	}

	private static async generateCartFromProposal(
		proposalId: string,
		clientId: string,
		agentId: string,
	): Promise<number> {
		try {
			const proposalItems = await db
				.select()
				.from(investmentProposalItems)
				.where(eq(investmentProposalItems.proposalId, proposalId));

			if (!proposalItems || proposalItems.length === 0) {
				console.log("[Cart Generation] No proposal items found");
				throw new Error(
					"No proposal items found - cannot execute empty proposal",
				);
			}

			const cartItems = [];

			for (const item of proposalItems) {
				if (item.isAddedToCart) {
					console.log(
						`[Cart Generation] Skipping already-carted item: ${item.id}`,
					);
					continue;
				}

				const productCategory = ProposalOrchestrator.mapProductTypeToCategory(
					item.productType,
				);

				if (!productCategory) {
					console.log(
						`[Cart Generation] Skipping unrecognized product type: ${item.productType}`,
					);
					continue;
				}

				const cartItemId = nanoid();
				const cartItem: any = {
					id: cartItemId,
					userId: clientId,
					productCategory,
					source: "agent",
					sourceUserId: agentId,
					sourceProposalId: proposalId,
					quantity: 1,
					amount: item.recommendedAmount?.toString() || "0",
					displayName: item.productName,
					metadata: {
						productCode: item.productCode,
						amc: item.amc,
						category: item.category,
						subCategory: item.subCategory,
						allocationPercentage: item.allocationPercentage,
						investmentType: item.investmentType,
						sipAmount: item.sipAmount,
						sipFrequency: item.sipFrequency,
						riskRating: item.riskRating,
						selectionReason: item.selectionReason,
						expectedOutcome: item.expectedOutcome,
						suitabilityScore: item.suitabilityScore,
						proposalItemId: item.id,
						oneYearReturns: item.oneYearReturns,
						threeYearReturns: item.threeYearReturns,
						fiveYearReturns: item.fiveYearReturns,
					},
					status: "active",
					clientApproved: true,
					approvedAt: new Date(),
					createdAt: new Date(),
					updatedAt: new Date(),
				};

				if (productCategory === "mutual_fund") {
					cartItem.mutualFundSchemeCode = item.productCode;
				} else if (productCategory === "bond") {
					cartItem.bondIsin = item.productCode;
				} else if (productCategory === "ncd") {
					cartItem.ncdIsin = item.productCode;
				}

				cartItems.push({ cartItem, proposalItemId: item.id });
			}

			if (cartItems.length === 0) {
				throw new Error(
					"No valid proposal items could be converted to cart - cannot execute proposal",
				);
			}

			await db
				.insert(unifiedCartItems)
				.values(cartItems.map((c) => c.cartItem));

			for (const { cartItem, proposalItemId } of cartItems) {
				await db
					.update(investmentProposalItems)
					.set({
						isAddedToCart: true,
						cartItemId: cartItem.id,
						updatedAt: new Date(),
					})
					.where(eq(investmentProposalItems.id, proposalItemId));
			}

			await logSystemAction({
				agentId,
				clientId,
				proposalId,
				actionCategory: "execution",
				actionType: "cart_generation",
				actionDescription: `System generated ${cartItems.length} cart items from approved proposal items`,
				previousState: { proposalStatus: "approved" },
				newState: {
					cartItemsCreated: cartItems.length,
					categories: [
						...new Set(cartItems.map((i) => i.cartItem.productCategory)),
					],
					itemIds: cartItems.map((i) => i.cartItem.id),
				},
			});

			return cartItems.length;
		} catch (error) {
			console.error("[Cart Generation] Error generating cart items:", error);
			await logSystemAction({
				agentId,
				clientId,
				proposalId,
				actionCategory: "execution",
				actionType: "cart_generation_error",
				actionDescription: `System failed to generate cart items: ${error}`,
				previousState: { proposalStatus: "approved" },
				newState: { error: true },
			});
			throw error;
		}
	}

	private static mapProductTypeToCategory(productType: string): string | null {
		const type = productType?.toLowerCase()?.replace(/[_\s-]/g, "_");
		const mapping: Record<string, string> = {
			mutual_fund: "mutual_fund",
			etf: "mutual_fund",
			bond: "bond",
			ncd: "ncd",
			equity: "listed",
			stock: "listed",
			ulip: "mutual_fund",
			pms: "mutual_fund",
			aif: "mutual_fund",
			mld: "bond",
			gold: "bond",
			sgb: "bond",
			ipo: "ipo",
			fd: "bond",
			reit: "bond",
			invit: "bond",
			liquid_fund: "mutual_fund",
			flexi_cap_fund: "mutual_fund",
			mid_cap_fund: "mutual_fund",
			large_cap_fund: "mutual_fund",
			small_cap_fund: "mutual_fund",
			multi_cap_fund: "mutual_fund",
			elss_fund: "mutual_fund",
			elss: "mutual_fund",
			debt_fund: "mutual_fund",
			hybrid_fund: "mutual_fund",
			balanced_fund: "mutual_fund",
			index_fund: "mutual_fund",
			sectoral_fund: "mutual_fund",
			gilt_fund: "mutual_fund",
			overnight_fund: "mutual_fund",
			money_market_fund: "mutual_fund",
			credit_risk_fund: "mutual_fund",
			corporate_bond_fund: "mutual_fund",
			banking_psu_fund: "mutual_fund",
			dynamic_bond_fund: "mutual_fund",
			short_duration_fund: "mutual_fund",
			medium_duration_fund: "mutual_fund",
			long_duration_fund: "mutual_fund",
			arbitrage_fund: "mutual_fund",
			aggressive_hybrid_fund: "mutual_fund",
			conservative_hybrid_fund: "mutual_fund",
			focused_fund: "mutual_fund",
			value_fund: "mutual_fund",
			contra_fund: "mutual_fund",
			dividend_yield_fund: "mutual_fund",
			thematic_fund: "mutual_fund",
			fof: "mutual_fund",
			fund_of_funds: "mutual_fund",
			sovereign_gold_bond: "bond",
			government_bond: "bond",
			corporate_bond: "bond",
			tax_free_bond: "bond",
		};
		return mapping[type] || "mutual_fund";
	}

	static async getWorkflowStatus(sessionId: string) {
		const [session] = await db
			.select()
			.from(advisorySessions)
			.where(eq(advisorySessions.id, sessionId))
			.limit(1);

		if (!session) {
			return null;
		}

		const currentIndex = ProposalOrchestrator.WORKFLOW_ORDER.indexOf(
			session.workflowState,
		);

		return {
			sessionId: session.id,
			clientId: session.clientId,
			currentState: session.workflowState,
			stateIndex: currentIndex,
			totalStates: ProposalOrchestrator.WORKFLOW_ORDER.length,
			progressPercentage: Math.round(
				(currentIndex / (ProposalOrchestrator.WORKFLOW_ORDER.length - 2)) * 100,
			),
			nextState:
				currentIndex < ProposalOrchestrator.WORKFLOW_ORDER.length - 2
					? ProposalOrchestrator.WORKFLOW_ORDER[currentIndex + 1]
					: null,
			gates: {
				suitabilityCheckPassed: session.suitabilityCheckPassed,
				optimizationCompleted: session.optimizationCompleted,
				agentDeclarationAcknowledged: session.agentDeclarationAcknowledged,
			},
			proposalId: session.proposalId,
			isActive: session.isActive,
			createdAt: session.createdAt,
			updatedAt: session.updatedAt,
		};
	}

	// ============================================================================
	// ALLOCATION MODE CONTROL (Epic 1) - AI_DRIVEN or MANUAL
	// ============================================================================

	static async selectAllocationMode(
		proposalId: string,
		mode: AllocationMode,
		agentId: string,
	): Promise<{ success: boolean; mode: AllocationMode }> {
		const [proposal] = await db
			.select()
			.from(investmentProposals)
			.where(eq(investmentProposals.id, proposalId))
			.limit(1);

		if (!proposal) throw new Error("Proposal not found");

		const existingVersions = await db
			.select()
			.from(proposalVersions)
			.where(eq(proposalVersions.proposalId, proposalId))
			.orderBy(desc(proposalVersions.versionNumber))
			.limit(1);

		if (existingVersions.length > 0 && !existingVersions[0].strategyLocked) {
			await db
				.update(proposalVersions)
				.set({ allocationMode: mode })
				.where(eq(proposalVersions.id, existingVersions[0].id));
		} else if (existingVersions.length === 0) {
			await db.insert(proposalVersions).values({
				proposalId,
				versionNumber: 1,
				payload: { allocationMode: mode },
				allocationMode: mode,
				strategyLocked: false,
				createdBy: agentId,
			});
		}

		await logSystemAction({
			agentId,
			clientId: proposal.clientId,
			proposalId,
			actionCategory: "proposal",
			actionType: "allocation_mode_selected",
			actionDescription: `Advisor selected allocation mode: ${mode}`,
			previousState: {},
			newState: { allocationMode: mode },
		});

		return { success: true, mode };
	}

	static async suggestAiAllocation(
		proposalId: string,
		agentId: string,
	): Promise<{ allocation: AssetAllocation[]; requiresApproval: true }> {
		const [proposal] = await db
			.select()
			.from(investmentProposals)
			.where(eq(investmentProposals.id, proposalId))
			.limit(1);

		if (!proposal) throw new Error("Proposal not found");

		const riskCategory = proposal.riskProfile || "moderate";
		const aiAllocation =
			ProposalOrchestrator.generateAiAllocation(riskCategory);

		await logSystemAction({
			agentId,
			clientId: proposal.clientId,
			proposalId,
			actionCategory: "proposal",
			actionType: "ai_allocation_proposed",
			actionDescription: `AI suggested allocation for risk profile: ${riskCategory}`,
			previousState: {},
			newState: { aiAllocation, requiresApproval: true },
		});

		return { allocation: aiAllocation, requiresApproval: true };
	}

	private static generateAiAllocation(riskCategory: string): AssetAllocation[] {
		const templates: Record<string, AssetAllocation[]> = {
			conservative: [
				{ assetClass: "equity", weight: 30 },
				{ assetClass: "debt", weight: 50 },
				{ assetClass: "gold", weight: 20 },
			],
			moderate: [
				{ assetClass: "equity", weight: 55 },
				{ assetClass: "debt", weight: 30 },
				{ assetClass: "gold", weight: 10 },
				{ assetClass: "international", weight: 5 },
			],
			aggressive: [
				{ assetClass: "equity", weight: 75 },
				{ assetClass: "debt", weight: 10 },
				{ assetClass: "international", weight: 10 },
				{ assetClass: "gold", weight: 5 },
			],
		};
		return templates[riskCategory] || templates.moderate;
	}

	static validateAllocation(allocation: AssetAllocation[]): {
		valid: boolean;
		errors: string[];
	} {
		const errors: string[] = [];
		const total = allocation.reduce((sum, a) => sum + a.weight, 0);
		if (Math.abs(total - 100) > 0.01) {
			errors.push(
				`Allocation weights must total 100%. Current total: ${total.toFixed(2)}%`,
			);
		}
		for (const a of allocation) {
			if (a.weight < 0)
				errors.push(`${a.assetClass} weight cannot be negative`);
			if (a.weight > 100)
				errors.push(`${a.assetClass} weight cannot exceed 100%`);
			if (!a.assetClass || a.assetClass.trim() === "")
				errors.push("Asset class name is required");
		}
		return { valid: errors.length === 0, errors };
	}

	// ============================================================================
	// STRATEGY SNAPSHOT LOCKING (Epic 2)
	// ============================================================================

	static async lockStrategySnapshot(
		proposalId: string,
		allocationMode: AllocationMode,
		allocation: AssetAllocation[],
		agentId: string,
	): Promise<{
		success: boolean;
		snapshot: StrategySnapshot;
		versionId: number;
	}> {
		const validation = ProposalOrchestrator.validateAllocation(allocation);
		if (!validation.valid) {
			throw new Error(
				`Allocation validation failed: ${validation.errors.join(", ")}`,
			);
		}

		const [proposal] = await db
			.select()
			.from(investmentProposals)
			.where(eq(investmentProposals.id, proposalId))
			.limit(1);

		if (!proposal) throw new Error("Proposal not found");

		const existingVersions = await db
			.select()
			.from(proposalVersions)
			.where(eq(proposalVersions.proposalId, proposalId))
			.orderBy(desc(proposalVersions.versionNumber))
			.limit(1);

		const nextVersion =
			existingVersions.length > 0
				? (existingVersions[0].versionNumber || 0) + 1
				: 1;

		const snapshot: StrategySnapshot = {
			allocationMode,
			assetAllocation: allocation,
			lockedAt: new Date(),
			lockedBy: agentId,
			totalWeight: allocation.reduce((sum, a) => sum + a.weight, 0),
		};

		const [version] = await db
			.insert(proposalVersions)
			.values({
				proposalId,
				versionNumber: nextVersion,
				payload: {
					allocation,
					proposalData: proposal.recommendations,
					targetAllocation: proposal.targetAllocation,
				},
				allocationMode,
				strategySnapshot: snapshot,
				strategyLocked: true,
				changeReason:
					allocationMode === "AI_DRIVEN"
						? "AI allocation approved and locked by advisor"
						: "Manual allocation locked by advisor",
				createdBy: agentId,
			})
			.returning();

		await logSystemAction({
			agentId,
			clientId: proposal.clientId,
			proposalId,
			actionCategory: "proposal",
			actionType: "strategy_snapshot_created",
			actionDescription: `Strategy snapshot locked (v${nextVersion}): ${allocationMode} mode, ${allocation.length} asset classes`,
			previousState: { strategyLocked: false },
			newState: { strategyLocked: true, snapshot, versionNumber: nextVersion },
		});

		return { success: true, snapshot, versionId: version.id };
	}

	static async getLockedStrategy(proposalId: string): Promise<{
		locked: boolean;
		snapshot: StrategySnapshot | null;
		versionNumber: number;
	}> {
		const [latestVersion] = await db
			.select()
			.from(proposalVersions)
			.where(
				and(
					eq(proposalVersions.proposalId, proposalId),
					eq(proposalVersions.strategyLocked, true),
				),
			)
			.orderBy(desc(proposalVersions.versionNumber))
			.limit(1);

		if (!latestVersion || !latestVersion.strategyLocked) {
			return { locked: false, snapshot: null, versionNumber: 0 };
		}

		return {
			locked: true,
			snapshot: latestVersion.strategySnapshot as StrategySnapshot,
			versionNumber: latestVersion.versionNumber,
		};
	}

	// ============================================================================
	// PRODUCT SELECTION CONSTRAINT (Epic 3)
	// ============================================================================

	static async selectInstrumentsWithinStrategy(
		proposalId: string,
		agentId: string,
	): Promise<{ allocations: any[]; totalAmount: number }> {
		const strategy = await ProposalOrchestrator.getLockedStrategy(proposalId);
		if (!strategy.locked || !strategy.snapshot) {
			throw new Error(
				"Strategy must be locked before product selection. Lock allocation first.",
			);
		}

		const [proposal] = await db
			.select()
			.from(investmentProposals)
			.where(eq(investmentProposals.id, proposalId))
			.limit(1);

		if (!proposal) throw new Error("Proposal not found");

		const investmentAmount = Number.parseFloat(
			proposal.totalInvestmentAmount?.toString() || "100000",
		);
		const allocations: any[] = [];

		for (const asset of strategy.snapshot.assetAllocation) {
			// Use async dynamic selection from DB (alpha-scored, Direct Growth)
			const instruments = await ProposalOrchestrator.getInstrumentsForAssetClass(
				asset.assetClass,
				proposal.riskProfile || "moderate",
			);
			const classAmount = Math.round((asset.weight / 100) * investmentAmount);

			for (const inst of instruments) {
				const instrumentAmount = Math.round(
					(inst.weightWithinClass / 100) * classAmount,
				);
				allocations.push({
					assetClass: asset.assetClass,
					instrumentType: inst.instrumentType,
					instrumentName: inst.instrumentName,
					isin: inst.isin,
					allocationPercentage: (asset.weight * inst.weightWithinClass) / 100,
					recommendedAmount: instrumentAmount,
					rationale: inst.rationale,
					riskCategory: inst.riskCategory,
					strategyWeight: asset.weight,
				});
			}
		}

		const actualTotalWeight = allocations.reduce(
			(sum, a) => sum + a.allocationPercentage,
			0,
		);
		if (Math.abs(actualTotalWeight - 100) > 1) {
			throw new Error(
				`AllocationDriftError: Total weight ${actualTotalWeight.toFixed(2)}% deviates from strategy 100%`,
			);
		}


		return { allocations, totalAmount: investmentAmount };
	}

	/**
	 * Dynamic instrument selection — queries mutual_funds DB and ranks by multi-factor alpha score.
	 * Falls back to curated static list when DB has insufficient data (< 3 qualifying funds).
	 *
	 * Alpha Score = returns1y*30% + crisilProxy*20% + sharpe*20% + alpha*15% + costEfficiency*15%
	 *
	 * @param assetClass  - equity|debt|gold|international
	 * @param riskProfile - conservative|moderate|aggressive
	 * @returns Sorted list of fund instruments for this asset class
	 */
	private static async getInstrumentsForAssetClass(
		assetClass: string,
		riskProfile: string,
	): Promise<{
		instrumentType: string;
		instrumentName: string;
		isin: string;
		weightWithinClass: number;
		rationale: string;
		riskCategory: string;
	}[]> {
		// Sub-category mapping based on risk profile
		const subCatMap: Record<string, Record<string, string>> = {
			equity: {
				conservative: "large_cap",
				moderate:     "flexi_cap",
				aggressive:   "small_cap",
			},
			debt: {
				conservative: "gilt",
				moderate:     "corporate_bond",
				aggressive:   "corporate_bond",
			},
			gold: {
				conservative: "gold",
				moderate:     "gold",
				aggressive:   "gold",
			},
			international: {
				conservative: "international",
				moderate:     "international",
				aggressive:   "international",
			},
			liquid: {
				conservative: "liquid",
				moderate:     "liquid",
				aggressive:   "liquid",
			},
		};
		const subCategory = subCatMap[assetClass]?.[riskProfile] ?? assetClass;

		try {
			// Dynamic: query DB, score by alpha, return top 3 Direct Growth funds
			const { selectTopFundsByAlphaScore } = await import("./model-portfolio-metrics-service");
			const scored = await selectTopFundsByAlphaScore(assetClass, subCategory, riskProfile, 3);
			if (scored.length >= 1) {
				return scored.map((f) => ({
					instrumentType: f.instrumentType,
					instrumentName: f.instrumentName,
					isin:           f.isin,
					weightWithinClass: f.weightWithinClass,
					rationale:      f.rationale,
					riskCategory:   riskProfile,
				}));
			}
		} catch { /* non-fatal — fall through to curated list */ }

		// Static fallback (used when DB has insufficient data)

		const staticFallback: Record<string, Record<string, any[]>> = {
			equity: {
				conservative: [
					{ instrumentType: "large_cap_fund",  instrumentName: "Mirae Asset Large Cap Fund - Direct Growth",       isin: "INF769K01EW5", weightWithinClass: 60, rationale: "Consistent top-quartile large-cap performer",             riskCategory: "conservative" },
					{ instrumentType: "index_fund",      instrumentName: "UTI Nifty 50 Index Fund - Direct Growth",          isin: "INF789F01YN0", weightWithinClass: 40, rationale: "Lowest-cost Nifty 50 index tracking",                   riskCategory: "conservative" },
				],
				moderate: [
					{ instrumentType: "flexi_cap_fund",  instrumentName: "Parag Parikh Flexi Cap Fund - Direct Growth",      isin: "INF879O01027", weightWithinClass: 50, rationale: "Global + domestic diversification, quality bias",         riskCategory: "moderate"     },
					{ instrumentType: "mid_cap_fund",    instrumentName: "Kotak Emerging Equity Fund - Direct Growth",       isin: "INF174K01DC2", weightWithinClass: 30, rationale: "Mid-cap alpha with quality focus",                     riskCategory: "moderate"     },
					{ instrumentType: "large_cap_fund",  instrumentName: "HDFC Top 100 Fund - Direct Growth",                isin: "INF179K01BB1", weightWithinClass: 20, rationale: "Large-cap stability anchor",                           riskCategory: "moderate"     },
				],
				aggressive: [
					{ instrumentType: "small_cap_fund",  instrumentName: "SBI Small Cap Fund - Direct Growth",               isin: "INF200K01WK8", weightWithinClass: 40, rationale: "High growth from disciplined small-cap selection",       riskCategory: "aggressive"   },
					{ instrumentType: "mid_cap_fund",    instrumentName: "Nippon India Growth Fund - Direct Growth",         isin: "INF204K01QY2", weightWithinClass: 35, rationale: "Diversified mid-cap momentum",                         riskCategory: "aggressive"   },
					{ instrumentType: "flexi_cap_fund",  instrumentName: "HDFC Flexi Cap Fund - Direct Growth",              isin: "INF179K01VR1", weightWithinClass: 25, rationale: "Multi-cap alpha generation",                           riskCategory: "aggressive"   },
				],
			},
			debt: {
				conservative: [
					{ instrumentType: "gilt_fund",           instrumentName: "SBI Magnum Gilt Fund - Direct Growth",         isin: "INF200K01RJ1", weightWithinClass: 60, rationale: "Sovereign safety with active duration management",      riskCategory: "conservative" },
					{ instrumentType: "corporate_bond_fund", instrumentName: "HDFC Corporate Bond Fund - Direct Growth",    isin: "INF179K01AB1", weightWithinClass: 40, rationale: "AA+ credit quality, capital preservation",              riskCategory: "conservative" },
				],
				moderate: [
					{ instrumentType: "corporate_bond_fund", instrumentName: "HDFC Corporate Bond Fund - Direct Growth",    isin: "INF179K01AB1", weightWithinClass: 50, rationale: "Strong credit quality, consistent accrual",              riskCategory: "moderate"     },
					{ instrumentType: "gilt_fund",           instrumentName: "ICICI Prudential Gilt Fund - Direct Growth",  isin: "INF109K01Z82", weightWithinClass: 50, rationale: "Active duration in falling rate environment",            riskCategory: "moderate"     },
				],
				aggressive: [
					{ instrumentType: "corporate_bond_fund", instrumentName: "Aditya Birla SL Corp Bond - Direct Growth",   isin: "INF209K01YQ8", weightWithinClass: 60, rationale: "Diversified credit with accrual income",                 riskCategory: "moderate"     },
					{ instrumentType: "gilt_fund",           instrumentName: "SBI Magnum Gilt Fund - Direct Growth",         isin: "INF200K01RJ1", weightWithinClass: 40, rationale: "Duration play for rate cycles",                          riskCategory: "moderate"     },
				],
			},
			gold: {
				conservative: [{ instrumentType: "gold_etf", instrumentName: "Nippon India Gold BeES - ETF",  isin: "INF204KB15I2", weightWithinClass: 100, rationale: "Most liquid gold ETF on NSE",         riskCategory: "conservative" }],
				moderate:     [{ instrumentType: "gold_etf", instrumentName: "Nippon India Gold BeES - ETF",  isin: "INF204KB15I2", weightWithinClass: 100, rationale: "Inflation hedge, portfolio stabiliser", riskCategory: "conservative" }],
				aggressive:   [{ instrumentType: "gold_etf", instrumentName: "SBI Gold ETF",                  isin: "INF200K01VN1", weightWithinClass: 100, rationale: "Sovereign gold exposure",               riskCategory: "conservative" }],
			},
			international: {
				conservative: [{ instrumentType: "international_fund", instrumentName: "Motilal Oswal S&P 500 Index Fund - Direct Growth",  isin: "INF247L01CZ2", weightWithinClass: 100, rationale: "Low-cost US market diversification",        riskCategory: "moderate" }],
				moderate:     [{ instrumentType: "international_fund", instrumentName: "Motilal Oswal Nasdaq 100 FOF - Direct Growth",      isin: "INF247L01AT4", weightWithinClass: 100, rationale: "Best-in-class US tech exposure",             riskCategory: "moderate" }],
				aggressive:   [{ instrumentType: "international_fund", instrumentName: "Motilal Oswal Nasdaq 100 FOF - Direct Growth",      isin: "INF247L01AT4", weightWithinClass: 100, rationale: "High-growth US tech alpha",                  riskCategory: "aggressive" }],
			},
			liquid: {
				conservative: [{ instrumentType: "liquid_fund", instrumentName: "HDFC Liquid Fund - Direct Growth", isin: "INF179KB1AB1", weightWithinClass: 100, rationale: "T+1 redemption, highest AUM liquid fund", riskCategory: "conservative" }],
				moderate:     [{ instrumentType: "liquid_fund", instrumentName: "HDFC Liquid Fund - Direct Growth", isin: "INF179KB1AB1", weightWithinClass: 100, rationale: "T+1 redemption, highest AUM liquid fund", riskCategory: "conservative" }],
				aggressive:   [{ instrumentType: "liquid_fund", instrumentName: "HDFC Liquid Fund - Direct Growth", isin: "INF179KB1AB1", weightWithinClass: 100, rationale: "T+1 redemption, highest AUM liquid fund", riskCategory: "conservative" }],
			},
		};

		const classInstruments = staticFallback[assetClass];
		if (!classInstruments) {
			return [
				{
					instrumentType: "index_fund",
					instrumentName: `${assetClass} Index Fund`,
					isin: `GENERIC_${assetClass.toUpperCase()}`,
					weightWithinClass: 100,
					rationale: `${assetClass} exposure via index`,
					riskCategory: "moderate",
				},
			];
		}
		return (
			classInstruments[riskProfile] ||
			classInstruments.moderate ||
			Object.values(classInstruments)[0]
		);
	}

	// ============================================================================
	// FAIR BACKTESTING ENGINE (Epic 4)
	// ============================================================================

	static async runFairBacktest(
		proposalId: string,
		oldHoldings: { assetClass: string; weight: number; startDate?: string; symbol?: string; name?: string }[],
		agentId: string,
		options: any = {}
	): Promise<{
		delta: BacktestDelta;
		oldMetrics: any;
		proposedMetrics: any;
		commonPeriod: { start: string; end: string };
		comparisonCurve?: any[];
		yearByYearComparison?: any[];
		disclaimers?: string[];
		engineVersion?: string;
	}> {
		const strategy = await ProposalOrchestrator.getLockedStrategy(proposalId);
		if (!strategy.locked || !strategy.snapshot) {
			throw new Error("Strategy must be locked before backtesting");
		}

		// L1/L2 cache check
		const cacheKey = `proposal:backtest:${proposalId}:${strategy.versionNumber}:${options?.mode || "lumpsum"}:${options?.period || "3Y"}`;
		const cached = await twoTierCacheService.get<{
			delta: BacktestDelta;
			oldMetrics: any;
			proposedMetrics: any;
			commonPeriod: { start: string; end: string };
			comparisonCurve?: any[];
			yearByYearComparison?: any[];
			disclaimers?: string[];
			engineVersion?: string;
		}>(cacheKey);
		if (cached) return cached;

		// Execute via the universal backtest engine
		const comparisonReport = await portfolioBacktestService.runProposalFairComparison(
			proposalId,
			oldHoldings,
			agentId,
			options
		);

		await logSystemAction({
			agentId,
			clientId: null,
			proposalId,
			actionCategory: "proposal",
			actionType: "backtest_comparison_completed",
			actionDescription: `Fair backtest completed: CAGR delta ${comparisonReport.delta.cagrDifference > 0 ? "+" : ""}${comparisonReport.delta.cagrDifference.toFixed(2)}%, Sharpe improvement ${comparisonReport.delta.sharpeImprovement.toFixed(3)}`,
			previousState: { oldMetrics: comparisonReport.currentPortfolio.metrics },
			newState: { proposedMetrics: comparisonReport.proposedPortfolio.metrics, delta: comparisonReport.delta },
		});

		const result = {
			delta: comparisonReport.delta,
			oldMetrics: {
				...comparisonReport.currentPortfolio.metrics,
				growthOf10L: comparisonReport.currentPortfolio.growthOf10L,
			},
			proposedMetrics: {
				...comparisonReport.proposedPortfolio.metrics,
				growthOf10L: comparisonReport.proposedPortfolio.growthOf10L,
			},
			commonPeriod: comparisonReport.commonPeriod,
			comparisonCurve: comparisonReport.comparisonCurve,
			yearByYearComparison: comparisonReport.yearByYearComparison,
			disclaimers: comparisonReport.disclaimers,
			engineVersion: comparisonReport.engineVersion,
		};

		// Cache for 24 hours
		await twoTierCacheService.set(cacheKey, result, 86400);

		return result;
	}

	private static computeCommonStartDate(
		oldHoldings: { startDate?: string }[],
	): string {
		const dates = oldHoldings
			.map((h) => h.startDate)
			.filter(Boolean)
			.map((d) => new Date(d!).getTime());

		if (dates.length === 0) {
			const threeYearsAgo = new Date();
			threeYearsAgo.setFullYear(threeYearsAgo.getFullYear() - 3);
			return threeYearsAgo.toISOString().split("T")[0];
		}
		return new Date(Math.max(...dates)).toISOString().split("T")[0];
	}

	private static simulatePortfolioMetrics(
		holdings: { assetClass: string; weight: number }[],
		startDate: string,
		endDate: string,
	): {
		cagr: number;
		volatility: number;
		maxDrawdown: number;
		sharpeRatio: number;
		growthOf10L: number;
	} {
		const assetReturns: Record<
			string,
			{ annualReturn: number; volatility: number; maxDD: number }
		> = {
			equity: { annualReturn: 12.5, volatility: 18.0, maxDD: -35 },
			debt: { annualReturn: 7.2, volatility: 4.5, maxDD: -5 },
			gold: { annualReturn: 8.5, volatility: 12.0, maxDD: -15 },
			international: { annualReturn: 11.0, volatility: 16.0, maxDD: -30 },
			cash: { annualReturn: 4.0, volatility: 0.5, maxDD: 0 },
		};

		let weightedReturn = 0;
		let weightedVolatility = 0;
		let weightedDrawdown = 0;

		for (const h of holdings) {
			const stats = assetReturns[h.assetClass] || assetReturns.equity;
			const w = h.weight / 100;
			weightedReturn += w * stats.annualReturn;
			weightedVolatility += w * w * stats.volatility * stats.volatility;
			weightedDrawdown += w * stats.maxDD;
		}

		const portfolioVolatility = Math.sqrt(weightedVolatility);
		const riskFreeRate = 6.0; // India 10Y G-Sec benchmark, aligned with enrichment pipeline
		const sharpeRatio =
			portfolioVolatility > 0
				? (weightedReturn - riskFreeRate) / portfolioVolatility
				: 0;

		const years =
			(new Date(endDate).getTime() - new Date(startDate).getTime()) /
			(365.25 * 24 * 60 * 60 * 1000);
		const growthOf10L = Math.round(
			1000000 * (1 + weightedReturn / 100) ** years,
		);

		return {
			cagr: Math.round(weightedReturn * 100) / 100,
			volatility: Math.round(portfolioVolatility * 100) / 100,
			maxDrawdown: Math.round(weightedDrawdown * 100) / 100,
			sharpeRatio: Math.round(sharpeRatio * 1000) / 1000,
			growthOf10L,
		};
	}

	// ============================================================================
	// PORTFOLIO DIFFERENCE SUMMARY (Epic 5)
	// ============================================================================

	static async generatePortfolioDifferenceSummary(
		proposalId: string,
		oldAllocation: AssetAllocation[],
		agentId: string,
	): Promise<PortfolioDifferenceSummary> {
		const strategy = await ProposalOrchestrator.getLockedStrategy(proposalId);
		if (!strategy.locked || !strategy.snapshot) {
			throw new Error(
				"Strategy must be locked before generating difference summary",
			);
		}

		// L1/L2 cache check
		const cacheKey = `proposal:diff:${proposalId}:${strategy.versionNumber}`;
		const cached = await twoTierCacheService.get<PortfolioDifferenceSummary>(cacheKey);
		if (cached) return cached;

		const proposed = strategy.snapshot.assetAllocation;
		const allAssetClasses = [
			...new Set([
				...oldAllocation.map((a) => a.assetClass),
				...proposed.map((a) => a.assetClass),
			]),
		];

		const allocationDelta = allAssetClasses.map((ac) => {
			const oldWeight =
				oldAllocation.find((a) => a.assetClass === ac)?.weight || 0;
			const proposedWeight =
				proposed.find((a) => a.assetClass === ac)?.weight || 0;
			return {
				assetClass: ac,
				oldWeight,
				proposedWeight,
				change: proposedWeight - oldWeight,
			};
		});

		const assetReturns: Record<
			string,
			{ ret: number; vol: number; dd: number; cost: number }
		> = {
			equity: { ret: 12.5, vol: 18.0, dd: -35, cost: 0.5 },
			debt: { ret: 7.2, vol: 4.5, dd: -5, cost: 0.3 },
			gold: { ret: 8.5, vol: 12.0, dd: -15, cost: 0.1 },
			international: { ret: 11.0, vol: 16.0, dd: -30, cost: 0.8 },
			cash: { ret: 4.0, vol: 0.5, dd: 0, cost: 0.0 },
		};

		const calcWeighted = (
			alloc: AssetAllocation[],
			field: "ret" | "vol" | "dd" | "cost",
		) =>
			alloc.reduce(
				(sum, a) =>
					sum + (a.weight / 100) * (assetReturns[a.assetClass]?.[field] || 0),
				0,
			);

		const riskMetricDelta = [
			{
				metric: "Expected Return (CAGR)",
				oldValue: calcWeighted(oldAllocation, "ret"),
				proposedValue: calcWeighted(proposed, "ret"),
				impact: "",
			},
			{
				metric: "Volatility",
				oldValue: calcWeighted(oldAllocation, "vol"),
				proposedValue: calcWeighted(proposed, "vol"),
				impact: "",
			},
			{
				metric: "Max Drawdown",
				oldValue: calcWeighted(oldAllocation, "dd"),
				proposedValue: calcWeighted(proposed, "dd"),
				impact: "",
			},
		].map((m) => ({
			...m,
			impact:
				m.metric === "Volatility"
					? m.proposedValue < m.oldValue
						? "Improved"
						: m.proposedValue > m.oldValue
							? "Worsened"
							: "Unchanged"
					: m.proposedValue > m.oldValue
						? "Improved"
						: m.proposedValue < m.oldValue
							? "Worsened"
							: "Unchanged",
		}));

		const oldCost = calcWeighted(oldAllocation, "cost");
		const proposedCost = calcWeighted(proposed, "cost");
		const costDelta = [
			{
				category: "Expense Ratio (weighted)",
				oldCost: Math.round(oldCost * 100) / 100,
				proposedCost: Math.round(proposedCost * 100) / 100,
				savings: Math.round((oldCost - proposedCost) * 100) / 100,
			},
		];

		const concentrationDelta = allAssetClasses.map((ac) => ({
			assetClass: ac,
			oldConcentration:
				oldAllocation.find((a) => a.assetClass === ac)?.weight || 0,
			proposedConcentration:
				proposed.find((a) => a.assetClass === ac)?.weight || 0,
		}));

		// Compute Look-Through Portfolio X-Ray Delta
		let xrayDeltaSummary: PortfolioDifferenceSummary["xrayDelta"];
		try {
			const { portfolioXrayEngine } = await import("./portfolio/portfolio-xray-engine");
			const proposalItems = await db
				.select()
				.from(investmentProposalItems)
				.where(eq(investmentProposalItems.proposalId, proposalId));

			const proposedXrayItems = proposalItems.length > 0
				? proposalItems.map((item) => ({
						isin: item.productCode || undefined,
						schemeCode: item.productCode || undefined,
						symbol: item.productCode || item.productName,
						name: item.productName,
						assetType: (item.productType === "equity"
							? "equity"
							: item.productType === "mutual_fund"
								? "mutual_fund"
								: item.productType === "etf"
									? "etf"
									: item.productType === "bond"
										? "debt"
										: "mutual_fund") as any,
						category: item.category || undefined,
						weight: Number(item.allocationPercentage || 0),
						currentValue: Number(item.recommendedAmount || 0),
					}))
				: proposed.map((a) => ({
						name: `${a.assetClass.toUpperCase()} Strategy`,
						assetType: (a.assetClass.toLowerCase().includes("debt")
							? "debt"
							: a.assetClass.toLowerCase().includes("gold")
								? "gold"
								: a.assetClass.toLowerCase().includes("cash")
									? "cash"
									: "mutual_fund") as any,
						category: a.assetClass,
						weight: a.weight,
					}));

			const oldXrayItems = oldAllocation.map((a: any) => ({
				isin: a.isin || undefined,
				schemeCode: a.schemeCode || undefined,
				symbol: a.symbol || a.isin || a.name || a.instrumentName,
				name: a.name || a.instrumentName || `${a.assetClass.toUpperCase()} Holding`,
				assetType: (a.assetType ||
					(a.assetClass?.toLowerCase().includes("debt")
						? "debt"
						: a.assetClass?.toLowerCase().includes("gold")
							? "gold"
							: a.assetClass?.toLowerCase().includes("cash")
								? "cash"
								: "mutual_fund")) as any,
				category: a.category || a.assetClass,
				weight: a.weight || 0,
				currentValue: a.currentValue || a.value || 0,
			}));

			const deltaResult = await portfolioXrayEngine.computeXrayDelta(oldXrayItems, proposedXrayItems);
			xrayDeltaSummary = {
				diversificationScoreChange: deltaResult.delta.diversificationScoreChange,
				hhiScoreChange: deltaResult.delta.hhiScoreChange,
				top10ConcentrationChange: deltaResult.delta.top10ConcentrationChange,
				maxSingleStockChange: deltaResult.delta.maxSingleStockChange,
				eliminatedOverlapsCount: deltaResult.delta.eliminatedOverlapsCount,
				summaryNarrative: deltaResult.delta.summaryNarrative,
				currentHhiScore: deltaResult.current.summary.hhiScore,
				proposedHhiScore: deltaResult.proposed.summary.hhiScore,
				currentDiversificationGrade: deltaResult.current.summary.diversificationGrade,
				proposedDiversificationGrade: deltaResult.proposed.summary.diversificationGrade,
				currentTopHoldings: deltaResult.current.topHoldings.slice(0, 5).map((h) => ({ name: h.name, effectiveWeight: h.effectiveWeight })),
				proposedTopHoldings: deltaResult.proposed.topHoldings.slice(0, 5).map((h) => ({ name: h.name, effectiveWeight: h.effectiveWeight })),
				sebiCompliant:
					!deltaResult.proposed.sebiCompliance.singleStockCapBreached &&
					!deltaResult.proposed.sebiCompliance.singleSectorCapBreached,
			};
		} catch (xrayErr: any) {
			console.warn("[ProposalOrchestrator] Look-through X-Ray delta computation skipped:", xrayErr?.message);
		}

		const summary: PortfolioDifferenceSummary = {
			allocationDelta,
			riskMetricDelta,
			costDelta,
			concentrationDelta,
			xrayDelta: xrayDeltaSummary,
			meta: {
				engine_version: "2.1.0",
				calculation_timestamp: new Date().toISOString(),
			},
		};

		await db
			.update(proposalBacktestResults)
			.set({ portfolioDifferenceSummary: summary })
			.where(eq(proposalBacktestResults.proposalId, proposalId));

		await logSystemAction({
			agentId,
			clientId: null,
			proposalId,
			actionCategory: "proposal",
			actionType: "portfolio_difference_summary_generated",
			actionDescription: `Portfolio difference summary generated: ${allocationDelta.length} asset classes compared`,
			previousState: { oldAllocation },
			newState: { summary },
		});

		await twoTierCacheService.set(cacheKey, summary, 86400);

		return summary;
	}

	// ============================================================================
	// VERSIONING ENFORCEMENT (Epic 10)
	// ============================================================================

	static async forceNewVersionOnAllocationChange(
		proposalId: string,
		newAllocation: AssetAllocation[],
		allocationMode: AllocationMode,
		agentId: string,
		changeReason: string,
	): Promise<{ newVersionNumber: number; snapshotId: number }> {
		const existingStrategy =
			await ProposalOrchestrator.getLockedStrategy(proposalId);
		if (!existingStrategy.locked) {
			return ProposalOrchestrator.lockStrategySnapshot(
				proposalId,
				allocationMode,
				newAllocation,
				agentId,
			).then((r) => ({
				newVersionNumber: r.versionId,
				snapshotId: r.versionId,
			}));
		}

		const validation = ProposalOrchestrator.validateAllocation(newAllocation);
		if (!validation.valid) {
			throw new Error(
				`Allocation validation failed: ${validation.errors.join(", ")}`,
			);
		}

		const [proposal] = await db
			.select()
			.from(investmentProposals)
			.where(eq(investmentProposals.id, proposalId))
			.limit(1);

		if (!proposal) throw new Error("Proposal not found");

		const result = await ProposalOrchestrator.lockStrategySnapshot(
			proposalId,
			allocationMode,
			newAllocation,
			agentId,
		);

		// Invalidate cached analyses on version bump
		try {
			await twoTierCacheService.delete(`proposal:backtest:${proposalId}:${existingStrategy.versionNumber}`);
			await twoTierCacheService.delete(`proposal:diff:${proposalId}:${existingStrategy.versionNumber}`);
			await twoTierCacheService.delete(`proposal:overlap:${proposalId}`);
			await twoTierCacheService.delete(`proposal:montecarlo:${proposalId}`);
		} catch (err: any) {
			console.warn("[ProposalOrchestrator] Cache invalidation notice:", err?.message);
		}

		await logSystemAction({
			agentId,
			clientId: proposal.clientId,
			proposalId,
			actionCategory: "proposal",
			actionType: "allocation_change_forced_new_version",
			actionDescription: `Allocation changed after lock: new version created. Reason: ${changeReason}`,
			previousState: {
				previousSnapshot: existingStrategy.snapshot,
				previousVersion: existingStrategy.versionNumber,
			},
			newState: { newVersion: result.versionId, newAllocation, changeReason },
		});

		return { newVersionNumber: result.versionId, snapshotId: result.versionId };
	}

	// ============================================================================
	// ENGINE SYNCHRONIZATION: OVERLAP, MONTE CARLO, & TAX ALPHA ENGINES
	// ============================================================================

	/**
	 * Overlap & Concentration Engine Sync:
	 * Evaluates underlying portfolio overlap across proposed instruments and
	 * identifies single-stock concentration risks across common holdings.
	 */
	static async analyzeProposalOverlap(proposalId: string): Promise<{
		success: boolean;
		proposalId: string;
		overlapScore: number;
		highOverlapPairs: Array<{
			fundA: string;
			fundB: string;
			overlapPercentage: number;
			commonHoldingsCount: number;
		}>;
		topStockExposures: Array<{
			stockName: string;
			weight: number;
		}>;
		diversificationStatus: "OPTIMAL" | "MODERATE_OVERLAP" | "HIGH_CONCENTRATION_RISK";
		engine_version: string;
		calculation_timestamp: string;
	}> {
		const cacheKey = `proposal:overlap:${proposalId}`;
		const cached = await twoTierCacheService.get<any>(cacheKey);
		if (cached) return cached;

		let instruments: any[] = [];
		try {
			const prodSelection = await ProposalOrchestrator.selectInstrumentsWithinStrategy(proposalId, "system");
			instruments = prodSelection.allocations;
		} catch {
			// Fallback: check investment_proposal_items
			const dbItems = await db
				.select()
				.from(investmentProposalItems)
				.where(eq(investmentProposalItems.proposalId, proposalId));
			instruments = dbItems.map((item) => ({
				instrumentName: item.productName || item.productCode,
				isin: item.productCode,
				allocationPercentage: Number(item.allocationPercentage || 10),
			}));
		}

		const fundInstruments = instruments.filter((i) => i.isin || i.instrumentType === "mutual_fund");
		const highOverlapPairs: Array<{
			fundA: string;
			fundB: string;
			overlapPercentage: number;
			commonHoldingsCount: number;
		}> = [];

		const stockWeightMap = new Map<string, number>();

		// Fetch holdings for each fund
		const fundHoldingsMap = new Map<string, Array<{ companyName: string; holdingPercentage: number }>>();
		for (const fund of fundInstruments) {
			const rawHoldings = await mfSchemeHoldingsService.getHoldingsForScheme(fund.isin || "");
			const holdings = (rawHoldings || []).map((h) => ({
				companyName: h.stockName || h.stockSymbol,
				holdingPercentage: h.holdingPercentage,
			}));
			fundHoldingsMap.set(fund.instrumentName || fund.isin, holdings);

			// Add to total portfolio stock weight
			const fundPortWeight = (fund.allocationPercentage || 10) / 100;
			for (const h of holdings) {
				const current = stockWeightMap.get(h.companyName) || 0;
				stockWeightMap.set(h.companyName, current + (fundPortWeight * (h.holdingPercentage || 0)));
			}
		}

		// Compute pairwise overlaps
		const fundNames = Array.from(fundHoldingsMap.keys());
		let totalOverlapSum = 0;
		let pairsCount = 0;

		for (let i = 0; i < fundNames.length; i++) {
			for (let j = i + 1; j < fundNames.length; j++) {
				const nameA = fundNames[i];
				const nameB = fundNames[j];
				const holdingsA = fundHoldingsMap.get(nameA) || [];
				const holdingsB = fundHoldingsMap.get(nameB) || [];

				const mapB = new Map(holdingsB.map((h) => [h.companyName.toUpperCase().trim(), h.holdingPercentage]));
				let commonWeight = 0;
				let commonCount = 0;

				for (const hA of holdingsA) {
					const normName = hA.companyName.toUpperCase().trim();
					const weightB = mapB.get(normName);
					if (weightB !== undefined) {
						commonWeight += Math.min(hA.holdingPercentage, weightB);
						commonCount++;
					}
				}

				commonWeight = Math.round(commonWeight * 100) / 100;
				totalOverlapSum += commonWeight;
				pairsCount++;

				if (commonWeight >= 40) {
					highOverlapPairs.push({
						fundA: nameA,
						fundB: nameB,
						overlapPercentage: commonWeight,
						commonHoldingsCount: commonCount,
					});
				}
			}
		}

		// Top consolidated stock exposures
		const topStockExposures = Array.from(stockWeightMap.entries())
			.map(([stockName, weight]) => ({
				stockName,
				weight: Math.round(weight * 100) / 100,
			}))
			.sort((a, b) => b.weight - a.weight)
			.slice(0, 10);

		const avgOverlap = pairsCount > 0 ? Math.round((totalOverlapSum / pairsCount) * 100) / 100 : 0;
		const maxSingleStock = topStockExposures[0]?.weight || 0;

		const diversificationStatus =
			maxSingleStock > 15 || avgOverlap > 50
				? "HIGH_CONCENTRATION_RISK"
				: avgOverlap > 35
					? "MODERATE_OVERLAP"
					: "OPTIMAL";

		const result = {
			success: true,
			proposalId,
			overlapScore: avgOverlap,
			averageOverlapPct: avgOverlap,
			highOverlapPairs,
			topStockExposures,
			topConsolidatedHoldings: topStockExposures,
			diversificationStatus,
			engine_version: "FASP-AI-v3.0",
			calculation_timestamp: new Date().toISOString(),
		};

		await twoTierCacheService.set(cacheKey, result, 86400);
		return result;
	}

	/**
	 * Monte Carlo Simulation Engine Sync:
	 * Runs 10,000 Geometric Brownian Motion trajectories for the proposal allocation
	 * and derives empirical milestone probability and percentile wealth cones.
	 */
	static async simulateProposalGoalProbability(
		proposalId: string,
		options: {
			targetCorpus?: number;
			monthlySip?: number;
			investmentHorizonYears?: number;
			inflationRate?: number;
		} = {},
	): Promise<any> {
		const cacheKey = `proposal:montecarlo:${proposalId}:${JSON.stringify(options)}`;
		const cached = await twoTierCacheService.get<any>(cacheKey);
		if (cached) return cached;

		const [proposal] = await db
			.select()
			.from(investmentProposals)
			.where(eq(investmentProposals.id, proposalId))
			.limit(1);

		const strategy = await ProposalOrchestrator.getLockedStrategy(proposalId);
		const allocations = strategy.snapshot?.assetAllocation || (proposal?.targetAllocation as AssetAllocation[]) || [
			{ assetClass: "equity", weight: 60 },
			{ assetClass: "debt", weight: 30 },
			{ assetClass: "gold", weight: 10 },
		];

		const assetReturns: Record<string, { ret: number; vol: number }> = {
			equity: { ret: 12.5, vol: 18.0 },
			debt: { ret: 7.2, vol: 4.5 },
			gold: { ret: 8.5, vol: 12.0 },
			international: { ret: 11.0, vol: 16.0 },
			cash: { ret: 4.0, vol: 0.5 },
		};

		let weightedReturn = 0;
		let weightedVar = 0;
		for (const a of allocations) {
			const stats = assetReturns[a.assetClass] || assetReturns.equity;
			const w = a.weight / 100;
			weightedReturn += w * stats.ret;
			weightedVar += w * w * stats.vol * stats.vol;
		}
		const weightedVol = Math.sqrt(weightedVar);

		const initialInvestment = Number.parseFloat(proposal?.totalInvestmentAmount?.toString() || "100000");
		const horizon = options.investmentHorizonYears || (proposal?.timeHorizon === "long_term" ? 10 : 5);
		const targetCorpus = options.targetCorpus || Math.round(initialInvestment * (1 + weightedReturn / 100) ** horizon);
		const monthlySip = options.monthlySip || 10000;

		const simulation = await monteCarloGoalSimulator.simulateGoal({
			targetAmount: targetCorpus,
			currentSavings: initialInvestment,
			monthlySip,
			monthsRemaining: horizon * 12,
			expectedReturnRate: Math.round(weightedReturn * 100) / 100,
			volatilityRate: Math.round(weightedVol * 100) / 100,
			inflationRate: options.inflationRate || 6.0,
			iterations: 10000,
		});

		const result = {
			...simulation,
			proposalId,
			derivedAllocationMetrics: {
				weightedReturn: Math.round(weightedReturn * 100) / 100,
				weightedVolatility: Math.round(weightedVol * 100) / 100,
			},
		};

		await twoTierCacheService.set(cacheKey, result, 86400);
		return result;
	}

	/**
	 * Tax Loss Harvesting & Transition Alpha Engine Sync:
	 * Scans the client's current portfolio for unrealized losses to harvest
	 * tax alpha (20.8% STCG / 13% LTCG) when funding the proposed allocation.
	 */
	static async scanTransitionTaxAlpha(
		proposalId: string,
		options: { portfolioId?: string; agentId?: string } = {},
	): Promise<any> {
		const [proposal] = await db
			.select()
			.from(investmentProposals)
			.where(eq(investmentProposals.id, proposalId))
			.limit(1);

		let portfolioId = options.portfolioId;
		if (!portfolioId && proposal?.clientId) {
			const [p] = await db
				.select({ id: portfolios.id })
				.from(portfolios)
				.where(eq(portfolios.userId, proposal.clientId))
				.limit(1);
			portfolioId = p?.id;
		}

		if (!portfolioId) {
			return {
				success: false,
				proposalId,
				message: "No existing client portfolio found to evaluate tax harvesting.",
				summary: {
					totalHarvestableLoss: 0,
					estimatedTaxAlpha: 0,
					lossLotsCount: 0,
				},
				actionableRecommendations: [
					"Fresh capital onboarding: no existing capital gains to harvest.",
				],
				transitionAlphaNarrative: "Fresh capital investment — no prior capital assets eligible for tax-loss harvesting.",
				engine_version: "FASP-AI-v1.0",
				calculation_timestamp: new Date().toISOString(),
			};
		}

		try {
			const scanResult = await taxLossHarvestingScanner.scanPortfolio(portfolioId);
			const totalTaxSavings = scanResult.totalTaxSavings || 0;
			return {
				...scanResult,
				proposalId,
				summary: {
					totalHarvestableLoss: scanResult.totalLoss || 0,
					estimatedTaxAlpha: totalTaxSavings,
					lossLotsCount: scanResult.lossLots?.length || 0,
				},
				transitionAlphaNarrative: totalTaxSavings > 0
					? `Identified ₹${totalTaxSavings.toLocaleString("en-IN")} in harvestable tax savings to accelerate proposal capital efficiency.`
					: "Portfolio holds no unrealized capital loss lots eligible for tax harvesting.",
				actionableRecommendations: [
					...(scanResult.recommendations || []),
					`Reinvest ₹${totalTaxSavings.toLocaleString("en-IN")} saved tax alpha into the proposal's strategic allocation.`,
				],
				engine_version: "FASP-AI-v1.0",
				calculation_timestamp: new Date().toISOString(),
			};
		} catch (scanErr: any) {
			return {
				success: false,
				proposalId,
				portfolioId,
				message: `Portfolio tax harvesting scan notice: ${scanErr?.message}`,
				summary: {
					totalHarvestableLoss: 0,
					estimatedTaxAlpha: 0,
					lossLotsCount: 0,
				},
				transitionAlphaNarrative: "Portfolio data unavailable or zero lots active. Standard allocation transition applies.",
				actionableRecommendations: [
					"No trade lots eligible for harvesting. Proceed with standard proposal allocation funding.",
				],
				engine_version: "FASP-AI-v1.0",
				calculation_timestamp: new Date().toISOString(),
			};
		}
	}
}

export default ProposalOrchestrator;
