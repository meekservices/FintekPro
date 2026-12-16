import React, { createContext, useContext, useEffect, useMemo, useState } from "react";

export interface LocaleCurrencyState {
	locale: string;
	currency: string;
	timeZone: string;
	dir: "ltr" | "rtl";
}

export interface LocaleCurrencyContextValue extends LocaleCurrencyState {
	setLocale: (locale: string) => void;
	setCurrency: (currency: string) => void;
	setTimeZone: (timeZone: string) => void;
	formatCurrency: (amount: number | string | null | undefined, overrideCurrency?: string) => string;
	formatNumber: (value: number | string | null | undefined, options?: Intl.NumberFormatOptions) => string;
	formatDate: (value: Date | string | number | null | undefined, options?: Intl.DateTimeFormatOptions) => string;
}

const RTL_LANG_PREFIXES = ["ar", "he", "fa", "ur"];
const STORAGE_KEY = "fintekpro.locale_currency.v1";

function detectDirection(locale: string): "ltr" | "rtl" {
	const lang = locale.split("-")[0]?.toLowerCase() || "en";
	return RTL_LANG_PREFIXES.includes(lang) ? "rtl" : "ltr";
}

const DEFAULT_STATE: LocaleCurrencyState = {
	locale: "en-IN",
	currency: "INR",
	timeZone: "Asia/Kolkata",
	dir: "ltr",
};

const LocaleCurrencyContext = createContext<LocaleCurrencyContextValue | null>(null);

/**
 * Institutional Internationalization & Multi-Currency Context Provider.
 *
 * Replaces hardcoded `₹`, `en-IN`, and `Asia/Kolkata` formatting across the UI
 * with standards-based `Intl.NumberFormat` and `Intl.DateTimeFormat`, including
 * automatic `dir="rtl"` document support for MENA/Arabic locales.
 */
export function LocaleCurrencyProvider({
	children,
	initialLocale,
	initialCurrency,
	initialTimeZone,
}: {
	children: React.ReactNode;
	initialLocale?: string;
	initialCurrency?: string;
	initialTimeZone?: string;
}) {
	const [state, setState] = useState<LocaleCurrencyState>(() => {
		try {
			const saved = typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_KEY) : null;
			if (saved) {
				const parsed = JSON.parse(saved);
				const locale = parsed.locale || initialLocale || DEFAULT_STATE.locale;
				return {
					locale,
					currency: parsed.currency || initialCurrency || DEFAULT_STATE.currency,
					timeZone: parsed.timeZone || initialTimeZone || DEFAULT_STATE.timeZone,
					dir: detectDirection(locale),
				};
			}
		} catch {
			// Ignore storage errors in restricted contexts
		}
		const locale = initialLocale || DEFAULT_STATE.locale;
		return {
			locale,
			currency: initialCurrency || DEFAULT_STATE.currency,
			timeZone: initialTimeZone || DEFAULT_STATE.timeZone,
			dir: detectDirection(locale),
		};
	});

	useEffect(() => {
		if (typeof document !== "undefined") {
			document.documentElement.lang = state.locale;
			document.documentElement.dir = state.dir;
		}
		try {
			window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
		} catch {
			// Non-fatal
		}
	}, [state]);

	const value = useMemo<LocaleCurrencyContextValue>(() => {
		const formatCurrency = (
			amount: number | string | null | undefined,
			overrideCurrency?: string,
		): string => {
			if (amount === null || amount === undefined || amount === "") return "—";
			const num = typeof amount === "string" ? Number(amount) : amount;
			if (!Number.isFinite(num)) return "—";
			const code = (overrideCurrency || state.currency || "USD").toUpperCase();
			try {
				return new Intl.NumberFormat(state.locale, {
					style: "currency",
					currency: code,
					maximumFractionDigits: code === "JPY" ? 0 : 2,
				}).format(num);
			} catch {
				return `${code} ${num.toFixed(2)}`;
			}
		};

		const formatNumber = (
			val: number | string | null | undefined,
			options?: Intl.NumberFormatOptions,
		): string => {
			if (val === null || val === undefined || val === "") return "—";
			const num = typeof val === "string" ? Number(val) : val;
			if (!Number.isFinite(num)) return "—";
			return new Intl.NumberFormat(state.locale, options).format(num);
		};

		const formatDate = (
			val: Date | string | number | null | undefined,
			options?: Intl.DateTimeFormatOptions,
		): string => {
			if (val === null || val === undefined || val === "") return "—";
			const date = val instanceof Date ? val : new Date(val);
			if (Number.isNaN(date.getTime())) return "—";
			return new Intl.DateTimeFormat(state.locale, {
				timeZone: state.timeZone,
				year: "numeric",
				month: "short",
				day: "2-digit",
				...options,
			}).format(date);
		};

		return {
			...state,
			setLocale: (locale: string) =>
				setState((prev) => ({ ...prev, locale, dir: detectDirection(locale) })),
			setCurrency: (currency: string) =>
				setState((prev) => ({ ...prev, currency: currency.toUpperCase() })),
			setTimeZone: (timeZone: string) =>
				setState((prev) => ({ ...prev, timeZone })),
			formatCurrency,
			formatNumber,
			formatDate,
		};
	}, [state]);

	return (
		<LocaleCurrencyContext.Provider value={value}>
			{children}
		</LocaleCurrencyContext.Provider>
	);
}

/**
 * Hook for locale-aware currency, number, date, and RTL formatting.
 * Safe outside a provider: falls back to default Intl formatting.
 */
export function useLocaleCurrency(): LocaleCurrencyContextValue {
	const ctx = useContext(LocaleCurrencyContext);
	if (ctx) return ctx;
	return {
		...DEFAULT_STATE,
		setLocale: () => {},
		setCurrency: () => {},
		setTimeZone: () => {},
		formatCurrency: (amount, overrideCurrency) => {
			const num = Number(amount);
			if (!Number.isFinite(num)) return "—";
			return new Intl.NumberFormat(DEFAULT_STATE.locale, {
				style: "currency",
				currency: (overrideCurrency || DEFAULT_STATE.currency).toUpperCase(),
			}).format(num);
		},
		formatNumber: (val, options) => {
			const num = Number(val);
			if (!Number.isFinite(num)) return "—";
			return new Intl.NumberFormat(DEFAULT_STATE.locale, options).format(num);
		},
		formatDate: (val, options) => {
			if (!val) return "—";
			const d = val instanceof Date ? val : new Date(val);
			if (Number.isNaN(d.getTime())) return "—";
			return new Intl.DateTimeFormat(DEFAULT_STATE.locale, {
				timeZone: DEFAULT_STATE.timeZone,
				...options,
			}).format(d);
		},
	};
}
