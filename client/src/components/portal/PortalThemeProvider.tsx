import { useEffect } from "react";
import { PORTAL_BRAND_CONFIG, resolvePortalType } from "@shared/portal";
import { useSubdomain } from "@/hooks/useSubdomain";
import { usePortalMeta } from "./PortalLogo";

/**
 * Converts a 6-digit hex color (`#RRGGBB`) into Tailwind space-separated HSL (`H S% L%`).
 *
 * @param hex - Valid 6-digit hex string starting with `#`.
 * @returns Space-separated HSL string compatible with `hsl(var(--primary))`.
 */
function hexToHsl(hex: string): string {
	const sanitized = hex.startsWith("#") && hex.length === 7 ? hex : "#2563EB";
	const r = Number.parseInt(sanitized.slice(1, 3), 16) / 255;
	const g = Number.parseInt(sanitized.slice(3, 5), 16) / 255;
	const b = Number.parseInt(sanitized.slice(5, 7), 16) / 255;

	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	let h = 0;
	let s = 0;
	const l = (max + min) / 2;

	if (max !== min) {
		const d = max - min;
		s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
		switch (max) {
			case r:
				h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
				break;
			case g:
				h = ((b - r) / d + 2) / 6;
				break;
			case b:
				h = ((r - g) / d + 4) / 6;
				break;
		}
	}

	return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

/**
 * Synchronizes subdomain/query-param portal brand palette onto root CSS custom properties
 * (`--primary`, `--ring`, `--sidebar-primary`, and `--portal-*`) so all shadcn/ui primitives
 * adopt the active portal's brand identity without FOUC.
 */
export function PortalThemeProvider({
	children,
}: { children: React.ReactNode }) {
	const { subdomain } = useSubdomain();
	const { data: meta } = usePortalMeta();

	useEffect(() => {
		const detectedType = subdomain
			? resolvePortalType(subdomain)
			: meta?.portal_type
				? resolvePortalType(meta.portal_type)
				: resolvePortalType("");

		if (detectedType === "main") return;

		const fallbackBrand = PORTAL_BRAND_CONFIG[detectedType];
		const useApiMeta = meta && meta.portal_type === detectedType;

		const primaryHex = useApiMeta ? meta.primary_color : fallbackBrand.primaryColor;
		const accentHex = useApiMeta ? meta.accent_color : fallbackBrand.accentColor;
		const sidebarBg = useApiMeta ? meta.sidebar_bg : fallbackBrand.sidebarBg;
		const sidebarText = useApiMeta ? meta.sidebar_text : fallbackBrand.sidebarText;

		const root = document.documentElement;
		const primaryHsl = hexToHsl(primaryHex);

		root.style.setProperty("--primary", primaryHsl);
		root.style.setProperty("--ring", primaryHsl);
		root.style.setProperty("--sidebar-primary", primaryHsl);
		root.style.setProperty("--sidebar-accent-foreground", primaryHsl);
		root.style.setProperty("--portal-primary", primaryHsl);
		root.style.setProperty("--portal-primary-hex", primaryHex);
		root.style.setProperty("--portal-accent-hex", accentHex);
		root.style.setProperty("--portal-sidebar-bg", sidebarBg);
		root.style.setProperty("--portal-sidebar-text", sidebarText);
		root.setAttribute("data-portal", detectedType);

		return () => {
			root.style.removeProperty("--primary");
			root.style.removeProperty("--ring");
			root.style.removeProperty("--sidebar-primary");
			root.style.removeProperty("--sidebar-accent-foreground");
			root.style.removeProperty("--portal-primary");
			root.style.removeProperty("--portal-primary-hex");
			root.style.removeProperty("--portal-accent-hex");
			root.style.removeProperty("--portal-sidebar-bg");
			root.style.removeProperty("--portal-sidebar-text");
			root.removeAttribute("data-portal");
		};
	}, [subdomain, meta]);

	return <>{children}</>;
}
