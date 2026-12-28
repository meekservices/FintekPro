import { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { logger } from "../logger";

export const generateCsrfToken = () => {
	return crypto.randomBytes(32).toString("hex");
};

/**
 * Enhanced CSRF protection with diagnostic logging for production triage.
 */
export const createCsrfProtection = () => {
	return (req: Request, res: Response, next: NextFunction) => {
		// 1. Skip GET/HEAD/OPTIONS
		if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
			return next();
		}

		// 2. Bypass CSRF for machine-originated POST endpoints that cannot carry
		//    a browser CSRF token (e.g. ErrorBoundary componentDidCatch, feedback).
		// CSRF is exempt for:
		// 1. Machine-originated endpoints that cannot carry a browser CSRF token
		// 2. eSign endpoints — protected by requireAuth; CSRF token is unavailable in
		//    post-provider-redirect and embedded iframe contexts typical of eSign flows
		// 3. Document upload routes — same rationale as eSign
		//
		// IMPORTANT: This middleware is mounted at app.use('/api', ...) so Express
		// strips the '/api' prefix from req.path. Use paths WITHOUT the /api prefix here.
		// e.g. POST /api/esign/initiate → req.path === '/esign/initiate'
		const CSRF_EXEMPT_PATHS = [
			"/errors/ingest",
			"/errors/feedback",
			"/esign/initiate",
			"/esign/verify",
			"/esign/resend-otp",
			"/esign/generate-hash",
			"/esign/documents",
			"/esign/user-signature/sign",
			"/esign/user-signature/validate",
			"/esign/ai", // AI analysis — protected by requireAuth; CSRF token
			// unavailable in document preview / post-redirect contexts
			"/documents/upload",
			"/sessions/check", // Pre-login POST — called before CSRF token exists in session
			"/login", // Login POST — session/CSRF token not yet established
			"/login/otp", // OTP login — same reason
			"/login/pin", // PIN login — same reason
			"/login/request-otp",
			"/login/verify-otp",
			"/login/verify-pin",
			"/register", // Registration — no session yet
			"/academy/calculator", // Public stateless exam financial calculator (zero state mutation)
			"/academy/waitlist", // Public pre-login Academy early-bird waitlist form (idempotent)
			// External provider webhooks — protected by fail-closed HMAC signature verification
			"/webhooks",
			"/payments/cashfree/webhook",
			"/payments/phonepe/callback",
			"/subscriptions/webhook",
			"/unlisted/payment/webhook",
			"/twilio",
			"/zoho/webhooks",
			"/sandbox/webhooks",
			"/iris/webhook",
			// Server-to-server bridge from FintekPro-TaxLegal — protected by fail-closed HMAC-SHA256
			// signature and timestamp replay window (verifyBridgeSignature in taxlegal-bridge-routes.ts)
			"/taxlegal-bridge",
		];
		if (
			CSRF_EXEMPT_PATHS.some(
				(p) => req.path === p || req.path.startsWith(p + "/"),
			)
		) {
			return next();
		}

		// 3. Bypass CSRF ONLY for mobile app Bearer JWT requests (never when a session cookie is present)
		const authHeader = req.headers.authorization;
		const hasBearerJwt =
			typeof authHeader === "string" && authHeader.startsWith("Bearer ");
		const hasSessionCookie =
			typeof req.headers.cookie === "string" &&
			req.headers.cookie.includes("fintekpro.sid");
		if (
			req.headers["x-platform"] === "mobile" &&
			hasBearerJwt &&
			!hasSessionCookie
		) {
			return next();
		}

		const sessionToken = (req.session as any)?.csrfToken;
		const headerToken = req.headers["x-csrf-token"];

		// 4. Validate token match — happy path
		if (
			typeof sessionToken === "string" &&
			typeof headerToken === "string" &&
			sessionToken.length > 0 &&
			headerToken.length === sessionToken.length &&
			crypto.timingSafeEqual(
				Buffer.from(headerToken, "utf8"),
				Buffer.from(sessionToken, "utf8"),
			)
		) {
			return next();
		}

		// 5. Reject missing or mismatched CSRF tokens (fail closed — client retries after GET /api/csrf-token)
		const errorCode = !sessionToken ? "CSRF_TOKEN_REQUIRED" : "CSRF_TOKEN_INVALID";
		const logData = {
			timestamp: new Date().toISOString(),
			method: req.method,
			path: req.path,
			host: req.get("host"),
			origin: req.get("origin"),
			userAgent: req.get("user-agent"),
			hasSession: !!req.session,
			sessionId: req.session?.id?.slice(0, 8) ?? "NONE",
			code: errorCode,
			ip: req.ip || req.headers["x-forwarded-for"],
		};

		logger.warn(`[CSRF_FAILURE] 🛡️ Blocked ${req.method} ${req.path}`, logData);

		res.status(403).json({
			error: "Invalid CSRF token",
			message: "Security validation failed. Please refresh and try again.",
			code: errorCode,
		});
	};
};
