import twilio from "twilio";

let cachedClient: any = null;
let cachedPhoneNumber: string | null = null;

function getCredentialsFromEnv() {
	const accountSid = process.env.TWILIO_ACCOUNT_SID;
	const authToken = process.env.TWILIO_AUTH_TOKEN;
	const phoneNumber = process.env.TWILIO_PHONE_NUMBER;

	if (!accountSid || !authToken) return null;

	return {
		accountSid,
		apiKey: accountSid,
		apiKeySecret: authToken,
		phoneNumber: phoneNumber || "",
	};
}

async function getCredentials() {
	const env = getCredentialsFromEnv();
	if (env) return env;

	throw new Error(
		"Twilio not configured: set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN (via environment or GCP Secret Manager)",
	);
}

export async function getTwilioClient() {
	if (cachedClient) return cachedClient;

	const { accountSid, apiKey, apiKeySecret } = await getCredentials();

	if (apiKey && apiKey !== accountSid && apiKeySecret) {
		cachedClient = twilio(apiKey, apiKeySecret, { accountSid });
	} else {
		cachedClient = twilio(accountSid, apiKeySecret);
	}

	console.log("✅ Twilio client initialized via environment credentials");
	return cachedClient;
}

export async function getTwilioFromPhoneNumber() {
	if (cachedPhoneNumber) return cachedPhoneNumber;
	const { phoneNumber } = await getCredentials();
	cachedPhoneNumber = phoneNumber;
	return phoneNumber;
}

export async function isTwilioConfigured(): Promise<boolean> {
	try {
		await getCredentials();
		return true;
	} catch {
		return false;
	}
}
