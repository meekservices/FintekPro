import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, CheckCircle2, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { authedFetch } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
	FloatingTrialBalanceDock,
	type DockLedgerItem,
} from "@/components/tax-audit/FloatingTrialBalanceDock";
import { DualFinancialStatementsPanel } from "@/components/tax-audit/DualFinancialStatementsPanel";
import { Form3cb3cdPanel } from "@/components/tax-audit/Form3cb3cdPanel";
import { AuditReviewGatePanel } from "@/components/tax-audit/AuditReviewGatePanel";

export default function TaxAuditWorkbenchPage(): React.ReactElement {
	const [, navigate] = useLocation();
	const { toast } = useToast();

	const [pipelineMode, setPipelineMode] = useState<"audit" | "business">("audit");
	const [activeStep, setActiveStep] = useState(1);
	const [formTab, setFormTab] = useState<"3cb" | "3cd">("3cb");

	const [ledgers, setLedgers] = useState<DockLedgerItem[]>([]);
	const [financials, setFinancials] = useState<any | null>(null);
	const [clauseGroups, setClauseGroups] = useState<any[]>([]);
	const [validation, setValidation] = useState<any | null>(null);

	const [auditState, setAuditState] = useState<any>({
		assesseeName: "Assessee",
		pan: "",
		assessmentYear: "2026-27",
		form3cb: {
			branchesCount: 0,
			statementType: "PROFIT_AND_LOSS",
			observations3a: "",
			auditorName: "",
			membershipNo: "",
			firmRegNo: "",
			udin: "",
			signingDate: "",
			qualifications: [],
		},
		form3cd: {
			clause8Section: "44AB(a)",
			clause10aNature: "",
			clause18Depreciation: 0,
			clause36BBuyback: 0,
			clause22Msme: {
				interestInadmissible23: 0,
				totalPayableMse15: 0,
				paidWithinTime15: 0,
				notPaidWithinTimeInadmissible: 0,
			},
			clause40Ratios: { turnover: 0, gpRatioPct: 0, npRatioPct: 0 },
		},
	});

	// Step 6 Auditor Applicability Matrix (ITR Business mode)
	const [books44AA, setBooks44AA] = useState(true);
	const [presumptiveOnly, setPresumptiveOnly] = useState(false);
	const [audit44AB, setAudit44AB] = useState(true);
	const [tp92E, setTp92E] = useState(false);

	useEffect(() => {
		authedFetch("/api/tax/cockpit/audit/clauses")
			.then((r) => r.json())
			.then((json) => {
				if (json?.success) setClauseGroups(json.data);
			})
			.catch(() => {});
	}, []);

	useEffect(() => {
		authedFetch("/api/tax/cockpit/audit/validate", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(auditState),
		})
			.then((r) => r.json())
			.then((json) => {
				if (json?.success) setValidation(json.data);
			})
			.catch(() => {});
	}, [auditState]);

	const handleTbUpload = async (file: File) => {
		try {
			const fd = new FormData();
			fd.append("file", file);
			const r = await authedFetch("/api/tax/cockpit/audit/parse-trial-balance", {
				method: "POST",
				body: fd,
			});
			const json = await r.json();
			if (json?.success) {
				setLedgers(json.data.ledgers || []);
				setFinancials(json.data.financials || null);
				toast({
					title: `Imported ${json.data.ledgers.length} Trial Balance ledgers`,
					description: "Auto-mapped to Schedule III & ITR-3 Part A.",
				});
				setActiveStep(2);
			}
		} catch {
			toast({
				title: "Trial Balance Import Failed",
				description: "Upload a valid CSV, XLSX, or JSON file.",
				variant: "destructive",
			});
		}
	};

	const handleRemapLedger = async (ledgerId: string, schedule3Group: string) => {
		const next = ledgers.map((l) =>
			l.id === ledgerId ? { ...l, schedule3Group } : l,
		);
		setLedgers(next);
		try {
			const r = await authedFetch("/api/tax/cockpit/audit/dual-financials", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ledgers: next }),
			});
			const json = await r.json();
			if (json?.success) setFinancials(json.data);
		} catch {
			// keep local remap
		}
	};

	const steps =
		pipelineMode === "audit"
			? [
					{ id: 1, title: "1. Trial Balance" },
					{ id: 2, title: "2. Schedule III FS" },
					{ id: 3, title: "3. ITR Part A" },
					{ id: 4, title: "4. Form 3CB-3CD & Review" },
				]
			: [
					{ id: 1, title: "1. Trial Balance" },
					{ id: 2, title: "2. Schedule III FS" },
					{ id: 3, title: "3. ITR Part A" },
					{ id: 4, title: "4. Form 3CB-3CD" },
					{ id: 5, title: "5. Business Info" },
					{ id: 6, title: "6. Auditor Matrix" },
				];

	return (
		<div
			className="container mx-auto p-4 sm:p-6 space-y-5 max-w-7xl pb-24"
			data-testid="page-tax-audit-workbench"
		>
			{/* Header */}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<Button
						variant="ghost"
						size="icon"
						onClick={() => navigate("/tax/itr/dashboard")}
					>
						<ArrowLeft className="h-5 w-5" />
					</Button>
					<div>
						<h1 className="text-xl sm:text-2xl font-bold">
							Tax Audit & Financial Statements Workbench
						</h1>
						<p className="text-xs text-muted-foreground">
							Trial Balance → ICAI Schedule III → ITR-3 Part A → Form 3CB–3CD (AY {auditState.assessmentYear})
						</p>
					</div>
				</div>
				<div className="inline-flex rounded-md border bg-muted/40 p-0.5 text-xs">
					<button
						type="button"
						onClick={() => {
							setPipelineMode("audit");
							if (activeStep > 4) setActiveStep(4);
						}}
						className={`px-3 py-1 rounded ${pipelineMode === "audit" ? "bg-primary text-primary-foreground font-medium" : "text-muted-foreground"}`}
					>
						Tax Audit Mode (4 Steps)
					</button>
					<button
						type="button"
						onClick={() => setPipelineMode("business")}
						className={`px-3 py-1 rounded ${pipelineMode === "business" ? "bg-primary text-primary-foreground font-medium" : "text-muted-foreground"}`}
					>
						ITR Business Mode (6 Steps)
					</button>
				</div>
			</div>

			{/* Stepper */}
			<div className="flex items-center gap-2 overflow-x-auto pb-1">
				{steps.map((s) => (
					<Button
						key={s.id}
						size="sm"
						variant={activeStep === s.id ? "default" : "outline"}
						className="h-8 text-xs whitespace-nowrap"
						onClick={() => setActiveStep(s.id)}
					>
						{activeStep > s.id && <CheckCircle2 className="h-3.5 w-3.5 mr-1" />}
						{s.title}
					</Button>
				))}
			</div>

			{/* Step 1: Trial Balance Import */}
			{activeStep === 1 && (
				<Card>
					<CardHeader>
						<CardTitle className="text-base flex items-center gap-2">
							<FileSpreadsheet className="h-4 w-4 text-primary" /> Step 1: Trial Balance Upload & Assessee Header
						</CardTitle>
						<CardDescription className="text-xs">
							Upload Trial Balance (CSV, XLSX, or JSON) to auto-map ledgers into Schedule III & ITR-3 Part A.
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-4 text-xs">
						<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
							<div>
								<Label className="text-xs">Assessee Name</Label>
								<Input
									className="h-8 text-xs mt-1"
									value={auditState.assesseeName}
									onChange={(e) => setAuditState({ ...auditState, assesseeName: e.target.value })}
								/>
							</div>
							<div>
								<Label className="text-xs">PAN</Label>
								<Input
									className="h-8 text-xs mt-1 uppercase font-mono"
									placeholder="ABCDE1234F"
									value={auditState.pan}
									onChange={(e) => setAuditState({ ...auditState, pan: e.target.value.toUpperCase() })}
								/>
							</div>
							<div>
								<Label className="text-xs">Assessment Year</Label>
								<Input
									className="h-8 text-xs mt-1"
									value={auditState.assessmentYear}
									onChange={(e) => setAuditState({ ...auditState, assessmentYear: e.target.value })}
								/>
							</div>
						</div>

						<label className="cursor-pointer inline-flex items-center gap-2 px-4 py-3 rounded-lg border-2 border-dashed hover:bg-muted/40">
							<input
								type="file"
								accept=".csv,.xlsx,.xls,.json"
								className="hidden"
								onChange={(e) => {
									const f = e.target.files?.[0];
									if (f) handleTbUpload(f);
								}}
							/>
							<Upload className="h-4 w-4 text-primary" />
							<span className="font-medium">
								Upload Trial Balance (CSV / XLSX / JSON)
							</span>
						</label>

						{ledgers.length > 0 && (
							<div className="pt-2">
								<Badge variant="outline">{ledgers.length} ledgers imported</Badge>
							</div>
						)}
					</CardContent>
				</Card>
			)}

			{/* Step 2: Schedule III FS */}
			{activeStep === 2 && (
				<DualFinancialStatementsPanel
					mode="schedule3"
					financials={financials}
					ledgers={ledgers}
					assesseeName={auditState.assesseeName}
					onDropLedgerToGroup={handleRemapLedger}
				/>
			)}

			{/* Step 3: ITR-3 Part A */}
			{activeStep === 3 && (
				<DualFinancialStatementsPanel
					mode="itr_part_a"
					financials={financials}
					ledgers={ledgers}
					assesseeName={auditState.assesseeName}
					onDropLedgerToGroup={handleRemapLedger}
				/>
			)}

			{/* Step 4: Form 3CB-3CD & Audit Review Gate */}
			{activeStep === 4 && (
				<div className="space-y-4">
					<AuditReviewGatePanel
						validation={validation}
						auditState={auditState}
						onJumpToFix={(target) => setFormTab(target.tab)}
					/>
					<Form3cb3cdPanel
						activeTab={formTab}
						onTabChange={setFormTab}
						clauseGroups={clauseGroups}
						ledgers={ledgers}
						auditState={auditState}
						onUpdateAuditState={setAuditState}
					/>
				</div>
			)}

			{/* Step 5: Business Info shortcut */}
			{activeStep === 5 && (
				<Card>
					<CardHeader>
						<CardTitle className="text-base">Business Information & Schedule QD</CardTitle>
						<CardDescription className="text-xs">
							Manage multi-GSTIN reconciliation, AIS-GST diff, and Schedule QD inside the Self-Filing Workspace.
						</CardDescription>
					</CardHeader>
					<CardContent>
						<Button size="sm" onClick={() => navigate("/tax/itr/self")}>
							Open Return Workspace (Business & Financials)
						</Button>
					</CardContent>
				</Card>
			)}

			{/* Step 6: Auditor Applicability Matrix */}
			{activeStep === 6 && (
				<Card>
					<CardHeader>
						<CardTitle className="text-base">Auditor & Statutory Applicability Matrix</CardTitle>
						<CardDescription className="text-xs">
							Verify books of account (44AA), presumptive status, Tax Audit (44AB), and Transfer Pricing (92E).
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-3 text-xs">
						{[
							["Liable to maintain books of accounts u/s 44AA", books44AA, setBooks44AA],
							["Declaring income ONLY under presumptive sections (44AD/44ADA/44AE/44B/44BB/44BBA/44BBD)", presumptiveOnly, setPresumptiveOnly],
							["Liable for Tax Audit u/s 44AB (Form 3CA/3CB-3CD)", audit44AB, setAudit44AB],
							["Liable for Transfer Pricing Audit u/s 92E (Form 3CEB)", tp92E, setTp92E],
						].map(([label, checked, setter]: any) => (
							<label key={label} className="flex items-center gap-2.5 p-2.5 rounded border cursor-pointer">
								<Checkbox checked={checked} onCheckedChange={(c) => setter(!!c)} />
								<span>{label}</span>
							</label>
						))}
					</CardContent>
				</Card>
			)}

			{/* Persistent Floating Trial Balance Dock across Steps 2 & 3 */}
			{(activeStep === 2 || activeStep === 3) && (
				<FloatingTrialBalanceDock
					ledgers={ledgers}
					onRemapLedger={handleRemapLedger}
				/>
			)}
		</div>
	);
}
