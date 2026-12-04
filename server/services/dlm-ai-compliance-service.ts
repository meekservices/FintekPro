// @ts-nocheck
import { GoogleGenAI } from "@google/genai";
import { db } from "../db";
import * as schema from "@shared/schema";
import { eq } from "drizzle-orm";
import { DLMWorkflowService } from "./dlm-workflow-service";
import { logger } from "../logger";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

interface ClauseAnalysis {
	clauseNumber: string;
	clauseTitle: string;
	category: string;
	text: string;
	isCompliant: boolean;
	complianceNotes: string;
	riskLevel: "low" | "medium" | "high" | "critical";
	confidenceScore: number;
	suggestedText?: string;
	sebiClauseMapping?: string;
}

interface ComplianceFinding {
	clauseRef: string;
	issue: string;
	severity: "low" | "medium" | "high" | "critical";
	suggestion: string;
	confidence: number;
}

interface AIReviewResult {
	overallScore: number;
	riskScore: number;
	complianceScore: number;
	findings: ComplianceFinding[];
	missingClauses: string[];
	riskFactors: string[];
	recommendations: string[];
	clauseMapping: ClauseAnalysis[];
	overallConfidence: number;
	explainabilityNotes: string;
	limitations: string;
	processingTime: number;
}

export interface DraftAgreementRequest {
	agreementType: string;
	customAgreementTitle?: string;
	entityType: string;
	entityName?: string;
	entityPan?: string;
	purpose: string;
	scopeOfWork?: string;
	deliverables?: string;
	commercialValue?: string;
	paymentTerms?: string;
	effectiveDate?: string;
	expiryDate?: string;
	governingLaw?: string;
	jurisdiction?: string;
	specialClauses?: string;
	existingDraft?: string;
	refinementInstructions?: string;
}

export interface DraftAgreementResult {
	title: string;
	draftContent: string;
	sections: Array<{ heading: string; summary: string }>;
	missingInputsWarnings: string[];
	complianceChecklist: string[];
	inputsUsed: Record<string, string | undefined>;
	explainabilityNotes: string;
	disclaimer: string;
	engine_version: string;
	calculation_timestamp: string;
	processingTime: number;
	fallbackUsed: boolean;
}

export class DLMAIComplianceService {
	// Analyze document for SEBI compliance
	static async analyzeDocument(data: {
		documentId: string;
		versionId: string;
		content: string;
		entityType: string;
		agreementType: string;
	}): Promise<AIReviewResult> {
		const startTime = Date.now();

		try {
			const prompt = DLMAIComplianceService.buildAnalysisPrompt(data);

			const response = await ai.models.generateContent({
				model: "gemini-2.5-flash",
				contents: prompt,
				config: {
					temperature: 0.3,
					topP: 0.8,
					maxOutputTokens: 8000,
					responseMimeType: "application/json",
				},
			});

			const resultText = response.text || "{}";
			const result = DLMAIComplianceService.parseAIResponse(resultText);
			result.processingTime = Date.now() - startTime;

			// Store the review in database
			await DLMAIComplianceService.saveReviewToDatabase(
				data.documentId,
				data.versionId,
				result,
			);

			return result;
		} catch (error: any) {
			logger.error("AI Compliance Analysis Error", { error: error?.message || String(error) });

			// Return a fallback result with error indication
			return {
				overallScore: 50,
				riskScore: 50,
				complianceScore: 50,
				findings: [
					{
						clauseRef: "N/A",
						issue: "AI analysis could not be completed",
						severity: "medium",
						suggestion: "Manual review required",
						confidence: 0,
					},
				],
				missingClauses: [],
				riskFactors: ["AI analysis failed - manual review required"],
				recommendations: [
					"Please have the document reviewed manually by a compliance officer",
				],
				clauseMapping: [],
				overallConfidence: 0,
				explainabilityNotes:
					"AI analysis encountered an error. The results shown are placeholders.",
				limitations: `Error: ${error.message}`,
				processingTime: Date.now() - startTime,
			};
		}
	}

