import { cn } from "@/lib/utils";

export interface CurrencyDisplayProps {
	amount: number;
	currency: string;
	showSymbol?: boolean;
	compact?: boolean;
	colorSign?: boolean;
	showPlusSign?: boolean;
	/** Number System override: 'indian' (Cr/L) or 'international' (T/B/M/K). Defaults to 'indian' for INR and 'international' for all other ISO-4217 currencies. */
	notationSystem?: "indian" | "international";
	className?: string;
}

const CURRENCY_LOCALES: Record<string, string> = {
	USD: "en-US",
	EUR: "de-DE",
	GBP: "en-GB",
	INR: "en-IN",
	JPY: "ja-JP",
	AUD: "en-AU",
	CAD: "en-CA",
	SGD: "en-SG",
	AED: "en-AE",
	CHF: "de-CH",
	HKD: "en-HK",
};

const CURRENCY_SYMBOLS: Record<string, string> = {
	INR: "₹",
	USD: "$",
	EUR: "€",
	GBP: "£",
	JPY: "¥",
	SGD: "S$",
	AED: "AED ",
	CHF: "CHF ",
	HKD: "HK$",
	AUD: "A$",
	CAD: "C$",
};

/**
 * Formats large Indian currency amounts into institutional Crores / Lakhs / Thousands.
 */
function formatIndianCompact(val: number, symbol: string, plusPrefix: string): string {
	const absVal = Math.abs(val);
	const sign = val < 0 ? "-" : plusPrefix;
	if (absVal >= 10000000) {
		return `${sign}${symbol}${(absVal / 10000000).toFixed(2)} Cr`;
	}
	if (absVal >= 100000) {
		return `${sign}${symbol}${(absVal / 100000).toFixed(2)} L`;
	}
	if (absVal >= 1000) {
		return `${sign}${symbol}${(absVal / 1000).toFixed(1)}K`;
	}
	return `${sign}${symbol}${absVal.toFixed(2)}`;
}

/**
 * Formats global ISO-4217 currencies into institutional Trillions / Billions / Millions / Thousands.
 */
function formatInternationalCompact(
	val: number,
	symbol: string,
	decimals: number,
	plusPrefix: string,
): string {
	const absVal = Math.abs(val);
	const sign = val < 0 ? "-" : plusPrefix;
	if (absVal >= 1_000_000_000_000) {
		return `${sign}${symbol}${(absVal / 1_000_000_000_000).toFixed(2)}T`;
	}
	if (absVal >= 1_000_000_000) {
		return `${sign}${symbol}${(absVal / 1_000_000_000).toFixed(2)}B`;
	}
	if (absVal >= 1_000_000) {
		return `${sign}${symbol}${(absVal / 1_000_000).toFixed(2)}M`;
	}
	if (absVal >= 1_000) {
		return `${sign}${symbol}${(absVal / 1_000).toFixed(1)}K`;
	}
	return `${sign}${symbol}${absVal.toFixed(decimals)}`;
}

/**
 * Institutional ISO-4217 Currency Renderer supporting both Indian (Cr/L) and
 * International (T/B/M/K) compact notation, tabular-nums alignment, and exact-precision hover tooltip.
 */
export function CurrencyDisplay({
	amount,
	currency,
	showSymbol = true,
	compact = false,
	colorSign = false,
	showPlusSign = false,
	notationSystem,
	className,
}: CurrencyDisplayProps) {
	const normalizedCurrency = (currency || "INR").toUpperCase();
	const safeAmount = Number.isFinite(amount) ? amount : 0;
	const locale = CURRENCY_LOCALES[normalizedCurrency] || "en-US";
	const zeroDecimal = normalizedCurrency === "JPY";
	const decimals = zeroDecimal ? 0 : 2;
	const symbol = showSymbol
		? (CURRENCY_SYMBOLS[normalizedCurrency] ?? `${normalizedCurrency} `)
		: "";
	const plusPrefix = (showPlusSign || colorSign) && safeAmount > 0 ? "+" : "";

	let exactFormatted: string;
	try {
		const rawExact = new Intl.NumberFormat(locale, {
			style: showSymbol ? "currency" : "decimal",
			currency: normalizedCurrency,
			minimumFractionDigits: decimals,
			maximumFractionDigits: decimals,
		}).format(safeAmount);
		exactFormatted =
			plusPrefix && !rawExact.startsWith("+") ? `+${rawExact}` : rawExact;
	} catch {
		exactFormatted = `${plusPrefix}${symbol}${safeAmount.toFixed(decimals)}`;
	}

	const system =
		notationSystem ?? (normalizedCurrency === "INR" ? "indian" : "international");

	const formattedAmount = compact
		? system === "indian"
			? formatIndianCompact(safeAmount, symbol, plusPrefix)
			: formatInternationalCompact(safeAmount, symbol, decimals, plusPrefix)
		: exactFormatted;

	const colorClass = colorSign
		? safeAmount > 0
			? "text-emerald-600 dark:text-emerald-400"
			: safeAmount < 0
				? "text-rose-600 dark:text-rose-400"
				: "text-muted-foreground"
		: "";

	return (
		<span
			title={compact ? `${exactFormatted} (${normalizedCurrency})` : undefined}
			className={cn(
				"font-medium tabular-nums font-mono tracking-tight",
				colorClass,
				className,
			)}
			data-testid="currency-display"
		>
			{formattedAmount}
		</span>
	);
}
