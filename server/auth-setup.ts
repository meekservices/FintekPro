/* eslint-disable no-console */
import { Express, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import session from "express-session";
import passport from "passport";
import { storage } from "./storage";
import { validateSessionPortal } from "./subdomain-middleware";
import { STATUTORY_ROLES } from "@shared/roles";

// Extend express-session to include passport property
declare module "express-session" {
	interface SessionData {
		passport: {
			user: string;
		};
		portalType?: string;
	}
}

/**
 * Global authentication middleware to check if a user is logged in.
 * Exported for use in other route files.
 */
export function isAuthenticated(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	if (req.isAuthenticated()) {
		return next();
	}
	res
		.status(401)
		.json({ error: "Unauthorized", message: "Please log in to continue" });
}

export function getSessionSecret(): string {
	const sessionSecret =
		process.env.SESSION_SECRET ||
		(!process.env.NODE_ENV || process.env.NODE_ENV !== "production"
			? process.env.REPL_ID || `fintek-dev-session-${process.env.USER || "local"}`
			: undefined);

	if (!sessionSecret) {
		throw new Error("SESSION_SECRET must be configured in production.");
	}
	return sessionSecret;
}

/**
 * Sign a session ID in express-session/cookie-signature format (`s:<sid>.<hmac>`).
 */
export function signSessionId(sid: string): string {
	const sig = crypto
		.createHmac("sha256", getSessionSecret())
		.update(sid)
		.digest("base64")
		.replace(/=+$/, "");
	return `s:${sid}.${sig}`;
}

/**
 * Verify a signed session ID (`s:<sid>.<hmac>`) using constant-time comparison.
 * Returns the raw session ID if valid, or null if unsigned/tampered.
 */
export function verifySignedSessionId(signedValue: string): string | null {
	if (!signedValue || typeof signedValue !== "string") return null;
	if (!signedValue.startsWith("s:")) return null;

	const withoutPrefix = signedValue.slice(2);
	const dotIdx = withoutPrefix.lastIndexOf(".");
	if (dotIdx <= 0) return null;

	const rawSid = withoutPrefix.slice(0, dotIdx);
	const providedSig = withoutPrefix.slice(dotIdx + 1);
	if (!rawSid || !providedSig) return null;

	const expectedFull = signSessionId(rawSid);
	const expectedSig = expectedFull.slice(2 + rawSid.length + 1);

	const providedBuf = Buffer.from(providedSig, "utf8");
	const expectedBuf = Buffer.from(expectedSig, "utf8");
	if (providedBuf.length !== expectedBuf.length) return null;

	return crypto.timingSafeEqual(providedBuf, expectedBuf) ? rawSid : null;
}

export async function setupAuth(app: Express) {
	// 1. Session Store Configuration
	// We use the centralized storage.sessionStore instance to ensure pool consistency
	const sessionStore = storage.sessionStore;

	// 2. Cookie Configuration
	// DO NOT set a domain on the session cookie. A host-only cookie (no Domain attribute)
	// is scoped to exactly the current subdomain (e.g. agent.fintekpro.com) and is the
	// most reliable approach for single-subdomain portals.
	console.log(
		"[AUTH_SETUP] Session cookie: host-only (no Domain attribute) for maximum reliability",
	);

	// CRITICAL: Trust proxy must be set BEFORE session middleware.
	// express-session uses req.secure (which respects trust proxy) to decide whether
	// to set the Secure flag on the cookie at response time.
	app.set("trust proxy", true);

	const cookieOptions: session.CookieOptions = {
		maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
		httpOnly: true,
		secure: process.env.NODE_ENV === "production",
		// SameSite=None: required because the app sits behind a CDN proxy
		// (Firebase Hosting → Cloud Run). SameSite=Lax can block cookies in this context.
		// SameSite=None REQUIRES Secure=true (enforced above in production).
		sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
		path: "/",
		// No domain attribute: cookie is host-only, scoped to exact subdomain.
	};

	const sessionSecret = getSessionSecret();

	// 3. Register Session Middleware
	app.use(
		session({
			name: "fintekpro.sid",
			secret: sessionSecret,
			resave: false,
			saveUninitialized: false,
			rolling: false, // Stopped session write storm on every incoming request/poll
			store: sessionStore,
			cookie: cookieOptions,
			proxy: true,
		}),
	);

	// 4. Initialize Passport
	app.use(passport.initialize());
	app.use(passport.session());

	// 5. X-Session-ID Fallback Middleware (HMAC-verified only; query string params rejected)
	app.use(async (req: Request, res: Response, next: NextFunction) => {
		// Skip if already authenticated via cookie
		if (req.isAuthenticated()) {
			return next();
		}

		const headerSessionId = req.headers["x-session-id"] as string | undefined;
		if (!headerSessionId) {
			return next();
		}

		try {
			const rawSid = verifySignedSessionId(headerSessionId);
			if (!rawSid) {
				console.warn("[X-SESSION-ID] Rejected unsigned or invalid X-Session-ID header");
				return next();
			}

			// Get the session directly from the PostgreSQL store
			(sessionStore as any).get(rawSid, async (err: any, sessionData: any) => {
				if (err || !sessionData) {
					return next();
				}

				const passportUserId = sessionData?.passport?.user;
				if (!passportUserId) {
					return next();
				}

				// Restore the user object from the database
				const user = await storage.getUser(passportUserId);
				if (!user) {
					return next();
				}

				// Override sessionID to ensure updates are persisted back to rawSid
				req.sessionID = rawSid;

				// Manually attach the authenticated user to the request
				(req as any).user = user;
				(req as any).isAuthenticated = () => true;

				// Rebind req.session to rawSid via store.createSession so req.session.id === rawSid
				// (Object.assign alone leaves req.session.id locked to the initial ephemeral sid,
				// causing req.session.save() in /api/csrf-token to write to the wrong store key).
				if (
					typeof (sessionStore as any).createSession === "function" &&
					sessionData?.cookie
				) {
					const clonedSession = {
						...sessionData,
						cookie: { ...sessionData.cookie },
					};
					(sessionStore as any).createSession(req, clonedSession);
				} else if (req.session) {
					Object.assign(req.session, sessionData);
				}

				next();
			});
		} catch (e) {
			console.warn("[X-SESSION-ID] Fallback restore error:", e);
			next();
		}
	});

	// 6. Portal Context Validation
	// Ensure that the session portal context matches the current subdomain
	app.use(validateSessionPortal);

	// 7. Serialize/Deserialize User for persistent sessions
	passport.serializeUser((user: any, done) => {
		done(null, user.id);
	});

	passport.deserializeUser(async (id: string, done) => {
		try {
			const user = await storage.getUser(id);
			if (!user) {
				console.warn(
					`[PASSPORT] deserializeUser: user ${id} NOT FOUND in DB → session invalid`,
				);
				return done(null, false);
			}

			// Assign all mandatory statutory roles to superadmin
			if (user.roles?.includes("superadmin") || user.roles?.includes("super_admin")) {
				user.roles = Array.from(new Set([...user.roles, ...STATUTORY_ROLES]));
			}

			done(null, user);
		} catch (err: unknown) {
			// CRITICAL FIX: calling done(err) here propagates the DB error as an
			// Express error, causing subsequent requests to fail with 500 instead of
			// a clean 401. We call done(null, false) to gracefully invalidate the
			// session and let the client re-authenticate.
			const e = err as { message?: string; code?: string };
			console.error(
				`[PASSPORT] deserializeUser DB error for user ${id}: ${e.message ?? e.code ?? "unknown"} — session invalidated gracefully`,
			);
			done(null, false);
		}
	});

	console.log("✅ [AUTH_SETUP] Session and Passport middleware initialized!");

	// 8. Session Debug Endpoint — disabled in production, authenticated-only in non-prod
	app.get("/api/session-debug", (req: Request, res: Response) => {
		if (process.env.NODE_ENV === "production") {
			return res.status(404).json({ error: "Not found" });
		}
		if (!req.isAuthenticated() || !req.user) {
			return res.status(401).json({ error: "Unauthorized" });
		}
		const hasSession = !!req.session;
		const portalType = (req.session as any)?.portalType || null;
		const isAuth = req.isAuthenticated();
		const userId = (req as any).user?.id || null;
		const cookieHeader = req.headers.cookie || "";
		const hasFintekCookie = cookieHeader.includes("fintekpro.sid");
		const hasSessionHeader = !!req.headers["x-session-id"];

		res.json({
			hasSession,
			portalType,
			isAuthenticated: isAuth,
			userId,
			hasFintekCookie,
			hasSessionHeader,
			cookieNames: cookieHeader
				.split(";")
				.map((c: string) => c.trim().split("=")[0])
				.filter(Boolean),
		});
	});
}
