import { useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
	Users,
	FileText,
	Scale,
	Globe,
	Calculator,
	Building2,
	Shield as LucideShield,
	Star,
	CheckCircle,
	Phone,
	MessageSquare,
	Award,
	ChevronRight,
	Briefcase,
	Receipt,
	RefreshCw,
} from "lucide-react";

interface CAService {
	id: string;
	name: string;
	description: string;
	price: string;
	duration: string;
	features: string[];
	icon: typeof Users;
	badge?: string;
	route: string;
}

interface DirectoryCA {
	id: string;
	name: string;
	firmName: string | null;
	membershipType: string;
	specializations: string[];
	city: string;
	state: string;
	experienceYears: number;
	rating: number;
	totalRatings: number;
	completedCases: number;
	responseTime: string;
	availability: string;
}

interface DirectoryResponse {
	success: boolean;
	data: {
		cas: DirectoryCA[];
		stats: {
			totalVerifiedCAs: number;
			totalReturnsFiled: number;
			avgRating: number | null;
		};
	};
}

const CA_SERVICES: CAService[] = [
	{
		id: "tax-law-hub",
		name: "Direct Tax & CS Law Hub",
		description: "Statute library, 3CD audit scanner & Rule 11UA valuation",
		price: "Pro Access",
		duration: "Instant",
		features: [
			"Bare Act & Rules",
			"Form 3CD Scanner",
			"Rule 11UA Valuation",
			"FASP-AI Defense",
		],
		icon: Scale,
		badge: "CA & CS Hub",
		route: "/tax/law-hub",
	},
	{
		id: "itr-filing",
		name: "ITR Filing",
		description: "Expert CA-assisted income tax return filing",
		price: "₹1,999",
		duration: "3-5 days",
		features: [
			"Dedicated CA",
			"Max deductions",
			"Post-filing support",
			"E-verification",
		],
		icon: FileText,
		badge: "Popular",
		route: "/tax/itr",
	},
	{
		id: "capital-gains",
		name: "Capital Gains Tax",
		description: "Complex capital gains computation & filing",
		price: "₹3,499",
		duration: "5-7 days",
		features: [
			"Stock gains",
			"Property gains",
			"Crypto taxation",
			"Carry forward losses",
		],
		icon: Receipt,
		route: "/tax/itr",
	},
	{
		id: "nri-tax",
		name: "NRI Taxation",
		description: "Comprehensive tax services for NRIs",
		price: "₹4,999",
		duration: "7-10 days",
		features: [
			"DTAA benefits",
			"FEMA compliance",
			"Foreign income",
			"TRC processing",
		],
		icon: Globe,
		badge: "Specialist",
		route: "/tax/itr",
	},
	{
		id: "tax-notices",
		name: "Notice Handling",
		description: "Expert response to income tax notices",
		price: "₹2,999",
		duration: "Varies",
		features: [
			"Notice analysis",
			"Draft response",
			"Representation",
			"Appeal support",
		],
		icon: Scale,
		route: "/tax/notices",
	},
	{
		id: "form15",
		name: "Form 15CA/15CB",
		description: "International remittance compliance",
		price: "₹3,499",
		duration: "2-3 days",
		features: [
			"Rule 37BB check",
			"CA certification",
			"Digital signing",
			"RBI compliance",
		],
		icon: LucideShield,
		badge: "CA Certified",
		route: "/tax/15ca-cb",
	},
	{
		id: "business-tax",
		name: "Business Taxation",
		description: "Tax filing for businesses & professionals",
		price: "₹5,999",
		duration: "7-10 days",
		features: [
			"GST integration",
			"TDS compliance",
			"Audit support",
			"Balance sheet",
		],
		icon: Briefcase,
		route: "/tax/itr",
	},
	{
		id: "tax-planning",
		name: "Tax Planning",
		description: "Strategic tax planning & optimization",
		price: "₹1,499",
		duration: "Consultation",
		features: [
			"80C optimization",
			"HRA/LTA",
			"Investment advice",
			"Structure review",
		],
		icon: Calculator,
		route: "/tax/itr",
	},
	{
		id: "company-tax",
		name: "Company Tax",
		description: "Corporate tax compliance & filing",
		price: "₹14,999",
		duration: "15-20 days",
		features: [
			"ITR-6 filing",
			"MAT calculation",
			"Transfer pricing",
			"Audit compliance",
		],
		icon: Building2,
		route: "/tax/itr",
	},
];

