import { db } from "../../../db";
import { alpacaCommissionConfigs } from "../../../../shared/schema";
import { eq, and } from "drizzle-orm";
import Decimal from "decimal.js";

export class AlpacaCommissionService {
	/**
	 * Calculates the commission for a given order using Decimal (ROUND_HALF_EVEN).
	 * Logic: Omnibus accounts usually have higher platform fees vs BD accounts.
	 */
	async calculateCommission(
		accountType: string,
		assetClass: string,
		amount: number,
	) {
		const config = await db.query.alpacaCommissionConfigs.findFirst({
			where: and(
				eq(alpacaCommissionConfigs.accountType, accountType),
				eq(alpacaCommissionConfigs.assetClass, assetClass),
				eq(alpacaCommissionConfigs.isActive, true),
			),
		});

		if (!config) {
			return 0;
		}

		let commission = new Decimal(0);

		if (config.commissionType === "percentage") {
			commission = new Decimal(amount)
				.mul(config.commissionRate)
				.div(100);
		} else {
			commission = new Decimal(config.commissionRate);
		}

		// Apply minimum commission constraint
		const minComm = new Decimal(config.minCommission || 0);
		if (commission.lt(minComm)) {
			commission = minComm;
		}

		return commission.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber();
	}
}

export const alpacaCommissionService = new AlpacaCommissionService();
