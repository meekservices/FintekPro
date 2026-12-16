import {
	getTwilioClient,
	getTwilioFromPhoneNumber,
	isTwilioConfigured,
} from "./twilio-client";
import { fast2SmsService } from "./fast2sms-service";
import { maskPhoneNumber } from "./meta-whatsapp-service";
import { logger } from "../logger";

export type SmsProvider = "fast2sms" | "twilio";

const DEFAULT_SMS_PROVIDER_ORDER: SmsProvider[] = ["fast2sms", "twilio"];

/**
 * Resolves the active SMS provider failover order from env or default (`fast2sms,twilio`).
 *
 * Purpose : Allow ops to switch SMS priority via `SMS_PROVIDER_ORDER` without code changes.
 * Inputs  : envValue - Optional comma-separated provider list
 * Outputs : Deduplicated array of valid SmsProvider values
 * Edge cases: Falls back to `["fast2sms", "twilio"]` if unset or invalid.
 */
export function resolveSmsProviderOrder(
	envValue: string | undefined = process.env.SMS_PROVIDER_ORDER,
): SmsProvider[] {
	if (!envValue?.trim()) return [...DEFAULT_SMS_PROVIDER_ORDER];
	const valid = new Set<SmsProvider>(["fast2sms", "twilio"]);
	const parsed = envValue
		.split(",")
		.map((p) => p.trim().toLowerCase() as SmsProvider)
		.filter((p) => valid.has(p));
	const deduped = Array.from(new Set(parsed));
	return deduped.length > 0 ? deduped : [...DEFAULT_SMS_PROVIDER_ORDER];
}

class SMSService {
	private primaryPhone: string = "";
	private messagingServiceSid: string = "";

	constructor() {
		this.primaryPhone =
			process.env.TWILIO_PRIMARY_PHONE || process.env.TWILIO_PHONE_NUMBER || "";
		this.messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID || "";
		logger.info("[SMSService] Initialized (Fast2SMS primary → Twilio fallback)", {
			event: "SMS_SERVICE_INIT",
			fast2smsConfigured: fast2SmsService.isConfigured,
			hasTwilioPrimary: Boolean(this.primaryPhone),
			hasTwilioMessagingService: Boolean(this.messagingServiceSid),
			providerOrder: resolveSmsProviderOrder(),
			status: "success",
		});
	}

	private async sendViaTwilio(
		to: string,
		body: string,
	): Promise<{ success: boolean; sid?: string }> {
		const twilioReady = await isTwilioConfigured();
		if (!twilioReady) {
			return { success: false };
		}

		const client = await getTwilioClient();
		const masked = maskPhoneNumber(to);

		// 1. Primary Twilio phone number
		if (this.primaryPhone) {
			try {
				const message = await client.messages.create({
					body,
					from: this.primaryPhone,
					to,
				});
				logger.info("[SMSService] Delivered via Twilio primary phone", {
					event: "SMS_TWILIO_SENT",
					mobile: masked,
					sid: message.sid,
					status: "success",
				});
				return { success: true, sid: message.sid };
			} catch (primaryError: unknown) {
				logger.warn("[SMSService] Twilio primary phone failed, trying backup", {
					event: "SMS_TWILIO_PRIMARY_FAIL",
					mobile: masked,
					error:
						primaryError instanceof Error
							? primaryError.message
							: String(primaryError),
					status: "fallback",
				});
			}
		}

		// 2. Twilio Messaging Service SID
		if (this.messagingServiceSid) {
			try {
				const message = await client.messages.create({
					body,
					messagingServiceSid: this.messagingServiceSid,
					to,
				});
				logger.info("[SMSService] Delivered via Twilio Messaging Service", {
					event: "SMS_TWILIO_SENT",
					mobile: masked,
					sid: message.sid,
					status: "success",
				});
				return { success: true, sid: message.sid };
			} catch (backupError: unknown) {
				logger.warn(
					"[SMSService] Twilio Messaging Service failed, trying connector phone",
					{
						event: "SMS_TWILIO_MSG_SVC_FAIL",
						mobile: masked,
						error:
							backupError instanceof Error
								? backupError.message
								: String(backupError),
						status: "fallback",
					},
				);
			}
		}

		// 3. Twilio connector phone number
		const fromNumber = await getTwilioFromPhoneNumber();
		if (fromNumber) {
			try {
				const message = await client.messages.create({
					body,
					from: fromNumber,
					to,
				});
				logger.info("[SMSService] Delivered via Twilio connector phone", {
					event: "SMS_TWILIO_SENT",
					mobile: masked,
					sid: message.sid,
					status: "success",
				});
				return { success: true, sid: message.sid };
			} catch (fallbackError: unknown) {
				logger.error("[SMSService] All Twilio SMS methods failed", {
					event: "SMS_TWILIO_ALL_FAILED",
					mobile: masked,
					error:
						fallbackError instanceof Error
							? fallbackError.message
							: String(fallbackError),
					status: "error",
				});
			}
		}

		return { success: false };
	}

