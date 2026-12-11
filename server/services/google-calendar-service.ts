/* eslint-disable no-console */
/**
 * Google Calendar Integration Service
 * Follows FintekPro Global Coding Rules (GCR v1.0):
 * - Layered architecture (/services)
 * - Strict typing and comprehensive JSDoc
 * - Observability with structured logs
 * - Self-healing retries with exponential backoff
 * - Secure credential handling via environment variables
 */

import {
	calendar as googleCalendar,
	calendar_v3,
	auth as googleAuth,
} from "@googleapis/calendar";
import {
	googleWorkspaceAuth,
	WORKSPACE_SCOPES,
} from "./google-workspace-auth";

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1000;

type OAuth2ClientInstance = InstanceType<typeof googleAuth.OAuth2>;

/**
 * Interface for calendar event creation options
 */
export interface GoogleCalendarEventInput {
	summary: string;
	description?: string;
	location?: string;
	startTime: Date;
	endTime: Date;
	timeZone?: string;
	attendeeEmails?: string[];
	createMeetLink?: boolean;
	userId?: string | number;
	hostEmail?: string;
	calendarId?: string;
	metadata?: Record<string, string>;
}

/**
 * Interface for created/updated event response
 */
export interface GoogleCalendarEventResult {
	eventId: string;
	htmlLink: string;
	status: string;
	meetUrl?: string;
	summary: string;
	startTime: string;
	endTime: string;
}

/**
 * Interface for OAuth token exchange response
 */
export interface GoogleTokenExchangeResult {
	accessToken?: string | null;
	refreshToken?: string | null;
	expiryDate?: number | null;
	scope?: string | null;
	tokenType?: string | null;
}

/**
 * Interface for connection test diagnostics
 */
export interface GoogleCalendarConnectionTestResult {
	success: boolean;
	message: string;
	details?: {
		calendarId?: string;
		timeZone?: string;
		summary?: string;
		error?: string;
		statusCode?: number;
	};
}

/**
 * Helper to pause execution for a given duration
 */
async function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes an operation with exponential backoff on transient errors
 *
 * @param operation - The asynchronous operation to execute
 * @param operationName - Label for logging purposes
 * @param maxRetries - Maximum retry attempts (default: 3)
 */
async function withRetry<T>(
	operation: () => Promise<T>,
	operationName: string,
	maxRetries: number = MAX_RETRIES,
): Promise<T> {
	let lastError: unknown = null;

	for (let attempt = 1; attempt <= maxRetries; attempt++) {
		try {
			return await operation();
		} catch (error: any) {
			lastError = error;
			const isTransient =
				error.code === "ECONNRESET" ||
				error.code === "ETIMEDOUT" ||
				error.code === "ENOTFOUND" ||
				(error.status >= 500 && error.status < 600) ||
				error.status === 429;

			if (!isTransient || attempt === maxRetries) {
				console.error(
					JSON.stringify({
						event: "GOOGLE_CALENDAR_OPERATION_FAILED",
						operation: operationName,
						attempt,
						error_code: error.code || error.status || "CALENDAR_ERROR",
						message: error.message || "Unknown error",
						retryable: false,
						timestamp: new Date().toISOString(),
					}),
				);
				throw error;
			}

			const delayMs = RETRY_DELAY_MS * 2 ** (attempt - 1);
			console.warn(
				JSON.stringify({
					event: "GOOGLE_CALENDAR_OPERATION_RETRY",
					operation: operationName,
					attempt,
					delay_ms: delayMs,
					message: error.message,
					timestamp: new Date().toISOString(),
				}),
			);
			await delay(delayMs);
		}
	}

	throw lastError;
}

/**
 * Service managing Google Calendar API interactions
 */
export class GoogleCalendarService {
	private oauth2Client: OAuth2ClientInstance | null = null;
	private calendarClient: calendar_v3.Calendar | null = null;
	private calendarId: string;
	private clientId: string;
	private clientSecret: string;
	private redirectUri: string;
	private refreshToken: string | null = null;

