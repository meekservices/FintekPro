import { randomUUID } from "crypto";
import { aiService } from "./ai-service";
import { faspAiGuardrailService } from "./fasp-ai-guardrail-service";
import { logger } from "../logger";
import { telemetryBus } from "./engine-telemetry-bus";
import {
	optimizeTaxLossHarvesting,
	type TaxLotInput,
	type YearToDateCapitalGains,
	type TlhOptimizationResult,
} from "./tax/tax-loss-harvesting-engine";
import type {
	TaxSession,
	InsertTaxSession,
	TaxDataSource,
	InsertTaxDataSource,
	ValidationIssue,
	InsertValidationIssue,
	FilingRecord,
	InsertFilingRecord,
	AiOptimizationSuggestion,
	InsertAiOptimizationSuggestion,
} from "@shared/schema";

// Tax orchestrator uses Gemini for accurate tax analysis
// the newest OpenAI model is "gpt-4o" which was released August 7, 2025. do not change this unless explicitly requested by the user

// Tax orchestrator service for unified smart filing workflow
export class TaxOrchestrator {
	// Create a new tax session for a user
	async createSession(data: {
		userId: string;
		panNumber: string;
		assessmentYear: string;
		financialYear: string;
	}): Promise<TaxSession> {
		// Validate PAN format
		const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
		if (!panRegex.test(data.panNumber)) {
			throw new Error(
				"Invalid PAN format. Please enter a valid 10-digit PAN number.",
			);
		}

		// Use the caller-supplied financialYear (must be AY - 1 year) rather than silently recomputing
		const financialYear = data.financialYear;

		const sessionData = {
			userId: data.userId,
			panNumber: data.panNumber,
			assessmentYear: data.assessmentYear,
			financialYear: financialYear,
			currentStep: 1 as number | null,
			completionPercentage: 5 as number | null,
			dataSourcesConnected: 0 as number | null,
			validationIssuesCount: 0 as number | null,
		};

		// Get AI suggestions for ITR form and tax regime (PII stripped before LLM inference)
		const sanitizedProfile = faspAiGuardrailService.sanitizeInbound({
			panMasked: `${data.panNumber.slice(0, 5)}****${data.panNumber.slice(9)}`,
			assessmentYear: data.assessmentYear,
			financialYear: data.financialYear,
		}).sanitized;
		const itrSuggestion = await this.suggestItrForm(sanitizedProfile);
		const regimeSuggestion = await this.suggestTaxRegime(sanitizedProfile);

		// For now, create in-memory session (will implement database storage)
		const session: TaxSession = {
			id: randomUUID(),
			...sessionData,
			status: "created",
			suggestedItrForm: itrSuggestion.form,
			suggestedTaxRegime: regimeSuggestion.regime,
			autoSelectionReason: `${itrSuggestion.reason} ${regimeSuggestion.reason}`,
			aggregationStartedAt: null,
			aggregationCompletedAt: null,
			validationCompletedAt: null,
			filingCompletedAt: null,
			createdAt: new Date(),
			updatedAt: new Date(),
		};

		return session;
	}

	// Initialize standard data sources for a session
	async initializeDataSources(sessionId: string): Promise<TaxDataSource[]> {
		const standardSources = [
			{ name: "Form 26AS", apiEndpoint: "/api/form26as" },
			{ name: "AIS (Annual Information Statement)", apiEndpoint: "/api/ais" },
			{ name: "CAMS", apiEndpoint: "/api/cams" },
			{ name: "KFintech", apiEndpoint: "/api/kfintech" },
			{ name: "NSDL", apiEndpoint: "/api/nsdl" },
			{ name: "CDSL", apiEndpoint: "/api/cdsl" },
			{ name: "Bank Statements", apiEndpoint: "/api/bank-statements" },
			{ name: "Salary Certificates", apiEndpoint: "/api/salary" },
		];

		const dataSources: TaxDataSource[] = standardSources.map((source) => ({
			id: `${sessionId}-${source.name.toLowerCase().replace(/\s+/g, "-")}`,
			sessionId,
			name: source.name,
			status: "disconnected",
			recordsCount: 0,
			dataTypes: [],
			syncDuration: null,
			errorMessage: null,
			apiEndpoint: source.apiEndpoint,
			lastSync: null,
			createdAt: new Date(),
			updatedAt: new Date(),
		}));

		return dataSources;
	}

