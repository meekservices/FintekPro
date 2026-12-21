import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

export interface UnifiedFinancialProfile {
	id: string;
	userId: number;
	netWorth: string;
	totalAssets: string;
	totalLiabilities: string;
	creditUtilization: string;
	riskScore: string;
	lastUpdated: string;
}

export interface CreditProduct {
	id: string;
	providerId: string;
	productType: "PERSONAL_LOAN" | "CREDIT_CARD" | "MORTGAGE" | "OVERDRAFT";
	name: string;
	description: string;
	interestRate: number;
	minAmount: number;
	maxAmount: number;
	maxTenureMonths: number;
	requirements: Record<string, any>;
	isActive: boolean;
}

export interface CreditApplication {
	id: string;
	userId: number;
	productId: string;
	providerId: string;
	requestedAmount: string;
	requestedTenureMonths: number;
	status:
		| "DRAFT"
		| "SUBMITTED"
		| "UNDER_REVIEW"
		| "APPROVED"
		| "REJECTED"
		| "DISBURSED";
	providerRef?: string;
	decisionReason?: string;
	approvedAmount?: string;
	approvedInterestRate?: string;
	createdAt: string;
	updatedAt: string;
}

export interface CreditEligibility {
	score: number;
	approvedAmount: number;
	riskTier: "LOW" | "MEDIUM" | "HIGH";
	reasons: string[];
	breakdown: {
		assetBackedScore: number;
		liabilityScore: number;
		kycScore: number;
	};
}

/**
 * Purpose: Unwraps the standard FintekPro API envelope `{ success, data, meta }` returned by MPAL endpoints.
 * Inputs: `raw` - Raw JSON payload returned by `getQueryFn`.
 * Outputs: The unwrapped `data` field when present on an object, otherwise `raw` cast to `T | undefined`.
 * Edge cases: Returns `undefined` when `raw` is null/undefined; passes through already-unwrapped values safely.
 */
export function unwrapMpalResponse<T>(raw: unknown): T | undefined {
	if (raw !== null && typeof raw === "object" && "data" in raw) {
		return (raw as { data: T }).data;
	}
	return raw as T | undefined;
}

/**
 * Purpose: Safely unwraps an MPAL list endpoint response into a guaranteed array.
 * Inputs: `raw` - Raw JSON payload (envelope or raw array) returned by `getQueryFn`.
 * Outputs: Array of `T` items, or an empty array when the payload is missing or not an array.
 * Edge cases: Never throws on null, undefined, primitives, or non-array error objects.
 */
export function unwrapMpalArray<T>(raw: unknown): T[] {
	const payload = unwrapMpalResponse<unknown>(raw);
	return Array.isArray(payload) ? (payload as T[]) : [];
}

// ==========================================
// Financial Profile Hooks
// ==========================================

export function useUnifiedFinancialProfile() {
	return useQuery<unknown, Error, UnifiedFinancialProfile | undefined>({
		queryKey: ["/api/mpal/financial-profile"],
		// Fetch user's unified financial profile from MPAL
		select: (raw) => unwrapMpalResponse<UnifiedFinancialProfile>(raw),
	});
}

// ==========================================
// Credit Marketplace Hooks
// ==========================================

export function useCreditProducts() {
	return useQuery<unknown, Error, CreditProduct[]>({
		queryKey: ["/api/mpal/credit/products"],
		select: (raw) => unwrapMpalArray<CreditProduct>(raw),
	});
}

export function useCreditEligibility() {
	return useQuery<unknown, Error, CreditEligibility | undefined>({
		queryKey: ["/api/mpal/credit/eligibility"],
		select: (raw) => unwrapMpalResponse<CreditEligibility>(raw),
	});
}

export function useSubmitCreditApplication() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async (
			application: Omit<
				CreditApplication,
				"id" | "status" | "createdAt" | "updatedAt"
			>,
		) => {
			const response = await apiRequest(
				"POST",
				"/api/mpal/credit/applications",
				application,
			);
			if (!response.ok) {
				throw new Error("Failed to submit credit application");
			}
			return response.json();
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: ["/api/mpal/credit/applications"],
			});
			queryClient.invalidateQueries({
				queryKey: ["/api/mpal/financial-profile"],
			}); // Invalidate profile to update liabilities
		},
	});
}

export function useCreditApplications() {
	return useQuery<unknown, Error, CreditApplication[]>({
		queryKey: ["/api/mpal/credit/applications"],
		select: (raw) => unwrapMpalArray<CreditApplication>(raw),
	});
}

// ==========================================
// Investment Hooks
// ==========================================

export function useBrokerMarketData(
	assetClass: "US_EQUITY" | "INDIAN_EQUITY" | "MUTUAL_FUND" | "UNLISTED",
) {
	return useQuery<unknown, Error, unknown[]>({
		queryKey: ["/api/mpal/broker", assetClass, "quotes"],
		select: (raw) => unwrapMpalArray<unknown>(raw),
	});
}

export function useBrokerPositions(
	assetClass: "US_EQUITY" | "INDIAN_EQUITY" | "MUTUAL_FUND" | "UNLISTED",
) {
	return useQuery<unknown, Error, unknown[]>({
		queryKey: ["/api/mpal/broker", assetClass, "positions"],
		select: (raw) => unwrapMpalArray<unknown>(raw),
	});
}