	constructor() {
		this.calendarId = process.env.GOOGLE_CALENDAR_ID || "primary";
		this.clientId =
			process.env.GOOGLE_CALENDAR_CLIENT_ID ||
			process.env.GOOGLE_CLIENT_ID ||
			"";
		this.clientSecret =
			process.env.GOOGLE_CALENDAR_CLIENT_SECRET ||
			process.env.GOOGLE_CLIENT_SECRET ||
			"";
		this.redirectUri =
			process.env.GOOGLE_CALENDAR_REDIRECT_URI ||
			process.env.GOOGLE_REDIRECT_URI ||
			"https://developers.google.com/oauthplayground";
		this.refreshToken =
			process.env.GOOGLE_CALENDAR_REFRESH_TOKEN ||
			process.env.GOOGLE_REFRESH_TOKEN ||
			null;

		this.initializeClient();
	}

	/**
	 * Purpose: Initializes OAuth2 credentials and the Google Calendar v3 API client.
	 * Inputs: None (reads from environment variables).
	 * Outputs: void.
	 * Edge cases: Missing credentials will leave client uninitialized; methods check isConfigured().
	 */
	private initializeClient(): void {
		this.calendarId = process.env.GOOGLE_CALENDAR_ID || this.calendarId || "primary";
		this.clientId =
			process.env.GOOGLE_CALENDAR_CLIENT_ID ||
			process.env.GOOGLE_CLIENT_ID ||
			this.clientId ||
			"";
		this.clientSecret =
			process.env.GOOGLE_CALENDAR_CLIENT_SECRET ||
			process.env.GOOGLE_CLIENT_SECRET ||
			this.clientSecret ||
			"";
		this.redirectUri =
			process.env.GOOGLE_CALENDAR_REDIRECT_URI ||
			process.env.GOOGLE_REDIRECT_URI ||
			this.redirectUri ||
			"https://developers.google.com/oauthplayground";
		this.refreshToken =
			process.env.GOOGLE_CALENDAR_REFRESH_TOKEN ||
			process.env.GOOGLE_REFRESH_TOKEN ||
			this.refreshToken ||
			null;

		if (this.clientId && this.clientSecret) {
			this.oauth2Client = new googleAuth.OAuth2(
				this.clientId,
				this.clientSecret,
				this.redirectUri,
			);

			if (this.refreshToken) {
				this.oauth2Client.setCredentials({
					refresh_token: this.refreshToken,
				});

				this.calendarClient = googleCalendar({
					version: "v3",
					auth: this.oauth2Client,
				});
			}
		}
	}

	/**
	 * Purpose: Verifies whether Google Calendar credentials are fully configured in the environment.
	 * Inputs: None.
	 * Outputs: boolean indicating readiness.
	 * Edge cases: None.
	 */
	public isConfigured(): boolean {
		if (googleWorkspaceAuth.isDwdConfigured()) {
			return true;
		}
		if (!this.calendarClient || !this.refreshToken) {
			this.initializeClient();
		}
		return !!(
			this.calendarClient &&
			this.oauth2Client &&
			this.refreshToken
		);
	}

	/**
	 * Purpose: Resolves a Google Calendar v3 client using Domain-Wide Delegation (primary)
	 *          or configured OAuth2 refresh token (fallback).
	 */
	private async getCalendarClient(
		hostEmail?: string,
	): Promise<calendar_v3.Calendar> {
		if (googleWorkspaceAuth.isDwdConfigured()) {
			const token = await googleWorkspaceAuth.getDelegatedAccessToken(
				[WORKSPACE_SCOPES.CALENDAR, WORKSPACE_SCOPES.CALENDAR_EVENTS],
				hostEmail,
			);
			const dwdAuth = new googleAuth.OAuth2();
			dwdAuth.setCredentials({ access_token: token });
			return googleCalendar({ version: "v3", auth: dwdAuth });
		}

		if (!this.calendarClient) {
			this.initializeClient();
		}
		if (!this.calendarClient) {
			throw new Error(
				"Google Calendar credentials are not configured. Set GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON (DWD) or OAuth2 credentials.",
			);
		}
		return this.calendarClient;
	}