	private static buildAnalysisPrompt(data: {
		content: string;
		entityType: string;
		agreementType: string;
	}): string {
		return `You are a SEBI compliance expert analyzing a financial services agreement. Analyze the following ${data.agreementType.replace(/_/g, " ")} for a ${data.entityType} entity.

DOCUMENT CONTENT:
---
${data.content.substring(0, 15000)}
---

Analyze this document for:
1. SEBI regulatory compliance for financial services agreements
2. Standard clause requirements for ${data.agreementType.replace(/_/g, " ")}
3. Risk factors and potential issues
4. Missing mandatory clauses
5. Suggested improvements

Respond in JSON format:
{
  "overallScore": <0-100 overall compliance score>,
  "riskScore": <0-100, higher = more risk>,
  "complianceScore": <0-100 SEBI compliance score>,
  "findings": [
    {
      "clauseRef": "<clause number or reference>",
      "issue": "<description of the compliance issue>",
      "severity": "<low|medium|high|critical>",
      "suggestion": "<recommended fix>",
      "confidence": <0-100>
    }
  ],
  "missingClauses": ["<list of mandatory clauses that should be present>"],
  "riskFactors": ["<identified risk factors>"],
  "recommendations": ["<improvement recommendations>"],
  "clauseMapping": [
    {
      "clauseNumber": "<clause number>",
      "clauseTitle": "<title>",
      "category": "<category: payment_terms|liability|termination|confidentiality|compliance|dispute_resolution|other>",
      "text": "<first 200 chars of clause text>",
      "isCompliant": <true|false>,
      "complianceNotes": "<compliance notes>",
      "riskLevel": "<low|medium|high|critical>",
      "confidenceScore": <0-100>,
      "suggestedText": "<suggested improvement if needed>",
      "sebiClauseMapping": "<relevant SEBI regulation reference if any>"
    }
  ],
  "overallConfidence": <0-100 confidence in the analysis>,
  "explainabilityNotes": "<explanation of how the analysis was conducted>",
  "limitations": "<any limitations or caveats about this analysis>"
}

Focus on:
- KYC/AML compliance requirements
- Investor protection clauses
- Disclosure requirements
- Risk disclosure obligations
- Fee transparency
- Termination and exit provisions
- Dispute resolution mechanisms
- Data privacy and confidentiality
- Regulatory reporting obligations

Provide actionable, specific feedback.`;
	}

	private static parseAIResponse(responseText: string): AIReviewResult {
		try {
			// Extract JSON from the response (handle markdown code blocks)
			let jsonStr = responseText;
			const jsonMatch = responseText.match(/```json\s*([\s\S]*?)\s*```/);
			if (jsonMatch) {
				jsonStr = jsonMatch[1];
			} else {
				const plainJsonMatch = responseText.match(/\{[\s\S]*\}/);
				if (plainJsonMatch) {
					jsonStr = plainJsonMatch[0];
				}
			}

			const parsed = JSON.parse(jsonStr);

			return {
				overallScore: Math.min(100, Math.max(0, parsed.overallScore || 50)),
				riskScore: Math.min(100, Math.max(0, parsed.riskScore || 50)),
				complianceScore: Math.min(
					100,
					Math.max(0, parsed.complianceScore || 50),
				),
				findings: Array.isArray(parsed.findings) ? parsed.findings : [],
				missingClauses: Array.isArray(parsed.missingClauses)
					? parsed.missingClauses
					: [],
				riskFactors: Array.isArray(parsed.riskFactors)
					? parsed.riskFactors
					: [],
				recommendations: Array.isArray(parsed.recommendations)
					? parsed.recommendations
					: [],
				clauseMapping: Array.isArray(parsed.clauseMapping)
					? parsed.clauseMapping
					: [],
				overallConfidence: Math.min(
					100,
					Math.max(0, parsed.overallConfidence || 70),
				),
				explainabilityNotes:
					parsed.explainabilityNotes ||
					"AI analysis based on SEBI compliance requirements",
				limitations:
					parsed.limitations ||
					"This AI analysis should be reviewed by a qualified compliance officer",
				processingTime: 0,
			};
		} catch (parseError) {
			logger.error("Failed to parse AI response", { error: String(parseError) });

			return {
				overallScore: 50,
				riskScore: 50,
				complianceScore: 50,
				findings: [],
				missingClauses: [],
				riskFactors: ["Unable to parse AI analysis"],
				recommendations: ["Manual review required"],
				clauseMapping: [],
				overallConfidence: 0,
				explainabilityNotes: "AI response could not be parsed",
				limitations: "Parse error - manual review required",
				processingTime: 0,
			};
		}
	}