	/**
	 * Sends a login OTP using Fast2SMS (primary for +91) → Twilio (fallback).
	 *
	 * Purpose : Deliver time-sensitive login OTPs cost-effectively with automatic failover.
	 * Inputs  : mobile - Recipient phone number; otp - Numeric OTP
	 * Outputs : Promise<boolean>
	 * Edge cases: Never logs plaintext OTP; non-Indian numbers automatically fall back to Twilio.
	 */
	async sendOTP(mobile: string, otp: string): Promise<boolean> {
		const t0 = Date.now();
		const masked = maskPhoneNumber(mobile);
		const order = resolveSmsProviderOrder();
		const formattedMobile = mobile.startsWith("+") ? mobile : `+91${mobile}`;
		const body = `Your FintekPro login OTP is: ${otp}. Valid for 5 minutes. Do not share this code with anyone.`;

		for (const provider of order) {
			if (provider === "fast2sms") {
				if (!fast2SmsService.isConfigured) continue;
				const f2Result = await fast2SmsService.sendOTP(mobile, otp);
				if (f2Result.success) {
					return true;
				}
				logger.warn("[SMSService] Fast2SMS OTP failed, trying next provider", {
					event: "SMS_OTP_FAST2SMS_FALLBACK",
					mobile: masked,
					error_code: f2Result.errorCode,
					latency_ms: Date.now() - t0,
					status: "fallback",
				});
				continue;
			}

			if (provider === "twilio") {
				try {
					const result = await this.sendViaTwilio(formattedMobile, body);
					if (result.success) {
						return true;
					}
				} catch (err: unknown) {
					logger.error("[SMSService] Twilio OTP threw exception", {
						event: "SMS_OTP_TWILIO_ERROR",
						mobile: masked,
						error: err instanceof Error ? err.message : String(err),
						latency_ms: Date.now() - t0,
						status: "error",
					});
				}
			}
		}

		logger.warn("[SMSService] Login OTP delivery failed across all providers", {
			event: "SMS_OTP_ALL_FAILED",
			mobile: masked,
			order,
			latency_ms: Date.now() - t0,
			status: "error",
		});
		return false;
	}

	/**
	 * Sends a password reset OTP using Fast2SMS (primary for +91) → Twilio (fallback).
	 *
	 * Purpose : Deliver password reset OTPs with TRAI DLT support and automatic failover.
	 * Inputs  : mobile - Recipient phone number; otp - Numeric OTP
	 * Outputs : Promise<boolean>
	 * Edge cases: Never logs plaintext OTP; non-Indian numbers fall back to Twilio.
	 */
	async sendPasswordResetOTP(mobile: string, otp: string): Promise<boolean> {
		const t0 = Date.now();
		const masked = maskPhoneNumber(mobile);
		const order = resolveSmsProviderOrder();
		const formattedMobile = mobile.startsWith("+") ? mobile : `+91${mobile}`;
		const body = `Your FintekPro password reset OTP is: ${otp}. Valid for 5 minutes. Do not share this code with anyone.`;

		for (const provider of order) {
			if (provider === "fast2sms") {
				if (!fast2SmsService.isConfigured) continue;
				const f2Result = await fast2SmsService.sendPasswordResetOTP(mobile, otp);
				if (f2Result.success) {
					return true;
				}
				logger.warn(
					"[SMSService] Fast2SMS password reset OTP failed, trying next provider",
					{
						event: "SMS_RESET_OTP_FAST2SMS_FALLBACK",
						mobile: masked,
						error_code: f2Result.errorCode,
						latency_ms: Date.now() - t0,
						status: "fallback",
					},
				);
				continue;
			}

			if (provider === "twilio") {
				try {
					const result = await this.sendViaTwilio(formattedMobile, body);
					if (result.success) {
						return true;
					}
				} catch (err: unknown) {
					logger.error("[SMSService] Twilio password reset OTP threw exception", {
						event: "SMS_RESET_OTP_TWILIO_ERROR",
						mobile: masked,
						error: err instanceof Error ? err.message : String(err),
						latency_ms: Date.now() - t0,
						status: "error",
					});
				}
			}
		}

		logger.warn(
			"[SMSService] Password reset OTP delivery failed across all providers",
			{
				event: "SMS_RESET_OTP_ALL_FAILED",
				mobile: masked,
				order,
				latency_ms: Date.now() - t0,
				status: "error",
			},
		);
		return false;
	}

	/**
	 * Returns true if either Fast2SMS or Twilio SMS is configured.
	 *
	 * Purpose : Readiness check for auth/notification callers.
	 * Inputs  : None
	 * Outputs : Promise<boolean>
	 * Edge cases: Returns true immediately when Fast2SMS is configured.
	 */
	async isAvailable(): Promise<boolean> {
		if (fast2SmsService.isConfigured) return true;
		return isTwilioConfigured();
	}
}

export const smsService = new SMSService();
