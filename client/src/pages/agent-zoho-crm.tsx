import { Link } from "wouter";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowRight, CheckCircle2 } from "lucide-react";

/**
 * Legacy Zoho CRM view retired in favor of FintekPro Native CRM & Google Workspace.
 */
export default function AgentZohoCrmPage() {
	return (
		<div className="p-6 max-w-2xl mx-auto">
			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<CheckCircle2 className="h-5 w-5 text-emerald-600" />
						FintekPro Native CRM Active
					</CardTitle>
					<CardDescription>
						Zoho CRM has been retired. All leads, prospects, proposals, and
						Google Meet client meetings are managed directly inside FintekPro
						Native CRM.
					</CardDescription>
				</CardHeader>
				<CardContent className="flex flex-wrap gap-3">
					<Link href="/agent/prospect-wizard">
						<Button>
							Open Prospect Wizard
							<ArrowRight className="ml-2 h-4 w-4" />
						</Button>
					</Link>
					<Link href="/agent/crm-pipeline">
						<Button variant="outline">Open CRM Pipeline</Button>
					</Link>
				</CardContent>
			</Card>
		</div>
	);
}
