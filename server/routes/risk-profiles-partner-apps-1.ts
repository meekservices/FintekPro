// @ts-nocheck
import { Express } from "express";
import { storage } from "../storage";
import { db } from "../db";
import { eq, and, or } from "drizzle-orm";
import { z } from "zod";
import { requireAuth } from "../middleware/roleMiddleware";
import { requireAdmin } from "../middleware/roleMiddleware";
import { unifiedOCRService } from "../services/unified-ocr-service";
import { ObjectStorageService } from "../objectStorage";
import { providerRegistry } from "../partner-application-adapters";
import {
	insertPartnerApplicationSchema,
	insertPartnerApplicationDocumentSchema,
} from "@shared/schema";
import { buildRequireOwnPortfolio } from "./portfolio-core";

export function registerRiskProfilesPartnerAppPart1Routes(app: Express): void {
	const requireOwnPortfolio = buildRequireOwnPortfolio(storage);
	app.get("/api/commodities/prices", async (req, res) => {
		try {
			const prices = await storage.getCommodityPrices();
			res.json(prices);
		} catch (error) {
			console.error("Error fetching commodity prices:", error);
			res.status(500).json({ error: "Failed to fetch commodity prices" });
		}
	});

	// Currency Exchange API endpoints
	app.get("/api/currencies/supported", async (req, res) => {
		try {
			const { CurrencyExchangeService } = await import(
				"../services/currency-exchange-service"
			);
			const currencyService = CurrencyExchangeService.getInstance();
			const currencies = currencyService.getSupportedCurrencies();
			res.json(currencies);
		} catch (error) {
			console.error("Error fetching supported currencies:", error);
			res.status(500).json({ error: "Failed to fetch supported currencies" });
		}
	});

	app.get("/api/currencies/rates", async (req, res) => {
		try {
			const { currencyRates } = await import("@shared/schema");
			const baseCurrency = (req.query.base as string) || "INR";
			const rates = await db.query.currencyRates.findMany({
				where: eq(currencyRates.baseCurrency, baseCurrency),
			});

			const ratesMap = rates.reduce(
				(acc, rate) => {
					acc[rate.targetCurrency] = Number.parseFloat(rate.exchangeRate);
					return acc;
				},
				{} as Record<string, number>,
			);

			res.json({
				base: baseCurrency,
				rates: ratesMap,
				lastUpdated: rates[0]?.lastUpdated || new Date(),
			});
		} catch (error) {
			console.error("Error fetching exchange rates:", error);
			res.status(500).json({ error: "Failed to fetch exchange rates" });
		}
	});

	// Institutional single-pair local currency rate & exact Decimal.js conversion endpoint
	// Example: GET /api/currencies/rate?from=INR&to=AED&amount=10000
	app.get("/api/currencies/rate", async (req, res) => {
		try {
			const from = String(req.query.from || "INR").toUpperCase();
			const to = String(req.query.to || "USD").toUpperCase();
			const amountParam = req.query.amount as string | undefined;

			const { CurrencyExchangeService } = await import(
				"../services/currency-exchange-service"
			);
			const { Money } = await import("../core/finance/money");
			const currencyService = CurrencyExchangeService.getInstance();
			const quote = await currencyService.getExchangeRateDetails(from, to);

			let conversion: { input: string; converted: string; formatted: string } | undefined;
			if (amountParam !== undefined && amountParam !== "") {
				const inputMoney = Money.of(amountParam, quote.from);
				const outMoney = inputMoney.convertTo(quote.to, quote.rate);
				const locale = String(req.query.locale || "en-US");
				conversion = {
					input: inputMoney.toFixed(),
					converted: outMoney.toFixed(),
					formatted: outMoney.format(locale),
				};
			}

			res.json({
				success: true,
				data: {
					...quote,
					...(conversion ? { conversion } : {}),
				},
				meta: {
					timestamp: quote.calculation_timestamp,
					version: quote.engine_version,
				},
			});
		} catch (error: any) {
			res.status(400).json({
				success: false,
				error: {
					error_code: "FX_RATE_UNAVAILABLE",
					message: error?.message || "Failed to resolve local currency exchange rate",
					retryable: true,
				},
			});
		}
	});

	// Institutional FX Conversion Quote with transparent markup, corridor fee, GST slab & peer comparison
	// Example: GET /api/currencies/quote?from=INR&to=USD&amount=100000&segment=retail&rail=lrs_wire
	app.get("/api/currencies/quote", async (req, res) => {
		try {
			const from = String(req.query.from || "INR").toUpperCase();
			const to = String(req.query.to || "USD").toUpperCase();
			const amount = String(req.query.amount || "10000");
			const segment = String(req.query.segment || "retail").toLowerCase();
			const rail = String(req.query.rail || "internal").toLowerCase();

			const validSegments = ["retail", "hni", "uhni", "institutional", "partner_b2b"];
			const validRails = ["internal", "lrs_wire", "swift", "ach", "sepa", "card"];
			if (!validSegments.includes(segment)) {
				return res.status(400).json({
					success: false,
					error: {
						error_code: "INVALID_SEGMENT",
						message: `segment must be one of: ${validSegments.join(", ")}`,
						retryable: false,
					},
				});
			}
			if (!validRails.includes(rail)) {
				return res.status(400).json({
					success: false,
					error: {
						error_code: "INVALID_RAIL",
						message: `rail must be one of: ${validRails.join(", ")}`,
						retryable: false,
					},
				});
			}

			const { CurrencyExchangeService } = await import(
				"../services/currency-exchange-service"
			);
			const { computeFxQuote } = await import("../core/finance/fx-pricing-engine");

			const currencyService = CurrencyExchangeService.getInstance();
			const rateQuote = await currencyService.getExchangeRateDetails(from, to);

			let fromCurrencyToInrRate: string | undefined;
			if (from !== "INR" && to === "INR") {
				fromCurrencyToInrRate = rateQuote.rate;
			}

			const quote = computeFxQuote({
				amount,
				fromCurrency: rateQuote.from,
				toCurrency: rateQuote.to,
				midMarketRate: rateQuote.rate,
				userSegment: segment as any,
				rail: rail as any,
				fromCurrencyToInrRate,
				rateSource: rateQuote.source,
			});

			res.json({
				success: true,
				data: quote,
				meta: {
					timestamp: quote.calculation_timestamp,
					version: quote.engine_version,
				},
			});
		} catch (error: any) {
			res.status(400).json({
				success: false,
				error: {
					error_code: "FX_QUOTE_ERROR",
					message: error?.message || "Failed to generate FX conversion quote",
					retryable: true,
				},
			});
		}
	});

	// Instrument-Wise Client Exposure & Compliance Entitlement Matrix
	// Example: GET /api/compliance/instrument-entitlements?country=EU&residency=foreign_national&classification=retail&riskProfile=moderate
	app.get("/api/compliance/instrument-entitlements", async (req: any, res) => {
		try {
			const { instrumentComplianceEngine } = await import(
				"../core/governance/instrument-compliance-engine"
			);

			const user = req.user as any;
			const countryCode = String(
				req.query.country || user?.countryCode || user?.country || "IN",
			).toUpperCase();
			const residencyStatus = String(
				req.query.residency ||
					(countryCode === "IN" ? "resident_indian" : "foreign_national"),
			) as any;
			const classification = String(
				req.query.classification ||
					(user?.isAccreditedInvestor ? "accredited" : "retail"),
			) as any;
			const riskProfile = String(
				req.query.riskProfile || user?.riskProfile || "moderate",
			) as any;

			const matrix = instrumentComplianceEngine.evaluateClientMatrix({
				countryCode,
				residencyStatus,
				classification,
				riskProfile,
				kycVerified:
					req.query.kycVerified !== undefined
						? req.query.kycVerified === "true"
						: Boolean(user?.kycStatus === "verified" || user?.kycVerified),
				fatcaCrsSigned: req.query.fatcaCrsSigned === "true",
				shariaOnly: req.query.shariaOnly === "true",
				derivativesAppropriatenessPassed:
					req.query.derivativesApproved === "true",
			});

			res.json({
				success: true,
				data: matrix,
				meta: {
					timestamp: matrix.calculation_timestamp,
					version: matrix.engine_version,
				},
			});
		} catch (error: any) {
			res.status(400).json({
				success: false,
				error: {
					error_code: "INSTRUMENT_ENTITLEMENT_ERROR",
					message: error?.message || "Failed to evaluate instrument entitlements",
					retryable: false,
				},
			});
		}
	});

	app.post("/api/currencies/refresh", requireAuth, async (req: any, res) => {
		try {
			const { CurrencyExchangeService } = await import(
				"../services/currency-exchange-service"
			);
			const currencyService = CurrencyExchangeService.getInstance();

			const baseCurrency = req.body.baseCurrency || "INR";
			await currencyService.updateCurrencyRates(baseCurrency);

			res.json({
				success: true,
				message: `Exchange rates refreshed for ${baseCurrency}`,
				timestamp: new Date().toISOString(),
			});
		} catch (error) {
			console.error("Error refreshing exchange rates:", error);
			res.status(500).json({ error: "Failed to refresh exchange rates" });
		}
	});

	app.get(
		"/api/portfolios/:id/convert",
		requireOwnPortfolio,
		async (req, res) => {
			try {
				const { id } = req.params;
				const targetCurrency = (req.query.targetCurrency as string) || "USD";

				const { CurrencyExchangeService } = await import(
					"../services/currency-exchange-service"
				);
				const currencyService = CurrencyExchangeService.getInstance();

				const portfolio = await storage.getPortfolio(id);
				if (!portfolio) {
					return res.status(404).json({ error: "Portfolio not found" });
				}

				const holdings = await storage.getPortfolioHoldings(id);
				const baseCurrency = portfolio.baseCurrency || "INR";

				const convertedHoldings = await Promise.all(
					holdings.map(async (holding) => {
						const originalValue =
							Number.parseFloat(holding.quantity) *
							Number.parseFloat(holding.avgPrice);
						const convertedValue = await currencyService.convertAmount(
							originalValue,
							baseCurrency,
							targetCurrency,
						);

						return {
							...holding,
							originalCurrency: baseCurrency,
							originalValue: originalValue,
							convertedCurrency: targetCurrency,
							convertedValue: convertedValue,
						};
					}),
				);

				const totalOriginalValue = holdings.reduce(
					(sum, h) =>
						sum + Number.parseFloat(h.quantity) * Number.parseFloat(h.avgPrice),
					0,
				);
				const totalConvertedValue = await currencyService.convertAmount(
					totalOriginalValue,
					baseCurrency,
					targetCurrency,
				);

				res.json({
					portfolioId: id,
					baseCurrency,
					targetCurrency,
					totalOriginalValue,
					totalConvertedValue,
					holdings: convertedHoldings,
				});
			} catch (error) {
				console.error("Error converting portfolio:", error);
				res.status(500).json({ error: "Failed to convert portfolio" });
			}
		},
	);

	// Risk Profiling API endpoints

	// Get all risk profiles (Admin/Support only)
	app.get("/api/risk-profiles", async (req, res) => {
		try {
			const profiles = await storage.getAllRiskProfiles();
			res.json(profiles);
		} catch (error) {
			console.error("Error fetching risk profiles:", error);
			res.status(500).json({ error: "Failed to fetch risk profiles" });
		}
	});

	// Get risk profile for a specific user
	app.get("/api/risk-profiles/user/:userId", async (req, res) => {
		try {
			const { userId } = req.params;
			const profile = await storage.getRiskProfile(userId);
			if (profile) {
				res.json(profile);
			} else {
				res.status(404).json({ error: "Risk profile not found" });
			}
		} catch (error) {
			console.error("Error fetching risk profile:", error);
			res.status(500).json({ error: "Failed to fetch risk profile" });
		}
	});

	// Create new risk profile
	app.post("/api/risk-profiles", async (req, res) => {
		try {
			const profile = await storage.createRiskProfile(req.body);
			res.status(201).json(profile);
		} catch (error) {
			console.error("Error creating risk profile:", error);
			res.status(500).json({ error: "Failed to create risk profile" });
		}
	});

	// Update risk profile
	app.put("/api/risk-profiles/:id", async (req, res) => {
		try {
			const { id } = req.params;
			const profile = await storage.updateRiskProfile(id, req.body);
			if (profile) {
				res.json(profile);
			} else {
				res.status(404).json({ error: "Risk profile not found" });
			}
		} catch (error) {
			console.error("Error updating risk profile:", error);
			res.status(500).json({ error: "Failed to update risk profile" });
		}
	});

	// Delete risk profile
	app.delete("/api/risk-profiles/:id", async (req, res) => {
		try {
			const { id } = req.params;
			await storage.deleteRiskProfile(id);
			res.status(204).send();
		} catch (error) {
			console.error("Error deleting risk profile:", error);
			res.status(500).json({ error: "Failed to delete risk profile" });
		}
	});

	// Risk Assessment Questions API

	// Get all assessment questions
	app.get("/api/risk-assessment-questions", async (req, res) => {
		try {
			const questions = await storage.getRiskAssessmentQuestions();
			res.json(questions);
		} catch (error) {
			console.error("Error fetching risk assessment questions:", error);
			res
				.status(500)
				.json({ error: "Failed to fetch risk assessment questions" });
		}
	});

	// Create new assessment question
	app.post("/api/risk-assessment-questions", async (req, res) => {
		try {
			const question = await storage.createRiskAssessmentQuestion(req.body);
			res.status(201).json(question);
		} catch (error) {
			console.error("Error creating risk assessment question:", error);
			res
				.status(500)
				.json({ error: "Failed to create risk assessment question" });
		}
	});

	// Update assessment question
	app.put("/api/risk-assessment-questions/:id", async (req, res) => {
		try {
			const { id } = req.params;
			const question = await storage.updateRiskAssessmentQuestion(id, req.body);
			if (question) {
				res.json(question);
			} else {
				res.status(404).json({ error: "Risk assessment question not found" });
			}
		} catch (error) {
			console.error("Error updating risk assessment question:", error);
			res
				.status(500)
				.json({ error: "Failed to update risk assessment question" });
		}
	});

	// Delete assessment question
	app.delete("/api/risk-assessment-questions/:id", async (req, res) => {
		try {
			const { id } = req.params;
			await storage.deleteRiskAssessmentQuestion(id);
			res.status(204).send();
		} catch (error) {
			console.error("Error deleting risk assessment question:", error);
			res
				.status(500)
				.json({ error: "Failed to delete risk assessment question" });
		}
	});

	// Get OCR service status (unified — covers Gemini Vision + Sandbox ITR)
	app.get("/api/ocr/status", async (req, res) => {
		try {
			const unified = unifiedOCRService.getStatus();
			const itr = sandboxITRService.getOCRStatus();
			res.json({
				success: true,
				available: unified.available || itr.available,
				message: unified.available
					? "Unified OCR service ready (Gemini Vision + Sandbox ITR)"
					: itr.available
						? "ITR-only OCR ready (Sandbox.co.in); Gemini Vision not configured"
						: "OCR service not configured — set GEMINI_API_KEY or SANDBOX_API_KEY",
				providers: unified.providers,
				capabilities: unified.capabilities,
				itr: { available: itr.available, endpoints: itr.endpoints },
			});
		} catch (error) {
			console.error("OCR status check error:", error);
			res
				.status(500)
				.json({ success: false, error: "OCR status check failed" });
		}
	});

	// ── NEW: General-purpose text extraction (scanned PDF or image) ─────
	// POST /api/ocr/extract-text
	// Body: { fileData: base64, mimeType?, hint?, fileName? }
	// mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic'
	// hint: 'financial_statement' | 'tax_document' | 'kyc_document' | 'bank_statement' | 'invoice' | 'general'
	app.post("/api/ocr/extract-text", async (req, res) => {
		try {
			const {
				fileData,
				mimeType = "application/pdf",
				hint = "general",
				fileName,
			} = req.body;

			if (!fileData) {
				return res.status(400).json({
					success: false,
					error: "fileData is required (base64-encoded document)",
				});
			}

			const SUPPORTED_MIMES: DocumentMimeType[] = [
				"application/pdf",
				"image/jpeg",
				"image/png",
				"image/webp",
				"image/heic",
				"image/heif",
			];
			if (!SUPPORTED_MIMES.includes(mimeType)) {
				return res.status(400).json({
					success: false,
					error: `Unsupported mimeType. Allowed: ${SUPPORTED_MIMES.join(", ")}`,
				});
			}

			const SUPPORTED_HINTS: DocumentHint[] = [
				"financial_statement",
				"tax_document",
				"kyc_document",
				"bank_statement",
				"invoice",
				"general",
			];
			const resolvedHint: DocumentHint = SUPPORTED_HINTS.includes(hint)
				? hint
				: "general";

			const buffer = Buffer.from(fileData, "base64");
			const result = await unifiedOCRService.extractText(
				buffer,
				mimeType as DocumentMimeType,
				resolvedHint,
			);

			if (!result.success) {
				return res.status(422).json({
					success: false,
					error: result.error,
					provider: result.provider,
					processingTimeMs: result.processingTimeMs,
				});
			}

			res.json({
				success: true,
				text: result.text,
				provider: result.provider,
				confidence: result.confidence,
				processingTimeMs: result.processingTimeMs,
				wordCount: result.text.split(/\s+/).filter(Boolean).length,
				fileName,
			});
		} catch (error: any) {
			console.error("OCR extract-text error:", error);
			res.status(500).json({
				success: false,
				error: "OCR text extraction failed",
				message: error?.message || "Unknown error",
			});
		}
	});

	// Parse Form 16 document using OCR
	app.post("/api/ocr/form16", async (req, res) => {
		try {
			const { fileData, fileName } = req.body;

			if (!fileData) {
				return res.status(400).json({
					success: false,
					error: "File data is required (base64 encoded PDF)",
				});
			}

			// Convert base64 to buffer
			const fileBuffer = Buffer.from(fileData, "base64");
			const result = await sandboxITRService.parseForm16(
				fileBuffer,
				fileName || "form16.pdf",
			);

			res.json(result);
		} catch (error) {
			console.error("Form 16 OCR error:", error);
			res.status(500).json({
				success: false,
				error: "Form 16 OCR parsing failed",
				message: error instanceof Error ? error.message : "Unknown error",
			});
		}
	});

	// Parse Form 26AS document using OCR
}
