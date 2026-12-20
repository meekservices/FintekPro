/* eslint-disable no-console */
/**
 * Google Workspace Authentication & Domain-Wide Delegation (DWD) Service
 *
 * Purpose:
 *   Centralized credential and token manager for Google Workspace APIs
 *   (Gmail, Calendar/Meet, Drive/Docs/Sheets/Slides, Admin Directory, Chat).
 *   Uses a GCP Service Account with Domain-Wide Delegation (JWT impersonation)
 *   so internal advisors, admins, and automated jobs never need manual OAuth
 *   re-authentication.
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Zero hardcoded secrets (env vars only; private key never logged)
 * - Structured logs: { event, user_id, latency_ms, status }
 * - Self-healing: exponential backoff retry (max 3) + cached tokens
 * - Strict TypeScript typing & JSDoc
 */

import { JWT, OAuth2Client } from "google-auth-library";

export const WORKSPACE_SCOPES = {
	GMAIL_SEND: "https://www.googleapis.com/auth/gmail.send",
	GMAIL_MODIFY: "https://www.googleapis.com/auth/gmail.modify",
	GMAIL_COMPOSE: "https://www.googleapis.com/auth/gmail.compose",
	CALENDAR: "https://www.googleapis.com/auth/calendar",
	CALENDAR_EVENTS: "https://www.googleapis.com/auth/calendar.events",
	DRIVE: "https://www.googleapis.com/auth/drive",
	DRIVE_FILE: "https://www.googleapis.com/auth/drive.file",
	SHEETS_READONLY: "https://www.googleapis.com/auth/spreadsheets.readonly",
	SHEETS_READWRITE: "https://www.googleapis.com/auth/spreadsheets",
	ADMIN_GROUPS_READ:
		"https://www.googleapis.com/auth/admin.directory.group.readonly",
	MEET_SPACE_READ:
		"https://www.googleapis.com/auth/meetings.space.readonly",
} as const;

interface ServiceAccountCredentials {
	clientEmail: string;
	privateKey: string;
}

interface CachedToken {
	token: string;
	expiresAt: number;
}

export interface WorkspaceHealthStatus {
	domain: string;
	defaultSenderEmail: string;
	secondaryAdminEmail: string | null;
	dwdConfigured: boolean;
	oidcSsoConfigured: boolean;
	chatWebhookConfigured: boolean;
	sharedDriveConfigured: boolean;
	complianceCalendarConfigured: boolean;
	vaultRetentionNote: string;
}

const MAX_RETRIES = 3;
const TOKEN_BUFFER_MS = 5 * 60 * 1000; // Refresh 5 min before expiry

class GoogleWorkspaceAuthService {
	private tokenCache = new Map<string, CachedToken>();

	/**
	 * Purpose: Returns the configured Google Workspace hosted domain.
	 * Inputs: None.
	 * Outputs: Domain string (default: "fintekpro.com").
	 * Edge cases: Trims whitespace and lowercases.
	 */
	public getWorkspaceDomain(): string {
		return (process.env.GOOGLE_WORKSPACE_DOMAIN || "fintekpro.com")
			.trim()
			.toLowerCase();
	}

	/**
	 * Purpose: Returns the default impersonation subject email for DWD calls.
	 * Inputs: Optional preferred email.
	 * Outputs: Valid Workspace email address.
	 * Edge cases: Falls back to GOOGLE_WORKSPACE_ADMIN_EMAIL -> GOOGLE_WORKSPACE_SENDER_EMAIL -> support@<domain>.
	 */
	public getDefaultSubjectEmail(preferredEmail?: string): string {
		const domain = this.getWorkspaceDomain();
		if (
			preferredEmail &&
			preferredEmail.toLowerCase().endsWith(`@${domain}`)
		) {
			return preferredEmail.toLowerCase();
		}
		return (
			process.env.GOOGLE_WORKSPACE_SENDER_EMAIL ||
			process.env.GOOGLE_WORKSPACE_ADMIN_EMAIL ||
			`support@${domain}`
		).trim();
	}

	/**
	 * Purpose: Returns the secondary/fallback admin email for escalations & notifications.
	 * Inputs: None.
	 * Outputs: Trimmed email string or null if not configured.
	 * Edge cases: May be an external consumer Gmail (e.g., meekservices@gmail.com) — not used for DWD impersonation.
	 */
	public getSecondaryAdminEmail(): string | null {
		const raw = process.env.GOOGLE_WORKSPACE_SECONDARY_ADMIN_EMAIL?.trim();
		return raw && raw.includes("@") ? raw.toLowerCase() : null;
	}

