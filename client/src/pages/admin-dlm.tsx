import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { apiRequest, queryClient, authedFetch } from "@/lib/queryClient";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import {
	Form,
	FormControl,
	FormField,
	FormItem,
	FormLabel,
	FormMessage,
} from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
	FileText,
	Plus,
	Search,
	Filter,
	AlertTriangle,
	CheckCircle,
	Clock,
	XCircle,
	Eye,
	Edit,
	ArrowRight,
	Calendar,
	Building2,
	Users,
	Shield as LucideShield,
	History,
	BarChart3,
	RefreshCw,
	GitCompare,
	Sparkles,
	Wand2,
} from "lucide-react";

const STATUS_COLORS: Record<string, string> = {
	draft: "bg-muted text-foreground",
	negotiation:
		"bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-200",
	review: "bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-200",
	approved:
		"bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-200",
	signed:
		"bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-200",
	legacy:
		"bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-200",
	expired: "bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-200",
	rejected: "bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-200",
	archived: "bg-muted text-muted-foreground",
};

const STATUS_ICONS: Record<string, any> = {
	draft: Clock,
	negotiation: RefreshCw,
	review: Eye,
	approved: CheckCircle,
	signed: LucideShield,
	legacy: FileText,
	expired: AlertTriangle,
	rejected: XCircle,
	archived: FileText,
};

const ENTITY_TYPES = [
	"vendor",
	"partner",
	"agent",
	"ca",
	"lender",
	"client",
	"regulator",
	"internal",
	"advocate",
	"consultant",
];
const AGREEMENT_TYPES = [
	"work_order",
	"statement_of_work",
	"service_agreement",
	"vendor_agreement",
	"advocate_engagement",
	"retainer_agreement",
	"consultancy_agreement",
	"sla",
	"partnership_agreement",
	"agent_agreement",
	"ca_engagement_letter",
	"lender_agreement",
	"client_agreement",
	"nda",
	"mou",
	"custom",
	"amendment",
	"addendum",
	"renewal",
	"termination",
	"compliance_declaration",
	"kyc_document",
	"regulatory_filing",
	"other",
];

const createDocumentSchema = z.object({
	title: z.string().min(1, "Title is required"),
	description: z.string().optional(),
	entityType: z.enum(ENTITY_TYPES as [string, ...string[]]),
	entityName: z.string().optional(),
	entityPan: z.string().optional(),
	agreementType: z.enum(AGREEMENT_TYPES as [string, ...string[]]),
	customAgreementTitle: z.string().optional(),
	effectiveDate: z.string().optional(),
	expiryDate: z.string().optional(),
	content: z.string().optional(),
	isLegacy: z.boolean().optional(),
	purpose: z.string().optional(),
	scopeOfWork: z.string().optional(),
	deliverables: z.string().optional(),
	commercialValue: z.string().optional(),
	paymentTerms: z.string().optional(),
	governingLaw: z.string().optional(),
	jurisdiction: z.string().optional(),
	specialClauses: z.string().optional(),
	refinementInstructions: z.string().optional(),
});

type CreateDocumentFormData = z.infer<typeof createDocumentSchema>;