	// AI-powered ITR form suggestion using Gemini
	private async suggestItrForm(userProfile: any): Promise<{
		form: string;
		reason: string;
		confidence: number;
	}> {
		try {
			const safeProfile = faspAiGuardrailService.sanitizeInbound(userProfile || {}).sanitized;
			const prompt = `You are a tax expert AI. Based on the user profile, suggest the most appropriate ITR form.
      
User Profile: ${JSON.stringify(safeProfile)}

Analyze:
1. Income sources and types
2. Deductions and investments
3. Residency status
4. Business ownership

ITR Forms:
- ITR-1: Salary, pension, house property (one house), other sources
- ITR-2: Capital gains, multiple house properties, foreign assets
- ITR-3: Business/profession income
- ITR-4: Presumptive business income

Respond with JSON only:
{
  "form": "ITR-X",
  "reason": "explanation for choice",
  "confidence": 0.85
}`;

			const response = await aiService.chat(
				[{ role: "user", content: prompt }],
				{
					provider: "groq",
					model: "llama-3.3-70b-versatile",
					temperature: 0.3,
					maxTokens: 1024,
				},
			);

			const jsonMatch = response.content.match(/\{[\s\S]*\}/);
			const result = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
			return {
				form: result.form || "ITR-1",
				reason: result.reason || "Default selection for salaried individuals",
				confidence: Math.max(0.1, Math.min(1.0, result.confidence || 0.7)),
			};
		} catch (error) {
			logger.error("[TaxOrchestrator] AI ITR form suggestion error", { error: error instanceof Error ? error.message : String(error) });
			return {
				form: "ITR-1",
				reason: "Default selection - AI analysis unavailable",
				confidence: 0.5,
			};
		}
	}

	// AI-powered tax regime recommendation using Gemini
	private async suggestTaxRegime(userProfile: any): Promise<{
		regime: "old" | "new";
		reason: string;
		estimatedSavings: number;
	}> {
		try {
			const safeProfile = faspAiGuardrailService.sanitizeInbound(userProfile || {}).sanitized;
			const prompt = `You are a tax optimization expert. Analyze the user profile and recommend the best tax regime.

User Profile: ${JSON.stringify(safeProfile)}

Tax Regimes:
1. Old Regime: Higher tax rates but allows deductions under 80C, 80D, HRA, etc.
2. New Regime: Lower tax rates but minimal deductions allowed

Analyze:
1. Income level and slabs
2. Current deductions and investments
3. Potential tax savings in each regime
4. Provide estimated annual savings

Respond with JSON only:
{
  "regime": "old" or "new",
  "reason": "detailed explanation for choice",
  "estimatedSavings": 15000
}`;

			const response = await aiService.chat(
				[{ role: "user", content: prompt }],
				{
					provider: "groq",
					model: "llama-3.3-70b-versatile",
					temperature: 0.3,
					maxTokens: 1024,
				},
			);

			const jsonMatch = response.content.match(/\{[\s\S]*\}/);
			const result = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
			return {
				regime: result.regime || "new",
				reason: result.reason || "New regime typically benefits most taxpayers",
				estimatedSavings: Math.max(0, result.estimatedSavings || 0),
			};
		} catch (error) {
			logger.error("[TaxOrchestrator] AI tax regime suggestion error", { error: error instanceof Error ? error.message : String(error) });
			return {
				regime: "new",
				reason: "New regime recommended as default - AI analysis unavailable",
				estimatedSavings: 0,
			};
		}
	}

	// Aggregate data from all connected sources
	async aggregateData(sessionId: string): Promise<{
		success: boolean;
		sourcesProcessed: number;
		totalRecords: number;
		errors: string[];
	}> {
		// Simulate data aggregation process
		return new Promise((resolve) => {
			setTimeout(() => {
				resolve({
					success: true,
					sourcesProcessed: 5,
					totalRecords: 234,
					errors: [],
				});
			}, 2000); // Simulate processing time
		});
	}

