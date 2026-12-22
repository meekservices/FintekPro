import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { GitFork, Plus, Trash2 } from "lucide-react";

export interface RelationshipNodeRef {
	nodeType: "INDIVIDUAL" | "COMPANY";
	id: string;
	name: string;
	maskedPan?: string;
}

interface HydratedRelationship {
	id: string;
	relationshipRole: string;
	ownershipPercent: string | null;
	dinOrDpin: string | null;
	direction: "OUTGOING" | "INCOMING";
	counterpartType: "INDIVIDUAL" | "COMPANY";
	counterpartId: string;
	counterpartName: string;
	counterpartMaskedPan: string;
}

interface RosterOption {
	id: string;
	label: string;
	maskedPan: string;
}

const ROLE_OPTIONS = [
	"DIRECTOR",
	"DESIGNATED_PARTNER",
	"PARTNER",
	"SHAREHOLDER",
	"AUTHORIZED_SIGNATORY",
	"SPOUSE",
	"HUF_KARTA",
	"HUF_COPARCENER",
	"TRUSTEE",
	"PROPRIETOR",
	"FAMILY_MEMBER",
] as const;

interface CAClientRelationshipsDialogProps {
	node: RelationshipNodeRef | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/**
 * Dialog managing linked Directors, Partners, Spouses, HUF Karta/Coparceners,
 * Trustees, and Authorized Signatories across both Individual and Company rosters.
 */
export function CAClientRelationshipsDialog({
	node,
	open,
	onOpenChange,
}: CAClientRelationshipsDialogProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const [targetType, setTargetType] = useState<"INDIVIDUAL" | "COMPANY">(
		node?.nodeType === "INDIVIDUAL" ? "COMPANY" : "INDIVIDUAL",
	);
	const [targetId, setTargetId] = useState("");
	const [role, setRole] = useState<string>("DIRECTOR");
	const [ownershipPercent, setOwnershipPercent] = useState("");
	const [dinOrDpin, setDinOrDpin] = useState("");

	const relQueryKey = [
		"/api/ca/relationships",
		node?.nodeType,
		node?.id,
	];

	const { data: relRes, isLoading } = useQuery<{
		success: boolean;
		data: HydratedRelationship[];
	}>({
		queryKey: relQueryKey,
		enabled: Boolean(open && node),
		queryFn: () =>
			apiRequest(
				`/api/ca/relationships?nodeType=${node!.nodeType}&nodeId=${node!.id}&page=1&limit=50`,
			),
	});

	const { data: indRes } = useQuery<{
		success: boolean;
		data: Array<{ id: string; fullName: string; maskedPan: string }>;
	}>({
		queryKey: ["/api/ca/individual-clients", "rel-options"],
		enabled: Boolean(open && targetType === "INDIVIDUAL"),
		queryFn: () => apiRequest("/api/ca/individual-clients?page=1&limit=100"),
	});

	const { data: coRes } = useQuery<{
		success: boolean;
		data: Array<{
			id: string;
			legalName: string;
			maskedPan?: string;
			pan: string;
		}>;
	}>({
		queryKey: ["/api/ca/companies", "rel-options"],
		enabled: Boolean(open && targetType === "COMPANY"),
		queryFn: () => apiRequest("/api/ca/companies?page=1&limit=100"),
	});

	const targetOptions: RosterOption[] = (
		targetType === "INDIVIDUAL"
			? (indRes?.data ?? []).map((i) => ({
					id: i.id,
					label: i.fullName,
					maskedPan: i.maskedPan,
				}))
			: (coRes?.data ?? []).map((c) => ({
					id: c.id,
					label: c.legalName,
					maskedPan: c.maskedPan || c.pan,
				}))
	).filter((opt) => !(opt.id === node?.id && targetType === node?.nodeType));

	const createMutation = useMutation({
		mutationFn: () =>
			apiRequest("/api/ca/relationships", {
				method: "POST",
				headers: {
					"x-idempotency-key": `rel-${node?.id}-${targetId}-${role}-${Date.now()}`,
				},
				body: JSON.stringify({
					fromType: node!.nodeType,
					fromId: node!.id,
					toType: targetType,
					toId: targetId,
					relationshipRole: role,
					ownershipPercent: ownershipPercent
						? Number(ownershipPercent)
						: undefined,
					dinOrDpin: dinOrDpin.trim() || undefined,
				}),
			}),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: relQueryKey });
			setTargetId("");
			setOwnershipPercent("");
			setDinOrDpin("");
			toast({ title: "Relationship linked" });
		},
		onError: (err: Error) => {
			toast({
				title: "Could not link record",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const deleteMutation = useMutation({
		mutationFn: (id: string) =>
			apiRequest(`/api/ca/relationships/${id}`, { method: "DELETE" }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: relQueryKey });
			toast({ title: "Relationship removed" });
		},
		onError: (err: Error) => {
			toast({
				title: "Remove failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const items = relRes?.data ?? [];

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<GitFork className="h-5 w-5 text-indigo-600" />
						Linked Group / Relationships — {node?.name}
					</DialogTitle>
					<DialogDescription>
						{node?.nodeType}
						{node?.maskedPan ? ` • PAN: ${node.maskedPan}` : ""} — Connect
						directors, designated partners, spouses, HUF karta/coparceners, or
						trustees.
					</DialogDescription>
				</DialogHeader>

				<div className="grid grid-cols-1 md:grid-cols-6 gap-2 rounded-md border p-3 bg-muted/20">
					<div className="md:col-span-2 space-y-1">
						<Label className="text-xs">Target Roster</Label>
						<Select
							value={targetType}
							onValueChange={(v) => {
								setTargetType(v as "INDIVIDUAL" | "COMPANY");
								setTargetId("");
							}}
						>
							<SelectTrigger className="h-8 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="INDIVIDUAL" className="text-xs">
									Individual / HUF
								</SelectItem>
								<SelectItem value="COMPANY" className="text-xs">
									Company / LLP / Trust
								</SelectItem>
							</SelectContent>
						</Select>
					</div>

					<div className="md:col-span-2 space-y-1">
						<Label className="text-xs">Select Client / Entity</Label>
						<Select value={targetId} onValueChange={setTargetId}>
							<SelectTrigger className="h-8 text-xs">
								<SelectValue placeholder="Choose record..." />
							</SelectTrigger>
							<SelectContent>
								{targetOptions.map((opt) => (
									<SelectItem key={opt.id} value={opt.id} className="text-xs">
										{opt.label} ({opt.maskedPan})
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="md:col-span-2 space-y-1">
						<Label className="text-xs">Role</Label>
						<Select value={role} onValueChange={setRole}>
							<SelectTrigger className="h-8 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{ROLE_OPTIONS.map((r) => (
									<SelectItem key={r} value={r} className="text-xs">
										{r.replace(/_/g, " ")}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="md:col-span-2 space-y-1">
						<Label className="text-xs">Ownership % (optional)</Label>
						<Input
							className="h-8 text-xs"
							type="number"
							min={0}
							max={100}
							step="0.01"
							placeholder="e.g. 50"
							value={ownershipPercent}
							onChange={(e) => setOwnershipPercent(e.target.value)}
						/>
					</div>

					<div className="md:col-span-2 space-y-1">
						<Label className="text-xs">DIN / DPIN (optional)</Label>
						<Input
							className="h-8 text-xs"
							placeholder="e.g. 09876543"
							value={dinOrDpin}
							onChange={(e) => setDinOrDpin(e.target.value)}
						/>
					</div>

					<div className="md:col-span-2 flex items-end justify-end">
						<Button
							size="sm"
							className="h-8 text-xs gap-1 w-full"
							disabled={!targetId || createMutation.isPending}
							onClick={() => createMutation.mutate()}
						>
							<Plus className="h-3.5 w-3.5" /> Add Link
						</Button>
					</div>
				</div>

				<Table>
					<TableHeader>
						<TableRow>
							<TableHead className="text-xs">Counterpart</TableHead>
							<TableHead className="text-xs">Type</TableHead>
							<TableHead className="text-xs">Role</TableHead>
							<TableHead className="text-xs">Share %</TableHead>
							<TableHead className="text-xs">DIN/DPIN</TableHead>
							<TableHead className="text-xs text-right">Action</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{isLoading ? (
							<TableRow>
								<TableCell
									colSpan={6}
									className="text-center text-xs text-muted-foreground py-6"
								>
									Loading linked records...
								</TableCell>
							</TableRow>
						) : items.length === 0 ? (
							<TableRow>
								<TableCell
									colSpan={6}
									className="text-center text-xs text-muted-foreground py-6"
								>
									No linked records yet.
								</TableCell>
							</TableRow>
						) : (
							items.map((edge) => (
								<TableRow key={edge.id}>
									<TableCell className="text-xs">
										<div className="font-medium">{edge.counterpartName}</div>
										<div className="font-mono text-[11px] text-muted-foreground">
											{edge.counterpartMaskedPan}
										</div>
									</TableCell>
									<TableCell className="text-xs">
										<Badge variant="outline" className="text-[10px]">
											{edge.counterpartType}
										</Badge>
									</TableCell>
									<TableCell className="text-xs">
										{edge.relationshipRole.replace(/_/g, " ")}
									</TableCell>
									<TableCell className="text-xs font-mono">
										{edge.ownershipPercent ? `${edge.ownershipPercent}%` : "—"}
									</TableCell>
									<TableCell className="text-xs font-mono">
										{edge.dinOrDpin || "—"}
									</TableCell>
									<TableCell className="text-right">
										<Button
											variant="ghost"
											size="sm"
											className="h-7 w-7 p-0 text-destructive"
											onClick={() => deleteMutation.mutate(edge.id)}
										>
											<Trash2 className="h-3.5 w-3.5" />
										</Button>
									</TableCell>
								</TableRow>
							))
						)}
					</TableBody>
				</Table>
			</DialogContent>
		</Dialog>
	);
}
