import React, { useState } from "react";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { authedFetch } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

export interface DepBlockRow {
	id: string;
	blockName: string;
	ratePercent: number;
	openingWdv: number;
	sec115BacAdjustment: number;
	goodwillExclusion: number;
	additionsGe180Days: number;
	additionsLt180Days: number;
	saleValue: number;
	disposalFromLt180Days: boolean;
	additionalDepEligible: boolean;
}

const fmt = (v: number) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;

interface Sec32DepreciationWorkbenchProps {
	onSyncDepreciationTotal?: (totalDep: number) => void;
}

export const Sec32DepreciationWorkbench: React.FC<Sec32DepreciationWorkbenchProps> = ({
	onSyncDepreciationTotal,
}) => {
	const { toast } = useToast();
	const [blocks, setBlocks] = useState<DepBlockRow[]>([
		{
			id: "blk_1",
			blockName: "Computers & Software (40%)",
			ratePercent: 40,
			openingWdv: 0,
			sec115BacAdjustment: 0,
			goodwillExclusion: 0,
			additionsGe180Days: 0,
			additionsLt180Days: 0,
			saleValue: 0,
			disposalFromLt180Days: false,
			additionalDepEligible: false,
		},
	]);
	const [result, setResult] = useState<any | null>(null);

	const recalculate = async (nextBlocks: DepBlockRow[]) => {
		try {
			const r = await authedFetch("/api/tax/cockpit/depreciation-sec32", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ blocks: nextBlocks }),
			});
			const json = await r.json();
			if (json?.success) setResult(json.data);
		} catch {
			// keep existing result
		}
	};

	const updateField = (idx: number, patch: Partial<DepBlockRow>) => {
		const next = [...blocks];
		next[idx] = { ...next[idx], ...patch };
		setBlocks(next);
	};

	return (
		<Card>
			<CardHeader className="pb-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<CardTitle className="text-base">
							Sec 32 Income-Tax Depreciation Engine (4-Table Block WDV)
						</CardTitle>
						<CardDescription className="text-xs">
							Opening WDV, Additions (≥180 vs &lt;180 days), Disposals, and Closing WDV with Sec 50 STCG detection.
						</CardDescription>
					</div>
					<div className="flex gap-2">
						<Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => recalculate(blocks)}>
							<RefreshCw className="h-3.5 w-3.5" /> Calculate
						</Button>
						<Button
							size="sm"
							variant="outline"
							className="h-8 text-xs gap-1"
							onClick={() =>
								setBlocks((prev) => [
									...prev,
									{
										id: `blk_${Date.now()}`,
										blockName: "Plant & Machinery (15%)",
										ratePercent: 15,
										openingWdv: 0,
										sec115BacAdjustment: 0,
										goodwillExclusion: 0,
										additionsGe180Days: 0,
										additionsLt180Days: 0,
										saleValue: 0,
										disposalFromLt180Days: false,
										additionalDepEligible: false,
									},
								])
							}
						>
							<Plus className="h-3.5 w-3.5" /> Add Block
						</Button>
					</div>
				</div>
			</CardHeader>
			<CardContent className="space-y-3 text-xs">
				<Tabs defaultValue="opening">
					<TabsList className="grid grid-cols-4 h-8 text-xs">
						<TabsTrigger value="opening" className="text-xs">1. Opening WDV</TabsTrigger>
						<TabsTrigger value="additions" className="text-xs">2. Additions</TabsTrigger>
						<TabsTrigger value="disposals" className="text-xs">3. Disposals</TabsTrigger>
						<TabsTrigger value="closing" className="text-xs">4. Closing WDV</TabsTrigger>
					</TabsList>

					<TabsContent value="opening" className="mt-3 overflow-x-auto border rounded">
						<table className="w-full min-w-[600px]">
							<thead className="bg-muted">
								<tr>
									<th className="p-2 text-left">Block of Assets</th>
									<th className="p-2 text-right">Rate %</th>
									<th className="p-2 text-right">Opening WDV</th>
									<th className="p-2 text-right">115BAC Adj.</th>
									<th className="p-2 text-right">Goodwill Excl.</th>
									<th className="p-2 w-8" />
								</tr>
							</thead>
							<tbody>
								{blocks.map((b, i) => (
									<tr key={b.id} className="border-t">
										<td className="p-2"><Input className="h-7 text-xs" value={b.blockName} onChange={(e) => updateField(i, { blockName: e.target.value })} /></td>
										<td className="p-2"><Input type="number" className="h-7 text-xs w-16 ml-auto text-right" value={b.ratePercent} onChange={(e) => updateField(i, { ratePercent: Number(e.target.value) || 0 })} /></td>
										<td className="p-2"><Input type="number" className="h-7 text-xs w-28 ml-auto text-right" value={b.openingWdv || ""} onChange={(e) => updateField(i, { openingWdv: Number(e.target.value) || 0 })} /></td>
										<td className="p-2"><Input type="number" className="h-7 text-xs w-24 ml-auto text-right" value={b.sec115BacAdjustment || ""} onChange={(e) => updateField(i, { sec115BacAdjustment: Number(e.target.value) || 0 })} /></td>
										<td className="p-2"><Input type="number" className="h-7 text-xs w-24 ml-auto text-right" value={b.goodwillExclusion || ""} onChange={(e) => updateField(i, { goodwillExclusion: Number(e.target.value) || 0 })} /></td>
										<td className="p-2">
											<Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setBlocks((p) => p.filter((x) => x.id !== b.id))}>
												<Trash2 className="h-3.5 w-3.5 text-destructive" />
											</Button>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</TabsContent>

					<TabsContent value="additions" className="mt-3 overflow-x-auto border rounded">
						<table className="w-full min-w-[520px]">
							<thead className="bg-muted">
								<tr>
									<th className="p-2 text-left">Block</th>
									<th className="p-2 text-right">≥180 Days (Full Rate)</th>
									<th className="p-2 text-right">&lt;180 Days (Half Rate)</th>
									<th className="p-2 text-center">Addl. Dep (20%)</th>
								</tr>
							</thead>
							<tbody>
								{blocks.map((b, i) => (
									<tr key={b.id} className="border-t">
										<td className="p-2 font-medium">{b.blockName}</td>
										<td className="p-2"><Input type="number" className="h-7 text-xs w-28 ml-auto text-right" value={b.additionsGe180Days || ""} onChange={(e) => updateField(i, { additionsGe180Days: Number(e.target.value) || 0 })} /></td>
										<td className="p-2"><Input type="number" className="h-7 text-xs w-28 ml-auto text-right" value={b.additionsLt180Days || ""} onChange={(e) => updateField(i, { additionsLt180Days: Number(e.target.value) || 0 })} /></td>
										<td className="p-2 text-center">
											<Checkbox checked={b.additionalDepEligible} onCheckedChange={(c) => updateField(i, { additionalDepEligible: !!c })} />
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</TabsContent>

					<TabsContent value="disposals" className="mt-3 overflow-x-auto border rounded">
						<table className="w-full min-w-[480px]">
							<thead className="bg-muted">
								<tr>
									<th className="p-2 text-left">Block</th>
									<th className="p-2 text-right">Sale / Disposal Value</th>
									<th className="p-2 text-center">Out of &lt;180 Days Purchases?</th>
								</tr>
							</thead>
							<tbody>
								{blocks.map((b, i) => (
									<tr key={b.id} className="border-t">
										<td className="p-2 font-medium">{b.blockName}</td>
										<td className="p-2"><Input type="number" className="h-7 text-xs w-32 ml-auto text-right" value={b.saleValue || ""} onChange={(e) => updateField(i, { saleValue: Number(e.target.value) || 0 })} /></td>
										<td className="p-2 text-center">
											<Checkbox checked={b.disposalFromLt180Days} onCheckedChange={(c) => updateField(i, { disposalFromLt180Days: !!c })} />
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</TabsContent>

					<TabsContent value="closing" className="mt-3 space-y-3">
						{!result ? (
							<div className="p-4 text-center text-muted-foreground border rounded">
								Click <strong>Calculate</strong> to compute allowable depreciation and closing WDV across all blocks.
							</div>
						) : (
							<>
								<div className="overflow-x-auto border rounded">
									<table className="w-full min-w-[600px]">
										<thead className="bg-muted">
											<tr>
												<th className="p-2 text-left">Block</th>
												<th className="p-2 text-right">Full Dep</th>
												<th className="p-2 text-right">Half Dep</th>
												<th className="p-2 text-right">Total Dep</th>
												<th className="p-2 text-right">Closing WDV</th>
												<th className="p-2 text-right">Sec 50 STCG</th>
											</tr>
										</thead>
										<tbody>
											{result.blocks.map((r: any) => (
												<tr key={r.id} className="border-t">
													<td className="p-2 font-medium">{r.blockName}</td>
													<td className="p-2 text-right font-mono">{fmt(r.depreciationFullRate)}</td>
													<td className="p-2 text-right font-mono">{fmt(r.depreciationHalfRate)}</td>
													<td className="p-2 text-right font-mono font-semibold">{fmt(r.totalAllowableDepreciation)}</td>
													<td className="p-2 text-right font-mono">{fmt(r.closingWdv)}</td>
													<td className="p-2 text-right font-mono">{fmt(r.sec50ShortTermCapitalGain)}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
								<div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded border bg-muted/30">
									<div className="flex items-center gap-3">
										<Badge>Allowable Dep: {fmt(result.totalAllowableDepreciation)}</Badge>
										<Badge variant="outline">Closing WDV: {fmt(result.totalClosingWdv)}</Badge>
									</div>
									{onSyncDepreciationTotal && (
										<Button
											size="sm"
											className="h-7 text-xs"
											onClick={() => {
												onSyncDepreciationTotal(result.totalAllowableDepreciation);
												toast({
													title: "Synced to P&L",
													description: `Depreciation set to ${fmt(result.totalAllowableDepreciation)}.`,
												});
											}}
										>
											Sync to P&L
										</Button>
									)}
								</div>
							</>
						)}
					</TabsContent>
				</Tabs>
			</CardContent>
		</Card>
	);
};
