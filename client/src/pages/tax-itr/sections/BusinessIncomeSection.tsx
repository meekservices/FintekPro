import React, { useState } from "react";
import { Building2, AlertTriangle, CheckCircle2, CalendarClock } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	FieldHint,
	CurrencyInput,
	ValidationBanner,
	formatCurrency,
} from "@/components/tax-itr/TaxITRHelpers";
import { InlineAisPanel } from "@/components/tax-itr/InlineAisPanel";
import { MultiBusinessRegistry } from "@/components/tax-itr/MultiBusinessRegistry";
import { useTax } from "../TaxContext";
import { BusinessDetails } from "../types";

export const BusinessIncomeSection: React.FC = (): React.ReactElement => {
	const {
		recommendedForm,
		businessDetails,
		setBusinessDetails,
		aisData,
		validateStep,
		currentStepId,
	} = useTax();

	const [mostlyDigitalReceipts, setMostlyDigitalReceipts] = useState(true);
	const currentValidation = validateStep(currentStepId);

	const activeTurnover =
		businessDetails.businessType === "profession"
			? businessDetails.grossReceipts || 0
			: businessDetails.grossTurnover || 0;
	const presumptiveLimit =
		businessDetails.businessType === "profession"
			? mostlyDigitalReceipts
				? 7500000
				: 5000000
			: mostlyDigitalReceipts
				? 30000000
				: 20000000;
	const min44ADRate = mostlyDigitalReceipts ? 0.06 : 0.08;
	const auditThreshold =
		businessDetails.businessType === "profession"
			? 5000000
			: mostlyDigitalReceipts
				? 100000000
				: 10000000;
	const needs44ABAudit =
		(!businessDetails.isPresumptive && activeTurnover > auditThreshold) ||
		(businessDetails.isPresumptive &&
			businessDetails.businessType === "business" &&
			activeTurnover > 0 &&
			businessDetails.presumptiveIncome44AD > 0 &&
			businessDetails.presumptiveIncome44AD < Math.round(activeTurnover * min44ADRate)) ||
		(businessDetails.isPresumptive &&
			businessDetails.businessType === "profession" &&
			activeTurnover > 0 &&
			businessDetails.presumptiveIncome44ADA > 0 &&
			businessDetails.presumptiveIncome44ADA < Math.round(activeTurnover * 0.5));
	const isSingleMar15 =
		businessDetails.isPresumptive &&
		(businessDetails.businessType === "business" ||
			businessDetails.businessType === "profession") &&
		activeTurnover <= presumptiveLimit;

	return (
		<div className="space-y-6">
			<div className="flex items-center gap-2 mb-2">
				<Building2 className="h-5 w-5 text-orange-600" />
				<p className="text-muted-foreground text-sm">
					{recommendedForm === "ITR-4"
						? "Presumptive taxation under Section 44AD/44ADA"
						: "Business or profession income details (ITR-3)"}
				</p>
			</div>

			<div className="grid grid-cols-1 md:grid-cols-2 gap-5">
				<div className="space-y-1.5">
					<Label>Business Type</Label>
					<Select
						value={businessDetails.businessType}
						onValueChange={(v: string): void =>
							setBusinessDetails((prev: BusinessDetails) => ({
								...prev,
								businessType: v,
							}))
						}
					>
						<SelectTrigger data-testid="select-business-type">
							<SelectValue placeholder="Select type" />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="business">Business (44AD)</SelectItem>
							<SelectItem value="profession">Profession (44ADA)</SelectItem>
							<SelectItem value="transport">Goods Carriage (44AE)</SelectItem>
						</SelectContent>
					</Select>
				</div>
				<div className="space-y-1.5">
					<Label>Business Description</Label>
					<Input
						value={businessDetails.businessDescription}
						onChange={(e: React.ChangeEvent<HTMLInputElement>): void =>
							setBusinessDetails((prev: BusinessDetails) => ({
								...prev,
								businessDescription: e.target.value,
							}))
						}
						placeholder="e.g. Software consulting, Retail shop"
						data-testid="input-business-desc"
					/>
				</div>
			</div>

			<div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-orange-50 dark:bg-orange-950 rounded-lg border border-orange-200 dark:border-orange-800">
				<div className="flex items-center gap-3">
					<Checkbox
						checked={businessDetails.isPresumptive}
						onCheckedChange={(checked: boolean): void =>
							setBusinessDetails((prev: BusinessDetails) => ({
								...prev,
								isPresumptive: !!checked,
							}))
						}
						data-testid="checkbox-presumptive"
					/>
					<div>
						<p className="text-sm font-medium text-orange-800 dark:text-orange-200">
							Presumptive Taxation Scheme
						</p>
						<p className="text-xs text-orange-600 dark:text-orange-400">
							Simplified filing under 44AD (business ≤
							{mostlyDigitalReceipts ? "₹3 Cr" : "₹2 Cr"}) or 44ADA (profession ≤
							{mostlyDigitalReceipts ? "₹75 Lakh" : "₹50 Lakh"}). No books
							required.
						</p>
					</div>
				</div>
				<label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
					<Checkbox
						checked={mostlyDigitalReceipts}
						onCheckedChange={(checked: boolean): void => {
							const isDig = !!checked;
							setMostlyDigitalReceipts(isDig);
							if (
								businessDetails.isPresumptive &&
								businessDetails.businessType === "business" &&
								businessDetails.grossTurnover > 0
							) {
								setBusinessDetails((prev: BusinessDetails) => ({
									...prev,
									presumptiveIncome44AD: Math.round(
										prev.grossTurnover * (isDig ? 0.06 : 0.08),
									),
								}));
							}
						}}
					/>
					<span>≥95% Digital Receipts</span>
				</label>
			</div>

			{/* Self-Employed Statutory Compliance Strip */}
			<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
				<Alert
					className={
						needs44ABAudit
							? "py-2 border-red-300 bg-red-50 dark:bg-red-950/30"
							: "py-2 border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30"
					}
				>
					{needs44ABAudit ? (
						<AlertTriangle className="h-4 w-4 text-red-600" />
					) : (
						<CheckCircle2 className="h-4 w-4 text-emerald-600" />
					)}
					<AlertDescription className="text-xs">
						<strong>Sec 44AB Tax Audit:</strong>{" "}
						{needs44ABAudit
							? "Required — Form 3CA/3CB/3CD due Sep 30 · ITR due Oct 31"
							: "Not required based on entered turnover/profit · ITR due Jul 31"}
					</AlertDescription>
				</Alert>
				<Alert className="py-2 border-blue-200 bg-blue-50 dark:bg-blue-950/30">
					<CalendarClock className="h-4 w-4 text-blue-600" />
					<AlertDescription className="text-xs">
						<strong>Advance Tax:</strong>{" "}
						{isSingleMar15
							? "Single installment (100% by Mar 15) u/s 211(1)(b)"
							: "4 quarterly installments (15% / 45% / 75% / 100%)"}
					</AlertDescription>
				</Alert>
			</div>

			{businessDetails.businessType === "business" &&
				!businessDetails.isPresumptive && (
					<Alert className="py-2 border-amber-300 bg-amber-50 dark:bg-amber-950/30">
						<AlertTriangle className="h-4 w-4 text-amber-600" />
						<AlertDescription className="text-xs">
							<strong>Sec 44AD(4) 5-Year Lock-in Notice:</strong> Opting out of
							presumptive 44AD after previously using it bars re-entry for 5
							consecutive assessment years and requires books of accounts.
						</AlertDescription>
					</Alert>
				)}

			<InlineAisPanel
				title="AIS / Form 26AS Business Receipts & TDS (194C / 194J / 194H)"
				entries={[
					{
						id: "ais-business-receipts",
						label: "Reported Gross Receipts / Contract Payments",
						source: "AIS / Form 26AS",
						amount: Number((aisData as Record<string, any>)?.businessReceipts || 0),
						currentValue: activeTurnover,
						onAutoFill: (amt) =>
							setBusinessDetails((prev: BusinessDetails) =>
								prev.businessType === "profession"
									? {
											...prev,
											grossReceipts: amt,
											presumptiveIncome44ADA: Math.round(amt * 0.5),
										}
									: {
											...prev,
											grossTurnover: amt,
											presumptiveIncome44AD: Math.round(amt * min44ADRate),
										},
							),
					},
				]}
			/>

			{businessDetails.isPresumptive ? (
				<div className="space-y-5">
					{businessDetails.businessType === "business" && (
						<Card className="border-orange-200 dark:border-orange-800">
							<CardContent className="p-5 space-y-4">
								<div className="flex items-center gap-2">
									<Badge
										variant="outline"
										className="bg-orange-100 dark:bg-orange-900 text-orange-700 dark:text-orange-300"
									>
										Section 44AD
									</Badge>
									<span className="text-sm text-muted-foreground">
										Presumptive Business Income
									</span>
								</div>
								<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
									<div className="space-y-1.5">
										<Label>
											Gross Turnover (Annual){" "}
											<span className="text-red-500">*</span>
											<FieldHint text="Total revenue/turnover of business. For digital receipts (>95% via banking), 6% of turnover is deemed income; otherwise 8%." />
										</Label>
										<CurrencyInput
											id="grossTurnover"
											value={businessDetails.grossTurnover}
											onChange={(v: number): void => {
												const deemed = Math.round(v * min44ADRate);
												setBusinessDetails((prev: BusinessDetails) => ({
													...prev,
													grossTurnover: v,
													presumptiveIncome44AD: deemed,
												}));
											}}
											placeholder="e.g. 1,00,00,000"
											data-testid="input-gross-turnover"
										/>
									</div>
									<div className="space-y-1.5">
										<Label>
											Deemed Profit ({mostlyDigitalReceipts ? "6%" : "8%"} of Turnover)
											<FieldHint text="Minimum 6% for ≥95% digital/banking receipts, otherwise 8%. You can declare higher income." />
										</Label>
										<CurrencyInput
											id="presumptiveIncome44AD"
											value={businessDetails.presumptiveIncome44AD}
											onChange={(v: number): void =>
												setBusinessDetails((prev: BusinessDetails) => ({
													...prev,
													presumptiveIncome44AD: v,
												}))
											}
											data-testid="input-presumptive-44ad"
										/>
										<p className="text-xs text-muted-foreground">
											Min:{" "}
											{formatCurrency(
												Math.round(businessDetails.grossTurnover * 0.06),
											)}{" "}
											(6%) — Max:{" "}
											{formatCurrency(businessDetails.grossTurnover)} (100%)
										</p>
									</div>
								</div>
							</CardContent>
						</Card>
					)}
					{businessDetails.businessType === "profession" && (
						<Card className="border-orange-200 dark:border-orange-800">
							<CardContent className="p-5 space-y-4">
								<div className="flex items-center gap-2">
									<Badge
										variant="outline"
										className="bg-orange-100 dark:bg-orange-900 text-orange-700 dark:text-orange-300"
									>
										Section 44ADA
									</Badge>
									<span className="text-sm text-muted-foreground">
										Presumptive Professional Income
									</span>
								</div>
								<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
									<div className="space-y-1.5">
										<Label>
											Gross Receipts (Annual){" "}
											<span className="text-red-500">*</span>
											<FieldHint text="Total professional receipts. 50% is deemed as net income under 44ADA." />
										</Label>
										<CurrencyInput
											id="grossReceipts"
											value={businessDetails.grossReceipts}
											onChange={(v: number): void => {
												const deemed = Math.round(v * 0.5);
												setBusinessDetails((prev: BusinessDetails) => ({
													...prev,
													grossReceipts: v,
													presumptiveIncome44ADA: deemed,
												}));
											}}
											placeholder="e.g. 50,00,000"
											data-testid="input-gross-receipts"
										/>
									</div>
									<div className="space-y-1.5">
										<Label>
											Deemed Profit (50% of Receipts)
											<FieldHint text="Minimum 50% of gross receipts. You can declare higher." />
										</Label>
										<CurrencyInput
											id="presumptiveIncome44ADA"
											value={businessDetails.presumptiveIncome44ADA}
											onChange={(v: number): void =>
												setBusinessDetails((prev: BusinessDetails) => ({
													...prev,
													presumptiveIncome44ADA: v,
												}))
											}
											data-testid="input-presumptive-44ada"
										/>
									</div>
								</div>
							</CardContent>
						</Card>
					)}
					{businessDetails.businessType === "transport" && (
						<Card className="border-orange-200 dark:border-orange-800">
							<CardContent className="p-5 space-y-4">
								<div className="flex items-center gap-2">
									<Badge
										variant="outline"
										className="bg-orange-100 dark:bg-orange-900 text-orange-700 dark:text-orange-300"
									>
										Section 44AE
									</Badge>
									<span className="text-sm text-muted-foreground">
										Goods Carriage Income (≤10 vehicles)
									</span>
								</div>
								<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
									<div className="space-y-1.5">
										<Label>
											Number of Goods Vehicles{" "}
											<span className="text-red-500">*</span>
											<FieldHint text="Total vehicles owned at any time during the year. Section 44AE is limited to ≤10 vehicles." />
										</Label>
										<Input
											type="number"
											min={0}
											max={10}
											value={businessDetails.vehicleCount || ""}
											onChange={(
												e: React.ChangeEvent<HTMLInputElement>,
											): void => {
												const count = Number.parseInt(e.target.value) || 0;
												const deemed = count * 7500 * 12;
												setBusinessDetails((prev: BusinessDetails) => ({
													...prev,
													vehicleCount: count,
													presumptiveIncome44AE: deemed,
												}));
											}}
											placeholder="e.g. 5"
											data-testid="input-vehicle-count"
										/>
									</div>
									<div className="space-y-1.5">
										<Label>
											Deemed Profit (₹7,500/vehicle/month)
											<FieldHint text="₹7,500 per month per vehicle for light goods vehicles. ₹1,000 per ton per month for heavy vehicles." />
										</Label>
										<CurrencyInput
											id="presumptiveIncome44AE"
											value={businessDetails.presumptiveIncome44AE}
											onChange={(v: number): void =>
												setBusinessDetails((prev: BusinessDetails) => ({
													...prev,
													presumptiveIncome44AE: v,
												}))
											}
											data-testid="input-presumptive-44ae"
										/>
										<p className="text-xs text-muted-foreground">
											Auto-calculated: {businessDetails.vehicleCount} × ₹7,500 ×
											12 ={" "}
											{formatCurrency(businessDetails.vehicleCount * 7500 * 12)}
										</p>
									</div>
								</div>
							</CardContent>
						</Card>
					)}
				</div>
			) : (
				<div className="space-y-5">
					<Card>
						<CardContent className="p-5 space-y-4">
							<p className="text-sm font-medium">
								Regular Business Income (Non-Presumptive)
							</p>
							<p className="text-xs text-muted-foreground">
								You must maintain books of accounts. Tax audit required if
								turnover exceeds prescribed limits.
							</p>
							<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
								<div className="space-y-1.5">
									<Label>
										Net Business Income <span className="text-red-500">*</span>
									</Label>
									<CurrencyInput
										id="businessIncome"
										value={businessDetails.businessIncome}
										onChange={(v: number): void =>
											setBusinessDetails((prev: BusinessDetails) => ({
												...prev,
												businessIncome: v,
											}))
										}
										placeholder="Net profit from P&L account"
										data-testid="input-business-income"
									/>
								</div>
								<div className="space-y-1.5">
									<Label>Gross Turnover</Label>
									<CurrencyInput
										id="nonPresumptiveTurnover"
										value={businessDetails.grossTurnover}
										onChange={(v: number): void =>
											setBusinessDetails((prev: BusinessDetails) => ({
												...prev,
												grossTurnover: v,
											}))
										}
										placeholder="Total turnover/receipts"
										data-testid="input-non-presumptive-turnover"
									/>
								</div>
							</div>
						</CardContent>
					</Card>
				</div>
			)}

			<ValidationBanner validation={currentValidation} />

			<MultiBusinessRegistry
				onConsolidatedChange={(totalScheduleBp) => {
					if (totalScheduleBp > 0) {
						setBusinessDetails((prev: BusinessDetails) => ({
							...prev,
							businessIncome: totalScheduleBp,
						}));
					}
				}}
			/>
		</div>
	);
};
