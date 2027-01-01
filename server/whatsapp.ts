/**
 * WhatsApp Service Facade — Cloud API Edition (Meta Cloud API → IRIS → Twilio)
 *
 * Purpose : Backward-compatible facade for all FintekPro WhatsApp callers.
 *           Replaces the legacy Puppeteer/Chromium `whatsapp-web.js` client with
 *           stateless, Cloud Run–native Meta WhatsApp Cloud API + IRIS + Twilio failover.
 */

import { randomInt, randomUUID } from "crypto";
import { twilioWhatsAppService } from "./services/twilio-whatsapp-service";
import { whatsappDispatcher } from "./services/whatsapp-dispatcher";
import {
	metaWhatsAppService,
	maskPhoneNumber,
} from "./services/meta-whatsapp-service";
import { irisKfintechService } from "./services/iris-kfintech-service";
import { logger } from "./logger";

interface AuthSession {
	id: string;
	phoneNumber: string;
	verificationCode: string;
	userId?: string;
	createdAt: Date;
	expiresAt: Date;
	verified: boolean;
}

export interface PortfolioUpdatePayload {
	totalValue?: number;
	change?: number;
	performance?: number;
}

export interface MarketAlertPayload {
	symbol: string;
	price: number | string;
	change: number;
	message?: string;
}

export interface WhatsAppServiceStatus {
	isReady: boolean;
	hasQrCode: boolean;
	isTwilio: boolean;
	isMetaCloudApi: boolean;
	isIris: boolean;
	provider: "meta" | "iris" | "twilio" | "none";
	businessNumber: string;
	scalingPolicy: {
		mode: "single_number_consolidated" | "multi_number_segmented";
		clientThresholdForExpansion: number;
		plannedAdditionalNumbers: number;
		expansionSequence: string[];
	};
}

export class WhatsAppService {
	private authSessions: Map<string, AuthSession> = new Map();

	private get isTwilioEnabled(): boolean {
		return Boolean(
			(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) ||
				process.env.REPLIT_CONNECTORS_HOSTNAME,
		);
	}

	private get isMetaEnabled(): boolean {
		return metaWhatsAppService.isConfigured;
	}

	private get isIrisEnabled(): boolean {
		return irisKfintechService.isConfigured;
	}

	/**
	 * Initializes the WhatsApp transport (no-op for stateless Cloud APIs).
	 *
	 * Purpose : Maintain startup lifecycle compatibility without launching Chromium.
	 * Inputs  : None
	 * Outputs : Promise<void>
	 * Edge cases: Logs active provider configuration for observability.
	 */
	async initialize(): Promise<void> {
		const status = this.getStatus();
		logger.info("[WhatsApp] Stateless Cloud API transport ready", {
			event: "WHATSAPP_INIT",
			provider: status.provider,
			isMetaCloudApi: status.isMetaCloudApi,
			isIris: status.isIris,
			isTwilio: status.isTwilio,
			status: status.isReady ? "success" : "unconfigured",
		});
	}

	/**
	 * Sends a WhatsApp message through the unified provider failover dispatcher.
	 *
	 * Purpose : Deliver text messages using Meta Cloud API → IRIS → Twilio failover.
	 * Inputs  : phoneNumber (E.164, 10-digit Indian, or legacy @c.us JID), message body
	 * Outputs : Promise<boolean> indicating whether any provider accepted the message
	 * Edge cases: Strips legacy `@c.us` suffix automatically; masks phone in logs.
	 */
	async sendMessage(phoneNumber: string, message: string): Promise<boolean> {
		const t0 = Date.now();
		try {
			const cleanPhone = phoneNumber.includes("@c.us")
				? phoneNumber.split("@")[0]
				: phoneNumber;
			const result = await whatsappDispatcher.send({
				mobile: cleanPhone,
				message,
				category: "GENERAL",
			});
			return result.success;
		} catch (err: unknown) {
			logger.error("[WhatsApp] Failed to send WhatsApp message", {
				event: "WHATSAPP_SEND_ERROR",
				mobile: maskPhoneNumber(phoneNumber),
				error: err instanceof Error ? err.message : String(err),
				latency_ms: Date.now() - t0,
				status: "error",
			});
			return false;
		}
	}

	/**
	 * Formats and sends a portfolio update message via WhatsApp.
	 *
	 * Purpose : Notify clients of daily portfolio value and performance changes.
	 * Inputs  : phoneNumber, portfolioData
	 * Outputs : Promise<boolean>
	 * Edge cases: Gracefully renders "N/A" for missing numeric fields.
	 */
	async sendPortfolioUpdate(
		phoneNumber: string,
		portfolioData: PortfolioUpdatePayload,
	): Promise<boolean> {
		const message = this.formatPortfolioMessage(portfolioData);
		return this.sendMessage(phoneNumber, message);
	}

