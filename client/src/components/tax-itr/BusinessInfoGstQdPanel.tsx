import React, { useState } from "react";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { authedFetch } from "@/lib/queryClient";

interface GstRow {
	id: string;
	gstin: string;
	state: string;
	gstReturnTurnover: number;
	aisGstTurnover: number;
}

interface QdRow {
	id: string;
	itemName: string;
	unit: string;
	openingStock: number;
	purchases: number;
	sales: number;
	closingStock: number;
}

const fmt = (v: number) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;

interface BusinessInfoGstQdPanelProps {
	itrTurnover: number;
}

export const BusinessInfoGstQdPanel: React.FC<BusinessInfoGstQdPanelProps> = ({
	itrTurnover,
}) => {
	const [commencementDate, setCommencementDate] = useState("");
	const [isIfscUnit, setIsIfscUnit] = useState(false);

	const [gstRows, setGstRows] = useState<GstRow[]>([]);
	const [gstRecon, setGstRecon] = useState<any | null>(null);

	const [qdTrading, setQdTrading] = useState<QdRow[]>([]);

	const runGstRecon = async (nextRows: GstRow[]) => {
		try {
			const r = await authedFetch("/api/tax/cockpit/reconcile-gst-turnover", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ entries: nextRows, itrReportedTurnover: itrTurnover }),
			});
			const json = await r.json();
			if (json?.success) setGstRecon(json.data);
		} catch {
			// ignore transient error
		}
	};

	return (
		<Card>
			<CardHeader className="pb-3">
				<CardTitle className="text-base">
					Business Information, Multi-GSTIN Reconciliation & Schedule QD
				</CardTitle>
				<CardDescription className="text-xs">
					Statutory registration metadata, AIS–GST turnover diff, and Quantitative Details (20-row ITR JSON cap enforced).
				</CardDescription>
			</CardHeader>
			<CardContent className="text-xs">
				<Tabs defaultValue="basic">
					<TabsList className="grid grid-cols-3 h-8">
						<TabsTrigger value="basic" className="text-xs">Basic Info</TabsTrigger>
						<TabsTrigger value="gst" className="text-xs">GST & AIS-GST Diff</TabsTrigger>
						<TabsTrigger value="qd" className="text-xs">Schedule QD</TabsTrigger>
					</TabsList>

					<TabsContent value="basic" className="mt-3 space-y-3">
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
							<div>
								<Label className="text-xs">Date of Commencement of Business</Label>
								<Input
									type="date"
									className="h-8 text-xs mt-1"
									value={commencementDate}
									onChange={(e) => setCommencementDate(e.target.value)}
								/>
							</div>
							<div className="flex items-center gap-2 pt-5">
								<Checkbox checked={isIfscUnit} onCheckedChange={(c) => setIsIfscUnit(!!c)} />
								<Label className="text-xs">IFSC / SEZ Unit claiming deduction u/s 80LA(1A)</Label>
							</div>
						</div>
					</TabsContent>

					<TabsContent value="gst" className="mt-3 space-y-3">
						<div className="flex items-center justify-between">
							<Button
								size="sm"
								variant="outline"
								className="h-7 text-xs gap-1"
								onClick={() =>
									setGstRows((p) => [
										...p,
										{ id: `gst_${Date.now()}`, gstin: "", state: "", gstReturnTurnover: 0, aisGstTurnover: 0 },
									])
								}
							>
								<Plus className="h-3 w-3" /> Add GSTIN
							</Button>
							{gstRows.length > 0 && (
								<Button size="sm" className="h-7 text-xs" onClick={() => runGstRecon(gstRows)}>
									Reconcile vs AIS & P&L
								</Button>
							)}
						</div>

						{gstRows.length > 0 && (
							<div className="border rounded overflow-x-auto">
								<table className="w-full min-w-[560px]">
									<thead className="bg-muted">
										<tr>
											<th className="p-2 text-left">GSTIN</th>
											<th className="p-2 text-left">State</th>
											<th className="p-2 text-right">GST Return Turnover</th>
											<th className="p-2 text-right">AIS-GST Turnover</th>
											<th className="p-2 w-8" />
										</tr>
									</thead>
									<tbody>
										{gstRows.map((row, idx) => (
											<tr key={row.id} className="border-t">
												<td className="p-2"><Input className="h-7 text-xs font-mono uppercase" placeholder="27ABCDE1234F1Z5" value={row.gstin} onChange={(e) => { const next = [...gstRows]; next[idx] = { ...row, gstin: e.target.value.toUpperCase() }; setGstRows(next); }} /></td>
												<td className="p-2"><Input className="h-7 text-xs" placeholder="State" value={row.state} onChange={(e) => { const next = [...gstRows]; next[idx] = { ...row, state: e.target.value }; setGstRows(next); }} /></td>
												<td className="p-2"><Input type="number" className="h-7 text-xs text-right" value={row.gstReturnTurnover || ""} onChange={(e) => { const next = [...gstRows]; next[idx] = { ...row, gstReturnTurnover: Number(e.target.value) || 0 }; setGstRows(next); }} /></td>
												<td className="p-2"><Input type="number" className="h-7 text-xs text-right" value={row.aisGstTurnover || ""} onChange={(e) => { const next = [...gstRows]; next[idx] = { ...row, aisGstTurnover: Number(e.target.value) || 0 }; setGstRows(next); }} /></td>
												<td className="p-2">
													<Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setGstRows((p) => p.filter((x) => x.id !== row.id))}>
														<Trash2 className="h-3.5 w-3.5 text-destructive" />
													</Button>
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}

						{gstRecon && (
							<div className="p-2.5 rounded border bg-muted/30 flex flex-wrap items-center justify-between gap-2">
								<span>
									GST Return: <strong>{fmt(gstRecon.totalGstReturn)}</strong> · AIS-GST:{" "}
									<strong>{fmt(gstRecon.totalAisGst)}</strong> · ITR P&L:{" "}
									<strong>{fmt(gstRecon.itrReportedTurnover)}</strong>
								</span>
								<Badge variant={gstRecon.hasHighVariance ? "destructive" : "secondary"}>
									Variance vs ITR: {fmt(gstRecon.varianceVsItr)}
								</Badge>
							</div>
						)}
					</TabsContent>

					<TabsContent value="qd" className="mt-3 space-y-3">
						{qdTrading.length > 20 && (
							<Alert className="py-2 border-red-400 bg-red-50 dark:bg-red-950/30">
								<AlertTriangle className="h-4 w-4 text-red-600" />
								<AlertDescription className="text-xs">
									Entries highlighted in red exceed the CBDT 20-row ITR JSON limit per table and will not be included in JSON export.
								</AlertDescription>
							</Alert>
						)}
						<Button
							size="sm"
							variant="outline"
							className="h-7 text-xs gap-1"
							onClick={() =>
								setQdTrading((p) => [
									...p,
									{ id: `qd_${Date.now()}`, itemName: "", unit: "Nos", openingStock: 0, purchases: 0, sales: 0, closingStock: 0 },
								])
							}
						>
							<Plus className="h-3 w-3" /> Add Trading Item
						</Button>

						{qdTrading.length > 0 && (
							<div className="border rounded overflow-x-auto">
								<table className="w-full min-w-[560px]">
									<thead className="bg-muted">
										<tr>
											<th className="p-2 text-left">#</th>
											<th className="p-2 text-left">Item</th>
											<th className="p-2 text-left">Unit</th>
											<th className="p-2 text-right">Opening</th>
											<th className="p-2 text-right">Purchases</th>
											<th className="p-2 text-right">Sales</th>
											<th className="p-2 text-right">Closing</th>
											<th className="p-2 w-8" />
										</tr>
									</thead>
									<tbody>
										{qdTrading.map((row, idx) => (
											<tr key={row.id} className={`border-t ${idx >= 20 ? "bg-red-50 dark:bg-red-950/40" : ""}`}>
												<td className="p-2 font-mono">{idx + 1}</td>
												<td className="p-2"><Input className="h-7 text-xs" value={row.itemName} onChange={(e) => { const next = [...qdTrading]; next[idx] = { ...row, itemName: e.target.value }; setQdTrading(next); }} /></td>
												<td className="p-2"><Input className="h-7 text-xs w-16" value={row.unit} onChange={(e) => { const next = [...qdTrading]; next[idx] = { ...row, unit: e.target.value }; setQdTrading(next); }} /></td>
												<td className="p-2"><Input type="number" className="h-7 text-xs w-20 text-right" value={row.openingStock || ""} onChange={(e) => { const next = [...qdTrading]; next[idx] = { ...row, openingStock: Number(e.target.value) || 0 }; setQdTrading(next); }} /></td>
												<td className="p-2"><Input type="number" className="h-7 text-xs w-20 text-right" value={row.purchases || ""} onChange={(e) => { const next = [...qdTrading]; next[idx] = { ...row, purchases: Number(e.target.value) || 0 }; setQdTrading(next); }} /></td>
												<td className="p-2"><Input type="number" className="h-7 text-xs w-20 text-right" value={row.sales || ""} onChange={(e) => { const next = [...qdTrading]; next[idx] = { ...row, sales: Number(e.target.value) || 0 }; setQdTrading(next); }} /></td>
												<td className="p-2"><Input type="number" className="h-7 text-xs w-20 text-right" value={row.closingStock || ""} onChange={(e) => { const next = [...qdTrading]; next[idx] = { ...row, closingStock: Number(e.target.value) || 0 }; setQdTrading(next); }} /></td>
												<td className="p-2">
													<Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setQdTrading((p) => p.filter((x) => x.id !== row.id))}>
														<Trash2 className="h-3.5 w-3.5 text-destructive" />
													</Button>
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}
					</TabsContent>
				</Tabs>
			</CardContent>
		</Card>
	);
};