	/**
	 * Purpose: Parses GCP Service Account credentials for Domain-Wide Delegation.
	 * Inputs: None (reads environment variables).
	 * Outputs: ServiceAccountCredentials or null if unconfigured.
	 * Edge cases: Supports raw JSON, base64-encoded JSON, or discrete CLIENT_EMAIL + PRIVATE_KEY env vars.
	 */
	public getServiceAccountCredentials(): ServiceAccountCredentials | null {
		const rawJson = process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON;
		if (rawJson) {
			try {
				const decoded = rawJson.trim().startsWith("{")
					? rawJson
					: Buffer.from(rawJson, "base64").toString("utf8");
				const parsed = JSON.parse(decoded) as {
					client_email?: string;
					private_key?: string;
				};
				if (parsed.client_email && parsed.private_key) {
					return {
						clientEmail: parsed.client_email,
						privateKey: parsed.private_key.replace(/\\n/g, "\n"),
					};
				}
			} catch {
				console.error(
					JSON.stringify({
						event: "WORKSPACE_SA_PARSE_ERROR",
						user_id: "system",
						latency_ms: 0,
						status: "ERROR",
						message: "Invalid GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON format",
					}),
				);
			}
		}

		const clientEmail = process.env.GOOGLE_WORKSPACE_CLIENT_EMAIL;
		const privateKey = process.env.GOOGLE_WORKSPACE_PRIVATE_KEY;
		if (clientEmail && privateKey) {
			return {
				clientEmail: clientEmail.trim(),
				privateKey: privateKey.replace(/\\n/g, "\n"),
			};
		}

		return null;
	}

	/**
	 * Purpose: Checks whether Domain-Wide Delegation service account is configured.
	 */
	public isDwdConfigured(): boolean {
		return this.getServiceAccountCredentials() !== null;
	}

	/**
	 * Purpose: Checks whether Google Workspace OIDC SSO client credentials are configured.
	 */
	public isOidcConfigured(): boolean {
		return Boolean(
			(process.env.GOOGLE_WORKSPACE_SSO_CLIENT_ID ||
				process.env.GOOGLE_CLIENT_ID) &&
				(process.env.GOOGLE_WORKSPACE_SSO_CLIENT_SECRET ||
					process.env.GOOGLE_CLIENT_SECRET),
		);
	}

	/**
	 * Purpose: Builds an OAuth2Client configured for Workspace OIDC SSO.
	 * Inputs: Optional redirectUri override.
	 * Outputs: OAuth2Client instance.
	 * Edge cases: Throws if client ID/secret are not configured.
	 */
	public createOidcClient(redirectUri?: string): OAuth2Client {
		const clientId =
			process.env.GOOGLE_WORKSPACE_SSO_CLIENT_ID ||
			process.env.GOOGLE_CLIENT_ID;
		const clientSecret =
			process.env.GOOGLE_WORKSPACE_SSO_CLIENT_SECRET ||
			process.env.GOOGLE_CLIENT_SECRET;
		const resolvedRedirect =
			redirectUri ||
			process.env.GOOGLE_WORKSPACE_SSO_REDIRECT_URI ||
			`${process.env.APP_URL || "https://fintekpro.com"}/api/auth/google-workspace/callback`;

		if (!clientId || !clientSecret) {
			throw new Error(
				"Google Workspace OIDC SSO credentials are not configured.",
			);
		}

		return new OAuth2Client(clientId, clientSecret, resolvedRedirect);
	}

	/**
	 * Purpose: Obtains a cached, short-lived OAuth2 access token via Domain-Wide Delegation
	 *          impersonating a Workspace user for the requested scopes.
	 * Inputs: scopes (string[]), subjectEmail (optional workspace user email).
	 * Outputs: Bearer access token string.
	 * Edge cases: Retries up to 3 times with exponential backoff on transient errors.
	 */
	public async getDelegatedAccessToken(
		scopes: string[],
		subjectEmail?: string,
	): Promise<string> {
		const creds = this.getServiceAccountCredentials();
		if (!creds) {
			throw new Error(
				"Google Workspace Domain-Wide Delegation (DWD) service account is not configured.",
			);
		}

		const subject = this.getDefaultSubjectEmail(subjectEmail);
		const cacheKey = `${subject}|${[...scopes].sort().join(",")}`;
		const cached = this.tokenCache.get(cacheKey);
		if (cached && cached.expiresAt > Date.now() + TOKEN_BUFFER_MS) {
			return cached.token;
		}

		const startMs = Date.now();
		let lastError: unknown;

		for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
			try {
				const jwtClient = new JWT({
					email: creds.clientEmail,
					key: creds.privateKey,
					scopes,
					subject,
				});

				const tokenResponse = await jwtClient.authorize();
				if (!tokenResponse.access_token) {
					throw new Error("Empty access token returned by Google OAuth2");
				}

				const expiresAt =
					tokenResponse.expiry_date || Date.now() + 55 * 60 * 1000;
				this.tokenCache.set(cacheKey, {
					token: tokenResponse.access_token,
					expiresAt,
				});

				console.log(
					JSON.stringify({
						event: "WORKSPACE_DWD_TOKEN_ISSUED",
						user_id: subject,
						latency_ms: Date.now() - startMs,
						status: "SUCCESS",
						scopes_count: scopes.length,
					}),
				);

				return tokenResponse.access_token;
			} catch (err) {
				lastError = err;
				const errMsg = err instanceof Error ? err.message : String(err);
				// Fail fast on non-transient OAuth scope/delegation errors instead of burning retry backoff
				if (
					errMsg.includes("unauthorized_client") ||
					errMsg.includes("invalid_grant") ||
					errMsg.includes("invalid_scope")
				) {
					break;
				}
				if (attempt < MAX_RETRIES) {
					await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
				}
			}
		}