export default function TaxCADeskPage() {
	const [, navigate] = useLocation();
	const [selectedService, setSelectedService] = useState<string | null>(null);

	const { data: directoryRes, isLoading: directoryLoading } =
		useQuery<DirectoryResponse>({
			queryKey: ["/api/ca/directory"],
		});

	const expertCAs = directoryRes?.data?.cas || [];
	const stats = directoryRes?.data?.stats;

	return (
		<div className="container mx-auto p-6 space-y-6">
			{/* Page Header */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
				<div>
					<h1 className="text-3xl font-bold flex items-center gap-3">
						<Users className="h-8 w-8 text-purple-500" />
						CA Desk
					</h1>
					<p className="text-muted-foreground">
						Get expert assistance from ICAI-verified Chartered Accountants
					</p>
				</div>
				<Button
					variant="outline"
					className="gap-2"
					data-testid="button-contact-support"
					onClick={() => navigate("/support")}
				>
					<Phone className="h-4 w-4" /> Contact Support
				</Button>
			</div>

			{/* Hero Banner */}
			<Card className="bg-gradient-to-r from-purple-600 to-indigo-600 text-white border-0">
				<CardContent className="py-8">
					<div className="flex items-center justify-between">
						<div className="space-y-4">
							<h2 className="text-2xl font-bold">Expert Tax Assistance</h2>
							<p className="text-purple-100 max-w-lg">
								Our network of ICAI-verified Chartered Accountants helps with
								everything from salaried ITR filing to complex notices and
								cross-border Form 15CB certifications.
							</p>
							<div className="flex flex-wrap items-center gap-6 text-sm">
								<div className="flex items-center gap-2">
									<Award className="h-5 w-5" />
									<span>
										{stats
											? `${stats.totalVerifiedCAs} Verified CA${stats.totalVerifiedCAs === 1 ? "" : "s"}`
											: "ICAI-Verified Network"}
									</span>
								</div>
								<div className="flex items-center gap-2">
									<CheckCircle className="h-5 w-5" />
									<span>
										{stats && stats.totalReturnsFiled > 0
											? `${stats.totalReturnsFiled.toLocaleString("en-IN")} Returns Completed`
											: "End-to-End Audit Trail"}
									</span>
								</div>
								<div className="flex items-center gap-2">
									<Star className="h-5 w-5 text-yellow-300" />
									<span>
										{stats?.avgRating
											? `${stats.avgRating.toFixed(1)} Avg Rating`
											: "DPDP Consent Protected"}
									</span>
								</div>
							</div>
						</div>
						<div className="hidden md:block">
							<div className="p-6 bg-white/10 rounded-2xl backdrop-blur">
								<Users className="h-24 w-24 text-white/80" />
							</div>
						</div>
					</div>
				</CardContent>
			</Card>

			{/* Services Grid */}
			<div>
				<h2 className="text-xl font-semibold mb-4">Our Services</h2>
				<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
					{CA_SERVICES.map((service) => {
						const Icon = service.icon;
						return (
							<Card
								key={service.id}
								className={`cursor-pointer hover:shadow-lg transition-all border-2 ${selectedService === service.id ? "border-purple-500" : "hover:border-purple-300 dark:border-purple-700"}`}
								onClick={() => setSelectedService(service.id)}
								data-testid={`service-${service.id}`}
							>
								<CardHeader className="pb-2">
									<div className="flex items-start justify-between">
										<div className="p-2 bg-purple-100 dark:bg-purple-900 rounded-lg">
											<Icon className="h-6 w-6 text-purple-600" />
										</div>
										{service.badge && (
											<Badge className="bg-purple-600 text-white">
												{service.badge}
											</Badge>
										)}
									</div>
									<CardTitle className="text-lg mt-2">{service.name}</CardTitle>
									<CardDescription className="text-sm">
										{service.description}
									</CardDescription>
								</CardHeader>
								<CardContent className="space-y-3">
									<ul className="space-y-1">
										{service.features.slice(0, 3).map((feature, idx) => (
											<li
												key={idx}
												className="text-xs flex items-center gap-1 text-muted-foreground"
											>
												<CheckCircle className="h-3 w-3 text-green-500" />{" "}
												{feature}
											</li>
										))}
									</ul>
									<div className="flex items-center justify-between pt-2 border-t">
										<div>
											<p className="text-lg font-bold text-purple-600">
												{service.price}
											</p>
											<p className="text-xs text-muted-foreground">
												{service.duration}
											</p>
										</div>
										<Button
											size="sm"
											onClick={(e) => {
												e.stopPropagation();
												navigate(service.route);
											}}
											data-testid={`button-get-${service.id}`}
										>
											Get Started
										</Button>
									</div>
								</CardContent>
							</Card>
						);
					})}
				</div>
			</div>

			{/* Live ICAI-Verified CAs */}
			<Card data-testid="card-featured-cas">
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<Award className="h-5 w-5 text-yellow-500" />
						Verified Chartered Accountants
					</CardTitle>
					<CardDescription>
						Live directory of active, ICAI-verified CA partners on FintekPro
					</CardDescription>
				</CardHeader>
				<CardContent>
					{directoryLoading ? (
						<div className="flex justify-center py-10 text-muted-foreground">
							<RefreshCw className="h-5 w-5 animate-spin mr-2" />
							<span className="text-sm">Loading verified CA directory...</span>
						</div>
					) : expertCAs.length === 0 ? (
						<div className="text-center py-10 space-y-3 border rounded-lg bg-muted/20">
							<Users className="h-10 w-10 mx-auto text-muted-foreground" />
							<h4 className="font-semibold">
								Verified ICAI Chartered Accountants Onboarding
							</h4>
							<p className="text-sm text-muted-foreground max-w-md mx-auto">
								Start an ITR filing or consultation request and our desk will
								match you with a verified specialist.
							</p>
							<div className="flex justify-center gap-3 pt-1">
								<Button
									size="sm"
									onClick={() => navigate("/itr-tax-services")}
								>
									Request Matched CA
								</Button>
								<Button
									size="sm"
									variant="outline"
									onClick={() => navigate("/ca-registration")}
								>
									Join as CA Partner
								</Button>
							</div>
						</div>
					) : (
						<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
							{expertCAs.map((ca) => (
								<div
									key={ca.id}
									className="p-4 border rounded-lg text-center hover:shadow-md transition-shadow"
									data-testid={`ca-${ca.id}`}
								>
									<div className="w-16 h-16 mx-auto bg-purple-100 dark:bg-purple-900 rounded-full flex items-center justify-center mb-3">
										<Users className="h-8 w-8 text-purple-600" />
									</div>
									<h4 className="font-semibold">{ca.name}</h4>
									<p className="text-xs text-muted-foreground">
										{ca.firmName || `${ca.membershipType} • ICAI Verified`}
									</p>
									<p className="text-xs text-muted-foreground mt-1 capitalize">
										{(ca.specializations[0] || "tax advisory").replace(
											/_/g,
											" ",
										)}
										{ca.city ? ` • ${ca.city}` : ""}
									</p>
									<div className="flex items-center justify-center gap-1 mt-2">
										<Star className="h-4 w-4 text-yellow-500 fill-yellow-500" />
										<span className="font-medium">
											{ca.rating > 0 ? ca.rating.toFixed(1) : "New"}
										</span>
										{ca.totalRatings > 0 && (
											<span className="text-xs text-muted-foreground">
												({ca.totalRatings} reviews)
											</span>
										)}
									</div>
									<div className="flex items-center justify-center gap-1.5 mt-2">
										<Badge variant="secondary">
											{ca.experienceYears > 0
												? `${ca.experienceYears} yrs exp`
												: ca.membershipType}
										</Badge>
										<Badge variant="outline" className="text-[10px]">
											{ca.responseTime} SLA
										</Badge>
									</div>
								</div>
							))}
						</div>
					)}
				</CardContent>
			</Card>

			{/* How It Works */}
			<Card data-testid="card-how-it-works">
				<CardHeader>
					<CardTitle>How It Works</CardTitle>
					<CardDescription>
						Simple 4-step process to get expert tax help
					</CardDescription>
				</CardHeader>
				<CardContent>
					<div className="grid grid-cols-1 md:grid-cols-4 gap-6">
						{[
							{
								step: 1,
								title: "Select Service",
								description: "Choose the tax service you need",
								icon: FileText,
							},
							{
								step: 2,
								title: "Upload Documents",
								description: "Share required documents securely",
								icon: LucideShield,
							},
							{
								step: 3,
								title: "CA Review",
								description: "Expert CA reviews and prepares filing",
								icon: Users,
							},
							{
								step: 4,
								title: "Approve & File",
								description: "Verify summary, approve and complete payment",
								icon: CheckCircle,
							},
						].map((item) => {
							const Icon = item.icon;
							return (
								<div key={item.step} className="text-center relative">
									<div className="w-12 h-12 mx-auto bg-purple-100 dark:bg-purple-900 rounded-full flex items-center justify-center mb-3">
										<Icon className="h-6 w-6 text-purple-600" />
									</div>
									<Badge className="absolute -top-2 left-1/2 -translate-x-1/2 bg-purple-600 text-white">
										Step {item.step}
									</Badge>
									<h4 className="font-semibold mt-4">{item.title}</h4>
									<p className="text-sm text-muted-foreground">
										{item.description}
									</p>
									{item.step < 4 && (
										<ChevronRight className="hidden md:block h-6 w-6 absolute top-8 -right-3 text-muted-foreground" />
									)}
								</div>
							);
						})}
					</div>
				</CardContent>
			</Card>

			{/* Contact CTA */}
			<Card className="bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950 dark:to-indigo-950 border-blue-200">
				<CardContent className="py-6">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
						<div className="flex items-center gap-4">
							<div className="p-3 bg-blue-100 dark:bg-blue-900 rounded-full">
								<MessageSquare className="h-8 w-8 text-blue-600" />
							</div>
							<div>
								<h3 className="font-semibold text-lg">Need Custom Help?</h3>
								<p className="text-muted-foreground">
									Speak to our tax experts for personalized guidance
								</p>
							</div>
						</div>
						<div className="flex gap-3">
							<Button
								variant="outline"
								data-testid="button-schedule-call"
								onClick={() => navigate("/support")}
							>
								<Phone className="h-4 w-4 mr-2" /> Schedule Call
							</Button>
							<Button
								data-testid="button-chat-now"
								onClick={() => navigate("/chat")}
							>
								<MessageSquare className="h-4 w-4 mr-2" /> Chat Now
							</Button>
						</div>
					</div>
				</CardContent>
			</Card>
		</div>
	);
}
