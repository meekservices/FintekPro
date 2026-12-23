import React, { useState } from "react";
import { CheckCircle2, Download, Search, ShieldAlert } from "lucide-react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { authedFetch } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface AuditReviewGatePanelProps {
	validation: any | null;
	auditState: any;
	onJumpToFix: (target: { tab: "3cb" | "3cd"; clauseNo?: string }) => void;
}

export const AuditReviewGatePanel: React.FC<AuditReviewGatePanelProps> = ({
	validation,
	auditState,
	onJumpToFix,
}) => {
	const { toast } = useToast();
	const [search, setSearch] = useState("");

	if (!validation) return null;

	const filteredIssues = (validation.issues || []).filter((i: any) =>
		`${i.clauseNo} ${i.title} ${i.detail}`
			.toLowerCase()
			.includes(search.toLowerCase()),
	);

	const handleDownloadJson = async () => {
		try {
			const r = await authedFetch("/api/tax/cockpit/audit/export/json", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(auditState),
			});
			const json = await r.json();
			if (json?.success) {
				const blob = new Blob([JSON.stringify(json.data.payload, null, 2)], {
					type: "application/json",
				});
				const url = URL.createObjectURL(blob);
				const a = document.createElement("a");
				a.href = url;
				a.download = json.data.fileName;
				a.click();
				URL.revokeObjectURL(url);
				toast({
					title: "Form 3CB-3CD JSON Downloaded",
					description: `SHA-256 Digest: ${json.data.digest.slice(0, 12)}…`,
				});
			}
		} catch {
			toast({ title: "JSON Export Failed", variant: "destructive" });
		}
	};

	return (
		<Card className="border-primary/25 text-xs">
			<CardHeader className="pb-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<CardTitle className="text-base flex items-center gap-2">
							<ShieldAlert className="h-4 w-4 text-primary" /> Audit Review & e-Filing Gate
						</CardTitle>
						<CardDescription className="text-xs">
							{validation.reasonFor3cb3cd}
						</CardDescription>
					</div>
					<div className="flex items-center gap-2">
						<Badge variant="outline">
							FORM 3CB: {validation.form3cbCompleted}/{validation.form3cbTotal}
						</Badge>
						<Badge variant="outline">
							FORM 3CD: {validation.form3cdCompleted}/{validation.form3cdTotal}
						</Badge>
					</div>
				</div>
			</CardHeader>
			<CardContent className="space-y-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="relative w-64">
						<Search className="h-3.5 w-3.5 absolute left-2.5 top-2 text-muted-foreground" />
						<Input
							className="h-8 pl-8 text-xs"
							placeholder="Search checklist..."
							value={search}
							onChange={(e) => setSearch(e.target.value)}
						/>
					</div>
					<Button
						size="sm"
						disabled={!validation.canSubmitOrDownloadJson}
						onClick={handleDownloadJson}
						className="h-8 text-xs gap-1"
					>
						<Download className="h-3.5 w-3.5" /> Download Audit JSON
					</Button>
				</div>

				{filteredIssues.length === 0 ? (
					<Alert className="py-2 border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30">
						<CheckCircle2 className="h-4 w-4 text-emerald-600" />
						<AlertDescription className="text-xs">
							All blocking validations cleared — ready to download Form 3CB-3CD JSON.
						</AlertDescription>
					</Alert>
				) : (
					<div className="divide-y rounded border">
						{filteredIssues.map((issue: any) => (
							<div
								key={issue.id}
								className="p-2.5 flex flex-wrap items-center justify-between gap-2"
							>
								<div>
									<div className="flex items-center gap-2">
										<Badge
											variant={issue.severity === "BLOCKER" ? "destructive" : "secondary"}
											className="text-[9px]"
										>
											{issue.severity}
										</Badge>
										<span className="font-semibold">{issue.title}</span>
									</div>
									<p className="text-[11px] text-muted-foreground mt-0.5">
										{issue.detail}
									</p>
								</div>
								<Button
									size="sm"
									variant="outline"
									className="h-7 text-[11px]"
									onClick={() => onJumpToFix(issue.fixTarget)}
								>
									TO FIX →
								</Button>
							</div>
						))}
					</div>
				)}
			</CardContent>
		</Card>
	);
};