		console.error(
			JSON.stringify({
				event: "WORKSPACE_DWD_TOKEN_FAILED",
				user_id: subject,
				latency_ms: Date.now() - startMs,
				status: "ERROR",
				error:
					lastError instanceof Error ? lastError.message : String(lastError),
			}),
		);
		throw lastError instanceof Error
			? lastError
			: new Error("Failed to acquire Google Workspace DWD access token");
	}

	/**
	 * Purpose: Fetches Google Workspace group memberships for a user via Admin SDK
	 *          Directory API (used to sync Workspace Groups -> FintekPro RBAC roles).
	 * Inputs: userEmail (string).
	 * Outputs: Array of group email addresses (empty array if DWD or Directory scope unavailable).
	 * Edge cases: Gracefully returns [] on permission/config errors (never crashes login).
	 */
	public async getUserWorkspaceGroups(userEmail: string): Promise<string[]> {
		if (!this.isDwdConfigured()) return [];

		const startMs = Date.now();
		try {
			const adminSubject =
				process.env.GOOGLE_WORKSPACE_ADMIN_EMAIL ||
				this.getDefaultSubjectEmail();
			const token = await this.getDelegatedAccessToken(
				[WORKSPACE_SCOPES.ADMIN_GROUPS_READ],
				adminSubject,
			);

			const url = `https://admin.googleapis.com/admin/directory/v1/groups?userKey=${encodeURIComponent(userEmail)}`;
			const resp = await fetch(url, {
				headers: { Authorization: `Bearer ${token}` },
			});

			if (!resp.ok) {
				return [];
			}

			const data = (await resp.json()) as {
				groups?: Array<{ email?: string }>;
			};
			const groups = (data.groups || [])
				.map((g) => g.email?.toLowerCase())
				.filter((e): e is string => Boolean(e));

			console.log(
				JSON.stringify({
					event: "WORKSPACE_GROUPS_FETCHED",
					user_id: userEmail,
					latency_ms: Date.now() - startMs,
					status: "SUCCESS",
					groups_count: groups.length,
				}),
			);

			return groups;
		} catch (err) {
			console.warn(
				JSON.stringify({
					event: "WORKSPACE_GROUPS_FETCH_FALLBACK",
					user_id: userEmail,
					latency_ms: Date.now() - startMs,
					status: "PARTIAL",
					error: err instanceof Error ? err.message : String(err),
				}),
			);
			return [];
		}
	}

	/**
	 * Purpose: Maps Google Workspace Group emails to FintekPro RBAC roles.
	 * Inputs: groupEmails (string[]).
	 * Outputs: Deduplicated array of FintekPro role names.
	 */
	public mapWorkspaceGroupsToRoles(groupEmails: string[]): string[] {
		const domain = this.getWorkspaceDomain();
		const roleMap: Record<string, string> = {
			[`admins@${domain}`]: "admin",
			[`superadmins@${domain}`]: "superadmin",
			[`rias@${domain}`]: "agent",
			[`advisors@${domain}`]: "agent",
			[`partners@${domain}`]: "partner",
			[`compliance@${domain}`]: "compliance",
			[`ca@${domain}`]: "ca",
			[`support@${domain}`]: "support",
		};

		const roles = new Set<string>();
		for (const group of groupEmails) {
			const mapped = roleMap[group.toLowerCase()];
			if (mapped) roles.add(mapped);
		}
		return Array.from(roles);
	}

	/**
	 * Purpose: Returns overall Google Workspace integration readiness summary.
	 */
	public getHealthStatus(): WorkspaceHealthStatus {
		return {
			domain: this.getWorkspaceDomain(),
			defaultSenderEmail: this.getDefaultSubjectEmail(),
			secondaryAdminEmail: this.getSecondaryAdminEmail(),
			dwdConfigured: this.isDwdConfigured(),
			oidcSsoConfigured: this.isOidcConfigured(),
			chatWebhookConfigured: Boolean(
				process.env.GOOGLE_CHAT_WEBHOOK_OPS ||
					process.env.GOOGLE_CHAT_WEBHOOK_ALERTS ||
					process.env.GOOGLE_CHAT_WEBHOOK_APPROVALS,
			),
			sharedDriveConfigured: Boolean(process.env.GOOGLE_WORKSPACE_SHARED_DRIVE_ID),
			complianceCalendarConfigured: Boolean(
				process.env.GOOGLE_WORKSPACE_COMPLIANCE_CALENDAR_ID,
			),
			vaultRetentionNote:
				"Google Vault retention policies should be enabled in Google Admin Console (5-8 years SEBI RIA/RA retention for Gmail, Meet transcripts, and Shared Drives).",
		};
	}
}

export const googleWorkspaceAuth = new GoogleWorkspaceAuthService();
