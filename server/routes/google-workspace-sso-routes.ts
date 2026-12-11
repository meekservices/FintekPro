/* eslint-disable no-console */
/**
 * Google Workspace OIDC SSO & Cloud IAP Routes (Phase 1)
 *
 * Purpose:
 *   Provides domain-restricted (`hd=fintekpro.com`) Google Workspace SSO for
 *   internal staff (Admins, RIAs/Advisors, CAs, Compliance, Support) with
 *   optional Google Workspace Groups -> FintekPro RBAC role synchronization.
 *
 * Security:
 * - Enforces hosted domain (`hd`) claim and `email_verified === true`
 * - Uses CSRF `state` token stored in Express session
 * - Never exposes raw tokens to clients
 * - Structured audit logging per GCR v1.0
 */

import { Router, Request, Response } from "express";
import crypto from "crypto";
import { db } from "../db";
import { users } from "@shared/schema";
import { eq } from "drizzle-orm";
import { googleWorkspaceAuth } from "../services/google-workspace-auth";

const router = Router();

interface WorkspaceSsoSession {
	workspaceSsoState?: string;
	workspaceSsoReturnTo?: string;
}

/**
 * GET /api/auth/google-workspace/status
 * Public diagnostic check showing whether Workspace SSO is enabled for this domain.
 */
router.get("/status", (_req: Request, res: Response) => {
	const health = googleWorkspaceAuth.getHealthStatus();
	res.json({
		success: true,
		data: {
			enabled: health.oidcSsoConfigured,
			domain: health.domain,
			dwdConfigured: health.dwdConfigured,
		},
		meta: { timestamp: new Date().toISOString(), version: "1.0" },
	});
});

/**
 * GET /api/auth/google-workspace/login
 * Initiates Google Workspace OIDC authorization code flow restricted to `hd`.
 */
router.get("/login", (req: Request, res: Response) => {
	const startMs = Date.now();
	try {
		if (!googleWorkspaceAuth.isOidcConfigured()) {
			return res.status(503).json({
				success: false,
				error: {
					error_code: "WORKSPACE_SSO_NOT_CONFIGURED",
					message: "Google Workspace SSO is not configured.",
					retryable: false,
				},
			});
		}

		const domain = googleWorkspaceAuth.getWorkspaceDomain();
		const state = crypto.randomBytes(24).toString("hex");
		const returnTo =
			typeof req.query.returnTo === "string" &&
			req.query.returnTo.startsWith("/")
				? req.query.returnTo
				: "/admin";

		const sess = req.session as unknown as WorkspaceSsoSession;
		sess.workspaceSsoState = state;
		sess.workspaceSsoReturnTo = returnTo;

		const protocol = req.headers["x-forwarded-proto"] || req.protocol;
		const host = req.get("host");
		const redirectUri =
			process.env.GOOGLE_WORKSPACE_SSO_REDIRECT_URI ||
			`${protocol}://${host}/api/auth/google-workspace/callback`;

		const oauthClient = googleWorkspaceAuth.createOidcClient(redirectUri);
		const authUrl = oauthClient.generateAuthUrl({
			access_type: "online",
			scope: ["openid", "email", "profile"],
			prompt: "select_account",
			hd: domain,
			state,
		});

		console.log(
			JSON.stringify({
				event: "WORKSPACE_SSO_INITIATED",
				user_id: "anonymous",
				latency_ms: Date.now() - startMs,
				status: "REDIRECT",
				domain,
			}),
		);

		return res.redirect(authUrl);
	} catch (err: unknown) {
		const msg = err instanceof Error ? err.message : String(err);
		console.error(
			JSON.stringify({
				event: "WORKSPACE_SSO_INIT_ERROR",
				user_id: "anonymous",
				latency_ms: Date.now() - startMs,
				status: "ERROR",
				error: msg,
			}),
		);
		return res.status(500).json({
			success: false,
			error: {
				error_code: "WORKSPACE_SSO_INIT_FAILED",
				message: "Failed to initiate Google Workspace login",
				retryable: true,
			},
		});
	}
});

/**
 * GET /api/auth/google-workspace/callback
 * Verifies Google OIDC ID token, checks `hd` domain claim, syncs Workspace Groups -> RBAC,
 * and establishes an authenticated Passport session.
 */
