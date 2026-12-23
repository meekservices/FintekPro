import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	classifyPanEntity,
	type PanCompanyEntitySuggestion,
} from "@shared/pan-entity-classifier";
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
import { Checkbox } from "@/components/ui/checkbox";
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
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { CATaxMemoryDialog } from "./ca-tax-memory-dialog";
import { CAPortalCredentialsDialog } from "./ca-portal-credentials-dialog";
import { CABulkImportDialog } from "./ca-bulk-import-dialog";
import { CAThreeWayReconDialog } from "./ca-three-way-recon-dialog";
import {
	CAClientRelationshipsDialog,
	type RelationshipNodeRef,
} from "./ca-client-relationships-dialog";
import {
	Building2,
	CheckCircle2,
	Copy,
	Database,
	ExternalLink,
	Eye,
	FilePlus2,
	FileSpreadsheet,
	GitFork,
	KeyRound,
	Link2,
	MoreHorizontal,
	RefreshCw,
	Scale,
	Search,
	ShieldCheck,
	Sparkles,
	UserPlus,
} from "lucide-react";

interface IndividualClientRecord {
	id: string;
	caPartnerId: string;
	caUserId: string;
	clientUserId: string | null;
	maskedPan: string;
	taxpayerCategory: "INDIVIDUAL" | "HUF";
	fullName: string;
	panVerifiedName: string | null;
	panVerificationStatus:
		| "verified"
		| "format_valid_unverified"
		| "name_mismatch"
		| "unverified";
	panVerificationSource: string | null;
	aadhaarSeedingStatus: string;
	email: string | null;
	mobile: string | null;
	dateOfBirth: string | null;
	residentialStatus: "RESIDENT" | "NRI" | "RNOR";
	clientOrigin: "EXISTING_USER" | "WALK_IN" | "SELF_INVITE";
	consentStatus:
		| "PENDING_CONSENT"
		| "CONSENTED"
		| "REVOKED"
		| "WALK_IN_ACTIVE";
	consentTokenExpiresAt: string | null;
	consentedAt: string | null;
	assessmentYear: string | null;
	defaultItrForm: string | null;
	serviceType: string;
	casesCount: number;
	activeCasesCount: number;
	latestCaseId: string | null;
	latestCaseStatus: string | null;
	createdAt: string;
	updatedAt: string;
}

interface AddIndividualResultPayload {
	mode: "INDIVIDUAL_HUF";
	idempotentReplay: boolean;
	alreadyExists: boolean;
	client: IndividualClientRecord;
	createdCase: { id: string; assessmentYear: string; itrFormType: string } | null;
	consentUrl: string | null;
	whatsAppShareUrl: string | null;
	verificationWarning: string | null;
}

interface AddCompanyResultPayload {
	mode: "COMPANY_COMPLIANCE";
	id: string;
	legalName: string;
	entityType: string;
	pan: string;
	entityLabel: string;
	applicableRegimes: string[];
	defaultItrForm: string | null;
}

type UnifiedAddResult = AddIndividualResultPayload | AddCompanyResultPayload;

interface CAIndividualClientsPanelProps {
	partnerId: string;
	globalAy?: string;
	onOpenCaseWorkspace: (caseId: string, tab?: string) => void;
	onOpenClient360?: (client: IndividualClientRecord) => void;
	onSwitchToCompanies: () => void;
	onOpenInviteDialog: () => void;
}

const COMPANY_ENTITY_LABELS: Record<PanCompanyEntitySuggestion, string> = {
	LLP: "Limited Liability Partnership (LLP)",
	PRIVATE_LIMITED: "Private Limited Company",
	PUBLIC_LIMITED: "Public Limited Company",
	OPC: "One Person Company (OPC)",
	PARTNERSHIP: "Partnership Firm",
	PROPRIETORSHIP: "Proprietorship",
	TRUST: "Trust / Charitable Institution",
	AOP_BOI: "AOP / BOI / Society / Local Body",
};

const REGIME_LABELS: Record<string, string> = {
	INCOME_TAX: "Income Tax",
	ADVANCE_TAX: "Advance Tax",
	TDS_TCS: "TDS / TCS",
	GST: "GST",
	ROC_MCA: "ROC / MCA",
	PROFESSIONAL_TAX: "Professional Tax",
	UDYAM_MSME: "Udyam (MSME)",
	EPF_ESIC: "EPF / ESIC",
};

const CONSENT_BADGE_MAP: Record<string, { label: string; className: string }> = {
	CONSENTED: {
		label: "Consented",
		className:
			"bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300",
	},
	WALK_IN_ACTIVE: {
		label: "Walk-In Active",
		className:
			"bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300",
	},
	PENDING_CONSENT: {
		label: "Pending Consent",
		className:
			"bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300",
	},
	REVOKED: {
		label: "Declined / Revoked",
		className: "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300",
	},
};

/**
 * Unified PAN-First Client Onboarding & Individual/HUF Client Roster.
 *
 * Entering any PAN automatically detects Individual (`P`), HUF (`H`), or Non-Individual
 * (`C`, `F`, `T`, `A`, `B`, `L`, `J`, `G`) and adapts fields, ITR form eligibility,
 * statutory regimes, consent policy, and API routing in real time.
 */
