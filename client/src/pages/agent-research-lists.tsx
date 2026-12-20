import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardHeader,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Link } from "wouter";
import {
	Plus,
	ListChecks,
	Eye,
	Trash2,
	Share2,
	Filter,
	Search,
	FolderOpen,
	Sparkles,
	FolderKanban,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ProStockListsView } from "@/components/research/pro-stock-lists-view";

interface ResearchList {
	id: string;
	name: string;
	description: string | null;
	universeType: string;
	visibility: string;
	isEditable: boolean;
	isArchived: boolean;
	tags: string[];
	cachedMetrics: any;
	createdByAgentId: string;
	createdAt: string;
	updatedAt: string;
	itemCount: number;
}

const universeTypes = [
	{ value: "MF", label: "Mutual Funds" },
	{ value: "STOCK", label: "Stocks" },
	{ value: "BOND", label: "Bonds" },
	{ value: "ETF", label: "ETFs" },
	{ value: "FD", label: "Fixed Deposits" },
	{ value: "REIT", label: "REITs & InvITs" },
	{ value: "AIF_PMS", label: "AIF & PMS" },
	{ value: "MIXED", label: "Mixed" },
];

const visibilityOptions = [
	{ value: "private", label: "Private" },
	{ value: "team", label: "Team" },
	{ value: "org", label: "Organization" },
];

