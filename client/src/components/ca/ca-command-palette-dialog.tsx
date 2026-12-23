import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
	Briefcase,
	Building2,
	Search,
	User,
	Zap,
} from "lucide-react";

export interface QuickSearchIndividual {
	id: string;
	fullName: string;
	maskedPan: string;
	taxpayerCategory: "INDIVIDUAL" | "HUF";
	residentialStatus: "RESIDENT" | "NRI" | "RNOR";
	consentStatus: string;
	email: string | null;
	mobile: string | null;
	clientUserId: string | null;
	defaultItrForm: string | null;
	assessmentYear: string | null;
}

export interface QuickSearchCompany {
	id: string;
	legalName: string;
	entityType: string;
	maskedPan: string;
	cinOrLlpin: string | null;
	registeredState: string;
}

interface QuickSearchResponse {
	success: boolean;
	data: {
		individuals: QuickSearchIndividual[];
		companies: QuickSearchCompany[];
		cases: Array<{
			id: string;
			assessmentYear: string;
			itrFormType: string | null;
			status: string;
			priority: string | null;
		}>;
	};
}

interface CACommandPaletteDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	partnerId: string;
	navItems: Array<{ value: string; label: string; group: string }>;
	onSelectTab: (tab: string) => void;
	onSelectIndividual: (ind: QuickSearchIndividual) => void;
	onSelectCompany: (company: QuickSearchCompany) => void;
	onSelectCase: (caseId: string) => void;
}

/**
 * Keyboard-first `⌘K` / `Ctrl+K` quick-jump palette for searching clients by
 * masked PAN suffix, name, CIN, cases, or switching directly to any CA workbench.
 */
export function CACommandPaletteDialog({
	open,
	onOpenChange,
	partnerId,
	navItems,
	onSelectTab,
	onSelectIndividual,
	onSelectCompany,
	onSelectCase,
}: CACommandPaletteDialogProps) {
	const [query, setQuery] = useState("");
	const [debounced, setDebounced] = useState("");

	useEffect(() => {
		const t = setTimeout(() => setDebounced(query.trim()), 180);
		return () => clearTimeout(t);
	}, [query]);

	const { data: res } = useQuery<QuickSearchResponse>({
		queryKey: [`/api/ca/quick-search/${partnerId}`, debounced],
		queryFn: async () => {
			const r = await fetch(
				`/api/ca/quick-search/${partnerId}?q=${encodeURIComponent(debounced)}`,
				{ credentials: "include" },
			);
			return r.json();
		},
		enabled: open && Boolean(partnerId),
	});

	const matchingNav = navItems.filter(
		(it) =>
			!debounced ||
			it.label.toLowerCase().includes(debounced.toLowerCase()) ||
			it.group.toLowerCase().includes(debounced.toLowerCase()),
	);
	const individuals = res?.data?.individuals || [];
	const companies = res?.data?.companies || [];
	const cases = res?.data?.cases || [];

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				onOpenChange(next);
				if (!next) setQuery("");
			}}
		>
			<DialogContent className="sm:max-w-xl p-0 gap-0 overflow-hidden">
				<DialogHeader className="sr-only">
					<DialogTitle>Quick Jump Search</DialogTitle>
				</DialogHeader>
				<div className="flex items-center gap-2 border-b px-3 py-2.5">
					<Search className="h-4 w-4 text-muted-foreground shrink-0" />
					<Input
						autoFocus
						placeholder="Search client name, masked PAN suffix (e.g. 88J), CIN, or workbench..."
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						className="border-0 shadow-none focus-visible:ring-0 h-8 text-sm px-0"
					/>
					<Badge variant="outline" className="text-[10px] font-mono">
						ESC
					</Badge>
				</div>

				<div className="max-h-[420px] overflow-y-auto p-2 space-y-3 text-xs">
					{individuals.length > 0 && (
						<div className="space-y-1">
							<p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
								Individual / HUF Clients (Open Client 360°)
							</p>
							{individuals.map((ind) => (
								<button
									key={ind.id}
									type="button"
									onClick={() => {
										onOpenChange(false);
										onSelectIndividual(ind);
									}}
									className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-muted text-left"
								>
									<span className="flex items-center gap-2 font-medium">
										<User className="h-3.5 w-3.5 text-blue-600" />
										{ind.fullName}
									</span>
									<span className="flex items-center gap-1.5">
										<Badge variant="outline" className="font-mono text-[10px]">
											{ind.maskedPan}
										</Badge>
										<Badge variant="secondary" className="text-[10px]">
											{ind.taxpayerCategory}
										</Badge>
									</span>
								</button>
							))}
						</div>
					)}

					{companies.length > 0 && (
						<div className="space-y-1">
							<p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
								Company / LLP Entities
							</p>
							{companies.map((co) => (
								<button
									key={co.id}
									type="button"
									onClick={() => {
										onOpenChange(false);
										onSelectCompany(co);
									}}
									className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-muted text-left"
								>
									<span className="flex items-center gap-2 font-medium">
										<Building2 className="h-3.5 w-3.5 text-indigo-600" />
										{co.legalName}
									</span>
									<Badge variant="outline" className="font-mono text-[10px]">
										{co.maskedPan}
									</Badge>
								</button>
							))}
						</div>
					)}

					{cases.length > 0 && (
						<div className="space-y-1">
							<p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
								Active Tax Cases
							</p>
							{cases.map((c) => (
								<button
									key={c.id}
									type="button"
									onClick={() => {
										onOpenChange(false);
										onSelectCase(c.id);
									}}
									className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-muted text-left"
								>
									<span className="flex items-center gap-2 font-medium">
										<Briefcase className="h-3.5 w-3.5 text-emerald-600" />
										{c.itrFormType || "ITR Case"} — AY {c.assessmentYear}
									</span>
									<Badge variant="outline" className="text-[10px]">
										{c.status.replace(/_/g, " ")}
									</Badge>
								</button>
							))}
						</div>
					)}

					{matchingNav.length > 0 && (
						<div className="space-y-1">
							<p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
								Workbenches &amp; Navigation
							</p>
							{matchingNav.slice(0, 8).map((it) => (
								<button
									key={it.value}
									type="button"
									onClick={() => {
										onOpenChange(false);
										onSelectTab(it.value);
									}}
									className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-muted text-left"
								>
									<span className="flex items-center gap-2 font-medium">
										<Zap className="h-3.5 w-3.5 text-amber-500" />
										{it.label}
									</span>
									<span className="text-[10px] text-muted-foreground">
										{it.group}
									</span>
								</button>
							))}
						</div>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
