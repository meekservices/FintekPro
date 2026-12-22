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
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
	AlertTriangle,
	CheckCircle2,
	RefreshCw,
	ShieldCheck,
	XCircle,
} from "lucide-react";

interface ConsentPreview {
	maskedPan: string;
	taxpayerCategory: string;
	clientName: string;
	assessmentYear: string;
	defaultItrForm: string;
	serviceType: string;
	consentStatus: string;
	isExpired: boolean;
	expiresAt: string | null;
	ca: {
		caName: string;
		firmName: string | null;
		icaiNumber: string | null;
		city: string | null;
		specializations: string[];
	};
}

/**
 * Public token-gated DPDP Act consent page allowing a taxpayer to verify their
 * identity (last 4 characters of PAN) and approve or decline CA access.
 */
export default function CAClientConsentPage() {
	const [, params] = useRoute("/ca-client-consent/:token");
	const [, setLocation] = useLocation();
	const { toast } = useToast();
	const token = params?.token || "";

	const [panLast4, setPanLast4] = useState("");
	const [outcome, setOutcome] = useState<{
		consentStatus: string;
		caseId: string | null;
	} | null>(null);

	const {
		data: previewRes,
		isLoading,
		error,
	} = useQuery<{
		success: boolean;
		data: ConsentPreview;
	}>({
		queryKey: [`/api/ca/client-consent/${token}`],
		enabled: Boolean(token),
		retry: false,
	});

	const respondMutation = useMutation({
		mutationFn: async (action: "approve" | "reject") => {
			return await apiRequest(`/api/ca/client-consent/${token}/respond`, {
				method: "POST",
				body: JSON.stringify({
					action,
					panLast4: panLast4.trim().toUpperCase(),
				}),
			});
		},
		onSuccess: (res: {
			success: boolean;
			data: { consentStatus: string; caseId: string | null };
		}) => {
			setOutcome(res.data);
			toast({
				title:
					res.data.consentStatus === "CONSENTED"
						? "Consent Granted"
						: "Request Declined",
				description:
					res.data.consentStatus === "CONSENTED"
						? "Your Chartered Accountant is now authorized for this engagement."
						: "No access has been granted to your FintekPro data.",
			});
		},
		onError: (err: Error) => {
			toast({
				title: "Verification Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const preview = previewRes?.data;

	return (
		<div className="min-h-screen bg-muted/40 flex items-center justify-center p-4">
			<Card className="w-full max-w-lg">
				<CardHeader>
					<div className="flex items-center gap-2 mb-1">
						<ShieldCheck className="h-6 w-6 text-primary" />
						<Badge variant="outline">DPDP Act Consent Request</Badge>
					</div>
					<CardTitle>Authorize Chartered Accountant Access</CardTitle>
					<CardDescription>
						Review the request below carefully before authorizing tax filing
						access on FintekPro.
					</CardDescription>
				</CardHeader>

				<CardContent className="space-y-4">
					{isLoading ? (
						<div className="flex flex-col items-center py-10 text-muted-foreground">
							<RefreshCw className="h-6 w-6 animate-spin mb-2" />
							<p className="text-sm">Loading consent request...</p>
						</div>
					) : error || !preview ? (
						<div className="p-4 rounded-lg border border-destructive/30 bg-destructive/10 text-sm flex items-start gap-2">
							<AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
							<div>
								<p className="font-semibold">Invalid or Used Link</p>
								<p className="text-xs text-muted-foreground mt-1">
									This consent link is invalid, expired, or has already been
									responded to. Please ask your Chartered Accountant for a new
									link.
								</p>
							</div>
						</div>
					) : preview.isExpired ? (
						<div className="p-4 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 text-sm flex items-start gap-2">
							<AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
							<div>
								<p className="font-semibold">Consent Link Expired</p>
								<p className="text-xs text-muted-foreground mt-1">
									Please ask {preview.ca.caName} to send a fresh consent link.
								</p>
							</div>
						</div>
					) : outcome ? (
						<div className="p-5 rounded-lg border bg-card text-center space-y-3">
							{outcome.consentStatus === "CONSENTED" ? (
								<>
									<CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
									<h3 className="font-semibold text-lg">
										Access Authorized Successfully
									</h3>
									<p className="text-sm text-muted-foreground">
										{preview.ca.caName} can now assist you with{" "}
										<strong>{preview.serviceType.replace(/_/g, " ")}</strong>{" "}
										for AY {preview.assessmentYear}.
									</p>
								</>
							) : (
								<>
									<XCircle className="h-10 w-10 text-destructive mx-auto" />
									<h3 className="font-semibold text-lg">Request Declined</h3>
									<p className="text-sm text-muted-foreground">
										No access was granted to your FintekPro profile or tax data.
									</p>
								</>
							)}
						</div>
					) : (
						<>
							<div className="rounded-lg border p-4 bg-muted/30 space-y-2 text-sm">
								<div className="flex justify-between">
									<span className="text-muted-foreground">Chartered Accountant</span>
									<span className="font-semibold">{preview.ca.caName}</span>
								</div>
								{preview.ca.firmName && (
									<div className="flex justify-between">
										<span className="text-muted-foreground">Firm</span>
										<span>{preview.ca.firmName}</span>
									</div>
								)}
								{preview.ca.icaiNumber && (
									<div className="flex justify-between">
										<span className="text-muted-foreground">ICAI Membership</span>
										<span className="font-mono">{preview.ca.icaiNumber}</span>
									</div>
								)}
								<div className="flex justify-between">
									<span className="text-muted-foreground">Masked PAN</span>
									<span className="font-mono font-semibold">
										{preview.maskedPan} ({preview.taxpayerCategory})
									</span>
								</div>
								<div className="flex justify-between">
									<span className="text-muted-foreground">Engagement</span>
									<span>
										{preview.serviceType.replace(/_/g, " ")} • AY{" "}
										{preview.assessmentYear} ({preview.defaultItrForm})
									</span>
								</div>
							</div>

							<div className="space-y-2">
								<Label htmlFor="pan-last4">
									Confirm Last 4 Characters of Your PAN *
								</Label>
								<Input
									id="pan-last4"
									maxLength={10}
									placeholder="e.g. 234F"
									value={panLast4}
									onChange={(e) => setPanLast4(e.target.value.toUpperCase())}
									className="font-mono uppercase"
									data-testid="input-consent-pan-last4"
								/>
								<p className="text-xs text-muted-foreground">
									Required to verify your identity before granting or declining
									access.
								</p>
							</div>
						</>
					)}
				</CardContent>

				<CardFooter className="flex justify-between gap-2">
					{outcome ? (
						<Button className="w-full" onClick={() => setLocation("/")}>
							Return to FintekPro
						</Button>
					) : preview && !preview.isExpired ? (
						<>
							<Button
								variant="outline"
								className="flex-1"
								disabled={
									panLast4.trim().length < 4 || respondMutation.isPending
								}
								onClick={() => respondMutation.mutate("reject")}
								data-testid="btn-consent-decline"
							>
								Decline Request
							</Button>
							<Button
								className="flex-1"
								disabled={
									panLast4.trim().length < 4 || respondMutation.isPending
								}
								onClick={() => respondMutation.mutate("approve")}
								data-testid="btn-consent-approve"
							>
								{respondMutation.isPending && (
									<RefreshCw className="h-4 w-4 mr-2 animate-spin" />
								)}
								Approve & Authorize CA
							</Button>
						</>
					) : (
						<Button
							variant="outline"
							className="w-full"
							onClick={() => setLocation("/")}
						>
							Go Home
						</Button>
					)}
				</CardFooter>
			</Card>
		</div>
	);
}