export default function AgentResearchLists() {
	const { toast } = useToast();
	const [activeTab, setActiveTab] = useState<string>("pro-lists");
	const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
	const [searchQuery, setSearchQuery] = useState("");
	const [filterUniverse, setFilterUniverse] = useState<string>("all");

	const [newListName, setNewListName] = useState("");
	const [newListDescription, setNewListDescription] = useState("");
	const [newListUniverse, setNewListUniverse] = useState("MF");
	const [newListVisibility, setNewListVisibility] = useState("private");

	const { data, isLoading } = useQuery<{
		success: boolean;
		lists: ResearchList[];
	}>({
		queryKey: ["/api/research-lists"],
	});

	const createMutation = useMutation({
		mutationFn: async (data: any) => {
			return apiRequest("/api/research-lists", {
				method: "POST",
				body: JSON.stringify(data),
			});
		},
		onSuccess: () => {
			toast({ title: "Success", description: "Research list created" });
			queryClient.invalidateQueries({ queryKey: ["/api/research-lists"] });
			setIsCreateDialogOpen(false);
			setNewListName("");
			setNewListDescription("");
			setNewListUniverse("MF");
			setNewListVisibility("private");
		},
		onError: () => {
			toast({
				title: "Error",
				description: "Failed to create research list",
				variant: "destructive",
			});
		},
	});

	const deleteMutation = useMutation({
		mutationFn: async (id: string) => {
			return apiRequest(`/api/research-lists/${id}`, { method: "DELETE" });
		},
		onSuccess: () => {
			toast({ title: "Deleted", description: "Research list deleted" });
			queryClient.invalidateQueries({ queryKey: ["/api/research-lists"] });
		},
		onError: () => {
			toast({
				title: "Error",
				description: "Failed to delete research list",
				variant: "destructive",
			});
		},
	});

	const handleCreate = () => {
		if (!newListName.trim()) {
			toast({
				title: "Error",
				description: "Name is required",
				variant: "destructive",
			});
			return;
		}
		createMutation.mutate({
			name: newListName,
			description: newListDescription,
			universeType: newListUniverse,
			visibility: newListVisibility,
		});
	};

	const filteredLists = (data?.lists || []).filter((list) => {
		const matchesSearch = list.name
			.toLowerCase()
			.includes(searchQuery.toLowerCase());
		const matchesUniverse =
			filterUniverse === "all" || list.universeType === filterUniverse;
		return matchesSearch && matchesUniverse;
	});

	const getUniverseColor = (universe: string) => {
		const colors: Record<string, string> = {
			MF: "bg-blue-500/20 text-blue-400 border border-blue-500/30",
			STOCK: "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30",
			BOND: "bg-amber-500/20 text-amber-400 border border-amber-500/30",
			ETF: "bg-purple-500/20 text-purple-400 border border-purple-500/30",
			FD: "bg-cyan-500/20 text-cyan-400 border border-cyan-500/30",
			REIT: "bg-orange-500/20 text-orange-400 border border-orange-500/30",
			AIF_PMS: "bg-indigo-500/20 text-indigo-400 border border-indigo-500/30",
			MIXED: "bg-muted text-muted-foreground",
		};
		return colors[universe] || "bg-muted text-muted-foreground";
	};

	const getUniverseLabel = (value: string) =>
		universeTypes.find((t) => t.value === value)?.label ?? value;

	return (
		<div className="p-4 md:p-6 space-y-6">
			{/* Top Header */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
				<div>
					<h1 className="text-2xl font-bold flex items-center gap-3 text-foreground">
						<ListChecks className="h-7 w-7 text-blue-400" />
						Research Lists
					</h1>
					<p className="text-muted-foreground mt-1">
						Institutional thematic screening & curated client recommendation lists
					</p>
				</div>

				{activeTab === "custom-lists" && (
					<Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
						<DialogTrigger asChild>
							<Button className="gap-2 self-start sm:self-center">
								<Plus className="h-4 w-4" />
								New List
							</Button>
						</DialogTrigger>
						<DialogContent className="sm:max-w-[500px]">
							<DialogHeader>
								<DialogTitle>Create Research List</DialogTitle>
								<DialogDescription>
									Create a new curated list of instruments for your research and
									recommendations.
								</DialogDescription>
							</DialogHeader>
							<div className="space-y-4 py-4">
								<div className="space-y-2">
									<Label htmlFor="name">List Name</Label>
									<Input
										id="name"
										placeholder="e.g., Top Large Cap Funds Q1 2026"
										value={newListName}
										onChange={(e) => setNewListName(e.target.value)}
									/>
								</div>
								<div className="space-y-2">
									<Label htmlFor="description">Description</Label>
									<Textarea
										id="description"
										placeholder="Describe the purpose of this research list..."
										value={newListDescription}
										onChange={(e) => setNewListDescription(e.target.value)}
									/>
								</div>
								<div className="grid grid-cols-2 gap-4">
									<div className="space-y-2">
										<Label>Universe Type</Label>
										<Select
											value={newListUniverse}
											onValueChange={setNewListUniverse}
										>
											<SelectTrigger data-testid="select-universe-type">
												<SelectValue placeholder="Select universe" />
											</SelectTrigger>
											<SelectContent>
												{universeTypes.map((type) => (
													<SelectItem key={type.value} value={type.value}>
														{type.label}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>
									<div className="space-y-2">
										<Label>Visibility</Label>
										<Select
											value={newListVisibility}
											onValueChange={setNewListVisibility}
										>
											<SelectTrigger data-testid="select-visibility">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												{visibilityOptions.map((opt) => (
													<SelectItem key={opt.value} value={opt.value}>
														{opt.label}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>
								</div>
							</div>
							<DialogFooter>
								<Button
									variant="outline"
									onClick={() => setIsCreateDialogOpen(false)}
								>
									Cancel
								</Button>
								<Button
									onClick={handleCreate}
									disabled={createMutation.isPending}
								>
									{createMutation.isPending ? "Creating..." : "Create List"}
								</Button>
							</DialogFooter>
						</DialogContent>
					</Dialog>
				)}
			</div>

			{/* Main Workspace Tabs */}
			<Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
				<TabsList className="bg-muted/60 p-1 border border-border/60">
					<TabsTrigger
						value="pro-lists"
						className="gap-2 px-4 py-2 text-xs font-semibold data-[state=active]:bg-card data-[state=active]:text-blue-400 data-[state=active]:shadow-sm"
					>
						<Sparkles className="h-3.5 w-3.5 text-amber-400" />
						PRO Stock Lists (Live)
					</TabsTrigger>
					<TabsTrigger
						value="custom-lists"
						className="gap-2 px-4 py-2 text-xs font-semibold data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"
					>
						<FolderKanban className="h-3.5 w-3.5 text-blue-400" />
						My Custom Lists ({data?.lists?.length || 0})
					</TabsTrigger>
				</TabsList>

				{/* ── Tab 1: PRO Stock Lists (Standard Market Format) ── */}
				<TabsContent value="pro-lists" className="space-y-6 mt-0">
					<ProStockListsView />
				</TabsContent>

				{/* ── Tab 2: Custom Agent Research Lists ── */}
				<TabsContent value="custom-lists" className="space-y-6 mt-0">
					<Card className="bg-card/50 border-border">
						<CardHeader className="pb-4">
							<div className="flex flex-col sm:flex-row gap-4">
								<div className="relative flex-1">
									<Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
									<Input
										placeholder="Search custom lists..."
										value={searchQuery}
										onChange={(e) => setSearchQuery(e.target.value)}
										className="pl-10 bg-background border-border"
									/>
								</div>
								<Select value={filterUniverse} onValueChange={setFilterUniverse}>
									<SelectTrigger className="w-[180px] bg-background border-border">
										<Filter className="h-4 w-4 mr-2" />
										<SelectValue placeholder="Filter by universe" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="all">All Universes</SelectItem>
										{universeTypes.map((type) => (
											<SelectItem key={type.value} value={type.value}>
												{type.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</CardHeader>
						<CardContent>
							{isLoading ? (
								<div className="text-center py-8 text-muted-foreground">
									Loading research lists...
								</div>
							) : filteredLists.length === 0 ? (
								<div className="text-center py-12">
									<FolderOpen className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
									<h3 className="text-lg font-medium text-muted-foreground mb-2">
										No research lists yet
									</h3>
									<p className="text-muted-foreground mb-4">
										Create your first research list or save one from the PRO Stock Lists tab.
									</p>
									<Button
										onClick={() => setIsCreateDialogOpen(true)}
										className="gap-2"
									>
										<Plus className="h-4 w-4" />
										Create Your First List
									</Button>
								</div>
							) : (
								<div className="overflow-x-auto">
									<Table>
										<TableHeader>
											<TableRow className="border-border">
												<TableHead className="text-muted-foreground">
													List Name
												</TableHead>
												<TableHead className="text-muted-foreground">
													Universe
												</TableHead>
												<TableHead className="text-muted-foreground text-center">
													Items
												</TableHead>
												<TableHead className="text-muted-foreground">
													Visibility
												</TableHead>
												<TableHead className="text-muted-foreground">
													Last Modified
												</TableHead>
												<TableHead className="text-muted-foreground text-right">
													Actions
												</TableHead>
											</TableRow>
										</TableHeader>
										<TableBody>
											{filteredLists.map((list) => (
												<TableRow
													key={list.id}
													className="border-border hover:bg-muted/50"
												>
													<TableCell>
														<div>
															<Link href={`/agent/research-lists/${list.id}`}>
																<span className="font-medium text-foreground hover:text-blue-400 cursor-pointer">
																	{list.name}
																</span>
															</Link>
															{list.description && (
																<p className="text-xs text-muted-foreground mt-1 line-clamp-1">
																	{list.description}
																</p>
															)}
														</div>
													</TableCell>
													<TableCell>
														<Badge
															variant="outline"
															className={`${getUniverseColor(list.universeType)} font-medium text-xs`}
														>
															{getUniverseLabel(list.universeType)}
														</Badge>
													</TableCell>
													<TableCell className="text-center">
														<Badge variant="secondary" className="font-semibold text-xs px-2 py-0.5">
															{Number(list.itemCount || list.cachedMetrics?.itemCount || 0)}
														</Badge>
													</TableCell>
													<TableCell>
														<Badge
															variant="outline"
															className="border-border text-muted-foreground"
														>
															{list.visibility}
														</Badge>
													</TableCell>
													<TableCell className="text-muted-foreground">
														{formatDistanceToNow(new Date(list.updatedAt), {
															addSuffix: true,
														})}
													</TableCell>
													<TableCell className="text-right">
														<div className="flex items-center justify-end gap-2">
															<Link href={`/agent/research-lists/${list.id}`}>
																<Button
																	variant="ghost"
																	size="icon"
																	className="h-8 w-8"
																>
																	<Eye className="h-4 w-4" />
																</Button>
															</Link>
															<Button
																variant="ghost"
																size="icon"
																className="h-8 w-8"
															>
																<Share2 className="h-4 w-4" />
															</Button>
															<Button
																variant="ghost"
																size="icon"
																className="h-8 w-8 text-red-400 hover:text-red-300"
																onClick={() => {
																	if (confirm("Delete this research list?")) {
																		deleteMutation.mutate(list.id);
																	}
																}}
															>
																<Trash2 className="h-4 w-4" />
															</Button>
														</div>
													</TableCell>
												</TableRow>
											))}
										</TableBody>
									</Table>
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>
			</Tabs>
		</div>
	);
}