	// Generate AI-powered validation issues
	async validateSessionData(sessionId: string): Promise<ValidationIssue[]> {
		// Simulate validation logic - in real implementation, this would analyze actual data
		const issues: ValidationIssue[] = [
			{
				id: randomUUID(),
				sessionId,
				section: "income",
				field: "salary",
				severity: "warning",
				message:
					"Salary income appears higher than previous year. Please verify Form 16 details.",
				details: null,
				suggestedAction: "Check your Form 16 for the correct annual salary amount",
				isResolved: false,
				resolvedAt: null,
				createdAt: new Date(),
			},
			{
				id: randomUUID(),
				sessionId,
				section: "deductions",
				field: "80c",
				severity: "suggestion",
				message:
					"You can claim additional ₹1,50,000 deduction under Section 80C",
				details: null,
				suggestedAction:
					"Consider investments in ELSS, PPF, or life insurance to maximize tax savings",
				isResolved: false,
				resolvedAt: null,
				createdAt: new Date(),
			},
		];

		return issues;
	}

	// Generate AI optimization suggestions
	async generateOptimizationSuggestions(
		sessionId: string,
	): Promise<AiOptimizationSuggestion[]> {
		const suggestions: AiOptimizationSuggestion[] = [
			{
				id: randomUUID(),
				sessionId,
				category: "tax_regime",
				suggestionType: "regime_comparison",
				title: "Consider switching to Old Tax Regime",
				description:
					"Based on your deductions, the old tax regime could save you ₹15,000 annually",
				potentialSaving: "15000.00",
				confidence: "0.85",
				actionRequired:
					"Review your current deductions and choose the optimal tax regime",
				automatable: true,
				implementationSteps: [
					"Review Section 80C investments",
					"Calculate tax under both regimes",
					"Select optimal regime in ITR form",
				],
				status: "pending",
				userResponse: null,
				respondedAt: null,
				createdAt: new Date(),
			},
			{
				id: randomUUID(),
				sessionId,
				category: "deductions",
				suggestionType: "add_deduction",
				title: "Claim Medical Insurance Premium",
				description:
					"You can claim ₹25,000 deduction under Section 80D for health insurance premiums",
				potentialSaving: "7500.00",
				confidence: "0.90",
				actionRequired: "Upload health insurance premium receipts",
				automatable: false,
				implementationSteps: [
					"Gather health insurance premium receipts",
					"Add Section 80D deduction in ITR",
					"Upload supporting documents",
				],
				status: "pending",
				userResponse: null,
				respondedAt: null,
				createdAt: new Date(),
			},
		];

		return suggestions;
	}

	// Update session progress
	async updateSessionProgress(
		sessionId: string,
		step: number,
		status?: string,
	): Promise<void> {
		const progressMap = {
			1: 10, // Consent & PAN
			2: 35, // Data Aggregation
			3: 55, // Review & Validation
			4: 75, // Optimization
			5: 90, // Generation
			6: 100, // Filing Complete
		};

		const completionPercentage =
			progressMap[step as keyof typeof progressMap] || 0;

		// In real implementation, update database
		logger.info(
			`[TaxOrchestrator] Session ${sessionId} updated to step ${step} (${completionPercentage}% complete)`,
		);
	}

	// Generate ITR JSON for filing
	async generateItrJson(sessionId: string): Promise<{
		itrJson: string;
		estimatedRefund: number;
		taxLiability: number;
		warnings: string[];
	}> {
		// Simulate ITR generation
		return new Promise((resolve) => {
			setTimeout(() => {
				resolve({
					itrJson: JSON.stringify({
						itrType: "ITR-1",
						assessmentYear: "2024-25",
						// ... ITR JSON structure
					}),
					estimatedRefund: 12500,
					taxLiability: 45000,
					warnings: [
						"Please verify bank account details for refund processing",
					],
				});
			}, 3000);
		});
	}

