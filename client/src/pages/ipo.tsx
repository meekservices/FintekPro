import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { ScrollableTabsList } from "@/components/ScrollableTabsList";
import {
	Calendar,
	TrendingUp,
	Clock,
	IndianRupee,
	Building2,
	FileText,
	ExternalLink,
	Bell,
	BookOpen,
	Newspaper,
	Target,
	BarChart3,
	AlertTriangle,
	ArrowRight,
	CheckCircle2,
	ShieldCheck,
	Loader2,
} from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import type { IpoCompany, IpoNews } from "@shared/schema";
import { KYCWarningBanner } from "@/components/KYCWarningBanner";
import { LoadingState } from "@/components/LoadingState";
import { authedFetch } from "@/lib/queryClient";

export default function IPO() {
	const { toast } = useToast();
	const [selectedIpoForApply, setSelectedIpoForApply] = useState<IpoCompany | null>(null);
	const [upiId, setUpiId] = useState("");
	const [lots, setLots] = useState(1);
	const [useCutOff, setUseCutOff] = useState(true);
	const [bidPrice, setBidPrice] = useState<number | "">("");
	const [consentChecked, setConsentChecked] = useState(false);
	const [isApplying, setIsApplying] = useState(false);
	const [applySuccessData, setApplySuccessData] = useState<any | null>(null);

	const { data: rawUpcoming, isLoading: upcomingLoading } = useQuery({
		queryKey: ["/api/ipos?status=upcoming"],
	});
	const upcomingIpos = Array.isArray(rawUpcoming) ? rawUpcoming : [];

	const { data: rawOngoing, isLoading: ongoingLoading } = useQuery({
		queryKey: ["/api/ipos?status=ongoing"],
	});
	const ongoingIpos = Array.isArray(rawOngoing) ? rawOngoing : [];

	const { data: rawListed, isLoading: listedLoading } = useQuery({
		queryKey: ["/api/ipos?status=listed"],
	});
	const listedIpos = Array.isArray(rawListed) ? rawListed : [];

	const { data: rawSme, isLoading: smeLoading } = useQuery({
		queryKey: ["/api/ipos?status=sme"],
	});
	const smeIpos = Array.isArray(rawSme) && rawSme.length > 0
		? rawSme
		: ongoingIpos.filter((ipo) => ipo.ipoType === "sme" || ipo.issueType?.includes("SME"));

	const { data: rawIpoNews, isLoading: newsLoading } = useQuery({
		queryKey: ["/api/ipo-news"],
	});
	const ipoNews: IpoNews[] = Array.isArray(rawIpoNews) ? rawIpoNews : [];

	const formatCurrency = (amount: number | null | undefined) => {
		if (!amount) return "Not Issued";
		return new Intl.NumberFormat("en-IN", {
			style: "currency",
			currency: "INR",
			minimumFractionDigits: 0,
			maximumFractionDigits: 2,
		}).format(amount);
	};

	const formatDate = (date: string | Date | null | undefined) => {
		if (!date) return "Not Issued";
		const dateObj = typeof date === "string" ? new Date(date) : date;
		return format(dateObj, "dd MMM yyyy");
	};

	const formatReturn = (returnPercent: number | null | undefined) => {
		if (returnPercent === null || returnPercent === undefined) return "N/A";
		const isPositive = returnPercent >= 0;
		return (
			<span className={isPositive ? "text-green-600" : "text-red-600"}>
				{isPositive ? "+" : ""}
				{returnPercent.toFixed(2)}%
			</span>
		);
	};

	const handleOpenApply = (ipo: IpoCompany) => {
		setSelectedIpoForApply(ipo);
		setLots(1);
		setUseCutOff(true);
		const defaultPrice = Number(ipo.priceBandMax || ipo.priceBandMin || 100);
		setBidPrice(defaultPrice);
		setConsentChecked(false);
		setApplySuccessData(null);
	};

	const handleApplySubmit = async () => {
		if (!selectedIpoForApply) return;
		if (!upiId?.includes("@")) {
			toast({
				title: "Invalid UPI ID",
				description: "Please enter a valid UPI ID (e.g. yourname@okhdfcbank or mobile@upi).",
				variant: "destructive",
			});
			return;
		}
		if (!consentChecked) {
			toast({
				title: "Terms Consent Required",
				description: "Please accept the ASBA authorization terms.",
				variant: "destructive",
			});
			return;
		}

		setIsApplying(true);
		try {
			const lotSize = Number((selectedIpoForApply as any)?.lotSize || 1);
			const unitQty = lotSize * lots;
			const finalPrice = useCutOff ? Number(selectedIpoForApply.priceBandMax || 100) : Number(bidPrice || 100);

			const res = await authedFetch("/api/ipo/apply", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					ipo_id: selectedIpoForApply.id,
					upi_id: upiId.trim(),
					bids: [
						{
							quantity: unitQty,
							price: finalPrice,
							cut_off: useCutOff,
						},
					],
					terms_and_conditions_consent: true,
				}),
			});

			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error?.message || "Failed to submit IPO bid");
			}

			setApplySuccessData(json.data);
			toast({
				title: "IPO Application Placed via Upstox",
				description: `UPI mandate of ₹${(unitQty * finalPrice).toLocaleString("en-IN")} initiated to ${upiId}.`,
			});
		} catch (err: any) {
			toast({
				title: "Application Failed",
				description: err.message || "Could not process order through Upstox",
				variant: "destructive",
			});
		} finally {
			setIsApplying(false);
		}
	};

	const renderIpoCard = (ipo: IpoCompany, showPerformance = false) => (
		<Card
			key={ipo.id}
			className="hover:shadow-md transition-shadow"
			data-testid={`ipo-card-${ipo.id}`}
		>
			<CardHeader>
				<div className="flex justify-between items-start">
					<div className="flex items-start space-x-3">
						{ipo.logoUrl && (
							<img
								src={ipo.logoUrl}
								alt={ipo.companyName}
								className="w-12 h-12 rounded-lg object-cover"
								data-testid="ipo-logo"
							/>
						)}
						<div>
							<CardTitle className="text-lg" data-testid="ipo-company-name">
								{ipo.companyName}
							</CardTitle>
							<p
								className="text-sm text-muted-foreground"
								data-testid="ipo-sector"
							>
								{ipo.sector}
							</p>
						</div>
					</div>
					<div className="flex items-center gap-1.5">
						{(ipo.ipoType === "sme" || ipo.issueType?.includes("SME")) && (
							<Badge
								variant="outline"
								className="text-purple-700 bg-purple-50 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800 text-xs font-semibold"
								data-testid="ipo-sme-badge"
							>
								SME
							</Badge>
						)}
						<Badge
							variant={
								ipo.status === "ongoing"
									? "default"
									: ipo.status === "listed"
										? "secondary"
										: "outline"
							}
							data-testid="ipo-status-badge"
						>
							{ipo.status === "upcoming"
								? "Upcoming"
								: ipo.status === "ongoing"
									? "Live"
									: "Listed"}
						</Badge>
					</div>
				</div>
			</CardHeader>
			<CardContent className="space-y-4">
				<div className="grid grid-cols-2 gap-4 text-sm">
					<div>
						<p className="text-muted-foreground">Price Band</p>
						<p className="font-semibold" data-testid="ipo-price-band">
							{ipo.priceBandMin && ipo.priceBandMax
								? `${formatCurrency(Number(ipo.priceBandMin))} - ${formatCurrency(Number(ipo.priceBandMax))}`
								: "Not Issued"}
						</p>
					</div>
					<div>
						<p className="text-muted-foreground">Issue Size</p>
						<p className="font-semibold" data-testid="ipo-issue-size">
							{ipo.issueSize
								? `₹${Number(ipo.issueSize).toLocaleString()} Cr`
								: "Not Issued"}
						</p>
					</div>
					<div>
						<p className="text-muted-foreground">
							{showPerformance ? "Listing Date" : "Open Date"}
						</p>
						<p className="font-semibold" data-testid="ipo-open-date">
							{showPerformance
								? formatDate(ipo.listingDate)
								: formatDate(ipo.openDate)}
						</p>
					</div>
					<div>
						<p className="text-muted-foreground">
							{showPerformance ? "Issue Type" : "Close Date"}
						</p>
						<p className="font-semibold" data-testid="ipo-close-date">
							{showPerformance
								? ipo.issueType || "Book Built"
								: formatDate(ipo.closeDate)}
						</p>
					</div>
					{showPerformance && (
						<>
							<div>
								<p className="text-muted-foreground">Listing Gain</p>
								<p className="font-semibold" data-testid="ipo-listing-gain">
									{formatReturn(Number(ipo.listingGainPercent))}
								</p>
							</div>
							<div>
								<p className="text-muted-foreground">Current Return</p>
								<p className="font-semibold" data-testid="ipo-current-return">
									{formatReturn(Number(ipo.currentReturnPercent))}
								</p>
							</div>
						</>
					)}
				</div>
				<div className="flex gap-2">
					{ipo.rhpUrl && (
						<Button
							variant="outline"
							size="sm"
							className="flex-1"
							asChild
							data-testid="ipo-rhp-link"
						>
							<a href={ipo.rhpUrl} target="_blank" rel="noopener noreferrer">
								<FileText className="h-4 w-4 mr-2" />
								RHP
								<ExternalLink className="h-3 w-3 ml-1" />
							</a>
						</Button>
					)}
					{ipo.drhpUrl && (
						<Button
							variant="outline"
							size="sm"
							className="flex-1"
							asChild
							data-testid="ipo-drhp-link"
						>
							<a href={ipo.drhpUrl} target="_blank" rel="noopener noreferrer">
								<FileText className="h-4 w-4 mr-2" />
								DRHP
								<ExternalLink className="h-3 w-3 ml-1" />
							</a>
						</Button>
					)}
					{ipo.status === "upcoming" && (
						<Button
							size="sm"
							className="flex-1 bg-finance-blue hover:bg-blue-700"
							data-testid="ipo-set-reminder"
						>
							<Bell className="h-4 w-4 mr-2" />
							Set Reminder
						</Button>
					)}
					{ipo.status === "ongoing" && (
						<Button
							size="sm"
							className="flex-1 bg-green-600 hover:bg-green-700 text-white font-medium"
							data-testid="ipo-apply"
							onClick={() => handleOpenApply(ipo)}
						>
							Apply Now (Upstox)
						</Button>
					)}
				</div>
			</CardContent>
		</Card>
	);

	return (
		<div className="space-y-8" data-testid="ipo-page">
			<div className="space-y-6">
				{/* KYC Warning */}
				<KYCWarningBanner />

				{/* Pre-IPO Runway Discovery Bridge */}
				<div
					className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-gradient-to-r from-blue-50/70 via-indigo-50/40 to-background dark:from-blue-950/20 dark:via-indigo-950/10 dark:to-background"
					data-testid="pre-ipo-runway-bridge"
				>
					<div className="flex items-center gap-3">
						<div className="p-2 rounded-lg bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400">
							<TrendingUp className="h-5 w-5" />
						</div>
						<div>
							<h4 className="text-sm font-semibold text-foreground">
								Looking to invest early before public bidding opens?
							</h4>
							<p className="text-xs text-muted-foreground">
								Discover high-growth private equity companies in the Pre-IPO Runway (Reliance Jio, Tata Play, Boat Lifestyle, Zepto & more).
							</p>
						</div>
					</div>
					<Link href="/pre-ipo">
						<Button
							size="sm"
							variant="outline"
							className="text-blue-600 border-blue-300 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-400 dark:hover:bg-blue-950/50 shrink-0 cursor-pointer"
						>
							Explore Pre-IPO Runway
							<ArrowRight className="h-3.5 w-3.5 ml-1.5" />
						</Button>
					</Link>
				</div>

				<Tabs defaultValue="upcoming" className="space-y-8">
					<ScrollableTabsList className="grid w-full grid-cols-5">
						<TabsTrigger value="upcoming" data-testid="tab-upcoming">
							Upcoming IPOs
						</TabsTrigger>
						<TabsTrigger value="ongoing" data-testid="tab-ongoing">
							Ongoing
						</TabsTrigger>
						<TabsTrigger value="listed" data-testid="tab-listed">
							Recently Listed
						</TabsTrigger>
						<TabsTrigger value="sme" data-testid="tab-sme">
							SME IPOs
						</TabsTrigger>
						<TabsTrigger value="applications" data-testid="tab-applications">
							My Applications
						</TabsTrigger>
					</ScrollableTabsList>

					<TabsContent
						value="upcoming"
						className="space-y-6"
						data-testid="upcoming-ipos"
					>
						{upcomingLoading ? (
							<LoadingState variant="card" count={6} />
						) : upcomingIpos.length > 0 ? (
							<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
								{upcomingIpos.map((ipo: IpoCompany) => renderIpoCard(ipo))}
							</div>
						) : (
							<Card className="border-dashed border-2 border-border">
								<CardContent className="flex flex-col items-center justify-center py-12">
									<Building2 className="h-12 w-12 text-muted-foreground mb-4" />
									<h3 className="text-lg font-semibold text-foreground mb-2">
										No Upcoming IPOs
									</h3>
									<p className="text-muted-foreground text-center">
										IPO data will be displayed here when available from
										authorized sources
									</p>
								</CardContent>
							</Card>
						)}
					</TabsContent>

					<TabsContent
						value="ongoing"
						className="space-y-6"
						data-testid="ongoing-ipos"
					>
						{ongoingLoading ? (
							<LoadingState variant="card" count={3} />
						) : ongoingIpos.length > 0 ? (
							<div className="space-y-6">
								<div
									className="bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-lg p-4"
									data-testid="live-ipo-notice"
								>
									<div className="flex items-center space-x-2">
										<Clock className="h-5 w-5 text-green-600" />
										<h3 className="font-semibold text-green-800 dark:text-green-200">
											Live IPO Applications
										</h3>
									</div>
									<p className="text-green-700 dark:text-green-300 text-sm mt-1">
										These IPOs are currently accepting applications. Apply
										before the closing date.
									</p>
								</div>
								<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
									{ongoingIpos.map((ipo: IpoCompany) => renderIpoCard(ipo))}
								</div>
							</div>
						) : (
							<Card className="border-dashed border-2 border-border">
								<CardContent className="flex flex-col items-center justify-center py-12">
									<Clock className="h-12 w-12 text-muted-foreground mb-4" />
									<h3 className="text-lg font-semibold text-foreground mb-2">
										No Ongoing IPOs
									</h3>
									<p className="text-muted-foreground text-center">
										Currently open IPO applications will be displayed here
									</p>
								</CardContent>
							</Card>
						)}
					</TabsContent>

					<TabsContent
						value="listed"
						className="space-y-6"
						data-testid="listed-ipos"
					>
						{listedLoading ? (
							<LoadingState variant="card" count={6} />
						) : listedIpos.length > 0 ? (
							<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
								{listedIpos.map((ipo: IpoCompany) => renderIpoCard(ipo, true))}
							</div>
						) : (
							<Card className="border-dashed border-2 border-border">
								<CardContent className="flex flex-col items-center justify-center py-12">
									<TrendingUp className="h-12 w-12 text-muted-foreground mb-4" />
									<h3 className="text-lg font-semibold text-foreground mb-2">
										No Recent Listings
									</h3>
									<p className="text-muted-foreground text-center">
										Recently listed IPO performance will be shown here
									</p>
								</CardContent>
							</Card>
						)}
					</TabsContent>

					<TabsContent value="sme" className="space-y-6" data-testid="sme-ipos">
						<div
							className="bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 rounded-lg p-4 mb-6"
							data-testid="sme-info"
						>
							<div className="flex items-center space-x-2">
								<Building2 className="h-5 w-5 text-purple-600" />
								<h3 className="font-semibold text-purple-800 dark:text-purple-200">
									SME Board IPO Platform
								</h3>
							</div>
							<p className="text-purple-700 dark:text-purple-300 text-sm mt-1">
								Emerging small and medium enterprises listed on BSE SME and NSE Emerge.
							</p>
						</div>
						{smeLoading ? (
							<LoadingState variant="card" count={4} />
						) : smeIpos.length > 0 ? (
							<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
								{smeIpos.map((ipo: IpoCompany) => renderIpoCard(ipo))}
							</div>
						) : (
							<Card className="border-dashed border-2 border-border">
								<CardContent className="flex flex-col items-center justify-center py-12">
									<Building2 className="h-12 w-12 text-muted-foreground mb-4" />
									<h3 className="text-lg font-semibold text-foreground mb-2">
										No SME IPOs Currently Open
									</h3>
									<p className="text-muted-foreground text-center">
										SME IPO listings will be displayed here when open for bidding
									</p>
								</CardContent>
							</Card>
						)}
					</TabsContent>

					<TabsContent
						value="applications"
						className="space-y-6"
						data-testid="my-applications"
					>
						<Card className="border-dashed border-2 border-border">
							<CardContent className="flex flex-col items-center justify-center py-12">
								<FileText className="h-12 w-12 text-muted-foreground mb-4" />
								<h3 className="text-lg font-semibold text-foreground mb-2">
									No Applications
								</h3>
								<p className="text-muted-foreground text-center mb-4">
									Your IPO applications and status will appear here
								</p>
								<Button variant="outline">Apply for an IPO</Button>
							</CardContent>
						</Card>
					</TabsContent>
				</Tabs>

				{/* IPO Analysis and News Section */}
				<section className="mt-12 space-y-8" data-testid="ipo-analysis-section">
					<div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
						{/* IPO Analysis */}
						<div>
							<h2 className="text-2xl font-bold text-foreground mb-6 flex items-center">
								<BookOpen className="h-6 w-6 mr-2 text-finance-blue" />
								IPO Analysis & Review
							</h2>

							{/* Active IPO Analysis Section */}
							<div className="space-y-4">
								{/* Featured Analysis Card */}
								<Card className="border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30">
									<CardHeader>
										<div className="flex items-center justify-between">
											<div className="flex items-center space-x-3">
												<div className="w-12 h-12 bg-gradient-to-r from-blue-500 to-purple-600 rounded-lg flex items-center justify-center">
													<BookOpen className="h-6 w-6 text-foreground" />
												</div>
												<div>
													<CardTitle className="text-blue-900 dark:text-blue-100">
														Amanta Healthcare IPO Analysis
													</CardTitle>
													<p className="text-blue-700 dark:text-blue-300 text-sm">
														Price Band: ₹120 - ₹126 | Issue Size: ₹126 Cr
													</p>
												</div>
											</div>
											<Badge className="bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-200">
												Recommended
											</Badge>
										</div>
									</CardHeader>
									<CardContent className="space-y-4">
										<div className="grid grid-cols-1 md:grid-cols-3 gap-4">
											<div className="bg-card p-4 rounded-lg">
												<h4 className="font-semibold text-foreground mb-2">
													Financial Metrics
												</h4>
												<div className="space-y-2 text-sm">
													<div className="flex justify-between">
														<span>Revenue Growth:</span>
														<span className="font-medium text-green-600">
															+28.5%
														</span>
													</div>
													<div className="flex justify-between">
														<span>Net Margin:</span>
														<span className="font-medium">12.3%</span>
													</div>
													<div className="flex justify-between">
														<span>ROE:</span>
														<span className="font-medium">18.2%</span>
													</div>
													<div className="flex justify-between">
														<span>Debt/Equity:</span>
														<span className="font-medium text-green-600">
															0.45
														</span>
													</div>
												</div>
											</div>

											<div className="bg-card p-4 rounded-lg">
												<h4 className="font-semibold text-foreground mb-2">
													SWOT Analysis
												</h4>
												<div className="space-y-2 text-sm">
													<div>
														<span className="font-medium text-green-600">
															Strengths:
														</span>
														<p className="text-muted-foreground">
															Strong market position, experienced management
														</p>
													</div>
													<div>
														<span className="font-medium text-orange-600">
															Weaknesses:
														</span>
														<p className="text-muted-foreground">
															High customer concentration
														</p>
													</div>
													<div>
														<span className="font-medium text-blue-600">
															Opportunities:
														</span>
														<p className="text-muted-foreground">
															Expanding healthcare market
														</p>
													</div>
													<div>
														<span className="font-medium text-red-600">
															Threats:
														</span>
														<p className="text-muted-foreground">
															Regulatory changes
														</p>
													</div>
												</div>
											</div>

											<div className="bg-card p-4 rounded-lg">
												<h4 className="font-semibold text-foreground mb-2">
													Investment Recommendation
												</h4>
												<div className="space-y-2">
													<div className="flex items-center space-x-2">
														<div className="w-3 h-3 bg-green-500 rounded-full" />
														<span className="text-sm font-medium text-green-700 dark:text-green-300">
															SUBSCRIBE
														</span>
													</div>
													<p className="text-sm text-muted-foreground">
														Strong fundamentals with good growth prospects.
														Recommended for long-term investors.
													</p>
													<div className="text-xs text-muted-foreground">
														Target Price: ₹145-160 (1 Year)
													</div>
												</div>
											</div>
										</div>

										<div className="flex gap-3">
											<Button
												size="sm"
												className="bg-finance-blue hover:bg-blue-700"
												data-testid="download-analysis"
											>
												<FileText className="h-4 w-4 mr-2" />
												Download Full Report
											</Button>
											<Button
												variant="outline"
												size="sm"
												data-testid="compare-ipos"
											>
												Compare IPOs
											</Button>
											<Button
												variant="outline"
												size="sm"
												data-testid="set-price-alert"
											>
												<Bell className="h-4 w-4 mr-2" />
												Set Price Alert
											</Button>
										</div>
									</CardContent>
								</Card>

								{/* Quick Analysis Cards for Other IPOs */}
								<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
									<Card className="hover:shadow-md transition-shadow">
										<CardContent className="p-4">
											<div className="flex items-start space-x-3 mb-3">
												<img
													src="https://d3po6s2ufk88fh.cloudfront.net/200x200/Ticker/7d481e6012094c8aaac82f289cced11f.jpg"
													alt="Anlon Healthcare"
													className="w-10 h-10 rounded-lg object-cover"
												/>
												<div className="flex-1">
													<h4 className="font-semibold text-foreground">
														Anlon Healthcare
													</h4>
													<p className="text-sm text-muted-foreground">
														₹86 - ₹91 | ₹121 Cr
													</p>
												</div>
												<Badge
													variant="outline"
													className="text-orange-600 border-orange-300 dark:border-orange-700"
												>
													Neutral
												</Badge>
											</div>
											<div className="grid grid-cols-2 gap-3 text-xs">
												<div className="bg-muted p-2 rounded">
													<span className="text-muted-foreground">
														Revenue Growth:
													</span>
													<div className="font-medium">+15.2%</div>
												</div>
												<div className="bg-muted p-2 rounded">
													<span className="text-muted-foreground">
														Net Margin:
													</span>
													<div className="font-medium">8.7%</div>
												</div>
											</div>
											<Button
												variant="outline"
												size="sm"
												className="w-full mt-3"
												data-testid="view-anlon-analysis"
											>
												View Analysis
											</Button>
										</CardContent>
									</Card>

									<Card className="hover:shadow-md transition-shadow">
										<CardContent className="p-4">
											<div className="flex items-start space-x-3 mb-3">
												<img
													src="https://d3po6s2ufk88fh.cloudfront.net/200x200/Ticker/0f21710ba02e408ab6d40be0f5515d9e.jpg"
													alt="Fractal Analytics"
													className="w-10 h-10 rounded-lg object-cover"
												/>
												<div className="flex-1">
													<h4 className="font-semibold text-foreground">
														Fractal Analytics
													</h4>
													<p className="text-sm text-muted-foreground">
														Price TBA | ₹4,900 Cr
													</p>
												</div>
												<Badge className="bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-200">
													Subscribe
												</Badge>
											</div>
											<div className="grid grid-cols-2 gap-3 text-xs">
												<div className="bg-muted p-2 rounded">
													<span className="text-muted-foreground">
														AI/Analytics:
													</span>
													<div className="font-medium">High Growth</div>
												</div>
												<div className="bg-muted p-2 rounded">
													<span className="text-muted-foreground">
														Market Leader:
													</span>
													<div className="font-medium">Yes</div>
												</div>
											</div>
											<Button
												variant="outline"
												size="sm"
												className="w-full mt-3"
												data-testid="view-fractal-analysis"
											>
												View Analysis
											</Button>
										</CardContent>
									</Card>
								</div>

								{/* Analysis Tools */}
								<Card>
									<CardContent className="p-4">
										<h4 className="font-semibold text-foreground mb-3">
											IPO Analysis Tools
										</h4>
										<div className="flex flex-wrap gap-2">
											<Button
												variant="outline"
												size="sm"
												data-testid="valuation-calculator"
											>
												<Target className="h-4 w-4 mr-2" />
												Valuation Calculator
											</Button>
											<Button
												variant="outline"
												size="sm"
												data-testid="peer-comparison"
											>
												<BarChart3 className="h-4 w-4 mr-2" />
												Peer Comparison
											</Button>
											<Button
												variant="outline"
												size="sm"
												data-testid="risk-analyzer"
											>
												<AlertTriangle className="h-4 w-4 mr-2" />
												Risk Analyzer
											</Button>
											<Button
												variant="outline"
												size="sm"
												data-testid="subscription-tracker"
											>
												<TrendingUp className="h-4 w-4 mr-2" />
												Subscription Tracker
											</Button>
										</div>
									</CardContent>
								</Card>
							</div>
						</div>

						{/* IPO News */}
						<div>
							<h2 className="text-2xl font-bold text-foreground mb-6 flex items-center">
								<Newspaper className="h-6 w-6 mr-2 text-finance-blue" />
								Latest IPO News
							</h2>
							<div className="space-y-3">
								{newsLoading ? (
									<LoadingState variant="list" count={4} />
								) : ipoNews.length > 0 ? (
									ipoNews.slice(0, 5).map((news: IpoNews) => (
										<Card
											key={news.id}
											className="hover:shadow-sm transition-shadow"
											data-testid={`news-${news.id}`}
										>
											<CardContent className="p-4">
												<h4 className="font-medium text-foreground mb-1 line-clamp-2">
													{news.title}
												</h4>
												<p className="text-xs text-muted-foreground">
													{formatDate(news.publishedAt)}
												</p>
											</CardContent>
										</Card>
									))
								) : (
									<Card className="border-dashed border-2 border-border">
										<CardContent className="text-center py-8">
											<Newspaper className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
											<p className="text-muted-foreground text-sm">
												IPO news will appear here
											</p>
										</CardContent>
									</Card>
								)}
							</div>
						</div>
					</div>
				</section>

				{/* Demat Account CTA Section */}
				<section className="mt-12" data-testid="demat-cta-section">
					<Card className="bg-gradient-to-r from-green-50 dark:from-green-950/30 to-blue-50 dark:to-blue-950/30 border-green-200 dark:border-green-800">
						<CardContent className="p-8 text-center">
							<div className="max-w-2xl mx-auto">
								<h2 className="text-2xl font-bold text-foreground mb-4">
									Ready to Apply for IPOs?
								</h2>
								<p className="text-muted-foreground mb-6">
									Open your Demat account now to apply for your favorite IPOs.
									Get access to detailed analysis, application tracking, and
									expert recommendations.
								</p>
								<div className="flex flex-col sm:flex-row gap-4 justify-center">
									<Button
										size="lg"
										className="bg-green-600 hover:bg-green-700"
										data-testid="open-demat-account"
									>
										<IndianRupee className="h-5 w-5 mr-2" />
										Open Demat Account
									</Button>
									<Button
										variant="outline"
										size="lg"
										data-testid="learn-about-ipos"
									>
										<BookOpen className="h-5 w-5 mr-2" />
										Learn About IPOs
									</Button>
								</div>
							</div>
						</CardContent>
					</Card>
				</section>

				{/* How to Apply Section */}
				<section className="mt-12" data-testid="ipo-info-section">
					<h2 className="text-2xl font-bold text-foreground mb-6">
						How to Apply for IPOs
					</h2>
					<div className="grid grid-cols-1 md:grid-cols-3 gap-6">
						<Card>
							<CardContent className="p-6">
								<div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/30 rounded-lg flex items-center justify-center mb-4">
									<Calendar className="h-6 w-6 text-finance-blue" />
								</div>
								<h3 className="font-bold text-foreground mb-2">
									Check IPO Calendar
								</h3>
								<p className="text-muted-foreground text-sm">
									Stay updated with upcoming IPO dates and subscription periods
								</p>
							</CardContent>
						</Card>

						<Card>
							<CardContent className="p-6">
								<div className="w-12 h-12 bg-green-100 dark:bg-green-900/30 rounded-lg flex items-center justify-center mb-4">
									<IndianRupee className="h-6 w-6 text-finance-green" />
								</div>
								<h3 className="font-bold text-foreground mb-2">Apply Online</h3>
								<p className="text-muted-foreground text-sm">
									Quick and easy online application process with instant
									confirmation
								</p>
							</CardContent>
						</Card>

						<Card>
							<CardContent className="p-6">
								<div className="w-12 h-12 bg-purple-100 dark:bg-purple-900/30 rounded-lg flex items-center justify-center mb-4">
									<TrendingUp className="h-6 w-6 text-purple-600" />
								</div>
								<h3 className="font-bold text-foreground mb-2">Track Status</h3>
								<p className="text-muted-foreground text-sm">
									Monitor your application status and allotment details
								</p>
							</CardContent>
						</Card>
					</div>
				</section>
			</div>

			{/* Upstox UPI ASBA IPO Application Dialog */}
			<Dialog
				open={!!selectedIpoForApply}
				onOpenChange={(open) => {
					if (!open) {
						setSelectedIpoForApply(null);
						setApplySuccessData(null);
					}
				}}
			>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<div className="flex items-center gap-2 mb-1">
							<Badge variant="outline" className="text-xs bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200">
								<ShieldCheck className="w-3 h-3 mr-1" /> Upstox ASBA Execution
							</Badge>
							<Badge variant="secondary" className="text-xs">
								SEBI Regulated
							</Badge>
						</div>
						<DialogTitle className="text-lg font-bold">
							{applySuccessData ? "Application Submitted" : `Apply for ${selectedIpoForApply?.companyName}`}
						</DialogTitle>
						<DialogDescription className="text-xs text-muted-foreground">
							{applySuccessData
								? "Your IPO application has been placed through Upstox exchange routing."
								: `Bid via UPI ASBA. Price Band: ₹${selectedIpoForApply?.priceBandMin || 0} - ₹${selectedIpoForApply?.priceBandMax || 0}`}
						</DialogDescription>
					</DialogHeader>

					{applySuccessData ? (
						<div className="space-y-4 py-2">
							<div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl border border-emerald-200 dark:border-emerald-800 text-center">
								<CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto mb-2" />
								<h4 className="font-bold text-emerald-900 dark:text-emerald-100 text-base">
									Bid Registered with Exchange
								</h4>
								<p className="text-xs text-emerald-800 dark:text-emerald-300 mt-1">
									Application No: <span className="font-mono font-bold">{applySuccessData.application_number}</span>
								</p>
							</div>

							<div className="space-y-2 text-xs bg-slate-50 dark:bg-slate-900/50 p-3 rounded-lg border">
								<div className="flex justify-between">
									<span className="text-muted-foreground">Mandate Status:</span>
									<span className="font-semibold text-amber-600 dark:text-amber-400">UPI Mandate Pending</span>
								</div>
								<div className="flex justify-between">
									<span className="text-muted-foreground">UPI ID Sent:</span>
									<span className="font-mono font-medium">{upiId}</span>
								</div>
								<div className="flex justify-between">
									<span className="text-muted-foreground">Execution Provider:</span>
									<span className="font-medium text-blue-600">Upstox Developer API v2</span>
								</div>
							</div>

							<p className="text-xs text-muted-foreground text-center">
								⚠️ Open your UPI app (Google Pay, PhonePe, BHIM) and authorize the mandate request within 24 hours to block ASBA funds.
							</p>

							<DialogFooter className="mt-4">
								<Button
									className="w-full bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
									onClick={() => setSelectedIpoForApply(null)}
								>
									Done
								</Button>
							</DialogFooter>
						</div>
					) : (
						<div className="space-y-4 py-2">
							{/* Issue Metrics */}
							<div className="grid grid-cols-2 gap-2 p-3 bg-slate-50 dark:bg-slate-900/60 rounded-lg border text-xs">
								<div>
									<span className="text-muted-foreground">Lot Size:</span>
									<span className="font-bold ml-1">{Number((selectedIpoForApply as any)?.lotSize || 1)} Shares</span>
								</div>
								<div>
									<span className="text-muted-foreground">Cut-off Price:</span>
									<span className="font-bold ml-1 text-emerald-600">₹{selectedIpoForApply?.priceBandMax || "TBD"}</span>
								</div>
							</div>

							{/* Lots input */}
							<div className="space-y-1.5">
								<div className="flex justify-between items-center">
									<Label className="text-xs font-semibold">Number of Lots</Label>
									<span className="text-[11px] text-muted-foreground">
										Total: {Number((selectedIpoForApply as any)?.lotSize || 1) * lots} shares
									</span>
								</div>
								<div className="flex items-center gap-2">
									<Button
										type="button"
										variant="outline"
										size="sm"
										className="h-8 w-8 p-0"
										onClick={() => setLots((prev) => Math.max(1, prev - 1))}
										disabled={lots <= 1}
									>
										-
									</Button>
									<Input
										type="number"
										min="1"
										max="13"
										value={lots}
										onChange={(e) => setLots(Math.max(1, Math.min(13, Number(e.target.value) || 1)))}
										className="h-8 text-center text-xs font-semibold"
									/>
									<Button
										type="button"
										variant="outline"
										size="sm"
										className="h-8 w-8 p-0"
										onClick={() => setLots((prev) => Math.min(13, prev + 1))}
										disabled={lots >= 13}
									>
										+
									</Button>
								</div>
							</div>

							{/* Cut-off selection */}
							<div className="flex items-center justify-between p-2.5 rounded-lg border bg-slate-50/50 dark:bg-slate-900/30">
								<div className="space-y-0.5">
									<Label className="text-xs font-semibold">Bid at Cut-Off Price</Label>
									<p className="text-[11px] text-muted-foreground">
										Recommended for retail to maximize allotment chance
									</p>
								</div>
								<Checkbox
									checked={useCutOff}
									onCheckedChange={(checked) => setUseCutOff(Boolean(checked))}
								/>
							</div>

							{!useCutOff && (
								<div className="space-y-1.5">
									<Label className="text-xs font-semibold">Custom Bid Price (₹)</Label>
									<Input
										type="number"
										min={selectedIpoForApply?.priceBandMin || 0}
										max={selectedIpoForApply?.priceBandMax || 99999}
										value={bidPrice}
										onChange={(e) => setBidPrice(e.target.value === "" ? "" : Number(e.target.value))}
										placeholder={`Between ₹${selectedIpoForApply?.priceBandMin} and ₹${selectedIpoForApply?.priceBandMax}`}
										className="h-8 text-xs font-semibold"
									/>
								</div>
							)}

							{/* UPI ID input */}
							<div className="space-y-1.5">
								<Label className="text-xs font-semibold">UPI ID for ASBA Block</Label>
								<Input
									type="text"
									placeholder="e.g. yourname@okhdfcbank or mobile@upi"
									value={upiId}
									onChange={(e) => setUpiId(e.target.value)}
									className="h-8 text-xs font-mono"
								/>
								<div className="flex flex-wrap gap-1 mt-1">
									{["@okhdfcbank", "@okaxis", "@oksbi", "@ybl", "@upi"].map((handle) => (
										<Button
											key={handle}
											type="button"
											variant="ghost"
											size="sm"
											className="h-5 px-1.5 text-[10px] bg-slate-100 dark:bg-slate-800 text-muted-foreground hover:text-foreground"
											onClick={() => {
												const base = upiId.includes("@") ? upiId.split("@")[0] : upiId;
												setUpiId(base + handle);
											}}
										>
											{handle}
										</Button>
									))}
								</div>
							</div>

							{/* Total Calculation */}
							<div className="p-3 bg-blue-50/80 dark:bg-blue-950/40 rounded-xl border border-blue-200 dark:border-blue-800 flex justify-between items-center">
								<div>
									<span className="text-xs text-muted-foreground">Total ASBA Block Amount</span>
									<p className="text-base font-extrabold text-blue-900 dark:text-blue-100">
										₹{((Number((selectedIpoForApply as any)?.lotSize || 1) * lots) * (useCutOff ? Number(selectedIpoForApply?.priceBandMax || 100) : (Number(bidPrice) || 100))).toLocaleString("en-IN")}
									</p>
								</div>
								<Badge className="bg-blue-600 text-white font-medium text-[11px]">
									No Debits Until Allotment
								</Badge>
							</div>

							{/* ASBA Consent Checkbox */}
							<div className="flex items-start gap-2 pt-1">
								<Checkbox
									id="asba-consent"
									checked={consentChecked}
									onCheckedChange={(c) => setConsentChecked(Boolean(c))}
									className="mt-0.5"
								/>
								<Label htmlFor="asba-consent" className="text-[11px] leading-tight text-muted-foreground font-normal">
									I hereby authorize my bank to block funds for this application under SEBI UPI ASBA norms. Funds remain in my bank account and earn interest until allotment.
								</Label>
							</div>

							<DialogFooter className="pt-2">
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={() => setSelectedIpoForApply(null)}
									disabled={isApplying}
								>
									Cancel
								</Button>
								<Button
									type="button"
									size="sm"
									className="bg-green-600 hover:bg-green-700 text-white font-semibold gap-1.5"
									onClick={handleApplySubmit}
									disabled={isApplying || !upiId || !consentChecked}
								>
									{isApplying ? (
										<>
											<Loader2 className="w-3.5 h-3.5 animate-spin" />
											Submitting to Upstox...
										</>
									) : (
										"Confirm & Submit Bid"
									)}
								</Button>
							</DialogFooter>
						</div>
					)}
				</DialogContent>
			</Dialog>
		</div>
	);
}
