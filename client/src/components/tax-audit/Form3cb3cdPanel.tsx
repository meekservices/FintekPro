import React, { useState } from "react";
import { Download, Plus, RefreshCw, Trash2 } from "lucide-react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { authedFetch } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { DockLedgerItem } from "./FloatingTrialBalanceDock";

interface Form3cb3cdPanelProps {
	activeTab: "3cb" | "3cd";
	onTabChange: (tab: "3cb" | "3cd") => void;
	clauseGroups: any[];
	ledgers: DockLedgerItem[];
	auditState: any;
	onUpdateAuditState: (next: any) => void;
}

export const Form3cb3cdPanel: React.FC<Form3cb3cdPanelProps> = ({
	activeTab,
	onTabChange,
	clauseGroups,
	ledgers,
	auditState,
	onUpdateAuditState,
}) => {
	const { toast } = useToast();
	const [jumpClause, setJumpClause] = useState("");
	const [openGroup, setOpenGroup] = useState("g1");

	const update3cb = (patch: Record<string, any>) =>
		onUpdateAuditState({
			...auditState,
			form3cb: { ...auditState.form3cb, ...patch },
		});

	const update3cd = (patch: Record<string, any>) =>
		onUpdateAuditState({
			...auditState,
			form3cd: { ...auditState.form3cd, ...patch },
		});

	const handleDownloadDoc = async (format: "pdf" | "docx") => {
		try {
			const r = await authedFetch("/api/tax/cockpit/audit/export/document", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ format, payload: auditState }),
			});
			if (!r.ok) throw new Error("Export failed");
			const blob = await r.blob();
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = `Form3CB3CD_AY${auditState.assessmentYear}.${format}`;
			a.click();
			URL.revokeObjectURL(url);
			toast({ title: `Form 3CB-3CD ${format.toUpperCase()} downloaded` });
		} catch {
			toast({ title: "Export failed", variant: "destructive" });
		}
	};

	const handleImportClause40 = async () => {
		try {
			const r = await authedFetch("/api/tax/cockpit/audit/clause40-from-fs", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ledgers }),
			});
			const json = await r.json();
			if (json?.success) {
				const cy = json.data.currentYear;
				update3cd({
					clause40Ratios: {
						turnover: cy.totalTurnover,
						gpRatioPct: cy.grossProfitRatioPct,
						npRatioPct: cy.netProfitRatioPct,
					},
				});
				toast({
					title: "Clause 40 populated from Financial Statements",
					description: `GP: ${cy.grossProfitRatioPct}% · NP: ${cy.netProfitRatioPct}%`,
				});
			}
		} catch {
			toast({ title: "Unable to compute ratios", variant: "destructive" });
		}
	};

	const allClauses = clauseGroups.flatMap((g) =>
		(g.clauses || []).map((c: any) => ({ ...c, groupId: g.groupId })),
	);

	return (
		<Card className="text-xs">
			<CardHeader className="pb-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<CardTitle className="text-base">
							Form 3CB & Form 3CD Workbench (AY {auditState.assessmentYear})
						</CardTitle>
						<CardDescription className="text-xs">
							Complete 44-clause statutory schema with Clause 22 MSME 43B(h), Clause 36B buyback, and omission/abeyance notices.
						</CardDescription>
					</div>
					<div className="flex flex-wrap gap-2">
						<Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => handleDownloadDoc("pdf")}>
							<Download className="h-3.5 w-3.5" /> PDF
						</Button>
						<Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => handleDownloadDoc("docx")}>
							<Download className="h-3.5 w-3.5" /> Word (.docx)
						</Button>
					</div>
				</div>
			</CardHeader>
			<CardContent>
				<Tabs value={activeTab} onValueChange={(v) => onTabChange(v as "3cb" | "3cd")}>
					<TabsList className="grid grid-cols-2 h-8 mb-3">
						<TabsTrigger value="3cb" className="text-xs">Form 3CB (Audit Report)</TabsTrigger>
						<TabsTrigger value="3cd" className="text-xs">Form 3CD (44 Clauses)</TabsTrigger>
					</TabsList>

					<TabsContent value="3cb" className="space-y-4">
						<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
							<div>
								<Label className="text-xs">Auditor Name *</Label>
								<Input className="h-8 text-xs mt-1" value={auditState.form3cb.auditorName || ""} onChange={(e) => update3cb({ auditorName: e.target.value })} />
							</div>
							<div>
								<Label className="text-xs">ICAI Membership No. *</Label>
								<Input className="h-8 text-xs mt-1" value={auditState.form3cb.membershipNo || ""} onChange={(e) => update3cb({ membershipNo: e.target.value })} />
							</div>
							<div>
								<Label className="text-xs">Firm Reg. No.</Label>
								<Input className="h-8 text-xs mt-1" value={auditState.form3cb.firmRegNo || ""} onChange={(e) => update3cb({ firmRegNo: e.target.value })} />
							</div>
							<div>
								<Label className="text-xs">UDIN (18-digit)</Label>
								<Input className="h-8 text-xs mt-1 font-mono" value={auditState.form3cb.udin || ""} onChange={(e) => update3cb({ udin: e.target.value })} />
							</div>
							<div>
								<Label className="text-xs">Audit Report Signing Date *</Label>
								<Input type="date" className="h-8 text-xs mt-1" value={auditState.form3cb.signingDate || ""} onChange={(e) => update3cb({ signingDate: e.target.value })} />
							</div>
							<div>
								<Label className="text-xs">No. of Branches</Label>
								<Input type="number" className="h-8 text-xs mt-1" value={auditState.form3cb.branchesCount ?? 0} onChange={(e) => update3cb({ branchesCount: Number(e.target.value) || 0 })} />
							</div>
						</div>

						<div>
							<div className="flex justify-between">
								<Label className="text-xs">Clause 3(a) Observations / Discrepancies</Label>
								<span className="text-[10px] text-muted-foreground">
									{(auditState.form3cb.observations3a || "").length} / 2000
								</span>
							</div>
							<Textarea
								maxLength={2000}
								className="mt-1 text-xs"
								rows={3}
								value={auditState.form3cb.observations3a || ""}
								onChange={(e) => update3cb({ observations3a: e.target.value })}
							/>
						</div>

						<div className="space-y-2">
							<div className="flex items-center justify-between">
								<Label className="text-xs font-semibold">Qualifications / Comments Grid</Label>
								<Button
									size="sm"
									variant="outline"
									className="h-7 text-xs gap-1"
									onClick={() =>
										update3cb({
											qualifications: [
												...(auditState.form3cb.qualifications || []),
												{ type: "Disclaimer / Observation", observation: "" },
											],
										})
									}
								>
									<Plus className="h-3 w-3" /> Add Qualification
								</Button>
							</div>
							{(auditState.form3cb.qualifications || []).map((q: any, i: number) => (
								<div key={i} className="p-2 rounded border flex items-start gap-2">
									<Input className="h-7 text-xs w-44" value={q.type} onChange={(e) => { const next = [...auditState.form3cb.qualifications]; next[i] = { ...q, type: e.target.value }; update3cb({ qualifications: next }); }} />
									<Input className="h-7 text-xs flex-1" maxLength={1000} placeholder="Observation (max 1000 chars)" value={q.observation} onChange={(e) => { const next = [...auditState.form3cb.qualifications]; next[i] = { ...q, observation: e.target.value }; update3cb({ qualifications: next }); }} />
									<Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => update3cb({ qualifications: auditState.form3cb.qualifications.filter((_: any, idx: number) => idx !== i) })}>
										<Trash2 className="h-3.5 w-3.5 text-destructive" />
									</Button>
								</div>
							))}
						</div>
					</TabsContent>

					<TabsContent value="3cd" className="space-y-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<Select
								value={jumpClause}
								onValueChange={(val) => {
									setJumpClause(val);
									const match = allClauses.find((c) => c.clauseNo === val);
									if (match) setOpenGroup(match.groupId);
								}}
							>
								<SelectTrigger className="h-8 w-64 text-xs">
									<SelectValue placeholder="Jump to Form 3CD Clause..." />
								</SelectTrigger>
								<SelectContent>
									{allClauses.map((c) => (
										<SelectItem key={c.clauseNo} value={c.clauseNo} className="text-xs">
											Cl. {c.clauseNo} — {c.title}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={handleImportClause40}>
								<RefreshCw className="h-3.5 w-3.5" /> Import Cl. 40 from FS
							</Button>
						</div>

						{/* Key Interactive Fields */}
						<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-3 rounded border bg-muted/20">
							<div>
								<Label className="text-xs">Cl. 10(a) Nature of Business *</Label>
								<Input className="h-7 text-xs mt-1 bg-background" placeholder="e.g. Software Consulting (14001)" value={auditState.form3cd.clause10aNature || ""} onChange={(e) => update3cd({ clause10aNature: e.target.value })} />
							</div>
							<div>
								<Label className="text-xs">Cl. 18 Allowable Depreciation (₹)</Label>
								<Input type="number" className="h-7 text-xs mt-1 bg-background" value={auditState.form3cd.clause18Depreciation || ""} onChange={(e) => update3cd({ clause18Depreciation: Number(e.target.value) || 0 })} />
							</div>
							<div>
								<Label className="text-xs">Cl. 36B Buyback Dividend u/s 2(22)(f) (₹)</Label>
								<Input type="number" className="h-7 text-xs mt-1 bg-background" value={auditState.form3cd.clause36BBuyback || ""} onChange={(e) => update3cd({ clause36BBuyback: Number(e.target.value) || 0 })} />
							</div>
						</div>

						{/* Clause 22 Updated 4-Part MSME Sec 43B(h) */}
						<div className="p-3 rounded border space-y-2">
							<p className="font-semibold text-xs">Clause 22 — MSME Payables & Sec 43B(h) (4-Part Breakdown)</p>
							<div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
								{[
									["interestInadmissible23", "(i) Interest u/s 23 MSMED"],
									["totalPayableMse15", "(ii) Total Payable u/s 15"],
									["paidWithinTime15", "(iii)(a) Paid Within Limit"],
									["notPaidWithinTimeInadmissible", "(iii)(b) Unpaid / Inadmissible"],
								].map(([k, lbl]) => (
									<div key={k}>
										<Label className="text-[10px]">{lbl}</Label>
										<Input
											type="number"
											className="h-7 text-xs mt-1"
											value={auditState.form3cd.clause22Msme?.[k] || ""}
											onChange={(e) =>
												update3cd({
													clause22Msme: {
														interestInadmissible23: 0,
														totalPayableMse15: 0,
														paidWithinTime15: 0,
														notPaidWithinTimeInadmissible: 0,
														...(auditState.form3cd.clause22Msme || {}),
														[k]: Number(e.target.value) || 0,
													},
												})
											}
										/>
									</div>
								))}
							</div>
						</div>

						{/* 4 Accordion Clause Groups */}
						<Accordion type="single" collapsible value={openGroup} onValueChange={setOpenGroup}>
							{clauseGroups.map((group) => (
								<AccordionItem key={group.groupId} value={group.groupId}>
									<AccordionTrigger className="text-xs font-semibold py-2">
										{group.groupTitle}
									</AccordionTrigger>
									<AccordionContent className="space-y-1.5">
										{group.clauses.map((cl: any) => (
											<div key={cl.clauseNo} className="p-2 rounded border flex flex-wrap items-center justify-between gap-2">
												<div>
													<span className="font-mono font-semibold mr-2">Cl. {cl.clauseNo}</span>
													<span>{cl.title}</span>
													{cl.statusNote && (
														<p className="text-[10px] text-amber-700 dark:text-amber-300 mt-0.5">{cl.statusNote}</p>
													)}
												</div>
												<Badge
													variant={cl.status === "OMITTED" ? "secondary" : cl.status === "ABEYANCE" ? "outline" : "default"}
													className="text-[9px]"
												>
													{cl.status === "ACTIVE" ? cl.statutoryRef : cl.status}
												</Badge>
											</div>
										))}
									</AccordionContent>
								</AccordionItem>
							))}
						</Accordion>
					</TabsContent>
				</Tabs>
			</CardContent>
		</Card>
	);
};
