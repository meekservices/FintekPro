/* eslint-disable no-console */
/**
 * MCA (Ministry of Corporate Affairs) Service
 * Fallback data source for official company filings
 *
 * Uses Sandbox.co.in API to access MCA data:
 * - Company Master Data (CIN lookup)
 * - Director Master Data (DIN lookup)
 * - Official filings and compliance status
 *
 * Data is sourced directly from MCA21 portal via Sandbox API
 */

import axios, { type AxiosInstance } from "axios";

import {
	getSandboxBaseUrl,
	getSandboxApiKey,
	getSandboxApiSecret,
	getSandboxAccessToken,
} from "../utils/sandbox-config";

export interface MCAShareholding {
	financialYear: string;
	promoterHolding?: number;
	publicHolding?: number;
	institutionalHolding?: number;
	foreignHolding?: number;
}

export interface MCACompanyMasterData {
	cin: string;
	companyName: string;
	companyStatus: string;
	companyCategory: string;
	companySubcategory: string;
	classOfCompany: string;
	dateOfIncorporation: string;
	rocCode: string;
	registeredAddress: string;
	emailId?: string;
	authorizedCapital: number;
	paidUpCapital: number;
	whetherListedOrNot: string;
	suspendedAtStockExchange: string;
	dateOfLastAgm?: string;
	dateOfBalanceSheet?: string;
	activeCompliance: string;
	rdRegion?: string;
	directors: MCADirector[];
	charges: MCACharge[];
	balanceSheets: MCABalanceSheet[];
	annualReturns: MCAAnnualReturn[];
	shareholding?: MCAShareholding[];
}

export interface MCADirector {
	din: string;
	name: string;
	designation: string;
	beginDate: string;
	endDate?: string;
}

export interface MCACharge {
	dateOfCreation: string;
	dateOfModification?: string;
	chargeAmount: number;
	status: string;
}

export interface MCABalanceSheet {
	filingDate: string;
	financialYear: string;
	srn?: string;
}

export interface MCAAnnualReturn {
	filingDate: string;
	financialYear: string;
	srn?: string;
}

export interface MCASearchResult {
	cin: string;
	name: string;
	status: string;
	category: string;
	authorizedCapital: number;
	paidUpCapital: number;
	dateOfIncorporation: string;
}

export interface MCAApiError {
	code: number;
	message: string;
	troubleshooting: string;
	isRetryable: boolean;
}

export interface MCAFetchResult {
	success: boolean;
	data?: MCACompanyMasterData;
	error?: MCAApiError;
}

/**
 * Purpose: Validate whether a string matches a 21-character Indian corporate CIN or 4–5 digit LLPIN.
 * Inputs: raw - candidate CIN or LLPIN string (nullable).
 * Outputs: true if valid CIN or LLPIN format, false otherwise.
 * Edge cases: Trims whitespace and normalizes case before matching.
 */
export function isValidCinOrLlpin(raw?: string | null): boolean {
	if (!raw) return false;
	const trimmed = raw.trim().toUpperCase();
	const isCorporateCin =
		/^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/.test(trimmed) ||
		(trimmed.length === 21 && /^[A-Z0-9]{21}$/.test(trimmed));
	const isLlpin = /^[A-Z]{3}-\d{4,5}$/.test(trimmed);
	return isCorporateCin || isLlpin;
}

class MCAService {
	private client: AxiosInstance;
	private accessToken: string | null = null;
	private tokenExpiry: Date | null = null;

	constructor() {
		this.client = axios.create({
			baseURL: getSandboxBaseUrl(),
			timeout: 30000,
			headers: {
				"Content-Type": "application/json",
			},
		});
	}

	/**
	 * Get or refresh access token for Sandbox API
	 * Uses x-api-key and x-api-secret headers for authentication
	 */
	private async getAccessToken(): Promise<string> {
		return getSandboxAccessToken();
	}

