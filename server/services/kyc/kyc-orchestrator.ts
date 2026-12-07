/**
 * @file kyc-orchestrator.ts
 * @description Strangler Facade delegating broker KYC prefill to the canonical
 *              `kycBrokerOrchestrator` in `../kyc-broker-orchestrator`.
 */
import { kycBrokerOrchestrator } from "../kyc-broker-orchestrator";

export class KycOrchestrator {
	async getPrefillData(userId: string, brokerId: "ALPACA" | "IIFL" | "ICICI") {
		return kycBrokerOrchestrator.getPrefillData(userId, brokerId);
	}
}

export const kycOrchestrator = new KycOrchestrator();