export default function AdminDLMPage() {
	const { toast } = useToast();
	const [activeTab, setActiveTab] = useState("documents");
	const [searchTerm, setSearchTerm] = useState("");
	const [statusFilter, setStatusFilter] = useState<string>("all");
	const [entityTypeFilter, setEntityTypeFilter] = useState<string>("all");
	const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
	const [selectedDocument, setSelectedDocument] = useState<any>(null);
	const [draftInsights, setDraftInsights] = useState<{
		missingInputsWarnings?: string[];
		complianceChecklist?: string[];
		disclaimer?: string;
		fallbackUsed?: boolean;
	} | null>(null);

	const form = useForm<CreateDocumentFormData>({
		resolver: zodResolver(createDocumentSchema),
		defaultValues: {
			title: "",
			description: "",
			entityType: "vendor",
			agreementType: "work_order",
			customAgreementTitle: "",
			isLegacy: false,
			purpose: "",
			scopeOfWork: "",
			deliverables: "",
			commercialValue: "",
			paymentTerms: "Net 30 days from valid GST invoice, subject to applicable TDS",
			governingLaw: "Laws of India",
			jurisdiction: "Mumbai, Maharashtra",
			specialClauses: "",
			refinementInstructions: "",
		},
	});

	// Fetch documents
	const {
		data: documentsData,
		isLoading: documentsLoading,
		refetch: refetchDocuments,
	} = useQuery<any>({
		queryKey: ["/api/dlm/documents", statusFilter, entityTypeFilter],
		queryFn: async () => {
			const params = new URLSearchParams();
			if (statusFilter !== "all") params.append("status", statusFilter);
			if (entityTypeFilter !== "all")
				params.append("entityType", entityTypeFilter);
			const res = await authedFetch(`/api/dlm/documents?${params.toString()}`, {
				credentials: "include",
			});
			if (!res.ok) throw new Error("Failed to fetch documents");
			return res.json();
		},
	});

	// Fetch stats
	const { data: statsData, isLoading: statsLoading } = useQuery<any>({
		queryKey: ["/api/dlm/stats"],
	});

	// Create document mutation
	const createDocumentMutation = useMutation({
		mutationFn: async (data: CreateDocumentFormData) => {
			const payload = {
				title: data.title,
				description: data.description,
				entityType: data.entityType,
				entityName: data.entityName,
				entityPan: data.entityPan,
				agreementType: data.agreementType,
				effectiveDate: data.effectiveDate,
				expiryDate: data.expiryDate,
				content: data.content,
				isLegacy: data.isLegacy,
				metadata: {
					customAgreementTitle: data.customAgreementTitle || undefined,
					workOrderDetails:
						data.purpose ||
						data.scopeOfWork ||
						data.deliverables ||
						data.commercialValue
							? {
									purpose: data.purpose,
									scopeOfWork: data.scopeOfWork,
									deliverables: data.deliverables,
									commercialValue: data.commercialValue,
									paymentTerms: data.paymentTerms,
									governingLaw: data.governingLaw,
									jurisdiction: data.jurisdiction,
								}
							: undefined,
				},
			};
			return apiRequest("/api/dlm/documents", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(payload),
			});
		},
		onSuccess: () => {
			toast({ title: "Document created successfully" });
			setIsCreateDialogOpen(false);
			setDraftInsights(null);
			form.reset();
			queryClient.invalidateQueries({ queryKey: ["/api/dlm/documents"] });
			queryClient.invalidateQueries({ queryKey: ["/api/dlm/stats"] });
		},
		onError: (error: any) => {
			toast({
				title: "Failed to create document",
				description: error.message,
				variant: "destructive",
			});
		},
	});

	// AI / Template Agreement & Work Order Draft mutation
	const draftAgreementMutation = useMutation({
		mutationFn: async (mode: "generate" | "refine") => {
			const values = form.getValues();
			const purposeText =
				values.purpose?.trim() ||
				values.description?.trim() ||
				values.title?.trim();
			if (!purposeText || purposeText.length < 3) {
				throw new Error(
					"Enter a Title, Description, or Assignment Purpose before drafting.",
				);
			}
			return apiRequest("/api/dlm/draft-agreement", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					agreementType: values.agreementType,
					customAgreementTitle: values.customAgreementTitle,
					entityType: values.entityType,
					entityName: values.entityName,
					entityPan: values.entityPan,
					purpose: purposeText,
					scopeOfWork: values.scopeOfWork,
					deliverables: values.deliverables,
					commercialValue: values.commercialValue,
					paymentTerms: values.paymentTerms,
					effectiveDate: values.effectiveDate,
					expiryDate: values.expiryDate,
					governingLaw: values.governingLaw,
					jurisdiction: values.jurisdiction,
					specialClauses: values.specialClauses,
					existingDraft:
						mode === "refine" ? values.content : undefined,
					refinementInstructions:
						mode === "refine" ? values.refinementInstructions : undefined,
				}),
			});
		},
		onSuccess: (res: any) => {
			const draft = res?.data;
			if (!draft?.draftContent) return;
			if (!form.getValues("title")?.trim() && draft.title) {
				form.setValue("title", draft.title);
			}
			form.setValue("content", draft.draftContent);
			setDraftInsights({
				missingInputsWarnings: draft.missingInputsWarnings,
				complianceChecklist: draft.complianceChecklist,
				disclaimer: draft.disclaimer,
				fallbackUsed: draft.fallbackUsed,
			});
			toast({
				title: draft.fallbackUsed
					? "Template draft generated"
					: "AI draft generated",
				description:
					"Review and edit any bracketed placeholders before creating the document.",
			});
		},
		onError: (error: any) => {
			toast({
				title: "Drafting failed",
				description: error.message,
				variant: "destructive",
			});
		},
	});

	// Transition document mutation
	const transitionMutation = useMutation({
		mutationFn: async ({
			documentId,
			action,
			reason,
		}: { documentId: string; action: string; reason?: string }) => {
			return apiRequest(`/api/dlm/documents/${documentId}/transition`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ action, reason }),
			});
		},
		onSuccess: () => {
			toast({ title: "Document status updated" });
			queryClient.invalidateQueries({ queryKey: ["/api/dlm/documents"] });
			queryClient.invalidateQueries({ queryKey: ["/api/dlm/stats"] });
			setSelectedDocument(null);
		},
		onError: (error: any) => {
			toast({
				title: "Failed to update status",
				description: error.message,
				variant: "destructive",
			});
		},
	});

	const documents = documentsData?.data || [];
	const stats = statsData?.data;

	const filteredDocuments = documents.filter((doc: any) => {
		if (searchTerm) {
			const search = searchTerm.toLowerCase();
			return (
				doc.title?.toLowerCase().includes(search) ||
				doc.documentNumber?.toLowerCase().includes(search) ||
				doc.entityName?.toLowerCase().includes(search) ||
				doc.entityPan?.toLowerCase().includes(search)
			);
		}
		return true;
	});

	const formatDate = (dateStr: string | null) => {
		if (!dateStr) return "-";
		return new Date(dateStr).toLocaleDateString("en-IN", {
			day: "2-digit",
			month: "short",
			year: "numeric",
		});
	};

	const onSubmit = (data: CreateDocumentFormData) => {
		createDocumentMutation.mutate(data);
	};

	return (
		<div className="container mx-auto p-6 space-y-6">
			<div className="flex justify-between items-center">
				<div>
					<h1 className="text-3xl font-bold" data-testid="heading-dlm-title">
						Document Lifecycle Management
					</h1>
					<p className="text-muted-foreground">
						SEBI-compliant document governance and compliance system
					</p>
				</div>
				<Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
					<DialogTrigger asChild>
						<Button data-testid="button-create-document">
							<Plus className="w-4 h-4 mr-2" />
							Draft / New Agreement
						</Button>
					</DialogTrigger>
					<DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
						<DialogHeader>
							<DialogTitle>Draft Agreement or Work Order</DialogTitle>
							<DialogDescription>
								Create a custom agreement, work order, SOW, or engagement letter — draft manually or generate with AI
							</DialogDescription>
						</DialogHeader>
						<Form {...form}>
							<form
								onSubmit={form.handleSubmit(onSubmit)}
								className="space-y-4"
							>
								<FormField
									control={form.control}
									name="title"
									render={({ field }) => (
										<FormItem>
											<FormLabel>Document Title</FormLabel>
											<FormControl>
												<Input
													{...field}
													placeholder="e.g., Work Order - Cloud Migration / Retainer Agreement - Adv. Sharma"
													data-testid="input-document-title"
												/>
											</FormControl>
											<FormMessage />
										</FormItem>
									)}
								/>

								<div className="grid grid-cols-2 gap-4">
									<FormField
										control={form.control}
										name="entityType"
										render={({ field }) => (
											<FormItem>
												<FormLabel>Entity Type</FormLabel>
												<Select
													onValueChange={field.onChange}
													value={field.value}
												>
													<FormControl>
														<SelectTrigger data-testid="select-entity-type">
															<SelectValue placeholder="Select entity type" />
														</SelectTrigger>
													</FormControl>
													<SelectContent>
														{ENTITY_TYPES.map((type) => (
															<SelectItem key={type} value={type}>
																{type.charAt(0).toUpperCase() + type.slice(1)}
															</SelectItem>
														))}
													</SelectContent>
												</Select>
												<FormMessage />
											</FormItem>
										)}
									/>

									<FormField
										control={form.control}
										name="agreementType"
										render={({ field }) => (
											<FormItem>
												<FormLabel>Agreement Type</FormLabel>
												<Select
													onValueChange={field.onChange}
													value={field.value}
												>
													<FormControl>
														<SelectTrigger data-testid="select-agreement-type">
															<SelectValue placeholder="Select agreement type" />
														</SelectTrigger>
													</FormControl>
													<SelectContent>
														{AGREEMENT_TYPES.map((type) => (
															<SelectItem key={type} value={type}>
																{type
																	.split("_")
																	.map(
																		(w) =>
																			w.charAt(0).toUpperCase() + w.slice(1),
																	)
																	.join(" ")}
															</SelectItem>
														))}
													</SelectContent>
												</Select>
												<FormMessage />
											</FormItem>
										)}
									/>
								</div>

								{(form.watch("agreementType") === "custom" ||
									form.watch("agreementType") === "other" ||
									form.watch("agreementType") === "work_order") && (
									<FormField
										control={form.control}
										name="customAgreementTitle"
										render={({ field }) => (
											<FormItem>
												<FormLabel>
													Custom Agreement / Work Order Category Label
												</FormLabel>
												<FormControl>
													<Input
														{...field}
														placeholder="e.g., IT Development Work Order, Legal Retainer, Software License & Escrow"
														data-testid="input-custom-agreement-title"
													/>
												</FormControl>
												<FormMessage />
											</FormItem>
										)}
									/>
								)}

								<div className="grid grid-cols-2 gap-4">
									<FormField
										control={form.control}
										name="entityName"
										render={({ field }) => (
											<FormItem>
												<FormLabel>Counterparty / Assignee Name</FormLabel>
												<FormControl>
													<Input
														{...field}
														placeholder="e.g., ABC Tech Services Pvt Ltd / Adv. Rao"
														data-testid="input-entity-name"
													/>
												</FormControl>
												<FormMessage />
											</FormItem>
										)}
									/>

									<FormField
										control={form.control}
										name="entityPan"
										render={({ field }) => (
											<FormItem>
												<FormLabel>Counterparty PAN</FormLabel>
												<FormControl>
													<Input
														{...field}
														placeholder="e.g., AAAAA0000A"
														maxLength={10}
														data-testid="input-entity-pan"
													/>
												</FormControl>
												<FormMessage />
											</FormItem>
										)}
									/>
								</div>

								<div className="grid grid-cols-2 gap-4">
									<FormField
										control={form.control}
										name="effectiveDate"
										render={({ field }) => (
											<FormItem>
												<FormLabel>Effective Date</FormLabel>
												<FormControl>
													<Input
														type="date"
														{...field}
														data-testid="input-effective-date"
													/>
												</FormControl>
												<FormMessage />
											</FormItem>
										)}
									/>

									<FormField
										control={form.control}
										name="expiryDate"
										render={({ field }) => (
											<FormItem>
												<FormLabel>Expiry / Completion Date</FormLabel>
												<FormControl>
													<Input
														type="date"
														{...field}
														data-testid="input-expiry-date"
													/>
												</FormControl>
												<FormMessage />
											</FormItem>
										)}
									/>
								</div>

								<FormField
									control={form.control}
									name="description"
									render={({ field }) => (
										<FormItem>
											<FormLabel>Summary / Description</FormLabel>
											<FormControl>
												<Textarea
													{...field}
													rows={2}
													placeholder="Brief summary of the agreement or work order..."
													data-testid="input-description"
												/>
											</FormControl>
											<FormMessage />
										</FormItem>
									)}
								/>

								{/* AI / Work Order Drafting Studio */}
								<div className="border rounded-lg p-4 space-y-3 bg-muted/30">
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<div className="flex items-center gap-2">
											<Sparkles className="w-4 h-4 text-primary" />
											<span className="font-medium text-sm">
												Work Order & Agreement Drafting Studio
											</span>
										</div>
										<Button
											type="button"
											size="sm"
											variant="secondary"
											disabled={draftAgreementMutation.isPending}
											onClick={() => draftAgreementMutation.mutate("generate")}
											data-testid="button-ai-draft-agreement"
										>
											<Wand2 className="w-4 h-4 mr-2" />
											{draftAgreementMutation.isPending
												? "Drafting..."
												: "Draft with AI"}
										</Button>
									</div>

									<FormField
										control={form.control}
										name="purpose"
										render={({ field }) => (
											<FormItem>
												<FormLabel className="text-xs">
													Assignment Purpose / Brief
												</FormLabel>
												<FormControl>
													<Textarea
														{...field}
														rows={2}
														placeholder="Describe what FintekPro is assigning or contracting (e.g., Assign mobile app penetration testing work order with 2-week SLA and remediation re-test)..."
														data-testid="input-draft-purpose"
													/>
												</FormControl>
												<FormMessage />
											</FormItem>
										)}
									/>

									<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
										<FormField
											control={form.control}
											name="scopeOfWork"
											render={({ field }) => (
												<FormItem>
													<FormLabel className="text-xs">
														Scope of Work
													</FormLabel>
													<FormControl>
														<Textarea
															{...field}
															rows={2}
															placeholder="Key tasks, responsibilities, or legal representation scope..."
															data-testid="input-draft-scope"
														/>
													</FormControl>
												</FormItem>
											)}
										/>
										<FormField
											control={form.control}
											name="deliverables"
											render={({ field }) => (
												<FormItem>
													<FormLabel className="text-xs">
														Deliverables & Milestones
													</FormLabel>
													<FormControl>
														<Textarea
															{...field}
															rows={2}
															placeholder="e.g., M1: Architecture sign-off (Week 1), M2: Final UAT handover (Week 4)..."
															data-testid="input-draft-deliverables"
														/>
													</FormControl>
												</FormItem>
											)}
										/>
									</div>

									<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
										<FormField
											control={form.control}
											name="commercialValue"
											render={({ field }) => (
												<FormItem>
													<FormLabel className="text-xs">
														Commercial Value / Fee Cap
													</FormLabel>
													<FormControl>
														<Input
															{...field}
															placeholder="e.g., INR 4,50,000 + applicable GST"
															data-testid="input-draft-commercial-value"
														/>
													</FormControl>
												</FormItem>
											)}
										/>
										<FormField
											control={form.control}
											name="paymentTerms"
											render={({ field }) => (
												<FormItem>
													<FormLabel className="text-xs">
														Payment Terms & TDS
													</FormLabel>
													<FormControl>
														<Input
															{...field}
															placeholder="e.g., 40% advance, 60% on UAT sign-off, Net 30 days"
															data-testid="input-draft-payment-terms"
														/>
													</FormControl>
												</FormItem>
											)}
										/>
									</div>

									<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
										<FormField
											control={form.control}
											name="governingLaw"
											render={({ field }) => (
												<FormItem>
													<FormLabel className="text-xs">
														Governing Law
													</FormLabel>
													<FormControl>
														<Input
															{...field}
															placeholder="Laws of India"
															data-testid="input-draft-governing-law"
														/>
													</FormControl>
												</FormItem>
											)}
										/>
										<FormField
											control={form.control}
											name="jurisdiction"
											render={({ field }) => (
												<FormItem>
													<FormLabel className="text-xs">
														Jurisdiction / Arbitration Seat
													</FormLabel>
													<FormControl>
														<Input
															{...field}
															placeholder="Mumbai, Maharashtra"
															data-testid="input-draft-jurisdiction"
														/>
													</FormControl>
												</FormItem>
											)}
										/>
									</div>

									<FormField
										control={form.control}
										name="specialClauses"
										render={({ field }) => (
											<FormItem>
												<FormLabel className="text-xs">
													Special / Custom Clauses (Optional)
												</FormLabel>
												<FormControl>
													<Input
														{...field}
														placeholder="e.g., 100% IP transfer, Rs. 5,000/day SLA penalty, SEBI audit right..."
														data-testid="input-draft-special-clauses"
													/>
												</FormControl>
											</FormItem>
										)}
									/>
								</div>

								<FormField
									control={form.control}
									name="content"
									render={({ field }) => (
										<FormItem>
											<FormLabel>
												Agreement / Work Order Draft Content (Editable)
											</FormLabel>
											<FormControl>
												<Textarea
													{...field}
													rows={12}
													className="font-mono text-xs leading-relaxed"
													placeholder="Click 'Draft with AI' above to generate a complete draft, or write/paste your own agreement text here..."
													data-testid="input-content"
												/>
											</FormControl>
											<FormMessage />
										</FormItem>
									)}
								/>

								{form.watch("content")?.trim() && (
									<div className="flex gap-2 items-end">
										<div className="flex-1">
											<FormField
												control={form.control}
												name="refinementInstructions"
												render={({ field }) => (
													<FormItem>
														<FormLabel className="text-xs">
															Refine Current Draft with AI
														</FormLabel>
														<FormControl>
															<Input
																{...field}
																placeholder="e.g., Cap liability at 1x contract value and add 30-day termination notice..."
																data-testid="input-draft-refine"
															/>
														</FormControl>
													</FormItem>
												)}
											/>
										</div>
										<Button
											type="button"
											variant="outline"
											size="sm"
											disabled={draftAgreementMutation.isPending}
											onClick={() => draftAgreementMutation.mutate("refine")}
											data-testid="button-ai-refine-agreement"
										>
											<RefreshCw className="w-4 h-4 mr-1" />
											Refine Draft
										</Button>
									</div>
								)}

								{draftInsights && (
									<div className="border rounded-md p-3 text-xs space-y-2 bg-amber-50/50 dark:bg-amber-950/20">
										{draftInsights.missingInputsWarnings &&
											draftInsights.missingInputsWarnings.length > 0 && (
												<div>
													<p className="font-semibold text-amber-800 dark:text-amber-300">
														Items to verify / fill before signing:
													</p>
													<ul className="list-disc pl-4 text-muted-foreground">
														{draftInsights.missingInputsWarnings.map((w, i) => (
															<li key={i}>{w}</li>
														))}
													</ul>
												</div>
											)}
										{draftInsights.complianceChecklist &&
											draftInsights.complianceChecklist.length > 0 && (
												<div>
													<p className="font-semibold text-emerald-800 dark:text-emerald-300">
														Drafted compliance coverage:
													</p>
													<ul className="list-disc pl-4 text-muted-foreground">
														{draftInsights.complianceChecklist.map((c, i) => (
															<li key={i}>{c}</li>
														))}
													</ul>
												</div>
											)}
										{draftInsights.disclaimer && (
											<p className="italic text-muted-foreground">
												{draftInsights.disclaimer}
											</p>
										)}
									</div>
								)}

								<DialogFooter>
									<Button
										type="button"
										variant="outline"
										onClick={() => setIsCreateDialogOpen(false)}
									>
										Cancel
									</Button>
									<Button
										type="submit"
										disabled={createDocumentMutation.isPending}
										data-testid="button-submit-document"
									>
										{createDocumentMutation.isPending
											? "Creating..."
											: "Create Document"}
									</Button>
								</DialogFooter>
							</form>
						</Form>
					</DialogContent>
				</Dialog>
			</div>

			{/* Dashboard Stats */}
			<div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
				<Card>
					<CardContent className="p-4">
						<div className="flex items-center gap-2">
							<FileText className="w-8 h-8 text-blue-500" />
							<div>
								<p className="text-2xl font-bold">
									{stats?.totalDocuments || 0}
								</p>
								<p className="text-xs text-muted-foreground">Total Documents</p>
							</div>
						</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="p-4">
						<div className="flex items-center gap-2">
							<Clock className="w-8 h-8 text-muted-foreground" />
							<div>
								<p className="text-2xl font-bold">
									{stats?.statusCounts?.draft || 0}
								</p>
								<p className="text-xs text-muted-foreground">Drafts</p>
							</div>
						</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="p-4">
						<div className="flex items-center gap-2">
							<RefreshCw className="w-8 h-8 text-yellow-500" />
							<div>
								<p className="text-2xl font-bold">
									{stats?.statusCounts?.negotiation || 0}
								</p>
								<p className="text-xs text-muted-foreground">In Negotiation</p>
							</div>
						</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="p-4">
						<div className="flex items-center gap-2">
							<Eye className="w-8 h-8 text-blue-500" />
							<div>
								<p className="text-2xl font-bold">
									{stats?.statusCounts?.review || 0}
								</p>
								<p className="text-xs text-muted-foreground">Under Review</p>
							</div>
						</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="p-4">
						<div className="flex items-center gap-2">
							<CheckCircle className="w-8 h-8 text-green-500" />
							<div>
								<p className="text-2xl font-bold">
									{stats?.statusCounts?.signed || 0}
								</p>
								<p className="text-xs text-muted-foreground">Signed</p>
							</div>
						</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="p-4">
						<div className="flex items-center gap-2">
							<AlertTriangle className="w-8 h-8 text-red-500" />
							<div>
								<p className="text-2xl font-bold">
									{stats?.expiringDocuments?.length || 0}
								</p>
								<p className="text-xs text-muted-foreground">Expiring Soon</p>
							</div>
						</div>
					</CardContent>
				</Card>
			</div>

			<Tabs value={activeTab} onValueChange={setActiveTab}>
				<TabsList>
					<TabsTrigger value="documents" data-testid="tab-documents">
						<FileText className="w-4 h-4 mr-2" />
						Documents
					</TabsTrigger>
					<TabsTrigger value="expiring" data-testid="tab-expiring">
						<Calendar className="w-4 h-4 mr-2" />
						Expiring Soon
					</TabsTrigger>
					<TabsTrigger value="high-risk" data-testid="tab-high-risk">
						<AlertTriangle className="w-4 h-4 mr-2" />
						High Risk
					</TabsTrigger>
					<TabsTrigger value="activity" data-testid="tab-activity">
						<History className="w-4 h-4 mr-2" />
						Recent Activity
					</TabsTrigger>
				</TabsList>

				<TabsContent value="documents" className="space-y-4">
					{/* Filters */}
					<Card>
						<CardContent className="p-4">
							<div className="flex flex-wrap gap-4">
								<div className="flex-1 min-w-[200px]">
									<div className="relative">
										<Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
										<Input
											placeholder="Search by title, document number, entity name or PAN..."
											value={searchTerm}
											onChange={(e) => setSearchTerm(e.target.value)}
											className="pl-10"
											data-testid="input-search"
										/>
									</div>
								</div>
								<Select value={statusFilter} onValueChange={setStatusFilter}>
									<SelectTrigger
										className="w-[150px]"
										data-testid="filter-status"
									>
										<SelectValue placeholder="Status" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="all">All Statuses</SelectItem>
										<SelectItem value="draft">Draft</SelectItem>
										<SelectItem value="negotiation">Negotiation</SelectItem>
										<SelectItem value="review">Review</SelectItem>
										<SelectItem value="approved">Approved</SelectItem>
										<SelectItem value="signed">Signed</SelectItem>
										<SelectItem value="legacy">Legacy</SelectItem>
										<SelectItem value="expired">Expired</SelectItem>
									</SelectContent>
								</Select>
								<Select
									value={entityTypeFilter}
									onValueChange={setEntityTypeFilter}
								>
									<SelectTrigger
										className="w-[150px]"
										data-testid="filter-entity-type"
									>
										<SelectValue placeholder="Entity Type" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="all">All Entities</SelectItem>
										{ENTITY_TYPES.map((type) => (
											<SelectItem key={type} value={type}>
												{type.charAt(0).toUpperCase() + type.slice(1)}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<Button
									variant="outline"
									onClick={() => refetchDocuments()}
									data-testid="button-refresh"
								>
									<RefreshCw className="w-4 h-4 mr-2" />
									Refresh
								</Button>
							</div>
						</CardContent>
					</Card>

					{/* Documents List */}
					<Card>
						<CardHeader>
							<CardTitle>Document Library</CardTitle>
							<CardDescription>
								{filteredDocuments.length} document
								{filteredDocuments.length !== 1 ? "s" : ""} found
							</CardDescription>
						</CardHeader>
						<CardContent>
							{documentsLoading ? (
								<div className="flex items-center justify-center py-8">
									<RefreshCw className="w-6 h-6 animate-spin" />
								</div>
							) : filteredDocuments.length === 0 ? (
								<div className="text-center py-8 text-muted-foreground">
									<FileText className="w-12 h-12 mx-auto mb-4 opacity-50" />
									<p>
										No documents found. Create your first document to get
										started.
									</p>
								</div>
							) : (
								<ScrollArea className="h-[500px]">
									<div className="space-y-3">
										{filteredDocuments.map((doc: any) => {
											const StatusIcon = STATUS_ICONS[doc.status] || FileText;
											return (
												<div
													key={doc.id}
													className="flex items-center justify-between p-4 border rounded-lg hover:bg-muted/50 transition-colors"
													data-testid={`document-row-${doc.id}`}
												>
													<div className="flex items-center gap-4">
														<div
															className={`p-2 rounded-lg ${STATUS_COLORS[doc.status]}`}
														>
															<StatusIcon className="w-5 h-5" />
														</div>
														<div>
															<h4 className="font-medium">{doc.title}</h4>
															<div className="flex items-center gap-2 text-sm text-muted-foreground">
																<span>{doc.documentNumber}</span>
																<span>•</span>
																<span>{doc.entityName || doc.entityType}</span>
																{doc.entityPan && (
																	<>
																		<span>•</span>
																		<span className="font-mono">
																			{doc.entityPan}
																		</span>
																	</>
																)}
															</div>
														</div>
													</div>
													<div className="flex items-center gap-4">
														<div className="text-right text-sm">
															<Badge
																variant="outline"
																className={STATUS_COLORS[doc.status]}
															>
																{(doc.status || "pending")
																	.charAt(0)
																	.toUpperCase() +
																	(doc.status || "pending").slice(1)}
															</Badge>
															<p className="text-muted-foreground mt-1">
																{doc.expiryDate
																	? `Expires: ${formatDate(doc.expiryDate)}`
																	: "No expiry"}
															</p>
														</div>
														<div className="flex items-center gap-2">
															{doc.riskScore > 70 && (
																<Badge
																	variant="destructive"
																	className="flex items-center gap-1"
																>
																	<AlertTriangle className="w-3 h-3" />
																	Risk: {doc.riskScore}
																</Badge>
															)}
															<Link href={`/admin/dlm/negotiate/${doc.id}`}>
																<Button
																	variant="outline"
																	size="sm"
																	data-testid={`button-negotiate-${doc.id}`}
																>
																	<GitCompare className="w-4 h-4 mr-1" />
																	Negotiate
																</Button>
															</Link>
															<Button
																variant="ghost"
																size="sm"
																onClick={() => setSelectedDocument(doc)}
																data-testid={`button-view-${doc.id}`}
															>
																<Eye className="w-4 h-4" />
															</Button>
														</div>
													</div>
												</div>
											);
										})}
									</div>
								</ScrollArea>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="expiring">
					<Card>
						<CardHeader>
							<CardTitle className="flex items-center gap-2">
								<Calendar className="w-5 h-5" />
								Documents Expiring in 90 Days
							</CardTitle>
						</CardHeader>
						<CardContent>
							{stats?.expiringDocuments?.length > 0 ? (
								<div className="space-y-3">
									{stats.expiringDocuments.map((doc: any) => (
										<div
											key={doc.id}
											className="flex items-center justify-between p-4 border rounded-lg"
										>
											<div>
												<h4 className="font-medium">{doc.title}</h4>
												<p className="text-sm text-muted-foreground">
													{doc.entityName}
												</p>
											</div>
											<div className="text-right">
												<Badge
													variant="outline"
													className="bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-200"
												>
													Expires: {formatDate(doc.expiryDate)}
												</Badge>
											</div>
										</div>
									))}
								</div>
							) : (
								<p className="text-center text-muted-foreground py-8">
									No documents expiring soon
								</p>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="high-risk">
					<Card>
						<CardHeader>
							<CardTitle className="flex items-center gap-2">
								<AlertTriangle className="w-5 h-5 text-red-500" />
								High Risk Documents (Score 70+)
							</CardTitle>
						</CardHeader>
						<CardContent>
							{stats?.highRiskDocuments?.length > 0 ? (
								<div className="space-y-3">
									{stats.highRiskDocuments.map((doc: any) => (
										<div
											key={doc.id}
											className="flex items-center justify-between p-4 border rounded-lg border-red-200 dark:border-red-800"
										>
											<div>
												<h4 className="font-medium">{doc.title}</h4>
												<p className="text-sm text-muted-foreground">
													{doc.entityName}
												</p>
											</div>
											<Badge variant="destructive">
												Risk Score: {doc.riskScore}
											</Badge>
										</div>
									))}
								</div>
							) : (
								<p className="text-center text-muted-foreground py-8">
									No high-risk documents
								</p>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="activity">
					<Card>
						<CardHeader>
							<CardTitle className="flex items-center gap-2">
								<History className="w-5 h-5" />
								Recent Activity
							</CardTitle>
						</CardHeader>
						<CardContent>
							{stats?.recentActivity?.length > 0 ? (
								<ScrollArea className="h-[400px]">
									<div className="space-y-3">
										{stats.recentActivity.map((event: any) => (
											<div
												key={event.id}
												className="flex items-start gap-4 p-3 border rounded-lg"
											>
												<div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-full">
													<History className="w-4 h-4 text-blue-600" />
												</div>
												<div className="flex-1">
													<p className="font-medium">
														{(event.eventType || "event")
															.replace(/_/g, " ")
															.replace(/\b\w/g, (l: string) => l.toUpperCase())}
													</p>
													<p className="text-sm text-muted-foreground">
														{event.actorRole && `by ${event.actorRole}`} •{" "}
														{formatDate(event.createdAt)}
													</p>
												</div>
											</div>
										))}
									</div>
								</ScrollArea>
							) : (
								<p className="text-center text-muted-foreground py-8">
									No recent activity
								</p>
							)}
						</CardContent>
					</Card>
				</TabsContent>
			</Tabs>

			{/* Document Detail Dialog */}
			{selectedDocument && (
				<Dialog
					open={!!selectedDocument}
					onOpenChange={() => setSelectedDocument(null)}
				>
					<DialogContent className="max-w-2xl">
						<DialogHeader>
							<DialogTitle>{selectedDocument.title}</DialogTitle>
							<DialogDescription>
								{selectedDocument.documentNumber}
							</DialogDescription>
						</DialogHeader>
						<div className="space-y-4">
							<div className="grid grid-cols-2 gap-4">
								<div>
									<p className="text-sm text-muted-foreground">Entity</p>
									<p className="font-medium">
										{selectedDocument.entityName || selectedDocument.entityType}
									</p>
								</div>
								<div>
									<p className="text-sm text-muted-foreground">
										Agreement Type
									</p>
									<p className="font-medium">
										{selectedDocument.agreementType?.replace(/_/g, " ")}
									</p>
								</div>
								<div>
									<p className="text-sm text-muted-foreground">Status</p>
									<Badge className={STATUS_COLORS[selectedDocument.status]}>
										{selectedDocument.status}
									</Badge>
								</div>
								<div>
									<p className="text-sm text-muted-foreground">Risk Score</p>
									<p className="font-medium">
										{selectedDocument.riskScore || 0}/100
									</p>
								</div>
								<div>
									<p className="text-sm text-muted-foreground">
										Effective Date
									</p>
									<p className="font-medium">
										{formatDate(selectedDocument.effectiveDate)}
									</p>
								</div>
								<div>
									<p className="text-sm text-muted-foreground">Expiry Date</p>
									<p className="font-medium">
										{formatDate(selectedDocument.expiryDate)}
									</p>
								</div>
							</div>

							{selectedDocument.description && (
								<div>
									<p className="text-sm text-muted-foreground">Description</p>
									<p>{selectedDocument.description}</p>
								</div>
							)}

							{/* Workflow Actions */}
							<div className="pt-4 border-t">
								<p className="text-sm font-medium mb-2">Available Actions</p>
								<div className="flex flex-wrap gap-2">
									{selectedDocument.status === "draft" && (
										<>
											<Button
												size="sm"
												onClick={() =>
													transitionMutation.mutate({
														documentId: selectedDocument.id,
														action: "submit_for_negotiation",
													})
												}
												data-testid="action-submit-negotiation"
											>
												Submit for Negotiation
											</Button>
											<Button
												size="sm"
												variant="outline"
												onClick={() =>
													transitionMutation.mutate({
														documentId: selectedDocument.id,
														action: "submit_for_review",
													})
												}
												data-testid="action-submit-review"
											>
												Submit for Review
											</Button>
										</>
									)}
									{selectedDocument.status === "negotiation" && (
										<Button
											size="sm"
											onClick={() =>
												transitionMutation.mutate({
													documentId: selectedDocument.id,
													action: "submit_for_review",
												})
											}
										>
											Submit for Review
										</Button>
									)}
									{selectedDocument.status === "review" && (
										<>
											<Button
												size="sm"
												className="bg-green-600 hover:bg-green-700"
												onClick={() =>
													transitionMutation.mutate({
														documentId: selectedDocument.id,
														action: "approve",
													})
												}
												data-testid="action-approve"
											>
												Approve
											</Button>
											<Button
												size="sm"
												variant="outline"
												onClick={() =>
													transitionMutation.mutate({
														documentId: selectedDocument.id,
														action: "send_back",
													})
												}
											>
												Send Back
											</Button>
											<Button
												size="sm"
												variant="destructive"
												onClick={() =>
													transitionMutation.mutate({
														documentId: selectedDocument.id,
														action: "reject",
													})
												}
											>
												Reject
											</Button>
										</>
									)}
									{selectedDocument.status === "approved" && (
										<Button
											size="sm"
											className="bg-emerald-600 hover:bg-emerald-700"
											onClick={() =>
												transitionMutation.mutate({
													documentId: selectedDocument.id,
													action: "sign",
												})
											}
											data-testid="action-sign"
										>
											<LucideShield className="w-4 h-4 mr-2" />
											Mark as Signed
										</Button>
									)}
									<Button
										size="sm"
										variant="ghost"
										onClick={() =>
											transitionMutation.mutate({
												documentId: selectedDocument.id,
												action: "archive",
											})
										}
									>
										Archive
									</Button>
								</div>
							</div>
						</div>
					</DialogContent>
				</Dialog>
			)}
		</div>
	);
}
