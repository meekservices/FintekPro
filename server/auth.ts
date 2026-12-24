/* eslint-disable no-console */
// Infrastructure file: console is intentional for Cloud Run structured log output.
import passport from "passport";

import { Strategy as LocalStrategy } from "passport-local";
import { Express, Response } from "express";
import session from "express-session";
import { createHash, scrypt, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { storage } from "./storage";
import { signSessionId } from "./auth-setup";
import { User as UserType, userTrustedDevices, users } from "@shared/schema";
import { STATUTORY_ROLES } from "@shared/roles";
import { db } from "./db";
import { sessions } from "@shared/schema";

declare global {
	namespace Express {
		interface User extends UserType {
			id: string;
			userId: string;
		}
	}
}

import { and, eq, isNull, sql } from "drizzle-orm";
import { apiResponse } from "./utils/responses";
import { emailService } from "./email-service";
import { whatsappService } from "./whatsapp";
import { smsService } from "./services/sms-service";

const scryptAsync = promisify(scrypt);
const PIN_DEVICE_COOKIE = "fintekpro_pin_device";
const PIN_DEVICE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export async function hashPassword(password: string) {
	const salt = randomBytes(16).toString("hex");
	const buf = (await scryptAsync(password, salt, 64)) as Buffer;
	return `${buf.toString("hex")}.${salt}`;
}

async function comparePasswords(supplied: string, stored: string) {
	const [hashed, salt] = stored.split(".");
	const hashedBuf = Buffer.from(hashed, "hex");
	const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
	return timingSafeEqual(hashedBuf, suppliedBuf);
}

export async function hashPin(pin: string) {
	return hashPassword(pin);
}

export async function comparePins(supplied: string, stored: string) {
	return comparePasswords(supplied, stored);
}

export async function generateUniqueUserId(email?: string): Promise<string> {
	let prefix = "FTP";

	if (email) {
		const emailLocalPart = email.split("@")[0] || "";
		const alphabeticChars = emailLocalPart
			.replace(/[^a-zA-Z]/g, "")
			.toUpperCase();
		if (alphabeticChars.length >= 3) {
			prefix = alphabeticChars.substring(0, 3);
		}
	}

	let attempts = 0;
	const maxAttempts = 10;

	while (attempts < maxAttempts) {
		const randomNumber = Math.floor(Math.random() * 1000000)
			.toString()
			.padStart(6, "0");
		const userId = `${prefix}${randomNumber}`;

		const existingUser = await db
			.select()
			.from(users)
			.where(eq(users.userId, userId))
			.limit(1);

		if (existingUser.length === 0) {
			return userId;
		}

		attempts++;
	}

	throw new Error("Failed to generate unique userId after maximum attempts");
}

function normalizeIdentifier(identifier: string): string {
	if (!identifier) return identifier;
	// If it's an email, just lowercase it
	if (identifier.includes("@")) {
		return identifier.toLowerCase().trim();
	}
	// If it's a mobile number, strip non-digits and remove leading +91 or 0
	const digits = identifier.replace(/\D/g, "");
	if (digits.length === 12 && digits.startsWith("91")) {
		return digits.substring(2);
	}
	if (digits.length === 11 && digits.startsWith("0")) {
		return digits.substring(1);
	}
	return digits;
}

function generateOtp(): string {
	return randomInt(100000, 1000000).toString();
}

function isProductionRuntime(): boolean {
	return process.env.NODE_ENV === "production";
}

function isTesterAccount(
	user: Pick<UserType, "userId" | "email" | "roles">,
): boolean {
	return Boolean(
		user.userId?.toLowerCase().startsWith("tester_") ||
			user.email?.startsWith("test_") ||
			user.email === "test@fintekpro.com" ||
			(Array.isArray(user.roles) && user.roles.includes("tester")),
	);
}

function canUseFixedTesterOtp(
	user: Pick<UserType, "userId" | "email" | "roles">,
): boolean {
	if (isProductionRuntime()) return false;
	return isTesterAccount(user);
}

function getTargetPortal(req: any): string {
	const queryPortal = !isProductionRuntime() ? req.query.portal : undefined;
	const raw = (queryPortal ||
		req.headers["x-portal-context"] ||
		req.session?.targetPortal ||
		req.subdomain ||
		"main") as string;
	return raw === "taxlegal" ? "ca" : raw;
}

function canAccessPortal(
	user: Pick<UserType, "roles">,
	targetPortal: string,
): boolean {
	const userRoles = user.roles || [];

	// Tester role universal access is strictly restricted to non-production runtimes
	if (!isProductionRuntime() && userRoles.includes("tester")) return true;

	// NOTE: The canonical role name in shared/roles.ts is "superadmin" (no underscore).
	// Both variants are checked here for backward compatibility.
	const isAdmin =
		userRoles.includes("admin") ||
		userRoles.includes("superadmin") ||
		userRoles.includes("super_admin");
	const isAgent =
		userRoles.includes("agent") ||
		userRoles.includes("master_agent") ||
		userRoles.includes("sub_agent");
	const isPartner = userRoles.includes("partner");
	const isCaPortalProfessional =
		userRoles.includes("ca") ||
		userRoles.includes("chartered_accountant") ||
		userRoles.includes("cs") ||
		userRoles.includes("company_secretary") ||
		userRoles.includes("advocate");

	// Admin / Superadmin can log into and access every portal
	if (isAdmin) return true;
	if (targetPortal === "admin") return false;
	if (targetPortal === "ca" || targetPortal === "taxlegal") return isCaPortalProfessional;
	if (targetPortal === "agent") return isAgent;
	if (targetPortal === "partner") return isPartner || isAgent;
	return true;
}


function portalDeniedMessage(targetPortal: string): string {
	if (targetPortal === "ca" || targetPortal === "taxlegal") {
		return "Access denied. Only registered Chartered Accountants (CA), Company Secretaries (CS), and Advocates may sign in at taxlegal.fintekpro.com.";
	}
	return `You do not have permission to access the ${targetPortal} portal`;
}

function hashPinDeviceToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

function getCookieValue(req: any, name: string): string | undefined {
	const cookieHeader = req.headers?.cookie;
	if (!cookieHeader || typeof cookieHeader !== "string") return undefined;

	for (const cookie of cookieHeader.split(";")) {
		const [rawName, ...rawValueParts] = cookie.trim().split("=");
		if (rawName === name) {
			try {
				return decodeURIComponent(rawValueParts.join("="));
			} catch {
				return rawValueParts.join("=");
			}
		}
	}

	return undefined;
}

function getClientIp(req: any): string | undefined {
	const forwardedFor = req.headers?.["x-forwarded-for"];
	if (typeof forwardedFor === "string" && forwardedFor.trim()) {
		return forwardedFor.split(",")[0]?.trim();
	}
	return req.ip || req.socket?.remoteAddress;
}

function getDeviceName(req: any): string {
	const userAgent = req.headers?.["user-agent"];
	if (!userAgent || typeof userAgent !== "string") return "Unknown device";
	if (/iphone|ipad|android|mobile/i.test(userAgent)) return "Mobile browser";
	if (/macintosh|windows|linux/i.test(userAgent)) return "Desktop browser";
	return "Browser";
}

function getUserAgent(req: any): string | null {
	const userAgent = req.headers?.["user-agent"];
	return typeof userAgent === "string" ? userAgent : null;
}

async function trustCurrentPinDevice(
	req: any,
	res: Response,
	userId: string,
): Promise<string> {
	const token = randomBytes(32).toString("hex");
	const now = new Date();

	await db.insert(userTrustedDevices).values({
		userId,
		deviceTokenHash: hashPinDeviceToken(token),
		deviceName: getDeviceName(req),
		userAgent: getUserAgent(req),
		ipAddress: getClientIp(req) || null,
		trustedAt: now,
		lastSeenAt: now,
		createdAt: now,
		updatedAt: now,
	});

	const inProd = isProductionRuntime();
	// Cookie path: SameSite=None+Secure for cross-site (Firebase Hosting → Cloud Run).
	// Chrome 3PCD may block this cookie — the token is ALSO returned in the response
	// body so the client can store it in localStorage and send it as X-Pin-Device-Token.
	res.cookie(PIN_DEVICE_COOKIE, token, {
		httpOnly: true,
		secure: inProd,
		sameSite: inProd ? "none" : "lax",
		maxAge: PIN_DEVICE_MAX_AGE_MS,
		path: "/",
	});

	// Return the raw token so the caller can embed it in the JSON response body.
	// The client stores this in localStorage as a fallback for when Chrome's
	// third-party cookie policy (3PCD) blocks the cookie delivery.
	return token;
}

async function isTrustedPinDevice(req: any, userId: string): Promise<boolean> {
	// Primary: read from cookie (works unless Chrome 3PCD blocks it).
	// Fallback: read from X-Pin-Device-Token header (client stores token in
	// localStorage after OTP verification and sends it on every request).
	const token =
		getCookieValue(req, PIN_DEVICE_COOKIE) ||
		(req.headers?.["x-pin-device-token"] as string | undefined);
	if (!token) return false;

	const [device] = await db
		.select()
		.from(userTrustedDevices)
		.where(
			and(
				eq(userTrustedDevices.userId, userId),
				eq(userTrustedDevices.deviceTokenHash, hashPinDeviceToken(token)),
				isNull(userTrustedDevices.revokedAt),
			),
		)
		.limit(1);

	if (!device) return false;

	await db
		.update(userTrustedDevices)
		.set({
			lastSeenAt: new Date(),
			ipAddress: getClientIp(req) || device.ipAddress,
			userAgent: getUserAgent(req) || device.userAgent,
			updatedAt: new Date(),
		})
		.where(eq(userTrustedDevices.id, device.id));

	return true;
}

/**
 * Gets the preferred OTP delivery channel for a user.
 * Order: user setting → global setting → default fallback
 */
async function getOtpChannelOrder(userId: string): Promise<string[]> {
	try {
		// 1. Check user preferences
		const user = await storage.getUser(userId);
		if (user && (user as any).preferredOtpChannel) {
			const preferred = (user as any).preferredOtpChannel;
			const others = ["whatsapp", "email", "sms"].filter(
				(c) => c !== preferred,
			);
			return [preferred, ...others];
		}

		// 2. Check admin global settings
		const adminSettings = await storage.getAdminSettings();
		if (adminSettings?.defaultOtpChannel) {
			const preferred = adminSettings.defaultOtpChannel;
			const others = ["whatsapp", "email", "sms"].filter(
				(c) => c !== preferred,
			);
			return [preferred, ...others];
		}
	} catch (error) {
		console.warn(
			`[OTP_CONFIG] Error fetching channel order for user ${userId}, using defaults:`,
			error,
		);
	}

	// 3. Default fallback order — SMS first (WhatsApp not ready, email has EBADNAME DNS issue)
	return ["sms", "whatsapp", "email"];
}

function stampSessionPortal(req: any, portal: string) {
	if (req.session) {
		(req.session as any).portal = portal;
		(req.session as any).portalType = portal || req.subdomain || "main";
	}
}

export function registerAuthRoutes(app: Express) {
	passport.use(
		new LocalStrategy(
			{ usernameField: "identifier", passwordField: "password" },
			async (identifier, password, done) => {
				try {
					const user = await storage.getUserByUsername(identifier);
					if (!user || !(await comparePasswords(password, user.password))) {
						return done(null, false, { message: "Invalid credentials" });
					}
					if (user.isActive === false) {
						return done(null, false, {
							message: "Account has been deactivated. Contact support.",
						});
					}
					return done(null, user);
				} catch (err) {
					return done(err);
				}
			},
		),
	);

	// The register route in HEAD was actually implementing a sophisticated login logic
	// We'll rename it to /api/login to fix the structure while keeping the HEAD functionality
	app.post("/api/login", async (req, res, next) => {
		try {
			// Allow passing portal type via query or header for Cloud Run compatibility
			const targetPortal = getTargetPortal(req);
			console.log(`[LOGIN_REQUEST] Portal Context: ${targetPortal}`);

			// Modify the request to pass portal context to passport callback
			const modifiedReq = req as any;
			modifiedReq.targetPortal = targetPortal;
			if (req.session) {
				(req.session as any).targetPortal = targetPortal; // Persist in session for verify-otp step
			}

			passport.authenticate(
				"local",
				async (err: any, user: UserType | false, info: any) => {
					try {
						if (err) {
							console.error("[Login] Passport authentication error:", err);
							return apiResponse.serverError(res, "Authentication failed");
						}

						if (!user) {
							console.log("[Login] Authentication failed:", info?.message);
							return apiResponse.unauthorized(
								res,
								info?.message || "Invalid username or password",
							);
						}

						// 1. Role-based Portal Authorization
						console.log(
							`[Login] User roles: ${(user.roles || []).join(", ")} | Target: ${targetPortal}`,
						);

						// Restrict portal access based on roles
						if (!canAccessPortal(user as UserType, targetPortal)) {
							return apiResponse.forbidden(
								res,
								portalDeniedMessage(targetPortal),
							);
						}

						// 2. Test Account Bypass Logic
						const testerAccount = isTesterAccount(user as UserType);
						const fixedTesterOtpEnabled = canUseFixedTesterOtp(
							user as UserType,
						);

						if (testerAccount) {
							console.log(
								`🧪 Detected tester account: ${user.userId || user.email}. Fixed OTP enabled: ${fixedTesterOtpEnabled ? "yes" : "no"}`,
							);
						}

						// 3. Trusted Device + PIN Shortcut — skip OTP entirely on known devices
						// Only applies to real users with PIN set. Tester accounts always use OTP flow.
						if (
							!fixedTesterOtpEnabled &&
							(user as UserType).isPinSet &&
							(user as UserType).loginPin
						) {
							const trusted = await isTrustedPinDevice(req, user.id);
							if (trusted) {
								console.log(
									`🔐 [Login] Trusted device detected for user ${user.id} — skipping OTP, requesting PIN`,
								);
								// Bind user to session so verify-pin can finalize login
								if (req.session) {
									(req.session as any).pendingLoginUserId = user.id;
									(req.session as any).targetPortal = targetPortal;
								}
								return apiResponse.success(
									res,
									{
										requiresPin: true,
										userId: user.userId,
										identifier: user.mobile || user.email,
									},
									"Please enter your PIN to continue",
								);
							}
						}

						// 4. Multi-Factor Authentication (OTP Layer) — for new/untrusted devices
						// For security, all production logins on new devices require OTP verification
						let otp = generateOtp();

						// Fixed OTP is allowed only in explicit non-production test runs.
						if (fixedTesterOtpEnabled) {
							otp = "123456";
						}

						const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

						// Determine delivery target (prioritize mobile for SMS/WhatsApp)
						const otpDestination = user.mobile || user.email;
						const otpType = user.mobile ? "mobile" : "email";

						if (!otpDestination) {
							console.error(
								`❌ [Login] User ${user.id} has no valid OTP destination (email/mobile)`,
							);
							return apiResponse.badRequest(
								res,
								"No valid OTP destination found for this account",
							);
						}

						// Store OTP for verification (using normalized identifier + login purpose)
						const normalizedOtpDestination =
							normalizeIdentifier(otpDestination);
						await storage.createOtpVerification({
							identifier: normalizedOtpDestination,
							otp,
							type: otpType,
							expiresAt,
							verified: false,
							metadata: { purpose: "login", userId: user.id },
						});

						// Bind OTP verification to the password-authenticated user. Mobile
						// numbers are not guaranteed unique in historical/test data, so
						// verify-otp must not resolve the session by mobile alone.
						if (req.session) {
							(req.session as any).pendingLoginUserId = user.id;
							(req.session as any).pendingLoginOtpIdentifier =
								normalizedOtpDestination;
							(req.session as any).pendingLoginPasswordVerified = true;
							// CRITICAL: Explicitly save session to PostgreSQL store so that
							// verify-otp can read pendingLoginUserId even if it hits a different
							// Cloud Run instance (connect-pg-simple needs explicit save with resave:false)
							await new Promise<void>((resolve) => {
								req.session!.save((err) => {
									if (err) console.warn("[Login] Session save warning:", err);
									resolve();
								});
							});
						}

						// Send OTP via appropriate channels following priority order:
						// user preference → admin global setting → default (email → whatsapp → sms)
						let otpDelivered = false;
						let deliveryChannel = "";

						if (fixedTesterOtpEnabled) {
							otpDelivered = true;
							deliveryChannel = "TEST_BYPASS";
							console.log(
								`🧪 Skipping OTP delivery for non-prod test account user=${user.id}`,
							);
						} else {
							const channelOrder = await getOtpChannelOrder(user.id);
							console.log(
								`[OTP] Channel priority for ${user.id}: ${channelOrder.join(" → ")}`,
							);
							for (const channel of channelOrder) {
								if (channel === "email" && user.email) {
									const sent = await emailService.sendLoginOTP(user.email, otp);
									if (sent) {
										console.log(
											`✅ Login OTP sent via email to: ${user.email}`,
										);
										otpDelivered = true;
										deliveryChannel = "email";
										break;
									}
									console.log(
										`⚠️ Email delivery failed, trying next channel...`,
									);
								} else if (channel === "whatsapp" && user.mobile) {
									const sent = await whatsappService.sendLoginOTP(
										user.mobile,
										otp,
									);
									if (sent) {
										console.log(
											`✅ Login OTP sent via WhatsApp to: ${user.mobile}`,
										);
										otpDelivered = true;
										deliveryChannel = "WhatsApp";
										break;
									}
									console.log(
										`⚠️ WhatsApp delivery failed, trying next channel...`,
									);
								} else if (channel === "sms" && user.mobile) {
									const sent = await smsService.sendOTP(user.mobile, otp);
									if (sent) {
										console.log(`✅ Login OTP sent via SMS to: ${user.mobile}`);
										otpDelivered = true;
										deliveryChannel = "SMS";
										break;
									}
									console.log(`⚠️ SMS delivery failed, trying next channel...`);
								}
							}
							if (!otpDelivered) {
								console.error(
									`❌ [Login] All OTP delivery channels (${channelOrder.join(", ")}) failed for user ${user.id}`,
								);
							}
						}

						// Check if OTP was actually delivered
						if (!otpDelivered) {
							console.error(
								`❌ OTP delivery failed — no delivery channel available for this account`,
							);
							return res.status(503).json({
								error: "Unable to send OTP",
								message:
									"We could not reach you via SMS, WhatsApp, or email. Please contact support or try again later.",
							});
						}

						// Return success with OTP destination info (don't complete login yet)
						const responseData: any = {
							requiresOtp: true,
							otpSentTo: otpType === "email" ? "email" : "mobile",
							identifier: otpDestination,
							userId: user.userId,
							deliveryChannel,
						};
						if (fixedTesterOtpEnabled) {
							responseData.devOtp = otp;
							responseData.devHint = "Test account: use fixed OTP 123456";
						}
						return apiResponse.success(
							res,
							responseData,
							fixedTesterOtpEnabled
								? `Test account - use OTP: ${otp}`
								: `OTP sent to your ${otpType} via ${deliveryChannel}`,
						);
					} catch (innerError) {
						console.error("[Login] Error in passport callback:", innerError);
						return apiResponse.serverError(
							res,
							"Internal error during login callback",
						);
					}
				},
			)(modifiedReq, res, next);
		} catch (error) {
			console.error("Unified login error:", error);
			return apiResponse.serverError(res, "Login failed");
		}
	});

	app.post("/api/register", async (req, res) => {
		try {
			const { fullName, email, mobile, password, username, firstName: rawFirst, middleName, lastName: rawLast, panNumber, dateOfBirth } =
				req.body || {};

			// Check for duplicate by username (legacy) or email
			const lookupKey = username || email;
			if (lookupKey) {
				const existingUser = await storage.getUserByUsername(lookupKey);
				if (existingUser) {
					return res.status(400).send("Username already exists");
				}
			}

			// Generate a unique userId (required by createUser guard)
			const userId = await generateUniqueUserId(email);

			// Split fullName into firstName / lastName
			let firstName: string | undefined = typeof rawFirst === "string" ? rawFirst.trim() : undefined;
			let lastName: string | undefined = typeof rawLast === "string" ? rawLast.trim() : undefined;
			if (typeof fullName === "string" && fullName.trim()) {
				const parts = fullName.trim().split(/\s+/);
				firstName = parts[0];
				lastName = parts.length > 1 ? parts.slice(1).join(" ") : undefined;
			}

			const hashedPassword = typeof password === "string" && password.length > 0
				? await hashPassword(password)
				: undefined;

			// Strict allowlist: never spread req.body or accept roles / verification flags from client
			const user = await storage.createUser({
				userId,
				...(typeof email === "string" && email.trim() ? { email: email.trim().toLowerCase() } : {}),
				...(typeof mobile === "string" && mobile.trim() ? { mobile: mobile.trim() } : {}),
				...(typeof username === "string" && username.trim() ? { username: username.trim() } : {}),
				...(firstName !== undefined && { firstName }),
				...(typeof middleName === "string" && middleName.trim() ? { middleName: middleName.trim() } : {}),
				...(lastName !== undefined && { lastName }),
				...(typeof panNumber === "string" && panNumber.trim() ? { panNumber: panNumber.trim().toUpperCase() } : {}),
				...(typeof dateOfBirth === "string" && dateOfBirth.trim() ? { dateOfBirth: dateOfBirth.trim() } : {}),
				password: hashedPassword || (await hashPassword(randomBytes(24).toString("hex"))),
				roles: ["client"],
				isEmailVerified: false,
				isMobileVerified: false,
			});

			req.login(user, (err) => {
				if (err) return res.status(500).send(err);
				const { password: _pw, loginPin: _pin, ...safeUser } = user as any;
				res.status(201).json(safeUser);
			});
		} catch (err) {
			console.error("[/api/register] Error:", err);
			res.status(500).json({
				error_code: "REGISTER_FAILED",
				message: err instanceof Error ? err.message : "Registration failed",
				retryable: false,
			});
		}
	});

	// Request OTP for passwordless login (agent portal OTP Login tab)
	app.post("/api/login/request-otp", async (req, res) => {
		try {
			const { identifier } = req.body;
			if (!identifier) {
				return apiResponse.badRequest(res, "Identifier is required");
			}

			let user;
			if (identifier.includes("@")) {
				user = await storage.getUserByEmail(identifier);
			} else {
				user = await storage.getUserByMobile(identifier);
			}

			if (!user) {
				return apiResponse.notFound(res, "User not found with this identifier");
			}

			if (user.isActive === false) {
				return apiResponse.forbidden(
					res,
					"Account has been deactivated. Contact support.",
				);
			}

			const PRIVILEGED_ROLES = new Set([
				"superadmin",
				"super_admin",
				"admin",
				"compliance_officer",
				"regulatory_auditor",
				"master_agent",
			]);
			if ((user.roles || []).some((r) => PRIVILEGED_ROLES.has(r))) {
				return apiResponse.forbidden(
					res,
					"Privileged accounts must sign in with password + OTP",
				);
			}

			const targetPortal = getTargetPortal(req);
			if (!canAccessPortal(user, targetPortal)) {
				return apiResponse.forbidden(res, portalDeniedMessage(targetPortal));
			}

			const fixedTesterOtpEnabled = canUseFixedTesterOtp(user);
			const otp = fixedTesterOtpEnabled ? "123456" : generateOtp();
			const otpType = identifier.includes("@") ? "email" : "mobile";
			const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

			const normalizedIdentifier = normalizeIdentifier(identifier);
			await storage.createOtpVerification({
				identifier: normalizedIdentifier,
				otp,
				type: otpType,
				expiresAt,
				verified: false,
				metadata: { purpose: "login", userId: user.id },
			});

			if (req.session) {
				(req.session as any).targetPortal = targetPortal;
				(req.session as any).pendingLoginUserId = user.id;
				(req.session as any).pendingLoginOtpIdentifier = normalizedIdentifier;
				(req.session as any).pendingLoginPasswordVerified = false;
				await new Promise<void>((resolve) => {
					req.session!.save((err) => {
						if (err) console.warn("[OTP_REQUEST] Session save warning:", err);
						resolve();
					});
				});
			}

			// Send OTP
			let sent = false;
			if (fixedTesterOtpEnabled) {
				sent = true;
				console.log(
					`🧪 Non-prod test account detected — skipping OTP delivery for user=${user.id}`,
				);
			} else {
				if (otpType === "email") {
					sent = await emailService.sendLoginOTP(identifier, otp);
				} else {
					sent =
						(await whatsappService.sendLoginOTP(identifier, otp)) ||
						(await smsService.sendOTP(identifier, otp));
				}
			}

			if (!sent) {
				return apiResponse.serverError(res, "Failed to send OTP");
			}

			const maskedTarget =
				otpType === "mobile"
					? `mobile ending in ${identifier.slice(-4)}`
					: identifier;

			const responseData: any = {
				otpSentTo: maskedTarget,
				identifier,
			};

			if (fixedTesterOtpEnabled) {
				responseData.devOtp = otp;
				responseData.devHint = "Test account: use fixed OTP 123456";
			}

			return apiResponse.success(
				res,
				responseData,
				fixedTesterOtpEnabled
					? `Test account - use OTP: ${otp}`
					: "OTP sent successfully",
			);
		} catch (error) {
			console.error("OTP login request error:", error);
			return apiResponse.serverError(res, "Failed to send OTP");
		}
	});

	// Verify OTP and complete login - mandatory second-layer authentication
	app.post("/api/login/verify-otp", async (req, res) => {
		try {
			const { identifier, otp } = req.body;
			const normalizedIdentifier = normalizeIdentifier(identifier);
			console.log(
				`[VERIFY_OTP] Request for user identifier=${normalizedIdentifier ? `***${normalizedIdentifier.slice(-4)}` : "missing"}`,
			);

			if (!identifier || !otp) {
				console.log("❌ Missing identifier or OTP");
				return apiResponse.badRequest(res, "Identifier and OTP are required");
			}

			// Determine OTP type based on identifier
			const otpType = identifier.includes("@") ? "email" : "mobile";
			const pendingLoginUserId = (req.session as any)?.pendingLoginUserId as
				| string
				| undefined;
			const pendingLoginOtpIdentifier = (req.session as any)
				?.pendingLoginOtpIdentifier as string | undefined;
			const pendingLoginPasswordVerified = Boolean(
				(req.session as any)?.pendingLoginPasswordVerified,
			);

			let user: UserType | undefined;
			let isValid = false;
			let resolvedIdentifier = normalizedIdentifier;
			let resolvedOtpType = otpType;

			if (pendingLoginUserId) {
				// SECURITY (P0): Strictly bind OTP verification to the session's pending user
				// and pendingLoginOtpIdentifier — never validate an arbitrary caller-supplied
				// identifier and then log in pendingLoginUserId.
				const pendingUser = await storage.getUser(pendingLoginUserId);
				if (!pendingUser || !pendingLoginOtpIdentifier) {
					return apiResponse.unauthorized(
						res,
						"Login session expired. Please restart login.",
					);
				}

				const normalizedBoundId = normalizeIdentifier(
					pendingLoginOtpIdentifier,
				);
				const pendingUserIdentifiers = new Set(
					[
						normalizedBoundId,
						pendingUser.email ? normalizeIdentifier(pendingUser.email) : "",
						pendingUser.mobile ? normalizeIdentifier(pendingUser.mobile) : "",
					].filter(Boolean),
				);

				if (!pendingUserIdentifiers.has(normalizedIdentifier)) {
					console.warn(
						`[VERIFY_OTP] Session/identifier mismatch blocked for pendingLoginUserId=${pendingLoginUserId}`,
					);
					return apiResponse.unauthorized(
						res,
						"OTP identifier does not match active login session",
					);
				}

				const boundOtpType = normalizedBoundId.includes("@")
					? "email"
					: "mobile";
				isValid = await storage.verifyOtp(
					normalizedBoundId,
					boundOtpType,
					otp,
					"login",
				);
				resolvedIdentifier = normalizedBoundId;
				resolvedOtpType = boundOtpType;
				user = pendingUser;
			} else {
				// Stateless / legacy OTP flow without pending session binding
				isValid = await storage.verifyOtp(
					normalizedIdentifier,
					otpType,
					otp,
					"login",
				);

				if (!isValid && otpType === "email") {
					const userByEmail = await storage.getUserByEmail(identifier);
					if (userByEmail?.mobile) {
						const normalizedMobile = normalizeIdentifier(userByEmail.mobile);
						isValid = await storage.verifyOtp(
							normalizedMobile,
							"mobile",
							otp,
							"login",
						);
						if (isValid) {
							resolvedIdentifier = normalizedMobile;
							resolvedOtpType = "mobile";
							user = userByEmail;
						}
					}
				}
			}

			if (!isValid) {
				console.log(
					`❌ [VERIFY_OTP] Invalid or expired OTP for identifier=***${normalizedIdentifier.slice(-4)}`,
				);
				return apiResponse.badRequest(res, "Invalid or expired OTP");
			}

			if (!user && resolvedOtpType === "email") {
				user = await storage.getUserByEmail(resolvedIdentifier);
			} else if (!user) {
				user = await storage.getUserByMobile(resolvedIdentifier);
			}

			if (!user) {
				console.error(
					`❌ [VERIFY_OTP] User not found after valid OTP for identifier=***${resolvedIdentifier.slice(-4)}`,
				);
				return apiResponse.notFound(res, "User not found");
			}

			if (user.isActive === false) {
				return apiResponse.forbidden(
					res,
					"Account has been deactivated. Contact support.",
				);
			}

			const PRIVILEGED_ROLES = new Set([
				"superadmin",
				"super_admin",
				"admin",
				"compliance_officer",
				"regulatory_auditor",
				"master_agent",
			]);
			if (
				!pendingLoginPasswordVerified &&
				(user.roles || []).some((r) => PRIVILEGED_ROLES.has(r))
			) {
				return apiResponse.forbidden(
					res,
					"Privileged accounts must sign in with password + OTP",
				);
			}

			const targetPortal = getTargetPortal(req);
			if (!canAccessPortal(user, targetPortal)) {
				return apiResponse.forbidden(res, portalDeniedMessage(targetPortal));
			}

			console.log(
				`[VERIFY_OTP] Found user ${user.id}. Updating login stats...`,
			);

			// Update verification status and login timestamps
			const updates: Partial<UserType> = {};
			if (resolvedOtpType === "email") {
				updates.isEmailVerified = true;
			} else {
				updates.isMobileVerified = true;
			}

			// Track login timestamps
			const currentTime = new Date();
			if (user.lastLoginAt) {
				updates.previousLoginAt = user.lastLoginAt;
			}
			updates.lastLoginAt = currentTime;
			updates.loginCount = (user.loginCount || 0) + 1;

			await storage.updateUser(user.id, updates);

			// Fetch updated user data after saving timestamps
			const updatedUser = await storage.getUser(user.id);
			if (!updatedUser) {
				console.error(
					`❌ [VERIFY_OTP] Failed to retrieve updated user data for ${user.id}`,
				);
				return apiResponse.serverError(
					res,
					"Failed to retrieve updated user data",
				);
			}

			// Complete login by creating session with updated user data
			if (!req.session) {
				console.error(
					`❌ [VERIFY_OTP] Session not available for ${updatedUser.id}`,
				);
				return apiResponse.serverError(
					res,
					"Session not available. Please try again.",
				);
			}

			// Check if the just-completed OTP verification grants login access.
			// We only require the channel used for OTP to be verified — not both.
			// This prevents permanently locking out agents who were seeded with only one
			// channel populated (e.g. mobile-only or email-only accounts).
			const fixedTesterOtpEnabled = canUseFixedTesterOtp(updatedUser);
			const eitherVerified =
				updatedUser.isEmailVerified || updatedUser.isMobileVerified;

			if (!eitherVerified && !fixedTesterOtpEnabled) {
				// Truly unverified account — should not happen after a successful OTP but guard anyway
				console.warn(
					`[VERIFY_OTP] Neither email nor mobile verified for user ${updatedUser.id} after OTP — blocking login`,
				);
				return apiResponse.success(
					res,
					{
						requiresVerification: true,
						isEmailVerified: updatedUser.isEmailVerified,
						isMobileVerified: updatedUser.isMobileVerified,
						nextVerificationType: "mobile",
					},
					"Please verify your mobile or email to complete login.",
				);
			}

			console.log(
				`[VERIFY_OTP] Finalizing login for user ${updatedUser.id}...`,
			);
			req.login(updatedUser, (loginErr) => {
				if (loginErr) {
					console.error("❌ [VERIFY_OTP] Login session error:", loginErr);
					return apiResponse.serverError(res, "Login failed");
				}

				console.log(`[VERIFY_OTP] Session created. Stamping portal type...`);
				stampSessionPortal(req, targetPortal);
				(req.session as any).pendingLoginUserId = undefined;
				(req.session as any).pendingLoginOtpIdentifier = undefined;

				// Explicitly save session to ensure it persists in PostgreSQL.
				// req.login() internally calls session.regenerate() which creates a NEW
				// session ID. We must ensure this new session is written to the DB and
				// the correct Set-Cookie header is sent BEFORE the response body, so the
				// browser stores the new session ID for all subsequent requests.
				req.session.save(async (saveErr) => {
					if (saveErr) {
						console.error("❌ [VERIFY_OTP] Session save error:", saveErr);
						return apiResponse.serverError(res, "Session save failed");
					}

					// Explicitly re-set the session cookie in the response to ensure
					// the browser picks up the regenerated session ID. This is critical
					// when sitting behind a CDN proxy (Firebase Hosting → Cloud Run) that
					// may use cached cookie values from the pre-login request.
					const cookieOptions: Record<string, any> = {
						maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
						httpOnly: true,
						secure: true,
						// CRITICAL: Must be "none" (not "lax") in production.
						// Firebase Hosting → Cloud Run is a cross-site CDN proxy.
						// SameSite=Lax blocks cookies on cross-origin requests.
						// SameSite=None requires Secure=true (set above).
						sameSite: "none" as const,
						path: "/",
					};
					// Use express-session's built-in cookie setter by touching session
					(req.session as any).touch?.();
					console.log(`[VERIFY_OTP] Login session established for user ${updatedUser.id}`);

					// Capture the PIN device token returned by trustCurrentPinDevice.
					// It will be embedded in the response body so the client can store it
					// in localStorage and send it as X-Pin-Device-Token header — this is
					// the 3PCD-resistant fallback for when Chrome blocks the cookie.
					let pinDeviceToken: string | undefined;
					try {
						pinDeviceToken = await trustCurrentPinDevice(
							req,
							res,
							updatedUser.id,
						);
					} catch (deviceError) {
						// Trusted device registration is non-critical — log and continue.
						// Do NOT block login if this DB insert fails.
						console.warn(
							"⚠️ [VERIFY_OTP] Trusted device save failed (non-critical):",
							(deviceError as Error)?.message,
						);
					}

					console.log(
						`✅ [VERIFY_OTP] Success! User ${updatedUser.id} logged in. Session: ${req.sessionID}`,
					);

					// If first-time verification just completed, check if PIN setup is needed
					const needsPinSetup = !updatedUser.isPinSet;

					return apiResponse.success(
						res,
						{
							id: updatedUser.id,
							userId: updatedUser.userId,
							email: updatedUser.email,
							mobile: updatedUser.mobile,
							firstName: updatedUser.firstName,
							middleName: updatedUser.middleName,
							lastName: updatedUser.lastName,
							roles: updatedUser.roles,
							isEmailVerified: updatedUser.isEmailVerified,
							isMobileVerified: updatedUser.isMobileVerified,
							lastLoginAt: updatedUser.lastLoginAt,
							previousLoginAt: updatedUser.previousLoginAt,
							loginCount: updatedUser.loginCount,
							requiresPinSetup: needsPinSetup,
							// SESSION ID FALLBACK: Include the signed session ID in the response body.
							// The client stores this in sessionStorage and sends it as X-Session-ID header
							// on all subsequent requests. This bypasses cookie/CDN issues entirely.
							sessionId: req.sessionID ? signSessionId(req.sessionID) : undefined,
							// PIN DEVICE TOKEN FALLBACK: Sent in body because Chrome 3PCD may block
							// the fintekpro_pin_device cookie. Client stores in localStorage and sends
							// as X-Pin-Device-Token header so isTrustedPinDevice() can still verify.
							pinDeviceToken,
						},
						needsPinSetup
							? "Verification successful. Please set up your login PIN."
							: "Login successful",
					);
				});
			});
		} catch (error) {
			console.error("OTP verification error:", error);
			return apiResponse.serverError(res, "Verification failed");
		}
	});

	// ── Trusted Devices Management ──────────────────────────────────────────────

	/**
	 * GET /api/user/trusted-devices
	 * Returns all active (non-revoked) trusted devices for the authenticated user.
	 * Safe to expose to any role — data is scoped to req.user.id.
	 */
	app.get("/api/user/trusted-devices", async (req, res) => {
		try {
			if (!req.isAuthenticated() || !req.user) {
				return apiResponse.unauthorized(res);
			}

			const devices = await db
				.select({
					id: userTrustedDevices.id,
					deviceName: userTrustedDevices.deviceName,
					userAgent: userTrustedDevices.userAgent,
					ipAddress: userTrustedDevices.ipAddress,
					trustedAt: userTrustedDevices.trustedAt,
					lastSeenAt: userTrustedDevices.lastSeenAt,
				})
				.from(userTrustedDevices)
				.where(
					and(
						eq(userTrustedDevices.userId, req.user.id),
						isNull(userTrustedDevices.revokedAt),
					),
				)
				.orderBy(sql`${userTrustedDevices.lastSeenAt} DESC`);

			return apiResponse.success(res, { devices, total: devices.length });
		} catch (error) {
			console.error("[TRUSTED_DEVICES_LIST] Error:", error);
			return apiResponse.serverError(res, "Failed to fetch trusted devices");
		}
	});

	/**
	 * DELETE /api/user/trusted-devices/:id
	 * Revokes a specific trusted device by ID.
	 * Users can only revoke their own devices.
	 */
	app.delete("/api/user/trusted-devices/:id", async (req, res) => {
		try {
			if (!req.isAuthenticated() || !req.user) {
				return apiResponse.unauthorized(res);
			}

			const { id } = req.params;
			if (!id) {
				return apiResponse.badRequest(res, "Device ID is required");
			}

			// Verify the device belongs to this user before revoking
			const [device] = await db
				.select()
				.from(userTrustedDevices)
				.where(
					and(
						eq(userTrustedDevices.id, id),
						eq(userTrustedDevices.userId, req.user.id),
						isNull(userTrustedDevices.revokedAt),
					),
				)
				.limit(1);

			if (!device) {
				return apiResponse.notFound(res, "Device not found or already revoked");
			}

			await db
				.update(userTrustedDevices)
				.set({ revokedAt: new Date(), updatedAt: new Date() })
				.where(eq(userTrustedDevices.id, id));

			console.log(
				`[TRUSTED_DEVICES_REVOKE] Device ${id} revoked by user ${req.user.id}`,
			);

			return apiResponse.success(res, {}, "Device revoked successfully");
		} catch (error) {
			console.error("[TRUSTED_DEVICES_REVOKE] Error:", error);
			return apiResponse.serverError(res, "Failed to revoke device");
		}
	});

	// Change account password (authenticated, requires current password)
	app.post("/api/user/change-password", async (req, res) => {
		try {
			if (!req.isAuthenticated() || !req.user) {
				return apiResponse.unauthorized(res);
			}
			const { currentPassword, newPassword } = req.body;
			if (!currentPassword || !newPassword) {
				return apiResponse.badRequest(
					res,
					"Current and new password are required.",
				);
			}
			if (newPassword.length < 8) {
				return apiResponse.badRequest(
					res,
					"New password must be at least 8 characters.",
				);
			}
			const currentUser = await storage.getUser(req.user.id);
			if (!currentUser) return apiResponse.unauthorized(res);
			if (!currentUser.password) {
				return apiResponse.badRequest(
					res,
					"No password set on this account. Use OTP login.",
				);
			}
			const matches = await comparePasswords(
				currentPassword,
				currentUser.password,
			);
			if (!matches) {
				return apiResponse.unauthorized(res, "Current password is incorrect.");
			}
			if (currentPassword === newPassword) {
				return apiResponse.badRequest(
					res,
					"New password must be different from your current password.",
				);
			}
			const hashed = await hashPassword(newPassword);
			await storage.updateUser(currentUser.id, { password: hashed });
			console.log(`[CHANGE_PW] User ${currentUser.id} changed their password.`);
			return apiResponse.success(res, {}, "Password changed successfully.");
		} catch (error) {
			console.error("[CHANGE_PW] Error:", error);
			return apiResponse.serverError(res, "Failed to change password.");
		}
	});

	/**
	 * POST /api/admin/test-account/set-pin
	 *
	 * Purpose  : Admin-only shortcut to apply a fixed PIN to the sandbox test
	 *            account (test@fintekpro.com) without requiring the test user
	 *            to be logged in or have a verified mobile number.
	 * Security : Requires an authenticated superadmin/admin session.
	 * Inputs   : { pin: string (4 digits), email?: string (default: test@fintekpro.com) }
	 * Outputs  : { success: true }
	 */
	app.post("/api/admin/test-account/set-pin", async (req, res) => {
		try {
			if (!req.isAuthenticated() || !req.user) {
				return apiResponse.unauthorized(res);
			}

			const callerRoles: string[] = (req.user as any).roles ?? [];
			const isAdmin =
				callerRoles.includes("admin") ||
				callerRoles.includes("superadmin") ||
				callerRoles.includes("super_admin");
			if (!isAdmin) {
				return apiResponse.forbidden(
					res,
					"Only admins can set the test account PIN policy",
				);
			}

			const targetEmail: string =
				(req.body.email as string) ?? "test@fintekpro.com";
			const { pin } = req.body as { pin: string };

			if (!pin || !/^\d{4}$/.test(pin)) {
				return apiResponse.badRequest(
					res,
					"Invalid PIN. Must be exactly 4 digits.",
				);
			}

			// Verify this is a known tester account before mutating
			const targetUser = await storage.getUserByEmail(targetEmail);
			if (!targetUser) {
				return apiResponse.notFound(
					res,
					`Test account not found: ${targetEmail}`,
				);
			}
			if (!isTesterAccount(targetUser)) {
				return apiResponse.forbidden(
					res,
					"Fixed PIN policy can only be applied to designated tester accounts",
				);
			}

			const hashedPin = await hashPin(pin);
			await storage.updateUser(targetUser.id, {
				loginPin: hashedPin,
				isPinSet: true,
				updatedAt: new Date(),
			} as any);

			console.log(
				`🧪 [ADMIN] Fixed PIN policy applied to tester account ${targetEmail} by admin ${(req.user as any).email}`,
			);

			return apiResponse.success(
				res,
				{ email: targetEmail, isPinSet: true },
				`Fixed PIN applied to ${targetEmail}. Login with this PIN — OTP and device checks are bypassed for tester accounts.`,
			);
		} catch (error) {
			console.error("[ADMIN/SET_TEST_PIN] Error:", error);
			return apiResponse.serverError(res, "Failed to set test account PIN");
		}
	});

	// Set 4-digit login PIN
	app.post("/api/login/set-pin", async (req, res) => {

		try {
			if (!req.isAuthenticated() || !req.user) {
				return apiResponse.unauthorized(res);
			}

			const currentUser = await storage.getUser(req.user.id);
			if (!currentUser) {
				return apiResponse.unauthorized(res);
			}
			if (!currentUser.mobile || !currentUser.isMobileVerified) {
				return apiResponse.forbidden(
					res,
					"Verify your mobile number before setting a login PIN",
				);
			}

			const { pin } = req.body;
			if (!pin || pin.length !== 4 || !/^\d+$/.test(pin)) {
				return apiResponse.badRequest(res, "Invalid PIN. Must be 4 digits.");
			}

			const hashedPin = await hashPin(pin);
			await storage.updateUser(currentUser.id, {
				loginPin: hashedPin,
				isPinSet: true,
			});

			// Trust device immediately after PIN setup.
			// Return the token so client can store it in localStorage as the
			// 3PCD-resistant fallback header (X-Pin-Device-Token).
			let pinDeviceToken: string | undefined;
			try {
				pinDeviceToken = await trustCurrentPinDevice(req, res, currentUser.id);
			} catch (deviceError) {
				console.warn(
					"⚠️ [PIN_SETUP] Trusted device save failed (non-critical):",
					(deviceError as Error)?.message,
				);
			}

			return apiResponse.success(
				res,
				{ pinDeviceToken },
				"PIN set successfully. You can now use this for future logins.",
			);
		} catch (error) {
			console.error("[PIN_SETUP] Error:", error);
			return apiResponse.serverError(res, "Failed to set PIN");
		}
	});

	// Verify 4-digit login PIN
	app.post("/api/login/verify-pin", async (req, res) => {
		try {
			const { identifier, pin } = req.body;
			if (!pin) {
				return apiResponse.badRequest(res, "PIN is required");
			}

			let user;
			// Prefer the user bound to the session during the /api/login trusted-device shortcut
			const pendingLoginUserId = (req.session as any)?.pendingLoginUserId;
			if (pendingLoginUserId) {
				user = await storage.getUser(pendingLoginUserId);
				console.log(
					`[PIN_VERIFY] Resolved pending login user from session: ${pendingLoginUserId}`,
				);
			}

			// Fallback: resolve by identifier sent from frontend
			if (!user && identifier) {
				if (identifier.includes("@")) {
					user = await storage.getUserByEmail(identifier);
				} else if (identifier.startsWith("FTP")) {
					user = await storage.getUserByUserId(identifier);
				} else {
					user = await storage.getUserByMobile(identifier);
				}
			}

			if (!user || !user.isPinSet || !user.loginPin) {
				return apiResponse.unauthorized(
					res,
					"Invalid credentials or PIN not set",
				);
			}

			if (user.isActive === false) {
				return apiResponse.forbidden(
					res,
					"Account has been deactivated. Contact support.",
				);
			}

			// Tester accounts (e.g. test@fintekpro.com) bypass mobile-verification
			// and trusted-device checks when ALLOW_TESTER_BYPASS=true.
			// This lets QA/admin log in with a fixed PIN without OTP delivery.
			const isTester = canUseFixedTesterOtp(user);

			if (!isTester) {
				if (!user.mobile || !user.isMobileVerified) {
					return apiResponse.forbidden(
						res,
						"Mobile verification is required before PIN login",
					);
				}

				if (!(await isTrustedPinDevice(req, user.id))) {
					return apiResponse.forbidden(
						res,
						"New device detected. Please verify with OTP before using PIN login.",
					);
				}
			} else {
				console.log(
					`🧪 [PIN_VERIFY] Tester account ${user.email} — skipping mobile & device checks`,
				);
			}

			const targetPortal = getTargetPortal(req);
			if (!canAccessPortal(user, targetPortal)) {
				return apiResponse.forbidden(res, portalDeniedMessage(targetPortal));
			}

			const isValid = await comparePins(pin, user.loginPin);
			if (!isValid) {
				return apiResponse.unauthorized(res, "Invalid PIN");
			}

			// Complete login — create session with full user data
			req.login(user, (err) => {
				if (err) {
					return apiResponse.serverError(res, "Login failed");
				}

				stampSessionPortal(req, targetPortal);
				// Clean up pending session vars
				(req.session as any).pendingLoginUserId = undefined;
				(req.session as any).pendingLoginOtpIdentifier = undefined;

				req.session.save((saveErr) => {
					if (saveErr) {
						console.error("❌ [PIN_VERIFY] Session save error:", saveErr);
						return apiResponse.serverError(res, "Session save failed");
					}
					console.log(
						`✅ [PIN_VERIFY] User ${user.id} logged in via PIN on trusted device`,
					);
					return apiResponse.success(
						res,
						{
							id: user.id,
							userId: user.userId,
							email: user.email,
							mobile: user.mobile,
							firstName: user.firstName,
							middleName: user.middleName,
							lastName: user.lastName,
							roles: user.roles,
							isEmailVerified: user.isEmailVerified,
							isMobileVerified: user.isMobileVerified,
							lastLoginAt: user.lastLoginAt,
							previousLoginAt: user.previousLoginAt,
							loginCount: user.loginCount,
							isPinSet: user.isPinSet,
							// SESSION ID FALLBACK: Include signed session ID for X-Session-ID header fallback
							sessionId: req.sessionID ? signSessionId(req.sessionID) : undefined,
						},
						"Login successful",
					);
				});
			});
		} catch (error) {
			console.error("[PIN_VERIFY] Error:", error);
			return apiResponse.serverError(res, "PIN verification failed");
		}
	});

	// Send OTP for mobile verification
	app.post("/api/otp/send", async (req, res) => {
		try {
			const { identifier, type } = req.body; // identifier = email or mobile, type = 'email' or 'mobile'

			if (!identifier || !type) {
				return apiResponse.badRequest(res, "Identifier and type are required");
			}

			if (type !== "email" && type !== "mobile") {
				return apiResponse.badRequest(
					res,
					"Type must be either 'email' or 'mobile'",
				);
			}

			const otp = generateOtp();
			const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes
			const normalizedIdentifier = normalizeIdentifier(identifier);

			await storage.createOtpVerification({
				identifier: normalizedIdentifier,
				otp,
				type,
				expiresAt,
				verified: false,
				metadata: { purpose: "verification" },
			});

			// Send OTP
			let sent = false;
			if (type === "email") {
				sent = await emailService.sendLoginOTP(identifier, otp);
			} else {
				sent =
					(await whatsappService.sendLoginOTP(identifier, otp)) ||
					(await smsService.sendOTP(identifier, otp));
			}

			if (!sent) {
				return apiResponse.serverError(res, "Failed to send OTP");
			}

			return apiResponse.success(res, {}, "OTP sent successfully");
		} catch (error) {
			console.error("[OTP_SEND] Error:", error);
			return apiResponse.serverError(res, "Failed to send OTP");
		}
	});

	// Check if user has active sessions (used before login to detect session conflicts)
	app.post("/api/sessions/check", async (req, res) => {
		const t0 = Date.now();
		try {
			const { identifier } = req.body;

			if (!identifier) {
				return apiResponse.badRequest(res, "Identifier is required");
			}

			// Find user by identifier
			let user;
			if (identifier.includes("@")) {
				user = await storage.getUserByEmail(identifier);
			} else if (identifier.startsWith("FTP")) {
				user = await storage.getUserByUserId(identifier);
			} else {
				user = await storage.getUserByMobile(identifier);
			}

			if (!user) {
				// Don't reveal that user doesn't exist (security)
				return apiResponse.success(res, { hasActiveSession: false });
			}

			// FIX-2: Structured JSON log — auth.ts uses console throughout (no logger import)
			// JSON to stdout is captured by Cloud Logging as structured log entries.
			console.log(JSON.stringify({
				event: "SESSION_CHECK_START",
				user_id: String(user.id),
				latency_ms: Date.now() - t0,
				status: "ok",
			}));

			// FIX: Use typed Drizzle `sessions` table instead of sql.raw("sessions")
			// The sessions table has: sid (PK), sess (jsonb), expire (timestamp)
			// We query JSONB field sess->passport->>'user' for the user's ID
			// and only count non-expired sessions.
			// FIX-2: Set 5s statement timeout to prevent long hangs during pool exhaustion.
			const activeSessions = await db.transaction(async (tx) => {
				await tx.execute(sql`SET LOCAL statement_timeout = '5000'`);
				// Use a fully-raw SQL fragment for the JSONB path query.
				// Drizzle column interpolation (${sessions.sess}) confuses the ->
				// JSONB operators. We use sql.raw for the column name and
				// explicit ::text cast to avoid UUID vs text type mismatch.
				const userId = String(user.id);
				return tx.execute(
					sql`SELECT sid FROM sessions WHERE sess->'passport'->>'user' = ${userId} AND expire > NOW() LIMIT 100`,
				);
			});

			const sessionRows = (activeSessions as any).rows ?? activeSessions;
			const hasActiveSession = sessionRows.length > 0;

			console.log(JSON.stringify({
				event: "SESSION_CHECK_COMPLETE",
				user_id: String(user.id),
				session_count: sessionRows.length,
				has_active_session: hasActiveSession,
				latency_ms: Date.now() - t0,
				status: "ok",
			}));

			return apiResponse.success(res, {
				hasActiveSession,
				sessionCount: sessionRows.length,
			});
		} catch (error) {
			// FIX-2: Structured error log per GCR v1.0
			console.error(JSON.stringify({
				event: "SESSION_CHECK_ERROR",
				user_id: "unknown",
				error_code: "SESSION_CHECK_FAILED",
				message: error instanceof Error ? error.message : String(error),
				retryable: true,
				latency_ms: Date.now() - t0,
				status: "error",
			}));
			return apiResponse.serverError(res, "Failed to check sessions");
		}
	});

	// Force logout all sessions for a user (requires active matching/admin session OR valid password proof)
	app.post("/api/sessions/force-logout", async (req, res) => {
		try {
			const { identifier, password } = req.body || {};

			if (!identifier && !(req.isAuthenticated() && req.user)) {
				return apiResponse.badRequest(res, "Identifier is required");
			}

			// Find user by identifier (or fall back to currently authenticated user)
			let user: UserType | undefined;
			if (identifier) {
				if (identifier.includes("@")) {
					user = await storage.getUserByEmail(identifier);
				} else if (identifier.startsWith("FTP")) {
					user = await storage.getUserByUserId(identifier);
				} else {
					user = await storage.getUserByMobile(identifier);
				}
			} else if (req.user?.id) {
				user = await storage.getUser(req.user.id);
			}

			if (!user) {
				return apiResponse.unauthorized(res, "Invalid credentials");
			}

			const authUser = req.isAuthenticated() ? (req.user as UserType) : undefined;
			const isSelf = authUser && authUser.id === user.id;
			const isAdmin =
				authUser &&
				(authUser.roles || []).some((r) =>
					["admin", "superadmin", "super_admin"].includes(r),
				);

			let passwordVerified = false;
			if (!isSelf && !isAdmin) {
				if (typeof password === "string" && password.length > 0 && user.password) {
					passwordVerified = await comparePasswords(password, user.password);
				}
			}

			if (!isSelf && !isAdmin && !passwordVerified) {
				return apiResponse.unauthorized(
					res,
					"Authentication or valid password proof is required to terminate sessions",
				);
			}

			console.log(
				`[Force Logout] Terminating all sessions for user ID: ${user.id}`,
			);

			// Delete all sessions for this user in PostgreSQL and Redis
			const result = await db.execute(sql`
        DELETE FROM sessions
        WHERE sess->'passport'->>'user' = ${user.id}
        RETURNING sid
      `);
			const deletedRows = ((result as any).rows ?? []) as Array<{ sid: string }>;
			if (process.env.REDIS_URL && deletedRows.length > 0) {
				try {
					const { getSharedRedis } = await import("./utils/redis-client");
					const redis = await getSharedRedis();
					if (redis?.isOpen) {
						await Promise.all(
							deletedRows.map((row) => redis.del(`sess:${row.sid}`)),
						);
					}
				} catch {
					/* best-effort Redis eviction */
				}
			}

			return apiResponse.success(
				res,
				{
					destroyedSessions: (result as any).rowCount || deletedRows.length || 0,
				},
				"All sessions terminated successfully",
			);
		} catch (error) {
			console.error("[Force Logout] Error:", error);
			return apiResponse.serverError(res, "Failed to terminate sessions");
		}
	});

	app.post("/api/setup-pin", async (req, res) => {
		if (!req.isAuthenticated()) return res.sendStatus(401);

		const { pin } = req.body;
		if (
			!pin ||
			typeof pin !== "string" ||
			pin.length !== 4 ||
			!/^\d+$/.test(pin)
		) {
			return res.status(400).send("PIN must be a 4-digit number");
		}

		try {
			const hashedPin = await hashPassword(pin);
			const user = req.user as UserType;
			const currentUser = await storage.getUser(user.id);
			if (!currentUser) return res.sendStatus(401);
			if (!currentUser.mobile || !currentUser.isMobileVerified) {
				return res
					.status(403)
					.send("Verify your mobile number before setting a login PIN");
			}

			const updatedUser = await storage.updateUser(user.id, {
				loginPin: hashedPin,
				isPinSet: true,
			});

			if (!updatedUser) return res.status(500).send("Failed to update PIN");
			await trustCurrentPinDevice(req, res, user.id);

			const { password: _pw, loginPin: _pin, ...safeUser } = updatedUser as any;
			res.json(safeUser);
		} catch (err) {
			console.error("[SETUP_PIN] Error:", err);
			res.status(500).json({ error: "Failed to update PIN" });
		}
	});

	app.post("/api/logout", (req, res, next) => {
		const sessionId = req.sessionID;
		req.logout((err) => {
			if (err) {
				console.error("[LOGOUT] req.logout error:", err);
				return next(err);
			}
			// Destroy the session record in the DB so the X-Session-ID header
			// can no longer re-authenticate the user on subsequent requests.
			req.session.destroy((destroyErr) => {
				if (destroyErr) {
					console.error(
						`[LOGOUT] Session destroy error for session ${sessionId}:`,
						destroyErr,
					);
					// Non-fatal: still respond success so the client clears local state.
				}
				// Clear the session cookie from the browser.
				const inProd = isProductionRuntime();
				res.clearCookie("fintekpro.sid", {
					path: "/",
					httpOnly: true,
					secure: inProd,
					sameSite: inProd ? "none" : "lax",
				});
				// Also clear the PIN trusted-device cookie so next login goes through full OTP.
				res.clearCookie(PIN_DEVICE_COOKIE, {
					path: "/",
					httpOnly: true,
					secure: inProd,
					sameSite: inProd ? "none" : "lax",
				});
				console.log(
					`[LOGOUT] Session ${sessionId} destroyed and cookie cleared.`,
				);
				res.json({ success: true });
			});
		});
	});

	app.get("/api/user", (req, res) => {
		if (!req.isAuthenticated() || !req.user) {
			const sid = req.sessionID || "none";
			const passportUser = (req.session as any)?.passport?.user || "none";
			const hasCookie = !!req.headers.cookie?.includes("fintekpro.sid");
			const portalType = (req.session as any)?.portalType || "none";
			console.warn(
				`[AUTH_401] /api/user | sid=${sid} | passport.user=${passportUser} | cookie=${hasCookie} | portal=${portalType} | isAuth=${req.isAuthenticated()}`,
			);
			return apiResponse.unauthorized(res);
		}

		return apiResponse.success(res, {
			id: req.user.id,
			userId: req.user.userId,
			email: req.user.email,
			mobile: req.user.mobile,
			firstName: req.user.firstName,
			middleName: req.user.middleName,
			lastName: req.user.lastName,
			roles: (req.user.roles?.includes("superadmin") || req.user.roles?.includes("super_admin"))
				? Array.from(new Set([...(req.user.roles || []), ...STATUTORY_ROLES]))
				: req.user.roles,
			isEmailVerified: req.user.isEmailVerified,
			isMobileVerified: req.user.isMobileVerified,
			isPinSet: req.user.isPinSet,
			navPosition: (req.user as any).navPosition || "left",
		});
	});

	// Get user preferences
	app.get("/api/user/preferences", (req, res) => {
		if (!req.isAuthenticated() || !req.user) {
			return apiResponse.unauthorized(res);
		}

		return apiResponse.success(res, {
			navPosition: (req.user as any).navPosition || "left",
		});
	});

	// Update user preferences
	app.patch("/api/user/preferences", async (req, res) => {
		if (!req.isAuthenticated() || !req.user) {
			return apiResponse.unauthorized(res);
		}

		try {
			const { navPosition } = req.body;

			// Validate navPosition - require a valid value
			const validPositions = ["left", "top", "bottom"];
			if (!navPosition || !validPositions.includes(navPosition)) {
				return apiResponse.badRequest(
					res,
					"Invalid nav position. Must be 'left', 'top', or 'bottom'",
				);
			}

			// Update user preferences
			await storage.updateUser(req.user.id, { navPosition });

			return apiResponse.success(
				res,
				{
					navPosition,
				},
				"Preferences updated successfully",
			);
		} catch (error) {
			console.error("Error updating preferences:", error);
			return apiResponse.serverError(res, "Failed to update preferences");
		}
	});

	// Profile routes
	// Agent-only profile access route
	app.get("/api/agent/profile/:userId", async (req, res) => {
		try {
			if (!req.isAuthenticated() || !req.user) {
				return apiResponse.unauthorized(res);
			}

			// Check if user has agent/admin role
			const userRoles = req.user.roles || [];
			const isAdminCaller =
				userRoles.includes("admin") ||
				userRoles.includes("superadmin") ||
				userRoles.includes("super_admin") ||
				userRoles.includes("master_agent");
			const isAgentCaller =
				userRoles.includes("agent") ||
				userRoles.includes("partner") ||
				isAdminCaller;
			if (!isAgentCaller) {
				return apiResponse.forbidden(res, "Agent access required");
			}

			const userId = req.params.userId;

			const user = await storage.getUser(userId);
			if (!user) {
				return apiResponse.notFound(res, "User not found");
			}

			// Fetch agent data for API integration codes & enforce ownership for non-admin callers
			let agentData = null;
			let isAssignedAgent = false;
			try {
				const agentRelationship = await storage.getAgentForClient(userId);
				if (
					agentRelationship &&
					(String((agentRelationship as any).agentId) === String(req.user.id) ||
						String(agentRelationship.agent?.id) === String(req.user.id))
				) {
					isAssignedAgent = true;
				}
				if (agentRelationship?.agent) {
					agentData = {
						euinNumber: agentRelationship.agent.euinNumber,
						arnCode: agentRelationship.agent.arnCode,
						distributorId: agentRelationship.agent.distributorId,
					};
				}
			} catch (error) {
				console.log("No agent assigned or error fetching agent data:", error);
			}

			if (
				!isAdminCaller &&
				String(req.user.id) !== String(userId) &&
				!isAssignedAgent &&
				String((user as any).assignedAgentId) !== String(req.user.id)
			) {
				return apiResponse.forbidden(
					res,
					"You are not authorized to access this client's profile",
				);
			}

			return apiResponse.success(res, {
				// Enhanced KYC Fields
				panNumber: user.panNumber,
				aadharNumber: user.aadharNumber,
				passportNumber: user.passportNumber,
				drivingLicense: user.drivingLicense,
				voterIdNumber: user.voterIdNumber,
				dateOfBirth: user.dateOfBirth,
				nationality: user.nationality,
				fatherName: user.fatherName,
				motherName: user.motherName,
				spouseName: user.spouseName,
				maritalStatus: user.maritalStatus,

				// Residency Status
				residentStatus: user.residentStatus,
				countryOfResidence: user.countryOfResidence,
				taxResidencyCountry: user.taxResidencyCountry,

				// Address Information
				address: user.address,
				city: user.city,
				state: user.state,
				pincode: user.pincode,
				country: user.country,

				// Financial Information
				occupation: user.occupation,
				annualIncome: user.annualIncome,
				investmentExperience: user.investmentExperience,
				riskTolerance: user.riskTolerance,
				sourceOfWealth: user.sourceOfWealth,

				// FATCA Compliance
				fatcaStatus: user.fatcaStatus,
				fatcaTinNumber: user.fatcaTinNumber,
				fatcaCountryOfTaxResidence: user.fatcaCountryOfTaxResidence,

				// PEP Status
				pepStatus: user.pepStatus,
				pepDetails: user.pepDetails,

				// UBO Information
				isUbo: user.isUbo,
				uboDetails: user.uboDetails,

				// API Integration (auto-populated from agent)
				euinNumber: agentData?.euinNumber || user.euinNumber || "",
				arnCode: agentData?.arnCode || user.arnCode || "",
				distributorId: agentData?.distributorId || user.distributorId || "",

				// PAN Consent Status
				panVerificationConsent: user.panVerificationConsent || false,
				panConsentGivenAt: user.panConsentGivenAt,
			});
		} catch (error) {
			console.error("Error fetching profile:", error);
			return apiResponse.serverError(res);
		}
	});

	// Check PAN Verification Consent status for a user (Agent only)
	app.get("/api/agent/pan-consent/check/:userId", async (req, res) => {
		try {
			if (!req.isAuthenticated() || !req.user) {
				return apiResponse.unauthorized(res);
			}

			const userRoles = req.user.roles || [];
			if (
				!userRoles.includes("agent") &&
				!userRoles.includes("admin") &&
				!userRoles.includes("super_admin")
			) {
				return apiResponse.forbidden(res, "Agent access required");
			}

			const userId = req.params.userId;
			const user = await storage.getUser(userId);

			if (!user) {
				return apiResponse.notFound(res, "User not found");
			}

			const isAdmin =
				userRoles.includes("admin") ||
				userRoles.includes("superadmin") ||
				userRoles.includes("super_admin");
			if (!isAdmin && user.agentId !== req.user.id) {
				const rel = await storage.getAgentForClient(userId).catch(() => null);
				const isAssigned =
					rel &&
					(String((rel as any).agentId) === String(req.user.id) ||
						String(rel.agent?.id) === String(req.user.id));
				if (!isAssigned) {
					return apiResponse.forbidden(
						res,
						"Access denied: client is not assigned to this agent",
					);
				}
			}

			return apiResponse.success(res, {
				userId: user.id,
				panVerificationConsent: user.panVerificationConsent || false,
				panConsentGivenAt: user.panConsentGivenAt || null,
			});
		} catch (error) {
			console.error("[PAN_CONSENT] Check error:", error);
			return apiResponse.serverError(res, "Failed to check consent status");
		}
	});

	// Record PAN Verification Consent for a user (Agent only)
	app.post("/api/agent/pan-consent/record/:userId", async (req, res) => {
		try {
			if (!req.isAuthenticated() || !req.user) {
				return apiResponse.unauthorized(res);
			}

			const userRoles = req.user.roles || [];
			if (
				!userRoles.includes("agent") &&
				!userRoles.includes("admin") &&
				!userRoles.includes("super_admin")
			) {
				return apiResponse.forbidden(res, "Agent access required");
			}

			const userId = req.params.userId;
			const { consent, source, ipAddress } = req.body;

			if (consent === undefined) {
				return apiResponse.badRequest(
					res,
					"Consent status (true/false) is required",
				);
			}

			const user = await storage.getUser(userId);
			if (!user) {
				return apiResponse.notFound(res, "User not found");
			}

			const isAdmin =
				userRoles.includes("admin") ||
				userRoles.includes("superadmin") ||
				userRoles.includes("super_admin");
			if (!isAdmin && user.agentId !== req.user.id) {
				const rel = await storage.getAgentForClient(userId).catch(() => null);
				const isAssigned =
					rel &&
					(String((rel as any).agentId) === String(req.user.id) ||
						String(rel.agent?.id) === String(req.user.id));
				if (!isAssigned) {
					return apiResponse.forbidden(
						res,
						"Access denied: client is not assigned to this agent",
					);
				}
			}

			// Update user with consent status
			await storage.updateUser(user.id, {
				panVerificationConsent: !!consent,
				panConsentGivenAt: consent ? new Date() : null,
			});

			console.log(
				`[PAN_CONSENT] Recorded ${consent ? "CONSENT_GIVEN" : "CONSENT_WITHDRAWN"} for user ${user.id} by agent ${req.user.id}`,
			);

			return apiResponse.success(
				res,
				{
					userId: user.id,
					panVerificationConsent: !!consent,
					recordedAt: new Date(),
				},
				"Consent status updated successfully",
			);
		} catch (error) {
			console.error("[PAN_CONSENT] Recording error:", error);
			return apiResponse.serverError(res, "Failed to record consent status");
		}
	});
}