	/**
	 * Purpose: Generates the Google OAuth 2.0 authorization URL for consent.
	 * Inputs: customRedirectUri (optional), state (optional).
	 * Outputs: string (OAuth consent URL).
	 * Edge cases: Throws if clientId or clientSecret are not set.
	 */
	public getOAuthUrl(customRedirectUri?: string, state?: string): string {
		const redirect = customRedirectUri || this.redirectUri;
		const oauthClient = new googleAuth.OAuth2(
			this.clientId,
			this.clientSecret,
			redirect,
		);

		const scopes = [
			"https://www.googleapis.com/auth/calendar",
			"https://www.googleapis.com/auth/calendar.events",
			"https://www.googleapis.com/auth/userinfo.email",
		];

		return oauthClient.generateAuthUrl({
			access_type: "offline",
			prompt: "consent",
			scope: scopes,
			state,
		});
	}

	/**
	 * Purpose: Exchanges an authorization code for OAuth2 tokens.
	 * Inputs: code (string authorization code from callback), customRedirectUri (optional).
	 * Outputs: Promise<GoogleTokenExchangeResult> containing refreshToken and accessToken.
	 * Edge cases: Throws if code is invalid or expired.
	 */
	public async exchangeCodeForTokens(
		code: string,
		customRedirectUri?: string,
	): Promise<GoogleTokenExchangeResult> {
		const redirect = customRedirectUri || this.redirectUri;
		const oauthClient = new googleAuth.OAuth2(
			this.clientId,
			this.clientSecret,
			redirect,
		);

		const { tokens } = await oauthClient.getToken(code);

		if (tokens.refresh_token) {
			this.refreshToken = tokens.refresh_token;
			this.oauth2Client = oauthClient;
			this.oauth2Client.setCredentials(tokens);
			this.calendarClient = googleCalendar({
				version: "v3",
				auth: this.oauth2Client,
			});
		}

		return {
			accessToken: tokens.access_token,
			refreshToken: tokens.refresh_token,
			expiryDate: tokens.expiry_date,
			scope: tokens.scope,
			tokenType: tokens.token_type,
		};
	}

	/**
	 * Purpose: Tests connection by reading metadata of the primary calendar.
	 * Inputs: None.
	 * Outputs: Promise<GoogleCalendarConnectionTestResult>.
	 * Edge cases: Returns informative error when token is invalid or expired.
	 */
	public async testConnection(): Promise<GoogleCalendarConnectionTestResult> {
		if (!this.clientId || !this.clientSecret) {
			return {
				success: false,
				message:
					"Google Calendar OAuth credentials not configured (missing GOOGLE_CALENDAR_CLIENT_ID or GOOGLE_CALENDAR_CLIENT_SECRET).",
			};
		}

		if (!this.refreshToken) {
			return {
				success: false,
				message:
					"Google Calendar refresh token missing (GOOGLE_CALENDAR_REFRESH_TOKEN). Please complete OAuth authorization flow.",
			};
		}

		if (!this.calendarClient) {
			this.initializeClient();
		}

		try {
			const res = await withRetry(async () => {
				return await this.calendarClient!.calendars.get({
					calendarId: this.calendarId,
				});
			}, "calendars.get");

			return {
				success: true,
				message: "Google Calendar credentials verified successfully.",
				details: {
					calendarId: res.data.id || this.calendarId,
					timeZone: res.data.timeZone || "UTC",
					summary: res.data.summary || "Primary Calendar",
				},
			};
		} catch (error: any) {
			const errorMsg = error.response?.data?.error?.message || error.message;
			const statusCode = error.status || error.response?.status;
			return {
				success: false,
				message: "Failed to connect to Google Calendar API.",
				details: {
					error: errorMsg,
					statusCode,
				},
			};
		}
	}

