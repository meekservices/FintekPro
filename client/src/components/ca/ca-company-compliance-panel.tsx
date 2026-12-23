import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { classifyPanEntity } from "@shared/pan-entity-classifier";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
	TableDensityToggle,
	type TableDensity,
} from "@/components/ui/table";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
	CATaxMemoryDialog,
	type TaxMemoryOwnerRef,
} from "./ca-tax-memory-dialog";
import { CAPortalCredentialsDialog } from "./ca-portal-credentials-dialog";
import {
	CAClientRelationshipsDialog,
	type RelationshipNodeRef,
} from "./ca-client-relationships-dialog";
import {
	Building2,
	CheckCircle2,
	AlertTriangle,
	Plus,
	Calendar,
	Database,
	FileText,
	GitFork,
	KeyRound,
	Scale,
	ShieldCheck,
	RefreshCw,
	Landmark,
	ClipboardList,
	LayoutGrid,
	List,
	MoreHorizontal,
	Search,
} from "lucide-react";

interface CompanyEntitySummary {
	id: string;
	entityType: string;
	legalName: string;
	tradeName?: string | null;
	cinOrLlpin?: string | null;
	pan: string;
	tan?: string | null;
	registeredState: string;
	udyamNumber?: string | null;
	udyamCategory?: string | null;
	ptecNumber?: string | null;
	ptrcNumber?: string | null;
	ptState?: string | null;
	epfCode?: string | null;
	esicCode?: string | null;
	shopsEstabNumber?: string | null;
	gstFilingScheme?: string | null;
	managedByDesk?: string;
	isOwnCompany?: boolean;
	gstins: Array<{
		id: string;
		gstin: string;
		stateName: string;
		legalNameOnGstn: string;
		tradeNameOnGstn?: string | null;
		reg06IssueDate?: string | null;
		status: string;
	}>;
	filingsCount: number;
	openNoticesCount: number;
	activeWorkflowsCount: number;
	health: {
		score: number;
		grade: string;
		deductions: Array<{ reason: string; points: number }>;
	};
}

interface CompanyEntityDetailResponse {
	success: boolean;
	data: {
		entity: CompanyEntitySummary & {
			authorizedSignatories?: Array<{ name: string; role: string; email?: string }>;
			primaryBankDetails?: {
				bankName: string;
				branch?: string;
				accountType: string;
				accountNumberMasked: string;
				nameUpdated?: boolean;
			} | null;
		};
		gstins: CompanyEntitySummary["gstins"];
		filings: Array<{
			id: string;
			regime: string;
			formCode: string;
			title: string;
			period: string;
			financialYear: string;
			dueDate: string;
			filedDate?: string | null;
			arnOrAckNumber?: string | null;
			status: string;
		}>;
		notices: Array<{
			id: string;
			regime: string;
			noticeSection: string;
			dinOrReferenceNo: string;
			assessmentOrTaxPeriod: string;
			issueDate: string;
			responseDueDate: string;
			demandAmount: string;
			issueSummary?: string | null;
			status: string;
			rebuttalDraft?: string | null;
		}>;
		workflows: Array<{
			id: string;
			workflowType: string;
			title: string;
			status: string;
			steps: Array<{
				stepKey: string;
				label: string;
				portal: string;
				order: number;
				status: "PENDING" | "IN_PROGRESS" | "PENDING_OTP" | "COMPLETED" | "NOT_APPLICABLE";
				arnOrReference?: string;
				completedAt?: string;
				notes?: string;
			}>;
		}>;
		health: CompanyEntitySummary["health"];
	};
}

const REGIME_LABELS: Record<string, string> = {
	GST: "GST",
	INCOME_TAX: "Income Tax",
	TDS_TCS: "TDS / TCS",
	ROC_MCA: "ROC / MCA",
	PROFESSIONAL_TAX: "Professional Tax",
	UDYAM_MSME: "Udyam (MSME)",
	EPF_ESIC: "EPF / ESIC",
	STATE_LICENSE: "State License",
	TDS_TRACES: "TDS (TRACES)",
};

