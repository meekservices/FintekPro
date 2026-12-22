import { useState } from "react";
import { useRoute, useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
	AlertTriangle,
	CheckCircle2,
	FileCheck2,
	RefreshCw,
	ShieldCheck,
	XCircle,
} from "lucide-react";

interface ApprovalPreview {
	status: "PENDING_APPROVAL" | "APPROVED" | "EXPIRED" | "REVOKED";
	isExpired: boolean;
	expiresAt: string;
	approvedAt: string | null;
	requiresPanLast4: boolean;
	assessmentYear: string;
	financialYear: string;
	clientName: string;
	maskedPan: string;
	ca: {
		firmName: string;
		caName: string;
		icaiNumber: string | null;
	};
	computation: {
		salaryIncome: number;
		interestIncome: number;
		dividendIncome: number;
		capitalGainsStcg: number;
		capitalGainsLtcg: number;
		businessIncome: number;
		otherIncome: number;
		grossTotalIncome: number;
		totalDeductions: number;
		taxableIncome: number;
		taxRegime: string;
		taxPayable: number;
		totalTaxesPaid: number;
		refundOrDue: number;
		resultType: "REFUND_DUE" | "TAX_PAYABLE" | "NIL_BALANCE";
	};
	statutoryDeclaration: string;
}

/**
 * Public token-gated Tax Computation Summary approval page allowing clients
 * to verify figures and authorize their Chartered Accountant to file the ITR.
 */
