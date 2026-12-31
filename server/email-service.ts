import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import {
	googleWorkspaceAuth,
	WORKSPACE_SCOPES,
} from "./services/google-workspace-auth";

interface EmailOptions {
	to: string;
	subject: string;
	html: string;
	text?: string;
	fromEmail?: string;
	replyTo?: string;
}

class EmailService {
	private transporter: Transporter | null = null;
	private fromEmail: string =
		process.env.GOOGLE_WORKSPACE_SENDER_EMAIL ||
		process.env.GOOGLE_WORKSPACE_ADMIN_EMAIL ||
		"support@fintekpro.com";

	constructor() {
		this.initializeTransporter();
	}

	/**
	 * Purpose: Report whether Google Workspace Gmail API (DWD) or SMTP Relay is configured for live email delivery.
	 * Inputs: None.
	 * Outputs: Boolean readiness flag.
	 * Edge cases: Returns true if either DWD service account or SMTP relay transporter is ready.
	 */
	public isConfigured(): boolean {
		return googleWorkspaceAuth.isDwdConfigured() || this.transporter !== null;
	}

	private initializeTransporter() {
		// Primary transport is Google Workspace Gmail API (DWD); optional IP-auth SMTP Relay fallback.
		const host = process.env.GOOGLE_WORKSPACE_SMTP_RELAY_HOST;
		const port = Number.parseInt(
			process.env.GOOGLE_WORKSPACE_SMTP_RELAY_PORT || "587",
		);

		if (googleWorkspaceAuth.isDwdConfigured()) {
			console.log(
				`[EmailService] ✅ Google Workspace Gmail API (DWD) active as primary email transport (sender=${this.fromEmail})`,
			);
		}

		if (!host) {
			if (!googleWorkspaceAuth.isDwdConfigured()) {
				console.warn(
					"⚠️ Email service not configured. Configure GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON (Gmail API DWD) or GOOGLE_WORKSPACE_SMTP_RELAY_HOST.",
				);
			}
			return;
		}

		try {
			this.transporter = nodemailer.createTransport({
				host,
				port,
				secure: port === 465,
			});

			console.log(
				`✅ Google Workspace SMTP relay fallback initialized (host=${host}, port=${port})`,
			);
		} catch (error) {
			console.error("❌ Failed to initialize SMTP relay fallback:", error);
		}
	}

