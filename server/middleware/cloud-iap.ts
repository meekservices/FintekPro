/* eslint-disable no-console */
/**
 * Google Cloud Identity-Aware Proxy (IAP) Zero-Trust Middleware
 *
 * Purpose:
 *   Verifies the `x-goog-iap-jwt-assertion` JWT header injected by Google Cloud IAP
 *   in front of Cloud Run admin routes (`admin.fintekpro.com`).
 *   Only enforces when `GOOGLE_CLOUD_IAP_ENABLED=true` so local dev and non-IAP
 *   deployments remain unaffected.
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Zero trust: cryptographic verification using Google IAP public keys
 * - Enforces Workspace hosted domain (`GOOGLE_WORKSPACE_DOMAIN`)
 * - Structured logs: { event, user_id, latency_ms, status }
 * - No hardcoded secrets or audiences
 */

import { Request, Response, NextFunction } from "express";
import { OAuth2Client } from "google-auth-library";
import { googleWorkspaceAuth } from "../services/google-workspace-auth";

export interface CloudIapUser {
	email: string;
	sub: string;
	hostedDomain?: string;
}

declare global {
	namespace Express {
		interface Request {
			iapUser?: CloudIapUser;
		}
	}
}

const iapClient = new OAuth2Client();
let cachedPubKeys: Record<string, string> | null = null;
let cachedPubKeysExpiresAt = 0;
const PUBKEY_TTL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Purpose: Fetches and caches Google Cloud IAP public keys for JWT signature verification.
 * Inputs: None.
 * Outputs: Record<keyId, pemCert>.
 * Edge cases: Refreshes cache hourly; throws if Google endpoint unreachable.
 */
async function getIapPublicKeys(): Promise<Record<string, string>> {
	if (cachedPubKeys && Date.now() < cachedPubKeysExpiresAt) {
		return cachedPubKeys;
	}
	const res = await iapClient.getIapPublicKeys();
	cachedPubKeys = res.pubkeys;
	cachedPubKeysExpiresAt = Date.now() + PUBKEY_TTL_MS;
	return cachedPubKeys;
}

/**
 * Purpose: Verifies a raw Cloud IAP JWT assertion string against Google's public keys
 *          and expected IAP audience.
 * Inputs: iapJwt (string), expectedAudience (string).
 * Outputs: CloudIapUser if valid, throws otherwise.
 * Edge cases: Rejects expired tokens, wrong issuer, wrong audience, or external domain.
 */
export async function verifyCloudIapJwt(
	iapJwt: string,
	expectedAudience: string,
): Promise<CloudIapUser> {
	const pubkeys = await getIapPublicKeys();
	const ticket = await iapClient.verifySignedJwtWithCertsAsync(
		iapJwt,
		pubkeys,
		expectedAudience,
		["https://cloud.google.com/iap"],
	);
	const payload = ticket.getPayload();
	if (!payload?.email || !payload?.sub) {
		throw new Error("IAP JWT missing required email or sub claim");
	}

	const expectedDomain = googleWorkspaceAuth.getWorkspaceDomain();
	const emailLower = payload.email.toLowerCase();
	const hd =
		typeof payload.hd === "string"
			? payload.hd.toLowerCase()
			: emailLower.split("@")[1];

	if (hd !== expectedDomain) {
		throw new Error(
			`IAP identity domain '${hd || "unknown"}' does not match '${expectedDomain}'`,
		);
	}

	return {
		email: emailLower,
		sub: payload.sub,
		hostedDomain: hd,
	};
}

/**
 * Purpose: Express middleware enforcing Cloud IAP verification on protected admin routes.
 * Inputs: Express req, res, next.
 * Outputs: Calls next() on valid IAP JWT (or when IAP is disabled), 401/403 otherwise.
 * Edge cases: Fails closed in production if IAP is enabled without GOOGLE_CLOUD_IAP_AUDIENCE.
 */
export async function requireCloudIap(
	req: Request,
	res: Response,
	next: NextFunction,
): Promise<void> {
	if (process.env.GOOGLE_CLOUD_IAP_ENABLED !== "true") {
		next();
		return;
	}

	const startMs = Date.now();
	const audience = process.env.GOOGLE_CLOUD_IAP_AUDIENCE;
	if (!audience) {
		console.error(
			JSON.stringify({
				event: "CLOUD_IAP_MISCONFIGURED",
				user_id: "system",
				latency_ms: Date.now() - startMs,
				status: "ERROR",
				message: "GOOGLE_CLOUD_IAP_ENABLED=true but GOOGLE_CLOUD_IAP_AUDIENCE is not set",
			}),
		);
		res.status(503).json({
			success: false,
			error: {
				error_code: "CLOUD_IAP_MISCONFIGURED",
				message: "Cloud IAP audience is not configured.",
				retryable: false,
			},
		});
		return;
	}

	const iapJwt = req.headers["x-goog-iap-jwt-assertion"];
	if (!iapJwt || typeof iapJwt !== "string") {
		console.warn(
			JSON.stringify({
				event: "CLOUD_IAP_MISSING_HEADER",
				user_id: "anonymous",
				latency_ms: Date.now() - startMs,
				status: "REJECTED",
				path: req.path,
			}),
		);
		res.status(401).json({
			success: false,
			error: {
				error_code: "CLOUD_IAP_REQUIRED",
				message: "Cloud IAP assertion header is required.",
				retryable: false,
			},
		});
		return;
	}

	try {
		const iapUser = await verifyCloudIapJwt(iapJwt, audience);
		req.iapUser = iapUser;
		console.log(
			JSON.stringify({
				event: "CLOUD_IAP_VERIFIED",
				user_id: iapUser.email,
				latency_ms: Date.now() - startMs,
				status: "SUCCESS",
				path: req.path,
			}),
		);
		next();
	} catch (err: unknown) {
		const msg = err instanceof Error ? err.message : String(err);
		console.warn(
			JSON.stringify({
				event: "CLOUD_IAP_REJECTED",
				user_id: "unknown",
				latency_ms: Date.now() - startMs,
				status: "REJECTED",
				error: msg,
			}),
		);
		res.status(403).json({
			success: false,
			error: {
				error_code: "CLOUD_IAP_INVALID",
				message: "Invalid or unauthorized Cloud IAP identity.",
				retryable: false,
			},
		});
	}
}
