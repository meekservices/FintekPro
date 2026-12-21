/**
 * @file workspace-institutional-bridge.ts
 * @description Non-blocking bridge connecting FintekPro's institutional quant, surveillance,
 *              UICS, and Model Portfolio Algo engines to Google Workspace Chat & Shared Drive Vault.
 *
 * GCR v1.0 & FASP-AI v1.0 Compliance:
 * - Graceful no-op when Google Workspace DWD / Chat webhooks are not configured.
 * - Never blocks or crashes the trading/advisory hot path.
 * - Structured logs: { event, user_id, latency_ms, status }.
 */

import { googleChatService } from "./google-chat-service";
import { googleWorkspaceDriveService } from "./google-workspace-drive-service";
import { logger } from "../logger";

export const WORKSPACE_BRIDGE_VERSION = "1.0.0-institutional";

class WorkspaceInstitutionalBridge {
	/**
	 * Dispatches a Sentinel Data Quality quarantine or split-shock alert to the Compliance Chat Space.
	 */
	public async notifySentinelQuarantine(params: {
		pickId: number;
		symbol: string;
		category: string;
		violationType: string;
		reason: string;
	}): Promise<void> {
		if (!googleChatService.isConfigured("compliance")) return;
		const t0 = Date.now();
		try {
			await googleChatService.sendAlert({
				space: "compliance",
				title: `Sentinel Quarantine: ${params.symbol} (${params.violationType})`,
				subtitle: `Pick #${params.pickId} · ${params.category}`,
				severity: "warning",
				message: params.reason,
				fields: [
					{ label: "Pick ID", value: String(params.pickId) },
					{ label: "Category", value: params.category },
					{ label: "Violation", value: params.violationType },
				],
				userId: "data_quality_sentinel",
			});
		} catch (err) {
			logger.warn("[WorkspaceBridge] Sentinel Chat alert failed (non-fatal)", {
				event: "WORKSPACE_CHAT_ALERT_ERROR",
				user_id: "data_quality_sentinel",
				latency_ms: Date.now() - t0,
				status: "error",
				error: err instanceof Error ? err.message : String(err),
			});
		}
	}

	/**
	 * Dispatches a POTD pre-publish basket Cornish-Fisher VaR95 / PCR risk gate breach alert to Ops Chat.
	 */
	public async notifyBasketRiskGateBreach(params: {
		breaches: string[];
		cornishFisherVaR95Pct: number;
		diversificationRatio: number;
		pickCount: number;
	}): Promise<void> {
		if (!googleChatService.isConfigured("ops")) return;
		const t0 = Date.now();
		try {
			await googleChatService.sendAlert({
				space: "ops",
				title: "POTD Pre-Publish Basket Risk Gate Breach",
				subtitle: `${params.pickCount} picks · CF-VaR95 ${params.cornishFisherVaR95Pct.toFixed(2)}%`,
				severity: "warning",
				message: params.breaches.join(" | "),
				fields: [
					{ label: "CF-VaR (95%, 1D)", value: `${params.cornishFisherVaR95Pct.toFixed(2)}%` },
					{ label: "Diversification Ratio", value: `${params.diversificationRatio.toFixed(2)}x` },
					{ label: "Basket Size", value: String(params.pickCount) },
				],
				userId: "potd_risk_gate",
			});
		} catch (err) {
			logger.warn("[WorkspaceBridge] Risk Gate Chat alert failed (non-fatal)", {
				event: "WORKSPACE_CHAT_ALERT_ERROR",
				user_id: "potd_risk_gate",
				latency_ms: Date.now() - t0,
				status: "error",
				error: err instanceof Error ? err.message : String(err),
			});
		}
	}

	/**
	 * Dispatches a Model Portfolio Algo RMS block or failed broker dispatch alert to Ops Chat.
	 */
	public async notifyAlgoRmsOrDispatchEvent(params: {
		portfolioId: string;
		eventType: "RMS_BLOCKED" | "BROKER_DISPATCH_FAILED";
		message: string;
		symbol?: string;
	}): Promise<void> {
		if (!googleChatService.isConfigured("ops")) return;
		const t0 = Date.now();
		try {
			await googleChatService.sendAlert({
				space: "ops",
				title: `Model Portfolio Algo: ${params.eventType}`,
				subtitle: `Portfolio ${params.portfolioId}${params.symbol ? ` · ${params.symbol}` : ""}`,
				severity: params.eventType === "BROKER_DISPATCH_FAILED" ? "critical" : "warning",
				message: params.message,
				fields: [
					{ label: "Portfolio ID", value: params.portfolioId },
					...(params.symbol ? [{ label: "Symbol", value: params.symbol }] : []),
					{ label: "Event", value: params.eventType },
				],
				userId: "model_portfolio_algo",
			});
		} catch (err) {
			logger.warn("[WorkspaceBridge] Algo Chat alert failed (non-fatal)", {
				event: "WORKSPACE_CHAT_ALERT_ERROR",
				user_id: "model_portfolio_algo",
				latency_ms: Date.now() - t0,
				status: "error",
				error: err instanceof Error ? err.message : String(err),
			});
		}
	}