	/**
	 * Formats and sends a market alert message via WhatsApp.
	 *
	 * Purpose : Deliver price/percentage alerts to subscribed clients.
	 * Inputs  : phoneNumber, alertData
	 * Outputs : Promise<boolean>
	 * Edge cases: Uses default CTA text when `alertData.message` is omitted.
	 */
	async sendMarketAlert(
		phoneNumber: string,
		alertData: MarketAlertPayload,
	): Promise<boolean> {
		const message = this.formatMarketAlert(alertData);
		return this.sendMessage(phoneNumber, message);
	}

	private formatPortfolioMessage(data: PortfolioUpdatePayload): string {
		const changeVal = data.change ?? 0;
		const perfVal = data.performance ?? 0;
		return (
			`📊 *Portfolio Update*\n\n` +
			`💰 Total Value: ₹${data.totalValue !== undefined ? data.totalValue.toLocaleString("en-IN") : "N/A"}\n` +
			`📈 Today's Change: ${changeVal > 0 ? "+" : ""}₹${data.change !== undefined ? data.change.toLocaleString("en-IN") : "N/A"}\n` +
			`📊 Performance: ${perfVal > 0 ? "+" : ""}${data.performance !== undefined ? data.performance.toFixed(2) : "N/A"}%\n\n` +
			`Visit FintekPro for detailed analysis!`
		);
	}

	private formatMarketAlert(data: MarketAlertPayload): string {
		return (
			`🚨 *Market Alert*\n\n` +
			`📈 ${data.symbol}: ₹${data.price}\n` +
			`${data.change > 0 ? "📈" : "📉"} ${data.change > 0 ? "+" : ""}${data.change}%\n\n` +
			`${data.message || "Check FintekPro for more details!"}`
		);
	}

	/**
	 * Returns true if any Cloud WhatsApp provider (Meta, IRIS, or Twilio) is configured.
	 *
	 * Purpose : Readiness probe for notification/auth callers.
	 * Inputs  : None
	 * Outputs : boolean
	 * Edge cases: Returns false if no provider credentials exist in env.
	 */
	isClientReady(): boolean {
		return whatsappDispatcher.isAnyProviderConfigured;
	}

	/**
	 * Returns empty chat list (stateless Cloud API does not maintain a local browser session).
	 *
	 * Purpose : Backward compatibility for legacy admin/route callers.
	 * Inputs  : None
	 * Outputs : Promise<never[]>
	 * Edge cases: Always returns [].
	 */
	async getChats(): Promise<never[]> {
		return [];
	}

	/**
	 * No-op logout for stateless Cloud API transport.
	 *
	 * Purpose : Backward compatibility with legacy session lifecycle.
	 * Inputs  : None
	 * Outputs : Promise<void>
	 * Edge cases: None.
	 */
	async logout(): Promise<void> {
		logger.info("[WhatsApp] Logout no-op for stateless Cloud API transport", {
			event: "WHATSAPP_LOGOUT_NOOP",
			status: "success",
		});
	}

	async getQRCode(): Promise<string | null> {
		return null;
	}

	getQrCodeDataUrl(): string | null {
		return null;
	}

	getQrCode(): string | null {
		return null;
	}

	async verifyAuthSession(
		sessionId: string,
	): Promise<{ success: boolean; userId?: string }> {
		const session = this.authSessions.get(sessionId);
		if (!session || !session.verified || session.expiresAt < new Date()) {
			return { success: false };
		}
		return { success: true, userId: session.userId };
	}

	async getAuthSessionByPhone(
		phoneNumber: string,
	): Promise<AuthSession | null> {
		const now = new Date();
		for (const session of this.authSessions.values()) {
			if (
				session.phoneNumber === phoneNumber &&
				session.verified &&
				session.expiresAt > now
			) {
				return session;
			}
		}
		return null;
	}

	async createAuthSession(phoneNumber: string): Promise<string> {
		const verificationCode = randomInt(100000, 1000000).toString();
		const sessionId = randomUUID();
		const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

		this.authSessions.set(sessionId, {
			id: sessionId,
			phoneNumber,
			verificationCode,
			createdAt: new Date(),
			expiresAt,
			verified: false,
		});

		await this.sendLoginOTP(phoneNumber, verificationCode);
		return sessionId;
	}

	async verifyCode(
		sessionId: string,
		code: string,
	): Promise<{ success: boolean; userId?: string }> {
		const session = this.authSessions.get(sessionId);
		if (!session) return { success: false };

		if (session.expiresAt < new Date()) {
			this.authSessions.delete(sessionId);
			return { success: false };
		}

		if (session.verificationCode !== code) {
			return { success: false };
		}

		session.verified = true;
		return { success: true, userId: session.userId };
	}

	cleanupExpiredSessions(): void {
		const now = new Date();
		for (const [sessionId, session] of this.authSessions.entries()) {
			if (session.expiresAt < now) {
				this.authSessions.delete(sessionId);
			}
		}
	}

