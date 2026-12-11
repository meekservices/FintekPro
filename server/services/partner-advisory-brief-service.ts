/**
 * Partner Advisory Market Pulse Service
 * Adheres strictly to FintekPro GCR v1.0 + SEBI FASP-AI v1.0
 *
 * Purpose:
 *   Provides verified, advisory-grade market context for the Partner Portal
 *   (indices, FX, sovereign yields, commodities, top movers, and copy-ready
 *   proposal briefs). Powered by the Daily Market Brief Engine and Google
 *   Workspace Sheets live benchmarks (~15m delayed, zero IP blocks).
 *
 * Compliance:
 *   - Partners are advisory / referral / proposal-only (no live trade execution)
 *   - Exposes engine_version, calculation_timestamp, provenance, and explainability
 *   - Includes mandatory SEBI market-risk & delayed-data disclosures
 */

import { logger } from "../logger";
import {
	inProcessMarketSnapshotStore,
	MARKET_BRIEF_ENGINE_VERSION,
	type MarketBriefFeedHealth,
	type MarketBriefSnapshot,
} from "./market-brief-engine";
import {
	GOOGLE_SHEETS_ADVISORY_DISCLAIMER,
	isGoogleSheetsFeedConfigured,
} from "./google-sheets-market-feed";

export const PARTNER_ADVISORY_BRIEF_VERSION = "1.0.0-partner-workspace";

export interface PartnerMarketPulseResponse {
	engine_version: string;
	brief_engine_version: string;
	calculation_timestamp: string;
	asOfDate: string;
	settledAsOfDate?: string;
	dataMode: "LIVE" | "EOD_SETTLED";
	workspaceIntegration: {
		googleSheetsFeedActive: boolean;
		benchmarksSheetUrl: string | null;
		delayedMinutes: number;
		calendarBookingPath: string;
	};
	indices: {
		indian: Array<{ name: string; symbol: string; price: number; changePercent: number }>;
		global: Array<{ name: string; symbol: string; price: number; changePercent: number; currency: string }>;
	};
	forex: {
		usdInr: number;
		changePercent?: number;
		source: string;
	};
	sovereign: {
		gsec10Y: number;
		gsec2Y?: number;
		spread10Y2YBps?: number;
		realYield10Y: number;
		trepsWar: number;
	};
	commodities: {
		brentUsd: number;
		brentMcxInr: number;
		goldMcxPrice: number;
		silverMcxPrice: number;
	};
	topMovers: MarketBriefSnapshot["topMovers"];
	provenance: MarketBriefSnapshot["provenance"];
	feedStatus: MarketBriefFeedHealth[];
	proposalCopyText: string;
	disclaimers: {
		sebiRiskDisclosure: string;
		dataDelayNotice: string;
	};
	explainability: {
		inputs_used: Record<string, unknown>;
		formula_applied: string;
		intermediate_steps: string[];
	};
}

/**
 * Formats a clean, SEBI-compliant market brief snippet ready for partners to
 * paste into Google Docs investment proposals or Gmail client follow-ups.
 *
 * @param snapshot - Verified MarketBriefSnapshot
 * @param sheetsActive - Whether Google Workspace Sheets live feed contributed
 * @returns Plain-text / Markdown-friendly proposal summary
 * @edgeCases Safely omits missing optional indices rather than printing NaN.
 */
function buildProposalCopyText(snapshot: MarketBriefSnapshot, sheetsActive: boolean): string {
	const lines: string[] = [
		`FintekPro Market Context (${snapshot.asOfDate})`,
		`Data Mode: ${snapshot.dataMode ?? "EOD_SETTLED"} | Source: ${sheetsActive ? "Google Finance via Google Workspace (~15 min delayed)" : snapshot.provenance?.indicesSource ?? "FintekPro EOD"}`,
		"",
		"Key Market Benchmarks:",
	];

	if (snapshot.indices?.nifty50) {
		const n = snapshot.indices.nifty50;
		lines.push(`• Nifty 50: ${n.price.toLocaleString("en-IN")} (${n.changePercent >= 0 ? "+" : ""}${n.changePercent.toFixed(2)}%)`);
	}
	if (snapshot.indices?.sensex) {
		const s = snapshot.indices.sensex;
		lines.push(`• BSE Sensex: ${s.price.toLocaleString("en-IN")} (${s.changePercent >= 0 ? "+" : ""}${s.changePercent.toFixed(2)}%)`);
	}
	if (snapshot.indices?.bankNifty) {
		const b = snapshot.indices.bankNifty;
		lines.push(`• Nifty Bank: ${b.price.toLocaleString("en-IN")} (${b.changePercent >= 0 ? "+" : ""}${b.changePercent.toFixed(2)}%)`);
	}
	if (snapshot.indices?.sp500) {
		const sp = snapshot.indices.sp500;
		lines.push(`• S&P 500: ${sp.price.toLocaleString("en-US")} (${sp.changePercent >= 0 ? "+" : ""}${sp.changePercent.toFixed(2)}%)`);
	}

	lines.push(
		`• USD/INR: ₹${snapshot.forex.usdInr.toFixed(4)}`,
		`• India 10Y G-Sec Yield: ${snapshot.sovereign.gsec10Y.toFixed(2)}% (Real Yield: ${snapshot.sovereign.realYield10Y >= 0 ? "+" : ""}${snapshot.sovereign.realYield10Y.toFixed(2)}%)`,
		`• Brent Crude: $${snapshot.commodities.brentUsd.toFixed(2)}/bbl | MCX Gold: ₹${snapshot.commodities.goldMcxPrice.toLocaleString("en-IN")}/10g`,
		"",
		`Calculated at: ${snapshot.calculation_timestamp}`,
		`Disclaimer: ${GOOGLE_SHEETS_ADVISORY_DISCLAIMER}`,
	);

	return lines.join("\n");
}

