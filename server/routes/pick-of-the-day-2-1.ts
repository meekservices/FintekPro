/* eslint-disable no-console */
// @ts-nocheck
import { Router, Request, Response, NextFunction } from "express";
import {
	pickOfTheDayService,
	PickCategory,
} from "../services/pick-of-the-day-service";
import { pickOperationsService } from "../services/picks/pick-operations-service";
import { z } from "zod";
import { requireAuth, requireAdmin } from "../middleware/roleMiddleware";
import {
	REGULATORY_DISCLAIMER,
	DATA_SOURCES,
	enrichPicksWithDataSource,
} from "./pick-of-the-day-utils";
import { objectStorageClient } from "../objectStorage";
import { logger } from "../logger";
import { pickPdfGenerator } from "../services/picks/pick-pdf-generator";

const watchlistAddSchema = z.object({
	pickId: z.number(),
	notes: z.string().optional(),
	priceAlertEnabled: z.boolean().optional(),
	alertThreshold: z.number().optional(),
	alertType: z
		.enum(["above", "below", "target_hit", "stoploss_hit"])
		.optional(),
});

const proposalAddSchema = z.object({
	pickId: z.number(),
	proposalId: z.string().optional(),
	amount: z.number().optional(),
	notes: z.string().optional(),
});

const shareSchema = z.object({
	pickId: z.number(),
	channel: z.enum(["email", "whatsapp"]),
	recipientEmail: z.string().email().optional(),
	recipientPhone: z.string().optional(),
	customMessage: z.string().optional(),
});

const alertUpdateSchema = z.object({
	priceAlertEnabled: z.boolean().optional(),
	alertThreshold: z.number().optional(),
	alertType: z
		.enum(["above", "below", "target_hit", "stoploss_hit"])
		.optional(),
});

const router = Router();

router.get("/search/products", requireAuth, async (req, res) => {
	try {
		const { q, category } = req.query;
		const results = await pickOperationsService.searchProducts(
			String(category || ""),
			String(q || ""),
		);

		res.json({ success: true, results });
	} catch (error) {
		console.error("[API] Error searching products:", error);
		res
			.status(500)
			.json({ success: false, error: "Failed to search products" });
	}
});

// ==========================================
// WATCHLIST ENDPOINTS
// ==========================================

router.get("/watchlist", requireAuth, async (req, res) => {
	try {
		const userId = (req as any).user.id;

		const watchlistItems = await pickOperationsService.getUserWatchlist(userId);

		res.json({ success: true, watchlist: watchlistItems });
	} catch (error) {
		console.error("[API] Error fetching watchlist:", error);
		res
			.status(500)
			.json({ success: false, error: "Failed to fetch watchlist" });
	}
});

router.post("/watchlist/add", requireAuth, async (req, res) => {
	try {
		const parseResult = watchlistAddSchema.safeParse(req.body);
		if (!parseResult.success) {
			return res
				.status(400)
				.json({
					success: false,
					error: "Invalid request",
					details: parseResult.error.issues,
				});
		}

		const userId = (req as any).user.id;
		const outcome = await pickOperationsService.addToWatchlist(userId, parseResult.data);

		if (outcome.status === "not_found") {
			return res.status(404).json({ success: false, error: "Pick not found" });
		}
		if (outcome.status === "duplicate") {
			return res
				.status(400)
				.json({ success: false, error: "Pick already in watchlist" });
		}

		res.json({ success: true, watchlistItem: outcome.item });
	} catch (error) {
		console.error("[API] Error adding to watchlist:", error);
		res
			.status(500)
			.json({ success: false, error: "Failed to add to watchlist" });
	}
});

router.delete("/watchlist/:pickId", requireAuth, async (req, res) => {
	try {
		const userId = (req as any).user.id;
		const pickId = Number.parseInt(req.params.pickId);

		if (Number.isNaN(pickId) || pickId <= 0) {
			return res.status(400).json({ success: false, error: "Invalid pick ID" });
		}

		const removed = await pickOperationsService.removeFromWatchlist(userId, pickId);

		if (!removed) {
			return res
				.status(404)
				.json({ success: false, error: "Pick not found in watchlist" });
		}

		res.json({ success: true, message: "Removed from watchlist" });
	} catch (error) {
		console.error("[API] Error removing from watchlist:", error);
		res
			.status(500)
			.json({ success: false, error: "Failed to remove from watchlist" });
	}
});

