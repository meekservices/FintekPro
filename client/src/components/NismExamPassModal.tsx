import React, { useState, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
	CheckCircle2,
	Crown,
	ShieldCheck,
	Sparkles,
	Tag,
	Flame,
	RotateCcw,
	ExternalLink,
	AlertCircle,
	BarChart3,
	Lock,
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface PricingOutput {
	subtotalInr: number;
	discountInr: number;
	taxableInr: number;
	gstInr: number;
	totalInr: number;
	engine_version: string;
	calculation_timestamp: string;
}

interface NismPassPlan {
	code: string;
	name: string;
	description: string;
	tier: "core" | "specialist" | "bundle" | "annual" | "b2b";
	selectionMode: "single_choice" | "fixed" | "all";
	courseIds: string[];
	basePriceInr: number;
	gstRatePct: number;
	validityDays: number;
	seatCount: number;
	feebackEligible: boolean;
	features: string[];
	pricingPreview: PricingOutput;
}

interface UserEntitlement {
	courseId: string;
	planCode: string;
	expiresAt: string;
	feebackEligible: boolean;
}

interface EntitlementsResponse {
	hasAllAccess: boolean;
	partnerLoyaltyEligible: boolean;
	partnerCouponHint: string;
	entitlements: UserEntitlement[];
}

interface ChapterHeatmapEntry {
	chapter: number;
	chapterTitle: string;
	attempts: number;
	correct: number;
	wrong: number;
	accuracyPct: number;
	avgTimeSec: number;
	status: "strong" | "moderate" | "needs_focus";
}

interface CourseHeatmapResponse {
	courseId: string;
	totalAttempts: number;
	uniqueQuestionsAttempted: number;
	unresolvedWrongCount: number;
	overallAccuracyPct: number;
	readinessBand: string;
	chapters: ChapterHeatmapEntry[];
}

interface NismExamPassModalProps {
	isOpen: boolean;
	onClose: () => void;
	courseId: string;
	courseTitle: string;
	defaultTab?: "plans" | "analytics";
	pendingOrderRef?: string | null;
	onLaunchWrongOnlyDrill?: (courseId: string) => void;
}

export function NismExamPassModal({
	isOpen,
	onClose,
	courseId,
	courseTitle,
	defaultTab = "plans",
	pendingOrderRef = null,
	onLaunchWrongOnlyDrill,
}: NismExamPassModalProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();
	const [activeTab, setActiveTab] = useState<"plans" | "analytics">(defaultTab);
	const [selectedPlanCode, setSelectedPlanCode] = useState<string>("nism_spec_60d");
	const [couponInput, setCouponInput] = useState<string>("");
	const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
	const [validatedPricing, setValidatedPricing] = useState<PricingOutput | null>(null);
	const [isValidatingCoupon, setIsValidatingCoupon] = useState(false);
	const [isCheckingOut, setIsCheckingOut] = useState(false);
	const [activeOrderRef, setActiveOrderRef] = useState<string | null>(pendingOrderRef);
	const [isVerifyingOrder, setIsVerifyingOrder] = useState(false);

	useEffect(() => {
		setActiveTab(defaultTab);
	}, [defaultTab, isOpen]);

	useEffect(() => {
		if (pendingOrderRef) {
			setActiveOrderRef(pendingOrderRef);
		}
	}, [pendingOrderRef]);

	const { data: plansPayload } = useQuery<{
		success: boolean;
		data: { items: NismPassPlan[] };
	}>({
		queryKey: ["/api/academy/nism/plans"],
		enabled: isOpen,
	});

	const { data: entPayload } = useQuery<{
		success: boolean;
		data: EntitlementsResponse;
	}>({
		queryKey: ["/api/academy/nism/entitlements"],
		enabled: isOpen,
	});

	const plans = plansPayload?.data?.items ?? [];
	const entitlementsData = entPayload?.data;

	const hasCoursePro = useMemo(() => {
		if (!entitlementsData) return false;
		if (entitlementsData.hasAllAccess) return true;
		return entitlementsData.entitlements.some(
			(e) => e.courseId === "*" || e.courseId.toLowerCase() === courseId.toLowerCase(),
		);
	}, [entitlementsData, courseId]);

	const { data: heatmapPayload, isLoading: isHeatmapLoading } = useQuery<{
		success: boolean;
		data: CourseHeatmapResponse;
	}>({
		queryKey: [`/api/academy/nism/courses/${courseId}/heatmap`],
		enabled: isOpen && hasCoursePro && activeTab === "analytics",
	});

	// Auto-pick best single-exam plan matching this course
	useEffect(() => {
		if (!plans.length) return;
		const normalized = courseId.toLowerCase();
		const corePlan = plans.find((p) => p.code === "nism_core_60d");
		const specPlan = plans.find((p) => p.code === "nism_spec_60d");
		if (corePlan?.courseIds.includes(normalized)) {
			setSelectedPlanCode("nism_core_60d");
		} else if (specPlan?.courseIds.includes(normalized)) {
			setSelectedPlanCode("nism_spec_60d");
		} else {
			setSelectedPlanCode("nism_all_annual");
		}
		setAppliedCoupon(null);
		setValidatedPricing(null);
	}, [courseId, plans]);

	const selectedPlan = useMemo(
		() => plans.find((p) => p.code === selectedPlanCode) ?? plans[0],
		[plans, selectedPlanCode],
	);

	const activePricing = validatedPricing ?? selectedPlan?.pricingPreview ?? null;

	const handleApplyCoupon = async (codeOverride?: string) => {
		const code = (codeOverride ?? couponInput).trim().toUpperCase();
		if (!code || !selectedPlan) return;
		setIsValidatingCoupon(true);
		try {
			const res = await apiRequest("POST", "/api/academy/nism/coupons/validate", {
				couponCode: code,
				planCode: selectedPlan.code,
			});
			const json = await res.json();
			if (json.success && json.data?.pricing) {
				setCouponInput(code);
				setAppliedCoupon(code);
				setValidatedPricing(json.data.pricing);
				toast({
					title: `Coupon ${code} Applied`,
					description: `Saved ₹${json.data.pricing.discountInr.toFixed(2)} on ${selectedPlan.name}.`,
				});
			} else {
				toast({
					title: "Coupon Not Applicable",
					description: json.message || "Could not apply coupon to this plan.",
					variant: "destructive",
				});
			}
		} catch (err) {
			toast({
				title: "Coupon Validation Failed",
				description: err instanceof Error ? err.message : "Invalid coupon code.",
				variant: "destructive",
			});
		} finally {
			setIsValidatingCoupon(false);
		}
	};

	const handleCheckout = async () => {
		if (!selectedPlan) return;
		setIsCheckingOut(true);
		try {
			const idempotencyKey = `nism-${selectedPlan.code}-${courseId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
			const response = await fetch("/api/academy/nism/checkout", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"Idempotency-Key": idempotencyKey,
				},
				credentials: "include",
				body: JSON.stringify({
					planCode: selectedPlan.code,
					selectedCourseId:
						selectedPlan.selectionMode === "single_choice" ? courseId : undefined,
					couponCode: appliedCoupon || undefined,
				}),
			});
			const json = await response.json();
			if (!response.ok || !json.success) {
				throw new Error(json.message || "Unable to initiate UPI checkout.");
			}
			setActiveOrderRef(json.data.orderRef);
			if (json.data.paymentUrl) {
				window.open(json.data.paymentUrl, "_blank", "noopener,noreferrer");
			}
			toast({
				title: `Checkout Ready (${String(json.data.gateway).toUpperCase()})`,
				description: `Order ${json.data.orderRef} initialized for ₹${json.data.pricing.totalInr.toFixed(2)}. Complete UPI payment, then click Verify & Unlock.`,
			});
		} catch (err) {
			toast({
				title: "Checkout Error",
				description: err instanceof Error ? err.message : "Could not create order.",
				variant: "destructive",
			});
		} finally {
			setIsCheckingOut(false);
		}
	};

	const handleVerifyOrder = async (orderRefOverride?: string) => {
		const targetRef = orderRefOverride ?? activeOrderRef;
		if (!targetRef) return;
		setIsVerifyingOrder(true);
		try {
			const res = await apiRequest(
				"POST",
				`/api/academy/nism/orders/${encodeURIComponent(targetRef)}/verify`,
				{},
			);
			const json = await res.json();
			if (json.success && json.data?.status === "paid") {
				await queryClient.invalidateQueries({
					queryKey: ["/api/academy/nism/entitlements"],
				});
				toast({
					title: "Pro Pass Activated",
					description: `Invoice ${json.data.invoiceNumber || targetRef} confirmed. Full Pro mocks & analytics are now unlocked.`,
				});
				setActiveOrderRef(null);
			} else {
				toast({
					title: "Payment Status Pending",
					description: `Order ${targetRef} is currently '${json.data?.status || "pending"}'. Please complete UPI checkout and retry.`,
				});
			}
		} catch (err) {
			toast({
				title: "Verification Failed",
				description: err instanceof Error ? err.message : "Could not verify order.",
				variant: "destructive",
			});
		} finally {
			setIsVerifyingOrder(false);
		}
	};

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
				<DialogHeader>
					<div className="flex items-center gap-2 flex-wrap">
						<Badge className="bg-amber-600 text-white font-mono text-[10px]">
							FINTEKPRO ACADEMY PRO
						</Badge>
						{hasCoursePro && (
							<Badge className="bg-emerald-600 text-white text-[10px] gap-1">
								<Crown className="h-3 w-3" />
								PRO ACTIVE
							</Badge>
						)}
					</div>
					<DialogTitle className="text-lg font-bold">
						{courseTitle || "NISM Pro Exam Pass & Performance Analytics"}
					</DialogTitle>
					<DialogDescription className="text-xs">
						All YouTube chapter videos & 1 Demo Mock remain free forever. Upgrade to Pro for unlimited Timed CBT Mocks (authentic negative marking), Practice Mode, Wrong-Only Re-attempt, and Chapter Weakness Heatmaps.
					</DialogDescription>
				</DialogHeader>

				<Tabs
					value={activeTab}
					onValueChange={(v) => setActiveTab(v as "plans" | "analytics")}
					className="space-y-4"
				>
					<TabsList className="grid grid-cols-2 w-full">
						<TabsTrigger value="plans" className="text-xs font-semibold gap-1.5">
							<Crown className="h-3.5 w-3.5 text-amber-500" />
							Exam Passes & Bundles
						</TabsTrigger>
						<TabsTrigger value="analytics" className="text-xs font-semibold gap-1.5">
							<BarChart3 className="h-3.5 w-3.5 text-emerald-500" />
							Weakness Heatmap & Wrong-Only Drill
						</TabsTrigger>
					</TabsList>

					<TabsContent value="plans" className="space-y-4">
						{entitlementsData?.partnerCouponHint && (
							<div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-2 flex-wrap text-xs">
								<div className="flex items-center gap-2">
									<Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
									<span>
										{entitlementsData.partnerLoyaltyEligible
											? "Empaneled FintekPro Partner perk unlocked: use code PARTNER50 for 50% off any NISM Pro Pass."
											: "Launch offer active: use code LAUNCH20 for 20% off any NISM Pro Pass."}
									</span>
								</div>
								<Button
									size="sm"
									variant="outline"
									className="h-7 text-[11px] border-emerald-500/40"
									onClick={() => handleApplyCoupon(entitlementsData.partnerCouponHint)}
								>
									Apply {entitlementsData.partnerCouponHint}
								</Button>
							</div>
						)}

						{/* Plan Grid */}
						<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
							{plans.map((plan) => {
								const isSelected = selectedPlan?.code === plan.code;
								return (
									<button
										key={plan.code}
										type="button"
										onClick={() => {
											setSelectedPlanCode(plan.code);
											setAppliedCoupon(null);
											setValidatedPricing(null);
										}}
										className={`text-left p-3.5 rounded-xl border transition-all space-y-2 ${
											isSelected
												? "border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/40"
												: "border-border/70 bg-card hover:border-amber-500/40"
										}`}
									>
										<div className="flex items-start justify-between gap-2">
											<div>
												<div className="flex items-center gap-1.5 flex-wrap">
													<span className="font-bold text-sm text-foreground">
														{plan.name}
													</span>
													{plan.feebackEligible && (
														<Badge
															variant="outline"
															className="text-[9px] border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
														>
															100% Fee-Back Eligible
														</Badge>
													)}
												</div>
												<p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
													{plan.description}
												</p>
											</div>
											<div className="text-right shrink-0">
												<div className="text-base font-extrabold text-foreground">
													₹{plan.basePriceInr}
												</div>
												<div className="text-[10px] text-muted-foreground">
													+18% GST • {plan.validityDays}d
												</div>
											</div>
										</div>
										<ul className="space-y-1 pt-1">
											{plan.features.slice(0, 3).map((feat, idx) => (
												<li
													key={idx}
													className="text-[11px] text-muted-foreground flex items-center gap-1.5"
												>
													<CheckCircle2 className="h-3 w-3 text-emerald-500 shrink-0" />
													<span>{feat}</span>
												</li>
											))}
										</ul>
									</button>
								);
							})}
						</div>

						{/* Checkout Summary Box */}
						{selectedPlan && activePricing && (
							<div className="p-4 rounded-xl border border-border bg-muted/30 space-y-3">
								<div className="flex flex-col sm:flex-row gap-2">
									<div className="flex items-center gap-2 flex-1">
										<Tag className="h-4 w-4 text-muted-foreground shrink-0" />
										<Input
											value={couponInput}
											onChange={(e) => setCouponInput(e.target.value)}
											placeholder="Coupon code (LAUNCH20, PARTNER50, BUY2GET1)"
											className="h-8 text-xs"
										/>
									</div>
									<Button
										size="sm"
										variant="outline"
										className="h-8 text-xs"
										disabled={isValidatingCoupon || !couponInput.trim()}
										onClick={() => handleApplyCoupon()}
									>
										{isValidatingCoupon ? "Checking..." : "Apply Coupon"}
									</Button>
								</div>

								<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1 border-t border-border/60">
									<div>
										<span className="text-muted-foreground block text-[10px]">Subtotal</span>
										<span className="font-semibold">₹{activePricing.subtotalInr.toFixed(2)}</span>
									</div>
									<div>
										<span className="text-muted-foreground block text-[10px]">
											Discount {appliedCoupon ? `(${appliedCoupon})` : ""}
										</span>
										<span className="font-semibold text-emerald-600 dark:text-emerald-400">
											-₹{activePricing.discountInr.toFixed(2)}
										</span>
									</div>
									<div>
										<span className="text-muted-foreground block text-[10px]">GST (18%)</span>
										<span className="font-semibold">₹{activePricing.gstInr.toFixed(2)}</span>
									</div>
									<div>
										<span className="text-muted-foreground block text-[10px]">Total Payable</span>
										<span className="font-extrabold text-sm text-foreground">
											₹{activePricing.totalInr.toFixed(2)}
										</span>
									</div>
								</div>

								<div className="flex items-center justify-between gap-2 flex-wrap pt-2">
									<div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
										<ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
										<span>Instant UPI / Card via Cashfree (PhonePe fallback) • GST Invoice</span>
									</div>
									<div className="flex items-center gap-2">
										{activeOrderRef && (
											<Button
												size="sm"
												variant="outline"
												className="h-8 text-xs border-emerald-500/50 text-emerald-700 dark:text-emerald-400"
												disabled={isVerifyingOrder}
												onClick={() => handleVerifyOrder()}
											>
												{isVerifyingOrder ? "Verifying..." : "Verify & Unlock Pass"}
											</Button>
										)}
										<Button
											size="sm"
											className="h-8 text-xs bg-amber-600 hover:bg-amber-700 text-white font-bold gap-1.5"
											disabled={isCheckingOut}
											onClick={handleCheckout}
										>
											<ExternalLink className="h-3.5 w-3.5" />
											{isCheckingOut
												? "Initializing UPI..."
												: `Pay ₹${activePricing.totalInr.toFixed(2)} via UPI`}
										</Button>
									</div>
								</div>
							</div>
						)}

						<div className="text-[10px] text-muted-foreground flex items-start gap-1.5 leading-relaxed">
							<AlertCircle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
							<span>
								Educational preparation only — FintekPro is an independent certification study platform and does not guarantee exam outcomes. Official NISM proctored examination registration fees (₹1,500–₹3,000 + GST) are paid directly to NISM.
							</span>
						</div>
					</TabsContent>

					<TabsContent value="analytics" className="space-y-4">
						{!hasCoursePro ? (
							<div className="p-6 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 text-center space-y-3">
								<Lock className="h-8 w-8 text-amber-500 mx-auto" />
								<div className="space-y-1">
									<h4 className="font-bold text-sm">Pro Analytics & Wrong-Only Drill Locked</h4>
									<p className="text-xs text-muted-foreground max-w-md mx-auto">
										Unlock Chapter Weakness Heatmaps, unresolved wrong-question drills, and unlimited negative-marked CBT mocks with a NISM Pro Pass.
									</p>
								</div>
								<Button
									size="sm"
									className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
									onClick={() => setActiveTab("plans")}
								>
									View Exam Passes (From ₹399)
								</Button>
							</div>
						) : isHeatmapLoading ? (
							<div className="p-8 text-center text-xs text-muted-foreground">
								Computing chapter readiness heatmap...
							</div>
						) : (
							<div className="space-y-4">
								<div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
									<div className="p-3 rounded-lg bg-muted/40 border border-border/60">
										<span className="text-[10px] text-muted-foreground uppercase">Readiness</span>
										<div className="font-bold text-sm mt-0.5">
											{heatmapPayload?.data?.readinessBand || "Needs Revision"}
										</div>
									</div>
									<div className="p-3 rounded-lg bg-muted/40 border border-border/60">
										<span className="text-[10px] text-muted-foreground uppercase">Accuracy</span>
										<div className="font-bold text-sm mt-0.5">
											{heatmapPayload?.data?.overallAccuracyPct ?? 0}%
										</div>
									</div>
									<div className="p-3 rounded-lg bg-muted/40 border border-border/60">
										<span className="text-[10px] text-muted-foreground uppercase">Attempted</span>
										<div className="font-bold text-sm mt-0.5">
											{heatmapPayload?.data?.uniqueQuestionsAttempted ?? 0} Qs
										</div>
									</div>
									<div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30">
										<span className="text-[10px] text-rose-600 dark:text-rose-400 uppercase font-semibold">
											Unresolved Wrong
										</span>
										<div className="font-bold text-sm mt-0.5 text-rose-700 dark:text-rose-300">
											{heatmapPayload?.data?.unresolvedWrongCount ?? 0} Qs
										</div>
									</div>
								</div>

								{(heatmapPayload?.data?.unresolvedWrongCount ?? 0) > 0 && onLaunchWrongOnlyDrill && (
									<div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2">
										<div className="flex items-center gap-2 text-xs">
											<Flame className="h-4 w-4 text-amber-500 shrink-0" />
											<span>
												Re-attempt your {heatmapPayload?.data?.unresolvedWrongCount} unresolved wrong questions until mastered.
											</span>
										</div>
										<Button
											size="sm"
											className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white gap-1"
											onClick={() => {
												onClose();
												onLaunchWrongOnlyDrill(courseId);
											}}
										>
											<RotateCcw className="h-3 w-3" />
											Drill Wrong Only
										</Button>
									</div>
								)}

								<div className="space-y-2">
									{(heatmapPayload?.data?.chapters ?? []).length === 0 ? (
										<p className="text-xs text-muted-foreground text-center py-6">
											Complete a Practice or Timed CBT mock to generate your chapter-by-chapter weakness heatmap.
										</p>
									) : (
										heatmapPayload?.data?.chapters.map((ch) => (
											<div
												key={ch.chapter}
												className="p-2.5 rounded-lg border border-border/60 bg-card space-y-1.5"
											>
												<div className="flex items-center justify-between text-xs gap-2">
													<span className="font-semibold truncate">
														Ch. {ch.chapter}: {ch.chapterTitle}
													</span>
													<div className="flex items-center gap-2 shrink-0">
														<span className="font-mono text-[11px]">
															{ch.correct}/{ch.attempts} ({ch.accuracyPct}%)
														</span>
														<Badge
															variant="outline"
															className={`text-[9px] ${
																ch.status === "strong"
																	? "border-emerald-500/40 text-emerald-600"
																	: ch.status === "moderate"
																		? "border-amber-500/40 text-amber-600"
																		: "border-rose-500/40 text-rose-600"
															}`}
														>
															{ch.status === "strong"
																? "Strong"
																: ch.status === "moderate"
																	? "Moderate"
																	: "Needs Focus"}
														</Badge>
													</div>
												</div>
												<Progress value={ch.accuracyPct} className="h-1.5" />
											</div>
										))
									)}
								</div>
							</div>
						)}
					</TabsContent>
				</Tabs>
			</DialogContent>
		</Dialog>
	);
}