	/**
	 * Purpose: Fetch company master data by CIN or LLPIN using Sandbox.co.in active endpoint.
	 * Inputs: cin - 21-character corporate CIN or LLPIN (e.g. AAA-1234 / AAA-12345).
	 * Outputs: Transformed MCACompanyMasterData or null if invalid, missing, or request fails.
	 * Edge cases: Uses raw JWT Authorization header (no Bearer prefix); returns null directly on 404.
	 */
	async getCompanyByCIN(cin: string): Promise<MCACompanyMasterData | null> {
		if (!isValidCinOrLlpin(cin)) {
			console.log("[MCA] Invalid CIN/LLPIN format:", cin);
			return null;
		}
		const normalizedCin = cin.trim().toUpperCase();

		try {
			const token = await this.getAccessToken();
			const apiKey = getSandboxApiKey();
			const baseUrl = getSandboxBaseUrl();

			console.log(`[MCA] Fetching company data for CIN: ${normalizedCin}`);

			const response = await axios.post(
				`${baseUrl}/kyc/mca/company/master-data`,
				{ cin: normalizedCin },
				{
					headers: {
						Authorization: token,
						"x-api-key": apiKey,
						"x-api-version": "1.0.0",
						"Content-Type": "application/json",
					},
					timeout: 25000,
				},
			);

			if (response.data?.code === 200 && response.data?.data) {
				const payloadData = response.data.data;
				const nestedMaster =
					payloadData?.company_master_data ||
					payloadData?.llp_master_data ||
					payloadData?.master_data ||
					payloadData;
				return this.transformMCAResponse(nestedMaster, payloadData);
			}

			console.log(`[MCA] Company master data not found for CIN: ${normalizedCin}`);
			return null;
		} catch (error: any) {
			if (
				error.response?.status === 404 ||
				error.response?.data?.code === 404
			) {
				console.log(`[MCA] Company master data not found for CIN: ${normalizedCin}`);
				return null;
			}
			console.error(
				"[MCA] Error fetching company:",
				error.response?.data || error.message,
			);
			return null;
		}
	}