router.patch("/watchlist/:pickId/alert", requireAuth, async (req, res) => {
	try {
		const userId = (req as any).user.id;
		const pickId = Number.parseInt(req.params.pickId);

		if (Number.isNaN(pickId) || pickId <= 0) {
			return res.status(400).json({ success: false, error: "Invalid pick ID" });
		}

		const parseResult = alertUpdateSchema.safeParse(req.body);
		if (!parseResult.success) {
			return res
				.status(400)
				.json({
					success: false,
					error: "Invalid request",
					details: parseResult.error.issues,
				});
		}

		const updated = await pickOperationsService.updateWatchlistAlert(
			userId,
			pickId,
			parseResult.data,
		);

		if (!updated) {
			return res
				.status(404)
				.json({ success: false, error: "Watchlist item not found" });
		}

		res.json({ success: true, watchlistItem: updated });
	} catch (error) {
		console.error("[API] Error updating alert settings:", error);
		res.status(500).json({ success: false, error: "Failed to update alert" });
	}
});

// ==========================================
// SECTOR DIVERSIFICATION ENDPOINT
// ==========================================

router.get("/diversification", requireAuth, async (req, res) => {
	try {
		const livePicks = await pickOperationsService.getLiveDiversificationPicks();

		const sectorDistribution: Record<
			string,
			{ count: number; picks: typeof livePicks }
		> = {};
		const categoryDistribution: Record<string, number> = {};
		const timeHorizonDistribution: Record<string, number> = {};
		const riskDistribution: Record<string, number> = {};

		for (const pick of livePicks) {
			const sector = pick.sectorCategory || "Other";
			if (!sectorDistribution[sector]) {
				sectorDistribution[sector] = { count: 0, picks: [] };
			}
			sectorDistribution[sector].count++;
			sectorDistribution[sector].picks.push(pick);

			categoryDistribution[pick.category] =
				(categoryDistribution[pick.category] || 0) + 1;
			timeHorizonDistribution[pick.timeHorizon || "medium_term"] =
				(timeHorizonDistribution[pick.timeHorizon || "medium_term"] || 0) + 1;
			riskDistribution[pick.riskLevel || "medium"] =
				(riskDistribution[pick.riskLevel || "medium"] || 0) + 1;
		}

		const totalPicks = livePicks.length;
		const diversificationScore =
			totalPicks > 0
				? Math.min(
						100,
						Object.keys(sectorDistribution).length * 15 +
							Object.keys(categoryDistribution).length * 10,
					)
				: 0;

		res.json({
			success: true,
			analysis: {
				totalLivePicks: totalPicks,
				diversificationScore,
				sectorDistribution,
				categoryDistribution,
				timeHorizonDistribution,
				riskDistribution,
				recommendations: getDiversificationRecommendations(
					sectorDistribution,
					categoryDistribution,
				),
			},
		});
	} catch (error) {
		console.error("[API] Error analyzing diversification:", error);
		res
			.status(500)
			.json({ success: false, error: "Failed to analyze diversification" });
	}
});

function getDiversificationRecommendations(
	sectors: Record<string, { count: number }>,
	categories: Record<string, number>,
): string[] {
	const recommendations: string[] = [];
	const sectorCount = Object.keys(sectors).length;
	const categoryCount = Object.keys(categories).length;

	if (sectorCount < 5) {
		recommendations.push(
			"Consider adding picks from more diverse sectors to reduce concentration risk",
		);
	}
	if (categoryCount < 4) {
		recommendations.push(
			"Portfolio lacks asset class diversity - consider adding bonds, ETFs, or global stocks",
		);
	}

	for (const [sector, data] of Object.entries(sectors)) {
		if (data.count > 3) {
			recommendations.push(
				`High concentration in ${sector} sector (${data.count} picks) - consider rebalancing`,
			);
		}
	}

	if (!categories.bonds && !categories.sgb) {
		recommendations.push(
			"No fixed income picks - consider adding bonds or SGBs for stability",
		);
	}

	return recommendations;
}

// ==========================================
// ENHANCED STATS WITH HISTORICAL ACCURACY
// ==========================================

// ==========================================
// PDF INSTITUTIONAL NOTE — SECURE PROXY DOWNLOAD
// ==========================================

/**
 * GET /api/picks/:id/download-note
 *
 * Generates a fresh 15-minute signed URL for the pick's institutional PDF note
 * and redirects the client to it. This prevents exposing the private GCS bucket
 * URL directly in the frontend and avoids AccessDenied errors.
 *
 * @param id - The dailyPicks serial ID
 */