export default function TaxApprovalPage() {
	const [, params] = useRoute("/tax-approval/:token");
	const [, setLocation] = useLocation();
	const { toast } = useToast();
	const token = params?.token || "";

	const [panLast4, setPanLast4] = useState("");
	const [acceptedDeclaration, setAcceptedDeclaration] = useState(false);
	const [approvedAt, setApprovedAt] = useState<string | null>(null);

	const {
		data: previewRes,
		isLoading,
		error,
	} = useQuery<{ success: boolean; data: ApprovalPreview }>({
		queryKey: [`/api/ca/tools/client-approval/preview/${token}`],
		enabled: Boolean(token),
		retry: false,
	});

	const approveMutation = useMutation({
		mutationFn: async () => {
			return await apiRequest(`/api/ca/tools/client-approval/verify/${token}`, {
				method: "POST",
				body: JSON.stringify({
					panLast4: panLast4.trim() ? panLast4.trim().toUpperCase() : undefined,
				}),
			});
		},
		onSuccess: (res: { success: boolean; approvedAt?: string }) => {
			setApprovedAt(res.approvedAt || new Date().toISOString());
			toast({
				title: "Computation Approved",
				description:
					"Your Chartered Accountant has been authorized to file this return.",
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Approval Failed",
				description: err.message || "Could not verify approval.",
				variant: "destructive",
			});
		},
	});

	const preview = previewRes?.data;
	const comp = preview?.computation;

	return (
		<div className="min-h-screen bg-muted/40 flex items-center justify-center p-4">
			<Card className="w-full max-w-2xl">
				<CardHeader>
					<div className="flex items-center gap-2 mb-1">
						<FileCheck2 className="h-6 w-6 text-primary" />
						<Badge variant="outline">Tax Computation Approval</Badge>
					</div>
					<CardTitle>Review &amp; Authorize ITR Filing</CardTitle>
					<CardDescription>
						Verify your finalized income tax computation summary before your
						Chartered Accountant submits it to the Income Tax Department.
					</CardDescription>
				</CardHeader>

				<CardContent className="space-y-5">
					{isLoading ? (
						<div className="flex flex-col items-center py-12 text-muted-foreground">
							<RefreshCw className="h-6 w-6 animate-spin mb-2" />
							<p className="text-sm">Loading computation summary...</p>
						</div>
					) : error || !preview ? (
						<div className="flex flex-col items-center py-10 text-center space-y-2">
							<XCircle className="h-10 w-10 text-destructive" />
							<p className="font-semibold">Invalid Approval Link</p>
							<p className="text-sm text-muted-foreground max-w-md">
								This computation approval link could not be found or has been
								removed. Please request a fresh link from your Chartered
								Accountant.
							</p>
						</div>
					) : approvedAt || preview.status === "APPROVED" ? (
						<div className="flex flex-col items-center py-10 text-center space-y-3">
							<CheckCircle2 className="h-12 w-12 text-emerald-600" />
							<p className="text-lg font-semibold">Approval Recorded</p>
							<p className="text-sm text-muted-foreground max-w-md">
								You authorized <strong>{preview.ca.firmName}</strong> to proceed
								with AY {preview.assessmentYear} ITR filing
								{(approvedAt || preview.approvedAt) && (
									<>
										{" "}
										on{" "}
										{new Date(
											approvedAt || preview.approvedAt || "",
										).toLocaleString("en-IN")}
									</>
								)}
								.
							</p>
						</div>
					) : preview.isExpired || preview.status === "EXPIRED" ? (
						<div className="flex flex-col items-center py-10 text-center space-y-2">
							<AlertTriangle className="h-10 w-10 text-amber-500" />
							<p className="font-semibold">Approval Link Expired</p>
							<p className="text-sm text-muted-foreground max-w-md">
								This link expired on{" "}
								{new Date(preview.expiresAt).toLocaleDateString("en-IN")}. Please
								ask your CA to generate a new approval link.
							</p>
						</div>
					) : (
						<>
							{/* Header Info */}
							<div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-lg bg-muted/50 border text-sm">
								<div>
									<p className="text-xs text-muted-foreground">Taxpayer</p>
									<p className="font-semibold">{preview.clientName}</p>
									<p className="text-xs font-mono text-muted-foreground">
										PAN: {preview.maskedPan}
									</p>
								</div>
								<div>
									<p className="text-xs text-muted-foreground">
										Prepared By (ICAI Verified)
									</p>
									<p className="font-semibold">{preview.ca.firmName}</p>
									<p className="text-xs text-muted-foreground">
										AY {preview.assessmentYear}
										{preview.ca.icaiNumber
											? ` • M.No ${preview.ca.icaiNumber}`
											: ""}
									</p>
								</div>
							</div>

							{/* Summary Figures */}
							{comp && (
								<div className="rounded-lg border p-4 space-y-2 text-sm">
									<div className="flex items-center justify-between mb-2">
										<span className="font-semibold">Computation Summary</span>
										<Badge variant="secondary" className="uppercase text-xs">
											{comp.taxRegime} Regime
										</Badge>
									</div>
									<div className="flex justify-between text-xs">
										<span className="text-muted-foreground">Salary Income</span>
										<span className="font-mono">
											₹{comp.salaryIncome.toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between text-xs">
										<span className="text-muted-foreground">
											Business / Profession
										</span>
										<span className="font-mono">
											₹{comp.businessIncome.toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between text-xs">
										<span className="text-muted-foreground">
											Capital Gains (STCG + LTCG)
										</span>
										<span className="font-mono">
											₹
											{(
												comp.capitalGainsStcg + comp.capitalGainsLtcg
											).toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between text-xs">
										<span className="text-muted-foreground">
											Interest, Dividend &amp; Other
										</span>
										<span className="font-mono">
											₹
											{(
												comp.interestIncome +
												comp.dividendIncome +
												comp.otherIncome
											).toLocaleString("en-IN")}
										</span>
									</div>
									<Separator />
									<div className="flex justify-between font-medium">
										<span>Gross Total Income</span>
										<span className="font-mono">
											₹{comp.grossTotalIncome.toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between text-xs text-muted-foreground">
										<span>Total Deductions</span>
										<span className="font-mono">
											-₹{comp.totalDeductions.toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between font-medium">
										<span>Taxable Income</span>
										<span className="font-mono">
											₹{comp.taxableIncome.toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between text-xs">
										<span className="text-muted-foreground">
											Total Tax Liability (incl. Cess)
										</span>
										<span className="font-mono">
											₹{comp.taxPayable.toLocaleString("en-IN")}
										</span>
									</div>
									<div className="flex justify-between text-xs">
										<span className="text-muted-foreground">
											Taxes Paid (TDS / Advance / SA)
										</span>
										<span className="font-mono">
											-₹{comp.totalTaxesPaid.toLocaleString("en-IN")}
										</span>
									</div>
									<Separator />
									<div className="flex justify-between items-center pt-1 font-bold text-base">
										<span>
											{comp.resultType === "REFUND_DUE"
												? "Estimated Refund Due"
												: comp.resultType === "TAX_PAYABLE"
													? "Net Tax Payable"
													: "Balance Due"}
										</span>
										<span
											className={
												comp.resultType === "REFUND_DUE"
													? "text-emerald-600 font-mono"
													: comp.resultType === "TAX_PAYABLE"
														? "text-destructive font-mono"
														: "font-mono"
											}
										>
											₹{Math.abs(comp.refundOrDue).toLocaleString("en-IN")}
										</span>
									</div>
								</div>
							)}

							{/* Optional PAN Last 4 factor */}
							{preview.requiresPanLast4 && (
								<div className="space-y-1.5">
									<Label htmlFor="pan-last4" className="text-xs font-medium">
										Confirm last 4 characters of your PAN ({preview.maskedPan})
									</Label>
									<Input
										id="pan-last4"
										maxLength={4}
										placeholder="e.g. 234F"
										value={panLast4}
										onChange={(e) => setPanLast4(e.target.value.toUpperCase())}
										className="font-mono uppercase max-w-[180px]"
									/>
								</div>
							)}

							{/* Statutory Declaration */}
							<div className="flex items-start gap-2.5 p-3 rounded-lg bg-primary/5 border border-primary/20">
								<Checkbox
									id="declaration"
									checked={acceptedDeclaration}
									onCheckedChange={(v) => setAcceptedDeclaration(v === true)}
								/>
								<Label
									htmlFor="declaration"
									className="text-xs leading-relaxed cursor-pointer font-normal"
								>
									{preview.statutoryDeclaration}
								</Label>
							</div>
						</>
					)}
				</CardContent>

				<CardFooter className="flex items-center justify-between border-t pt-4">
					<Button variant="ghost" size="sm" onClick={() => setLocation("/")}>
						Return Home
					</Button>
					{preview &&
						preview.status === "PENDING_APPROVAL" &&
						!preview.isExpired &&
						!approvedAt && (
							<Button
								disabled={
									!acceptedDeclaration ||
									(preview.requiresPanLast4 && panLast4.trim().length !== 4) ||
									approveMutation.isPending
								}
								onClick={() => approveMutation.mutate()}
								className="gap-2"
							>
								<ShieldCheck className="h-4 w-4" />
								{approveMutation.isPending
									? "Recording Approval..."
									: "Approve & Authorize Filing"}
							</Button>
						)}
				</CardFooter>
			</Card>
		</div>
	);
}