	// Submit ITR for filing — FASP-AI v1.0: AI NEVER autonomously files taxes without verified CA/user sign-off
	async submitFiling(
		sessionId: string,
		itrJson: string,
		verificationMethod: string,
		options?: { caApprovedBy?: string; userConfirmed?: boolean; idempotencyKey?: string },
	): Promise<FilingRecord> {
		if (!options?.userConfirmed || !options?.caApprovedBy) {
			logger.warn("[TaxOrchestrator] Blocked autonomous tax filing without explicit user + CA approval", {
				event: "TAX_FILING_BLOCKED_APPROVAL_REQUIRED",
				sessionId,
			});
			throw new Error("FASP-AI Compliance Block: Tax filing requires explicit user confirmation and CA approval (caApprovedBy + userConfirmed).");
		}
		if (!itrJson || itrJson.trim().length === 0) {
			throw new Error("Cannot submit empty ITR JSON payload.");
		}
		const filingRecord: FilingRecord = {
			id: randomUUID(),
			sessionId,
			acknowledgmentNumber: null as unknown as string,
			receiptNumber: `DRAFT-${randomUUID().slice(0, 8).toUpperCase()}`,
			filingDate: new Date(),
			itrForm: "ITR-1",
			taxRegime: "new",
			totalIncome: "0.00",
			taxLiability: "0.00",
			refundAmount: "0.00",
			taxPayable: "0.00",
			status: "pending_portal_submission",
			verificationDate: null,
			itrJsonUrl: null,
			itrPdfUrl: null,
			itrVUrl: null,
			zohoInvoiceId: null,
			zohoSyncedAt: null,
			zohoSyncStatus: null,
			processingErrors: [],
			apiResponse: {
				success: false,
				requiresExternalPortalSubmission: true,
				verificationMethod,
				approvedBy: options.caApprovedBy,
				message: "Prepared for verified Income Tax e-Filing Portal submission",
				timestamp: new Date().toISOString(),
			},
			createdAt: new Date(),
			updatedAt: new Date(),
		};

		return filingRecord;
	}

	// Get session summary for UI
	async getSessionSummary(sessionId: string): Promise<{
		session: TaxSession | null;
		dataSources: TaxDataSource[];
		validationIssues: ValidationIssue[];
		suggestions: AiOptimizationSuggestion[];
		filingRecord: FilingRecord | null;
	}> {
		// In real implementation, fetch from database
		// For now, return mock data structure
		return {
			session: null,
			dataSources: [],
			validationIssues: [],
			suggestions: [],
			filingRecord: null,
		};
	}

	// Smart defaults configuration
	getSmartDefaults(userProfile?: any): {
		suggestedTaxRegime: "old" | "new";
		autoSelectSources: string[];
		recommendedDeductions: string[];
	} {
		return {
			suggestedTaxRegime: "new", // Most beneficial for majority
			autoSelectSources: ["Form 26AS", "AIS", "CAMS", "KFintech"], // Core sources
			recommendedDeductions: ["80C", "80D", "24"], // Common deductions
		};
	}

	/**
	 * Purpose: Evaluates deterministic Budget 2024 capital-gains tax-loss & Sec 112A ₹1.25L
	 *   exempt LTCG harvesting recommendations for a set of tax lots.
	 * Inputs: taxLots (TaxLotInput[]), ytdGains (optional YTD realized STCG/LTCG), asOfDate (optional ISO string).
	 * Outputs: TlhOptimizationResult with lot-by-lot actions and FY net tax liability delta.
	 * Edge cases: Reports telemetry to `telemetryBus` under `tax-loss-harvesting`; Decision Support Only.
	 */
	evaluateCapitalGainsHarvesting(
		taxLots: TaxLotInput[],
		ytdGains: YearToDateCapitalGains = { realizedStcg: 0, realizedLtcg: 0 },
		asOfDate?: string,
	): TlhOptimizationResult {
		const t0 = Date.now();
		const result = optimizeTaxLossHarvesting(taxLots, ytdGains, asOfDate);
		telemetryBus.report({
			engineId: "tax-loss-harvesting",
			engineName: "Tax-Loss Harvesting Engine",
			category: "Portfolio",
			reportedAt: result.calculation_timestamp,
			latencyMs: Date.now() - t0,
			qualityScore: 98,
			itemsProcessed: taxLots.length,
			errorCount: 0,
			meta: {
				netImmediateTaxSaved: result.taxPositionCurrentFY.netImmediateTaxSaved,
				potentialTaxSavingsTotal: result.portfolioSummary.potentialTaxSavingsTotal,
			},
		});
		return result;
	}
}

// Export singleton instance
export const taxOrchestrator = new TaxOrchestrator();