	/**
	 * Dispatches a UICS adverse quarantine or RIA manual override event to the Compliance Chat Space.
	 */
	public async notifyUicsEvent(params: {
		symbol: string;
		event: "QUARANTINE_ENTERED" | "OVERRIDE_APPLIED";
		reason: string;
		actorId?: string;
	}): Promise<void> {
		if (!googleChatService.isConfigured("compliance")) return;
		const t0 = Date.now();
		try {
			await googleChatService.sendAlert({
				space: "compliance",
				title: `UICS ${params.event}: ${params.symbol}`,
				subtitle: params.actorId ? `Actor: ${params.actorId}` : "Consensus Bus",
				severity: "warning",
				message: params.reason,
				fields: [
					{ label: "Symbol", value: params.symbol },
					{ label: "Event", value: params.event },
				],
				userId: params.actorId ?? "uics_bus",
			});
		} catch (err) {
			logger.warn("[WorkspaceBridge] UICS Chat alert failed (non-fatal)", {
				event: "WORKSPACE_CHAT_ALERT_ERROR",
				user_id: "uics_bus",
				latency_ms: Date.now() - t0,
				status: "error",
				error: err instanceof Error ? err.message : String(err),
			});
		}
	}

	/**
	 * Archives an immutable daily POTD publication snapshot JSON to the Workspace Shared Drive Vault
	 * (backed by Google Vault 5-year SEBI IA/RA retention policy).
	 */
	public async archivePotdPublicationSnapshot(params: {
		recoDate: string;
		picks: Array<{
			category: string;
			symbol?: string | null;
			instrumentName: string;
			recoPrice: number;
			targetPrice: number;
			stoplossPrice: number;
			confidenceScore?: number;
		}>;
		covarianceSummary?: Record<string, unknown> | null;
	}): Promise<{ archived: boolean; fileId?: string; webViewLink?: string }> {
		if (!googleWorkspaceDriveService.isConfigured()) {
			return { archived: false };
		}
		const t0 = Date.now();
		try {
			const payload = {
				archive_version: WORKSPACE_BRIDGE_VERSION,
				archived_at: new Date().toISOString(),
				reco_date: params.recoDate,
				pick_count: params.picks.length,
				covariance_summary: params.covarianceSummary ?? null,
				picks: params.picks,
				sebi_retention_note: "SEBI (IA/RA) 5-Year Immutable Publication Archive",
			};
			const result = await googleWorkspaceDriveService.uploadToSharedDrive({
				fileName: `POTD_Archive_${params.recoDate}_${Date.now()}.json`,
				content: Buffer.from(JSON.stringify(payload, null, 2), "utf8"),
				sourceMimeType: "application/json",
				clientCode: "SEBI-VAULT-POTD",
				userId: "potd_archiver",
			});
			logger.info("[WorkspaceBridge] Archived POTD snapshot to Google Workspace Drive Vault", {
				event: "POTD_DRIVE_VAULT_ARCHIVED",
				user_id: "potd_archiver",
				latency_ms: Date.now() - t0,
				status: "success",
				fileId: result.fileId,
			});
			return { archived: true, fileId: result.fileId, webViewLink: result.webViewLink };
		} catch (err) {
			logger.warn("[WorkspaceBridge] POTD Drive Vault archival failed (non-fatal)", {
				event: "POTD_DRIVE_VAULT_ERROR",
				user_id: "potd_archiver",
				latency_ms: Date.now() - t0,
				status: "error",
				error: err instanceof Error ? err.message : String(err),
			});
			return { archived: false };
		}
	}

