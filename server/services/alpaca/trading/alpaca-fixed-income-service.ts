import { logger } from "../../../logger";
import { getAlpacaClient } from "../core/alpacaClient";
import {
	AlpacaRegion,
	assertRegionCapability,
} from "../core/alpacaRegionConfig";

export class AlpacaFixedIncomeService {
	/**
	 * Fetches available US Treasuries (US_GLOBAL only).
	 */
	async getUSTreasuries(region: AlpacaRegion = "US_GLOBAL") {
		assertRegionCapability(region, "fixedIncome");
		try {
			return await getAlpacaClient(region).call(
				"/v1/assets/fixed_income/us_treasuries",
				"GET",
			);
		} catch (error: any) {
			logger.error(
				`[AlpacaFixedIncomeService] Failed to fetch US Treasuries`,
				error.response?.data || error.message,
			);
			throw error;
		}
	}

	/**
	 * Fetches available US Corporate Bonds (US_GLOBAL only).
	 */
	async getUSCorporates(region: AlpacaRegion = "US_GLOBAL") {
		assertRegionCapability(region, "fixedIncome");
		try {
			return await getAlpacaClient(region).call(
				"/v1/assets/fixed_income/us_corporates",
				"GET",
			);
		} catch (error: any) {
			logger.error(
				`[AlpacaFixedIncomeService] Failed to fetch US Corporates`,
				error.response?.data || error.message,
			);
			throw error;
		}
	}

	/**
	 * Validates if a bond order meets the $1,000 minimum face value and increment.
	 */
	validateBondOrder(qty: number) {
		if (qty < 1000) {
			throw new Error(
				"Fixed Income orders require a minimum face value of $1,000.",
			);
		}
		if (qty % 1000 !== 0) {
			throw new Error(
				"Fixed Income orders must be in increments of $1,000 face value.",
			);
		}
		return true;
	}
}

export const alpacaFixedIncomeService = new AlpacaFixedIncomeService();
