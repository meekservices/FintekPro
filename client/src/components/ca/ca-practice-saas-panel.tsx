/**
 * CA Practice SaaS Subscription & GST Invoicing Panel
 *
 * Uses partner-scoped DB-backed `/api/ca/saas/*` endpoints with canonical
 * backend DTO fields (`key`, `monthlyBasePriceInr`, `annualBasePriceInr`,
 * `maxClients`, `maxTeamSeats`, `baseAmountInr`, `cgstAmountInr`, `sgstAmountInr`,
 * `igstAmountInr`, `totalPayableInr`, `isInterstate`).
 *
 * @engineVersion FINTEK-CA-SAAS-v1.1
 */

import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
	CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
	CheckCircle2,
	ShieldCheck,
	Receipt,
	Clock,
	Sparkles,
	RefreshCw,
} from "lucide-react";

type TierKey = "CA_STARTER" | "CA_PROFESSIONAL" | "CA_ENTERPRISE";
type BillingCycle = "MONTHLY" | "ANNUAL";

interface SaasTier {
	key: TierKey;
	name: string;
	monthlyBasePriceInr: number;
	annualBasePriceInr: number;
	maxClients: number;
	maxTeamSeats: number;
	features: string[];
	recommended?: boolean;
}

interface InvoicePreview {
	tierKey: TierKey;
	billingCycle: BillingCycle;
	baseAmountInr: number;
	discountInr: number;
	taxableAmountInr: number;
	gstRatePercent: number;
	cgstAmountInr: number;
	sgstAmountInr: number;
	igstAmountInr: number;
	totalPayableInr: number;
	isInterstate: boolean;
	sacCode: string;
}

interface ActiveSubscription {
	subscriptionId: string;
	tierKey: TierKey;
	billingCycle: BillingCycle;
	status: "ACTIVE" | "PAUSED" | "EXPIRED" | "CANCELLED";
	currentPeriodEnd: string;
	preDebitNoticeDate: string;
	totalPayableInr: number;
}

const INDIAN_STATES = [
	{ code: "27", name: "Maharashtra (27) - Primary Base" },
	{ code: "07", name: "Delhi (07)" },
	{ code: "29", name: "Karnataka (29)" },
	{ code: "33", name: "Tamil Nadu (33)" },
	{ code: "06", name: "Haryana (06)" },
	{ code: "24", name: "Gujarat (24)" },
	{ code: "19", name: "West Bengal (19)" },
	{ code: "36", name: "Telangana (36)" },
	{ code: "09", name: "Uttar Pradesh (09)" },
	{ code: "08", name: "Rajasthan (08)" },
];