export function CAIndividualClientsPanel({
	partnerId,
	globalAy,
	onOpenCaseWorkspace,
	onOpenClient360,
	onSwitchToCompanies,
	onOpenInviteDialog,
}: CAIndividualClientsPanelProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const [search, setSearch] = useState("");
	const [consentFilter, setConsentFilter] = useState("all");
	const [page, setPage] = useState(1);

	// Unified Add Client by PAN Dialog state
	const [addOpen, setAddOpen] = useState(false);
	const [pan, setPan] = useState("");

	// Individual / HUF fields
	const [fullName, setFullName] = useState("");
	const [mobile, setMobile] = useState("");
	const [email, setEmail] = useState("");
	const [dateOfBirth, setDateOfBirth] = useState("");
	const [residentialStatus, setResidentialStatus] = useState<
		"RESIDENT" | "NRI" | "RNOR"
	>("RESIDENT");
	const [assessmentYear, setAssessmentYear] = useState(globalAy || "2026-27");
	const [defaultItrForm, setDefaultItrForm] = useState("ITR-1");
	const [serviceType, setServiceType] = useState("ITR_FILING");
	const [autoCreateCase, setAutoCreateCase] = useState(true);

	// Non-Individual (Company Compliance Master) fields
	const [legalName, setLegalName] = useState("");
	const [entitySubType, setEntitySubType] =
		useState<PanCompanyEntitySuggestion>("PRIVATE_LIMITED");
	const [cinOrLlpin, setCinOrLlpin] = useState("");
	const [tan, setTan] = useState("");
	const [registeredState, setRegisteredState] = useState("Karnataka");
	const [gstFilingScheme, setGstFilingScheme] = useState<
		"MONTHLY" | "QRMP" | "COMPOSITION" | "EXEMPT"
	>("MONTHLY");

	const [addResult, setAddResult] = useState<UnifiedAddResult | null>(null);

	// Quick "+ New Case" Dialog state
	const [caseModalClient, setCaseModalClient] =
		useState<IndividualClientRecord | null>(null);
	const [taxMemoryClient, setTaxMemoryClient] =
		useState<IndividualClientRecord | null>(null);
	const [vaultClient, setVaultClient] =
		useState<IndividualClientRecord | null>(null);
	const [bulkImportOpen, setBulkImportOpen] = useState(false);
	const [reconOpen, setReconOpen] = useState(false);
	const [relationshipNode, setRelationshipNode] =
		useState<RelationshipNodeRef | null>(null);
	const [newCaseAy, setNewCaseAy] = useState("2026-27");
	const [newCaseForm, setNewCaseForm] = useState("ITR-1");
	const [newCaseService, setNewCaseService] = useState("ITR_FILING");

	const classification = useMemo(() => classifyPanEntity(pan), [pan]);

	// Automatically synchronize eligible ITR form & company entity sub-type when PAN changes
	useEffect(() => {
		if (!classification.workflowTrack) return;

		if (
			classification.workflowTrack === "INDIVIDUAL_HUF" &&
			classification.defaultItrForm
		) {
			if (!classification.eligibleItrForms.includes(defaultItrForm)) {
				setDefaultItrForm(classification.defaultItrForm);
			}
		}

		if (
			classification.workflowTrack === "COMPANY_COMPLIANCE" &&
			classification.defaultCompanyEntityType
		) {
			if (
				!classification.suggestedCompanyEntityTypes.includes(entitySubType)
			) {
				setEntitySubType(classification.defaultCompanyEntityType);
			}
		}
	}, [
		classification.entityCode,
		classification.workflowTrack,
		classification.defaultItrForm,
		classification.defaultCompanyEntityType,
		classification.eligibleItrForms,
		classification.suggestedCompanyEntityTypes,
		defaultItrForm,
		entitySubType,
	]);

	const { data: listRes, isLoading } = useQuery<{
		success: boolean;
		data: IndividualClientRecord[];
		pagination: {
			page: number;
			limit: number;
			total: number;
			totalPages: number;
		};
	}>({
		queryKey: [
			"/api/ca/individual-clients",
			page,
			search.trim(),
			consentFilter,
		],
		queryFn: async () => {
			const params = new URLSearchParams({
				page: String(page),
				limit: "20",
			});
			if (search.trim()) params.set("search", search.trim());
			if (consentFilter !== "all") params.set("consentStatus", consentFilter);
			return await apiRequest(`/api/ca/individual-clients?${params.toString()}`);
		},
	});

	const clients = listRes?.data || [];
	const pagination = listRes?.pagination || {
		page: 1,
		limit: 20,
		total: 0,
		totalPages: 1,
	};

	const resetAddForm = () => {
		setPan("");
		setFullName("");
		setMobile("");
		setEmail("");
		setDateOfBirth("");
		setResidentialStatus("RESIDENT");
		setAssessmentYear("2026-27");
		setDefaultItrForm("ITR-1");
		setServiceType("ITR_FILING");
		setAutoCreateCase(true);
		setLegalName("");
		setEntitySubType("PRIVATE_LIMITED");
		setCinOrLlpin("");
		setTan("");
		setRegisteredState("Karnataka");
		setGstFilingScheme("MONTHLY");
		setAddResult(null);
	};

	const addIndividualMutation = useMutation({
		mutationFn: async () => {
			return await apiRequest("/api/ca/individual-clients", {
				method: "POST",
				body: JSON.stringify({
					pan: pan.trim().toUpperCase(),
					fullName: fullName.trim(),
					mobile: mobile.trim() || undefined,
					email: email.trim() || undefined,
					dateOfBirth: dateOfBirth.trim() || undefined,
					residentialStatus,
					assessmentYear,
					defaultItrForm,
					serviceType,
					autoCreateCase,
				}),
			});
		},
		onSuccess: (res: {
			success: boolean;
			data: Omit<AddIndividualResultPayload, "mode">;
		}) => {
			setAddResult({ mode: "INDIVIDUAL_HUF", ...res.data });
			queryClient.invalidateQueries({
				queryKey: ["/api/ca/individual-clients"],
			});
			if (partnerId) {
				queryClient.invalidateQueries({
					queryKey: [`/api/ca/cases/${partnerId}`],
				});
				queryClient.invalidateQueries({
					queryKey: [`/api/ca/clients/${partnerId}`],
				});
				queryClient.invalidateQueries({
					queryKey: [`/api/ca/dashboard/${partnerId}`],
				});
			}
			if (res.data.alreadyExists) {
				toast({
					title: "Client Already in Roster",
					description: "This PAN is already registered under your practice.",
				});
			} else if (res.data.client.consentStatus === "PENDING_CONSENT") {
				toast({
					title: "Consent Link Generated",
					description:
						"Existing FintekPro user detected. Share the consent link to unlock filing access.",
				});
			} else {
				toast({
					title: `${classification.entityLabel} Client Added`,
					description: res.data.createdCase
						? "Client profile saved and tax case opened."
						: "Client profile saved.",
				});
			}
		},
		onError: (err: Error) => {
			toast({
				title: "Could Not Add Client",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const addCompanyMutation = useMutation({
		mutationFn: async () => {
			return await apiRequest("/api/ca/companies", {
				method: "POST",
				body: JSON.stringify({
					entityType: entitySubType,
					legalName: legalName.trim(),
					pan: pan.trim().toUpperCase(),
					cinOrLlpin: cinOrLlpin.trim().toUpperCase() || undefined,
					tan: tan.trim().toUpperCase() || undefined,
					registeredState,
					gstFilingScheme,
					managedByDesk: "CA_PRACTICE",
				}),
			});
		},
		onSuccess: (res: {
			success: boolean;
			data: { id: string; legalName: string; entityType: string; pan: string };
		}) => {
			queryClient.invalidateQueries({ queryKey: ["/api/ca/companies"] });
			setAddResult({
				mode: "COMPANY_COMPLIANCE",
				id: res.data.id,
				legalName: res.data.legalName,
				entityType: res.data.entityType,
				pan: res.data.pan,
				entityLabel: classification.entityLabel,
				applicableRegimes: classification.applicableRegimes,
				defaultItrForm: classification.defaultItrForm,
			});
			toast({
				title: `${classification.entityLabel} Added to Company Compliance`,
				description: `Auto-routed via PAN code '${classification.entityCode}'.`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Could Not Add Non-Individual Entity",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const createCaseMutation = useMutation({
		mutationFn: async () => {
			if (!caseModalClient) return null;
			return await apiRequest(
				`/api/ca/individual-clients/${caseModalClient.id}/cases`,
				{
					method: "POST",
					body: JSON.stringify({
						assessmentYear: newCaseAy,
						itrFormType: newCaseForm,
						serviceType: newCaseService,
					}),
				},
			);
		},
		onSuccess: (res: {
			success: boolean;
			data?: { alreadyExists: boolean; taxCase: { id: string } };
		} | null) => {
			if (!res?.data) return;
			queryClient.invalidateQueries({
				queryKey: ["/api/ca/individual-clients"],
			});
			if (partnerId) {
				queryClient.invalidateQueries({
					queryKey: [`/api/ca/cases/${partnerId}`],
				});
				queryClient.invalidateQueries({
					queryKey: [`/api/ca/clients/${partnerId}`],
				});
			}
			const createdId = res.data.taxCase.id;
			setCaseModalClient(null);
			toast({
				title: res.data.alreadyExists ? "Case Already Exists" : "Tax Case Created",
				description: "Opening case workspace.",
			});
			onOpenCaseWorkspace(createdId, "computation");
		},
		onError: (err: Error) => {
			toast({
				title: "Failed to Create Case",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const resendConsentMutation = useMutation({
		mutationFn: async (clientId: string) => {
			return await apiRequest(
				`/api/ca/individual-clients/${clientId}/resend-consent`,
				{ method: "POST" },
			);
		},
		onSuccess: (res: {
			success: boolean;
			data: { consentUrl: string; whatsAppShareUrl: string };
		}) => {
			if (res.data?.consentUrl) {
				navigator.clipboard?.writeText(res.data.consentUrl);
				toast({
					title: "Consent Link Copied",
					description:
						"A fresh 7-day consent link has been generated and copied to clipboard.",
				});
			}
		},
		onError: (err: Error) => {
			toast({
				title: "Could Not Generate Link",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const isIndividualTrack = classification.workflowTrack === "INDIVIDUAL_HUF";
	const isCompanyTrack = classification.workflowTrack === "COMPANY_COMPLIANCE";
	const isSubmitting =
		addIndividualMutation.isPending || addCompanyMutation.isPending;

	const canSubmit =
		classification.valid &&
		!isSubmitting &&
		(isIndividualTrack
			? fullName.trim().length >= 2
			: legalName.trim().length >= 2);

	const handleSubmit = () => {
		if (!classification.valid) return;
		if (isIndividualTrack) {
			addIndividualMutation.mutate();
		} else if (isCompanyTrack) {
			addCompanyMutation.mutate();
		}
	};

	const modalEligibleFormsForQuickCase =
		caseModalClient?.taxpayerCategory === "HUF"
			? ["ITR-2", "ITR-3", "ITR-4"]
			: ["ITR-1", "ITR-2", "ITR-3", "ITR-4"];

	return (
		<div className="space-y-4">
			{/* Action Header */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
				<div>
					<h2 className="text-xl font-semibold text-foreground">My Clients (PAN Auto-Detect)</h2>
					<p className="text-sm text-muted-foreground mt-0.5">
						Enter any PAN — FintekPro auto-detects Individual, HUF, Company,
						Firm/LLP, or Trust and routes to the right workflow.
					</p>
				</div>
				<div className="flex items-center gap-2">
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								variant="outline"
								className="gap-2"
								data-testid="btn-clients-more-actions"
							>
								<MoreHorizontal className="h-4 w-4" />
								Tools &amp; Import
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="w-52">
							<DropdownMenuItem
								onClick={() => setBulkImportOpen(true)}
								data-testid="btn-bulk-import-clients"
							>
								<FileSpreadsheet className="h-4 w-4 mr-2" />
								Bulk Import CSV
							</DropdownMenuItem>
							<DropdownMenuItem
								onClick={() => setReconOpen(true)}
								data-testid="btn-three-way-recon"
							>
								<Scale className="h-4 w-4 mr-2" />
								3-Way AIS / 26AS Recon
							</DropdownMenuItem>
							<DropdownMenuSeparator />
							<DropdownMenuItem
								onClick={onOpenInviteDialog}
								data-testid="btn-invite-client"
							>
								<Link2 className="h-4 w-4 mr-2" />
								Invite Client via Link
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
					<Button
						className="gap-2"
						onClick={() => {
							resetAddForm();
							setAddOpen(true);
						}}
						data-testid="btn-add-individual-pan"
					>
						<UserPlus className="h-4 w-4" />
						Add Client by PAN
					</Button>
				</div>
			</div>

			{/* Individual Roster Card */}
			<Card>
				<CardHeader className="pb-3">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
						<div>
							<CardTitle className="text-base">
								Individual & HUF PAN Roster
							</CardTitle>
							<CardDescription className="text-xs">
								PANs are AES-256-GCM encrypted at rest and masked in UI & logs.
								Non-individual PANs automatically route to{" "}
								<button
									type="button"
									onClick={onSwitchToCompanies}
									className="text-primary underline underline-offset-2 font-medium"
								>
									Company Compliance
								</button>
								.
							</CardDescription>
						</div>
						<div className="flex flex-wrap items-center gap-2">
							<div className="relative w-60">
								<Search className="h-4 w-4 text-muted-foreground absolute left-2.5 top-2.5" />
								<Input
									placeholder="Search name, email, masked PAN..."
									value={search}
									onChange={(e) => {
										setSearch(e.target.value);
										setPage(1);
									}}
									className="pl-8 h-9 text-xs"
									data-testid="input-search-individual-clients"
								/>
							</div>
							<Select
								value={consentFilter}
								onValueChange={(v) => {
									setConsentFilter(v);
									setPage(1);
								}}
							>
								<SelectTrigger className="w-44 h-9 text-xs">
									<SelectValue placeholder="Consent status" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="all">All Statuses</SelectItem>
									<SelectItem value="CONSENTED">Consented</SelectItem>
									<SelectItem value="WALK_IN_ACTIVE">Walk-In Active</SelectItem>
									<SelectItem value="PENDING_CONSENT">Pending Consent</SelectItem>
									<SelectItem value="REVOKED">Declined / Revoked</SelectItem>
								</SelectContent>
							</Select>
						</div>
					</div>
				</CardHeader>
				<CardContent>
					{isLoading ? (
						<div className="flex justify-center py-10">
							<RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
						</div>
					) : clients.length === 0 ? (
						<div className="text-center py-12 border rounded-lg bg-muted/20">
							<UserPlus className="h-10 w-10 text-muted-foreground mx-auto mb-3 opacity-60" />
							<h3 className="font-medium text-base mb-1">
								No individual PAN clients added yet
							</h3>
							<p className="text-sm text-muted-foreground max-w-md mx-auto mb-5">
								Click <strong>Add Client by PAN</strong> — Individual (P), HUF
								(H), Company (C), Firm/LLP (F), and Trust (T) PANs are
								auto-detected automatically.
							</p>
							<Button
								onClick={() => {
									resetAddForm();
									setAddOpen(true);
								}}
								className="gap-2"
							>
								<UserPlus className="h-4 w-4" />
								Add Client by PAN
							</Button>
						</div>
					) : (
						<>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Client</TableHead>
										<TableHead>Masked PAN</TableHead>
										<TableHead>Verification</TableHead>
										<TableHead>Consent</TableHead>
										<TableHead className="text-center">Cases</TableHead>
										<TableHead className="text-right">Actions</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{clients.map((client) => {
										const consentBadge =
											CONSENT_BADGE_MAP[client.consentStatus] ||
											CONSENT_BADGE_MAP.PENDING_CONSENT;
										const canOpenNewCase =
											client.consentStatus === "CONSENTED" ||
											client.consentStatus === "WALK_IN_ACTIVE";

										return (
											<TableRow key={client.id}>
												<TableCell>
													<div className="flex items-center gap-3">
														<Avatar className="h-8 w-8">
															<AvatarFallback className="text-xs bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
																{(client.fullName || "C")
																	.charAt(0)
																	.toUpperCase()}
															</AvatarFallback>
														</Avatar>
														<div>
															<button
																type="button"
																onClick={() => onOpenClient360?.(client)}
																className="font-medium text-sm text-left hover:text-primary hover:underline underline-offset-2"
															>
																{client.fullName}
															</button>
															<p className="text-xs text-muted-foreground">
																{client.email || client.mobile || (
																	<span className="italic">
																		{client.clientOrigin === "EXISTING_USER"
																			? "Contact protected until consent"
																			: "No contact provided"}
																	</span>
																)}
															</p>
														</div>
													</div>
												</TableCell>
												<TableCell>
													<div className="flex items-center gap-2">
														<span className="font-mono text-xs font-medium">
															{client.maskedPan}
														</span>
														<Badge variant="outline" className="text-[10px]">
															{client.taxpayerCategory === "HUF" ? "HUF" : "IND"}
														</Badge>
													</div>
												</TableCell>
												<TableCell>
													<Badge
														variant={
															client.panVerificationStatus === "verified"
																? "default"
																: "secondary"
														}
														className="text-[10px]"
													>
														{client.panVerificationStatus === "verified"
															? "PAN Verified"
															: client.panVerificationStatus === "name_mismatch"
																? "Name Mismatch"
																: "Format Valid"}
													</Badge>
												</TableCell>
												<TableCell>
													<Badge
														className={`text-[10px] ${consentBadge.className}`}
													>
														{consentBadge.label}
													</Badge>
												</TableCell>
												<TableCell className="text-center font-mono text-xs">
													{client.activeCasesCount}/{client.casesCount}
												</TableCell>
												<TableCell className="text-right">
													<div className="flex items-center justify-end gap-1.5">
														{onOpenClient360 && (
															<Button
																variant="default"
																size="sm"
																className="h-7 text-xs gap-1"
																onClick={() => onOpenClient360(client)}
																data-testid={`btn-client-360-${client.id}`}
															>
																<Sparkles className="h-3.5 w-3.5" />
																360°
															</Button>
														)}
														<Button
															variant="outline"
															size="sm"
															className="h-7 text-xs gap-1"
															onClick={() => setTaxMemoryClient(client)}
														>
															<Database className="h-3.5 w-3.5" />
															Tax Memory
														</Button>
														{client.latestCaseId && (
															<Button
																variant="ghost"
																size="sm"
																className="h-7 text-xs gap-1"
																onClick={() =>
																	onOpenCaseWorkspace(
																		client.latestCaseId!,
																		"computation",
																	)
																}
															>
																<Eye className="h-3.5 w-3.5" />
																Workspace
															</Button>
														)}
														<DropdownMenu>
															<DropdownMenuTrigger asChild>
																<Button
																	variant="ghost"
																	size="icon"
																	className="h-7 w-7"
																	title="More client actions"
																>
																	<MoreHorizontal className="h-4 w-4" />
																</Button>
															</DropdownMenuTrigger>
															<DropdownMenuContent align="end" className="w-48">
																<DropdownMenuItem
																	onClick={() => setVaultClient(client)}
																>
																	<KeyRound className="h-4 w-4 mr-2" />
																	Portal Vault &amp; AIS Password
																</DropdownMenuItem>
																<DropdownMenuItem
																	onClick={() =>
																		setRelationshipNode({
																			nodeType: "INDIVIDUAL",
																			id: client.id,
																			name: client.fullName,
																			maskedPan: client.maskedPan,
																		})
																	}
																>
																	<GitFork className="h-4 w-4 mr-2" />
																	Linked Group / Family
																</DropdownMenuItem>
																{canOpenNewCase && (
																	<DropdownMenuItem
																		onClick={() => {
																			const fallbackForm =
																				client.taxpayerCategory === "HUF"
																					? "ITR-2"
																					: "ITR-1";
																			setNewCaseAy(
																				client.assessmentYear || "2026-27",
																			);
																			setNewCaseForm(
																				client.taxpayerCategory === "HUF" &&
																					client.defaultItrForm === "ITR-1"
																					? "ITR-2"
																					: client.defaultItrForm ||
																							fallbackForm,
																			);
																			setNewCaseService(
																				client.serviceType || "ITR_FILING",
																			);
																			setCaseModalClient(client);
																		}}
																	>
																		<FilePlus2 className="h-4 w-4 mr-2" />
																		Open New AY Case
																	</DropdownMenuItem>
																)}
																{(client.consentStatus === "PENDING_CONSENT" ||
																	client.consentStatus === "WALK_IN_ACTIVE") && (
																	<>
																		<DropdownMenuSeparator />
																		<DropdownMenuItem
																			disabled={resendConsentMutation.isPending}
																			onClick={() =>
																				resendConsentMutation.mutate(client.id)
																			}
																		>
																			<Copy className="h-4 w-4 mr-2" />
																			Copy Consent Link
																		</DropdownMenuItem>
																	</>
																)}
															</DropdownMenuContent>
														</DropdownMenu>
													</div>
												</TableCell>
											</TableRow>
										);
									})}
								</TableBody>
							</Table>

							{pagination.totalPages > 1 && (
								<div className="flex items-center justify-between pt-4 text-xs text-muted-foreground">
									<span>
										Page {pagination.page} of {pagination.totalPages} (
										{pagination.total} clients)
									</span>
									<div className="flex gap-2">
										<Button
											variant="outline"
											size="sm"
											className="h-7 text-xs"
											disabled={page <= 1}
											onClick={() => setPage((p) => Math.max(1, p - 1))}
										>
											Previous
										</Button>
										<Button
											variant="outline"
											size="sm"
											className="h-7 text-xs"
											disabled={page >= pagination.totalPages}
											onClick={() => setPage((p) => p + 1)}
										>
											Next
										</Button>
									</div>
								</div>
							)}
						</>
					)}
				</CardContent>
			</Card>

			{/* Unified PAN-First Auto-Detect Add Client Dialog */}
			<Dialog
				open={addOpen}
				onOpenChange={(open) => {
					setAddOpen(open);
					if (!open) resetAddForm();
				}}
			>
				<DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<Sparkles className="h-5 w-5 text-primary" />
							Add Client by PAN (Auto-Detect)
						</DialogTitle>
						<DialogDescription className="text-xs">
							Enter the 10-character PAN first. Entity type, eligible ITR forms,
							statutory regimes, consent policy, and destination workflow are
							detected automatically.
						</DialogDescription>
					</DialogHeader>

					{!addResult ? (
						<div className="space-y-4 pt-1">
							{/* Step 1: PAN input */}
							<div>
								<Label htmlFor="ind-pan">PAN Number *</Label>
								<Input
									id="ind-pan"
									maxLength={10}
									placeholder="Enter any PAN (e.g. ABCDE1234F, AAACF1234E, ABYFM7655C)"
									value={pan}
									onChange={(e) => setPan(e.target.value.toUpperCase())}
									className="font-mono uppercase mt-1"
									data-testid="input-individual-pan"
								/>
							</div>

							{/* Live Auto-Detected Entity Strip (triggers at 4+ chars) */}
							{classification.broadCategory && (
								<div
									className={`rounded-lg border p-3 space-y-2 text-xs ${
										isCompanyTrack
											? "border-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/30 dark:border-indigo-800"
											: "border-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-800"
									}`}
									data-testid="pan-autodetect-strip"
								>
									<div className="flex flex-wrap items-center justify-between gap-2">
										<div className="flex items-center gap-2">
											<Badge
												className={
													isCompanyTrack
														? "bg-indigo-600 text-white text-[10px]"
														: "bg-emerald-600 text-white text-[10px]"
												}
											>
												{classification.broadCategory === "NON_INDIVIDUAL"
													? "Non-Individual"
													: classification.broadCategory}
											</Badge>
											<span className="font-semibold text-foreground">
												{classification.entityLabel} (Code:{" "}
												<code className="font-mono">{classification.entityCode}</code>)
											</span>
										</div>
										<span className="text-[11px] text-muted-foreground">
											{isCompanyTrack
												? "Routes to Company Compliance Master"
												: "Routes to Individual / HUF Roster"}
										</span>
									</div>

									<div className="flex flex-wrap gap-1.5">
										<Badge variant="outline" className="text-[10px] font-mono">
											ITR: {classification.eligibleItrForms.join(", ")}
										</Badge>
										{classification.applicableRegimes.map((r) => (
											<Badge
												key={r}
												variant="secondary"
												className="text-[10px]"
											>
												{REGIME_LABELS[r] || r}
											</Badge>
										))}
									</div>

									<p className="text-[11px] text-muted-foreground">
										Auth Track:{" "}
										<strong className="text-foreground">
											{classification.consentPolicy === "DPDP_INDIVIDUAL_CONSENT"
												? "DPDP Individual Consent (PAN last-4 challenge)"
												: "Authorized Signatory / DSC"}
										</strong>
										{classification.partialDetected &&
											" • Complete all 10 characters to submit."}
									</p>
								</div>
							)}

							{/* Error hint for unrecognized 4th char */}
							{pan.trim().length >= 4 &&
								classification.errorCode === "UNKNOWN_ENTITY_CODE" && (
									<p className="text-xs text-destructive bg-destructive/10 px-3 py-2 rounded border border-destructive/30">
										{classification.message}
									</p>
								)}

							{/* Adaptive Branch A: Individual / HUF */}
							{isIndividualTrack && (
								<>
									<div>
										<Label htmlFor="ind-name">
											{classification.entityCode === "H"
												? "HUF Name (as per PAN) *"
												: "Full Name (as per PAN) *"}
										</Label>
										<Input
											id="ind-name"
											placeholder={
												classification.entityCode === "H"
													? "e.g. Rajesh Kumar HUF"
													: "e.g. Rajesh Kumar"
											}
											value={fullName}
											onChange={(e) => setFullName(e.target.value)}
											className="mt-1"
											data-testid="input-individual-name"
										/>
									</div>

									<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
										<div>
											<Label htmlFor="ind-mobile">Mobile (optional)</Label>
											<Input
												id="ind-mobile"
												placeholder="9876543210"
												value={mobile}
												onChange={(e) => setMobile(e.target.value)}
												className="mt-1"
											/>
										</div>
										<div>
											<Label htmlFor="ind-email">Email (optional)</Label>
											<Input
												id="ind-email"
												type="email"
												placeholder="client@example.com"
												value={email}
												onChange={(e) => setEmail(e.target.value)}
												className="mt-1"
											/>
										</div>
									</div>

									<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
										<div>
											<Label htmlFor="ind-dob">
												{classification.entityCode === "H"
													? "Date of Formation (optional)"
													: "Date of Birth (optional)"}
											</Label>
											<Input
												id="ind-dob"
												type="date"
												value={dateOfBirth}
												onChange={(e) => setDateOfBirth(e.target.value)}
												className="mt-1"
											/>
										</div>
										<div>
											<Label>Residential Status</Label>
											<Select
												value={residentialStatus}
												onValueChange={(v) =>
													setResidentialStatus(v as "RESIDENT" | "NRI" | "RNOR")
												}
											>
												<SelectTrigger className="mt-1">
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="RESIDENT">Resident</SelectItem>
													<SelectItem value="NRI">
														Non-Resident (NRI)
													</SelectItem>
													<SelectItem value="RNOR">RNOR</SelectItem>
												</SelectContent>
											</Select>
										</div>
									</div>

									<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
										<div>
											<Label>Assessment Year</Label>
											<Select
												value={assessmentYear}
												onValueChange={setAssessmentYear}
											>
												<SelectTrigger className="mt-1">
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="2026-27">AY 2026-27</SelectItem>
													<SelectItem value="2025-26">AY 2025-26</SelectItem>
													<SelectItem value="2024-25">AY 2024-25</SelectItem>
												</SelectContent>
											</Select>
										</div>
										<div>
											<Label>ITR Form (Filtered)</Label>
											<Select
												value={defaultItrForm}
												onValueChange={setDefaultItrForm}
											>
												<SelectTrigger className="mt-1">
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													{classification.eligibleItrForms.map((form) => (
														<SelectItem key={form} value={form}>
															{form}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
										</div>
										<div>
											<Label>Service Type</Label>
											<Select
												value={serviceType}
												onValueChange={setServiceType}
											>
												<SelectTrigger className="mt-1">
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="ITR_FILING">ITR Filing</SelectItem>
													<SelectItem value="ADVANCE_TAX">
														Advance Tax
													</SelectItem>
													<SelectItem value="TAX_NOTICE">Tax Notice</SelectItem>
													<SelectItem value="FORM_15CB">Form 15CB</SelectItem>
													<SelectItem value="NET_WORTH_CERT">
														Net Worth Cert
													</SelectItem>
												</SelectContent>
											</Select>
										</div>
									</div>

									<div className="flex items-center space-x-2 pt-1">
										<Checkbox
											id="auto-create-case"
											checked={autoCreateCase}
											onCheckedChange={(checked) =>
												setAutoCreateCase(Boolean(checked))
											}
										/>
										<Label
											htmlFor="auto-create-case"
											className="text-xs font-normal cursor-pointer"
										>
											Open tax case immediately (walk-in clients; existing
											FintekPro users unlock after consent)
										</Label>
									</div>
								</>
							)}

							{/* Adaptive Branch B: Non-Individual (Company / LLP / Firm / Trust / AOP / BOI) */}
							{isCompanyTrack && (
								<>
									<div>
										<Label htmlFor="co-legal-name">Legal Name (as per PAN) *</Label>
										<Input
											id="co-legal-name"
											placeholder="e.g. FINTEKPRO FINANCIAL SERVICES LLP"
											value={legalName}
											onChange={(e) => setLegalName(e.target.value)}
											className="mt-1"
											data-testid="input-autodetect-legal-name"
										/>
									</div>

									<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
										<div>
											<Label>Entity Sub-Type (Auto-Filtered)</Label>
											<Select
												value={entitySubType}
												onValueChange={(v) =>
													setEntitySubType(v as PanCompanyEntitySuggestion)
												}
											>
												<SelectTrigger className="mt-1">
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													{classification.suggestedCompanyEntityTypes.map(
														(t) => (
															<SelectItem key={t} value={t}>
																{COMPANY_ENTITY_LABELS[t] || t}
															</SelectItem>
														),
													)}
												</SelectContent>
											</Select>
										</div>

										<div>
											<Label>Registered State</Label>
											<Select
												value={registeredState}
												onValueChange={setRegisteredState}
											>
												<SelectTrigger className="mt-1">
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="Karnataka">Karnataka</SelectItem>
													<SelectItem value="Maharashtra">Maharashtra</SelectItem>
													<SelectItem value="West Bengal">West Bengal</SelectItem>
													<SelectItem value="Tamil Nadu">Tamil Nadu</SelectItem>
													<SelectItem value="Gujarat">Gujarat</SelectItem>
													<SelectItem value="Telangana">Telangana</SelectItem>
													<SelectItem value="Delhi">Delhi</SelectItem>
												</SelectContent>
											</Select>
										</div>
									</div>

									<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
										{(classification.entityCode === "C" ||
											classification.entityCode === "F") && (
											<div>
												<Label htmlFor="co-cin">
													{classification.entityCode === "C"
														? "CIN (Optional)"
														: "LLPIN / Reg No. (Optional)"}
												</Label>
												<Input
													id="co-cin"
													placeholder={
														classification.entityCode === "C"
															? "U12345KA2024PTC000001"
															: "ACD-6942"
													}
													value={cinOrLlpin}
													onChange={(e) =>
														setCinOrLlpin(e.target.value.toUpperCase())
													}
													className="font-mono uppercase mt-1"
												/>
											</div>
										)}
										<div>
											<Label htmlFor="co-tan">TAN (Optional)</Label>
											<Input
												id="co-tan"
												placeholder="BLRM45653G"
												value={tan}
												onChange={(e) => setTan(e.target.value.toUpperCase())}
												className="font-mono uppercase mt-1"
											/>
										</div>
									</div>

									<div>
										<Label>GST Filing Scheme</Label>
										<Select
											value={gstFilingScheme}
											onValueChange={(v) =>
												setGstFilingScheme(
													v as "MONTHLY" | "QRMP" | "COMPOSITION" | "EXEMPT",
												)
											}
										>
											<SelectTrigger className="mt-1">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="MONTHLY">Monthly</SelectItem>
												<SelectItem value="QRMP">QRMP (Quarterly)</SelectItem>
												<SelectItem value="COMPOSITION">Composition</SelectItem>
												<SelectItem value="EXEMPT">Exempt / Not Registered</SelectItem>
											</SelectContent>
										</Select>
									</div>
								</>
							)}

							<div className="flex justify-end gap-2 pt-2">
								<Button variant="outline" onClick={() => setAddOpen(false)}>
									Cancel
								</Button>
								<Button
									disabled={!canSubmit}
									onClick={handleSubmit}
									data-testid="btn-submit-individual-pan"
								>
									{isSubmitting && (
										<RefreshCw className="h-4 w-4 mr-2 animate-spin" />
									)}
									{isCompanyTrack ? (
										<>
											<Building2 className="h-4 w-4 mr-1.5" />
											Register in Company Compliance
										</>
									) : (
										"Verify & Add Client"
									)}
								</Button>
							</div>
						</div>
					) : addResult.mode === "COMPANY_COMPLIANCE" ? (
						<div className="space-y-4 pt-2">
							<div className="p-4 rounded-lg border border-indigo-300 bg-indigo-50 dark:bg-indigo-950/30 dark:border-indigo-800 space-y-2">
								<div className="flex items-center gap-2 font-semibold text-indigo-800 dark:text-indigo-300 text-sm">
									<Building2 className="h-5 w-5" />
									Added to Company Compliance Master
								</div>
								<p className="text-xs text-muted-foreground">
									<strong>{addResult.legalName}</strong> ({addResult.entityType}{" "}
									• <span className="font-mono">{addResult.pan}</span>) was
									auto-classified as <strong>{addResult.entityLabel}</strong>{" "}
									{addResult.defaultItrForm && `(${addResult.defaultItrForm})`}.
								</p>
								<div className="flex flex-wrap gap-1.5 pt-1">
									{addResult.applicableRegimes.map((r) => (
										<Badge key={r} variant="outline" className="text-[10px]">
											{REGIME_LABELS[r] || r}
										</Badge>
									))}
								</div>
							</div>
							<div className="flex justify-end gap-2 pt-2">
								<Button
									onClick={() => {
										setAddOpen(false);
										resetAddForm();
										onSwitchToCompanies();
									}}
								>
									Open in Company Compliance
								</Button>
								<Button variant="outline" onClick={() => resetAddForm()}>
									Add Another
								</Button>
							</div>
						</div>
					) : (
						<div className="space-y-4 pt-2">
							{addResult.client.clientOrigin === "EXISTING_USER" &&
							addResult.client.consentStatus === "PENDING_CONSENT" ? (
								<div className="p-4 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 space-y-2">
									<div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300 text-sm">
										<ShieldCheck className="h-5 w-5" />
										DPDP Privacy Shield — Consent Required
									</div>
									<p className="text-xs text-muted-foreground">
										This PAN ({addResult.client.maskedPan}) belongs to an
										existing FintekPro user. Their contact details, portfolio,
										and tax history stay hidden until they approve your request
										using the secure link below.
									</p>
								</div>
							) : (
								<div className="p-4 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-800 space-y-1.5">
									<div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300 text-sm">
										<CheckCircle2 className="h-5 w-5" />
										{addResult.alreadyExists
											? "Client Already Exists"
											: "Walk-In Client Saved"}
									</div>
									<p className="text-xs text-muted-foreground">
										{addResult.client.fullName} (
										<span className="font-mono">
											{addResult.client.maskedPan}
										</span>
										) • {addResult.client.taxpayerCategory}
										{addResult.createdCase &&
											` • Case opened for AY ${addResult.createdCase.assessmentYear} (${addResult.createdCase.itrFormType})`}
									</p>
								</div>
							)}

							{addResult.verificationWarning && (
								<p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50/70 dark:bg-amber-950/20 px-3 py-2 rounded border">
									{addResult.verificationWarning}
								</p>
							)}

							{addResult.consentUrl && (
								<div className="space-y-2">
									<Label className="text-xs">
										Client Consent / Onboarding Link (valid 7 days)
									</Label>
									<div className="flex gap-2">
										<Input
											readOnly
											value={addResult.consentUrl}
											className="font-mono text-xs"
										/>
										<Button
											variant="outline"
											size="icon"
											onClick={() => {
												navigator.clipboard?.writeText(addResult.consentUrl!);
												toast({
													title: "Copied!",
													description: "Consent link copied to clipboard.",
												});
											}}
										>
											<Copy className="h-4 w-4" />
										</Button>
										{addResult.whatsAppShareUrl && (
											<Button
												variant="outline"
												size="icon"
												onClick={() =>
													window.open(addResult.whatsAppShareUrl!, "_blank")
												}
												title="Share via WhatsApp"
											>
												<ExternalLink className="h-4 w-4" />
											</Button>
										)}
									</div>
								</div>
							)}

							<div className="flex justify-end gap-2 pt-2">
								{addResult.createdCase && (
									<Button
										onClick={() => {
											const cid = addResult.createdCase!.id;
											setAddOpen(false);
											resetAddForm();
											onOpenCaseWorkspace(cid, "computation");
										}}
									>
										Open Case Workspace
									</Button>
								)}
								<Button variant="outline" onClick={() => resetAddForm()}>
									Add Another
								</Button>
								<Button variant="ghost" onClick={() => setAddOpen(false)}>
									Done
								</Button>
							</div>
						</div>
					)}
				</DialogContent>
			</Dialog>

			{/* Quick New Case Dialog */}
			<Dialog
				open={Boolean(caseModalClient)}
				onOpenChange={(open) => !open && setCaseModalClient(null)}
			>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Open New Tax Case</DialogTitle>
						<DialogDescription className="text-xs">
							{caseModalClient?.fullName} ({caseModalClient?.maskedPan})
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3 pt-2">
						<div>
							<Label>Assessment Year</Label>
							<Select value={newCaseAy} onValueChange={setNewCaseAy}>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="2026-27">AY 2026-27</SelectItem>
									<SelectItem value="2025-26">AY 2025-26</SelectItem>
									<SelectItem value="2024-25">AY 2024-25</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div>
							<Label>ITR Form</Label>
							<Select value={newCaseForm} onValueChange={setNewCaseForm}>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{modalEligibleFormsForQuickCase.map((form) => (
										<SelectItem key={form} value={form}>
											{form}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div>
							<Label>Service Type</Label>
							<Select value={newCaseService} onValueChange={setNewCaseService}>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="ITR_FILING">ITR Filing</SelectItem>
									<SelectItem value="ADVANCE_TAX">Advance Tax</SelectItem>
									<SelectItem value="TAX_NOTICE">Tax Notice</SelectItem>
									<SelectItem value="FORM_15CB">Form 15CB</SelectItem>
									<SelectItem value="NET_WORTH_CERT">Net Worth Cert</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="flex justify-end gap-2 pt-2">
							<Button
								variant="outline"
								onClick={() => setCaseModalClient(null)}
							>
								Cancel
							</Button>
							<Button
								disabled={createCaseMutation.isPending}
								onClick={() => createCaseMutation.mutate()}
							>
								{createCaseMutation.isPending && (
									<RefreshCw className="h-4 w-4 mr-2 animate-spin" />
								)}
								Create Case
							</Button>
						</div>
					</div>
				</DialogContent>
			</Dialog>

			<CATaxMemoryDialog
				owner={
					taxMemoryClient
						? {
								ownerType: "individual",
								id: taxMemoryClient.id,
								label: taxMemoryClient.fullName,
							}
						: null
				}
				open={Boolean(taxMemoryClient)}
				onOpenChange={(open) => {
					if (!open) setTaxMemoryClient(null);
				}}
			/>

			<CAPortalCredentialsDialog
				owner={
					vaultClient
						? {
								ownerType: "individual",
								id: vaultClient.id,
								label: vaultClient.fullName,
							}
						: null
				}
				open={Boolean(vaultClient)}
				onOpenChange={(open) => {
					if (!open) setVaultClient(null);
				}}
			/>

			<CABulkImportDialog
				open={bulkImportOpen}
				onOpenChange={setBulkImportOpen}
			/>

			<CAThreeWayReconDialog open={reconOpen} onOpenChange={setReconOpen} />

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