	/**
	 * Purpose: Fetch company master data by CIN or LLPIN with structured error metadata for UI display.
	 * Inputs: cin - 21-character corporate CIN or LLPIN (e.g. AAA-1234 / AAA-12345).
	 * Outputs: MCAFetchResult with transformed data or MCAApiError details.
	 * Edge cases: Calls active POST /kyc/mca/company/master-data with raw JWT Authorization header.
	 */
	async getCompanyByCINWithDetails(cin: string): Promise<MCAFetchResult> {
		if (!isValidCinOrLlpin(cin)) {
			return {
				success: false,
				error: {
					code: 400,
					message: "Invalid CIN/LLPIN format",
					troubleshooting:
						"Provide a 21-character corporate CIN (e.g. U12345AB1234ABC123456) or an LLPIN (e.g. AAA-1234 or AAA-12345).",
					isRetryable: false,
				},
			};
		}
		const normalizedCin = cin.trim().toUpperCase();

		const apiKey = getSandboxApiKey();
		const apiSecret = getSandboxApiSecret();

		if (!apiKey || !apiSecret) {
			return {
				success: false,
				error: {
					code: 401,
					message: "API credentials not configured",
					troubleshooting:
						"Sandbox.co.in API credentials (SANDBOX_API_KEY, SANDBOX_API_SECRET) are not set. Contact system administrator.",
					isRetryable: false,
				},
			};
		}

		try {
			const token = await this.getAccessToken();
			const baseUrl = getSandboxBaseUrl();

			console.log(`[MCA] Fetching company data for CIN: ${normalizedCin}`);

			const response = await axios.post(
				`${baseUrl}/kyc/mca/company/master-data`,
				{ cin: normalizedCin },
				{
					headers: {
						Authorization: token,
						"x-api-key": apiKey,
						"x-api-version": "1.0.0",
						"Content-Type": "application/json",
					},
					timeout: 25000,
				},
			);

			if (response.data?.code === 200 && response.data?.data) {
				const payloadData = response.data.data;
				const nestedMaster =
					payloadData?.company_master_data ||
					payloadData?.llp_master_data ||
					payloadData?.master_data ||
					payloadData;

				return {
					success: true,
					data: this.transformMCAResponse(nestedMaster, payloadData),
				};
			}

			return {
				success: false,
				error: {
					code: response.data?.code || 404,
					message: "Company not found in MCA database",
					troubleshooting:
						"The CIN may not exist in MCA records, or the company data is not yet available. Try verifying the CIN on the MCA portal.",
					isRetryable: false,
				},
			};
		} catch (error: any) {
			const errorCode =
				error.response?.data?.code || error.response?.status || 500;
			const errorMessage = error.response?.data?.message || error.message;

			console.error(
				"[MCA] Error fetching company:",
				error.response?.data || error.message,
			);

			// Map common error codes to user-friendly messages
			let troubleshooting: string;
			let isRetryable: boolean;

			switch (errorCode) {
				case 401:
					troubleshooting =
						"Authentication failed. API credentials may be expired or invalid. Contact system administrator.";
					isRetryable = false;
					break;
				case 403:
					troubleshooting =
						"Access denied by Sandbox.co.in API. Possible causes: (1) API subscription does not include this CIN, (2) API quota exhausted, (3) CIN not indexed in test environment. Try in production or contact Sandbox support.";
					isRetryable = false;
					break;
				case 404:
					troubleshooting =
						"Company not found. The CIN may be incorrect or the company is not registered with MCA.";
					isRetryable = false;
					break;
				case 429:
					troubleshooting =
						"Rate limit exceeded. Too many requests to Sandbox.co.in API. Please wait a few minutes and try again.";
					isRetryable = true;
					break;
				case 500:
				case 502:
				case 503:
				case 504:
					troubleshooting =
						"Sandbox.co.in API is temporarily unavailable. Please try again later.";
					isRetryable = true;
					break;
				default:
					troubleshooting = `Unexpected error from MCA API. Error details: ${errorMessage}`;
					isRetryable = true;
			}

			return {
				success: false,
				error: {
					code: errorCode,
					message: errorMessage || "Unknown error",
					troubleshooting,
					isRetryable,
				},
			};
		}
	}