/**
 * Fetches the verified advisory Market Pulse payload for the Partner Portal.
 *
 * @param partnerId - Authenticated partner user ID (for structured audit logs)
 * @param forceRefresh - When true, forces a fresh upstream snapshot refresh
 * @returns PartnerMarketPulseResponse with full provenance and SEBI disclaimers
 * @edgeCases Gracefully returns cached/EOD snapshot if live feeds are temporarily degraded.
 */
export async function getPartnerAdvisoryMarketPulse(
	partnerId: string,
	forceRefresh = false,
): Promise<PartnerMarketPulseResponse> {
	const t0 = Date.now();
	const snapshot = await inProcessMarketSnapshotStore.getSnapshot("india", forceRefresh);
	const sheetId = process.env.FINTEKPRO_BENCHMARKS_SHEET_ID?.trim() || null;
	const sheetsFeedHealth = snapshot.feedStatus?.find((f) => f.feedId === "google-workspace-sheets");
	const googleSheetsFeedActive = Boolean(isGoogleSheetsFeedConfigured() && sheetsFeedHealth?.status === "live");

	const indianIndices: PartnerMarketPulseResponse["indices"]["indian"] = [];
	if (snapshot.indices?.nifty50) indianIndices.push({ name: "Nifty 50", symbol: "NIFTY50", ...snapshot.indices.nifty50 });
	if (snapshot.indices?.sensex) indianIndices.push({ name: "BSE Sensex", symbol: "SENSEX", ...snapshot.indices.sensex });
	if (snapshot.indices?.bankNifty) indianIndices.push({ name: "Nifty Bank", symbol: "BANKNIFTY", ...snapshot.indices.bankNifty });

	const globalIndices: PartnerMarketPulseResponse["indices"]["global"] = [];
	if (snapshot.indices?.sp500) globalIndices.push({ name: "S&P 500", symbol: "SPX", ...snapshot.indices.sp500, currency: "USD" });
	if (snapshot.indices?.nasdaq) globalIndices.push({ name: "Nasdaq 100", symbol: "NDX", ...snapshot.indices.nasdaq, currency: "USD" });
	if (snapshot.indices?.dow) globalIndices.push({ name: "Dow Jones", symbol: "DJI", ...snapshot.indices.dow, currency: "USD" });
	if (snapshot.indices?.nikkei225) globalIndices.push({ name: "Nikkei 225", symbol: "N225", ...snapshot.indices.nikkei225, currency: "JPY" });

	const payload: PartnerMarketPulseResponse = {
		engine_version: PARTNER_ADVISORY_BRIEF_VERSION,
		brief_engine_version: snapshot.engine_version || MARKET_BRIEF_ENGINE_VERSION,
		calculation_timestamp: snapshot.calculation_timestamp || new Date().toISOString(),
		asOfDate: snapshot.asOfDate,
		settledAsOfDate: snapshot.settledAsOfDate,
		dataMode: snapshot.dataMode ?? "EOD_SETTLED",
		workspaceIntegration: {
			googleSheetsFeedActive,
			benchmarksSheetUrl: sheetId ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit` : null,
			delayedMinutes: 15,
			calendarBookingPath: "/settings?tab=integrations",
		},
		indices: {
			indian: indianIndices,
			global: globalIndices,
		},
		forex: {
			usdInr: snapshot.forex.usdInr,
			changePercent: snapshot.forex.changePercent,
			source: snapshot.forex.source,
		},
		sovereign: {
			gsec10Y: snapshot.sovereign.gsec10Y,
			gsec2Y: snapshot.sovereign.gsec2Y,
			spread10Y2YBps: snapshot.sovereign.spread10Y2YBps,
			realYield10Y: snapshot.sovereign.realYield10Y,
			trepsWar: snapshot.sovereign.trepsWar,
		},
		commodities: {
			brentUsd: snapshot.commodities.brentUsd,
			brentMcxInr: snapshot.commodities.brentMcxInr,
			goldMcxPrice: snapshot.commodities.goldMcxPrice,
			silverMcxPrice: snapshot.commodities.silverMcxPrice,
		},
		topMovers: snapshot.topMovers ?? [],
		provenance: snapshot.provenance,
		feedStatus: snapshot.feedStatus ?? [],
		proposalCopyText: buildProposalCopyText(snapshot, googleSheetsFeedActive),
		disclaimers: {
			sebiRiskDisclosure:
				"SEBI Advisory Disclosure: Investments in securities market are subject to market risks. Past performance is not indicative of future returns. Final investment decisions require explicit client confirmation.",
			dataDelayNotice: GOOGLE_SHEETS_ADVISORY_DISCLAIMER,
		},
		explainability: {
			inputs_used: {
				asOfDate: snapshot.asOfDate,
				googleSheetsFeedActive,
				feedsCount: snapshot.feedStatus?.length ?? 0,
				...(snapshot.explainability?.inputs_used ?? {}),
			},
			formula_applied: "inProcessMarketSnapshotStore(india) + Google Workspace Sheets corridor-validated overlay",
			intermediate_steps: snapshot.explainability?.intermediate_steps ?? [],
		},
	};

	logger.info("[PartnerAdvisoryBriefService] Served partner market pulse", {
		event: "PARTNER_MARKET_PULSE_SERVED",
		user_id: partnerId,
		latency_ms: Date.now() - t0,
		status: "success",
		googleSheetsFeedActive,
		dataMode: payload.dataMode,
	});

	return payload;
}
