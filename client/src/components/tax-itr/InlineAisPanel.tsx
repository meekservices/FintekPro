import React, { useState } from "react";
import { AlertCircle, ArrowDownLeft, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export interface InlineAisEntry {
	id: string;
	label: string;
	source: string;
	amount: number;
	currentValue: number;
	onAutoFill: (amount: number) => void;
}

interface InlineAisPanelProps {
	title?: string;
	entries: InlineAisEntry[];
	hasStaleUpdate?: boolean;
	lastSyncedLabel?: string;
}

export const InlineAisPanel: React.FC<InlineAisPanelProps> = ({
	title = "AIS / Form 26AS Reference",
	entries,
	hasStaleUpdate = false,
	lastSyncedLabel,
}) => {
	const [open, setOpen] = useState(true);
	const fmt = (v: number) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;

	const hasAnyData = entries.some((e) => e.amount > 0);

	return (
		<Card className="border-blue-200 dark:border-blue-800/70 bg-blue-50/40 dark:bg-blue-950/20">
			<CardHeader className="py-2.5 px-4">
				<div className="flex items-center justify-between gap-2">
					<CardTitle className="text-sm flex items-center gap-2">
						<RefreshCw className="h-3.5 w-3.5 text-blue-600" />
						<span>{title}</span>
						{hasStaleUpdate && (
							<Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200 text-[10px]">
								<AlertCircle className="h-3 w-3 mr-1" /> AIS Updated
							</Badge>
						)}
					</CardTitle>
					<div className="flex items-center gap-2">
						{lastSyncedLabel && (
							<span className="text-[10px] text-muted-foreground hidden sm:inline">
								Synced: {lastSyncedLabel}
							</span>
						)}
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className="h-6 w-6"
							onClick={() => setOpen((p) => !p)}
						>
							{open ? (
								<ChevronUp className="h-3.5 w-3.5" />
							) : (
								<ChevronDown className="h-3.5 w-3.5" />
							)}
						</Button>
					</div>
				</div>
			</CardHeader>
			{open && (
				<CardContent className="px-4 pb-3 pt-0 space-y-2">
					{!hasAnyData ? (
						<p className="text-xs text-muted-foreground">
							No synced AIS/26AS entries detected for this head yet. Pull portal
							data from the Cockpit or upload Form 16 / AIS JSON to auto-fill.
						</p>
					) : (
						<div className="divide-y rounded-md border bg-background">
							{entries.map((entry) => {
								const diff = entry.amount - entry.currentValue;
								return (
									<div
										key={entry.id}
										className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
									>
										<div className="min-w-0">
											<p className="font-medium truncate">{entry.label}</p>
											<p className="text-[10px] text-muted-foreground">
												{entry.source} · Portal: {fmt(entry.amount)} · Form:{" "}
												{fmt(entry.currentValue)}
												{diff !== 0 && (
													<span className="ml-1 text-amber-600 font-medium">
														(Diff: {diff > 0 ? "+" : ""}
														{fmt(diff)})
													</span>
												)}
											</p>
										</div>
										<Button
											type="button"
											size="sm"
											variant={diff !== 0 ? "default" : "outline"}
											className="h-6 text-[11px] gap-1 shrink-0"
											disabled={entry.amount <= 0 || diff === 0}
											onClick={() => entry.onAutoFill(entry.amount)}
										>
											<ArrowDownLeft className="h-3 w-3" /> Auto Fill
										</Button>
									</div>
								);
							})}
						</div>
					)}
				</CardContent>
			)}
		</Card>
	);
};
