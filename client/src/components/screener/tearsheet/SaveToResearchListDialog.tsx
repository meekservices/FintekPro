import React, { useState } from "react";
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
import { Badge } from "@/components/ui/badge";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Loader2, BookmarkPlus, FolderPlus, Briefcase } from "lucide-react";

export interface ResearchListTargetItem {
	id: string;
	symbol: string;
	name: string;
	instrumentType: string;
	isin?: string | null;
	currentPrice?: number | string | null;
	targetPrice?: number | string | null;
	upsidePercent?: number | string | null;
	fScore?: number | null;
	themeBadge?: string | null;
	notes?: string;
}

export interface SaveToResearchListDialogProps {
	items: ResearchListTargetItem[];
	isOpen: boolean;
	onClose: () => void;
}

export function SaveToResearchListDialog({
	items,
	isOpen,
	onClose,
}: SaveToResearchListDialogProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();
	const [mode, setMode] = useState<"existing" | "new">("existing");
	const [selectedListId, setSelectedListId] = useState<string>("");
	const [newListName, setNewListName] = useState<string>("");
	const [newListDesc, setNewListDesc] = useState<string>("");
	const [createProposalAfter, setCreateProposalAfter] = useState<boolean>(false);
	const [prospectName, setProspectName] = useState<string>("Valued Client");
	const [investmentAmount, setInvestmentAmount] = useState<string>("500000");

	const { data: listsRes, isLoading: listsLoading } = useQuery<{
		success: boolean;
		lists: Array<{
			id: string;
			name: string;
			universeType: string;
			itemCount: number;
		}>;
	}>({
		queryKey: ["/api/research-lists"],
		enabled: isOpen,
		staleTime: 30_000,
	});

	const lists = listsRes?.lists ?? [];

	const saveMutation = useMutation({
		mutationFn: async () => {
			if (items.length === 0) throw new Error("No instruments selected");

			let targetListId = selectedListId;
			if (mode === "new" || lists.length === 0) {
				if (!newListName.trim()) {
					throw new Error("Please enter a Research List name");
				}
				const universe =
					items[0].instrumentType === "stock"
						? "STOCK"
						: items[0].instrumentType === "mutual_fund"
							? "MF"
							: "MIXED";

				const created = await apiRequest("/api/research-lists/screener/save-to-list", "POST", {
					name: newListName.trim(),
					description: newListDesc.trim() || `Saved from FintekPro Screener (${items.length} instrument${items.length > 1 ? "s" : ""})`,
					universe,
					filters: {},
					instruments: items.map((it) => ({
						id: it.id || it.symbol,
						type: it.instrumentType,
						name: it.name,
						symbol: it.symbol,
						isin: it.isin || undefined,
						currentPrice: it.currentPrice ? Number(it.currentPrice) : undefined,
					})),
				});
				targetListId = created?.list?.id;
			} else {
				if (!targetListId) {
					throw new Error("Please select a Research List");
				}
				for (const it of items) {
					await apiRequest(`/api/research-lists/${targetListId}/items`, "POST", {
						instrumentId: it.id || it.symbol,
						instrumentType: it.instrumentType || "stock",
						instrumentName: it.name,
						instrumentSymbol: it.symbol,
						instrumentIsin: it.isin || undefined,
						targetPrice: it.targetPrice != null ? String(it.targetPrice) : undefined,
						upsidePercent: it.upsidePercent != null ? String(it.upsidePercent) : undefined,
						fScore: it.fScore ?? undefined,
						themeBadge: it.themeBadge ?? undefined,
						addedSource: "screener",
						notes: it.notes || undefined,
						snapshotMetrics: {
							currentPrice: it.currentPrice ? Number(it.currentPrice) : undefined,
						},
					});
				}
			}

			let proposalCreated = false;
			if (createProposalAfter && targetListId) {
				await apiRequest(`/api/research-lists/${targetListId}/create-proposal`, "POST", {
					prospectName: prospectName.trim() || "Valued Client",
					investmentAmount: Number(investmentAmount) || 500000,
				});
				proposalCreated = true;
			}

			return { targetListId, proposalCreated };
		},
		onSuccess: ({ proposalCreated }) => {
			queryClient.invalidateQueries({ queryKey: ["/api/research-lists"] });
			toast({
				title: proposalCreated
					? "Saved to Research List & Proposal Drafted"
					: "Saved to Research List",
				description: proposalCreated
					? `Added ${items.length} instrument(s) and created a client proposal draft.`
					: `Added ${items.length} instrument(s) to your Research Workspace.`,
			});
			setNewListName("");
			setNewListDesc("");
			onClose();
		},
		onError: (err: Error) => {
			toast({
				title: "Could Not Save",
				description: err.message || "Sign in as an agent/advisor to save to Research Lists.",
				variant: "destructive",
			});
		},
	});

	if (items.length === 0) return null;

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-w-lg w-[94vw] p-5 space-y-4">
				<DialogHeader>
					<DialogTitle className="text-base font-bold flex items-center gap-2">
						<BookmarkPlus className="h-4 w-4 text-primary" />
						Save to Research List & Proposal
					</DialogTitle>
					<DialogDescription className="text-xs text-muted-foreground">
						Persist selected Screener instruments directly into your Research Workspace or convert into a client proposal draft.
					</DialogDescription>
				</DialogHeader>

				<div className="flex flex-wrap gap-1.5 p-2.5 rounded-lg bg-muted/40 border">
					{items.map((it) => (
						<Badge key={`${it.instrumentType}-${it.symbol}`} variant="secondary" className="text-[10px] font-mono">
							{it.symbol} · {it.name.slice(0, 22)}
						</Badge>
					))}
				</div>

				<div className="flex gap-2">
					<Button
						type="button"
						variant={mode === "existing" ? "secondary" : "outline"}
						size="sm"
						className="h-7 text-xs flex-1"
						disabled={lists.length === 0}
						onClick={() => setMode("existing")}
					>
						Existing List ({lists.length})
					</Button>
					<Button
						type="button"
						variant={mode === "new" || lists.length === 0 ? "secondary" : "outline"}
						size="sm"
						className="h-7 text-xs flex-1"
						onClick={() => setMode("new")}
					>
						<FolderPlus className="h-3.5 w-3.5 mr-1" />
						New Research List
					</Button>
				</div>

				{mode === "existing" && lists.length > 0 ? (
					<div className="space-y-1.5">
						<Label className="text-xs">Select Research List</Label>
						{listsLoading ? (
							<div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
								<Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading lists...
							</div>
						) : (
							<select
								className="w-full h-9 text-xs border rounded-md px-2.5 bg-background"
								value={selectedListId}
								onChange={(e) => setSelectedListId(e.target.value)}
							>
								<option value="">— Choose a list —</option>
								{lists.map((l) => (
									<option key={l.id} value={l.id}>
										{l.name} ({l.universeType} · {l.itemCount} items)
									</option>
								))}
							</select>
						)}
					</div>
				) : (
					<div className="space-y-2.5">
						<div className="space-y-1">
							<Label className="text-xs">New List Name</Label>
							<Input
								placeholder="e.g., Q4 Quality Compounders"
								className="h-8 text-xs"
								value={newListName}
								onChange={(e) => setNewListName(e.target.value)}
							/>
						</div>
						<div className="space-y-1">
							<Label className="text-xs">Thesis / Notes (Optional)</Label>
							<Input
								placeholder="High ROCE + Clean Beneish M-Score basket"
								className="h-8 text-xs"
								value={newListDesc}
								onChange={(e) => setNewListDesc(e.target.value)}
							/>
						</div>
					</div>
				)}

				<div className="border rounded-lg p-3 space-y-2.5 bg-muted/20">
					<label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
						<input
							type="checkbox"
							checked={createProposalAfter}
							onChange={(e) => setCreateProposalAfter(e.target.checked)}
							className="h-3.5 w-3.5 accent-primary"
						/>
						<Briefcase className="h-3.5 w-3.5 text-primary" />
						<span>Also draft a Client Proposal from this list</span>
					</label>
					{createProposalAfter && (
						<div className="grid grid-cols-2 gap-2 pt-1">
							<div className="space-y-1">
								<Label className="text-[10px]">Client / Prospect Name</Label>
								<Input
									className="h-7 text-xs"
									value={prospectName}
									onChange={(e) => setProspectName(e.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<Label className="text-[10px]">Target Investment (₹)</Label>
								<Input
									type="number"
									className="h-7 text-xs"
									value={investmentAmount}
									onChange={(e) => setInvestmentAmount(e.target.value)}
								/>
							</div>
						</div>
					)}
				</div>

				<div className="flex justify-end gap-2 pt-1">
					<Button type="button" variant="ghost" size="sm" onClick={onClose}>
						Cancel
					</Button>
					<Button
						type="button"
						size="sm"
						disabled={saveMutation.isPending}
						onClick={() => saveMutation.mutate()}
					>
						{saveMutation.isPending ? (
							<Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
						) : (
							<BookmarkPlus className="h-3.5 w-3.5 mr-1" />
						)}
						{createProposalAfter ? "Save & Draft Proposal" : "Save to List"}
					</Button>
				</div>
			</DialogContent>
		</Dialog>
	);
}