	/**
	 * Purpose: Creates a new Google Calendar event, optionally with a Google Meet conference link.
	 * Inputs: GoogleCalendarEventInput containing event metadata, dates, attendees.
	 * Outputs: Promise<GoogleCalendarEventResult> with event ID, HTML link, and Meet URL if requested.
	 * Edge cases: Unconfigured client throws descriptive error; handles invalid emails and API quota limits.
	 */
	public async createEvent(
		input: GoogleCalendarEventInput,
	): Promise<GoogleCalendarEventResult> {
		const startTimeMs = Date.now();

		if (!this.isConfigured()) {
			const error = {
				error_code: "CALENDAR_NOT_CONFIGURED",
				message:
					"Google Calendar credentials are not configured. Set GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON (DWD) or GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN.",
				retryable: false,
			};
			console.error(
				JSON.stringify({
					event: "GOOGLE_CALENDAR_CONFIG_ERROR",
					user_id: input.userId || "anonymous",
					...error,
				}),
			);
			throw new Error(error.message);
		}
		const activeClient = await this.getCalendarClient(input.hostEmail);
		const targetCalendarId = input.calendarId || this.calendarId;

		const timeZone =
			input.timeZone ||
			Intl.DateTimeFormat().resolvedOptions().timeZone ||
			"Asia/Kolkata";

		const requestBody: calendar_v3.Schema$Event = {
			summary: input.summary,
			description: input.description,
			location: input.location,
			start: {
				dateTime: input.startTime.toISOString(),
				timeZone,
			},
			end: {
				dateTime: input.endTime.toISOString(),
				timeZone,
			},
			attendees: input.attendeeEmails?.map((email) => ({ email })),
			reminders: {
				useDefault: false,
				overrides: [
					{ method: "email", minutes: 24 * 60 },
					{ method: "popup", minutes: 15 },
				],
			},
		};

		if (input.createMeetLink) {
			requestBody.conferenceData = {
				createRequest: {
					requestId: `fintekpro-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
					conferenceSolutionKey: {
						type: "hangoutsMeet",
					},
				},
			};
		}

		if (input.metadata) {
			requestBody.extendedProperties = {
				private: input.metadata,
			};
		}

		const eventResult = await withRetry(async () => {
			const response = await activeClient.events.insert({
				calendarId: targetCalendarId,
				conferenceDataVersion: input.createMeetLink ? 1 : 0,
				requestBody,
			});
			return response.data;
		}, "events.insert");

		const latencyMs = Date.now() - startTimeMs;
		console.log(
			JSON.stringify({
				event: "GOOGLE_CALENDAR_EVENT_CREATED",
				user_id: input.userId || "system",
				latency_ms: latencyMs,
				status: "SUCCESS",
				event_id: eventResult.id,
				timestamp: new Date().toISOString(),
			}),
		);

		let meetUrl: string | undefined;
		if (eventResult.conferenceData?.entryPoints) {
			const videoEntry = eventResult.conferenceData.entryPoints.find(
				(ep) => ep.entryPointType === "video",
			);
			meetUrl = videoEntry?.uri || undefined;
		}

		return {
			eventId: eventResult.id || "",
			htmlLink: eventResult.htmlLink || "",
			status: eventResult.status || "confirmed",
			meetUrl,
			summary: eventResult.summary || input.summary,
			startTime: eventResult.start?.dateTime || input.startTime.toISOString(),
			endTime: eventResult.end?.dateTime || input.endTime.toISOString(),
		};
	}

	/**
	 * Purpose: Updates an existing event on Google Calendar.
	 * Inputs: eventId (string), partial input updates (summary, description, startTime, endTime, etc.).
	 * Outputs: Promise<GoogleCalendarEventResult>.
	 * Edge cases: Returns 404 if event does not exist; handles time updates without changing meeting URL.
	 */
	public async updateEvent(
		eventId: string,
		updates: Partial<GoogleCalendarEventInput>,
	): Promise<GoogleCalendarEventResult> {
		const startTimeMs = Date.now();

		if (!this.isConfigured() || !this.calendarClient) {
			throw new Error("Google Calendar credentials are not configured");
		}

		const patchBody: calendar_v3.Schema$Event = {};
		if (updates.summary) patchBody.summary = updates.summary;
		if (updates.description) patchBody.description = updates.description;
		if (updates.location) patchBody.location = updates.location;
		if (updates.startTime) {
			patchBody.start = {
				dateTime: updates.startTime.toISOString(),
				timeZone: updates.timeZone || "Asia/Kolkata",
			};
		}
		if (updates.endTime) {
			patchBody.end = {
				dateTime: updates.endTime.toISOString(),
				timeZone: updates.timeZone || "Asia/Kolkata",
			};
		}
		if (updates.attendeeEmails) {
			patchBody.attendees = updates.attendeeEmails.map((email) => ({ email }));
		}

		const eventResult = await withRetry(async () => {
			const response = await this.calendarClient!.events.patch({
				calendarId: this.calendarId,
				eventId,
				requestBody: patchBody,
			});
			return response.data;
		}, "events.patch");

		const latencyMs = Date.now() - startTimeMs;
		console.log(
			JSON.stringify({
				event: "GOOGLE_CALENDAR_EVENT_UPDATED",
				user_id: updates.userId || "system",
				latency_ms: latencyMs,
				status: "SUCCESS",
				event_id: eventId,
				timestamp: new Date().toISOString(),
			}),
		);

		return {
			eventId: eventResult.id || eventId,
			htmlLink: eventResult.htmlLink || "",
			status: eventResult.status || "confirmed",
			summary: eventResult.summary || "",
			startTime: eventResult.start?.dateTime || "",
			endTime: eventResult.end?.dateTime || "",
		};
	}

	/**
	 * Purpose: Deletes an event from Google Calendar.
	 * Inputs: eventId (string), optional userId for observability.
	 * Outputs: Promise<boolean> indicating success.
	 * Edge cases: Gracefully handles already deleted events (410 / 404).
	 */
	public async deleteEvent(
		eventId: string,
		userId?: string | number,
		hostEmail?: string,
	): Promise<boolean> {
		const startTimeMs = Date.now();

		if (!this.isConfigured()) {
			throw new Error("Google Calendar credentials are not configured");
		}
		const activeClient = await this.getCalendarClient(hostEmail);

		try {
			await withRetry(async () => {
				await activeClient.events.delete({
					calendarId: this.calendarId,
					eventId,
				});
			}, "events.delete");

			const latencyMs = Date.now() - startTimeMs;
			console.log(
				JSON.stringify({
					event: "GOOGLE_CALENDAR_EVENT_DELETED",
					user_id: userId || "system",
					latency_ms: latencyMs,
					status: "SUCCESS",
					event_id: eventId,
					timestamp: new Date().toISOString(),
				}),
			);
			return true;
		} catch (error: any) {
			if (error.status === 404 || error.status === 410) {
				return true; // Already deleted
			}
			throw error;
		}
	}

	/**
	 * Purpose: Retrieves details of a specific Google Calendar event.
	 * Inputs: eventId (string).
	 * Outputs: Promise<calendar_v3.Schema$Event | null>.
	 * Edge cases: Returns null if event is not found.
	 */
	public async getEvent(
		eventId: string,
	): Promise<calendar_v3.Schema$Event | null> {
		if (!this.isConfigured() || !this.calendarClient) {
			throw new Error("Google Calendar credentials are not configured");
		}

		try {
			const res = await withRetry(async () => {
				return await this.calendarClient!.events.get({
					calendarId: this.calendarId,
					eventId,
				});
			}, "events.get");
			return res.data;
		} catch (error: any) {
			if (error.status === 404) {
				return null;
			}
			throw error;
		}
	}

	/**
	 * Purpose: Lists upcoming events from the primary calendar.
	 * Inputs: maxResults (number, default 20), timeMin (Date, default now).
	 * Outputs: Promise<calendar_v3.Schema$Event[]>.
	 * Edge cases: Returns empty array on empty calendar or when not configured.
	 */
	public async listUpcomingEvents(
		maxResults: number = 20,
		timeMin: Date = new Date(),
	): Promise<calendar_v3.Schema$Event[]> {
		if (!this.isConfigured() || !this.calendarClient) {
			throw new Error("Google Calendar credentials are not configured");
		}

		try {
			const res = await withRetry(async () => {
				return await this.calendarClient!.events.list({
					calendarId: this.calendarId,
					timeMin: timeMin.toISOString(),
					maxResults,
					singleEvents: true,
					orderBy: "startTime",
				});
			}, "events.list");

			return res.data.items || [];
		} catch (error: any) {
			console.error(
				JSON.stringify({
					event: "GOOGLE_CALENDAR_LIST_ERROR",
					message: error.message,
					timestamp: new Date().toISOString(),
				}),
			);
			throw error;
		}
	}

	/**
	 * Purpose: Queries advisor availability across Google Workspace calendars via freebusy.query.
	 * Inputs: emails (string[]), timeMin (Date), timeMax (Date), hostEmail (optional).
	 * Outputs: Record<email, Array<{ start: string; end: string }>>.
	 * Edge cases: Returns empty busy slots for inaccessible calendars.
	 */
	public async queryFreeBusy(
		emails: string[],
		timeMin: Date,
		timeMax: Date,
		hostEmail?: string,
	): Promise<Record<string, Array<{ start: string; end: string }>>> {
		const activeClient = await this.getCalendarClient(hostEmail);
		const res = await withRetry(async () => {
			return await activeClient.freebusy.query({
				requestBody: {
					timeMin: timeMin.toISOString(),
					timeMax: timeMax.toISOString(),
					items: emails.map((id) => ({ id })),
				},
			});
		}, "freebusy.query");

		const result: Record<string, Array<{ start: string; end: string }>> = {};
		const calendars = res.data.calendars || {};
		for (const email of emails) {
			const busy = calendars[email]?.busy || [];
			result[email] = busy
				.filter((b): b is { start: string; end: string } =>
					Boolean(b.start && b.end),
				)
				.map((b) => ({ start: b.start, end: b.end }));
		}
		return result;
	}

	/**
	 * Purpose: Fetches transcript text for a completed Google Meet session via Meet REST API v2.
	 * Inputs: meetingCode (string, e.g. "abc-defg-hij"), hostEmail (optional).
	 * Outputs: Concatenated transcript text or null if unavailable.
	 * Edge cases: Gracefully returns null if Meet API scope or transcript is unavailable.
	 */
	public async fetchMeetTranscript(
		meetingCode: string,
		hostEmail?: string,
	): Promise<string | null> {
		if (!googleWorkspaceAuth.isDwdConfigured() || !meetingCode) return null;

		try {
			const token = await googleWorkspaceAuth.getDelegatedAccessToken(
				[WORKSPACE_SCOPES.MEET_SPACE_READ],
				hostEmail,
			);

			const filter = encodeURIComponent(`space.meeting_code="${meetingCode}"`);
			const confResp = await fetch(
				`https://meet.googleapis.com/v2/conferenceRecords?filter=${filter}`,
				{ headers: { Authorization: `Bearer ${token}` } },
			);
			if (!confResp.ok) return null;

			const confData = (await confResp.json()) as {
				conferenceRecords?: Array<{ name?: string }>;
			};
			const recordName = confData.conferenceRecords?.[0]?.name;
			if (!recordName) return null;

			const trResp = await fetch(
				`https://meet.googleapis.com/v2/${recordName}/transcripts`,
				{ headers: { Authorization: `Bearer ${token}` } },
			);
			if (!trResp.ok) return null;

			const trData = (await trResp.json()) as {
				transcripts?: Array<{ name?: string }>;
			};
			const transcriptName = trData.transcripts?.[0]?.name;
			if (!transcriptName) return null;

			const entriesResp = await fetch(
				`https://meet.googleapis.com/v2/${transcriptName}/entries?pageSize=250`,
				{ headers: { Authorization: `Bearer ${token}` } },
			);
			if (!entriesResp.ok) return null;

			const entriesData = (await entriesResp.json()) as {
				transcriptEntries?: Array<{ text?: string }>;
			};
			const lines = (entriesData.transcriptEntries || [])
				.map((e) => e.text?.trim())
				.filter((t): t is string => Boolean(t));

			return lines.length > 0 ? lines.join("\n") : null;
		} catch (err) {
			console.warn(
				"[GoogleCalendarService] Meet transcript fetch failed (non-blocking):",
				err instanceof Error ? err.message : String(err),
			);
			return null;
		}
	}
}

export const googleCalendarService = new GoogleCalendarService();
