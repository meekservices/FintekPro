/**
 * @file portfolio-xray-engine.ts
 * @description Strangler Facade barrel re-exporting the canonical Portfolio X-Ray Engine
 *              from `./portfolio/portfolio-xray-engine` (zero duplicate logic).
 */
export {
	portfolioXrayEngine,
	computePortfolioXRay,
	type PortfolioBreakdownInput,
	type PortfolioXRayResult,
} from "./portfolio/portfolio-xray-engine";
