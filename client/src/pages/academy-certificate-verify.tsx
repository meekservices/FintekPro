import { useEffect } from "react";
import { useRoute, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
	Award,
	CheckCircle2,
	ExternalLink,
	Printer,
	ShieldCheck,
	AlertTriangle,
	ArrowLeft,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AcademyLayout } from "@/components/layout/AcademyLayout";

interface VerifiedCertPayload {
	valid: true;
	certId: string;
	displayCode: string;
	candidateName: string;
	trackSlug: string;
	courseId: string;
	courseTitle: string;
	governingBody: string;
	scorePct: number;
	gradeBand: "Distinction" | "Merit" | "Qualified";
	issuedAt: string;
	verifyUrl: string;
	linkedinAddUrl: string;
	engine_version: string;
}

export default function AcademyCertificateVerifyPage() {
	const [, matchSub] = useRoute("/verify/:certId");
	const [, matchMain] = useRoute("/academy/verify/:certId");
	const [, setLocation] = useLocation();
	const certId = matchSub?.certId || matchMain?.certId || "";

	const { data, isLoading, isError } = useQuery<{
		success: boolean;
		data?: VerifiedCertPayload;
	}>({
		queryKey: [`/api/academy/certificates/verify/${encodeURIComponent(certId)}`],
		enabled: Boolean(certId),
		retry: false,
	});

	const cert = data?.success ? data.data : null;

	useEffect(() => {
		if (cert) {
			document.title = `Verified Certificate — ${cert.candidateName} (${cert.courseTitle}) | FintekPro Academy`;
		} else {
			document.title = "Certificate Verification | FintekPro Academy";
		}
	}, [cert]);

	return (
		<AcademyLayout>
			<div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-6">
				<div className="flex items-center justify-between gap-3 flex-wrap print:hidden">
					<Button
						variant="ghost"
						size="sm"
						className="gap-1.5 text-xs"
						onClick={() => setLocation("/")}
					>
						<ArrowLeft className="h-3.5 w-3.5" />
						Back to FintekPro Academy
					</Button>

					{cert && (
						<div className="flex items-center gap-2">
							<Button
								size="sm"
								variant="outline"
								className="gap-1.5 text-xs font-semibold"
								onClick={() => window.print()}
							>
								<Printer className="h-3.5 w-3.5" />
								Print / Save PDF
							</Button>
							<a
								href={cert.linkedinAddUrl}
								target="_blank"
								rel="noopener noreferrer"
							>
								<Button
									size="sm"
									className="bg-[#0A66C2] hover:bg-[#004182] text-white font-bold text-xs gap-1.5"
								>
									<ExternalLink className="h-3.5 w-3.5" />
									Add to LinkedIn Profile
								</Button>
							</a>
						</div>
					)}
				</div>

				{isLoading ? (
					<div className="p-12 text-center rounded-2xl border border-border bg-card text-sm text-muted-foreground">
						Verifying cryptographic signature...
					</div>
				) : isError || !cert ? (
					<div className="p-8 rounded-2xl border border-destructive/40 bg-destructive/5 text-center space-y-3">
						<AlertTriangle className="h-10 w-10 text-destructive mx-auto" />
						<h1 className="text-xl font-extrabold text-foreground">
							Certificate Could Not Be Verified
						</h1>
						<p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto">
							The credential ID provided is invalid, incomplete, or failed HMAC-SHA256 cryptographic authenticity verification.
						</p>
					</div>
				) : (
					<div className="rounded-3xl border-2 border-emerald-500/40 bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 text-white p-8 sm:p-12 shadow-2xl space-y-8 relative overflow-hidden">
						<div className="flex items-center justify-between gap-3 flex-wrap border-b border-white/15 pb-5">
							<div className="flex items-center gap-2.5">
								<Award className="h-8 w-8 text-amber-400" />
								<div>
									<div className="text-xs font-mono tracking-widest uppercase text-amber-300">
										FINTEKPRO ACADEMY
									</div>
									<div className="text-[11px] text-slate-300">
										Cryptographically Verified Institutional Credential
									</div>
								</div>
							</div>
							<Badge className="bg-emerald-500 text-slate-950 font-extrabold text-xs gap-1 px-3 py-1">
								<ShieldCheck className="h-3.5 w-3.5" />
								AUTHENTIC • {cert.gradeBand.toUpperCase()}
							</Badge>
						</div>

						<div className="text-center space-y-3 py-4">
							<p className="text-xs uppercase tracking-[0.2em] text-slate-400">
								This certifies that
							</p>
							<h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-white to-emerald-200">
								{cert.candidateName}
							</h1>
							<p className="text-xs sm:text-sm text-slate-300 max-w-2xl mx-auto pt-2">
								has successfully demonstrated proficiency in
							</p>
							<h2 className="text-lg sm:text-2xl font-bold text-white max-w-2xl mx-auto leading-snug">
								{cert.courseTitle}
							</h2>
							<p className="text-xs font-mono text-emerald-300">
								Aligned to: {cert.governingBody}
							</p>
						</div>

						<div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-white/15 pt-6 text-center">
							<div className="p-3 rounded-xl bg-white/5 border border-white/10">
								<div className="text-[10px] uppercase text-slate-400">Verified Score</div>
								<div className="text-xl font-extrabold text-amber-300 font-mono">
									{cert.scorePct}% ({cert.gradeBand})
								</div>
							</div>
							<div className="p-3 rounded-xl bg-white/5 border border-white/10">
								<div className="text-[10px] uppercase text-slate-400">Issue Date</div>
								<div className="text-base font-bold text-white font-mono">
									{cert.issuedAt}
								</div>
							</div>
							<div className="p-3 rounded-xl bg-white/5 border border-white/10">
								<div className="text-[10px] uppercase text-slate-400">Credential Code</div>
								<div className="text-xs font-bold text-emerald-300 font-mono break-all">
									{cert.displayCode}
								</div>
							</div>
						</div>

						<div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-400 pt-2">
							<span className="flex items-center gap-1.5 text-emerald-300">
								<CheckCircle2 className="h-3.5 w-3.5" />
								HMAC-SHA256 Verified ({cert.engine_version})
							</span>
							<span className="font-mono">{cert.verifyUrl}</span>
						</div>
					</div>
				)}
			</div>
		</AcademyLayout>
	);
}