	private static async saveReviewToDatabase(
		documentId: string,
		versionId: string,
		result: AIReviewResult,
	) {
		try {
			// Generate report hash
			const reportHash = DLMWorkflowService.generateHash(
				JSON.stringify(result),
			);

			// Insert AI review record
			const [review] = await db
				.insert(schema.documentAiReviews)
				.values({
					documentId,
					versionId,
					reviewType: "compliance",
					modelUsed: "gemini-2.5-flash",
					overallScore: result.overallScore,
					riskScore: result.riskScore,
					complianceScore: result.complianceScore,
					findings: result.findings,
					missingClauses: result.missingClauses,
					riskFactors: result.riskFactors,
					recommendations: result.recommendations,
					clauseMapping: result.clauseMapping,
					reportHash,
					overallConfidence: result.overallConfidence,
					explainabilityNotes: result.explainabilityNotes,
					limitations: result.limitations,
					processingTime: result.processingTime,
					isAcknowledged: false,
				})
				.returning();

			// Update document with AI review score
			await db
				.update(schema.documents)
				.set({
					aiReviewScore: result.overallScore,
					riskScore: result.riskScore,
					complianceScore: result.complianceScore,
					updatedAt: new Date(),
				})
				.where(eq(schema.documents.id, documentId));

			// Create audit event
			await DLMWorkflowService.createAuditEvent({
				documentId,
				versionId,
				eventType: "ai_review_completed",
				eventCategory: "compliance",
				eventData: {
					reviewId: review.id,
					overallScore: result.overallScore,
					riskScore: result.riskScore,
					complianceScore: result.complianceScore,
					findingsCount: result.findings.length,
					confidence: result.overallConfidence,
				},
			});

			return review;
		} catch (error) {
			logger.error("Error saving AI review", { error: String(error) });
			throw error;
		}
	}

	// Get AI review for a document version
	static async getReview(documentId: string, versionId?: string) {
		let query = db
			.select()
			.from(schema.documentAiReviews)
			.where(eq(schema.documentAiReviews.documentId, documentId))
			.orderBy(schema.documentAiReviews.createdAt);

		if (versionId) {
			query = query.where(
				eq(schema.documentAiReviews.versionId, versionId),
			) as any;
		}

		const reviews = await query.limit(1);
		return reviews[0] || null;
	}

	// Acknowledge AI review (admin confirmation)
	static async acknowledgeReview(data: {
		reviewId: string;
		acknowledgedBy: string;
		notes?: string;
	}) {
		const [review] = await db
			.update(schema.documentAiReviews)
			.set({
				isAcknowledged: true,
				acknowledgedBy: data.acknowledgedBy,
				acknowledgedAt: new Date(),
				acknowledgmentNotes: data.notes,
			})
			.where(eq(schema.documentAiReviews.id, data.reviewId))
			.returning();

		if (review) {
			await DLMWorkflowService.createAuditEvent({
				documentId: review.documentId,
				versionId: review.versionId || undefined,
				eventType: "ai_review_acknowledged",
				eventCategory: "compliance",
				actorId: data.acknowledgedBy,
				eventData: {
					reviewId: review.id,
					notes: data.notes,
				},
			});
		}

		return review;
	}