router.get("/:id/download-note", requireAuth, async (req: Request, res: Response) => {
	const pickId = parseInt(req.params.id, 10);
	if (isNaN(pickId)) {
		return res.status(400).json({ success: false, error_code: "INVALID_ID", message: "Invalid pick ID", retryable: false });
	}

	try {
		const pick = await pickOperationsService.getPickById(pickId);

		if (!pick) {
			return res.status(404).json({ success: false, error_code: "PICK_NOT_FOUND", message: "Pick not found", retryable: false });
		}

		const metrics = (pick.keyMetrics ?? {}) as Record<string, any>;
		let rawUrl: string = metrics.pdfUrl ?? "";
		let storagePath: string = metrics.pdfStoragePath ?? "";

		// If PDF note was never generated or storage path is missing, generate it on demand
		if (!rawUrl && !storagePath) {
			try {
				const pdfResult = await pickPdfGenerator.generateAndUploadPickPDF(pick as any);
				if (pdfResult) {
					rawUrl = pdfResult.url;
					storagePath = pdfResult.storagePath;
					const updatedMetrics = { ...metrics, pdfUrl: rawUrl, pdfStoragePath: storagePath };
					await pickOperationsService.updatePickPdfMetadata(pickId, updatedMetrics);
				}
			} catch (genErr: any) {
				logger.warn(`[PickDownloadNote] On-demand PDF generation/upload error for pick ${pickId}: ${genErr?.message}`);
			}
		}

		// Resolve bucket + path from either gs:// URL or storagePath field
		let bucket = "";
		let objectPath = "";

		if (rawUrl.startsWith("gs://")) {
			const withoutScheme = rawUrl.slice(5);
			const slashIdx = withoutScheme.indexOf("/");
			bucket = withoutScheme.slice(0, slashIdx);
			objectPath = withoutScheme.slice(slashIdx + 1);
		} else if (storagePath) {
			bucket = process.env.DEFAULT_OBJECT_STORAGE_BUCKET_ID ?? "fintekpro-documents";
			objectPath = storagePath;
		} else if (rawUrl.startsWith("https://")) {
			// Already a valid signed URL — redirect directly (may still be valid)
			return res.redirect(rawUrl);
		}

		if (bucket && objectPath) {
			try {
				// Generate a fresh 15-minute signed URL server-side
				const file = objectStorageClient.bucket(bucket).file(objectPath);
				const [signedUrl] = await file.getSignedUrl({
					action: "read",
					expires: Date.now() + 15 * 60 * 1000, // 15 minutes
					responseDisposition: `attachment; filename="${(pick.instrumentName || "Pick").replace(/[^a-zA-Z0-9]/g, "_")}_InstitutionalNote.pdf"`,
					responseType: "application/pdf",
				});

				logger.info("[PickDownloadNote] Serving signed PDF URL", {
					event: "PICK_PDF_DOWNLOAD",
					user_id: (req as any).user?.id ?? "anonymous",
					pick_id: pickId,
					bucket,
					object_path: objectPath,
					latency_ms: 0,
					status: "ok",
				});

				return res.redirect(302, signedUrl);
			} catch (signErr: any) {
				logger.warn(`[PickDownloadNote] getSignedUrl failed for pick ${pickId}, falling back to direct stream: ${signErr?.message}`);
			}
		}

		// Fallback: render and stream the PDF buffer directly in the response
		const pdfBuffer = await pickPdfGenerator.renderPdfBuffer(pick as any);
		const sanitizedFilename = `${(pick.instrumentName || "Pick").replace(/[^a-zA-Z0-9]/g, "_")}_InstitutionalNote.pdf`;

		res.setHeader("Content-Type", "application/pdf");
		res.setHeader("Content-Disposition", `attachment; filename="${sanitizedFilename}"`);
		res.setHeader("Content-Length", pdfBuffer.length);

		logger.info("[PickDownloadNote] Streamed PDF directly to client", {
			event: "PICK_PDF_STREAM",
			user_id: (req as any).user?.id ?? "anonymous",
			pick_id: pickId,
			bytes: pdfBuffer.length,
			status: "ok",
		});

		return res.end(pdfBuffer);
	} catch (err: any) {
		logger.error("[PickDownloadNote] Failed to generate download note", {
			event: "PICK_PDF_DOWNLOAD_ERROR",
			pick_id: pickId,
			error: err?.message ?? String(err),
			retryable: true,
		});
		return res.status(500).json({
			success: false,
			error_code: "DOWNLOAD_FAILED",
			message: "Failed to generate download note. Please try again.",
			retryable: true,
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	}
});

export default router;

