import React from "react";
import { Link, useLocation } from "wouter";
import {
	GraduationCap,
	Play,
	Crown,
	ShieldCheck,
	ExternalLink,
	Building2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useSubdomain } from "@/hooks/useSubdomain";

interface AcademyLayoutProps {
	children: React.ReactNode;
}

export function AcademyLayout({ children }: AcademyLayoutProps) {
	const [location, setLocation] = useLocation();
	const { user } = useAuth();
	const { isAcademyPortal } = useSubdomain();

	const complimentaryHeaderBadge = (() => {
		if (!user) return null;
		const roleList: string[] = [];
		const u = user as { role?: string; roles?: string[] };
		if (typeof u.role === "string") roleList.push(u.role.toLowerCase());
		if (Array.isArray(u.roles)) {
			for (const r of u.roles) {
				if (typeof r === "string") roleList.push(r.toLowerCase());
			}
		}
		if (roleList.includes("superadmin") || roleList.includes("super_admin")) {
			return "SUPERADMIN FREE ACCESS";
		}
		if (
			roleList.some((r) =>
				["admin", "compliance_officer", "master_agent"].includes(r),
			)
		) {
			return "STAFF FREE ALL-ACCESS";
		}
		if (
			roleList.some((r) =>
				["ca", "cs", "advocate", "chartered_accountant", "ca_partner"].includes(r),
			)
		) {
			return "CA PARTNER WEALTH FREE";
		}
		return null;
	})();

	const base = isAcademyPortal ? "" : "/academy";
	const navItems = [
		{ label: "Explore Tracks", href: base || "/" },
		{ label: "Continuing Ed (CE)", href: `${base || "/"}?category=continuing_education` },
		{ label: "NISM", href: `${base}/tracks/nism` },
		{ label: "IRDAI", href: `${base}/tracks/irdai` },
		{ label: "CFP®", href: `${base}/tracks/cfp` },
		{ label: "FRM® Part 1", href: `${base}/tracks/frm` },
		{ label: "CFA® Level 1", href: `${base}/tracks/cfa` },
	];

	return (
		<div className="min-h-screen flex flex-col bg-background text-foreground">
			{/* Clean Udemy / Physics Wallah Student Header (Zero CRM/Loans Clutter) */}
			<header className="sticky top-0 z-40 border-b border-white/10 bg-slate-950/95 text-white backdrop-blur-md">
				<div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
					<div className="flex items-center gap-6 min-w-0">
						<Link
							href={base || "/"}
							className="flex items-center gap-2 font-extrabold tracking-tight text-base shrink-0"
						>
							<div className="h-8 w-8 rounded-lg bg-gradient-to-br from-amber-400 to-emerald-500 text-slate-950 flex items-center justify-center shadow-sm">
								<GraduationCap className="h-5 w-5" />
							</div>
							<div className="leading-tight">
								<span className="block text-sm sm:text-base">FintekPro Academy</span>
								<span className="block text-[9px] text-amber-300/90 font-mono tracking-wider uppercase">
									CE / CPE • NISM • IRDAI • CFP® • FRM® • CFA®
								</span>
							</div>
						</Link>

						<nav className="hidden lg:flex items-center gap-1">
							{navItems.map((item) => {
								const active = location === item.href;
								return (
									<Link
										key={item.href}
										href={item.href}
										className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
											active
												? "bg-white/15 text-amber-300"
												: "text-slate-300 hover:text-white hover:bg-white/10"
										}`}
									>
										{item.label}
									</Link>
								);
							})}
						</nav>
					</div>

					<div className="flex items-center gap-2 shrink-0">
						{complimentaryHeaderBadge && (
							<Badge className="hidden sm:inline-flex bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 font-mono text-[10px] gap-1">
								<Crown className="h-3 w-3 text-amber-300" />
								{complimentaryHeaderBadge}
							</Badge>
						)}
						<a
							href="https://www.youtube.com/@fintekpro"
							target="_blank"
							rel="noreferrer"
							className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 font-medium"
						>
							<Play className="h-3.5 w-3.5 text-red-400 fill-current" />
							<span>Free YouTube Vault</span>
						</a>

						{user ? (
							<Button
								size="sm"
								className="h-8 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs gap-1.5"
								onClick={() => setLocation("/agent/knowledge-hub/certifications")}
							>
								<Crown className="h-3.5 w-3.5" />
								<span>My Learning</span>
							</Button>
						) : (
							<Button
								size="sm"
								className="h-8 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs gap-1.5"
								onClick={() =>
									setLocation("/auth?redirect=/agent/knowledge-hub/certifications")
								}
							>
								<span>Sign In / Free Demo</span>
							</Button>
						)}
					</div>
				</div>

				{/* Mobile horizontal track rail */}
				<div className="lg:hidden border-t border-white/10 px-4 py-2 flex items-center gap-1.5 overflow-x-auto">
					{navItems.map((item) => {
						const active = location === item.href;
						return (
							<Link
								key={item.href}
								href={item.href}
								className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap ${
									active
										? "bg-amber-500 text-slate-950"
										: "bg-white/10 text-slate-200"
								}`}
							>
								{item.label}
							</Link>
						);
					})}
				</div>
			</header>

			<main className="flex-1">{children}</main>

			{/* Mandatory Institutional & Global Trademark Attribution Footer */}
			<footer className="border-t border-border bg-slate-950 text-slate-300 mt-12">
				<div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-5">
					<div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
						<div className="space-y-2">
							<div className="flex items-center gap-2 text-white font-bold text-sm">
								<GraduationCap className="h-4 w-4 text-amber-400" />
								<span>FintekPro Academy</span>
								<Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/30 text-[9px]">
									Zero-Egress EdTech
								</Badge>
							</div>
							<p className="text-slate-400 leading-relaxed">
								Above-institutional-grade financial certification prep across Indian regulatory licenses and global finance designations.
							</p>
						</div>

						<div className="space-y-2">
							<div className="font-bold text-white flex items-center gap-1.5">
								<Building2 className="h-3.5 w-3.5 text-amber-400" />
								<span>FintekPro Ecosystem</span>
							</div>
							<div className="flex flex-col gap-1.5 text-slate-400">
								<a href="https://partner.fintekpro.com" className="hover:text-white inline-flex items-center gap-1">
									Partner Wealth Portal (100% Fee-Back) <ExternalLink className="h-3 w-3" />
								</a>
								<a href="https://www.youtube.com/@fintekpro" target="_blank" rel="noreferrer" className="hover:text-white inline-flex items-center gap-1">
									@fintekpro YouTube Masterclasses <ExternalLink className="h-3 w-3" />
								</a>
								<Link href="/nism/series-vd-sif" className="hover:text-white">
									NISM Series V-D (Sept 2026 MF-SIF)
								</Link>
							</div>
						</div>

						<div className="space-y-2">
							<div className="font-bold text-white flex items-center gap-1.5">
								<ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
								<span>Compliance &amp; Regulatory Independence</span>
							</div>
							<p className="text-[11px] text-slate-400 leading-relaxed">
								Strictly educational exam preparation. No exam outcome or pass guarantee is implied. Securities investments carry market risk.
							</p>
						</div>
					</div>

					<div className="pt-4 border-t border-white/10 text-[10px] text-slate-400 leading-relaxed">
						CFA®, CIPM®, GIPS®, and Chartered Financial Analyst® are registered trademarks owned by CFA Institute. GARP®, FRM®, and SCR® are registered trademarks of the Global Association of Risk Professionals. CFP® is a registered mark of Financial Planning Standards Board (FPSB). CISA® is a registered mark of ISACA. FintekPro Academy is an independent educational preparation provider and is not affiliated with, sponsored, or endorsed by CFA Institute, GARP, FPSB, ISACA, ICAI, ICSI, ICMAI, IFSCA, IBBI, NISM, SEBI, RBI, or IRDAI. Official examination fees are paid directly to the respective certifying bodies.
					</div>
				</div>
			</footer>
		</div>
	);
}
