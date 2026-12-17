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
 * Zoho CRM Import has been decommissioned.
 * FintekPro now uses Native CRM and Google Workspace (only Zoho Books is retained for GST accounting).
 */
export default function AdminZohoImportPage() {
	return (
		<div className="p-6 max-w-2xl mx-auto">
			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<CheckCircle2 className="h-5 w-5 text-emerald-600" />
						Migrated to FintekPro Native CRM &amp; Google Workspace
					</CardTitle>
					<CardDescription>
						Zoho CRM, Mail, Meeting, Desk, Campaigns, and Sign have been
						decommissioned. Only Zoho Books is retained for GST invoicing and
						accounting.
					</CardDescription>
				</CardHeader>
				<CardContent className="flex flex-wrap gap-3">
					<Link href="/admin/prospect-dashboard">
						<Button>
							Open Native CRM Prospects
							<ArrowRight className="ml-2 h-4 w-4" />
						</Button>
					</Link>
					<Link href="/admin/integrations/google-workspace">
						<Button variant="outline">Google Workspace Settings</Button>
					</Link>
					<Link href="/admin/zoho-books">
						<Button variant="ghost">Zoho Books Accounting</Button>
					</Link>
				</CardContent>
			</Card>
		</div>
	);
}
