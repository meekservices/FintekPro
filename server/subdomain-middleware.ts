import dns from "dns";
import { Request, Response, NextFunction } from "express";
import { logger } from "./logger";

let taxLegalDnsLive = false;
let taxLegalDnsLastCheckedAt = 0;
let uprankDnsLive = false;
let uprankDnsLastCheckedAt = 0;

function refreshTaxLegalDnsStatus(): void {
	const now = Date.now();
	const ttlMs = taxLegalDnsLive ? 5 * 60 * 1000 : 30 * 1000;
	if (now - taxLegalDnsLastCheckedAt < ttlMs) return;
	taxLegalDnsLastCheckedAt = now;
	dns.lookup("taxlegal.fintekpro.com", (err) => {
		taxLegalDnsLive = !err;
	});
}

function refreshUprankDnsStatus(): void {
	const now = Date.now();
	const ttlMs = uprankDnsLive ? 5 * 60 * 1000 : 30 * 1000;
	if (now - uprankDnsLastCheckedAt < ttlMs) return;
	uprankDnsLastCheckedAt = now;
	dns.lookup("uprank.fintekpro.com", (err) => {
		uprankDnsLive = !err;
	});
}

// Extend Express Request interface to include subdomain info
declare global {
	namespace Express {
		interface Request {
			isAdminPortal?: boolean;
			isCaPortal?: boolean;
			isPartnerPortal?: boolean;
			isAgentPortal?: boolean;
			subdomain?: string;
		}
	}
}

/**
 * Middleware to detect subdomain from hostname and set portal context
 * Supports:
 * - admin.fintekpro.com → Admin Portal
 * - taxlegal.fintekpro.com → CA / CS / Legal Portal
 * - ca.fintekpro.com → CA / CS / Legal Portal (legacy alias, 301 redirects to taxlegal.fintekpro.com)
 * - partner.fintekpro.com → Agent / Partner Portal
 * - agent.fintekpro.com → Agent Portal (legacy alias)
 * - fintekpro.com / www.fintekpro.com → Client Portal
 * - admin.localhost:5000 → Admin Portal (dev)
 * - taxlegal.localhost:5000 / ca.localhost:5000 → CA / CS / Legal Portal (dev)
 * - partner.localhost:5000 → Agent Portal (dev)
 * - agent.localhost:5000 → Agent Portal (dev)
 * - localhost:5000 → Client Portal (dev)
 */
