import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
	Check,
	Copy,
	ExternalLink,
	GraduationCap,
	Lock,
	Sparkles,
} from "lucide-react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { authedFetch } from "@/lib/queryClient";

interface UprankEligibilityData {
	eligible: boolean;
	reasonCode: "ELIGIBLE" | "PARTNER_ROLE_REQUIRED" | "INSUFFICIENT_AUM";
	verifiedAumInr: number;
	requiredAumInr: number;
	shortfallInr: number;
	progressPct: number;
	discountPct: number;
	uprankUrl: string;
	fallbackCouponCode?: string;
	fallbackDiscountPct?: number;
	fallbackRedeemUrl?: string;
}

interface IssuedCouponData {
	couponCode: string;
	discountPct: number;
	expiresOn: string;
	redeemUrl: string;
}

/**
 * Displays a partner's verified managed AUM eligibility against the ₹5 Cr threshold
 * for unlocking an offline-verifiable UpRank Continuing Education (CE/CPE) discount coupon.
 *
 * Purpose: Keep UpRank completely decoupled (no SSO, no shared DB) while rewarding ≥₹5 Cr partners.
 * Inputs: None (reads authenticated partner session via `/api/partner/uprank-coupon/*`).
 * Outputs: Interactive status card with progress bar, coupon generator, and external UpRank link.
 * Edge cases: Gracefully hides nothing when below ₹5 Cr — shows exact shortfall transparently.
 */