	// Compare two document versions for changes
	static async compareVersions(data: {
		documentId: string;
		versionId1: string;
		versionId2: string;
	}) {
		const [version1] = await db
			.select()
			.from(schema.documentVersions)
			.where(eq(schema.documentVersions.id, data.versionId1))
			.limit(1);

		const [version2] = await db
			.select()
			.from(schema.documentVersions)
			.where(eq(schema.documentVersions.id, data.versionId2))
			.limit(1);

		if (!version1 || !version2) {
			throw new Error("One or both versions not found");
		}

		const prompt = `Compare these two document versions and identify changes:

VERSION 1 (v${version1.versionNumber}):
---
${(version1.content || "").substring(0, 8000)}
---

VERSION 2 (v${version2.versionNumber}):
---
${(version2.content || "").substring(0, 8000)}
---

Respond in JSON format:
{
  "summary": "<brief summary of changes>",
  "addedClauses": ["<clauses added in version 2>"],
  "removedClauses": ["<clauses removed from version 1>"],
  "modifiedClauses": [
    {
      "clauseRef": "<clause reference>",
      "originalText": "<original text summary>",
      "newText": "<new text summary>",
      "significanceLevel": "<low|medium|high>",
      "complianceImpact": "<description of compliance impact>"
    }
  ],
  "riskDelta": {
    "direction": "<increased|decreased|unchanged>",
    "explanation": "<explanation>"
  },
  "recommendation": "<recommendation for reviewers>"
}`;

		try {
			const response = await ai.models.generateContent({
				model: "gemini-2.5-flash",
				contents: prompt,
				config: {
					temperature: 0.3,
					maxOutputTokens: 4000,
					responseMimeType: "application/json",
				},
			});

			const resultText = response.text || "{}";
			return JSON.parse(resultText);
		} catch (error) {
			logger.error("Version comparison error", { error: String(error) });
			return {
				summary: "Comparison could not be completed",
				addedClauses: [],
				removedClauses: [],
				modifiedClauses: [],
				riskDelta: { direction: "unchanged", explanation: "Analysis failed" },
				recommendation: "Manual review required",
			};
		}
	}

	// Generate suggested clause text
	static async suggestClauseText(data: {
		clauseCategory: string;
		entityType: string;
		agreementType: string;
		existingText?: string;
	}) {
		const prompt = `Generate SEBI-compliant clause text for a ${data.agreementType.replace(/_/g, " ")} with a ${data.entityType} entity.

Clause Category: ${data.clauseCategory.replace(/_/g, " ")}
${data.existingText ? `\nExisting Text to Improve:\n${data.existingText}` : ""}

Provide a well-drafted clause that:
1. Meets SEBI regulatory requirements
2. Protects both parties fairly
3. Is clear and unambiguous
4. Includes necessary disclosures

Respond in JSON format:
{
  "suggestedText": "<the full suggested clause text>",
  "explanation": "<why this wording is recommended>",
  "regulatoryReference": "<relevant SEBI circular or regulation>",
  "keyPoints": ["<key compliance points covered>"]
}`;

		try {
			const response = await ai.models.generateContent({
				model: "gemini-2.5-flash",
				contents: prompt,
				config: {
					temperature: 0.4,
					maxOutputTokens: 2000,
					responseMimeType: "application/json",
				},
			});

			const resultText = response.text || "{}";
			return JSON.parse(resultText);
		} catch (error) {
			logger.error("Clause suggestion error", { error: String(error) });
			return {
				suggestedText: "",
				explanation: "Suggestion could not be generated",
				regulatoryReference: "",
				keyPoints: [],
			};
		}
	}