export function subdomainDetection(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	// CRITICAL: Prioritize X-Forwarded-Host for Cloud Run / Firebase Proxy compatibility
	const xForwardedHost = req.get("x-forwarded-host");
	const hostname = (
		xForwardedHost ||
		req.hostname ||
		req.get("host") ||
		""
	).toLowerCase();

	// ── Graceful Decommission: 301 Permanent Redirect agent.fintekpro.com → partner.fintekpro.com ──
	if (
		hostname === "agent.fintekpro.com" ||
		hostname.startsWith("agent.fintekpro.")
	) {
		logger.info("REDIRECT_LEGACY_AGENT_SUBDOMAIN", {
			event: "REDIRECT_LEGACY_AGENT_SUBDOMAIN",
			from: hostname,
			to: "partner.fintekpro.com",
			url: req.originalUrl,
		});
		return res.redirect(301, `https://partner.fintekpro.com${req.originalUrl}`);
	}

	// ── Graceful Decommission: 301 Permanent Redirect ca.fintekpro.com → taxlegal.fintekpro.com ──
	// Only redirect non-/api/ document requests once taxlegal.fintekpro.com resolves in DNS
	// (or when explicitly forced/tested) so live API calls and pre-DNS traffic never break.
	if (
		hostname === "ca.fintekpro.com" ||
		hostname.startsWith("ca.fintekpro.")
	) {
		const isApiRequest = (req.path || req.originalUrl || "").startsWith("/api/");
		if (!isApiRequest) {
			refreshTaxLegalDnsStatus();
			const shouldRedirect =
				taxLegalDnsLive ||
				process.env.NODE_ENV === "test" ||
				process.env.FORCE_TAXLEGAL_REDIRECT === "true";
			if (shouldRedirect) {
				logger.info("REDIRECT_LEGACY_CA_SUBDOMAIN", {
					event: "REDIRECT_LEGACY_CA_SUBDOMAIN",
					from: hostname,
					to: "taxlegal.fintekpro.com",
					url: req.originalUrl,
				});
				return res.redirect(
					301,
					`https://taxlegal.fintekpro.com${req.originalUrl}`,
				);
			}
		}
	}

	// ── Perimeter Separation: 301 Permanent Redirect academy.fintekpro.com → uprank.fintekpro.com ──
	if (
		hostname === "academy.fintekpro.com" ||
		hostname.startsWith("academy.fintekpro.")
	) {
		const isApiRequest = (req.path || req.originalUrl || "").startsWith("/api/");
		if (!isApiRequest) {
			refreshUprankDnsStatus();
			const shouldRedirect =
				uprankDnsLive ||
				process.env.NODE_ENV === "test" ||
				process.env.FORCE_UPRANK_REDIRECT === "true";
			if (shouldRedirect) {
				logger.info("REDIRECT_LEGACY_ACADEMY_SUBDOMAIN", {
					event: "REDIRECT_LEGACY_ACADEMY_SUBDOMAIN",
					from: hostname,
					to: "uprank.fintekpro.com",
					url: req.originalUrl,
				});
				return res.redirect(
					301,
					`https://uprank.fintekpro.com${req.originalUrl}`,
				);
			}
		}
	}

	const debugEnabled =
		process.env.DEBUG_SUBDOMAIN === "true" ||
		process.env.NODE_ENV !== "production";
	if (debugEnabled) {
		logger.info("SUBDOMAIN_DEBUG", { event: "SUBDOMAIN_DEBUG", path: req.path });
		logger.info("SUBDOMAIN_DEBUG", {
			event: "SUBDOMAIN_DEBUG",
			host: req.get("host"),
			xForwardedHost,
			reqHostname: req.hostname,
			using: hostname,
		});
		logger.info("SUBDOMAIN_DEBUG", {
			event: "SUBDOMAIN_DEBUG",
			xForwardedProto: req.get("x-forwarded-proto"),
			origin: req.get("origin"),
		});
	}

	// Extract subdomain
	const parts = hostname.split(".");
	let subdomain = "";

	// Skip portal parsing for Cloud Run internal URLs or common GCP domains
	// IMPORTANT: When a request arrives via the internal .a.run.app URL, check the
	// X-Forwarded-Host or Origin header to recover the true subdomain.
	if (
		hostname.includes(".a.run.app") ||
		hostname.includes("cloudfunctions.net")
	) {
		// Try to recover true subdomain from X-Forwarded-Host or Origin
		const originHost = (req.get("origin") || "")
			.replace(/^https?:\/\//, "")
			.split(":")[0]
			.toLowerCase();
		const forwardedParts = (xForwardedHost || originHost || "").split(".");
		if (forwardedParts.length > 2 &&
			forwardedParts[0] !== "www" &&
			["admin", "partner", "agent", "ca", "taxlegal"].includes(forwardedParts[0])
		) {
			subdomain =
				forwardedParts[0] === "agent"
					? "partner"
					: forwardedParts[0] === "taxlegal"
						? "ca"
						: forwardedParts[0];
			logger.info("SUBDOMAIN_GCP_RECOVERED", { event: "SUBDOMAIN_GCP_RECOVERED", subdomain, hostname });
		} else {
			subdomain = "";
			logger.info("SUBDOMAIN_GCP_DEFAULT", { event: "SUBDOMAIN_GCP_DEFAULT", hostname });
		}
		if (debugEnabled) {
			logger.info("SUBDOMAIN_GCP_HEADERS", { event: "SUBDOMAIN_GCP_HEADERS", headers: req.headers });
		}
	}
	// For localhost development (admin.localhost, taxlegal.localhost, ca.localhost, partner.localhost, agent.localhost, or just localhost)
	else if (
		hostname.includes("localhost") ||
		hostname.includes("0.0.0.0") ||
		hostname.includes("127.0.0.1")
	) {
		if (parts[0] === "admin") {
			subdomain = "admin";
		} else if (parts[0] === "ca" || parts[0] === "taxlegal") {
			subdomain = "ca";
		} else if (parts[0] === "partner" || parts[0] === "agent") {
			subdomain = "partner";
		} else {
			subdomain = "";
		}
	}
	// For production domains (e.g. partner.fintekpro.com, taxlegal.fintekpro.com or fintekpro.com)
	else if (parts.length >= 2) {
		// If we have more than 2 parts, the first part is likely a subdomain
		// Example: partner.fintekpro.com -> parts = ['partner', 'fintekpro', 'com'] -> length 3
		if (parts.length > 2 && parts[0] !== "www") {
			subdomain =
				parts[0] === "agent"
					? "partner"
					: parts[0] === "taxlegal"
						? "ca"
						: parts[0];
		} else {
			subdomain = "";
		}
	}

	// Development-only override - NEVER allow in production
	if (process.env.NODE_ENV !== "production") {
		if (req.query.portal) {
			const portalStr = String(req.query.portal);
			subdomain =
				portalStr === "agent"
					? "partner"
					: portalStr === "taxlegal"
						? "ca"
						: portalStr;
		} else if (req.query.admin === "true") {
			subdomain = "admin";
		} else if (req.query.ca === "true" || req.query.taxlegal === "true") {
			subdomain = "ca";
		} else if (req.query.partner === "true" || req.query.agent === "true") {
			subdomain = "partner";
		}
	}

	// Set flags on request
	req.subdomain = subdomain;
	req.isAdminPortal = subdomain === "admin";
	req.isCaPortal = subdomain === "ca";
	req.isPartnerPortal = subdomain === "partner";
	req.isAgentPortal = subdomain === "partner"; // legacy alias to partner

	if (req.isCaPortal && typeof res?.setHeader === "function") {
		res.setHeader("X-FintekPro-Portal-Boundary", "taxlegal-isolated");
	}

	// Log only for portal requests to reduce noise (disabled by default)
	// Enable with DEBUG_SUBDOMAIN=true for troubleshooting
	if (process.env.DEBUG_SUBDOMAIN === "true" &&
		(req.isAdminPortal || req.isCaPortal || req.isPartnerPortal || req.isAgentPortal)
	) {
		logger.info("SUBDOMAIN_DETECTED", { event: "SUBDOMAIN_DETECTED", subdomain, hostname });
	}

	next();
}

/**
 * Middleware to restrict routes to admin portal only
 * SECURITY: Requires BOTH admin subdomain AND admin user role
 */
export async function requireAdminPortal(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	// First check: Must be on admin subdomain
	if (!req.isAdminPortal) {
		return res.status(403).json({
			error: "Access denied",
			message: "This resource is only available on the admin portal",
			redirectTo: `https://admin.${req.hostname}`,
		});
	}

	// Second check: User must be authenticated
	if (!req.user) {
		return res.status(401).json({
			error: "Authentication required",
			message: "Please log in to access the admin portal",
		});
	}

	// Third check: User must have admin role
	const userRoles = req.user.roles || [];
	const isAdmin =
		userRoles.includes("admin") ||
		userRoles.includes("superadmin") ||
		userRoles.includes("super_admin");

	if (!isAdmin) {
		return res.status(403).json({
			error: "Access denied",
			message: "Admin privileges required",
		});
	}

	next();
}

export function isAdminUser(user: any): boolean {
	const userRoles: string[] = Array.isArray(user?.roles)
		? user.roles
		: user?.role
			? [user.role]
			: [];
	return (
		userRoles.includes("admin") ||
		userRoles.includes("superadmin") ||
		userRoles.includes("super_admin")
	);
}

/**
 * Middleware to restrict routes to partner portal only (taxlegal.fintekpro.com or partner.fintekpro.com)
 * SECURITY: Requires CA/Tax & Legal/Partner subdomain AND partner/agent/ca user role. Admin/Superadmin may access from any portal.
 */
export async function requirePartnerPortal(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	// First check: User must be authenticated
	if (!req.user) {
		return res.status(401).json({
			error: "Authentication required",
			message: "Please log in to access the partner portal",
		});
	}

	// Admin / Superadmin have full cross-portal access
	if (isAdminUser(req.user)) {
		return next();
	}

	// Second check: Must be on CA or partner subdomain
	if (!req.isCaPortal && !req.isPartnerPortal) {
		return res.status(403).json({
			error: "Access denied",
			message: "This resource is only available on the partner / CA portal",
			redirectTo: `https://taxlegal.${req.hostname.replace(/^(admin\.|partner\.|agent\.|ca\.|taxlegal\.)/, "")}`,
		});
	}

	// Third check: User must have agent/partner/ca/cs/advocate role depending on subdomain
	const userRoles = req.user.roles || [];
	const isCaProfessional =
		userRoles.includes("ca") ||
		userRoles.includes("chartered_accountant") ||
		userRoles.includes("cs") ||
		userRoles.includes("company_secretary") ||
		userRoles.includes("advocate") ||
		userRoles.includes("admin") ||
		userRoles.includes("super_admin") ||
		userRoles.includes("superadmin");
	const isPartner =
		isCaProfessional ||
		userRoles.includes("partner") ||
		userRoles.includes("partner_ops") ||
		userRoles.includes("agent") ||
		userRoles.includes("master_agent") ||
		userRoles.includes("sub_agent");

	if (req.isCaPortal && !isCaProfessional) {
		return res.status(403).json({
			error: "Access denied",
			message: "Only CA, CS, and Advocate roles may access taxlegal.fintekpro.com",
		});
	}

	if (!isPartner) {
		return res.status(403).json({
			error: "Access denied",
			message: "Partner / CA privileges required",
		});
	}

	next();
}

/**
 * Middleware to restrict routes to agent portal only (partner.fintekpro.com or agent.fintekpro.com)
 * SECURITY: Requires agent or partner subdomain AND agent user role. Admin/Superadmin may access from any portal.
 */
export async function requireAgentPortal(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	// First check: User must be authenticated
	if (!req.user) {
		return res.status(401).json({
			error: "Authentication required",
			message: "Please log in to access the partner portal",
		});
	}

	// Admin / Superadmin have full cross-portal access
	if (isAdminUser(req.user)) {
		return next();
	}

	// Second check: Must be on agent or partner subdomain
	if (!req.isAgentPortal && !req.isPartnerPortal) {
		return res.status(403).json({
			error: "Access denied",
			message: "This resource is only available on the partner portal",
			redirectTo: `https://partner.${req.hostname.replace(/^(admin\.|partner\.|agent\.|ca\.|taxlegal\.)/, "")}`,
		});
	}

	// Third check: User must have agent role
	const userRoles = req.user.roles || [];
	const isAgent =
		userRoles.includes("agent") ||
		userRoles.includes("master_agent") ||
		userRoles.includes("sub_agent") ||
		userRoles.includes("partner") ||
		userRoles.includes("partner_ops") ||
		userRoles.includes("admin") ||
		userRoles.includes("super_admin") ||
		userRoles.includes("superadmin");

	if (!isAgent) {
		return res.status(403).json({
			error: "Access denied",
			message: "Partner privileges required",
		});
	}

	next();
}

/**
 * Middleware to restrict routes to client portal only (Admin/Superadmin allowed across all portals)
 */
export function requireClientPortal(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	if (req.user && isAdminUser(req.user)) {
		return next();
	}
	if (req.isAdminPortal || req.isCaPortal || req.isPartnerPortal || req.isAgentPortal) {
		return res.status(403).json({
			error: "Access denied",
			message:
				"This resource is not available on the admin, CA, partner, or agent portal",
			redirectTo: `https://${req.hostname.replace(/^(admin\.|partner\.|agent\.|ca\.|taxlegal\.)/, "")}`,
		});
	}
	next();
}

/**
 * Stamped the session with the current portal type to prevent portal hopping
 * called during login verification.
 */
export function stampSessionPortal(req: Request, portalType?: string) {
	if (req.session) {
		const finalPortalType = portalType || req.subdomain || "main";
		(req.session as any).portalType = finalPortalType;

		if (process.env.DEBUG_SUBDOMAIN === "true") {
			logger.info("SUBDOMAIN_STAMP", {
				event: "SUBDOMAIN_STAMP",
				sessionId: req.sessionID,
				portal: finalPortalType,
			});
		}
	}
}

/**
 * Middleware to validate that session portal matches current subdomain.
 * If mismatch detected, forces logout for security.
 * Only enforced for authenticated users on non-main portals.
 */
export function validateSessionPortal(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	if (!req.user || !req.session) {
		return next();
	}

	const currentPortal = req.subdomain || "main";

	// Admin / Superadmin may traverse any portal freely without forced logout
	if (isAdminUser(req.user)) {
		(req.session as any).portalType = currentPortal;
		return next();
	}

	const sessionPortal = (req.session as any).portalType;

	if (!sessionPortal) {
		(req.session as any).portalType = currentPortal;
		return next();
	}

	const isPrivilegedPortal = (p: string) =>
		["admin", "partner", "agent", "ca", "taxlegal"].includes(p);

	// ── CLOUD RUN INTERNAL ROUTING SAFEGUARD ────────────────────────────────────
	// When requests arrive via the Cloud Run internal URL (*.a.run.app), subdomain
	// detection may fall back to '' / 'main' even though the user is on the portal.
	// In this case currentPortal = '' which creates a false mismatch.
	// We check if user actually has the required role for their stored session portal.
	if (
		(currentPortal === "" || currentPortal === "main") &&
		isPrivilegedPortal(sessionPortal)
	) {
		const userRoles = req.user.roles || [];
		let hasSessionPortalRole = false;
		if (sessionPortal === "admin") {
			hasSessionPortalRole =
				userRoles.includes("admin") ||
				userRoles.includes("superadmin") ||
				userRoles.includes("super_admin");
		} else if (sessionPortal === "ca" || sessionPortal === "taxlegal") {
			hasSessionPortalRole =
				userRoles.includes("ca") ||
				userRoles.includes("chartered_accountant") ||
				userRoles.includes("cs") ||
				userRoles.includes("company_secretary") ||
				userRoles.includes("advocate") ||
				userRoles.includes("admin") ||
				userRoles.includes("super_admin") ||
				userRoles.includes("superadmin");
		} else if (sessionPortal === "partner" || sessionPortal === "agent") {
			hasSessionPortalRole =
				userRoles.includes("agent") ||
				userRoles.includes("master_agent") ||
				userRoles.includes("sub_agent") ||
				userRoles.includes("partner") ||
				userRoles.includes("partner_ops") ||
				userRoles.includes("admin") ||
				userRoles.includes("superadmin");
		}
		if (hasSessionPortalRole) {
			// Trust the session's portal binding — the user legitimately belongs there
			req.subdomain = sessionPortal;
			req.isAdminPortal = sessionPortal === "admin";
			req.isCaPortal = sessionPortal === "ca" || sessionPortal === "taxlegal";
			req.isPartnerPortal = sessionPortal === "partner";
			req.isAgentPortal = sessionPortal === "agent";
			return next();
		}
	}

	// Also allow partner <-> agent and ca <-> taxlegal interchange without mismatch
	const isPartnerAgentInterchange =
		(sessionPortal === "partner" && currentPortal === "agent") ||
		(sessionPortal === "agent" && currentPortal === "partner");
	const isCaTaxLegalInterchange =
		(sessionPortal === "ca" && currentPortal === "taxlegal") ||
		(sessionPortal === "taxlegal" && currentPortal === "ca");
	if (isPartnerAgentInterchange || isCaTaxLegalInterchange) {
		(req.session as any).portalType = currentPortal;
		return next();
	}

	const isMismatch =
		(isPrivilegedPortal(currentPortal) && sessionPortal !== currentPortal) ||
		(currentPortal === "" && isPrivilegedPortal(sessionPortal)) ||
		(currentPortal === "main" && isPrivilegedPortal(sessionPortal));

	if (isMismatch) {
		// Relaxed validation: If user has the required role for the current portal,
		// we allow the switch and update the session portal binding.
		const userRoles = req.user.roles || [];
		let hasAccess = false;

		if (currentPortal === "admin") {
			hasAccess =
				userRoles.includes("admin") ||
				userRoles.includes("superadmin") ||
				userRoles.includes("super_admin");
		} else if (currentPortal === "ca" || currentPortal === "taxlegal") {
			hasAccess =
				userRoles.includes("ca") ||
				userRoles.includes("chartered_accountant") ||
				userRoles.includes("cs") ||
				userRoles.includes("company_secretary") ||
				userRoles.includes("advocate") ||
				userRoles.includes("admin") ||
				userRoles.includes("super_admin") ||
				userRoles.includes("superadmin");
		} else if (currentPortal === "partner" || currentPortal === "agent") {
			hasAccess =
				userRoles.includes("agent") ||
				userRoles.includes("master_agent") ||
				userRoles.includes("sub_agent") ||
				userRoles.includes("partner") ||
				userRoles.includes("partner_ops") ||
				userRoles.includes("admin") ||
				userRoles.includes("superadmin");
		} else if (currentPortal === "main" || currentPortal === "") {
			hasAccess = true;
		}

		if (hasAccess) {
			logger.info("PORTAL_SWITCH", {
				event: "PORTAL_SWITCH",
				user_id: req.user.id,
				from: sessionPortal,
				to: currentPortal || "main",
			});
			(req.session as any).portalType = currentPortal;
			return next();
		}

		logger.warn("PORTAL_MISMATCH", {
			event: "PORTAL_MISMATCH",
			user_id: req.user.id,
			sessionPortal,
			currentPortal: currentPortal || "main",
		});
		req.logout((err) => {
			if (err) logger.error("PORTAL_LOGOUT_ERROR", { event: "PORTAL_LOGOUT_ERROR", error: String(err) });
			res.status(403).json({
				error: "Portal mismatch",
				message:
					"Your session was created on a different portal and you lack roles for the current one. Please log in again.",
				sessionPortal,
				currentPortal: currentPortal || "main",
				action: "force_logout",
			});
		});
		return;
	}

	next();
}
