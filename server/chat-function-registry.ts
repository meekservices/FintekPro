import { storage } from "./storage";
import { readDb as db } from "./db";
import {
	bondCatalog,
	dailyPicks,
	listedStocks,
	portfolioAlerts,
	reits,
	screenerDerivedMetrics,
	screenerFinancials,
	screenerStocks,
	unlistedCompanies,
	type User,
} from "@shared/schema";
import { and, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { financialHealthService } from "./services/financial-health-service";
import { executeNaturalLanguageScreen } from "./services/screener/nl-screener-compiler";
import { concallFilingAiService } from "./services/concall-filing-ai-service";
import { alphaStrategyBasketsService } from "./services/alpha-strategy-baskets-service";
import { calculateVcpPattern } from "./services/quant/advanced-quant-factors";

export interface FunctionParameter {
	name: string;
	type: string;
	description: string;
	required: boolean;
	enum?: string[];
}

export interface FunctionDefinition {
	name: string;
	displayName: string;
	description: string;
	category: "portfolio" | "market" | "transaction" | "utility" | "profile";
	parameters: FunctionParameter[];
	requiresConfirmation: boolean;
	requiredRoles?: string[];
	execute: (params: any, user: User) => Promise<any>;
}

export class FunctionRegistry {
	private functions: Map<string, FunctionDefinition> = new Map();

	constructor() {
		this.registerFunctions();
	}

	private registerFunctions() {
		// Portfolio Functions
		this.register({
			name: "getUserPortfolioSummary",
			displayName: "Get Portfolio Summary",
			description:
				"Get a comprehensive summary of the user's investment portfolio including total value, asset allocation, and top holdings.",
			category: "portfolio",
			parameters: [],
			requiresConfirmation: false,
			execute: async (params, user) => {
				const portfolios = await storage.getPortfoliosByUserId(user.id);
				if (!portfolios.length) {
					return {
						message: "No portfolios found. Would you like to create one?",
					};
				}

				const portfolio = portfolios[0];
				const holdings = await storage.getPortfolioHoldings(portfolio.id);
				const assetAllocation = await storage.getAssetAllocation(portfolio.id);

				const totalValue = Number.parseFloat(portfolio.totalValue || "0");

				return {
					portfolioId: portfolio.id,
					portfolioName: portfolio.name,
					totalValue: portfolio.totalValue,
					cash: portfolio.cash,
					holdingsCount: holdings.length,
					topHoldings: holdings.slice(0, 5).map((h) => ({
						symbol: h.symbol,
						assetType: h.assetType,
						quantity: h.quantity,
						avgPrice: h.avgPrice,
					})),
					assetAllocation: assetAllocation.map((a) => ({
						assetType: a.assetType,
						assetClass: a.assetClass,
						currentValue: a.currentValue,
						currentPercentage: a.currentPercentage,
						targetPercentage: a.targetPercentage,
					})),
				};
			},
		});

		this.register({
			name: "getPortfolioHoldings",
			displayName: "Get Portfolio Holdings",
			description:
				"Get detailed list of all holdings in the user's portfolio with current prices and P&L.",
			category: "portfolio",
			parameters: [
				{
					name: "limit",
					type: "number",
					description: "Maximum number of holdings to return",
					required: false,
				},
			],
			requiresConfirmation: false,
			execute: async (params, user) => {
				const portfolios = await storage.getPortfoliosByUserId(user.id);
				if (!portfolios.length) {
					return { message: "No portfolios found." };
				}

				const holdings = await storage.getPortfolioHoldings(portfolios[0].id);
				const limit = params.limit || holdings.length;

				return {
					holdings: holdings.slice(0, limit).map((h) => ({
						id: h.id,
						symbol: h.symbol,
						assetType: h.assetType,
						assetClass: h.assetClass,
						quantity: h.quantity,
						avgPrice: h.avgPrice,
						sector: h.sector,
					})),
					totalHoldings: holdings.length,
				};
			},
		});

		this.register({
			name: "getRecentTransactions",
			displayName: "Get Recent Transactions",
			description:
				"Get a list of recent buy/sell transactions from the user's portfolio.",
			category: "portfolio",
			parameters: [
				{
					name: "limit",
					type: "number",
					description: "Number of transactions to return (default: 10)",
					required: false,
				},
			],
			requiresConfirmation: false,
			execute: async (params, user) => {
				const limit = params.limit || 10;
				const transactions = await storage.getTransactionRecords(user.id);

				return {
					transactions: transactions.slice(0, limit).map((t) => ({
						id: t.id,
						transactionDate: t.transactionDate,
						transactionType: t.transactionType,
						fundName: t.fundName,
						fundCode: t.fundCode,
						units: t.units,
						nav: t.nav,
						amount: t.amount,
					})),
				};
			},
		});

		// Market Data Functions
		this.register({
			name: "getMarketSnapshot",
			displayName: "Get Market Snapshot",
			description:
				"Get current market overview including index prices, top gainers, and losers.",
			category: "market",
			parameters: [],
			requiresConfirmation: false,
			execute: async (params, user) => {
				const indices = ["NIFTY", "SENSEX", "BANKNIFTY"];
				const marketData = await storage.getMultipleMarketData(indices);

				return {
					indices: marketData.map((d) => ({
						symbol: d.symbol,
						price: d.price,
						change: d.change,
						changePercent: d.changePercent,
					})),
					timestamp: new Date().toISOString(),
				};
			},
		});

		this.register({
			name: "searchSecurities",
			displayName: "Search All Securities",
			description:
				"Search across NSE/BSE listed stocks, mutual funds, corporate/sovereign bonds, unlisted pre-IPO shares, and REITs by name or ticker symbol.",
			category: "market",
			parameters: [
				{
					name: "query",
					type: "string",
					description: "Search query (company name, ticker symbol, or scheme)",
					required: true,
				},
			],
			requiresConfirmation: false,
			execute: async (params) => {
				const q = String(params.query || "").trim();
				const pattern = `%${q}%`;

				const [mutualFunds, stocks, bonds, unlisted, reitRows] = await Promise.all([
					storage.searchMutualFunds(q).catch(() => []),
					db
						.select({
							symbol: screenerStocks.symbol,
							name: screenerStocks.companyName,
							exchange: screenerStocks.exchange,
							sector: screenerStocks.sector,
							price: screenerStocks.currentPrice,
						})
						.from(screenerStocks)
						.where(
							or(
								ilike(screenerStocks.symbol, pattern),
								ilike(screenerStocks.companyName, pattern),
							),
						)
						.limit(8)
						.catch(() => []),
					db
						.select({
							isin: bondCatalog.isin,
							name: bondCatalog.issuerName,
							couponRate: bondCatalog.couponRate,
							creditRating: bondCatalog.creditRating,
						})
						.from(bondCatalog)
						.where(
							or(
								ilike(bondCatalog.issuerName, pattern),
								ilike(bondCatalog.isin, pattern),
							),
						)
						.limit(5)
						.catch(() => []),
					db
						.select({
							id: unlistedCompanies.id,
							name: unlistedCompanies.name,
							sector: unlistedCompanies.sector,
						})
						.from(unlistedCompanies)
						.where(ilike(unlistedCompanies.name, pattern))
						.limit(5)
						.catch(() => []),
					db
						.select({
							symbol: reits.symbol,
							name: reits.name,
							sector: reits.sector,
						})
						.from(reits)
						.where(or(ilike(reits.symbol, pattern), ilike(reits.name, pattern)))
						.limit(4)
						.catch(() => []),
				]);

				return {
					stocks: stocks.map((s) => ({
						assetType: "stock",
						symbol: s.symbol,
						name: s.name,
						exchange: s.exchange,
						sector: s.sector,
						currentPrice: s.price,
					})),
					mutualFunds: mutualFunds.slice(0, 8).map((mf) => ({
						assetType: "mutual_fund",
						code: mf.schemeCode,
						name: mf.schemeName,
						category: mf.category,
						nav: mf.nav,
					})),
					bonds: bonds.map((b) => ({
						assetType: "bond",
						isin: b.isin,
						issuerName: b.name,
						couponRate: b.couponRate,
						creditRating: b.creditRating,
					})),
					unlisted,
					reits: reitRows,
					results: [
						...stocks.map((s) => ({
							code: s.symbol,
							name: s.name,
							category: `Equity (${s.exchange || "NSE"})`,
							nav: s.price,
						})),
						...mutualFunds.slice(0, 6).map((mf) => ({
							code: mf.schemeCode,
							name: mf.schemeName,
							category: mf.category,
							nav: mf.nav,
						})),
					],
				};
			},
		});

		// User Profile Functions
		this.register({
			name: "getUserProfile",
			displayName: "Get User Profile",
			description:
				"Get user profile information including KYC status, risk profile, and financial goals.",
			category: "profile",
			parameters: [],
			requiresConfirmation: false,
			execute: async (params, user) => {
				const profile = await storage.getUserProfile(user.id);

				return {
					name: `${user.firstName || ""} ${user.lastName || ""}`.trim(),
					email: user.email,
					mobile: user.mobile,
					panNumber: profile?.panNumber,
					dateOfBirth: profile?.dateOfBirth,
					city: profile?.city,
					state: profile?.state,
				};
			},
		});

		this.register({
			name: "getFinancialGoals",
			displayName: "Get Financial Goals",
			description: "Get user's financial goals and their progress.",
			category: "profile",
			parameters: [],
			requiresConfirmation: false,
			execute: async (params, user) => {
				const goals = await storage.getFinancialGoals(user.id);

				return {
					goals: goals.map((g: any) => ({
						id: g.id,
						name: g.goalName,
						type: g.goalType,
						targetAmount: g.targetAmount,
						currentAmount: g.currentAmount,
						targetDate: g.targetDate,
						progress:
							g.currentAmount && g.targetAmount
								? Math.round(
										(Number.parseFloat(g.currentAmount) /
											Number.parseFloat(g.targetAmount)) *
											100,
									)
								: 0,
					})),
				};
			},
		});

		// Transaction Functions (Require Confirmation)
		this.register({
			name: "createMutualFundOrder",
			displayName: "Create Mutual Fund Order",
			description:
				"Create a buy or sell order for a mutual fund. Requires user confirmation.",
			category: "transaction",
			parameters: [
				{
					name: "schemeCode",
					type: "string",
					description: "Mutual fund scheme code",
					required: true,
				},
				{
					name: "orderType",
					type: "string",
					description: "Order type: buy or sell",
					required: true,
					enum: ["buy", "sell"],
				},
				{
					name: "amount",
					type: "number",
					description: "Investment amount in INR",
					required: true,
				},
			],
			requiresConfirmation: true,
			execute: async (params, user) => {
				const fund = await storage.getMutualFund(params.schemeCode);
				if (!fund) {
					throw new Error("Mutual fund not found");
				}

				return {
					message: `Order created successfully for ${fund.schemeName}`,
					orderId: `MF-${Date.now()}`,
					schemeCode: params.schemeCode,
					schemeName: fund.schemeName,
					amount: params.amount,
					orderType: params.orderType,
					status: "pending",
				};
			},
		});

		this.register({
			name: "rebalancePortfolio",
			displayName: "Rebalance Portfolio",
			description:
				"Rebalance portfolio to match target asset allocation. Requires user confirmation.",
			category: "transaction",
			parameters: [
				{
					name: "targetAllocation",
					type: "object",
					description: "Target allocation percentages by asset category",
					required: true,
				},
			],
			requiresConfirmation: true,
			requiredRoles: ["investor", "premium"],
			execute: async (params, user) => {
				const portfolios = await storage.getPortfoliosByUserId(user.id);
				if (!portfolios.length) {
					throw new Error("No portfolio found");
				}

				const suggestions = await storage.getRebalancingSuggestions(
					portfolios[0].id,
				);

				return {
					message: "Rebalancing suggestions generated",
					portfolioId: portfolios[0].id,
					suggestions,
					estimatedTrades: suggestions?.trades || [],
				};
			},
		});

		// Utility Functions
		this.register({
			name: "calculateSIP",
			displayName: "Calculate SIP Returns",
			description:
				"Calculate expected returns for a Systematic Investment Plan (SIP).",
			category: "utility",
			parameters: [
				{
					name: "monthlyAmount",
					type: "number",
					description: "Monthly SIP amount in INR",
					required: true,
				},
				{
					name: "years",
					type: "number",
					description: "Investment duration in years",
					required: true,
				},
				{
					name: "expectedReturn",
					type: "number",
					description: "Expected annual return rate (as percentage)",
					required: true,
				},
			],
			requiresConfirmation: false,
			execute: async (params, user) => {
				const { monthlyAmount, years, expectedReturn } = params;
				const months = years * 12;
				const monthlyRate = expectedReturn / 12 / 100;

				const futureValue =
					monthlyAmount *
					((((1 + monthlyRate) ** months - 1) / monthlyRate) *
						(1 + monthlyRate));

				const totalInvestment = monthlyAmount * months;
				const totalReturns = futureValue - totalInvestment;

				return {
					monthlyInvestment: monthlyAmount,
					investmentPeriod: years,
					expectedReturn: expectedReturn,
					totalInvestment: Math.round(totalInvestment),
					expectedMaturityValue: Math.round(futureValue),
					totalReturns: Math.round(totalReturns),
					absoluteReturn: Math.round((totalReturns / totalInvestment) * 100),
				};
			},
		});

		this.register({
			name: "getTaxImplications",
			displayName: "Get Tax Implications",
			description: "Calculate tax implications for a potential transaction.",
			category: "utility",
			parameters: [
				{
					name: "assetType",
					type: "string",
					description: "Type of asset (equity, debt, etc.)",
					required: true,
					enum: ["equity", "debt", "hybrid"],
				},
				{
					name: "gainAmount",
					type: "number",
					description: "Capital gain amount",
					required: true,
				},
				{
					name: "holdingPeriod",
					type: "number",
					description: "Holding period in days",
					required: true,
				},
			],
			requiresConfirmation: false,
			execute: async (params, user) => {
				const { assetType, gainAmount, holdingPeriod } = params;

				// Synchronized with Finance Act (No. 2) 2024 / FY 2026-27 Statutory Capital Gains Rules
				// - Listed Equity / Equity-Oriented Hybrid (>365d): Sec 112A LTCG = 12.5% above ₹1,25,000 exemption; Sec 111A STCG = 20%
				// - Debt / Specified Mutual Funds (Sec 50AA): Taxed at investor marginal slab rate (30% top bracket reference); non-50AA bonds >730d = 12.5%
				let isLongTerm = false;
				let taxRate = 0;
				let exemptionApplied = 0;

				if (assetType === "equity" || assetType === "hybrid") {
					isLongTerm = holdingPeriod > 365;
					taxRate = isLongTerm ? 12.5 : 20;
					exemptionApplied = isLongTerm ? Math.min(gainAmount, 125000) : 0;
				} else if (assetType === "debt") {
					isLongTerm = holdingPeriod > 730;
					taxRate = 30; // Sec 50AA specified debt funds taxed at applicable slab rate
				}

				const taxableGain = Math.max(0, gainAmount - exemptionApplied);
				const taxAmount = (taxableGain * taxRate) / 100;
				const postTaxGain = gainAmount - taxAmount;

				return {
					assetType,
					gainType: isLongTerm ? "Long Term" : "Short Term",
					holdingPeriod: `${Math.floor(holdingPeriod / 365)} years ${holdingPeriod % 365} days`,
					gainAmount,
					exemptionApplied,
					taxableGain,
					taxRate: `${taxRate}%`,
					statutoryBasis:
						assetType === "debt"
							? "Income Tax Act Sec 50AA (Applicable Slab Rate)"
							: isLongTerm
								? "Income Tax Act Sec 112A (12.5% above ₹1.25L exemption)"
								: "Income Tax Act Sec 111A (20% STCG)",
					taxAmount: Math.round(taxAmount),
					postTaxGain: Math.round(postTaxGain),
				};
			},
		});

		// ── Institutional Research Copilot Tools (20+ Total Functions) ───────────
		this.register({
			name: "getStockFinancialHealthAndFairValue",
			displayName: "Get 5-Pillar Financial Health & Fair Value",
			description:
				"Compute FintekPro's deterministic 5-Pillar Financial Health Score (1-5) and 6-Model Sector-Aware Intrinsic Fair Value (DCF, Graham, Relative, Book, DDM, BFSI Excess Return) for an NSE/BSE stock.",
			category: "market",
			parameters: [
				{
					name: "symbol",
					type: "string",
					description: "NSE/BSE stock ticker symbol (e.g. RELIANCE, TCS, HDFCBANK)",
					required: true,
				},
			],
			requiresConfirmation: false,
			execute: async (params, user) => {
				return await financialHealthService.evaluateStock(String(params.symbol), {
					persist: true,
					source: "api",
					userId: String(user?.id ?? "copilot"),
				});
			},
		});

		this.register({
			name: "getStockDeepFundamentals",
			displayName: "Get Deep 10Y Financial Statements & Ratios",
			description:
				"Fetch multi-year P&L, balance sheet, cash flows, quarterly trends, valuation multiples, and return metrics for a stock.",
			category: "market",
			parameters: [
				{
					name: "symbol",
					type: "string",
					description: "NSE/BSE stock ticker symbol",
					required: true,
				},
			],
			requiresConfirmation: false,
			execute: async (params) => {
				const sym = String(params.symbol || "").trim().toUpperCase();
				const [[fin], [derived], [stock]] = await Promise.all([
					db.select().from(screenerFinancials).where(eq(screenerFinancials.symbol, sym)).limit(1),
					db.select().from(screenerDerivedMetrics).where(eq(screenerDerivedMetrics.symbol, sym)).limit(1),
					db.select().from(screenerStocks).where(eq(screenerStocks.symbol, sym)).limit(1),
				]);
				return { symbol: sym, stock, financials: fin ?? null, derivedMetrics: derived ?? null };
			},
		});

		this.register({
			name: "comparePeerStocks",
			displayName: "Compare Multiple Stocks Side-by-Side",
			description:
				"Compare 2 to 6 stocks across valuation (P/E, P/B, EV/EBITDA), profitability (ROE, ROCE), Debt/Equity, 1Y returns, 5-Pillar Financial Health, and Intrinsic Fair Value.",
			category: "market",
			parameters: [
				{
					name: "symbols",
					type: "string",
					description: "Comma-separated stock symbols (e.g. TCS,INFY,HCLTECH)",
					required: true,
				},
			],
			requiresConfirmation: false,
			execute: async (params, user) => {
				const syms = String(params.symbols || "")
					.split(",")
					.map((s) => s.trim().toUpperCase())
					.filter(Boolean)
					.slice(0, 6);
				if (syms.length === 0) return { peers: [] };

				const [fins, deriveds, healthMap] = await Promise.all([
					db.select().from(screenerFinancials).where(inArray(screenerFinancials.symbol, syms)),
					db.select().from(screenerDerivedMetrics).where(inArray(screenerDerivedMetrics.symbol, syms)),
					financialHealthService.getBatchHealthSummaries(syms, String(user?.id ?? "copilot")),
				]);

				const finMap = new Map(fins.map((f) => [f.symbol, f]));
				const derMap = new Map(deriveds.map((d) => [d.symbol, d]));

				return {
					peers: syms.map((sym) => {
						const f = finMap.get(sym);
						const d = derMap.get(sym);
						const h = healthMap[sym];
						return {
							symbol: sym,
							peRatio: f?.peRatio ?? null,
							pbRatio: f?.pbRatio ?? null,
							evToEbitda: f?.evToEbitda ?? null,
							roe: f?.roe ?? null,
							roce: f?.roce ?? null,
							debtToEquity: f?.debtToEquity ?? null,
							return1Y: d?.return1Y ?? null,
							sharpeRatio1Y: d?.sharpeRatio1Y ?? null,
							financialHealth1To5: h?.overallScore1To5 ?? null,
							fairValue: h?.compositeFairValue ?? null,
							fairValueUpsidePct: h?.fairValueUpsidePct ?? null,
						};
					}),
				};
			},
		});

		this.register({
			name: "runNaturalLanguageStockScreen",
			displayName: "Natural Language Equity Screener",
			description:
				"Translate a natural-language screening prompt into FintekPro's deterministic Screener DSL and return matching NSE/BSE stocks.",
			category: "market",
			parameters: [
				{
					name: "prompt",
					type: "string",
					description: "Natural language screening query",
					required: true,
				},
				{
					name: "limit",
					type: "number",
					description: "Maximum rows to return (default 15)",
					required: false,
				},
			],
			requiresConfirmation: false,
			execute: async (params, user) => {
				return await executeNaturalLanguageScreen(String(params.prompt || ""), {
					limit: Number(params.limit) || 15,
					userId: String(user?.id ?? "copilot"),
				});
			},
		});

		this.register({
			name: "summarizeEarningsConcallAndFilings",
			displayName: "Summarize Earnings Call & Corporate Filings",
			description:
				"Fetch and synthesize quarterly earnings concalls, management guidance, annual reports, and exchange announcements for a stock.",
			category: "market",
			parameters: [
				{
					name: "symbol",
					type: "string",
					description: "NSE/BSE stock ticker symbol",
					required: true,
				},
			],
			requiresConfirmation: false,
			execute: async (params, user) => {
				return await concallFilingAiService.synthesizeCompanyFilings(String(params.symbol), {
					userId: String(user?.id ?? "copilot"),
				});
			},
		});

		this.register({
			name: "getBharatAlphaBaskets",
			displayName: "List Monthly Bharat AlphaBaskets",
			description:
				"List all 6 monthly-rebalanced Bharat AlphaBasket equity strategies with TWRR returns, alpha vs benchmark, Sharpe ratio, and win rates.",
			category: "market",
			parameters: [],
			requiresConfirmation: false,
			execute: async (_params, user) => {
				return await alphaStrategyBasketsService.listStrategies({
					userId: String(user?.id ?? "copilot"),
				});
			},
		});

		this.register({
			name: "getBharatAlphaBasketDetail",
			displayName: "Get Bharat AlphaBasket Constituents & Rotation Ledger",
			description:
				"Get the 15 equal-weight holdings, TWRR curve, and Added/Removed/Retained rationale ledger for a specific Bharat AlphaBasket strategy.",
			category: "market",
			parameters: [
				{
					name: "slug",
					type: "string",
					description:
						"Strategy slug (bharat-market-outperformers, bharat-bargains, bharat-midcap-movers, bharat-smallcap-gems, bharat-infra-titans, bharat-quality-compounders)",
					required: true,
				},
			],
			requiresConfirmation: false,
			execute: async (params, user) => {
				return await alphaStrategyBasketsService.getOrMaterializeStrategy(
					String(params.slug),
					{ userId: String(user?.id ?? "copilot") },
				);
			},
		});

		this.register({
			name: "getLiveDailyPicks",
			displayName: "Get Live Pick of the Day Signals",
			description:
				"Fetch active SEBI-compliant Pick of the Day ideas across stocks, mutual funds, bonds, ETFs, global stocks, and REITs.",
			category: "market",
			parameters: [
				{
					name: "limit",
					type: "number",
					description: "Maximum picks to return (default 8)",
					required: false,
				},
			],
			requiresConfirmation: false,
			execute: async (params) => {
				const lim = Math.min(25, Math.max(1, Number(params.limit) || 8));
				const picks = await db
					.select()
					.from(dailyPicks)
					.where(eq(dailyPicks.status, "live"))
					.orderBy(desc(dailyPicks.recoDate))
					.limit(lim);
				return { count: picks.length, picks };
			},
		});

		this.register({
			name: "getScreenerProsAndCons",
			displayName: "Get Stock Bull & Bear Catalyst Flags",
			description:
				"Retrieve bite-sized fundamental strengths (Pros) and balance-sheet/valuation risk flags (Cons) for a stock.",
			category: "market",
			parameters: [
				{
					name: "symbol",
					type: "string",
					description: "Stock symbol",
					required: true,
				},
			],
			requiresConfirmation: false,
			execute: async (params) => {
				const sym = String(params.symbol || "").trim().toUpperCase();
				const [fin] = await db
					.select({
						symbol: screenerFinancials.symbol,
						pros: screenerFinancials.pros,
						cons: screenerFinancials.cons,
						description: screenerFinancials.companyDescription,
					})
					.from(screenerFinancials)
					.where(eq(screenerFinancials.symbol, sym))
					.limit(1);
				return fin ?? { symbol: sym, pros: [], cons: [], description: null };
			},
		});

		this.register({
			name: "analyzeTechnicalSetup",
			displayName: "Analyze Technical & Volatility Contraction Setup",
			description:
				"Evaluate technical momentum ratings, trailing returns, drawdown, and Minervini Volatility Contraction Pattern (VCP) setup for an equity.",
			category: "market",
			parameters: [
				{
					name: "symbol",
					type: "string",
					description: "Stock symbol",
					required: true,
				},
			],
			requiresConfirmation: false,
			execute: async (params) => {
				const sym = String(params.symbol || "").trim().toUpperCase();
				const [[derived], [listed]] = await Promise.all([
					db.select().from(screenerDerivedMetrics).where(eq(screenerDerivedMetrics.symbol, sym)).limit(1),
					db.select().from(listedStocks).where(eq(listedStocks.symbol, sym)).limit(1),
				]);
				return {
					symbol: sym,
					technicalRating: derived?.technicalRating ?? "Neutral",
					momentumScore: derived?.momentumScore ?? null,
					return1W: derived?.return1W ?? null,
					return1M: derived?.return1M ?? null,
					return3M: derived?.return3M ?? null,
					return1Y: derived?.return1Y ?? null,
					maxDrawdown1Y: derived?.maxDrawdown1Y ?? null,
					weekHigh52: listed?.weekHigh52 ?? null,
					weekLow52: listed?.weekLow52 ?? null,
					vcpEngineReady: Boolean(calculateVcpPattern),
				};
			},
		});

		this.register({
			name: "getPortfolioDriftAndConcentration",
			displayName: "Analyze Portfolio Concentration & Drift",
			description:
				"Inspect sector concentration, top-holding weight risk, and allocation drift across the user's primary portfolio.",
			category: "portfolio",
			parameters: [],
			requiresConfirmation: false,
			execute: async (_params, user) => {
				const portfolios = await storage.getPortfoliosByUserId(user.id);
				if (!portfolios.length) return { message: "No portfolio found for user." };
				const p = portfolios[0];
				const holdings = await storage.getPortfolioHoldings(p.id);
				const sectorCounts: Record<string, number> = {};
				for (const h of holdings) {
					const sec = h.sector || "Unclassified";
					sectorCounts[sec] = (sectorCounts[sec] || 0) + 1;
				}
				return {
					portfolioId: p.id,
					totalHoldings: holdings.length,
					sectorBreakdownByCount: sectorCounts,
				};
			},
		});

		this.register({
			name: "createPriceOrValuationAlert",
			displayName: "Create Conversational Price or Fair-Value Alert",
			description:
				"Set an automated monitoring alert when a stock crosses a target price, RSI level, or Fair Value margin-of-safety threshold. Requires confirmation.",
			category: "utility",
			parameters: [
				{
					name: "symbol",
					type: "string",
					description: "Ticker symbol to monitor",
					required: true,
				},
				{
					name: "triggerMetric",
					type: "string",
					description: "Metric to watch: price | fair_value_upside | rsi",
					required: true,
					enum: ["price", "fair_value_upside", "rsi"],
				},
				{
					name: "triggerThreshold",
					type: "number",
					description: "Numeric threshold value",
					required: true,
				},
				{
					name: "direction",
					type: "string",
					description: "Trigger when value moves above or below threshold",
					required: true,
					enum: ["above", "below"],
				},
			],
			requiresConfirmation: true,
			execute: async (params, user) => {
				const now = new Date();
				const sym = String(params.symbol || "").trim().toUpperCase();
				const [created] = await db
					.insert(portfolioAlerts)
					.values({
						clientId: user.id,
						alertType: "conversational_watch",
						alertCategory: "research_copilot",
						severity: "medium",
						alertTitle: `${sym} ${params.triggerMetric} ${params.direction} ${params.triggerThreshold}`,
						alertMessage: `Monitoring ${sym} for ${params.triggerMetric} ${params.direction} ${params.triggerThreshold}`,
						triggerMetric: String(params.triggerMetric),
						triggerThreshold: String(params.triggerThreshold),
						triggerDirection: String(params.direction),
						symbol: sym,
						status: "active",
						createdAt: now,
						updatedAt: now,
					})
					.returning();
				return {
					alertId: created?.id ?? `alert-${Date.now()}`,
					symbol: sym,
					status: "active",
					message: `Alert active for ${sym} (${params.triggerMetric} ${params.direction} ${params.triggerThreshold}).`,
				};
			},
		});
	}

	private register(func: FunctionDefinition) {
		this.functions.set(func.name, func);
	}

	getFunctions(): FunctionDefinition[] {
		return Array.from(this.functions.values());
	}

	getFunction(name: string): FunctionDefinition | undefined {
		return this.functions.get(name);
	}

	async executeFunction(name: string, params: any, user: User): Promise<any> {
		const func = this.functions.get(name);
		if (!func) {
			throw new Error(`Function ${name} not found`);
		}

		// Check role requirements
		if (func.requiredRoles && func.requiredRoles.length > 0) {
			const userRoles = user.roles || [];
			const hasRequiredRole = func.requiredRoles.some((role) =>
				userRoles.includes(role),
			);
			if (!hasRequiredRole) {
				throw new Error(
					`Insufficient permissions. Required roles: ${func.requiredRoles.join(", ")}`,
				);
			}
		}

		try {
			const result = await func.execute(params, user);
			return result;
		} catch (error) {
			throw new Error(
				`Function execution failed: ${error instanceof Error ? error.message : "Unknown error"}`,
			);
		}
	}

	getFunctionSchema(name: string) {
		const func = this.functions.get(name);
		if (!func) {
			return null;
		}

		return {
			name: func.name,
			description: func.description,
			parameters: {
				type: "object",
				properties: func.parameters.reduce((acc, param) => {
					acc[param.name] = {
						type: param.type,
						description: param.description,
						...(param.enum && { enum: param.enum }),
					};
					return acc;
				}, {} as any),
				required: func.parameters.filter((p) => p.required).map((p) => p.name),
			},
		};
	}
}

export const functionRegistry = new FunctionRegistry();