export function PartnerUprankBenefitCard() {
	const [issued, setIssued] = useState<IssuedCouponData | null>(null);
	const [copied, setCopied] = useState(false);

	const { data: eligibilityRes, isLoading } = useQuery<{
		success: boolean;
		data: UprankEligibilityData;
	}>({
		queryKey: ["/api/partner/uprank-coupon/eligibility"],
		queryFn: async () => {
			const res = await authedFetch("/api/partner/uprank-coupon/eligibility");
			if (!res.ok) throw new Error("Failed to load UpRank eligibility");
			return res.json();
		},
		retry: 1,
	});

	const issueMutation = useMutation({
		mutationFn: async () => {
			const idempotencyKey = `uprank-${Date.now()}`;
			const res = await authedFetch("/api/partner/uprank-coupon/issue", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"Idempotency-Key": idempotencyKey,
				},
			});
			const payload = await res.json();
			if (!res.ok || !payload?.success) {
				throw new Error(payload?.message || "Could not issue coupon");
			}
			return payload.data as IssuedCouponData;
		},
		onSuccess: (data) => {
			setIssued(data);
		},
	});

	const data = eligibilityRes?.data;
	if (isLoading || !data) {
		return null;
	}

	const aumCr = (data.verifiedAumInr / 10_000_000).toFixed(2);
	const shortfallCr = (data.shortfallInr / 10_000_000).toFixed(2);

	const handleCopy = async () => {
		if (!issued?.couponCode) return;
		try {
			await navigator.clipboard.writeText(issued.couponCode);
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		} catch {
			// clipboard unavailable in restricted browser context
		}
	};

	return (
		<Card className="border-amber-500/30 bg-gradient-to-br from-slate-950/90 via-card to-amber-950/15">
			<CardHeader className="pb-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-500">
							<GraduationCap className="h-5 w-5" />
						</div>
						<div>
							<CardTitle className="text-base font-bold text-foreground">
								UpRank Continuing Education Partner Perk
							</CardTitle>
							<CardDescription className="text-xs">
								Independent CE / CPE / CPD platform (uprank.fintekpro.com) — outside FintekPro compliance perimeter
							</CardDescription>
						</div>
					</div>
					{data.eligible ? (
						<Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 gap-1">
							<Sparkles className="h-3 w-3" />
							{data.discountPct}% OFF Unlocked
						</Badge>
					) : (
						<Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-300 gap-1">
							<Lock className="h-3 w-3" />
							₹5.00 Cr AUM Gate
						</Badge>
					)}
				</div>
			</CardHeader>
			<CardContent className="space-y-3">
				<div className="space-y-1.5">
					<div className="flex items-center justify-between text-xs font-medium">
						<span className="text-muted-foreground">
							Verified Managed AUM: <strong className="text-foreground">₹{aumCr} Cr</strong> / ₹5.00 Cr
						</span>
						<span className="font-mono text-amber-600 dark:text-amber-400">
							{data.progressPct.toFixed(1)}%
						</span>
					</div>
					<Progress value={data.progressPct} className="h-2" />
					{!data.eligible && data.reasonCode === "INSUFFICIENT_AUM" && (
						<div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
							<p className="text-xs text-muted-foreground">
								Grow verified managed AUM by <strong className="text-foreground">₹{shortfallCr} Cr</strong> more to unlock your exclusive{" "}
								<strong className="text-amber-600 dark:text-amber-400">{data.discountPct}% Partner Tier (UPR5CR-)</strong> coupon.
							</p>
							<div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
								<span className="text-[11px] font-medium text-foreground">
									Need CE credits today? Use instant{" "}
									<code className="rounded bg-background/80 px-1.5 py-0.5 font-mono font-bold text-emerald-600 dark:text-emerald-400">
										{data.fallbackCouponCode ?? "UPRANK20"}
									</code>{" "}
									for {data.fallbackDiscountPct ?? 20}% OFF.
								</span>
								<a
									href={data.fallbackRedeemUrl ?? `${data.uprankUrl}/?coupon=UPRANK20`}
									target="_blank"
									rel="noopener noreferrer"
								>
									<Button size="sm" className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold gap-1.5 text-xs">
										Start Today with {data.fallbackDiscountPct ?? 20}% OFF ({data.fallbackCouponCode ?? "UPRANK20"})
										<ExternalLink className="h-3.5 w-3.5" />
									</Button>
								</a>
							</div>
						</div>
					)}
					{!data.eligible && data.reasonCode === "PARTNER_ROLE_REQUIRED" && (
						<p className="text-xs text-muted-foreground">
							This coupon perk is exclusive to active FintekPro Partners with ₹5 Cr+ managed AUM.
						</p>
					)}
				</div>

				{issued && (
					<div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 flex flex-wrap items-center justify-between gap-3">
						<div>
							<div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
								Signed Zero-PII Coupon ({issued.discountPct}% OFF · Valid till {issued.expiresOn})
							</div>
							<code className="text-sm font-bold tracking-wide text-foreground">
								{issued.couponCode}
							</code>
						</div>
						<div className="flex items-center gap-2">
							<Button size="sm" variant="outline" onClick={handleCopy} className="gap-1.5 text-xs">
								{copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
								{copied ? "Copied" : "Copy"}
							</Button>
							<a href={issued.redeemUrl} target="_blank" rel="noopener noreferrer">
								<Button size="sm" className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold gap-1.5 text-xs">
									Redeem on UpRank
									<ExternalLink className="h-3.5 w-3.5" />
								</Button>
							</a>
						</div>
					</div>
				)}

				{issueMutation.error && (
					<p className="text-xs text-rose-600 dark:text-rose-400">
						{issueMutation.error instanceof Error ? issueMutation.error.message : "Could not generate coupon."}
					</p>
				)}

				<div className="flex flex-wrap items-center gap-2 pt-1">
					{data.eligible && !issued && (
						<Button
							size="sm"
							onClick={() => issueMutation.mutate()}
							disabled={issueMutation.isPending}
							className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold gap-1.5 text-xs"
						>
							<Sparkles className="h-3.5 w-3.5" />
							{issueMutation.isPending ? "Generating Coupon..." : `Generate ${data.discountPct}% UpRank Coupon`}
						</Button>
					)}
					<a href={data.uprankUrl} target="_blank" rel="noopener noreferrer">
						<Button size="sm" variant="outline" className="gap-1.5 text-xs">
							Visit UpRank (uprank.fintekpro.com)
							<ExternalLink className="h-3.5 w-3.5" />
						</Button>
					</a>
				</div>
			</CardContent>
		</Card>
	);
}
