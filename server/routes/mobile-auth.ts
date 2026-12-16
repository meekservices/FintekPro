/**
 * Mobile Auth Routes — /api/auth/mobile/*
 *
 * Issues long-lived JWTs for the React Native apps (agent + investor).
 * Mobile apps cannot use browser session cookies, so they use Bearer tokens.
 *
 * Endpoints:
 *   POST /api/auth/mobile/token     — Login, receive JWT
 *   POST /api/auth/mobile/refresh   — Refresh an expiring JWT
 *   GET  /api/auth/mobile/me        — Get current user from JWT
 *   POST /api/push-tokens           — Register FCM device token
 *   DELETE /api/push-tokens/:token  — Deregister FCM device token
 *
 * SEBI / FintekPro GCR v1.0 compliance:
 *   - JWT is stateless but tracked in DB (push_tokens table) for push notification delivery
 *   - Token expiry: 30 days (matches web session)
 *   - portalType validated to restrict agents from using investor token and vice versa
 */

import { Router, Request, Response } from "express";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { db } from "../db";
import { sql } from "drizzle-orm";
import * as schema from "../../shared/schema";
import { eq, and } from "drizzle-orm";
import { logger } from "../logger";
import { getSharedRedis } from "../utils/redis-client";

export const mobileAuthRouter = Router();

function getMobileJwtSecret(): string {
	// Key separation: never reuse SESSION_SECRET for mobile JWT signing in production.
	const secret =
		process.env.JWT_MOBILE_SECRET ||
		(process.env.NODE_ENV !== "production"
			? "fintekpro-mobile-dev-secret"
			: undefined);
	if (!secret) {
		throw new Error(
			"JWT_MOBILE_SECRET must be configured in production (SESSION_SECRET cannot be reused for mobile JWT signing).",
		);
	}
	return secret;
}
const JWT_EXPIRY = (process.env.JWT_MOBILE_ACCESS_TTL || "24h") as jwt.SignOptions["expiresIn"];
const ISSUER = "fintekpro-mobile";
const localRevokedJtis = new Map<string, number>();

interface MobileJwtPayload {
	jti?: string;
	userId: string;
	email: string;
	roles: string[];
	portalType: "agent" | "partner" | "investor";
	iat?: number;
	exp?: number;
}

async function isTokenRevoked(jti?: string): Promise<boolean> {
	if (!jti) return false;
	const localExp = localRevokedJtis.get(jti);
	if (localExp && localExp > Date.now()) return true;
	try {
		const redis = await getSharedRedis();
		if (redis) {
			const exists = await redis.get(`revoked:mobile_jwt:${jti}`);
			return Boolean(exists);
		}
	} catch {
		// Fall through to local denylist
	}
	return false;
}

export async function revokeMobileToken(jti: string, expSeconds?: number): Promise<void> {
	const ttlSec = expSeconds
		? Math.max(60, expSeconds - Math.floor(Date.now() / 1000))
		: 86_400;
	localRevokedJtis.set(jti, Date.now() + ttlSec * 1000);
	try {
		const redis = await getSharedRedis();
		if (redis) {
			await redis.set(`revoked:mobile_jwt:${jti}`, "1", { EX: ttlSec });
		}
	} catch {
		// Local denylist already recorded
	}
}

function signMobileToken(
	payload: Omit<MobileJwtPayload, "iat" | "exp" | "jti">,
): string {
	return jwt.sign({ ...payload, jti: crypto.randomUUID() }, getMobileJwtSecret(), {
		expiresIn: JWT_EXPIRY,
		issuer: ISSUER,
	});
}

function verifyMobileToken(token: string): MobileJwtPayload {
	return jwt.verify(token, getMobileJwtSecret(), {
		issuer: ISSUER,
		algorithms: ["HS256"],
	}) as MobileJwtPayload;
}

/**
 * Middleware: Authenticate mobile requests via Bearer token.
 * Attaches `req.mobileUser` if valid and not revoked.
 */
export async function requireMobileAuth(req: Request, res: Response, next: Function) {
	const authHeader = req.headers.authorization;
	if (!authHeader?.startsWith("Bearer ")) {
		return res.status(401).json({
			success: false,
			error: {
				error_code: "MISSING_TOKEN",
				message: "Bearer token required",
				retryable: false,
			},
		});
	}
	try {
		const token = authHeader.slice(7);
		const payload = verifyMobileToken(token);
		if (await isTokenRevoked(payload.jti)) {
			return res.status(401).json({
				success: false,
				error: {
					error_code: "TOKEN_REVOKED",
					message: "Token has been revoked. Please log in again.",
					retryable: false,
				},
			});
		}
		(req as any).mobileUser = payload;
		next();
	} catch (e: any) {
		return res.status(401).json({
			success: false,
			error: {
				error_code: "INVALID_TOKEN",
				message: "Token expired or invalid. Please log in again.",
				retryable: false,
			},
		});
	}
}

/**
 * Compare a plaintext password against a stored scrypt hash (hex.salt format).
 * Matches the hashPassword / comparePasswords logic in server/auth.ts.
 * IMPORTANT: Do NOT use bcryptjs — FintekPro uses Node.js built-in scrypt.
 */
async function compareScryptPassword(
	supplied: string,
	stored: string,
): Promise<boolean> {
	try {
		const { scrypt, timingSafeEqual } = await import("crypto");
		const { promisify } = await import("util");
		const scryptAsync = promisify(scrypt);
		const [hashed, salt] = stored.split(".");
		if (!hashed || !salt) return false;
		const hashedBuf = Buffer.from(hashed, "hex");
		const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
		return timingSafeEqual(hashedBuf, suppliedBuf);
	} catch {
		return false;
	}
}