export function CAPracticeSaasPanel() {
	const { toast } = useToast();
	const queryClient = useQueryClient();
	const [billingCycle, setBillingCycle] = useState<BillingCycle>("ANNUAL");
	const [selectedTierKey, setSelectedTierKey] =
		useState<TierKey>("CA_PROFESSIONAL");
	const [clientStateCode, setClientStateCode] = useState<string>("27");

	// Fetch canonical tiers from partner-scoped endpoint
	const { data: tiersData, isLoading: tiersLoading } = useQuery<{
		success: boolean;
		data: SaasTier[];
	}>({
		queryKey: ["/api/ca/saas/tiers"],
	});

	// Fetch active DB-persisted subscription
	const { data: activeSubData } = useQuery<{
		success: boolean;
		data: ActiveSubscription | null;
	}>({
		queryKey: ["/api/ca/saas/subscription"],
	});

	const tiers = tiersData?.data || [];
	const activeSub = activeSubData?.data || null;

	// Live invoice preview from backend
	const invoiceMutation = useMutation({
		mutationFn: async (payload: {
			tierKey: TierKey;
			billingCycle: BillingCycle;
			clientStateCode: string;
		}) => {
			return (await apiRequest("/api/ca/saas/invoice-preview", {
				method: "POST",
				body: JSON.stringify(payload),
			})) as { success: boolean; data: InvoicePreview };
		},
	});

	// Activate / upgrade DB-persisted subscription
	const subscribeMutation = useMutation({
		mutationFn: async (payload: {
			tierKey: TierKey;
			billingCycle: BillingCycle;
			clientStateCode: string;
		}) => {
			return (await apiRequest("/api/ca/saas/subscribe", {
				method: "POST",
				body: JSON.stringify(payload),
			})) as { success: boolean; data: ActiveSubscription; invoice: InvoicePreview };
		},
		onSuccess: (res) => {
			queryClient.invalidateQueries({ queryKey: ["/api/ca/saas/subscription"] });
			toast({
				title: "Practice Plan Activated",
				description: `${res.data.tierKey} (${res.data.billingCycle}) — Ref: ${res.data.subscriptionId}`,
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Subscription Failed",
				description: err.message || "Could not activate subscription plan.",
				variant: "destructive",
			});
		},
	});

	// Keep invoice preview synchronized with backend whenever selection changes
	useEffect(() => {
		invoiceMutation.mutate({
			tierKey: selectedTierKey,
			billingCycle,
			clientStateCode,
		});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [selectedTierKey, billingCycle, clientStateCode]);

	const invoice = invoiceMutation.data?.data;

	return (
		<div className="space-y-6">
			{/* Header & Active Plan Status */}
			<Card className="border-indigo-800/40 bg-gradient-to-r from-indigo-950/60 via-slate-900 to-indigo-950/40 text-foreground">
				<CardHeader>
					<div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
						<div>
							<div className="flex flex-wrap items-center gap-2">
								<Badge
									variant="outline"
									className="border-indigo-500/40 bg-indigo-500/10 text-indigo-300"
								>
									<Sparkles className="w-3.5 h-3.5 mr-1" />
									B2B Practice SaaS
								</Badge>
								<Badge
									variant="outline"
									className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
								>
									SAC 998315 • 18% GST Compliant
								</Badge>
								{activeSub && (
									<Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
										Active: {activeSub.tierKey} ({activeSub.billingCycle})
									</Badge>
								)}
							</div>
							<CardTitle className="text-xl font-bold mt-2 text-white">
								CA &amp; CS Practice Cockpit Subscription
							</CardTitle>
							<CardDescription className="text-indigo-200/80">
								Transparent software infrastructure for audit, statutory filing,
								and client intelligence. Compliant with CCPA zero-drip pricing
								guidelines.
							</CardDescription>
							{activeSub && (
								<p className="text-xs text-emerald-300/90 mt-1.5 font-mono">
									Subscription ID: {activeSub.subscriptionId} • Renews{" "}
									{new Date(activeSub.currentPeriodEnd).toLocaleDateString(
										"en-IN",
									)}
								</p>
							)}
						</div>

						{/* Billing Cycle Toggle */}
						<div className="flex items-center bg-indigo-900/60 p-1.5 rounded-lg border border-indigo-700/50">
							<Button
								size="sm"
								variant={billingCycle === "MONTHLY" ? "default" : "ghost"}
								className={
									billingCycle === "MONTHLY"
										? "bg-indigo-600 text-white"
										: "text-indigo-200 hover:text-white"
								}
								onClick={() => setBillingCycle("MONTHLY")}
							>
								Monthly
							</Button>
							<Button
								size="sm"
								variant={billingCycle === "ANNUAL" ? "default" : "ghost"}
								className={
									billingCycle === "ANNUAL"
										? "bg-indigo-600 text-white"
										: "text-indigo-200 hover:text-white"
								}
								onClick={() => setBillingCycle("ANNUAL")}
							>
								Annual{" "}
								<span className="ml-1 text-[10px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.2 rounded font-semibold">
									Save 20%
								</span>
							</Button>
						</div>
					</div>
				</CardHeader>
			</Card>

			{/* Tier Cards Grid */}
			{tiersLoading ? (
				<div className="flex justify-center py-12 text-muted-foreground">
					<RefreshCw className="w-6 h-6 animate-spin mr-2" />
					<span className="text-sm">Loading practice plans...</span>
				</div>
			) : (
				<div className="grid grid-cols-1 md:grid-cols-3 gap-6">
					{tiers.map((tier) => {
						const isSelected = selectedTierKey === tier.key;
						const isCurrentActive =
							activeSub?.tierKey === tier.key &&
							activeSub?.billingCycle === billingCycle;
						const displayPrice =
							billingCycle === "ANNUAL"
								? Math.round(tier.annualBasePriceInr / 12)
								: tier.monthlyBasePriceInr;

						return (
							<Card
								key={tier.key}
								className={`relative flex flex-col justify-between transition-all duration-200 ${
									tier.recommended
										? "border-indigo-500/80 shadow-lg shadow-indigo-950/40 bg-indigo-950/10"
										: isSelected
											? "border-primary"
											: "border-border/60 hover:border-border"
								}`}
							>
								{tier.recommended && (
									<div className="absolute -top-3 left-1/2 -translate-x-1/2">
										<Badge className="bg-indigo-600 text-white hover:bg-indigo-600 font-medium px-3 py-0.5 text-xs">
											Most Popular for Growing Firms
										</Badge>
									</div>
								)}

								<CardHeader className="pt-6">
									<div className="flex items-center justify-between gap-2">
										<CardTitle className="text-lg font-bold">
											{tier.name}
										</CardTitle>
										{isCurrentActive && (
											<Badge
												variant="outline"
												className="border-emerald-500 text-emerald-600 text-[10px]"
											>
												Current
											</Badge>
										)}
									</div>
									<div className="mt-3 flex items-baseline gap-1">
										<span className="text-3xl font-extrabold tracking-tight">
											₹{displayPrice.toLocaleString("en-IN")}
										</span>
										<span className="text-xs text-muted-foreground">
											/month
										</span>
									</div>
									{billingCycle === "ANNUAL" && (
										<p className="text-xs text-emerald-500 font-medium mt-1">
											Billed annually at ₹
											{tier.annualBasePriceInr.toLocaleString("en-IN")} (+18%
											GST)
										</p>
									)}
									<CardDescription className="text-xs mt-2">
										Capacity:{" "}
										<strong className="text-foreground">
											{tier.maxClients >= 999999
												? "Unlimited"
												: tier.maxClients.toLocaleString("en-IN")}
										</strong>{" "}
										active clients •{" "}
										<strong className="text-foreground">
											{tier.maxTeamSeats}
										</strong>{" "}
										staff seats
									</CardDescription>
								</CardHeader>

								<CardContent className="space-y-3 pb-6 flex-grow">
									<Separator />
									<ul className="space-y-2 text-xs">
										{tier.features.map((feat, idx) => (
											<li key={idx} className="flex items-start gap-2">
												<CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
												<span className="text-foreground/90">{feat}</span>
											</li>
										))}
									</ul>
								</CardContent>

								<CardFooter className="pt-0">
									<Button
										className="w-full"
										variant={isSelected ? "default" : "outline"}
										onClick={() => setSelectedTierKey(tier.key)}
									>
										{isSelected ? "Selected Plan" : "Select & Preview Invoice"}
									</Button>
								</CardFooter>
							</Card>
						);
					})}
				</div>
			)}

			{/* Itemized Proforma Tax Invoice Preview (CCPA Zero-Drip Compliant) */}
			<Card className="border-border/80">
				<CardHeader>
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
						<div>
							<CardTitle className="text-base font-semibold flex items-center gap-2">
								<Receipt className="w-5 h-5 text-indigo-400" />
								Transparent Proforma Tax Invoice Preview
							</CardTitle>
							<CardDescription className="text-xs">
								Zero hidden fees. Itemized tax calculation under GST Rule 46
								with SAC 998315.
							</CardDescription>
						</div>

						<div className="flex items-center gap-2">
							<span className="text-xs text-muted-foreground font-medium">
								Place of Supply:
							</span>
							<Select
								value={clientStateCode}
								onValueChange={setClientStateCode}
							>
								<SelectTrigger className="w-[210px] h-8 text-xs">
									<SelectValue placeholder="Select State" />
								</SelectTrigger>
								<SelectContent>
									{INDIAN_STATES.map((s) => (
										<SelectItem key={s.code} value={s.code} className="text-xs">
											{s.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>
				</CardHeader>

				<CardContent>
					{invoiceMutation.isPending || !invoice ? (
						<div className="py-8 text-center text-xs text-muted-foreground animate-pulse">
							Calculating GST itemized invoice...
						</div>
					) : (
						<div className="space-y-4">
							<div className="rounded-lg border border-border/70 p-4 bg-muted/20 space-y-3 font-mono text-xs">
								<div className="flex justify-between items-center text-muted-foreground">
									<span>Selected Practice Plan</span>
									<span className="font-semibold text-foreground">
										{invoice.tierKey} ({invoice.billingCycle})
									</span>
								</div>
								<div className="flex justify-between items-center text-muted-foreground">
									<span>Service Accounting Code (SAC)</span>
									<span className="font-semibold text-foreground">
										{invoice.sacCode} (IT &amp; Accounting Software Services)
									</span>
								</div>
								<div className="flex justify-between items-center text-muted-foreground">
									<span>Gross Base Fee</span>
									<span className="font-semibold text-foreground">
										₹{invoice.baseAmountInr.toLocaleString("en-IN")}
									</span>
								</div>
								{invoice.discountInr > 0 && (
									<div className="flex justify-between items-center text-emerald-500">
										<span>Discount</span>
										<span>-₹{invoice.discountInr.toLocaleString("en-IN")}</span>
									</div>
								)}
								<div className="flex justify-between items-center text-muted-foreground">
									<span>Taxable Value of Supply</span>
									<span className="font-semibold text-foreground">
										₹{invoice.taxableAmountInr.toLocaleString("en-IN")}
									</span>
								</div>

								<Separator />

								{invoice.isInterstate ? (
									<div className="flex justify-between items-center text-indigo-400 font-semibold">
										<span>Integrated GST (IGST @ {invoice.gstRatePercent}%)</span>
										<span>₹{invoice.igstAmountInr.toLocaleString("en-IN")}</span>
									</div>
								) : (
									<>
										<div className="flex justify-between items-center text-indigo-400">
											<span>Central GST (CGST @ 9%)</span>
											<span className="font-semibold">
												₹{invoice.cgstAmountInr.toLocaleString("en-IN")}
											</span>
										</div>
										<div className="flex justify-between items-center text-indigo-400">
											<span>State GST (SGST @ 9%)</span>
											<span className="font-semibold">
												₹{invoice.sgstAmountInr.toLocaleString("en-IN")}
											</span>
										</div>
									</>
								)}

								<Separator />

								<div className="flex justify-between items-center text-sm font-bold text-foreground pt-1">
									<span>
										Total Amount Payable (Including {invoice.gstRatePercent}%
										GST)
									</span>
									<span className="text-emerald-500 text-base">
										₹{invoice.totalPayableInr.toLocaleString("en-IN")}
									</span>
								</div>
							</div>

							<div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-muted-foreground">
								<div className="flex items-start gap-2 p-2.5 rounded border border-border/50 bg-background/50">
									<Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
									<span>
										<strong>RBI 24-Hour Mandate Rule:</strong> For auto-debit
										renewals, an e-mandate pre-debit advisory will be delivered
										via registered SMS and email exactly 24 hours prior to
										debit.
									</span>
								</div>
								<div className="flex items-start gap-2 p-2.5 rounded border border-border/50 bg-background/50">
									<ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
									<span>
										<strong>ICAI Code of Ethics (2020):</strong> This invoice
										covers software platform infrastructure only. FintekPro does
										not share or receive commission on professional auditing or
										advisory fees.
									</span>
								</div>
							</div>
						</div>
					)}
				</CardContent>

				<CardFooter className="flex flex-col sm:flex-row justify-between items-center gap-3 border-t border-border/60 py-3 bg-muted/10">
					<p className="text-xs text-muted-foreground font-mono">
						FintekPro Financial Services LLP • LLPIN: ACD-6942 • PAN: ABYFM7655C
						• TAN: BLRM45653G
					</p>
					<Button
						size="sm"
						className="bg-indigo-600 hover:bg-indigo-700 text-white"
						disabled={subscribeMutation.isPending || !invoice}
						onClick={() =>
							subscribeMutation.mutate({
								tierKey: selectedTierKey,
								billingCycle,
								clientStateCode,
							})
						}
					>
						{subscribeMutation.isPending
							? "Activating..."
							: activeSub?.tierKey === selectedTierKey &&
								  activeSub?.billingCycle === billingCycle
								? "Renew / Confirm Active Plan"
								: "Confirm Plan & Subscribe"}
					</Button>
				</CardFooter>
			</Card>
		</div>
	);
}