	/**
	 * Purpose: Encodes an RFC 2822 MIME message as base64url for Gmail API send.
	 * Inputs: EmailOptions + sender address.
	 * Outputs: Base64url string.
	 */
	private buildRawMimeMessage(options: EmailOptions, sender: string): string {
		const headers = [
			`From: "FintekPro" <${sender}>`,
			`To: ${options.to}`,
			`Subject: =?UTF-8?B?${Buffer.from(options.subject, "utf8").toString("base64")}?=`,
			"MIME-Version: 1.0",
			'Content-Type: text/html; charset="UTF-8"',
		];
		if (options.replyTo) {
			headers.push(`Reply-To: ${options.replyTo}`);
		}
		const mime = `${headers.join("\r\n")}\r\n\r\n${options.html || options.text || ""}`;
		return Buffer.from(mime, "utf8")
			.toString("base64")
			.replace(/\+/g, "-")
			.replace(/\//g, "_")
			.replace(/=+$/, "");
	}

	/**
	 * Purpose: Sends email via Google Workspace Gmail API using Domain-Wide Delegation.
	 * Inputs: EmailOptions.
	 * Outputs: Promise<boolean>.
	 * Edge cases: Retries up to 3 times on 429/5xx transient responses.
	 */
	private async sendViaGmailApi(options: EmailOptions): Promise<boolean> {
		const startMs = Date.now();
		const defaultSender = googleWorkspaceAuth.getDefaultSubjectEmail(
			this.fromEmail,
		);
		let sender = googleWorkspaceAuth.getDefaultSubjectEmail(
			options.fromEmail || this.fromEmail,
		);
		let raw = this.buildRawMimeMessage(options, sender);

		for (let attempt = 1; attempt <= 3; attempt++) {
			try {
				const accessToken = await googleWorkspaceAuth.getDelegatedAccessToken(
					[WORKSPACE_SCOPES.GMAIL_SEND],
					sender,
				);

				const resp = await fetch(
					"https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
					{
						method: "POST",
						headers: {
							Authorization: `Bearer ${accessToken}`,
							"Content-Type": "application/json",
						},
						body: JSON.stringify({ raw }),
					},
				);

				if (resp.ok) {
					const data = (await resp.json()) as { id?: string };
					console.log(
						JSON.stringify({
							event: "GMAIL_API_EMAIL_SENT",
							user_id: sender,
							latency_ms: Date.now() - startMs,
							status: "SUCCESS",
							message_id: data.id,
						}),
					);
					return true;
				}

				const isRetryable = resp.status === 429 || resp.status >= 500;
				if (isRetryable && attempt < 3) {
					await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
					continue;
				}

				const errText = await resp.text();
				console.warn(
					JSON.stringify({
						event: "GMAIL_API_EMAIL_FAILED",
						user_id: sender,
						latency_ms: Date.now() - startMs,
						status: "ERROR",
						http_status: resp.status,
						error: errText.slice(0, 200),
					}),
				);
				return false;
			} catch (err) {
				const errMsg = err instanceof Error ? err.message : String(err);
				if (errMsg.includes("invalid_grant")) {
					if (sender !== defaultSender) {
						console.warn(
							JSON.stringify({
								event: "GMAIL_API_SENDER_FALLBACK",
								invalid_sender: sender,
								fallback_sender: defaultSender,
								latency_ms: Date.now() - startMs,
								status: "RETRYING",
							}),
						);
						sender = defaultSender;
						raw = this.buildRawMimeMessage(options, sender);
						continue;
					}
					console.warn(
						JSON.stringify({
							event: "GMAIL_API_EMAIL_EXCEPTION",
							user_id: sender,
							latency_ms: Date.now() - startMs,
							status: "ERROR",
							error: errMsg,
						}),
					);
					return false;
				}
				if (attempt < 3) {
					await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
					continue;
				}
				console.warn(
					JSON.stringify({
						event: "GMAIL_API_EMAIL_EXCEPTION",
						user_id: sender,
						latency_ms: Date.now() - startMs,
						status: "ERROR",
						error: errMsg,
					}),
				);
				return false;
			}
		}
		return false;
	}

	async sendEmail(options: EmailOptions): Promise<boolean> {
		// 1. Primary: Google Workspace Gmail API (DWD)
		if (googleWorkspaceAuth.isDwdConfigured()) {
			const sent = await this.sendViaGmailApi(options);
			if (sent) return true;
			console.warn(
				"[EmailService] Gmail API send failed, falling back to SMTP Relay if configured...",
			);
		}

		// 2. Secondary fallback: Google Workspace SMTP Relay / Nodemailer
		if (!this.transporter) {
			console.log(
				"📧 [SIMULATED] Email to:",
				options.to,
				"| Subject:",
				options.subject,
			);
			return false;
		}

		const TRANSIENT_CODES = new Set([
			"EAI_AGAIN",
			"ENOTFOUND",
			"ETIMEDOUT",
			"ECONNRESET",
			"ESOCKET",
		]);
		const MAX_ATTEMPTS = 3;

		for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
			try {
				const info = await this.transporter.sendMail({
					from: `"FintekPro" <${options.fromEmail || this.fromEmail}>`,
					to: options.to,
					replyTo: options.replyTo,
					subject: options.subject,
					text: options.text,
					html: options.html,
				});

				console.log("✅ Email sent via SMTP fallback:", info.messageId);
				return true;
			} catch (error: unknown) {
				const errCode =
					typeof error === "object" && error !== null && "code" in error
						? String((error as { code?: unknown }).code ?? "")
						: "";
				const errMsg = error instanceof Error ? error.message : String(error);
				const isTransient =
					TRANSIENT_CODES.has(errCode) ||
					errMsg.includes("EAI_AGAIN") ||
					errMsg.includes("ETIMEDOUT");

				if (isTransient && attempt < MAX_ATTEMPTS) {
					const backoffMs = attempt * 1500;
					console.warn(
						`⚠️ [EmailService] Transient SMTP error (${errCode || "NETWORK"}) on attempt ${attempt}/${MAX_ATTEMPTS}, retrying in ${backoffMs}ms...`,
					);
					await new Promise((resolve) => setTimeout(resolve, backoffMs));
					continue;
				}

				if (isTransient) {
					console.warn(
						`⚠️ [EmailService] SMTP_TRANSIENT after ${MAX_ATTEMPTS} attempts (${errCode || "NETWORK"}): ${errMsg}`,
					);
				} else {
					console.error("❌ Failed to send email:", error);
				}
				return false;
			}
		}

		return false;
	}

