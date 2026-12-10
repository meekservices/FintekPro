/**
 * @file client/src/pages/algo-trading-policy.tsx
 * @description Public & Client-Facing Algorithmic Trading Policy & SOP page for fintekpro.com.
 *              Serves canonical FINTEK-POL-CLI-ALGO-2026-01 (`CLI` segregated client accounts only).
 *              Strictly isolated from FintekPro LLP proprietary desk SOP (`admin.fintekpro.com`).
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
	AlertTriangle,
	ArrowLeft,
	Download,
	FileText,
	Globe,
	Lock,
	ShieldCheck,
	UserCheck,
} from "lucide-react";

interface ClientAlgoPolicySopResponse {
	success: boolean;
	data: {
		scope: "client";
		documentCode: string;
		version: string;
		effectiveDate: string;
		portalBoundary: string;
		accountClassification: "CLI";
		title: string;
		filename: string;
		sha256: string;
		markdown: string;
	};
}

export default function AlgoTradingPolicyPage() {
	const { data, isLoading, error } = useQuery<ClientAlgoPolicySopResponse>({
		queryKey: ["/api/compliance/client-algo-policy-sop"],
	});

	const doc = data?.data;

	const handleDownload = () => {
		if (!doc) return;
		const blob = new Blob([doc.markdown], { type: "text/markdown;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = doc.filename;
		a.click();
		URL.revokeObjectURL(url);
	};

	return (
		<div className="container max-w-5xl mx-auto py-8 px-4 space-y-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<Link href="/">
					<Button variant="ghost" size="sm">
						<ArrowLeft className="h-4 w-4 mr-1.5" />
						Back to FintekPro
					</Button>
				</Link>
				{doc && (
					<Button size="sm" variant="outline" onClick={handleDownload}>
						<Download className="h-4 w-4 mr-1.5" />
						Download SOP (.md)
					</Button>
				)}
			</div>

			{/* Header */}
			<Card className="border-primary/20 bg-primary/5">
				<CardHeader>
					<div className="flex flex-wrap items-center gap-2 mb-2">
						<Badge variant="outline" className="font-mono text-xs">
							{doc?.documentCode ?? "FINTEK-POL-CLI-ALGO-2026-01"}
						</Badge>
						<Badge className="bg-emerald-600 text-white text-xs">
							{doc?.version ?? "POL-CLI-ALGO-1.2.0"}
						</Badge>
						<Badge variant="secondary" className="text-xs">
							CLI — Segregated Client Accounts
						</Badge>
					</div>
					<CardTitle className="text-2xl flex items-center gap-2">
						<ShieldCheck className="h-6 w-6 text-primary" />
						Client Algorithmic Trading Policy &amp; SOP
					</CardTitle>
					<CardDescription>
						Applies exclusively to client-facing algorithmic signals, model portfolio rebalancing,
						and broker-routed execution on <strong>fintekpro.com</strong>. Strictly separated by an
						architectural Chinese Wall from FintekPro LLP proprietary accounts.
					</CardDescription>
				</CardHeader>
			</Card>

			{/* Executive Compliance Pillars */}
			<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-sm flex items-center gap-2">
							<Lock className="h-4 w-4 text-emerald-500" />
							Anti-Pooling &amp; Direct Broker Routing
						</CardTitle>
					</CardHeader>
					<CardContent className="text-xs text-muted-foreground leading-relaxed">
						FintekPro never holds, pools, or custodies client funds or securities. Every order
						executes directly inside your own segregated trading &amp; demat account via daily
						2FA-authenticated broker OAuth sessions.
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-sm flex items-center gap-2">
							<UserCheck className="h-4 w-4 text-blue-500" />
							Dual-Track Mandate (Track A vs Track B)
						</CardTitle>
					</CardHeader>
					<CardContent className="text-xs text-muted-foreground leading-relaxed">
						<strong>Track A (Retail / RIA &lt; ₹50L):</strong> Strictly non-discretionary — every
						execution requires explicit 1-click biometric/TOTP consent with a 15-minute TTL.{" "}
						<strong>Track B (PMS ≥ ₹50L):</strong> Discretionary automated sweeps only under a
						formal Portfolio Management Agreement.
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-sm flex items-center gap-2">
							<ShieldCheck className="h-4 w-4 text-amber-500" />
							9-Gate Pre-Trade RMS &amp; 12-Hour Kill-Switch
						</CardTitle>
					</CardHeader>
					<CardContent className="text-xs text-muted-foreground leading-relaxed">
						All orders must clear 9 automated pre-trade gates (circuit bands, 30 bps slippage cap,
						1% ADTV liquidity cap, 3.5% drawdown breaker, 10% single-stock cap, 25% sector cap,
						no naked short options). Clients may trigger a 12-hour voluntary kill-switch anytime.
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-sm flex items-center gap-2">
							<Globe className="h-4 w-4 text-purple-500" />
							Cross-Border US Equity Client Algo Rules
						</CardTitle>
					</CardHeader>
					<CardContent className="text-xs text-muted-foreground leading-relaxed">
						US equity algo signals operate strictly as Decision Support (FASP-AI v1.0) requiring
						explicit user approval per order, routed to your segregated US brokerage account under
						RBI LRS (\$250,000/FY), FATCA/CRS, and W-8BEN compliance.
					</CardContent>
				</Card>
			</div>

			{/* Full Canonical SOP Document */}
			<Card>
				<CardHeader>
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div>
							<CardTitle className="text-base flex items-center gap-2">
								<FileText className="h-4 w-4 text-primary" />
								Full Statutory Policy &amp; Standard Operating Procedure
							</CardTitle>
							{doc && (
								<CardDescription className="font-mono text-[11px] mt-1">
									Effective: {doc.effectiveDate} · SHA-256: {doc.sha256.slice(0, 16)}…
								</CardDescription>
							)}
						</div>
					</div>
				</CardHeader>
				<CardContent>
					{isLoading ? (
						<div className="space-y-2">
							<Skeleton className="h-5 w-2/3" />
							<Skeleton className="h-4 w-full" />
							<Skeleton className="h-4 w-5/6" />
							<Skeleton className="h-48 w-full" />
						</div>
					) : error || !doc ? (
						<div className="text-sm text-destructive">
							Unable to load the Client Algorithmic Trading Policy &amp; SOP right now. Please retry.
						</div>
					) : (
						<pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed bg-muted/40 border rounded-lg p-4 max-h-[65vh] overflow-y-auto text-foreground">
							{doc.markdown}
						</pre>
					)}
				</CardContent>
			</Card>

			{/* Mandatory SEBI Risk Warning */}
			<div className="flex items-start gap-3 p-4 rounded-xl border border-amber-500/30 bg-amber-500/5">
				<AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
				<p className="text-xs text-muted-foreground leading-relaxed">
					<strong>Statutory Risk Disclosure:</strong> Algorithmic execution is a technology
					facility subject to latency, market volatility, and exchange connectivity risks. No
					return or profit guarantee is provided. Past performance or simulated evaluations do not
					assure future results.
				</p>
			</div>
		</div>
	);
}
