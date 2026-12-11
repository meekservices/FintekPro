/* eslint-disable no-console */
/**
 * Unified Video Conferencing Service
 * Primary: Google Meet (via Google Workspace Calendar & Domain-Wide Delegation / OAuth 2.0)
 * Secondary fallback: Microsoft Teams (optional)
 *
 * Zoho Meeting has been decommissioned in favor of Google Workspace Meet.
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Layered architecture (/services)
 * - Self-healing fallback: Primary provider -> Secondary fallback
 * - Structured logs and strict TypeScript typing
 */

import { googleCalendarService } from "./google-calendar-service";
import { teamsMeetingService } from "./teams-meeting-service";

export type VideoPlatform = "google" | "teams" | "auto";

export interface CreateVideoMeetingParams {
	topic: string;
	description?: string;
	startTime: Date;
	duration: number; // in minutes
	timezone?: string;
	participantEmails?: string[];
	platform?: VideoPlatform;
	userId?: string | number;
	hostEmail?: string;
}

export interface VideoMeetingSessionResult {
	platform: "google" | "teams";
	meetingId: string;
	joinLink: string;
	startLink: string;
	topic: string;
	startTime: string;
	providerFallbackOccurred?: boolean;
}

export interface VideoProviderStatus {
	provider: "google" | "teams";
	displayName: string;
	isConfigured: boolean;
	description: string;
}

export class VideoConferencingService {
	/**
	 * Purpose: Inspects and returns the configuration health of all supported video platforms.
	 * Inputs: None.
	 * Outputs: VideoProviderStatus[] list of providers with status.
	 * Edge cases: None.
	 */
	public getAvailableProviders(): VideoProviderStatus[] {
		return [
			{
				provider: "google",
				displayName: "Google Meet (Workspace)",
				isConfigured: googleCalendarService.isConfigured(),
				description:
					"Google Workspace Calendar & Meet integration (Domain-Wide Delegation & OAuth 2.0)",
			},
			{
				provider: "teams",
				displayName: "Microsoft Teams",
				isConfigured: teamsMeetingService.isConfigured(),
				description: "Microsoft Graph onlineMeetings fallback integration",
			},
		];
	}

	/**
	 * Purpose: Schedules a video meeting using Google Meet (primary) with Microsoft Teams fallback.
	 * Inputs: CreateVideoMeetingParams (topic, description, startTime, duration, timezone, participantEmails, platform, userId, hostEmail).
	 * Outputs: Promise<VideoMeetingSessionResult> with joinLink, startLink, platform, and meetingId.
	 * Edge cases: Falls back to Teams if Google Meet fails or is unconfigured when platform === "auto".
	 */
	public async createMeeting(
		params: CreateVideoMeetingParams,
	): Promise<VideoMeetingSessionResult> {
		const platformChoice = params.platform || "auto";
		const startTimeMs = Date.now();

		// 1. Primary: Google Workspace Meet
		if (
			platformChoice === "google" ||
			(platformChoice === "auto" && googleCalendarService.isConfigured())
		) {
			try {
				const endTime = new Date(
					params.startTime.getTime() + (params.duration || 30) * 60 * 1000,
				);

				const event = await googleCalendarService.createEvent({
					summary: params.topic,
					description: params.description,
					startTime: params.startTime,
					endTime,
					timeZone: params.timezone || "Asia/Kolkata",
					attendeeEmails: params.participantEmails,
					createMeetLink: true,
					userId: params.userId,
					hostEmail: params.hostEmail,
				});

				const joinLink = event.meetUrl || event.htmlLink;
				const startLink = event.htmlLink || joinLink;

				console.log(
					JSON.stringify({
						event: "VIDEO_MEETING_CREATED",
						provider: "google",
						user_id: params.userId || "system",
						latency_ms: Date.now() - startTimeMs,
						status: "SUCCESS",
						meeting_id: event.eventId,
						timestamp: new Date().toISOString(),
					}),
				);

				return {
					platform: "google",
					meetingId: event.eventId,
					joinLink,
					startLink,
					topic: event.summary,
					startTime: event.startTime,
				};
			} catch (error: unknown) {
				const msg = error instanceof Error ? error.message : String(error);
				console.warn(
					JSON.stringify({
						event: "VIDEO_MEETING_PROVIDER_FAILED",
						provider: "google",
						error: msg,
						timestamp: new Date().toISOString(),
					}),
				);

				if (platformChoice === "google" || !teamsMeetingService.isConfigured()) {
					throw error;
				}
			}
		}

		// 2. Secondary fallback: Microsoft Teams
		if (teamsMeetingService.isConfigured()) {
			const teamsSession = await teamsMeetingService.createMeeting({
				topic: params.topic,
				description: params.description,
				startTime: params.startTime,
				duration: params.duration || 30,
				timezone: params.timezone,
				participantEmails: params.participantEmails,
				userId: params.userId,
			});

			return {
				platform: "teams",
				meetingId: teamsSession.meetingId,
				joinLink: teamsSession.joinLink,
				startLink: teamsSession.startLink,
				topic: teamsSession.topic,
				startTime: teamsSession.startTime,
				providerFallbackOccurred: platformChoice === "auto",
			};
		}

		throw new Error(
			"No video conferencing provider is configured. Configure Google Workspace Calendar/Meet credentials.",
		);
	}

	/**
	 * Purpose: Cancels a video meeting across Google Meet or Microsoft Teams.
	 * Inputs: meetingId (string), platformHint (optional "google" | "teams"), userId (optional), hostEmail (optional).
	 * Outputs: Promise<boolean>.
	 * Edge cases: Gracefully ignores already cancelled or deleted meetings.
	 */
	public async cancelMeeting(
		meetingId: string,
		platformHint?: "google" | "teams",
		userId?: string | number,
		hostEmail?: string,
	): Promise<boolean> {
		if (!meetingId) return true;

		if (platformHint === "teams" || meetingId.startsWith("teams-")) {
			return await teamsMeetingService.cancelMeeting(meetingId);
		}

		try {
			await googleCalendarService.deleteEvent(meetingId, userId, hostEmail);
			return true;
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			console.error("Failed to delete Google Calendar event:", msg);
			return false;
		}
	}
}

export const videoConferencingService = new VideoConferencingService();