	async sendPasswordResetOTP(email: string, otp: string): Promise<boolean> {
		const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background-color: #1e40af; color: white; padding: 20px; text-align: center; }
          .content { background-color: #f9fafb; padding: 30px; border-radius: 8px; margin: 20px 0; }
          .otp-box { background-color: white; border: 2px dashed #1e40af; padding: 20px; text-align: center; margin: 20px 0; border-radius: 8px; }
          .otp-code { font-size: 32px; font-weight: bold; color: #1e40af; letter-spacing: 8px; }
          .footer { text-align: center; color: #6b7280; font-size: 12px; margin-top: 20px; }
          .warning { color: #dc2626; margin-top: 15px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>FintekPro Password Reset</h1>
          </div>
          <div class="content">
            <h2>Password Reset Request</h2>
            <p>We received a request to reset your password. Use the OTP below to complete the process:</p>
            
            <div class="otp-box">
              <p style="margin: 0; color: #6b7280;">Your OTP Code:</p>
              <div class="otp-code">${otp}</div>
            </div>
            
            <p>This OTP is valid for <strong>10 minutes</strong>.</p>
            
            <p class="warning">
              <strong>Security Notice:</strong> If you did not request a password reset, please ignore this email or contact our support team immediately.
            </p>
          </div>
          <div class="footer">
            <p>© ${new Date().getFullYear()} FintekPro. All rights reserved.</p>
            <p>This is an automated email. Please do not reply.</p>
          </div>
        </div>
      </body>
      </html>
    `;

		const text = `
FintekPro Password Reset

We received a request to reset your password.

Your OTP Code: ${otp}

This OTP is valid for 10 minutes.

If you did not request a password reset, please ignore this email or contact our support team.

© ${new Date().getFullYear()} FintekPro. All rights reserved.
    `;

		return this.sendEmail({
			to: email,
			subject: "FintekPro - Password Reset OTP",
			html,
			text,
		});
	}

	async sendLoginOTP(email: string, otp: string): Promise<boolean> {
		const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background-color: #1e40af; color: white; padding: 20px; text-align: center; }
          .content { background-color: #f9fafb; padding: 30px; border-radius: 8px; margin: 20px 0; }
          .otp-box { background-color: white; border: 2px dashed #1e40af; padding: 20px; text-align: center; margin: 20px 0; border-radius: 8px; }
          .otp-code { font-size: 32px; font-weight: bold; color: #1e40af; letter-spacing: 8px; }
          .footer { text-align: center; color: #6b7280; font-size: 12px; margin-top: 20px; }
          .warning { color: #dc2626; margin-top: 15px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>FintekPro Login Verification</h1>
          </div>
          <div class="content">
            <h2>Verify Your Login</h2>
            <p>Someone is trying to log in to your FintekPro account. Use the OTP below to complete the login:</p>
            
            <div class="otp-box">
              <p style="margin: 0; color: #6b7280;">Your Login OTP:</p>
              <div class="otp-code">${otp}</div>
            </div>
            
            <p>This OTP is valid for <strong>5 minutes</strong>.</p>
            
            <p class="warning">
              <strong>Security Notice:</strong> Do not share this OTP with anyone. If you did not attempt to log in, please contact our support team immediately.
            </p>
          </div>
          <div class="footer">
            <p>© ${new Date().getFullYear()} FintekPro. All rights reserved.</p>
            <p>This is an automated email. Please do not reply.</p>
          </div>
        </div>
      </body>
      </html>
    `;

		const text = `
FintekPro Login Verification

Someone is trying to log in to your FintekPro account.

Your Login OTP: ${otp}

This OTP is valid for 5 minutes.

Security Notice: Do not share this OTP with anyone. If you did not attempt to log in, please contact our support team.

© ${new Date().getFullYear()} FintekPro. All rights reserved.
    `;

		return this.sendEmail({
			to: email,
			subject: "FintekPro - Login Verification OTP",
			html,
			text,
		});
	}

	async sendRegistrationOTP(email: string, otp: string): Promise<boolean> {
		const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background-color: #1e40af; color: white; padding: 20px; text-align: center; }
          .content { background-color: #f9fafb; padding: 30px; border-radius: 8px; margin: 20px 0; }
          .otp-box { background-color: white; border: 2px dashed #1e40af; padding: 20px; text-align: center; margin: 20px 0; border-radius: 8px; }
          .otp-code { font-size: 32px; font-weight: bold; color: #1e40af; letter-spacing: 8px; }
          .footer { text-align: center; color: #6b7280; font-size: 12px; margin-top: 20px; }
          .welcome { color: #059669; margin-bottom: 20px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Welcome to FintekPro!</h1>
          </div>
          <div class="content">
            <p class="welcome">Thank you for choosing FintekPro for your investment journey.</p>
            <h2>Verify Your Email</h2>
            <p>To complete your registration, please enter the verification code below:</p>
            
            <div class="otp-box">
              <p style="margin: 0; color: #6b7280;">Your Verification Code:</p>
              <div class="otp-code">${otp}</div>
            </div>
            
            <p>This code is valid for <strong>5 minutes</strong>.</p>
            
            <p>
              <strong>Note:</strong> If you did not create an account with FintekPro, please ignore this email.
            </p>
          </div>
          <div class="footer">
            <p>© ${new Date().getFullYear()} FintekPro. All rights reserved.</p>
            <p>This is an automated email. Please do not reply.</p>
          </div>
        </div>
      </body>
      </html>
    `;

		const text = `
Welcome to FintekPro!

Thank you for choosing FintekPro for your investment journey.

To complete your registration, please enter the verification code below:

Your Verification Code: ${otp}

This code is valid for 5 minutes.

Note: If you did not create an account with FintekPro, please ignore this email.

© ${new Date().getFullYear()} FintekPro. All rights reserved.
    `;

		return this.sendEmail({
			to: email,
			subject: "FintekPro - Email Verification",
			html,
			text,
		});
	}

	async sendNotificationEmail(
		to: string,
		subject: string,
		message: string,
	): Promise<boolean> {
		const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background-color: #1e40af; color: white; padding: 20px; text-align: center; }
          .content { background-color: #f9fafb; padding: 30px; border-radius: 8px; margin: 20px 0; }
          .footer { text-align: center; color: #6b7280; font-size: 12px; margin-top: 20px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>FintekPro</h1>
          </div>
          <div class="content">
            <h2>${subject}</h2>
            <div>${message}</div>
          </div>
          <div class="footer">
            <p>© ${new Date().getFullYear()} FintekPro. All rights reserved.</p>
            <p>This is an automated email. Please do not reply.</p>
          </div>
        </div>
      </body>
      </html>
    `;

		return this.sendEmail({
			to,
			subject: `FintekPro - ${subject}`,
			html,
			text: message,
		});
	}
}

export const emailService = new EmailService();