	/**
	 * Purpose: Draft or refine any custom agreement, work order, SOW, SLA, or legal engagement letter for FintekPro Admin.
	 * Inputs: DraftAgreementRequest containing agreementType, entity metadata, purpose, scope, commercials, and optional existingDraft/refinementInstructions.
	 * Outputs: DraftAgreementResult with structured full draft text, section summaries, missing-input warnings, compliance checklist, and explainability metadata.
	 * Edge cases: Falls back deterministically to a structured Indian Contract Act template if Gemini API key is missing or transient AI calls fail.
	 */
	static async draftAgreement(
		data: DraftAgreementRequest,
	): Promise<DraftAgreementResult> {
		const startTime = Date.now();
		const engineVersion = "DLM-DRAFT-1.0.0";
		const calculationTimestamp = new Date().toISOString();
		const governingLaw = data.governingLaw?.trim() || "Laws of India";
		const jurisdiction = data.jurisdiction?.trim() || "Mumbai, Maharashtra";
		const counterparty = data.entityName?.trim() || `[${data.entityType.toUpperCase()} LEGAL NAME]`;
		const readableType = (
			data.customAgreementTitle?.trim() ||
			data.agreementType.replace(/_/g, " ")
		).replace(/\b\w/g, (c) => c.toUpperCase());

		const inputsUsed: Record<string, string | undefined> = {
			agreementType: data.agreementType,
			customAgreementTitle: data.customAgreementTitle,
			entityType: data.entityType,
			entityName: counterparty,
			entityPan: data.entityPan ? `${data.entityPan.slice(0, 2)}******${data.entityPan.slice(-2)}` : undefined,
			effectiveDate: data.effectiveDate,
			expiryDate: data.expiryDate,
			governingLaw,
			jurisdiction,
		};

		const disclaimer =
			"DECISION SUPPORT ONLY: This AI-generated agreement/work order draft is a starting template for internal administrative and legal preparation. Final execution requires review and approval by FintekPro's legal counsel / compliance officer.";

		const hasApiKey = Boolean(
			process.env.GEMINI_API_KEY ||
				process.env.GOOGLE_API_KEY ||
				process.env.AI_INTEGRATIONS_GOOGLE_API_KEY,
		);

		if (!hasApiKey) {
			return DLMAIComplianceService.buildDeterministicDraftFallback({
				data,
				readableType,
				counterparty,
				governingLaw,
				jurisdiction,
				inputsUsed,
				disclaimer,
				engineVersion,
				calculationTimestamp,
				processingTime: Date.now() - startTime,
				reason: "AI drafting key not configured; generated structured standard template.",
			});
		}

		const isRefinement = Boolean(data.existingDraft?.trim());
		const prompt = isRefinement
			? `You are senior corporate & fintech legal counsel drafting documents for FintekPro (an Indian SEBI/RBI-regulated financial services platform).
Refine the existing ${readableType} draft below according to the Admin's instructions.

EXISTING DRAFT:
---
${data.existingDraft!.substring(0, 18000)}
---

REFINEMENT INSTRUCTIONS:
${data.refinementInstructions || data.purpose}

ADDITIONAL CONTEXT:
- Counterparty: ${counterparty} (${data.entityType})
- Scope / Deliverables: ${data.scopeOfWork || "As specified in draft"} | ${data.deliverables || "As specified in draft"}
- Commercial Value & Payment Terms: ${data.commercialValue || "As specified"} | ${data.paymentTerms || "As specified"}
- Effective / Expiry Dates: ${data.effectiveDate || "TBD"} to ${data.expiryDate || "TBD"}
- Governing Law & Jurisdiction: ${governingLaw}, Courts/Arbitration at ${jurisdiction}
- Special Clauses Requested: ${data.specialClauses || "None"}

Respond strictly in JSON format:
{
  "title": "<concise document title>",
  "draftContent": "<complete updated agreement/work order text with numbered clauses>",
  "sections": [{ "heading": "<section heading>", "summary": "<1-line summary>" }],
  "missingInputsWarnings": ["<placeholders or missing commercial/legal details admin should fill>"],
  "complianceChecklist": ["<key Indian law / SEBI / DPDP / tax checks>"]
}`
			: `You are senior corporate & fintech legal counsel drafting an enforceable, balanced legal agreement for FintekPro (an Indian SEBI/RBI-regulated financial services platform).

Draft a complete, execution-ready ${readableType} with the following parameters:
- Document Category / Type: ${readableType} (system type: ${data.agreementType})
- Counterparty Type: ${data.entityType}
- Counterparty Legal Name: ${counterparty}
- Counterparty PAN / Tax ID: ${data.entityPan || "[INSERT PAN / GSTIN]"}
- Purpose / Assignment Summary: ${data.purpose}
- Scope of Work: ${data.scopeOfWork || "[To be detailed in Schedule A]"}
- Key Deliverables & Milestones: ${data.deliverables || "[To be detailed in Schedule A]"}
- Commercial Value / Fee Cap: ${data.commercialValue || "[INSERT FEE / WORK ORDER VALUE IN INR + GST]"}
- Payment Terms & TDS: ${data.paymentTerms || "Net 30 days from valid GST invoice, subject to applicable TDS under Income-tax Act, 1961"}
- Effective Date: ${data.effectiveDate || "[EFFECTIVE DATE]"}
- Expiry / Completion Date: ${data.expiryDate || "[COMPLETION / EXPIRY DATE]"}
- Governing Law: ${governingLaw}
- Jurisdiction / Seat of Arbitration: ${jurisdiction}
- Special / Custom Clauses Requested: ${data.specialClauses || "Standard confidentiality, IP assignment to FintekPro for work-for-hire, DPDP Act 2023 data protection, SEBI/RBI audit cooperation (if applicable), termination for convenience/cause, limitation of liability, and dispute resolution."}

Drafting Rules:
1. Follow Indian Contract Act, 1872, Arbitration & Conciliation Act, 1996, Information Technology Act, 2000, and DPDP Act, 2023.
2. For Work Orders / SOWs / Vendor / Consultant / Advocate engagements, explicitly include Acceptance Criteria, Change Order mechanism, IP Ownership, Confidentiality & Non-Solicitation, Independent Contractor status (no employer-employee relationship), Indemnification, and Tax/TDS/GST compliance.
3. Mark any missing factual details clearly in [SQUARE BRACKETS] so Admin knows what to fill before e-signing.
4. Keep formatting clean plain text with clear numbered clauses (1., 1.1, 2., etc.) and signature blocks at the end.

Respond strictly in JSON format:
{
  "title": "<recommended agreement/work order title>",
  "draftContent": "<full formatted agreement text>",
  "sections": [{ "heading": "<clause heading>", "summary": "<1-line purpose>" }],
  "missingInputsWarnings": ["<items marked in brackets or requiring legal verification>"],
  "complianceChecklist": ["<statutory/regulatory compliance checks verified in this draft>"]
}`;

		const maxAttempts = 3;
		let lastError: unknown = null;

		for (let attempt = 1; attempt <= maxAttempts; attempt++) {
			try {
				const response = await ai.models.generateContent({
					model: "gemini-2.5-flash",
					contents: prompt,
					config: {
						temperature: 0.2,
						maxOutputTokens: 8000,
						responseMimeType: "application/json",
					},
				});

				const raw = (response.text || "{}")
					.replace(/```json\n?/g, "")
					.replace(/```\n?/g, "")
					.trim();
				const parsed = JSON.parse(raw);

				if (!parsed.draftContent || typeof parsed.draftContent !== "string") {
					throw new Error("AI response omitted draftContent");
				}

				return {
					title: parsed.title || `${readableType} - ${counterparty}`,
					draftContent: parsed.draftContent,
					sections: Array.isArray(parsed.sections) ? parsed.sections : [],
					missingInputsWarnings: Array.isArray(parsed.missingInputsWarnings)
						? parsed.missingInputsWarnings
						: [],
					complianceChecklist: Array.isArray(parsed.complianceChecklist)
						? parsed.complianceChecklist
						: [],
					inputsUsed,
					explainabilityNotes: `Drafted via ${engineVersion} using structured parameters (${data.agreementType}, ${data.entityType}, ${governingLaw}, ${jurisdiction}).`,
					disclaimer,
					engine_version: engineVersion,
					calculation_timestamp: calculationTimestamp,
					processingTime: Date.now() - startTime,
					fallbackUsed: false,
				};
			} catch (err) {
				lastError = err;
				if (attempt < maxAttempts) {
					await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
				}
			}
		}

		logger.error("DLM draftAgreement AI error after retries", { error: String(lastError) });
		return DLMAIComplianceService.buildDeterministicDraftFallback({
			data,
			readableType,
			counterparty,
			governingLaw,
			jurisdiction,
			inputsUsed,
			disclaimer,
			engineVersion,
			calculationTimestamp,
			processingTime: Date.now() - startTime,
			reason: "AI service unavailable; returned deterministic template fallback.",
		});
	}

