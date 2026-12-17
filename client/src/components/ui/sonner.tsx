import type * as React from "react";
import { Toaster as Sonner, toast } from "sonner";
import { useTheme } from "@/contexts/theme-context";

export type SonnerToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * Institutional stacked notification toaster powered by `sonner`, synchronized
 * with FintekPro's light/dark theme and tabular-nums typography.
 *
 * @purpose Renders non-blocking stacked notifications for order lifecycle events,
 *          async background syncs, and risk alerts.
 * @param props - Optional Sonner toaster configuration overrides.
 * @returns Theme-aware Sonner viewport portal.
 * @edgeCases Falls back to `"light"` theme safely if rendered outside ThemeProvider.
 */
export function SonnerToaster({ ...props }: SonnerToasterProps) {
	const { resolvedTheme } = useTheme();

	return (
		<Sonner
			theme={resolvedTheme}
			position="bottom-right"
			expand={false}
			richColors
			closeButton
			className="toaster group font-sans"
			toastOptions={{
				classNames: {
					toast:
						"group toast group-[.toaster]:bg-card group-[.toaster]:text-card-foreground group-[.toaster]:border-border group-[.toaster]:shadow-xl",
					description:
						"group-[.toast]:text-muted-foreground font-mono text-xs tabular-nums",
					actionButton:
						"group-[.toast]:bg-primary group-[.toast]:text-primary-foreground font-medium",
					cancelButton:
						"group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
				},
			}}
			{...props}
		/>
	);
}

export { toast };
