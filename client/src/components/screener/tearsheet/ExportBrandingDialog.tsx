import React, { useEffect, useState } from "react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, authedFetch } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Palette, RotateCcw, Save } from "lucide-react";

export interface ExportBrandingOverrides {
	firmName?: string;
	advisorName?: string;
	sebiRegNumber?: string;
	arnCode?: string;
	euinNumber?: string;
	primaryColor?: string;
	darkColor?: string;
	contactLine?: string;
	customDisclaimer?: string;
}

const STORAGE_KEY = "fintekpro_export_branding_v1";

const THEME_PRESETS = [
	{ name: "FintekPro Navy", dark: "0F3460", primary: "1A56DB" },
	{ name: "Emerald Private Wealth", dark: "064E3B", primary: "059669" },
	{ name: "Indigo Family Office", dark: "1E1B4B", primary: "4F46E5" },
	{ name: "Crimson Boutique", dark: "450A0A", primary: "B91C1C" },
];

export function loadSavedExportBranding(): ExportBrandingOverrides | undefined {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return undefined;
		const parsed = JSON.parse(raw) as ExportBrandingOverrides;
		return Object.values(parsed).some(Boolean) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

export interface ExportBrandingDialogProps {
	isOpen: boolean;
	onClose: () => void;
	branding: ExportBrandingOverrides | undefined;
	onApply: (next: ExportBrandingOverrides | undefined) => void;
}

export function ExportBrandingDialog({
	isOpen,
	onClose,
	branding,
	onApply,
}: ExportBrandingDialogProps) {
	const { toast } = useToast();
	const [form, setForm] = useState<ExportBrandingOverrides>(branding || {});
	const [savingProfile, setSavingProfile] = useState(false);

	useEffect(() => {
		if (!isOpen) return;
		const saved = branding || loadSavedExportBranding() || {};
		setForm(saved);

		// Hydrate any empty credential fields from advisor brand profile
		authedFetch("/api/agent/advisor-brand-profile", { credentials: "include" })
			.then((r) => (r.ok ? r.json() : null))
			.then((profile) => {
				if (!profile || typeof profile !== "object") return;
				setForm((prev) => ({
					...prev,
					firmName: prev.firmName || profile.firmName || undefined,
					advisorName: prev.advisorName || profile.fullName || undefined,
					sebiRegNumber: prev.sebiRegNumber || profile.sebiRegNumber || undefined,
					arnCode: prev.arnCode || profile.arnCode || undefined,
					euinNumber: prev.euinNumber || profile.euinNumber || undefined,
					contactLine:
						prev.contactLine ||
						[profile.email, profile.phone].filter(Boolean).join(" · ") ||
						undefined,
				}));
			})
			.catch(() => {});
	}, [isOpen]);

	const handleApply = (persistToAdvisorProfile = false) => {
		const cleaned: ExportBrandingOverrides = {};
		for (const [k, v] of Object.entries(form)) {
			const s = typeof v === "string" ? v.trim() : "";
			if (s) (cleaned as any)[k] = s;
		}
		const hasAny = Object.keys(cleaned).length > 0;
		try {
			if (hasAny) localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
			else localStorage.removeItem(STORAGE_KEY);
		} catch {}

		if (persistToAdvisorProfile && hasAny) {
			setSavingProfile(true);
			apiRequest("/api/agent/advisor-brand-profile", "PUT", {
				firmName: cleaned.firmName,
				sebiRegNumber: cleaned.sebiRegNumber,
				arnCode: cleaned.arnCode,
				euinNumber: cleaned.euinNumber,
				marketingName: cleaned.advisorName,
			})
				.then(() => {
					toast({
						title: "RIA Branding Saved",
						description: "Custom branding saved to your advisor profile and applied to exports.",
					});
				})
				.catch(() => {
					toast({
						title: "Applied for Session",
						description: "Branding applied to PDF, One-Pager & PPTX exports.",
					});
				})
				.finally(() => {
					setSavingProfile(false);
					onApply(hasAny ? cleaned : undefined);
					onClose();
				});
			return;
		}

		onApply(hasAny ? cleaned : undefined);
		toast({
			title: hasAny ? "Custom Branding Applied" : "Default Branding Restored",
			description: hasAny
				? "Your PDF, One-Pager, and PPTX downloads will use your RIA/Advisor letterhead."
				: "Exports will use default FintekPro Research branding.",
		});
		onClose();
	};

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-w-lg w-[95vw] space-y-4">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2 text-base">
						<Palette className="h-4 w-4 text-primary" />
						RIA / Advisor Export Branding Overrides
					</DialogTitle>
					<DialogDescription className="text-xs">
						Customize cover headers, SEBI RIA / AMFI ARN credentials, accent colors, and disclosures on downloaded 1-Pagers, Research PDFs, and PPTX decks.
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-3 text-xs">
					<div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
						<div className="space-y-1">
							<Label className="text-[11px]">Firm / Desk Name</Label>
							<Input
								className="h-8 text-xs"
								placeholder="e.g. Acme Wealth Advisors"
								value={form.firmName || ""}
								onChange={(e) => setForm((p) => ({ ...p, firmName: e.target.value }))}
							/>
						</div>
						<div className="space-y-1">
							<Label className="text-[11px]">Advisor Name</Label>
							<Input
								className="h-8 text-xs"
								placeholder="e.g. Priya Sharma, CFP"
								value={form.advisorName || ""}
								onChange={(e) => setForm((p) => ({ ...p, advisorName: e.target.value }))}
							/>
						</div>
						<div className="space-y-1">
							<Label className="text-[11px]">SEBI RIA / RA Reg. No.</Label>
							<Input
								className="h-8 text-xs font-mono"
								placeholder="e.g. INA000012345"
								value={form.sebiRegNumber || ""}
								onChange={(e) => setForm((p) => ({ ...p, sebiRegNumber: e.target.value }))}
							/>
						</div>
						<div className="space-y-1">
							<Label className="text-[11px]">AMFI ARN / EUIN</Label>
							<div className="flex gap-1.5">
								<Input
									className="h-8 text-xs font-mono"
									placeholder="ARN-123456"
									value={form.arnCode || ""}
									onChange={(e) => setForm((p) => ({ ...p, arnCode: e.target.value }))}
								/>
								<Input
									className="h-8 text-xs font-mono"
									placeholder="E123456"
									value={form.euinNumber || ""}
									onChange={(e) => setForm((p) => ({ ...p, euinNumber: e.target.value }))}
								/>
							</div>
						</div>
					</div>

					<div className="space-y-1.5">
						<Label className="text-[11px]">Header & Accent Theme</Label>
						<div className="flex flex-wrap gap-1.5">
							{THEME_PRESETS.map((preset) => {
								const active =
									(form.darkColor || "").toUpperCase() === preset.dark &&
									(form.primaryColor || "").toUpperCase() === preset.primary;
								return (
									<button
										key={preset.name}
										type="button"
										onClick={() =>
											setForm((p) => ({
												...p,
												darkColor: preset.dark,
												primaryColor: preset.primary,
											}))
										}
										className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] transition-colors ${
											active ? "border-primary bg-primary/10 font-semibold" : "hover:bg-muted"
										}`}
									>
										<span
											className="w-3 h-3 rounded-full border"
											style={{ backgroundColor: `#${preset.dark}` }}
										/>
										<span
											className="w-3 h-3 rounded-full border -ml-2"
											style={{ backgroundColor: `#${preset.primary}` }}
										/>
										<span>{preset.name}</span>
									</button>
								);
							})}
						</div>
					</div>

					<div className="space-y-1">
						<Label className="text-[11px]">Footer Contact Line</Label>
						<Input
							className="h-8 text-xs"
							placeholder="advisory@firm.in · +91 98XXXXXXXX"
							value={form.contactLine || ""}
							onChange={(e) => setForm((p) => ({ ...p, contactLine: e.target.value }))}
						/>
					</div>

					<div className="space-y-1">
						<Label className="text-[11px]">Additional Client Disclosure Note (Optional)</Label>
						<Input
							className="h-8 text-xs"
							placeholder="Prepared exclusively for private wealth client review."
							value={form.customDisclaimer || ""}
							onChange={(e) => setForm((p) => ({ ...p, customDisclaimer: e.target.value }))}
						/>
					</div>
				</div>

				<div className="flex items-center justify-between pt-2 border-t gap-2 flex-wrap">
					<Button
						variant="ghost"
						size="sm"
						className="h-8 text-xs"
						onClick={() => {
							setForm({});
							try {
								localStorage.removeItem(STORAGE_KEY);
							} catch {}
							onApply(undefined);
							onClose();
						}}
					>
						<RotateCcw className="h-3.5 w-3.5 mr-1" />
						Reset Defaults
					</Button>
					<div className="flex items-center gap-2">
						<Button
							variant="outline"
							size="sm"
							className="h-8 text-xs"
							disabled={savingProfile}
							onClick={() => handleApply(true)}
						>
							<Save className="h-3.5 w-3.5 mr-1" />
							Save to Profile &amp; Apply
						</Button>
						<Button size="sm" className="h-8 text-xs" onClick={() => handleApply(false)}>
							Apply for Exports
						</Button>
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