	/**
	 * Dispatches the automated Clara-CIO Morning POTD Scorecard to Google Chat (Ops space)
	 * and optionally Gmail/SMTP when `CIO_DIGEST_EMAIL` or `ADMIN_EMAIL` is configured.
	 *
	 * Purpose: Give the CIO desk immediate post-run visibility into daily POTD coverage,
	 *          exchange session mode, rationale quality, and latency.
	 * Inputs: Date (IST), session mode, generated picks count, covered/missing categories,
	 *         latencyMs, and optional boilerplateFallbackCount / exchangeNote.
	 * Outputs: `{ chatSent: boolean; emailSent: boolean }`.
	 * Edge cases: Completely non-fatal; silently no-ops when Chat webhook and digest email are unset.
	 */
	public async dispatchPotdMorningScorecard(params: {
		recoDate: string;
		sessionMode: "FULL_NSE" | "HOLIDAY_GLOBAL_MCX";
		totalPicks: number;
		categoriesCovered: string[];
		categoriesMissing: string[];
		boilerplateFallbackCount: number;
		latencyMs: number;
		exchangeNote?: string;
	}): Promise<{ chatSent: boolean; emailSent: boolean }> {
		const t0 = Date.now();
		let chatSent = false;
		let emailSent = false;

		const coverageRatio = `${params.categoriesCovered.length}/${params.categoriesCovered.length + params.categoriesMissing.length}`;
		const severity: "info" | "warning" =
			params.totalPicks === 0 || params.boilerplateFallbackCount > 0 ? "warning" : "info";

		const summaryLines = [
			`Session: ${params.sessionMode}${params.exchangeNote ? ` (${params.exchangeNote})` : ""}`,
			`Picks Generated: ${params.totalPicks} across ${coverageRatio} categories`,
			`Covered: ${params.categoriesCovered.join(", ") || "None"}`,
			...(params.categoriesMissing.length > 0
				? [`0-Pick Categories: ${params.categoriesMissing.join(", ")}`]
				: []),
			`Generic Fallback Rationales: ${params.boilerplateFallbackCount}/${params.totalPicks}`,
			`Generation Latency: ${(params.latencyMs / 1000).toFixed(1)}s`,
		];

		if (googleChatService.isConfigured("ops")) {
			try {
				await googleChatService.sendAlert({
					space: "ops",
					title: `Clara-CIO Morning POTD Scorecard (${params.recoDate})`,
					subtitle: `${params.totalPicks} picks · ${coverageRatio} categories · ${(params.latencyMs / 1000).toFixed(1)}s`,
					severity,
					message: summaryLines.join("\n"),
					fields: [
						{ label: "Session Mode", value: params.sessionMode },
						{ label: "Picks Generated", value: String(params.totalPicks) },
						{ label: "Category Coverage", value: coverageRatio },
						{ label: "Fallback Rationales", value: `${params.boilerplateFallbackCount}/${params.totalPicks}` },
					],
					userId: "clara_cio_desk",
				});
				chatSent = true;
			} catch (err) {
				logger.warn("[WorkspaceBridge] Clara-CIO Chat scorecard failed (non-fatal)", {
					event: "CLARA_CIO_CHAT_SCORECARD_ERROR",
					user_id: "clara_cio_desk",
					latency_ms: Date.now() - t0,
					status: "error",
					error: err instanceof Error ? err.message : String(err),
				});
			}
		}

		const digestEmail = process.env.CIO_DIGEST_EMAIL || process.env.ADMIN_EMAIL;
		if (digestEmail) {
			try {
				const { emailService } = await import("../email-service");
				await emailService.sendEmail({
					to: digestEmail,
					subject: `[Clara-CIO] POTD Morning Scorecard — ${params.recoDate} (${params.totalPicks} picks, ${coverageRatio} categories)`,
					html: `
						<h2>Clara-CIO Morning POTD Scorecard (${params.recoDate})</h2>
						<p><strong>Session Mode:</strong> ${params.sessionMode}${params.exchangeNote ? ` — ${params.exchangeNote}` : ""}</p>
						<ul>
							<li><strong>Total Picks Generated:</strong> ${params.totalPicks}</li>
							<li><strong>Categories Covered (${coverageRatio}):</strong> ${params.categoriesCovered.join(", ") || "None"}</li>
							<li><strong>0-Pick Categories:</strong> ${params.categoriesMissing.join(", ") || "None"}</li>
							<li><strong>Generic Fallback Rationales:</strong> ${params.boilerplateFallbackCount}/${params.totalPicks}</li>
							<li><strong>Job Latency:</strong> ${(params.latencyMs / 1000).toFixed(1)}s</li>
						</ul>
						<p style="font-size:12px;color:#666;">FintekPro Clara-CIO Desk · FASP-AI v1.0 Decision Support Telemetry</p>
					`,
					text: summaryLines.join("\n"),
				});
				emailSent = true;
			} catch (err) {
				logger.warn("[WorkspaceBridge] Clara-CIO Email scorecard failed (non-fatal)", {
					event: "CLARA_CIO_EMAIL_SCORECARD_ERROR",
					user_id: "clara_cio_desk",
					latency_ms: Date.now() - t0,
					status: "error",
					error: err instanceof Error ? err.message : String(err),
				});
			}
		}

		logger.info("[WorkspaceBridge] Clara-CIO Morning Scorecard processed", {
			event: "CLARA_CIO_SCORECARD_DISPATCHED",
			user_id: "clara_cio_desk",
			latency_ms: Date.now() - t0,
			status: "success",
			chatSent,
			emailSent,
		});

		return { chatSent, emailSent };
	}
}

export const workspaceInstitutionalBridge = new WorkspaceInstitutionalBridge();
