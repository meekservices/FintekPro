/**
 * @file brandingResolver.ts
 * @description Resolves white-label RIA / Advisor custom branding overrides for
 *              Research Note PDF, PPTX, and One-Pager exports.
 *
 * Hierarchy:
 * 1. Explicit sanitized `req.body?.branding` overrides (highest priority)
 * 2. Authenticated advisor profile from `agents` table (`firmName`, `sebiRegNumber`, `arnCode`, `euinNumber`, `tagline`)
 * 3. Default FintekPro Research institutional theme
 */

import type { Request } from "express";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { agents } from "@shared/schema";
import type { ReportBranding } from "./reportService";

function cleanStr(val: unknown, maxLen = 120): string | undefined {
	if (typeof val !== "string") return undefined;
	const trimmed = val.replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen);
	return trimmed || undefined;
}

function cleanHex(val: unknown): string | undefined {
	if (typeof val !== "string") return undefined;
	const trimmed = val.trim().replace(/^#/, "");
	return /^[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toUpperCase() : undefined;
}

/**
 * Resolves advisor/RIA branding for a research report export request.
 *
 * @param req - Express request (reads authenticated user ID and optional body.branding overrides)
 * @returns Sanitized ReportBranding object or undefined if using platform defaults
 */
export async function resolveReportBranding(req: Request): Promise<ReportBranding | undefined> {
	let profileBrand: ReportBranding = {};

	const userId = (req as any).user?.id;
	if (userId) {
		try {
			const [agent] = await db
				.select()
				.from(agents)
				.where(eq(agents.userId, String(userId)))
				.limit(1);

			if (agent) {
				profileBrand = {
					firmName: cleanStr((agent as any).firmName, 80),
					advisorName: cleanStr((agent as any).marketingName || agent.fullName, 80),
					sebiRegNumber: cleanStr((agent as any).sebiRegNumber, 40),
					arnCode: cleanStr(agent.arnCode, 30),
					euinNumber: cleanStr(agent.euinNumber, 30),
					tagline: cleanStr((agent as any).tagline, 100),
					contactLine: cleanStr(
						[(agent as any).marketingEmail || agent.email, (agent as any).marketingPhone || agent.phone]
							.filter(Boolean)
							.join(" · "),
						100,
					),
				};
			}
		} catch {
			// Graceful fallback if agent profile lookup fails
		}
	}

	const raw = (req.body?.branding && typeof req.body.branding === "object")
		? (req.body.branding as Record<string, unknown>)
		: {};

	const merged: ReportBranding = {
		firmName: cleanStr(raw.firmName, 80) ?? profileBrand.firmName,
		advisorName: cleanStr(raw.advisorName, 80) ?? profileBrand.advisorName,
		sebiRegNumber: cleanStr(raw.sebiRegNumber, 40) ?? profileBrand.sebiRegNumber,
		arnCode: cleanStr(raw.arnCode, 30) ?? profileBrand.arnCode,
		euinNumber: cleanStr(raw.euinNumber, 30) ?? profileBrand.euinNumber,
		tagline: cleanStr(raw.tagline, 100) ?? profileBrand.tagline,
		primaryColor: cleanHex(raw.primaryColor),
		darkColor: cleanHex(raw.darkColor),
		contactLine: cleanStr(raw.contactLine, 100) ?? profileBrand.contactLine,
		customDisclaimer: cleanStr(raw.customDisclaimer, 240),
	};

	const hasAny = Object.values(merged).some((v) => Boolean(v));
	return hasAny ? merged : undefined;
}