	private static buildDeterministicDraftFallback(params: {
		data: DraftAgreementRequest;
		readableType: string;
		counterparty: string;
		governingLaw: string;
		jurisdiction: string;
		inputsUsed: Record<string, string | undefined>;
		disclaimer: string;
		engineVersion: string;
		calculationTimestamp: string;
		processingTime: number;
		reason: string;
	}): DraftAgreementResult {
		const { data, readableType, counterparty, governingLaw, jurisdiction } = params;
		const effDate = data.effectiveDate || "[EFFECTIVE DATE]";
		const expDate = data.expiryDate || "[EXPIRY / COMPLETION DATE]";
		const fee = data.commercialValue || "[INSERT TOTAL FEE / CAP IN INR + APPLICABLE GST]";
		const payTerms =
			data.paymentTerms ||
			"Within 30 (thirty) days of receipt of an undisputed GST-compliant invoice, subject to statutory TDS deductions under the Income-tax Act, 1961.";
		const scope = data.scopeOfWork || data.purpose;
		const deliverables = data.deliverables || "[LIST DELIVERABLES, ACCEPTANCE CRITERIA & TIMELINES]";

		const title = `${readableType} - ${counterparty}`;
		const draftContent = `${readableType.toUpperCase()}

This ${readableType} ("Agreement") is executed on ${effDate} ("Effective Date") by and between:

1. FINTEKPRO TECHNOLOGIES PRIVATE LIMITED ("FintekPro" / "Company"), having its registered office at [COMPANY REGISTERED ADDRESS]; AND
2. ${counterparty} ("Service Provider" / "Counterparty", Entity Type: ${data.entityType.toUpperCase()}, PAN/ID: ${data.entityPan || "[INSERT PAN / GSTIN]"}), having its principal place of business at [COUNTERPARTY ADDRESS].

RECITALS
WHEREAS FintekPro wishes to engage the Counterparty for the purpose described herein: ${data.purpose}.
NOW, THEREFORE, in consideration of the mutual covenants herein, the Parties agree as follows:

1. SCOPE OF WORK & DELIVERABLES
1.1 Purpose & Scope: ${scope}
1.2 Deliverables & Milestones: ${deliverables}
1.3 Change Orders: Any modification to the scope, timeline, or commercials shall require a written Change Order signed by authorized representatives of both Parties.

2. TERM & VALIDITY
2.1 This Agreement commences on ${effDate} and remains in force until ${expDate}, unless terminated earlier in accordance with Clause 7.

3. COMMERCIALS, INVOICING & TAX COMPLIANCE
3.1 Consideration: ${fee}
3.2 Payment Terms: ${payTerms}
3.3 Taxes: All payments are subject to applicable Tax Deducted at Source (TDS) under the Income-tax Act, 1961 and GST compliance requirements.

4. CONFIDENTIALITY & DATA PROTECTION (DPDP ACT, 2023)
4.1 The Counterparty shall hold all non-public business, client, financial, and technical data in strict confidence and comply with the Digital Personal Data Protection Act, 2023 and applicable SEBI/RBI cyber-security directions.

5. INTELLECTUAL PROPERTY & INDEPENDENT CONTRACTOR STATUS
5.1 All deliverables, work product, code, reports, or legal work created specifically under this engagement shall vest exclusively in FintekPro upon full payment of undisputed fees (work-for-hire).
5.2 Counterparty acts solely as an independent contractor and nothing herein creates an employment, partnership, or agency relationship unless expressly stated.

6. INDEMNITY & REGULATORY COOPERATION
6.1 Counterparty shall indemnify FintekPro against third-party claims arising from breach of confidentiality, IP infringement, gross negligence, or wilful misconduct.
6.2 Where applicable to regulated financial operations, Counterparty shall cooperate with statutory/SEBI/RBI audit requests.

7. TERMINATION
7.1 FintekPro may terminate this Agreement for convenience upon 15 (fifteen) days' written notice, or immediately for material breach not cured within 7 (seven) days of notice.

8. GOVERNING LAW & DISPUTE RESOLUTION
8.1 This Agreement shall be governed by the ${governingLaw}.
8.2 Any dispute unresolved amicably within 30 days shall be referred to arbitration by a sole arbitrator under the Arbitration and Conciliation Act, 1996, with seat and venue at ${jurisdiction}. Courts at ${jurisdiction} shall have exclusive jurisdiction.
${data.specialClauses ? `\n9. SPECIAL CLAUSES\n9.1 ${data.specialClauses}\n` : ""}
IN WITNESS WHEREOF, the Parties have executed this ${readableType} as of the Effective Date.

For FintekPro: ___________________________      For ${counterparty}: ___________________________
Name / Designation: [AUTHORIZED SIGNATORY]     Name / Designation: [AUTHORIZED SIGNATORY]
Date: ${effDate}                               Date: ${effDate}`;

		return {
			title,
			draftContent,
			sections: [
				{ heading: "1. Scope of Work & Deliverables", summary: "Defines assignment scope, deliverables, and change orders." },
				{ heading: "2. Term & Validity", summary: "Effective and completion/expiry dates." },
				{ heading: "3. Commercials & Tax Compliance", summary: "Fee structure, net payment terms, GST, and TDS." },
				{ heading: "4. Confidentiality & Data Protection", summary: "NDA obligations and DPDP Act 2023 compliance." },
				{ heading: "5. IP & Independent Contractor", summary: "Work-for-hire IP ownership and non-employment clause." },
				{ heading: "6. Indemnity & Regulatory Cooperation", summary: "Indemnification and audit cooperation." },
				{ heading: "7. Termination", summary: "Termination for convenience and material breach." },
				{ heading: "8. Governing Law & Dispute Resolution", summary: `Indian law governance and arbitration at ${jurisdiction}.` },
			],
			missingInputsWarnings: [
				"Replace any [BRACKETED PLACEHOLDERS] (addresses, signatory names, exact milestone acceptance criteria) prior to final review.",
				...(data.entityPan ? [] : ["Counterparty PAN / GSTIN was not provided."]),
				...(data.commercialValue ? [] : ["Exact commercial fee / cap was not provided."]),
			],
			complianceChecklist: [
				"Indian Contract Act, 1872 consideration & execution blocks",
				"Arbitration & Conciliation Act, 1996 seat & venue specified",
				"DPDP Act, 2023 confidentiality & data protection clause included",
				"Income-tax Act, 1961 TDS & GST invoicing clause included",
			],
			inputsUsed: params.inputsUsed,
			explainabilityNotes: `${params.reason} Generated using ${params.engineVersion}.`,
			disclaimer: params.disclaimer,
			engine_version: params.engineVersion,
			calculation_timestamp: params.calculationTimestamp,
			processingTime: params.processingTime,
			fallbackUsed: true,
		};
	}
}

export default DLMAIComplianceService;