export function CACompanyCompliancePanel() {
	const { toast } = useToast();
	const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
	const [regimeFilter, setRegimeFilter] = useState<string>("ALL");
	const [entitySearch, setEntitySearch] = useState("");
	const [viewMode, setViewMode] = useState<"table" | "cards">("table");
	const [tableDensity, setTableDensity] = useState<TableDensity>("compact");
	const [addCompanyOpen, setAddCompanyOpen] = useState(false);
	const [addNoticeOpen, setAddNoticeOpen] = useState(false);
	const [draftReplyText, setDraftReplyText] = useState<string | null>(null);
	const [taxMemoryOwner, setTaxMemoryOwner] =
		useState<TaxMemoryOwnerRef | null>(null);
	const [vaultOwner, setVaultOwner] = useState<TaxMemoryOwnerRef | null>(null);
	const [relationshipNode, setRelationshipNode] =
		useState<RelationshipNodeRef | null>(null);

	const [newCompany, setNewCompany] = useState({
		entityType: "LLP",
		legalName: "",
		tradeName: "",
		cinOrLlpin: "",
		pan: "",
		tan: "",
		registeredState: "Karnataka",
		udyamNumber: "",
		ptecNumber: "",
		ptrcNumber: "",
		epfCode: "",
		esicCode: "",
		shopsEstabNumber: "",
		gstFilingScheme: "MONTHLY",
		managedByDesk: "EXECUTIVE_DESK",
	});

	const [newNotice, setNewNotice] = useState({
		regime: "GST",
		noticeSection: "ASMT-10",
		dinOrReferenceNo: "",
		assessmentOrTaxPeriod: "FY 2026-27",
		issueDate: new Date().toISOString().split("T")[0],
		responseDueDate: new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0],
		demandAmount: "0",
		issueSummary: "",
	});

	const { data: companiesRes, isLoading } = useQuery<{
		success: boolean;
		data: CompanyEntitySummary[];
	}>({
		queryKey: ["/api/ca/companies"],
	});

	const entities = companiesRes?.data || [];
	const filteredEntities = entities.filter((ent) => {
		const q = entitySearch.trim().toLowerCase();
		if (!q) return true;
		return (
			ent.legalName.toLowerCase().includes(q) ||
			ent.pan.toLowerCase().includes(q) ||
			(ent.cinOrLlpin || "").toLowerCase().includes(q) ||
			ent.registeredState.toLowerCase().includes(q)
		);
	});
	const activeEntityId = selectedEntityId || entities[0]?.id || null;

	const { data: detailRes, isLoading: detailLoading } = useQuery<CompanyEntityDetailResponse>({
		queryKey: [`/api/ca/companies/${activeEntityId}`],
		enabled: Boolean(activeEntityId),
	});

	const createCompanyMutation = useMutation({
		mutationFn: async () => {
			return apiRequest("/api/ca/companies", {
				method: "POST",
				body: JSON.stringify(newCompany),
			});
		},
		onSuccess: () => {
			toast({ title: "Company added to Compliance Master" });
			setAddCompanyOpen(false);
			queryClient.invalidateQueries({ queryKey: ["/api/ca/companies"] });
		},
		onError: (err: Error) => {
			toast({ title: "Failed to add company", description: err.message, variant: "destructive" });
		},
	});

	const generateScheduleMutation = useMutation({
		mutationFn: async (entityId: string) => {
			return apiRequest(`/api/ca/companies/${entityId}/filings/generate`, {
				method: "POST",
				body: JSON.stringify({ financialYear: "2026-27" }),
			});
		},
		onSuccess: () => {
			toast({ title: "FY 2026-27 statutory schedule generated" });
			if (activeEntityId) {
				queryClient.invalidateQueries({ queryKey: [`/api/ca/companies/${activeEntityId}`] });
			}
		},
	});

	const updateFilingMutation = useMutation({
		mutationFn: async ({ filingId, status }: { filingId: string; status: string }) => {
			return apiRequest(`/api/ca/companies/${activeEntityId}/filings/${filingId}`, {
				method: "PATCH",
				body: JSON.stringify({
					status,
					filedDate: status === "FILED" || status === "APPROVED" ? new Date().toISOString().split("T")[0] : undefined,
				}),
			});
		},
		onSuccess: () => {
			toast({ title: "Filing status updated" });
			if (activeEntityId) {
				queryClient.invalidateQueries({ queryKey: [`/api/ca/companies/${activeEntityId}`] });
				queryClient.invalidateQueries({ queryKey: ["/api/ca/companies"] });
			}
		},
	});

	const createNoticeMutation = useMutation({
		mutationFn: async () => {
			return apiRequest(`/api/ca/companies/${activeEntityId}/notices`, {
				method: "POST",
				body: JSON.stringify({
					...newNotice,
					demandAmount: Number(newNotice.demandAmount || 0),
				}),
			});
		},
		onSuccess: () => {
			toast({ title: "Regulatory notice logged" });
			setAddNoticeOpen(false);
			if (activeEntityId) {
				queryClient.invalidateQueries({ queryKey: [`/api/ca/companies/${activeEntityId}`] });
				queryClient.invalidateQueries({ queryKey: ["/api/ca/companies"] });
			}
		},
		onError: (err: Error) => {
			toast({ title: "Failed to log notice", description: err.message, variant: "destructive" });
		},
	});

	const draftNoticeMutation = useMutation({
		mutationFn: async (notice: CompanyEntityDetailResponse["data"]["notices"][number]) => {
			const entity = detailRes?.data?.entity;
			const gstin = detailRes?.data?.gstins?.[0]?.gstin;
			return apiRequest(`/api/ca/companies/${activeEntityId}/notices/draft-reply`, {
				method: "POST",
				body: JSON.stringify({
					regime: notice.regime === "INCOME_TAX" ? "GST" : notice.regime,
					noticeSection: notice.noticeSection,
					dinOrReferenceNo: notice.dinOrReferenceNo,
					entityName: entity?.legalName || "Company",
					identifier: gstin || entity?.pan || "",
					taxPeriod: notice.assessmentOrTaxPeriod,
					issueDate: notice.issueDate,
					responseDueDate: notice.responseDueDate,
					demandAmount: Number(notice.demandAmount || 0),
					issueSummary: notice.issueSummary,
				}),
			});
		},
		onSuccess: (res: { data?: { formattedReplyText?: string } }) => {
			setDraftReplyText(res?.data?.formattedReplyText || "Draft generated.");
		},
	});

	const toggleWorkflowStepMutation = useMutation({
		mutationFn: async ({
			workflowId,
			steps,
		}: {
			workflowId: string;
			steps: CompanyEntityDetailResponse["data"]["workflows"][number]["steps"];
		}) => {
			return apiRequest(`/api/ca/companies/${activeEntityId}/change-workflows/${workflowId}`, {
				method: "PATCH",
				body: JSON.stringify({ steps }),
			});
		},
		onSuccess: () => {
			toast({ title: "Checklist step updated" });
			if (activeEntityId) {
				queryClient.invalidateQueries({ queryKey: [`/api/ca/companies/${activeEntityId}`] });
				queryClient.invalidateQueries({ queryKey: ["/api/ca/companies"] });
			}
		},
	});

	const detail = detailRes?.data;
	const filteredFilings = (detail?.filings || []).filter(
		(f) => regimeFilter === "ALL" || f.regime === regimeFilter,
	);

	return (
		<div className="space-y-6">
			{/* Header */}
			<div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
				<div>
					<h2 className="text-xl font-semibold text-foreground flex items-center gap-2">
						<Landmark className="h-5 w-5 text-indigo-500 shrink-0" />
						Company & LLP Statutory Compliance Master
					</h2>
					<p className="text-sm text-muted-foreground">
						Managed via CA Portal & FintekPro Executive Desk — GST, Professional Tax (PTEC/PTRC), Udyam (MSME), ITR, TDS, ROC/MCA, EPF/ESIC & Multi-Regime Notices.
					</p>
				</div>
				<Dialog open={addCompanyOpen} onOpenChange={setAddCompanyOpen}>
					<DialogTrigger asChild>
						<Button size="sm">
							<Plus className="h-4 w-4 mr-1" /> Add Company / LLP
						</Button>
					</DialogTrigger>
					<DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
						<DialogHeader>
							<DialogTitle>Register Company / LLP in Compliance Master</DialogTitle>
						</DialogHeader>
						<div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
							<div>
								<Label>Legal Name *</Label>
								<Input
									value={newCompany.legalName}
									onChange={(e) => setNewCompany({ ...newCompany, legalName: e.target.value })}
									placeholder="e.g. FINTEKPRO FINANCIAL SERVICES LLP"
								/>
							</div>
							<div>
								<Label>Trade Name</Label>
								<Input
									value={newCompany.tradeName}
									onChange={(e) => setNewCompany({ ...newCompany, tradeName: e.target.value })}
								/>
							</div>
							<div>
								<Label>Entity Type</Label>
								<Select
									value={newCompany.entityType}
									onValueChange={(v) => setNewCompany({ ...newCompany, entityType: v })}
								>
									<SelectTrigger><SelectValue /></SelectTrigger>
									<SelectContent>
										<SelectItem value="LLP">LLP</SelectItem>
										<SelectItem value="PRIVATE_LIMITED">Private Limited</SelectItem>
										<SelectItem value="PUBLIC_LIMITED">Public Limited</SelectItem>
										<SelectItem value="OPC">One Person Company (OPC)</SelectItem>
										<SelectItem value="PARTNERSHIP">Partnership Firm</SelectItem>
										<SelectItem value="PROPRIETORSHIP">Proprietorship</SelectItem>
										<SelectItem value="TRUST">Trust</SelectItem>
										<SelectItem value="AOP_BOI">AOP / BOI</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div>
								<Label>Managed By</Label>
								<Select
									value={newCompany.managedByDesk}
									onValueChange={(v) => setNewCompany({ ...newCompany, managedByDesk: v })}
								>
									<SelectTrigger><SelectValue /></SelectTrigger>
									<SelectContent>
										<SelectItem value="EXECUTIVE_DESK">FintekPro Executive Desk</SelectItem>
										<SelectItem value="CA_PRACTICE">CA Practice Client</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div>
								<div className="flex items-center justify-between mb-1">
									<Label>PAN (10 chars) *</Label>
									{newCompany.pan.length >= 4 && (() => {
										const detected = classifyPanEntity(newCompany.pan);
										if (!detected.broadCategory) return null;
										return (
											<Badge
												variant={detected.isIndividualOrHuf ? "secondary" : "default"}
												className="text-[10px]"
											>
												{detected.entityLabel} ({detected.entityCode})
											</Badge>
										);
									})()}
								</div>
								<Input
									maxLength={10}
									value={newCompany.pan}
									onChange={(e) => {
										const upper = e.target.value.toUpperCase();
										const detected = classifyPanEntity(upper);
										setNewCompany((prev) => ({
											...prev,
											pan: upper,
											entityType: detected.defaultCompanyEntityType
												? detected.defaultCompanyEntityType
												: prev.entityType,
										}));
									}}
									placeholder="ABYFM7655C"
									className="font-mono uppercase"
								/>
								{newCompany.pan.length >= 4 && (() => {
									const detected = classifyPanEntity(newCompany.pan);
									if (detected.isIndividualOrHuf) {
										return (
											<p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
												Detected {detected.entityLabel} PAN. For personal ITR filing, add under My Clients.
											</p>
										);
									}
									return null;
								})()}
							</div>
							<div>
								<Label>TAN</Label>
								<Input
									value={newCompany.tan}
									onChange={(e) => setNewCompany({ ...newCompany, tan: e.target.value.toUpperCase() })}
								/>
							</div>
							<div>
								<Label>CIN / LLPIN</Label>
								<Input
									value={newCompany.cinOrLlpin}
									onChange={(e) => setNewCompany({ ...newCompany, cinOrLlpin: e.target.value.toUpperCase() })}
								/>
							</div>
							<div>
								<Label>Registered State (for PT & GST)</Label>
								<Select
									value={newCompany.registeredState}
									onValueChange={(v) => setNewCompany({ ...newCompany, registeredState: v })}
								>
									<SelectTrigger><SelectValue /></SelectTrigger>
									<SelectContent>
										<SelectItem value="Karnataka">Karnataka</SelectItem>
										<SelectItem value="Maharashtra">Maharashtra</SelectItem>
										<SelectItem value="West Bengal">West Bengal</SelectItem>
										<SelectItem value="Tamil Nadu">Tamil Nadu</SelectItem>
										<SelectItem value="Gujarat">Gujarat</SelectItem>
										<SelectItem value="Telangana">Telangana</SelectItem>
										<SelectItem value="Andhra Pradesh">Andhra Pradesh</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div>
								<Label>Udyam Registration No. (MSME)</Label>
								<Input
									value={newCompany.udyamNumber}
									onChange={(e) => setNewCompany({ ...newCompany, udyamNumber: e.target.value.toUpperCase() })}
									placeholder="UDYAM-KR-03-XXXXXXX"
								/>
							</div>
							<div>
								<Label>Professional Tax — PTEC No.</Label>
								<Input
									value={newCompany.ptecNumber}
									onChange={(e) => setNewCompany({ ...newCompany, ptecNumber: e.target.value })}
								/>
							</div>
							<div>
								<Label>Professional Tax — PTRC No.</Label>
								<Input
									value={newCompany.ptrcNumber}
									onChange={(e) => setNewCompany({ ...newCompany, ptrcNumber: e.target.value })}
								/>
							</div>
							<div>
								<Label>EPF / ESIC Code</Label>
								<Input
									value={newCompany.epfCode}
									onChange={(e) => setNewCompany({ ...newCompany, epfCode: e.target.value })}
									placeholder="EPF Establishment Code"
								/>
							</div>
						</div>
						<div className="flex justify-end gap-2 mt-4">
							<Button variant="outline" onClick={() => setAddCompanyOpen(false)}>Cancel</Button>
							<Button
								disabled={!newCompany.legalName || newCompany.pan.length !== 10 || createCompanyMutation.isPending}
								onClick={() => createCompanyMutation.mutate()}
							>
								Save Entity
							</Button>
						</div>
					</DialogContent>
				</Dialog>
			</div>

			{/* Entity Search + View Toggle + Dense Table / Cards */}
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="relative w-72">
					<Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
					<Input
						placeholder="Search legal name, masked PAN, CIN, state..."
						value={entitySearch}
						onChange={(e) => setEntitySearch(e.target.value)}
						className="pl-8 h-8 text-xs"
					/>
				</div>
				<div className="flex items-center gap-2">
					{viewMode === "table" && (
						<TableDensityToggle
							density={tableDensity}
							onDensityChange={setTableDensity}
						/>
					)}
					<div className="inline-flex rounded-md border p-0.5 bg-card">
						<Button
							size="sm"
							variant={viewMode === "table" ? "default" : "ghost"}
							className="h-7 px-2 text-xs gap-1"
							onClick={() => setViewMode("table")}
						>
							<List className="h-3.5 w-3.5" /> Table
						</Button>
						<Button
							size="sm"
							variant={viewMode === "cards" ? "default" : "ghost"}
							className="h-7 px-2 text-xs gap-1"
							onClick={() => setViewMode("cards")}
						>
							<LayoutGrid className="h-3.5 w-3.5" /> Cards
						</Button>
					</div>
				</div>
			</div>

			{isLoading ? (
				<Card><CardContent className="p-6 text-sm text-muted-foreground">Loading company compliance entities...</CardContent></Card>
			) : viewMode === "table" ? (
				<Card>
					<CardContent className="p-0">
						<Table density={tableDensity}>
							<TableHeader>
								<TableRow>
									<TableHead>Entity</TableHead>
									<TableHead>Type / State</TableHead>
									<TableHead>Masked PAN</TableHead>
									<TableHead className="text-center">Filings</TableHead>
									<TableHead className="text-center">Notices</TableHead>
									<TableHead className="text-center">Health</TableHead>
									<TableHead className="text-right">Actions</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{filteredEntities.map((ent) => {
									const isSelected = ent.id === activeEntityId;
									return (
										<TableRow
											key={ent.id}
											className={`cursor-pointer ${isSelected ? "bg-indigo-50/70 dark:bg-indigo-950/30" : ""}`}
											onClick={() => setSelectedEntityId(ent.id)}
										>
											<TableCell className="font-medium text-xs">
												<div className="flex items-center gap-1.5">
													<span>{ent.legalName}</span>
													{ent.managedByDesk === "EXECUTIVE_DESK" && (
														<Badge className="bg-indigo-600 text-white text-[9px]">
															Exec
														</Badge>
													)}
												</div>
												{ent.cinOrLlpin && (
													<p className="text-[10px] font-mono text-muted-foreground">
														{ent.cinOrLlpin}
													</p>
												)}
											</TableCell>
											<TableCell className="text-xs">
												{ent.entityType} • {ent.registeredState}
											</TableCell>
											<TableCell className="font-mono text-xs">{ent.pan}</TableCell>
											<TableCell className="text-center text-xs font-mono">
												{ent.filingsCount}
											</TableCell>
											<TableCell className="text-center text-xs font-mono">
												{ent.openNoticesCount > 0 ? (
													<Badge variant="destructive" className="text-[10px]">
														{ent.openNoticesCount}
													</Badge>
												) : (
													"0"
												)}
											</TableCell>
											<TableCell className="text-center">
												<Badge
													variant={
														ent.health.score >= 85
															? "default"
															: ent.health.score >= 65
																? "secondary"
																: "destructive"
													}
													className="text-[10px]"
												>
													{ent.health.score}/100
												</Badge>
											</TableCell>
											<TableCell
												className="text-right"
												onClick={(e) => e.stopPropagation()}
											>
												<DropdownMenu>
													<DropdownMenuTrigger asChild>
														<Button
															variant="ghost"
															size="icon"
															className="h-7 w-7"
														>
															<MoreHorizontal className="h-4 w-4" />
														</Button>
													</DropdownMenuTrigger>
													<DropdownMenuContent align="end" className="w-44">
														<DropdownMenuItem
															onClick={() => setSelectedEntityId(ent.id)}
														>
															<Building2 className="h-3.5 w-3.5 mr-2" />
															Open Workspace
														</DropdownMenuItem>
														<DropdownMenuItem
															onClick={() =>
																setTaxMemoryOwner({
																	ownerType: "company",
																	id: ent.id,
																	label: ent.legalName,
																})
															}
														>
															<Database className="h-3.5 w-3.5 mr-2" />
															Tax Memory
														</DropdownMenuItem>
														<DropdownMenuItem
															onClick={() =>
																setVaultOwner({
																	ownerType: "company",
																	id: ent.id,
																	label: ent.legalName,
																})
															}
														>
															<KeyRound className="h-3.5 w-3.5 mr-2" />
															Portal Vault
														</DropdownMenuItem>
														<DropdownMenuItem
															onClick={() =>
																setRelationshipNode({
																	nodeType: "COMPANY",
																	id: ent.id,
																	name: ent.legalName,
																	maskedPan: ent.pan,
																})
															}
														>
															<GitFork className="h-3.5 w-3.5 mr-2" />
															Entity Graph
														</DropdownMenuItem>
													</DropdownMenuContent>
												</DropdownMenu>
											</TableCell>
										</TableRow>
									);
								})}
							</TableBody>
						</Table>
					</CardContent>
				</Card>
			) : (
				<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
					{filteredEntities.map((ent) => {
						const isSelected = ent.id === activeEntityId;
						return (
							<Card
								key={ent.id}
								className={`cursor-pointer transition border ${isSelected ? "border-indigo-500 ring-1 ring-indigo-500" : "hover:border-muted-foreground/40"}`}
								onClick={() => setSelectedEntityId(ent.id)}
							>
								<CardHeader className="pb-2">
									<div className="flex items-start justify-between gap-2">
										<div>
											<CardTitle className="text-base">{ent.legalName}</CardTitle>
											<CardDescription className="text-xs">
												{ent.entityType} • {ent.registeredState} • PAN: {ent.pan}
											</CardDescription>
										</div>
										<Badge
											variant={ent.health.score >= 85 ? "default" : ent.health.score >= 65 ? "secondary" : "destructive"}
											className="whitespace-nowrap shrink-0"
										>
											{ent.health.score}/100
										</Badge>
									</div>
									<div className="flex flex-wrap gap-1 pt-1">
										{ent.managedByDesk === "EXECUTIVE_DESK" && (
											<Badge className="bg-indigo-600 text-white text-[10px] whitespace-nowrap shrink-0">
												Executive Desk {ent.isOwnCompany ? "• Own Entity" : ""}
											</Badge>
										)}
										{ent.gstins.length > 0 && <Badge variant="outline" className="text-[10px]">GST ({ent.gstins.length})</Badge>}
										{ent.ptecNumber && <Badge variant="outline" className="text-[10px]">PT</Badge>}
										{ent.udyamNumber && <Badge variant="outline" className="text-[10px]">Udyam</Badge>}
									</div>
								</CardHeader>
								<CardContent className="text-xs text-muted-foreground flex justify-between">
									<span>{ent.filingsCount} filings tracked</span>
									<span>{ent.openNoticesCount} open notices</span>
									<span>{ent.activeWorkflowsCount} active workflows</span>
								</CardContent>
							</Card>
						);
					})}
				</div>
			)}

			{/* Selected Entity Detail Workspace */}
			{detailLoading && (
				<Card><CardContent className="p-6 text-sm text-muted-foreground">Loading compliance workspace...</CardContent></Card>
			)}

			{detail && (
				<Card>
					<CardHeader className="pb-3">
						<div className="flex flex-col gap-3">
							<div className="space-y-1 min-w-0">
								<div className="flex flex-wrap items-center gap-2">
									<Building2 className="h-5 w-5 text-indigo-500 shrink-0" />
									<CardTitle className="text-lg text-foreground">
										{detail.entity.legalName}
									</CardTitle>
									{detail.entity.managedByDesk === "EXECUTIVE_DESK" && (
										<Badge className="bg-indigo-600 text-white text-xs whitespace-nowrap shrink-0">
											FintekPro Executive Desk
										</Badge>
									)}
								</div>
								<CardDescription className="text-xs">
									CIN/LLPIN: {detail.entity.cinOrLlpin || "—"} • PAN: {detail.entity.pan} • TAN: {detail.entity.tan || "Not Added"} • State: {detail.entity.registeredState}
								</CardDescription>
							</div>
							<div className="flex flex-wrap items-center gap-2">
								<Button
									size="sm"
									variant="outline"
									className="h-8 text-xs whitespace-nowrap"
									onClick={() =>
										setTaxMemoryOwner({
											ownerType: "company",
											id: detail.entity.id,
											label: detail.entity.legalName,
										})
									}
								>
									<Database className="h-3.5 w-3.5 mr-1" /> Tax Memory
								</Button>
								<Button
									size="sm"
									variant="outline"
									className="h-8 text-xs whitespace-nowrap"
									onClick={() =>
										setVaultOwner({
											ownerType: "company",
											id: detail.entity.id,
											label: detail.entity.legalName,
										})
									}
								>
									<KeyRound className="h-3.5 w-3.5 mr-1" /> Vault
								</Button>
								<Button
									size="sm"
									variant="outline"
									className="h-8 text-xs whitespace-nowrap"
									onClick={() =>
										setRelationshipNode({
											nodeType: "COMPANY",
											id: detail.entity.id,
											name: detail.entity.legalName,
											maskedPan: detail.entity.pan,
										})
									}
								>
									<GitFork className="h-3.5 w-3.5 mr-1" /> Links
								</Button>
								<Button
									size="sm"
									variant="outline"
									className="h-8 text-xs whitespace-nowrap"
									disabled={generateScheduleMutation.isPending}
									onClick={() => generateScheduleMutation.mutate(detail.entity.id)}
								>
									<RefreshCw className="h-3.5 w-3.5 mr-1" /> Sync FY 2026-27 Schedule
								</Button>
							</div>
						</div>
					</CardHeader>
					<CardContent>
						<Tabs defaultValue="master">
							<TabsList className="mb-4">
								<TabsTrigger value="master"><ShieldCheck className="h-4 w-4 mr-1" /> Registrations & Health</TabsTrigger>
								<TabsTrigger value="filings"><Calendar className="h-4 w-4 mr-1" /> Filings ({detail.filings.length})</TabsTrigger>
								<TabsTrigger value="notices"><Scale className="h-4 w-4 mr-1" /> Notices ({detail.notices.length})</TabsTrigger>
								<TabsTrigger value="workflows"><ClipboardList className="h-4 w-4 mr-1" /> Change Checklists ({detail.workflows.length})</TabsTrigger>
							</TabsList>

							{/* 1. Registrations & Health */}
							<TabsContent value="master" className="space-y-4">
								<div className="grid grid-cols-1 md:grid-cols-3 gap-4">
									<Card>
										<CardHeader className="pb-2">
											<CardTitle className="text-sm">Statutory IDs</CardTitle>
										</CardHeader>
										<CardContent className="text-xs space-y-1.5">
											<div><strong>PAN:</strong> {detail.entity.pan}</div>
											<div><strong>TAN:</strong> {detail.entity.tan || <span className="text-amber-500">Missing</span>}</div>
											<div><strong>CIN / LLPIN:</strong> {detail.entity.cinOrLlpin || "—"}</div>
											<div><strong>Udyam (MSME):</strong> {detail.entity.udyamNumber || <span className="text-amber-500">Not Linked</span>}</div>
											<div><strong>PT (PTEC / PTRC):</strong> {detail.entity.ptecNumber || "—"} / {detail.entity.ptrcNumber || "—"}</div>
											<div><strong>EPF / ESIC:</strong> {detail.entity.epfCode || "—"} / {detail.entity.esicCode || "—"}</div>
											<div><strong>Shops & Estab.:</strong> {detail.entity.shopsEstabNumber || "—"}</div>
										</CardContent>
									</Card>

									<Card>
										<CardHeader className="pb-2">
											<CardTitle className="text-sm">GSTINs & Sync Status</CardTitle>
										</CardHeader>
										<CardContent className="text-xs space-y-2">
											{detail.gstins.length === 0 ? (
												<p className="text-muted-foreground">No GSTINs recorded.</p>
											) : (
												detail.gstins.map((g) => (
													<div key={g.id} className="p-2 rounded border space-y-1">
														<div className="font-mono font-semibold">{g.gstin} ({g.stateName})</div>
														<div>Legal Name: {g.legalNameOnGstn}</div>
														<div>
															Trade Name: {g.tradeNameOnGstn || "—"}{" "}
															{g.tradeNameOnGstn && g.tradeNameOnGstn !== detail.entity.legalName && (
																<Badge variant="destructive" className="text-[10px] ml-1">Needs Trade Name Update</Badge>
															)}
														</div>
														<div>REG-06 Issued: {g.reg06IssueDate || "—"}</div>
													</div>
												))
											)}
										</CardContent>
									</Card>

									<Card>
										<CardHeader className="pb-2">
											<CardTitle className="text-sm">Compliance Health ({detail.health.score}/100)</CardTitle>
										</CardHeader>
										<CardContent className="text-xs space-y-1.5">
											{detail.health.deductions.length === 0 ? (
												<div className="flex items-center gap-1 text-emerald-600">
													<CheckCircle2 className="h-4 w-4" /> Fully compliant across all tracked regimes.
												</div>
											) : (
												detail.health.deductions.map((d, idx) => (
													<div key={idx} className="flex items-start gap-1.5 text-amber-600">
														<AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
														<span>{d.reason} ({d.points} pts)</span>
													</div>
												))
											)}
										</CardContent>
									</Card>
								</div>
							</TabsContent>

							{/* 2. Statutory Filings */}
							<TabsContent value="filings" className="space-y-3">
								<div className="flex flex-wrap gap-1.5">
									{["ALL", "GST", "PROFESSIONAL_TAX", "INCOME_TAX", "TDS_TCS", "ROC_MCA", "UDYAM_MSME", "EPF_ESIC"].map((r) => (
										<Button
											key={r}
											size="sm"
											variant={regimeFilter === r ? "default" : "outline"}
											onClick={() => setRegimeFilter(r)}
										>
											{r === "ALL" ? "All Regimes" : REGIME_LABELS[r] || r}
										</Button>
									))}
								</div>
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>Regime</TableHead>
											<TableHead>Form</TableHead>
											<TableHead>Period</TableHead>
											<TableHead>Due Date</TableHead>
											<TableHead>Status</TableHead>
											<TableHead className="text-right">Action</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{filteredFilings.slice(0, 30).map((f) => (
											<TableRow key={f.id}>
												<TableCell><Badge variant="outline">{REGIME_LABELS[f.regime] || f.regime}</Badge></TableCell>
												<TableCell className="font-medium">{f.formCode}</TableCell>
												<TableCell>{f.period}</TableCell>
												<TableCell>{f.dueDate}</TableCell>
												<TableCell>
													<Badge variant={f.status === "APPROVED" || f.status === "FILED" ? "default" : f.status === "OVERDUE" ? "destructive" : "secondary"}>
														{f.status}
													</Badge>
												</TableCell>
												<TableCell className="text-right">
													{f.status !== "FILED" && f.status !== "APPROVED" && (
														<Button
															size="sm"
															variant="ghost"
															onClick={() => updateFilingMutation.mutate({ filingId: f.id, status: "FILED" })}
														>
															Mark Filed
														</Button>
													)}
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							</TabsContent>

							{/* 3. Multi-Regime Notices */}
							<TabsContent value="notices" className="space-y-4">
								<div className="flex justify-between items-center">
									<p className="text-xs text-muted-foreground">
										Track and draft replies for Income Tax, GST (ASMT-10 / DRC-01 / REG-03), TDS/TRACES, ROC/MCA, Professional Tax & EPF/ESIC notices.
									</p>
									<Dialog open={addNoticeOpen} onOpenChange={setAddNoticeOpen}>
										<DialogTrigger asChild>
											<Button size="sm"><Plus className="h-4 w-4 mr-1" /> Log Notice</Button>
										</DialogTrigger>
										<DialogContent>
											<DialogHeader><DialogTitle>Log Regulatory Notice</DialogTitle></DialogHeader>
											<div className="space-y-3 pt-2">
												<div>
													<Label>Regime</Label>
													<Select value={newNotice.regime} onValueChange={(v) => setNewNotice({ ...newNotice, regime: v })}>
														<SelectTrigger><SelectValue /></SelectTrigger>
														<SelectContent>
															<SelectItem value="GST">GST (ASMT-10 / DRC-01 / REG-03)</SelectItem>
															<SelectItem value="INCOME_TAX">Income Tax (143(1) / 148 / 156)</SelectItem>
															<SelectItem value="TDS_TRACES">TDS / TRACES (Sec 200A)</SelectItem>
															<SelectItem value="ROC_MCA">ROC / MCA</SelectItem>
															<SelectItem value="PROFESSIONAL_TAX">Professional Tax</SelectItem>
															<SelectItem value="EPF_ESIC">EPF / ESIC</SelectItem>
														</SelectContent>
													</Select>
												</div>
												<div>
													<Label>Notice Section / Form *</Label>
													<Input value={newNotice.noticeSection} onChange={(e) => setNewNotice({ ...newNotice, noticeSection: e.target.value })} />
												</div>
												<div>
													<Label>DIN / Reference Number *</Label>
													<Input value={newNotice.dinOrReferenceNo} onChange={(e) => setNewNotice({ ...newNotice, dinOrReferenceNo: e.target.value })} />
												</div>
												<div className="grid grid-cols-2 gap-2">
													<div>
														<Label>Tax / Assessment Period</Label>
														<Input value={newNotice.assessmentOrTaxPeriod} onChange={(e) => setNewNotice({ ...newNotice, assessmentOrTaxPeriod: e.target.value })} />
													</div>
													<div>
														<Label>Demand Amount (₹)</Label>
														<Input type="number" value={newNotice.demandAmount} onChange={(e) => setNewNotice({ ...newNotice, demandAmount: e.target.value })} />
													</div>
												</div>
												<div className="grid grid-cols-2 gap-2">
													<div>
														<Label>Issue Date</Label>
														<Input type="date" value={newNotice.issueDate} onChange={(e) => setNewNotice({ ...newNotice, issueDate: e.target.value })} />
													</div>
													<div>
														<Label>Response Due Date</Label>
														<Input type="date" value={newNotice.responseDueDate} onChange={(e) => setNewNotice({ ...newNotice, responseDueDate: e.target.value })} />
													</div>
												</div>
												<div>
													<Label>Issue Summary</Label>
													<Input value={newNotice.issueSummary} onChange={(e) => setNewNotice({ ...newNotice, issueSummary: e.target.value })} />
												</div>
												<div className="flex justify-end gap-2">
													<Button variant="outline" onClick={() => setAddNoticeOpen(false)}>Cancel</Button>
													<Button disabled={!newNotice.dinOrReferenceNo} onClick={() => createNoticeMutation.mutate()}>Save Notice</Button>
												</div>
											</div>
										</DialogContent>
									</Dialog>
								</div>

								{detail.notices.length === 0 ? (
									<div className="text-sm text-muted-foreground border rounded p-6 text-center">
										No active regulatory notices logged for {detail.entity.legalName}.
									</div>
								) : (
									<Table>
										<TableHeader>
											<TableRow>
												<TableHead>Regime</TableHead>
												<TableHead>Section</TableHead>
												<TableHead>DIN / Ref</TableHead>
												<TableHead>Due Date</TableHead>
												<TableHead>Demand</TableHead>
												<TableHead>Status</TableHead>
												<TableHead className="text-right">Action</TableHead>
											</TableRow>
										</TableHeader>
										<TableBody>
											{detail.notices.map((n) => (
												<TableRow key={n.id}>
													<TableCell><Badge variant="outline">{REGIME_LABELS[n.regime] || n.regime}</Badge></TableCell>
													<TableCell className="font-medium">{n.noticeSection}</TableCell>
													<TableCell className="font-mono text-xs">{n.dinOrReferenceNo}</TableCell>
													<TableCell>{n.responseDueDate}</TableCell>
													<TableCell>₹{Number(n.demandAmount || 0).toLocaleString("en-IN")}</TableCell>
													<TableCell><Badge>{n.status}</Badge></TableCell>
													<TableCell className="text-right">
														<Button size="sm" variant="outline" onClick={() => draftNoticeMutation.mutate(n)}>
															<FileText className="h-3.5 w-3.5 mr-1" /> Draft Reply
														</Button>
													</TableCell>
												</TableRow>
											))}
										</TableBody>
									</Table>
								)}

								{draftReplyText && (
									<Card className="bg-muted/30">
										<CardHeader className="pb-2">
											<CardTitle className="text-sm">Generated Statutory Notice Reply Draft</CardTitle>
										</CardHeader>
										<CardContent>
											<pre className="whitespace-pre-wrap text-xs font-mono">{draftReplyText}</pre>
										</CardContent>
									</Card>
								)}
							</TabsContent>

							{/* 4. Event-Driven Change Checklists */}
							<TabsContent value="workflows" className="space-y-4">
								{detail.workflows.map((wf) => (
									<Card key={wf.id}>
										<CardHeader className="pb-2">
											<div className="flex items-center justify-between">
												<CardTitle className="text-sm">{wf.title}</CardTitle>
												<Badge variant={wf.status === "COMPLETED" ? "default" : "secondary"}>{wf.status}</Badge>
											</div>
										</CardHeader>
										<CardContent className="space-y-2">
											{wf.steps.map((step) => (
												<div key={step.stepKey} className="flex items-center justify-between p-2 rounded border text-xs">
													<div>
														<div className="font-medium">
															{step.order}. {step.label}
														</div>
														<div className="text-muted-foreground">
															Portal: {step.portal}
															{step.arnOrReference ? ` • ARN: ${step.arnOrReference}` : ""}
															{step.notes ? ` • ${step.notes}` : ""}
														</div>
													</div>
													<div className="flex items-center gap-2">
														<Badge variant={step.status === "COMPLETED" ? "default" : step.status === "IN_PROGRESS" ? "secondary" : "outline"}>
															{step.status}
														</Badge>
														{step.status !== "COMPLETED" && (
															<Button
																size="sm"
																variant="ghost"
																onClick={() => {
																	const updatedSteps = wf.steps.map((s) =>
																		s.stepKey === step.stepKey
																			? {
																					...s,
																					status: "COMPLETED" as const,
																					completedAt: new Date().toISOString().split("T")[0],
																				}
																			: s,
																	);
																	toggleWorkflowStepMutation.mutate({ workflowId: wf.id, steps: updatedSteps });
																}}
															>
																Mark Done
															</Button>
														)}
													</div>
												</div>
											))}
										</CardContent>
									</Card>
								))}
							</TabsContent>
						</Tabs>
					</CardContent>
				</Card>
			)}

			<CATaxMemoryDialog
				owner={taxMemoryOwner}
				open={Boolean(taxMemoryOwner)}
				onOpenChange={(open) => {
					if (!open) setTaxMemoryOwner(null);
				}}
			/>

			<CAPortalCredentialsDialog
				owner={vaultOwner}
				open={Boolean(vaultOwner)}
				onOpenChange={(open) => {
					if (!open) setVaultOwner(null);
				}}
			/>

			<CAClientRelationshipsDialog
				node={relationshipNode}
				open={Boolean(relationshipNode)}
				onOpenChange={(open) => {
					if (!open) setRelationshipNode(null);
				}}
			/>
		</div>
	);
}
