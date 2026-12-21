import { useEffect } from "react";
import { useRoute, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
	Award,
	CheckCircle2,
	Download,
	ExternalLink,
	FileCode2,
	Printer,
	ShieldCheck,
	AlertTriangle,
	ArrowLeft,
	Clock,
	Ban,
} from "lucide-react";
import QRCode from "react-qr-code";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AcademyLayout } from "@/components/layout/AcademyLayout";

interface VerifiedCertPayload {
	valid: boolean;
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
	expiresAt?: string | null;
	ceHours?: number;
	ceCategory?: string;
	accreditationType?: "structured_ce" | "unstructured_cpd" | "exam_prep";
	accreditationNotice?: string;
	revoked?: boolean;
	revocationReason?: string | null;
	verifyUrl: string;
	linkedinAddUrl: string;
	engine_version: string;
}

const ACCREDITATION_LABELS: Record<string, string> = {
	structured_ce: "Structured Professional Development (CE)",
	unstructured_cpd: "Unstructured CPD / Internal Compliance",
	exam_prep: "Exam Prep Readiness Credential",
};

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
			document.title = `${cert.revoked ? "REVOKED — " : "Verified Certificate — "}${cert.candidateName} (${cert.courseTitle}) | FintekPro Academy`;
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

					{cert && !cert.revoked && (
						<div className="flex items-center gap-2 flex-wrap">
							<a
								href={`/api/academy/certificates/${encodeURIComponent(cert.certId)}/pdf`}
								download={`${cert.displayCode}-fintekpro-certificate.pdf`}
							>
								<Button
									size="sm"
									className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-1.5"
								>
									<Download className="h-3.5 w-3.5" />
									Download Signed PDF
								</Button>
							</a>
							<a
								href={`/api/academy/certificates/${encodeURIComponent(cert.certId)}/openbadge.json`}
								target="_blank"
								rel="noreferrer"
							>
								<Button
									size="sm"
									variant="outline"
									className="gap-1.5 text-xs font-semibold"
								>
									<FileCode2 className="h-3.5 w-3.5" />
									Open Badges 3.0 (JSON-LD)
								</Button>
							</a>
							<Button
								size="sm"
								variant="outline"
								className="gap-1.5 text-xs font-semibold"
								onClick={() => window.print()}
							>
								<Printer className="h-3.5 w-3.5" />
								Print View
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
						Verifying cryptographic signature &amp; registry status...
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
				) : cert.revoked ? (
					<div className="p-8 rounded-2xl border-2 border-red-500/50 bg-red-500/10 text-center space-y-3">
						<Ban className="h-12 w-12 text-red-500 mx-auto" />
						<Badge className="bg-red-600 text-white font-mono text-xs">
							CREDENTIAL REVOKED
						</Badge>
						<h1 className="text-2xl font-extrabold text-foreground">
							{cert.candidateName} — {cert.courseTitle}
						</h1>
						<p className="text-xs sm:text-sm text-muted-foreground max-w-lg mx-auto">
							This certificate ({cert.displayCode}) was cryptographically valid when issued on {cert.issuedAt}, but has been <strong>revoked</strong> by FintekPro Academy.
						</p>
						{cert.revocationReason && (
							<div className="p-3 rounded-lg bg-background/80 border border-red-500/30 text-xs text-red-600 dark:text-red-400 max-w-md mx-auto">
								Reason: {cert.revocationReason}
							</div>
						)}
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
										{ACCREDITATION_LABELS[cert.accreditationType || "exam_prep"] || "Verified Institutional Credential"}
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

						<div className="grid grid-cols-1 sm:grid-cols-4 gap-4 border-t border-white/15 pt-6 text-center">
							<div className="p-3 rounded-xl bg-white/5 border border-white/10">
								<div className="text-[10px] uppercase text-slate-400">Verified Score</div>
								<div className="text-xl font-extrabold text-amber-300 font-mono">
									{cert.scorePct}% ({cert.gradeBand})
								</div>
							</div>
							<div className="p-3 rounded-xl bg-white/5 border border-white/10">
								<div className="text-[10px] uppercase text-slate-400 flex items-center justify-center gap-1">
									<Clock className="h-3 w-3" /> CE Hours
								</div>
								<div className="text-lg font-extrabold text-emerald-300 font-mono">
									{cert.ceHours && cert.ceHours > 0 ? `${cert.ceHours.toFixed(1)} hrs` : "Exam Prep"}
								</div>
								{cert.ceHours && cert.ceHours > 0 && cert.ceCategory && (
									<div className="text-[10px] text-slate-300 uppercase">
										{cert.ceCategory.replace("_", " ")}
									</div>
								)}
							</div>
							<div className="p-3 rounded-xl bg-white/5 border border-white/10">
								<div className="text-[10px] uppercase text-slate-400">Issue Date</div>
								<div className="text-base font-bold text-white font-mono">
									{cert.issuedAt}
								</div>
								{cert.expiresAt && (
									<div className="text-[10px] text-amber-300 font-mono">
										Exp: {cert.expiresAt}
									</div>
								)}
							</div>
							<div className="p-3 rounded-xl bg-white/5 border border-white/10">
								<div className="text-[10px] uppercase text-slate-400">Credential Code</div>
								<div className="text-xs font-bold text-emerald-300 font-mono break-all">
									{cert.displayCode}
								</div>
							</div>
						</div>

						{cert.accreditationNotice && (
							<div className="p-3 rounded-xl bg-white/5 border border-white/10 text-[11px] text-slate-300 leading-relaxed">
								{cert.accreditationNotice}
							</div>
						)}

						<div className="flex items-center justify-between gap-4 flex-wrap pt-2">
							<div className="space-y-1.5 min-w-0 flex-1">
								<span className="flex items-center gap-1.5 text-emerald-300 text-xs font-semibold">
									<CheckCircle2 className="h-4 w-4 shrink-0" />
									W3C Open Badges 3.0 (Ed25519) + HMAC-SHA256 Verified ({cert.engine_version})
								</span>
								<div className="font-mono text-[10px] text-slate-400 break-all">
									{cert.verifyUrl}
								</div>
								<a
									href="/api/academy/.well-known/jwks.json"
									target="_blank"
									rel="noreferrer"
									className="inline-flex items-center gap-1 text-[10px] text-amber-300 hover:underline font-mono"
								>
									Public Ed25519 JWKS Keyset
									<ExternalLink className="h-2.5 w-2.5" />
								</a>
							</div>
							<div className="bg-white rounded-xl p-2 text-center shadow-lg shrink-0">
								<QRCode value={cert.verifyUrl} size={76} />
								<div className="text-[9px] font-bold text-slate-900 mt-1">
									Scan to Verify
								</div>
							</div>
						</div>
					</div>
				)}
			</div>
		</AcademyLayout>
	);
}