router.get("/callback", async (req: Request, res: Response) => {
	const startMs = Date.now();
	try {
		const { code, state } = req.query;
		const sess = req.session as unknown as WorkspaceSsoSession;

		if (!code || typeof code !== "string") {
			return res.redirect("/auth?error=missing_sso_code");
		}
		if (!state || state !== sess.workspaceSsoState) {
			return res.redirect("/auth?error=invalid_sso_state");
		}

		const returnTo = sess.workspaceSsoReturnTo || "/admin";
		delete sess.workspaceSsoState;
		delete sess.workspaceSsoReturnTo;

		const protocol = req.headers["x-forwarded-proto"] || req.protocol;
		const host = req.get("host");
		const redirectUri =
			process.env.GOOGLE_WORKSPACE_SSO_REDIRECT_URI ||
			`${protocol}://${host}/api/auth/google-workspace/callback`;

		const oauthClient = googleWorkspaceAuth.createOidcClient(redirectUri);
		const { tokens } = await oauthClient.getToken(code);

		if (!tokens.id_token) {
			return res.redirect("/auth?error=missing_id_token");
		}

		const clientId =
			process.env.GOOGLE_WORKSPACE_SSO_CLIENT_ID ||
			process.env.GOOGLE_CLIENT_ID;
		const ticket = await oauthClient.verifyIdToken({
			idToken: tokens.id_token,
			audience: clientId,
		});

		const payload = ticket.getPayload();
		const expectedDomain = googleWorkspaceAuth.getWorkspaceDomain();

		if (
			!payload ||
			!payload.email ||
			!payload.email_verified ||
			payload.hd?.toLowerCase() !== expectedDomain
		) {
			console.warn(
				JSON.stringify({
					event: "WORKSPACE_SSO_DOMAIN_REJECTED",
					user_id: payload?.email || "unknown",
					latency_ms: Date.now() - startMs,
					status: "REJECTED",
					expected_domain: expectedDomain,
					received_hd: payload?.hd || "none",
				}),
			);
			return res.redirect("/auth?error=workspace_domain_not_allowed");
		}

		const normalizedEmail = payload.email.toLowerCase();

		// Look up existing FintekPro staff user by email
		const [existingUser] = await db
			.select()
			.from(users)
			.where(eq(users.email, normalizedEmail))
			.limit(1);

		if (!existingUser) {
			console.warn(
				JSON.stringify({
					event: "WORKSPACE_SSO_USER_NOT_PROVISIONED",
					user_id: normalizedEmail,
					latency_ms: Date.now() - startMs,
					status: "REJECTED",
				}),
			);
			return res.redirect("/auth?error=workspace_user_not_provisioned");
		}

		// Sync Google Workspace Groups -> FintekPro RBAC roles if DWD Directory API is configured
		const workspaceGroups =
			await googleWorkspaceAuth.getUserWorkspaceGroups(normalizedEmail);
		const groupRoles =
			googleWorkspaceAuth.mapWorkspaceGroupsToRoles(workspaceGroups);

		let activeUser = existingUser;
		if (groupRoles.length > 0) {
			const mergedRoles = Array.from(
				new Set([...(existingUser.roles || []), ...groupRoles]),
			);
			const [updated] = await db
				.update(users)
				.set({
					roles: mergedRoles,
					lastLoginAt: new Date(),
					updatedAt: new Date(),
				})
				.where(eq(users.id, existingUser.id))
				.returning();
			if (updated) activeUser = updated;
		} else {
			await db
				.update(users)
				.set({ lastLoginAt: new Date(), updatedAt: new Date() })
				.where(eq(users.id, existingUser.id));
		}

		req.login(activeUser, (loginErr) => {
			if (loginErr) {
				console.error(
					JSON.stringify({
						event: "WORKSPACE_SSO_SESSION_ERROR",
						user_id: activeUser.id,
						latency_ms: Date.now() - startMs,
						status: "ERROR",
						error: loginErr.message,
					}),
				);
				return res.redirect("/auth?error=session_init_failed");
			}

			console.log(
				JSON.stringify({
					event: "WORKSPACE_SSO_LOGIN_SUCCESS",
					user_id: activeUser.id,
					latency_ms: Date.now() - startMs,
					status: "SUCCESS",
					domain: expectedDomain,
					synced_group_roles: groupRoles,
				}),
			);

			return res.redirect(returnTo);
		});
	} catch (err: unknown) {
		const msg = err instanceof Error ? err.message : String(err);
		console.error(
			JSON.stringify({
				event: "WORKSPACE_SSO_CALLBACK_ERROR",
				user_id: "unknown",
				latency_ms: Date.now() - startMs,
				status: "ERROR",
				error: msg,
			}),
		);
		return res.redirect("/auth?error=workspace_sso_failed");
	}
});

export default router;