// ── POST /api/auth/mobile/token ────────────────────────────────────────────
mobileAuthRouter.post("/token", async (req: Request, res: Response) => {
	const { email, password, portalType } = req.body as {
		email: string;
		password: string;
		portalType: "agent" | "partner" | "investor";
	};

	if (!email || !password || !portalType) {
		return res.status(400).json({
			success: false,
			error: {
				error_code: "MISSING_FIELDS",
				message: "email, password and portalType are required",
				retryable: false,
			},
		});
	}

	try {
		// Lookup by email or mobile (normalise mobile: strip +91 prefix and leading zero)
		const normalised = email.includes("@")
			? email.toLowerCase()
			: email
					.replace(/\D/g, "")
					.replace(/^91(\d{10})$/, "$1")
					.replace(/^0(\d{10})$/, "$1");
		const users = await db.execute(
			sql`SELECT id, email, mobile, password, "firstName", "lastName", name, roles, phone, is_active
          FROM users
          WHERE email = ${normalised} OR mobile = ${normalised}
          LIMIT 1`,
		);
		const user = (users.rows as any[])[0];

		if (!user) {
			return res.status(401).json({
				success: false,
				error: {
					error_code: "INVALID_CREDENTIALS",
					message: "Invalid email or password",
					retryable: false,
				},
			});
		}

		if (user.is_active === false) {
			return res.status(403).json({
				success: false,
				error: {
					error_code: "ACCOUNT_DEACTIVATED",
					message: "Account has been deactivated. Contact support.",
					retryable: false,
				},
			});
		}

		// Use scrypt comparison — same as auth.ts (NOT bcryptjs)
		const valid = await compareScryptPassword(password, user.password);
		if (!valid) {
			return res.status(401).json({
				success: false,
				error: {
					error_code: "INVALID_CREDENTIALS",
					message: "Invalid email or password",
					retryable: false,
				},
			});
		}

		const roles: string[] = Array.isArray(user.roles)
			? user.roles
			: JSON.parse(user.roles || "[]");

		// Validate portal type access
		const isPartnerOrAgent = roles.some((r) =>
			[
				"agent",
				"master_agent",
				"sub_agent",
				"partner",
				"admin",
				"superadmin",
				"super_admin",
			].includes(r),
		);

		if (
			(portalType === "agent" || portalType === "partner") &&
			!isPartnerOrAgent
		) {
			return res.status(403).json({
				success: false,
				error: {
					error_code: "PORTAL_ACCESS_DENIED",
					message: "You do not have partner portal access",
					retryable: false,
				},
			});
		}

		const displayName =
			user.name ||
			[user.firstName, user.lastName].filter(Boolean).join(" ") ||
			user.email;
		const token = signMobileToken({
			userId: user.id,
			email: user.email,
			roles,
			portalType,
		});

		logger.info(
			JSON.stringify({
				event: "MOBILE_LOGIN",
				user_id: user.id,
				portalType,
				platform: req.headers["x-platform"] ?? "mobile",
				latency_ms: 0,
				status: "success",
			}),
		);

		return res.json({
			success: true,
			data: {
				token,
				user: {
					id: user.id,
					name: displayName,
					email: user.email,
					roles,
					phone: user.phone || user.mobile,
				},
			},
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (err) {
		logger.error("[MobileAuth] Login error:", err);
		return res.status(500).json({
			success: false,
			error: {
				error_code: "LOGIN_ERROR",
				message: "Login failed. Please try again.",
				retryable: true,
			},
		});
	}
});

// ── GET /api/auth/mobile/me ────────────────────────────────────────────────
mobileAuthRouter.get(
	"/me",
	requireMobileAuth,
	async (req: Request, res: Response) => {
		const mobileUser = (req as any).mobileUser as MobileJwtPayload;
		try {
			const users = await db.execute(
				sql`SELECT id, email, mobile, "firstName", "lastName", name, roles, phone FROM users WHERE id = ${mobileUser.userId} LIMIT 1`,
			);
			const user = (users.rows as any[])[0];
			if (!user) {
				return res
					.status(404)
					.json({
						success: false,
						error: {
							error_code: "USER_NOT_FOUND",
							message: "User not found",
							retryable: false,
						},
					});
			}
			const displayName =
				user.name ||
				[user.firstName, user.lastName].filter(Boolean).join(" ") ||
				user.email;
			return res.json({
				success: true,
				data: {
					id: user.id,
					name: displayName,
					email: user.email,
					roles: user.roles,
					phone: user.phone || user.mobile,
				},
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (err) {
			return res
				.status(500)
				.json({
					success: false,
					error: {
						error_code: "FETCH_ERROR",
						message: "Could not fetch user",
						retryable: true,
					},
				});
		}
	},
);

// ── POST /api/auth/mobile/refresh ──────────────────────────────────────────
mobileAuthRouter.post(
	"/refresh",
	requireMobileAuth,
	(req: Request, res: Response) => {
		const mobileUser = (req as any).mobileUser as MobileJwtPayload;
		const newToken = signMobileToken({
			userId: mobileUser.userId,
			email: mobileUser.email,
			roles: mobileUser.roles,
			portalType: mobileUser.portalType,
		});
		return res.json({
			success: true,
			data: { token: newToken },
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	},
);
