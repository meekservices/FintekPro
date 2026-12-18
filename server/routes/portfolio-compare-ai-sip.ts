// @ts-nocheck
import { Express } from "express";
import { eq } from "drizzle-orm";
import { portfolios } from "@shared/schema";
import { storage } from "../storage";
import { z } from "zod";
import { requireAuth } from "../middleware/roleMiddleware";
import { PortfolioComparisonService } from "../services/portfolio-comparison-service";
import { aiPortfolioService, AI_PORTFOLIO_ENGINE_VERSION } from "../ai-portfolio-service";
import { portfolioXrayEngine } from "../services/portfolio/portfolio-xray-engine";
import { FaspAiGuardrailService } from "../services/fasp-ai-guardrail-service";
import { readDb } from "../db";
import { logger } from "../logger";

export function registerPortfolioCompareAISIPRoutes(app: Express): void {
	app.post("/api/portfolios/compare", async (req: any, res) => {
		try {
			const {
				portfolioIds,
				timePeriod = "1Y",
				benchmarkIndex = "NIFTY_50",
				comparisonType = "comprehensive",
			} = req.body;
			const userId = req.user?.id;

			if (!userId) {
				return res.status(401).json({ error: "Authentication required" });
			}

			if (
				!portfolioIds ||
				!Array.isArray(portfolioIds) ||
				portfolioIds.length < 2
			) {
				return res.status(400).json({
					status: "error",
					error: "At least 2 portfolio IDs are required for comparison",
				});
			}

			if (portfolioIds.length > 5) {
				return res.status(400).json({
					status: "error",
					error: "Maximum 5 portfolios can be compared at once",
				});
			}

			const portfolioComparisonService = new PortfolioComparisonService(
				storage as any,
			);
			const result = await portfolioComparisonService.comparePortfolios(
				portfolioIds,
				userId,
				timePeriod,
				benchmarkIndex,
				comparisonType,
			);

			// Save comparison result
			const comparisonId = await portfolioComparisonService.saveComparison(
				userId,
				portfolioIds,
				result,
				timePeriod,
				benchmarkIndex,
				comparisonType,
			);

			res.json({
				status: "success",
				data: {
					comparisonId,
					...result,
				},
			});
		} catch (error) {
			console.error("Portfolio comparison error:", error);
			res.status(500).json({
				status: "error",
				error: "Failed to compare portfolios. Please try again.",
			});
		}
	});

	app.get("/api/portfolios/compare/:id", async (req, res) => {
		try {
			const { id } = req.params;
			const portfolioComparisonService = new PortfolioComparisonService(
				storage as any,
			);
			const comparison = await portfolioComparisonService.getComparison(id);

			if (!comparison) {
				return res.status(404).json({
					status: "error",
					error: "Comparison not found",
				});
			}

			res.json({
				status: "success",
				data: comparison,
			});
		} catch (error) {
			console.error("Error fetching portfolio comparison:", error);
			res.status(500).json({
				status: "error",
				error: "Failed to fetch comparison",
			});
		}
	});

	app.get("/api/users/:userId/portfolio-comparisons", async (req, res) => {
		try {
			const { userId } = req.params;
			const { limit = 10, offset = 0 } = req.query;
			const portfolioComparisonService = new PortfolioComparisonService(
				storage as any,
			);
			const comparisons =
				await portfolioComparisonService.getUserComparisons(userId);

			res.json({
				status: "success",
				data: comparisons.slice(Number(offset), Number(offset) + Number(limit)),
				pagination: {
					limit: Number(limit),
					offset: Number(offset),
					total: comparisons.length,
				},
			});
		} catch (error) {
			console.error("Error fetching user portfolio comparisons:", error);
			res.status(500).json({
				status: "error",
				error: "Failed to fetch comparisons",
			});
		}
	});

	// AMFI SIP calculator endpoint
	app.get("/api/amfi/sip-calculator", async (req, res) => {
		try {
			const { monthly_investment, tenure_years, expected_return } = req.query;

			const monthlyAmt = Number.parseFloat(String(monthly_investment)) || 5000;
			const tenureYears = Number.parseInt(String(tenure_years)) || 10;
			const annualReturn = Number.parseFloat(String(expected_return)) || 12;

			const monthlyReturn = annualReturn / 12 / 100;
			const totalMonths = tenureYears * 12;

			// SIP Future Value calculation
			const futureValue =
				monthlyAmt *
				((((1 + monthlyReturn) ** totalMonths - 1) / monthlyReturn) *
					(1 + monthlyReturn));
			const totalInvested = monthlyAmt * totalMonths;
			const totalReturns = futureValue - totalInvested;

			const calculation = {
				monthlyInvestment: monthlyAmt,
				tenureYears: tenureYears,
				totalMonths: totalMonths,
				expectedAnnualReturn: annualReturn + "%",
				totalInvested: Math.round(totalInvested),
				totalReturns: Math.round(totalReturns),
				maturityAmount: Math.round(futureValue),
				returnMultiple: (futureValue / totalInvested).toFixed(2) + "x",
			};

			// Year-wise breakdown
			const yearlyBreakdown = [];
			for (let year = 1; year <= tenureYears; year++) {
				const months = year * 12;
				const yearlyValue =
					monthlyAmt *
					((((1 + monthlyReturn) ** months - 1) / monthlyReturn) *
						(1 + monthlyReturn));
				const yearlyInvested = monthlyAmt * months;
				yearlyBreakdown.push({
					year: year,
					invested: Math.round(yearlyInvested),
					value: Math.round(yearlyValue),
					returns: Math.round(yearlyValue - yearlyInvested),
				});
			}

			res.json({
				status: "success",
				calculation,
				yearlyBreakdown,
				lastUpdated: new Date().toISOString(),
			});
		} catch (error) {
			console.error("Error calculating SIP:", error);
			res.status(500).json({
				status: "error",
				error: "Failed to calculate SIP returns",
			});
		}
	});

	app.get(
		"/api/ai/portfolios/:portfolioId/rebalancing-recommendations",
		requireAuth,
		async (req, res) => {
			const t0 = Date.now();
			try {
				const { portfolioId } = req.params;
				const userId = (req as any).user?.id;

				if (!userId) {
					return res.status(401).json({ error: "Authentication required" });
				}

				const portfolio = await storage.getPortfolio(portfolioId);
				if (!portfolio) {
					return res.status(404).json({ error: "Portfolio not found" });
				}

				if (portfolio.userId !== userId) {
					return res
						.status(403)
						.json({ error: "Access denied: Portfolio not owned by user" });
				}

				const rawProfile = (await storage.getUserProfile(userId)) || {};
				const riskRaw = String((rawProfile as any).riskTolerance || "moderate").toLowerCase();
				const userProfile = {
					userId,
					age: Number((rawProfile as any).age) || 35,
					riskTolerance: (riskRaw === "conservative" || riskRaw === "aggressive"
						? riskRaw
						: "moderate") as "conservative" | "moderate" | "aggressive",
					investmentGoals: Array.isArray((rawProfile as any).investmentGoals)
						? (rawProfile as any).investmentGoals
						: ["wealth_creation", "retirement_planning"],
					timeHorizon: Number((rawProfile as any).timeHorizon) || 10,
					monthlyIncome: Number((rawProfile as any).monthlyIncome) || 100000,
				};

				// Live Mark-to-Market enrichment + STCG/LTCG tax lot computation
				const portfolioData = await aiPortfolioService.buildLivePortfolioData(
					portfolioId,
					userId,
				);

				const [aiRecommendations, xray] = await Promise.all([
					aiPortfolioService.generatePortfolioRebalancingRecommendations(
						portfolioData,
						userProfile,
					),
					portfolioXrayEngine
						.computeXray(
							portfolioData.holdings.map((h) => ({
								symbol: h.symbol,
								name: h.name,
								isin: h.isin,
								assetType: h.assetType,
								sector: h.sector,
								currentValue: h.currentValue,
							})),
							{ portfolioId, totalPortfolioValue: portfolioData.totalValue },
						)
						.catch(() => null),
				]);

				logger.info("[AIPortfolioRoutes] Served live MTM rebalancing recommendations", {
					event: "AI_REBALANCE_RECOMMENDATIONS_SERVED",
					user_id: userId,
					portfolio_id: portfolioId,
					holdings_count: portfolioData.holdings.length,
					recommendations_count: aiRecommendations.length,
					latency_ms: Date.now() - t0,
					status: "success",
				});

				res.json({
					success: true,
					data: aiRecommendations,
					portfolioSummary: {
						totalValue: portfolioData.totalValue,
						holdingsCount: portfolioData.holdings.length,
						performance: portfolioData.performance,
						xraySummary: xray?.summary || null,
					},
					meta: {
						timestamp: new Date().toISOString(),
						version: AI_PORTFOLIO_ENGINE_VERSION,
						disclaimer: FaspAiGuardrailService.MANDATORY_DISCLAIMER,
					},
				});
			} catch (error) {
				logger.error("[AIPortfolioRoutes] Failed to generate AI rebalancing recommendations", {
					event: "AI_REBALANCE_RECOMMENDATIONS_ERROR",
					user_id: (req as any).user?.id || "unknown",
					latency_ms: Date.now() - t0,
					status: "error",
					error: error instanceof Error ? error.message : String(error),
				});
				res.status(500).json({
					success: false,
					error_code: "AI_REBALANCE_FAILED",
					error: "Failed to generate AI rebalancing recommendations",
					message: error instanceof Error ? error.message : "Unknown error",
					retryable: true,
				});
			}
		},
	);

	// AI-Powered Investment Proposal Generation
	app.post(
		"/api/ai/portfolios/:portfolioId/investment-proposal",
		requireAuth,
		async (req, res) => {
			const t0 = Date.now();
			try {
				const { portfolioId } = req.params;
				const userId = (req as any).user?.id;

				if (!userId) {
					return res.status(401).json({ error: "Authentication required" });
				}

				// Support both clean JSON body { additionalCapital } and legacy double-wrapped { body: { additionalCapital } }
				const unwrappedBody =
					req.body &&
					typeof req.body === "object" &&
					req.body.body &&
					typeof req.body.body === "object" &&
					req.body.additionalCapital === undefined
						? req.body.body
						: req.body || {};

				const bodySchema = z.object({
					additionalCapital: z.coerce.number().min(0).optional().default(0),
				});

				const validatedBody = bodySchema.parse(unwrappedBody);
				const validatedAdditionalCapital = validatedBody.additionalCapital;

				const portfolio = await storage.getPortfolio(portfolioId);
				if (!portfolio) {
					return res.status(404).json({ error: "Portfolio not found" });
				}

				if (portfolio.userId !== userId) {
					return res
						.status(403)
						.json({ error: "Access denied: Portfolio not owned by user" });
				}

				const rawProfile = (await storage.getUserProfile(userId)) || {};
				const riskRaw = String((rawProfile as any).riskTolerance || "moderate").toLowerCase();
				const userProfile: any = {
					userId,
					age: Number((rawProfile as any).age) || 35,
					riskTolerance:
						riskRaw === "conservative" || riskRaw === "aggressive"
							? riskRaw
							: "moderate",
					investmentGoals: Array.isArray((rawProfile as any).investmentGoals)
						? (rawProfile as any).investmentGoals
						: ["wealth_creation", "retirement_planning"],
					timeHorizon: Number((rawProfile as any).timeHorizon) || 10,
					monthlyIncome: Number((rawProfile as any).monthlyIncome) || 100000,
				};

				const financialGoals = (await storage.getFinancialGoals(userId)) || [];
				if (financialGoals && financialGoals.length > 0) {
					userProfile.financialGoals = financialGoals.map((goal) => ({
						goal: goal.description,
						targetAmount: Number.parseFloat(goal.targetAmount),
						timeframe: goal.targetDate
							? Math.max(
									1,
									Math.ceil(
										(new Date(goal.targetDate).getTime() - Date.now()) /
											(365.25 * 24 * 60 * 60 * 1000),
									),
								)
							: 5,
					}));
				}

				// Build live MTM portfolio data (replacing avgPrice=currentPrice / 0% P&L bug)
				const portfolioData = await aiPortfolioService.buildLivePortfolioData(
					portfolioId,
					userId,
				);

				const aiProposal = await aiPortfolioService.generateInvestmentProposal(
					portfolioData,
					userProfile,
					validatedAdditionalCapital,
				);

				logger.info("[AIPortfolioRoutes] Served governed AI investment proposal", {
					event: "AI_INVESTMENT_PROPOSAL_SERVED",
					user_id: userId,
					portfolio_id: portfolioId,
					additional_capital: validatedAdditionalCapital,
					confidence_score: aiProposal.confidence_score,
					latency_ms: Date.now() - t0,
					status: "success",
				});

				res.json({
					success: true,
					data: aiProposal,
					portfolioSummary: {
						totalValue: portfolioData.totalValue,
						holdingsCount: portfolioData.holdings.length,
						performance: portfolioData.performance,
					},
					meta: {
						timestamp: aiProposal.calculation_timestamp,
						version: aiProposal.engine_version,
						modelVersion: aiProposal.model_version,
						confidenceScore: aiProposal.confidence_score,
						disclaimer: aiProposal.disclaimer,
					},
				});
			} catch (error) {
				logger.error("[AIPortfolioRoutes] Error generating AI investment proposal", {
					event: "AI_INVESTMENT_PROPOSAL_ERROR",
					user_id: (req as any).user?.id || "unknown",
					latency_ms: Date.now() - t0,
					status: "error",
					error: error instanceof Error ? error.message : String(error),
				});
				res.status(500).json({
					success: false,
					error_code: "AI_INVESTMENT_PROPOSAL_FAILED",
					error: "Failed to generate AI investment proposal",
					message: error instanceof Error ? error.message : "Unknown error",
					retryable: true,
				});
			}
		},
	);

	app.get("/api/ai/portfolio-insights", async (req, res) => {
		const t0 = Date.now();
		try {
			const userId = (req as any).user?.id;
			let portfolioData = {
				id: "unauthenticated",
				totalValue: 0,
				holdings: [] as any[],
				assetAllocation: [] as any[],
				performance: {
					totalGainLoss: 0,
					totalGainLossPercent: 0,
					dayChange: 0,
					dayChangePercent: 0,
				},
			};
			let goalProgressPct = 0;
			let goalsCount = 0;
			let riskTolerance: "conservative" | "moderate" | "aggressive" = "moderate";

			if (userId) {
				const [userPortfolios, rawProfile, goals] = await Promise.all([
					readDb
						.select()
						.from(portfolios)
						.where(eq(portfolios.userId, userId))
						.limit(1)
						.catch(() => []),
					storage.getUserProfile(userId).catch(() => null),
					storage.getFinancialGoals(userId).catch(() => []),
				]);

				const riskRaw = String((rawProfile as any)?.riskTolerance || "moderate").toLowerCase();
				if (riskRaw === "conservative" || riskRaw === "aggressive") {
					riskTolerance = riskRaw;
				}

				const primaryId = userPortfolios[0]?.id || `user-${userId}`;
				portfolioData = await aiPortfolioService.buildLivePortfolioData(primaryId, userId);

				if (goals && goals.length > 0) {
					goalsCount = goals.length;
					const totalTarget = goals.reduce(
						(sum: number, g: any) => sum + (Number.parseFloat(String(g.targetAmount || "0")) || 0),
						0,
					);
					const totalSaved = goals.reduce(
						(sum: number, g: any) => sum + (Number.parseFloat(String(g.currentAmount || "0")) || 0),
						0,
					);
					const effectiveProgressBase = Math.max(totalSaved, portfolioData.totalValue);
					goalProgressPct =
						totalTarget > 0
							? Math.min(100, Math.round((effectiveProgressBase / totalTarget) * 100))
							: 0;
				}
			}

			const xray =
				portfolioData.holdings.length > 0
					? await portfolioXrayEngine
							.computeXray(
								portfolioData.holdings.map((h) => ({
									symbol: h.symbol,
									name: h.name,
									isin: h.isin,
									assetType: h.assetType,
									sector: h.sector,
									currentValue: h.currentValue,
								})),
								{
									portfolioId: portfolioData.id,
									totalPortfolioValue: portfolioData.totalValue,
								},
							)
							.catch(() => null)
					: null;

			const insights: Array<{
				id: string;
				type: "rebalancing" | "opportunity" | "risk" | "tax";
				title: string;
				description: string;
				priority: "high" | "medium" | "low";
				actionable: boolean;
			}> = [];

			if (portfolioData.holdings.length === 0) {
				insights.push({
					id: "onboarding-1",
					type: "opportunity",
					title: "Import or Build Your First SEBI-Governed Portfolio",
					description:
						"Sync holdings via CAS/AA or explore FintekPro Model Portfolios to unlock look-through X-Ray overlap, STCG/LTCG tax-lot tracking, and drift alerts.",
					priority: "high",
					actionable: true,
				});
			} else {
				const targetEquity =
					riskTolerance === "conservative" ? 25 : riskTolerance === "aggressive" ? 75 : 55;
				const currentEquity =
					xray?.assetAllocation.equity ??
					(portfolioData.assetAllocation.find((a) => a.assetType === "Equity")?.percentage || 0);
				const eqDrift = currentEquity - targetEquity;

				if (Math.abs(eqDrift) >= 5) {
					insights.push({
						id: "drift-equity",
						type: "rebalancing",
						title:
							eqDrift > 0
								? `Equity Overweight (+${eqDrift.toFixed(1)}% vs ${targetEquity}% Target)`
								: `Equity Underweight (${eqDrift.toFixed(1)}% vs ${targetEquity}% Target)`,
						description:
							eqDrift > 0
								? `Current equity exposure is ${currentEquity.toFixed(1)}%. Consider rotating LTCG-eligible gains into sovereign/AAA debt upon advisor review.`
								: `Current equity exposure is ${currentEquity.toFixed(1)}%. Consider staggered Regular-Growth SIP/STP tranches toward ${targetEquity}%.`,
						priority: Math.abs(eqDrift) >= 12 ? "high" : "medium",
						actionable: true,
					});
				}

				const topSector = xray?.sectorExposure?.[0];
				if (topSector && topSector.effectiveWeight > 20) {
					insights.push({
						id: "sector-conc",
						type: "risk",
						title: `${topSector.sector} Sector Concentration (${topSector.effectiveWeight.toFixed(1)}%)`,
						description: `Look-through exposure to ${topSector.sector} exceeds the 20% SEBI single-sector diversification benchmark (HHI: ${Math.round(xray?.summary.hhiScore || 0)}).`,
						priority: topSector.effectiveWeight > 30 ? "high" : "medium",
						actionable: true,
					});
				}

				const topOverlap = xray?.fundOverlapMatrix?.[0];
				if (topOverlap && topOverlap.overlapPercentage >= 35) {
					insights.push({
						id: "fund-overlap",
						type: "risk",
						title: `High Mutual Fund Overlap (${topOverlap.overlapPercentage.toFixed(0)}%)`,
						description: `${topOverlap.fundA.name} and ${topOverlap.fundB.name} share ${topOverlap.commonStocksCount} underlying stocks. Consolidating reduces duplicate expense drag.`,
						priority: "medium",
						actionable: true,
					});
				}

				const lossHoldings = portfolioData.holdings.filter((h) => h.gainLoss < -1000 && h.gainLossPercent <= -8);
				if (lossHoldings.length > 0) {
					const totalHarvestableLoss = lossHoldings.reduce(
						(s, h) => s + Math.abs(h.gainLoss),
						0,
					);
					const estTaxOffset = Math.round(totalHarvestableLoss * 0.15);
					insights.push({
						id: "tax-harvest",
						type: "opportunity",
						title: "Tax-Loss Harvesting Opportunity Identified",
						description: `${lossHoldings.length} position(s) carry ₹${Math.round(totalHarvestableLoss).toLocaleString("en-IN")} unrealized loss (est. ₹${estTaxOffset.toLocaleString("en-IN")} STCG/LTCG tax offset subject to CA review).`,
						priority: "high",
						actionable: true,
					});
				}

				if (insights.length === 0) {
					insights.push({
						id: "healthy-alignment",
						type: "rebalancing",
						title: "Portfolio Aligned Within FASP-AI Drift Guardrails",
						description: `All ${portfolioData.holdings.length} holdings sit within ${riskTolerance} allocation bands with ${xray?.summary.concentrationRisk || "LOW"} concentration risk.`,
						priority: "low",
						actionable: false,
					});
				}
			}

			const portfolioScore =
				portfolioData.holdings.length === 0
					? 0
					: Math.round(xray?.summary.diversificationScore ?? 78);
			const healthGrade =
				portfolioData.holdings.length === 0
					? "No Holdings"
					: portfolioScore >= 80
						? "Excellent"
						: portfolioScore >= 65
							? "Good"
							: portfolioScore >= 45
								? "Fair"
								: "Needs Review";

			res.json({
				success: true,
				insights,
				portfolioScore,
				healthGrade,
				holdingsCount: portfolioData.holdings.length,
				totalValue: portfolioData.totalValue,
				performance: portfolioData.performance,
				assetAllocation: portfolioData.assetAllocation,
				goalProgressPct,
				goalsCount,
				actionItemsCount: insights.filter((i) => i.actionable).length,
				xraySummary: xray?.summary || null,
				lastAnalyzed: new Date().toISOString(),
				meta: {
					timestamp: new Date().toISOString(),
					version: AI_PORTFOLIO_ENGINE_VERSION,
					confidenceScore: portfolioData.holdings.length > 0 ? 84 : 70,
					factorsConsidered: [
						`Risk Profile: ${riskTolerance}`,
						"Look-Through HHI & Fund Overlap X-Ray",
						"Indian STCG/LTCG Tax-Lot Harvesting Scan",
					],
					disclaimer: FaspAiGuardrailService.MANDATORY_DISCLAIMER,
				},
			});
		} catch (error) {
			logger.error("[AIPortfolioRoutes] Failed to compute live portfolio insights", {
				event: "AI_PORTFOLIO_INSIGHTS_ERROR",
				latency_ms: Date.now() - t0,
				status: "error",
				error: error instanceof Error ? error.message : String(error),
			});
			res.status(500).json({
				success: false,
				error_code: "PORTFOLIO_INSIGHTS_FAILED",
				message: "Failed to fetch portfolio insights",
				retryable: true,
			});
		}
	});

	// Analytics Portfolio
	app.get("/api/analytics/portfolio", async (req, res) => {
		try {
			res.json({
				totalValue: 2500000,
				dayChange: 12500,
				dayChangePercent: 0.5,
				overallGain: 350000,
				overallGainPercent: 16.28,
				xirr: 14.5,
				assetAllocation: [
					{ asset: "Equity", value: 1500000, percentage: 60 },
					{ asset: "Debt", value: 750000, percentage: 30 },
					{ asset: "Gold", value: 250000, percentage: 10 },
				],
			});
		} catch (error) {
			res.status(500).json({ message: "Failed to fetch portfolio analytics" });
		}
	});

	// Portfolio Stress Test Holdings
	app.get("/api/portfolio/stress-test-holdings", async (req, res) => {
		try {
			res.json({
				holdings: [
					{
						symbol: "RELIANCE",
						name: "Reliance Industries",
						quantity: 50,
						currentValue: 145000,
						stressedValue: 116000,
						impact: -20,
					},
					{
						symbol: "HDFCBANK",
						name: "HDFC Bank",
						quantity: 100,
						currentValue: 160000,
						stressedValue: 136000,
						impact: -15,
					},
					{
						symbol: "TCS",
						name: "Tata Consultancy",
						quantity: 30,
						currentValue: 120000,
						stressedValue: 102000,
						impact: -15,
					},
				],
				scenarios: [
					"Market Crash -20%",
					"Sector Rotation",
					"Interest Rate Hike",
				],
			});
		} catch (error) {
			res.status(500).json({ message: "Failed to fetch stress test holdings" });
		}
	});

	// ============ END CLIENT PORTAL ENDPOINTS ============
}