	/**
	 * Transform MCA API response to our format
	 */
	private transformMCAResponse(
		masterData: any,
		fullData: any,
	): MCACompanyMasterData {
		const parseNumber = (value: string | number | undefined): number => {
			if (typeof value === "number") return value;
			if (!value) return 0;
			return Number.parseFloat(value.toString().replace(/[,\s]/g, "")) || 0;
		};

		const parseDate = (dateStr: string | undefined): string => {
			if (!dateStr || dateStr === "-") return "";
			// MCA dates are typically in DD/MM/YYYY format
			try {
				const parts = dateStr.split("/");
				if (parts.length === 3) {
					return `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
				}
			} catch {}
			return dateStr;
		};

		// Parse directors (supports corporate master data and LLP designated partners)
		const rawDirectors =
			fullData["directors/signatory_details"] ||
			fullData.directors ||
			fullData.designated_partners ||
			masterData.directors ||
			[];
		const directors: MCADirector[] = (
			Array.isArray(rawDirectors) ? rawDirectors : []
		).map((d: any) => ({
			din: d["din/pan"] || d.din || "",
			name: d.name || "",
			designation: d.designation || "",
			beginDate: parseDate(d.begin_date),
			endDate: d.end_date && d.end_date !== "-" ? parseDate(d.end_date) : undefined,
		}));

		// Parse charges
		const charges: MCACharge[] = (fullData.charges || []).map((c: any) => ({
			dateOfCreation: parseDate(c.date_of_creation),
			dateOfModification:
				c.date_of_modification !== "-"
					? parseDate(c.date_of_modification)
					: undefined,
			chargeAmount: parseNumber(c.charge_amount),
			status: c.status || "",
		}));

		// Parse shareholding patterns (from Sandbox API or balance sheet data)
		const shareholding: MCAShareholding[] = [];
		const shareholdingData =
			fullData.shareholding_pattern || fullData.shareholding || [];
		for (const sh of shareholdingData) {
			shareholding.push({
				financialYear: sh.financial_year || sh.financialYear || "",
				promoterHolding: parseNumber(sh.promoter_holding || sh.promoterHolding),
				publicHolding: parseNumber(sh.public_holding || sh.publicHolding),
				institutionalHolding: parseNumber(
					sh.institutional_holding || sh.institutionalHolding,
				),
				foreignHolding: parseNumber(sh.foreign_holding || sh.foreignHolding),
			});
		}

		// If no shareholding data from API, derive from balance sheet years (placeholder)
		if (
			shareholding.length === 0 &&
			masterData.whether_listed_or_not?.toLowerCase() === "unlisted"
		) {
			const latestFY = masterData.date_of_balance_sheet
				? masterData.date_of_balance_sheet.split("/").pop()
				: new Date().getFullYear().toString();
			// For unlisted companies, typically 100% promoter holding
			shareholding.push({
				financialYear: latestFY
					? `${Number.parseInt(latestFY) - 1}-${latestFY.slice(-2)}`
					: "",
				promoterHolding: 100,
				publicHolding: 0,
				institutionalHolding: 0,
				foreignHolding: 0,
			});
		}

		return {
			cin: masterData.cin || "",
			companyName: masterData.company_name || masterData.companyName || "",
			companyStatus:
				masterData.company_status ||
				masterData["company_status(for_efiling)"] ||
				"Active",
			companyCategory:
				masterData.company_category || masterData.category || "",
			companySubcategory:
				masterData.company_sub_category || masterData.company_subcategory || "",
			classOfCompany:
				masterData.company_class ||
				masterData.class_of_company ||
				masterData.class ||
				"",
			dateOfIncorporation:
				masterData.company_registration_date ||
				masterData.date_of_registration ||
				parseDate(masterData.date_of_incorporation),
			rocCode: masterData.company_roc_code || masterData.roc_code || "",
			registeredAddress:
				masterData.registered_office_address ||
				masterData.registered_address ||
				"",
			emailId:
				masterData.email_id ||
				masterData.email_addr ||
				masterData.email ||
				masterData.company_email ||
				fullData?.company_master_data?.email_id ||
				fullData?.llp_master_data?.email_id ||
				fullData?.email_id,
			authorizedCapital: parseNumber(
				masterData.authorized_capital ?? masterData["authorised_capital(rs)"],
			),
			paidUpCapital: parseNumber(
				masterData.paidup_capital ??
					masterData.paid_up_capital ??
					masterData["paid_up_capital(rs)"],
			),
			whetherListedOrNot:
				masterData.listing_status || masterData.whether_listed_or_not || "Unlisted",
			suspendedAtStockExchange: masterData.suspended_at_stock_exchange || "-",
			dateOfLastAgm: parseDate(
				masterData.date_of_last_agm ||
					masterData.last_annual_general_meeting_date,
			),
			dateOfBalanceSheet: parseDate(
				masterData.date_of_balance_sheet ||
					masterData.last_balance_sheet_date,
			),
			activeCompliance: masterData.active_compliance || "",
			rdRegion: masterData.rd_region,
			directors,
			charges,
			balanceSheets: masterData.balance_sheets || [],
			annualReturns: masterData.annual_returns || [],
			shareholding,
		};
	}

	/**
	 * Purpose: Lookup director details by DIN.
	 * Inputs: din - 7 or 8 digit Director Identification Number.
	 * Outputs: null (Sandbox.co.in officially discontinued the Director Master Data endpoint).
	 * Edge cases: Skips HTTP call cleanly so callers do not incur guaranteed 404 failures.
	 */
	async getDirectorByDIN(din: string): Promise<MCADirector | null> {
		if (!din || !/^\d{7,8}$/.test(din.trim())) {
			console.log("[MCA] Invalid DIN format:", din);
			return null;
		}

		console.log(
			"[MCA] Sandbox Director Master Data endpoint is discontinued by Sandbox.co.in; skipping HTTP lookup for DIN",
		);
		return null;
	}

	/**
	 * Check if credentials are configured
	 */
	isConfigured(): boolean {
		return !!(getSandboxApiKey() && getSandboxApiSecret());
	}

	/**
	 * Purpose: Search for company CINs by company name using Sandbox.co.in active endpoint.
	 * Inputs: companyName - raw company name string.
	 * Outputs: Matching MCASearchResult array (empty array when < 3 chars, 404 miss, or error).
	 * Edge cases: Replaces punctuation with spaces and collapses whitespace to avoid double-space misses;
	 *             uses raw JWT Authorization header (no Bearer prefix) and skips decommissioned legacy POST fallback.
	 */
	async searchCompanyByName(companyName: string): Promise<MCASearchResult[]> {
		if (!companyName || companyName.trim().length < 3) {
			console.log("[MCA] Company name too short for search:", companyName);
			return [];
		}

		const searchName = companyName
			.replace(/\b(Pvt\.?\s*Ltd\.?|Private\s*Limited|Limited|Ltd\.?|LLP)\b\.?$/i, "")
			.replace(/[^\w\s]/g, " ")
			.replace(/\s+/g, " ")
			.trim();

		if (searchName.length < 3) {
			console.log("[MCA] Cleaned company name too short for search:", companyName);
			return [];
		}

		try {
			const token = await this.getAccessToken();
			const apiKey = getSandboxApiKey();
			const baseUrl = getSandboxBaseUrl();

			console.log(`[MCA] Searching companies by name: "${searchName}"`);

			const response = await axios.get(
				`${baseUrl}/kyc/mca/company/master-data/search?company_name=${encodeURIComponent(searchName)}&limit=5`,
				{
					headers: {
						Authorization: token,
						"x-api-key": apiKey,
						"x-api-version": "1.0.0",
						Accept: "application/json",
					},
					timeout: 20000,
				},
			);

			const records = Array.isArray(response.data?.data?.records)
				? response.data.data.records
				: Array.isArray(response.data?.data)
					? response.data.data
					: [];

			if (response.data?.code === 200 && records.length > 0) {
				console.log(
					`[MCA] Found ${records.length} companies matching "${searchName}" via Sandbox API`,
				);

				return records.map((r: any) => ({
					cin: r.cin || r.CIN || "",
					name: r.company_name || r.name || "",
					status: r.company_status || r.status || "Active",
					category: r.company_category || r.category || "",
					authorizedCapital: Number.parseFloat(r.authorized_capital) || 0,
					paidUpCapital:
						Number.parseFloat(r.paidup_capital || r.paid_up_capital) || 0,
					dateOfIncorporation:
						r.company_registration_date ||
						r.date_of_registration ||
						r.date_of_incorporation ||
						"",
				}));
			}

			console.log("[MCA] No companies found for:", searchName);
			return [];
		} catch (error: any) {
			if (
				error.response?.status === 404 ||
				error.response?.data?.code === 404
			) {
				console.log("[MCA] No companies found for:", searchName);
				return [];
			}
			console.error(
				"[MCA] Error searching companies:",
				error.response?.data || error.message,
			);
			return [];
		}
	}

	/**
	 * Get CIN by searching for company name (used when ISIN exists but CIN doesn't)
	 * Returns the best matching CIN based on name similarity
	 */
	async getCINByCompanyName(
		companyName: string,
	): Promise<{ cin: string; officialName: string } | null> {
		if (!companyName) return null;

		const results = await this.searchCompanyByName(companyName);

		if (results.length === 0) return null;

		// Find best match by comparing names
		const normalizedInput = companyName
			.toLowerCase()
			.replace(/[^\w\s]/g, "")
			.trim();

		let bestMatch: MCASearchResult | null = null;
		let bestScore = 0;

		for (const result of results) {
			const normalizedResult = result.name
				.toLowerCase()
				.replace(/[^\w\s]/g, "")
				.trim();

			// Calculate similarity score
			let score = 0;

			// Exact match
			if (normalizedInput === normalizedResult) {
				score = 100;
			}
			// Contains the input name
			else if (
				normalizedResult.includes(normalizedInput) ||
				normalizedInput.includes(normalizedResult)
			) {
				score = 80;
			}
			// Word overlap
			else {
				const inputWords = normalizedInput.split(/\s+/);
				const resultWords = new Set(normalizedResult.split(/\s+/));
				let matchingWords = 0;
				for (const word of inputWords) {
					if (word.length > 2 && resultWords.has(word)) {
						matchingWords++;
					}
				}
				score =
					(matchingWords / Math.max(inputWords.length, resultWords.size)) * 70;
			}

			// Prefer active companies
			if (result.status.toLowerCase().includes("active")) {
				score += 10;
			}

			if (score > bestScore) {
				bestScore = score;
				bestMatch = result;
			}
		}

		// Only return if we have a reasonable match (>40% confidence)
		if (bestMatch && bestScore >= 40) {
			console.log(
				`[MCA] Best match for "${companyName}": "${bestMatch.name}" (CIN: ${bestMatch.cin}, score: ${bestScore})`,
			);
			return {
				cin: bestMatch.cin,
				officialName: bestMatch.name,
			};
		}

		console.log(
			`[MCA] No confident match found for "${companyName}" (best score: ${bestScore})`,
		);
		return null;
	}

	/**
	 * Convert MCA data to FintekPro company format
	 */
	toFintekProCompanyData(mcaData: MCACompanyMasterData): {
		name: string;
		cin: string;
		status: string;
		industry?: string;
		sector?: string;
		description?: string;
		faceValue?: string;
		totalShares?: string;
		paidUpCapital?: string;
		authorizedCapital?: string;
		incorporationDate?: string;
		registeredAddress?: string;
	} {
		// Calculate total shares from paid-up capital (assuming face value of 10)
		const assumedFaceValue = 10;
		const totalShares =
			mcaData.paidUpCapital > 0
				? Math.floor(mcaData.paidUpCapital / assumedFaceValue)
				: undefined;

		return {
			name: mcaData.companyName,
			cin: mcaData.cin,
			status: mcaData.companyStatus.toLowerCase().includes("active")
				? "active"
				: "inactive",
			industry: mcaData.companySubcategory || undefined,
			sector: mcaData.companyCategory || undefined,
			faceValue: assumedFaceValue.toString(),
			totalShares: totalShares?.toString(),
			paidUpCapital: mcaData.paidUpCapital.toString(),
			authorizedCapital: mcaData.authorizedCapital.toString(),
			incorporationDate: mcaData.dateOfIncorporation || undefined,
			registeredAddress: mcaData.registeredAddress || undefined,
		};
	}

	/**
	 * Calculate basic financial ratios from MCA capital data
	 * Note: MCA provides limited financial data, primarily capital structure
	 */
	estimateBasicMetrics(mcaData: MCACompanyMasterData): {
		debtEquity?: number;
		totalCharges?: number;
		hasActiveCharges: boolean;
	} {
		// Calculate total active charges
		const activeCharges = mcaData.charges.filter(
			(c) => c.status.toLowerCase() !== "closed",
		);
		const totalActiveChargeAmount = activeCharges.reduce(
			(sum, c) => sum + c.chargeAmount,
			0,
		);

		// Debt to Equity ratio (using charges as proxy for debt)
		const debtEquity =
			mcaData.paidUpCapital > 0
				? totalActiveChargeAmount / mcaData.paidUpCapital
				: undefined;

		return {
			debtEquity,
			totalCharges: totalActiveChargeAmount,
			hasActiveCharges: activeCharges.length > 0,
		};
	}
}

export const mcaService = new MCAService();
