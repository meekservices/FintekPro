import { logger } from "../../../logger";
import { getAlpacaClient } from "../core/alpacaClient";
import {
	AlpacaRegion,
	assertRegionCapability,
} from "../core/alpacaRegionConfig";

function formatExpiryYYMMDD(expiry: string): string {
	const parsed = new Date(expiry);
	if (Number.isNaN(parsed.getTime())) {
		throw new Error(`Invalid option expiry date: ${expiry}`);
	}
	const yy = String(parsed.getUTCFullYear()).slice(-2);
	const mm = String(parsed.getUTCMonth() + 1).padStart(2, "0");
	const dd = String(parsed.getUTCDate()).padStart(2, "0");
	return `${yy}${mm}${dd}`;
}

export class AlpacaOptionsService {
	/**
	 * Generates an OSI compliant symbol string.
	 * Format: SYMBOL + YYMMDD + C/P + STRIKE(00000000)
	 */
	generateOsiSymbol(
		underlying: string,
		expiry: string,
		type: "C" | "P",
		strike: number,
	) {
		const symbolPart = underlying.padEnd(6, " ").toUpperCase();
		const datePart = formatExpiryYYMMDD(expiry);
		const strikePart = Math.round(strike * 1000).toString().padStart(8, "0");
		return `${symbolPart}${datePart}${type}${strikePart}`.replace(/\s/g, "");
	}

	/**
	 * Fetches the option chain for a given underlying symbol (US_GLOBAL only; blocked for IN_GIFT under FEMA LRS).
	 */
	async getOptionChain(underlying: string, region: AlpacaRegion = "US_GLOBAL") {
		assertRegionCapability(region, "options");
		try {
			const response = await getAlpacaClient(region).call(
				`/v1beta1/options/chain/${underlying.toUpperCase()}`,
				"GET",
			);
			return response;
		} catch (error: any) {
			logger.error(
				`[AlpacaOptionsService] Failed to fetch option chain for ${underlying}`,
				error.response?.data || error.message,
			);
			throw error;
		}
	}

	/**
	 * Fetches snapshots for specific option symbols (US_GLOBAL only; blocked for IN_GIFT under FEMA LRS).
	 */
	async getOptionSnapshots(symbols: string[], region: AlpacaRegion = "US_GLOBAL") {
		assertRegionCapability(region, "options");
		try {
			const response = await getAlpacaClient(region).call(
				`/v1beta1/options/snapshots?symbols=${symbols.join(",")}`,
				"GET",
			);
			return response;
		} catch (error: any) {
			logger.error(
				`[AlpacaOptionsService] Failed to fetch option snapshots`,
				error.response?.data || error.message,
			);
			throw error;
		}
	}
}

export const alpacaOptionsService = new AlpacaOptionsService();