	/**
	 * Reports active WhatsApp Cloud API provider status for admin diagnostics.
	 *
	 * Purpose : Expose active transport mode (`meta`, `iris`, `twilio`, or `none`).
	 * Inputs  : None
	 * Outputs : WhatsAppServiceStatus
	 * Edge cases: `hasQrCode` is always false since QR-linked browser sessions are removed.
	 */
	getStatus(): WhatsAppServiceStatus {
		const provider: WhatsAppServiceStatus["provider"] = this.isMetaEnabled
			? "meta"
			: this.isIrisEnabled
				? "iris"
				: this.isTwilioEnabled
					? "twilio"
					: "none";

		return {
			isReady: provider !== "none",
			hasQrCode: false,
			isTwilio: this.isTwilioEnabled,
			isMetaCloudApi: this.isMetaEnabled,
			isIris: this.isIrisEnabled,
			provider,
			businessNumber: metaWhatsAppService.businessNumber,
			scalingPolicy: {
				mode: process.env.META_WHATSAPP_MARKETING_PHONE_NUMBER_ID?.trim()
					? "multi_number_segmented"
					: "single_number_consolidated",
				clientThresholdForExpansion: 100,
				plannedAdditionalNumbers: 3,
				expansionSequence: [
					"uprank.fintekpro.com",
					"gurukul.fintekpro.com",
					"marketing-or-taxlegal",
				],
			},
		};
	}

	/**
	 * Sends a login OTP via Meta WhatsApp Cloud API (primary) with Twilio fallback.
	 *
	 * Purpose : Deliver time-sensitive authentication OTPs without logging plaintext codes.
	 * Inputs  : mobile - Recipient phone number; otp - 6-digit OTP
	 * Outputs : Promise<boolean>
	 * Edge cases: Falls back from Meta to Twilio on failure; never logs OTP value.
	 */
	async sendLoginOTP(mobile: string, otp: string): Promise<boolean> {
		const t0 = Date.now();
		const masked = maskPhoneNumber(mobile);

		if (this.isMetaEnabled) {
			const metaResult = await metaWhatsAppService.sendLoginOTP(mobile, otp);
			if (metaResult.success) {
				return true;
			}
			logger.warn("[WhatsApp] Meta OTP failed, falling back to Twilio", {
				event: "WA_OTP_META_FALLBACK",
				mobile: masked,
				error_code: metaResult.errorCode,
				latency_ms: Date.now() - t0,
				status: "fallback",
			});
		}

		if (this.isTwilioEnabled) {
			try {
				return await twilioWhatsAppService.sendLoginOTP(mobile, otp);
			} catch (err: unknown) {
				logger.error("[WhatsApp] Twilio OTP send failed", {
					event: "WA_OTP_TWILIO_ERROR",
					mobile: masked,
					error: err instanceof Error ? err.message : String(err),
					latency_ms: Date.now() - t0,
					status: "error",
				});
				return false;
			}
		}

		logger.warn("[WhatsApp] OTP skipped — no Cloud API provider configured", {
			event: "WA_OTP_UNCONFIGURED",
			mobile: masked,
			latency_ms: Date.now() - t0,
			status: "skipped",
		});
		return false;
	}

	/**
	 * Sends a password reset OTP via Meta WhatsApp Cloud API (primary) with Twilio fallback.
	 *
	 * Purpose : Deliver password-reset verification codes securely without plaintext OTP logs.
	 * Inputs  : mobile - Recipient phone number; otp - Verification code
	 * Outputs : Promise<boolean>
	 * Edge cases: Falls back from Meta to Twilio on failure; never logs OTP value.
	 */
	async sendPasswordResetOTP(mobile: string, otp: string): Promise<boolean> {
		const t0 = Date.now();
		const masked = maskPhoneNumber(mobile);
		const body =
			`🔐 *FintekPro Password Reset*\n\n` +
			`Your password reset OTP is: *${otp}*\n\n` +
			`This code is valid for 5 minutes.\n\n` +
			`⚠️ If you didn't request this, please contact support immediately.`;

		if (this.isMetaEnabled) {
			const metaResult = await metaWhatsAppService.sendPasswordResetOTP(
				mobile,
				otp,
			);
			if (metaResult.success) {
				return true;
			}
			logger.warn(
				"[WhatsApp] Meta password reset OTP failed, falling back to Twilio",
				{
					event: "WA_RESET_OTP_META_FALLBACK",
					mobile: masked,
					error_code: metaResult.errorCode,
					latency_ms: Date.now() - t0,
					status: "fallback",
				},
			);
		}

		if (this.isTwilioEnabled) {
			try {
				const result = await twilioWhatsAppService.sendMessage(mobile, body);
				return result.success;
			} catch (err: unknown) {
				logger.error("[WhatsApp] Twilio password reset OTP failed", {
					event: "WA_RESET_OTP_TWILIO_ERROR",
					mobile: masked,
					error: err instanceof Error ? err.message : String(err),
					latency_ms: Date.now() - t0,
					status: "error",
				});
				return false;
			}
		}

		logger.warn(
			"[WhatsApp] Password reset OTP skipped — no Cloud API provider configured",
			{
				event: "WA_RESET_OTP_UNCONFIGURED",
				mobile: masked,
				latency_ms: Date.now() - t0,
				status: "skipped",
			},
		);
		return false;
	}
}

export const whatsappService = new WhatsAppService();
