/**
 * FASP-AI Governed CA Portal Co-Pilot Service (Wave 7)
 *
 * Bridges FintekPro's existing enterprise AI router (`aiService`),
 * Gemini Vision OCR (`unifiedOCRService` / `unifiedPDFParser`),
 * statutory reference engine (`taxLawEngine`), Client 360° Tax Memory,
 * and tamper-evident WORM audit log (`caAssuranceService`) into the CA Portal.
 *
 * Non-negotiable guardrails (GCR v1.0 & FASP-AI v1.0):
 * - Deterministic tax math lives exclusively in `/server/core/`.
 * - ALL outbound LLM prompts pass through `faspAiGuardrailService.sanitizeInbound`
 *   and `maskAllPansInText` so plaintext PAN/Aadhaar/bank numbers never egress.
 * - ALL AI outputs pass through `faspAiGuardrailService.auditOutbound`, enforce
 *   `< 60` confidence downgrade + mandatory disclaimers, emit `AI_ADVICE_GENERATED`
 *   structured telemetry, and append a hash-chained WORM audit event awaiting
 *   practicing CA human review (`humanReviewed`).
 */

import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import {
	agentItrCases,
	caClientForeignLotDisposals,
	caClientForeignLots,
	caClientScheduleFaSnapshots,
	caPbcDocumentRequests,
	caWorkingPapers,
} from "@shared/schema";
import type {
	CaCopilotQueryInput,
	GroundedNoticeRebuttalInput,
	ScrutinyShieldInput,
	SmartDocumentExtractInput,
} from "@shared/ca-wave7-ai-validation";
import {
	CA_DOC_EXTRACTOR_ENGINE_VERSION,
	CA_SCRUTINY_SHIELD_ENGINE_VERSION,
	classifyAndExtractStructuredTaxDoc,
	maskAllPansInText,
	runPreFilingScrutinyShield,
	type DocumentClassificationResult,
	type ScrutinyShieldResult,
} from "../core/ca-scrutiny-shield-and-doc-classifier";
import { unifiedPDFParser } from "./unified-pdf-parser";
import {
	unifiedOCRService,
	type DocumentMimeType,
} from "./unified-ocr-service";
import { aiService, AICapability } from "./ai-service";
import {
	faspAiGuardrailService,
	FaspAiGuardrailService,
} from "./fasp-ai-guardrail-service";
import { caAssuranceService, maskPanForAudit } from "./ca-assurance-service";
import {
	caNoticeResolutionService,
	type NoticeInputData,
} from "./ca-notice-resolution-service";
import { caCockpitTriageService } from "./ca-cockpit-triage-service";
import { logger } from "../logger";

export const CA_COPILOT_MODEL_VERSION = "CA_FASP_AI_COPILOT_V1.0";

export interface FaspAiGovernedEnvelope {
	recommendation: string;
	confidence_score: number;
	factors_considered: string[];
	model_version: string;
	timestamp: string;
	risk_profile: string;
	investment_horizon: string;
	user_segment: string;
	human_review_required: boolean;
	mandatory_disclaimer: string;
	used_llm_provider: boolean;
}

function stripDataUrlPrefix(b64: string): string {
	const commaIdx = b64.indexOf(",");
	if (b64.startsWith("data:") && commaIdx !== -1) {
		return b64.slice(commaIdx + 1).trim();
	}
	return b64.trim();
}

function mapNoticeSectionForLegacyEngine(
	sec: GroundedNoticeRebuttalInput["notice"]["noticeSection"],
): NoticeInputData["noticeSection"] {
	if (sec === "148A(b)") return "148";
	if (sec === "FAST_DS_ADVISORY") return "142(1)";
	return sec;
}

function mapIssueCategoryForLegacyEngine(
	cat: GroundedNoticeRebuttalInput["notice"]["issueCategory"],
): NoticeInputData["issueCategory"] {
	if (cat === "FOREIGN_ASSETS_DISCLOSURE") return "HIGH_VALUE_TRANSACTION";
	return cat;
}

function getStatutoryNotesForSection(
	noticeSection: GroundedNoticeRebuttalInput["notice"]["noticeSection"],
	issueCategory: GroundedNoticeRebuttalInput["notice"]["issueCategory"],
): string[] {
	const notes: string[] = [
		"CBDT Circular No. 19/2019 (09.09.2019): Any Income-tax communication without a valid Document Identification Number (DIN) is invalid and deemed never issued (unless documented exception applies).",
	];
	if (noticeSection === "143(1)(a)") {
		notes.push(
			"Section 143(1)(a): Only prima facie arithmetical errors or patent inconsistencies may be adjusted; debatable legal claims require regular scrutiny.",
		);
	}
	if (noticeSection === "148A(b)" || noticeSection === "148") {
		notes.push(
			"Section 148A(b) / s.148: Taxpayer must be granted opportunity to explain why reassessment is unwarranted with documented reconciliation and Limitation checks.",
		);
	}
	if (
		noticeSection === "FAST_DS_ADVISORY" ||
		issueCategory === "FOREIGN_ASSETS_DISCLOSURE"
	) {
		notes.push(
			"FAST-DS 2026 (Notification No. 114/2026, open till 31.12.2026): Automated advisory facilitates voluntary compliance via Form 1 of FADS 2026 or revised/updated ITR Schedule FA + FSI/TR disclosures under the Income-tax Act & Black Money Act, 2015.",
		);
	}
	if (issueCategory === "CAPITAL_GAINS_MISMATCH") {
		notes.push(
			"Section 112A & s.48: Equity LTCG grandfathering (FMV as on 31-Jan-2018) and brokerage/STT-adjusted transfer expenses must be factored; s.54F caps reinvestment exemption at ₹10 Cr.",
		);
	}
	if (issueCategory === "TDS_CREDIT_MISMATCH") {
		notes.push(
			"Section 199 & Rule 37BA: TDS credit follows corresponding income assessable in the relevant year, subject to Form 26AS / deductor TDS return correction.",
		);
	}
	return notes;
}

class CaAiCopilotService {
	/**
	 * Executes a PII-scrubbed, FASP-AI governed LLM generation with automatic
	 * deterministic fallback if all LLM providers fail or time out.
	 */
	private async buildGovernedFaspOutput(params: {
		partnerId: string;
		actorUserId: string;
		feature: string;
		eventType:
			| "AI_ADVICE_GENERATED"
			| "NOTICE_REBUTTAL_DRAFTED"
			| "SCRUTINY_SHIELD_AUDITED"
			| "CA_COPILOT_QUERY";
		entityType: string;
		entityId: string;
		systemPrompt: string;
		userPrompt: string;
		fallbackText: string;
		factorsConsidered: string[];
		baseConfidence: number;
		riskProfile: string;
		investmentHorizon: string;
		userSegment: string;
		inputContextForAudit: Record<string, unknown>;
		maxTokens?: number;
	}): Promise<{ faspAi: FaspAiGovernedEnvelope; wormAuditEventId: string | null }> {
		const startMs = Date.now();
		const sanitizedSystem = faspAiGuardrailService.sanitizeInbound(
			maskAllPansInText(params.systemPrompt),
		).sanitized;
		const sanitizedUser = faspAiGuardrailService.sanitizeInbound(
			maskAllPansInText(params.userPrompt),
		).sanitized;

		let rawDraft = params.fallbackText;
		let usedLlm = false;
		let confidence = params.baseConfidence;

		try {
			const res = await aiService.chat(
				[
					{ role: "system", content: sanitizedSystem },
					{ role: "user", content: sanitizedUser },
				],
				{
					capability: AICapability.STANDARD,
					temperature: 0.2,
					maxTokens: params.maxTokens || 1200,
					userId: params.actorUserId,
					feature: params.feature,
				},
			);
			if (res.content && res.content.trim().length > 20) {
				rawDraft = maskAllPansInText(res.content.trim());
				usedLlm = true;
			}
		} catch (err) {
			logger.warn(
				"[CaAiCopilot] LLM unavailable; returning deterministic FASP-AI fallback",
				{
					event: "CA_AI_LLM_FALLBACK",
					user_id: params.actorUserId,
					feature: params.feature,
					error: err instanceof Error ? err.message : String(err),
				},
			);
			// Lower confidence when falling back to template mode so human CA reviews carefully
			confidence = Math.min(confidence, 68);
		}

		const audited = faspAiGuardrailService.auditOutbound(rawDraft, {
			userId: params.actorUserId,
			riskProfile: params.riskProfile,
			investmentHorizon: params.investmentHorizon,
			factorsConsidered: params.factorsConsidered,
			confidenceScore: confidence,
			modelVersion: CA_COPILOT_MODEL_VERSION,
			inputContext: `${params.feature} | segment=${params.userSegment}`,
		});

		const disclaimer =
			`${FaspAiGuardrailService.MANDATORY_DISCLAIMER} ` +
			`CA Practice Notice: Decision support draft only — never auto-filed; mandatory practicing CA/RIA review required prior to submission or client advice.`;

		const envelope: FaspAiGovernedEnvelope = {
			recommendation: audited.scrubbedText,
			confidence_score: audited.explainability.confidence_score,
			factors_considered: audited.explainability.factors_considered,
			model_version: CA_COPILOT_MODEL_VERSION,
			timestamp: audited.explainability.calculation_timestamp,
			risk_profile: params.riskProfile,
			investment_horizon: params.investmentHorizon,
			user_segment: params.userSegment,
			human_review_required: true,
			mandatory_disclaimer: disclaimer,
			used_llm_provider: usedLlm,
		};

		let wormAuditEventId: string | null = null;
		try {
			const wormRow = await caAssuranceService.appendWormAuditEvent(
				params.partnerId,
				{
					actorUserId: params.actorUserId,
					eventType: params.eventType,
					entityType: params.entityType,
					entityId: params.entityId,
					inputContext: {
						...params.inputContextForAudit,
						risk_profile: params.riskProfile,
						investment_horizon: params.investmentHorizon,
						user_segment: params.userSegment,
						used_llm_provider: usedLlm,
					},
					outputSummary: envelope.recommendation.slice(0, 600),
					confidenceScore: envelope.confidence_score,
					factorsConsidered: envelope.factors_considered,
					modelVersion: envelope.model_version,
					mandatoryDisclaimer: envelope.mandatory_disclaimer,
				},
			);
			wormAuditEventId = wormRow.id;
		} catch (auditErr) {
			logger.warn("[CaAiCopilot] Non-fatal WORM audit append error", {
				error: auditErr instanceof Error ? auditErr.message : String(auditErr),
			});
		}

		logger.info("AI_ADVICE_GENERATED", {
			event: "AI_ADVICE_GENERATED",
			user_id: params.actorUserId,
			input_context: params.inputContextForAudit,
			output_summary: envelope.recommendation.slice(0, 160).replace(/\n/g, " "),
			model_version: envelope.model_version,
			latency_ms: Date.now() - startMs,
			timestamp: envelope.timestamp,
			status: "success",
		});

		return { faspAi: envelope, wormAuditEventId };
	}

	/**
	 * Extracts text from uploaded PDF (with Gemini Vision OCR fallback) or image
	 * and deterministically classifies + parses structured tax fields.
	 *
	 * Purpose: Powers the AI Vision Smart Document Dropzone across Form 16, Notices, Challan 280, and foreign equity statements.
	 * Inputs: `partnerId`, `actorUserId`, `SmartDocumentExtractInput`.
	 * Outputs: Extracted & masked structured document pack with `humanConfirmationRequired: true`.
	 * Edge cases: Password-protected PDFs return a structured `PASSWORD_PROTECTED` hint without leaking secrets.
	 */
	async extractSmartTaxDocument(
		partnerId: string,
		actorUserId: string,
		input: SmartDocumentExtractInput,
	): Promise<
		| {
				ok: false;
				status: number;
				error_code: string;
				message: string;
		  }
		| {
				ok: true;
				data: {
					fileName: string;
					docType: DocumentClassificationResult["docType"];
					matchesExpectedType: boolean;
					assessmentYearDetected: string | null;
					maskedPanDetected: string | null;
					ocrProvider: "gemini" | "pdf_text" | "raw_text" | "none";
					ocrFallbackUsed: boolean;
					confidence: "high" | "medium" | "low" | "unknown";
					extractedFields: DocumentClassificationResult["extractedFields"];
					textPreviewSanitized: string;
					warnings: string[];
					humanConfirmationRequired: true;
					wormAuditEventId: string | null;
					engine_version: string;
					calculation_timestamp: string;
				};
		  }
	> {
		const startMs = Date.now();
		let extractedText = input.rawText?.trim() || "";
		let ocrProvider: "gemini" | "pdf_text" | "raw_text" | "none" = "raw_text";
		let ocrFallbackUsed = false;
		let confidence: "high" | "medium" | "low" | "unknown" = "high";

		if (!extractedText && input.fileBase64) {
			const cleanB64 = stripDataUrlPrefix(input.fileBase64);
			const buf = Buffer.from(cleanB64, "base64");
			if (buf.length === 0) {
				return {
					ok: false,
					status: 400,
					error_code: "EMPTY_FILE_PAYLOAD",
					message: "Uploaded file content was empty or invalid base64.",
				};
			}

			if (input.mimeType === "application/pdf") {
				const extract = await unifiedPDFParser.extractTextSafe(buf, {
					password: input.pdfPassword || undefined,
					enableOCRFallback: true,
					ocrHint: "tax_document",
				});
				if (!extract.success || !extract.result?.text) {
					const isPwd =
						extract.isPasswordProtected ||
						extract.errorCode === "PASSWORD_PROTECTED" ||
						extract.errorCode === "INCORRECT_PASSWORD";
					return {
						ok: false,
						status: isPwd ? 422 : 400,
						error_code: extract.errorCode || "PDF_EXTRACT_FAILED",
						message: isPwd
							? "This PDF is password-protected. ITD AIS / ITR-V PDFs typically use lowercase(PAN)+DDMMYYYY (available in Client Credential Vault)."
							: extract.error ||
								"Could not extract readable text from this PDF.",
					};
				}
				extractedText = extract.result.text;
				ocrFallbackUsed = Boolean(extract.ocrFallbackUsed);
				ocrProvider = ocrFallbackUsed ? "gemini" : "pdf_text";
				confidence = extract.ocrConfidence || "high";
			} else if (input.mimeType.startsWith("image/")) {
				const ocr = await unifiedOCRService.extractText(
					buf,
					input.mimeType as DocumentMimeType,
					"tax_document",
				);
				if (!ocr.success || !ocr.text) {
					return {
						ok: false,
						status: 422,
						error_code: "IMAGE_OCR_FAILED",
						message:
							ocr.error ||
							"Gemini Vision OCR could not extract text from this image.",
					};
				}
				extractedText = ocr.text;
				ocrFallbackUsed = true;
				ocrProvider = ocr.provider === "gemini" ? "gemini" : "none";
				confidence = ocr.confidence;
			} else {
				extractedText = buf.toString("utf8");
				ocrProvider = "raw_text";
			}
		}

		const classification = classifyAndExtractStructuredTaxDoc(
			extractedText,
			input.expectedDocType,
			input.assessmentYear,
		);

		const textPreviewSanitized = faspAiGuardrailService.sanitizeInbound(
			maskAllPansInText(extractedText.replace(/\s+/g, " ").trim().slice(0, 600)),
		).sanitized;

		let wormAuditEventId: string | null = null;
		try {
			const row = await caAssuranceService.appendWormAuditEvent(partnerId, {
				actorUserId,
				eventType: "OCR_DOCUMENT_EXTRACTED",
				entityType: classification.docType,
				entityId: input.individualClientId || input.fileName.slice(0, 80),
				inputContext: {
					fileName: input.fileName,
					mimeType: input.mimeType,
					ocrProvider,
					ocrFallbackUsed,
					assessmentYear: classification.assessmentYearDetected,
					maskedPan: classification.maskedPanDetected,
				},
				outputSummary: `Extracted ${classification.docType} (${confidence} confidence, ${ocrProvider}) — awaiting CA human confirmation`,
				confidenceScore:
					confidence === "high" ? 90 : confidence === "medium" ? 72 : 52,
				factorsConsidered: classification.explainability.intermediate_steps,
				modelVersion: CA_DOC_EXTRACTOR_ENGINE_VERSION,
				mandatoryDisclaimer:
					"OCR & field extraction is staged for human CA verification. Never auto-post figures without reviewing the original source document.",
			});
			wormAuditEventId = row.id;
		} catch (auditErr) {
			logger.warn("[CaAiCopilot] Non-fatal OCR WORM audit error", {
				error: auditErr instanceof Error ? auditErr.message : String(auditErr),
			});
		}

		logger.info("CA_SMART_DOC_EXTRACTED", {
			event: "CA_SMART_DOC_EXTRACTED",
			user_id: actorUserId,
			doc_type: classification.docType,
			ocr_provider: ocrProvider,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return {
			ok: true,
			data: {
				fileName: input.fileName,
				docType: classification.docType,
				matchesExpectedType: classification.matchesExpectedType,
				assessmentYearDetected: classification.assessmentYearDetected,
				maskedPanDetected: classification.maskedPanDetected,
				ocrProvider,
				ocrFallbackUsed,
				confidence,
				extractedFields: classification.extractedFields,
				textPreviewSanitized,
				warnings: classification.warnings,
				humanConfirmationRequired: true,
				wormAuditEventId,
				engine_version: classification.engine_version,
				calculation_timestamp: classification.calculation_timestamp,
			},
		};
	}

	/**
	 * Evaluates KDK-style "Notice Protect" pre-filing scrutiny risks & "WHY ITR-X?"
	 * with optional DB enrichment from Tax Memory & PBC checklists plus FASP-AI executive brief.
	 */
	async evaluateScrutinyShield(
		partnerId: string,
		actorUserId: string,
		input: ScrutinyShieldInput,
	): Promise<{
		shield: ScrutinyShieldResult;
		dbEnriched: boolean;
		faspAi: FaspAiGovernedEnvelope | null;
		wormAuditEventId: string | null;
	}> {
		const enriched: ScrutinyShieldInput = { ...input };
		let dbEnriched = false;

		if (input.individualClientId) {
			const [lots, faSnaps, pbcRows] = await Promise.all([
				db
					.select({ id: caClientForeignLots.id })
					.from(caClientForeignLots)
					.where(
						and(
							eq(caClientForeignLots.caPartnerId, partnerId),
							eq(caClientForeignLots.individualClientId, input.individualClientId),
						),
					)
					.catch(() => []),
				db
					.select({
						id: caClientScheduleFaSnapshots.id,
						ackNo: caClientScheduleFaSnapshots.ackNo,
						assessmentYear: caClientScheduleFaSnapshots.assessmentYear,
					})
					.from(caClientScheduleFaSnapshots)
					.where(
						and(
							eq(caClientScheduleFaSnapshots.caPartnerId, partnerId),
							eq(
								caClientScheduleFaSnapshots.individualClientId,
								input.individualClientId,
							),
						),
					)
					.catch(() => []),
				db
					.select({ requestedDocuments: caPbcDocumentRequests.requestedDocuments })
					.from(caPbcDocumentRequests)
					.where(
						and(
							eq(caPbcDocumentRequests.caPartnerId, partnerId),
							eq(
								caPbcDocumentRequests.individualClientId,
								input.individualClientId,
							),
						),
					)
					.catch(() => []),
			]);

			const lotIds = lots.map((l) => l.id);
			const disposals =
				lotIds.length > 0
					? await db
							.select({
								indiaTerm: caClientForeignLotDisposals.indiaTerm,
								gainInr: caClientForeignLotDisposals.gainInr,
							})
							.from(caClientForeignLotDisposals)
							.where(inArray(caClientForeignLotDisposals.lotId, lotIds))
							.catch(() => [])
					: [];

			if (lots.length > 0) {
				enriched.holdsForeignAssetsOrSigningAuthority = true;
				dbEnriched = true;
			}
			if (faSnaps.length > 0) {
				const matchingAyOrLatest = faSnaps.find(
					(s) => s.assessmentYear === input.assessmentYear || Boolean(s.ackNo),
				);
				if (matchingAyOrLatest) {
					enriched.scheduleFaPopulated = true;
					dbEnriched = true;
				}
			}
			if (disposals.length > 0 && enriched.foreignLtcgInr === 0 && enriched.foreignStcgInr === 0) {
				let st = 0;
				let lt = 0;
				for (const d of disposals) {
					const g = Number(d.gainInr || 0);
					if (d.indiaTerm === "LT") lt += g;
					else st += g;
				}
				enriched.foreignStcgInr = Math.round(st * 100) / 100;
				enriched.foreignLtcgInr = Math.round(lt * 100) / 100;
				dbEnriched = true;
			}
			if (pbcRows.length > 0 && enriched.pbcProofsRequiredCount === 0) {
				let total = 0;
				let rec = 0;
				for (const p of pbcRows) {
					const docs = p.requestedDocuments || [];
					total += docs.length;
					rec += docs.filter((d) => d.received).length;
				}
				enriched.pbcProofsRequiredCount = total;
				enriched.pbcProofsReceivedCount = rec;
				dbEnriched = true;
			}
		}

		const shield = runPreFilingScrutinyShield(enriched);

		let faspAi: FaspAiGovernedEnvelope | null = null;
		let wormAuditEventId: string | null = null;

		if (input.includeAiNarrative) {
			const fallbackBrief = [
				`Pre-Filing Readiness: ${shield.readinessScore}/100 (${shield.readyToFile ? "Ready pending CA review" : "Blocking errors must be resolved"}).`,
				`Recommended Form: ${shield.itrEligibility.recommendedForm} — ${shield.itrEligibility.whyThisFormReasons.slice(0, 2).join(" ")}`,
				shield.errors.length > 0
					? `Top Blocker: ${shield.errors[0].title}.`
					: "No blocking statutory errors detected.",
				shield.noticeProtectFlags.length > 0
					? `Top Notice Protect Flag: ${shield.noticeProtectFlags[0].title}.`
					: "No CASS scrutiny triggers flagged under current inputs.",
				shield.taxSavingOpportunities.length > 0
					? `Planning Note: ${shield.taxSavingOpportunities[0].title} (${shield.taxSavingOpportunities[0].statutorySection}).`
					: "No additional unutilized tax-saving headroom flagged.",
			].join("\n");

			const governed = await this.buildGovernedFaspOutput({
				partnerId,
				actorUserId,
				feature: "ca_scrutiny_shield",
				eventType: "SCRUTINY_SHIELD_AUDITED",
				entityType: "SCRUTINY_SHIELD",
				entityId: input.individualClientId || input.caseId || input.assessmentYear,
				systemPrompt:
					"You are a senior Indian Chartered Accountant & SEBI FASP-AI compliance reviewer. Summarize pre-filing scrutiny audit findings concisely in 4-6 bullet points for a practicing CA. Never invent numbers; cite only facts provided in the prompt. Never promise guaranteed tax savings or investment returns.",
				userPrompt: JSON.stringify({
					assessmentYear: shield.assessmentYear,
					readinessScore: shield.readinessScore,
					recommendedForm: shield.itrEligibility.recommendedForm,
					whyThisForm: shield.itrEligibility.whyThisFormReasons,
					errors: shield.errors.map((e) => ({ title: e.title, ref: e.statutoryReference })),
					noticeProtectFlags: shield.noticeProtectFlags.map((f) => ({
						title: f.title,
						ref: f.statutoryReference,
						action: f.recommendedAction,
					})),
					warnings: shield.warnings.map((w) => w.title),
					opportunities: shield.taxSavingOpportunities.map((o) => ({
						title: o.title,
						indicativeTaxBenefitInr: o.indicativeTaxBenefitInr,
						section: o.statutorySection,
						deadline: o.actionDeadline,
					})),
					riskProfile: input.riskProfile,
					investmentHorizon: input.investmentHorizon,
					userSegment: input.userSegment,
				}),
				fallbackText: fallbackBrief,
				factorsConsidered: shield.intermediate_steps,
				baseConfidence: shield.errors.length > 0 ? 84 : 88,
				riskProfile: input.riskProfile,
				investmentHorizon: input.investmentHorizon,
				userSegment: input.userSegment,
				inputContextForAudit: {
					assessmentYear: shield.assessmentYear,
					recommendedForm: shield.itrEligibility.recommendedForm,
					errorsCount: shield.errors.length,
					noticeProtectCount: shield.noticeProtectFlags.length,
					readinessScore: shield.readinessScore,
					engineVersion: CA_SCRUTINY_SHIELD_ENGINE_VERSION,
				},
				maxTokens: 700,
			});

			faspAi = governed.faspAi;
			wormAuditEventId = governed.wormAuditEventId;
		}

		return { shield, dbEnriched, faspAi, wormAuditEventId };
	}

	/**
	 * Drafts a fact-grounded legal rebuttal citing CBDT Circular 19/2019, ITD sections,
	 * and masked Client 360° / Tax Memory / 3-Way Recon records.
	 */
	async draftGroundedNoticeRebuttal(
		partnerId: string,
		actorUserId: string,
		input: GroundedNoticeRebuttalInput,
	) {
		const { notice } = input;
		const legacyNotice: NoticeInputData = {
			din: notice.din,
			noticeSection: mapNoticeSectionForLegacyEngine(notice.noticeSection),
			assessmentYear: notice.assessmentYear,
			noticeDate: notice.noticeDate,
			responseDueDate: notice.responseDueDate,
			demandAmount: notice.demandAmount,
			proposedAdditionAmount: notice.proposedAdditionAmount,
			issueCategory: mapIssueCategoryForLegacyEngine(notice.issueCategory),
			issueDescription: notice.issueDescription,
			caseId: notice.caseId,
		};

		const dinValidation =
			caNoticeResolutionService.validateNoticeAndDin(legacyNotice);
		const reconciliation =
			await caNoticeResolutionService.reconcileNoticeDiscrepancy(legacyNotice);
		const maskedPan =
			maskPanForAudit(input.clientMaskedPan) || "PAN_MASKED_ON_FILE";

		const groundedFactsUsed: string[] = [
			`DIN: ${dinValidation.din} (${dinValidation.isValidDin ? "Valid CBDT format" : "INVALID/MISSING — raise Circular 19/2019 objection"})`,
			`Assessment Year: ${notice.assessmentYear} | Section: ${notice.noticeSection}`,
			`Demand: ₹${notice.demandAmount.toLocaleString("en-IN")} | Proposed Addition: ₹${notice.proposedAdditionAmount.toLocaleString("en-IN")}`,
		];

		if (notice.individualClientId) {
			const [lots, faSnaps, papers] = await Promise.all([
				db
					.select({ id: caClientForeignLots.id })
					.from(caClientForeignLots)
					.where(
						and(
							eq(caClientForeignLots.caPartnerId, partnerId),
							eq(caClientForeignLots.individualClientId, notice.individualClientId),
						),
					)
					.catch(() => []),
				db
					.select({
						calendarYear: caClientScheduleFaSnapshots.calendarYear,
						assessmentYear: caClientScheduleFaSnapshots.assessmentYear,
						ackNo: caClientScheduleFaSnapshots.ackNo,
					})
					.from(caClientScheduleFaSnapshots)
					.where(
						and(
							eq(caClientScheduleFaSnapshots.caPartnerId, partnerId),
							eq(
								caClientScheduleFaSnapshots.individualClientId,
								notice.individualClientId,
							),
						),
					)
					.orderBy(desc(caClientScheduleFaSnapshots.calendarYear))
					.limit(5)
					.catch(() => []),
				db
					.select({
						title: caWorkingPapers.title,
						wormLocked: caWorkingPapers.wormLocked,
					})
					.from(caWorkingPapers)
					.where(eq(caWorkingPapers.caPartnerId, partnerId))
					.orderBy(desc(caWorkingPapers.createdAt))
					.limit(5)
					.catch(() => []),
			]);
			if (lots.length > 0) {
				groundedFactsUsed.push(
					`Tax Memory tracks ${lots.length} verified foreign equity / brokerage lot(s) for this client.`,
				);
			}
			for (const s of faSnaps) {
				groundedFactsUsed.push(
					`Schedule FA snapshot on file for CY ${s.calendarYear} / AY ${s.assessmentYear}${s.ackNo ? ` (Ack: ${s.ackNo})` : ""}.`,
				);
			}
			const lockedCount = papers.filter((p) => p.wormLocked).length;
			if (lockedCount > 0) {
				groundedFactsUsed.push(
					`${lockedCount} WORM-locked working paper(s) archived in 8-year vault.`,
				);
			}
		}

		if (notice.caseId) {
			const [itrCase] = await db
				.select({
					itrFormType: agentItrCases.itrFormType,
					itrAcknowledgementNo: agentItrCases.itrAcknowledgementNo,
					tdsPaid: agentItrCases.tdsPaid,
				})
				.from(agentItrCases)
				.where(eq(agentItrCases.id, notice.caseId))
				.limit(1)
				.catch(() => []);
			if (itrCase) {
				groundedFactsUsed.push(
					`Linked ITR case: ${itrCase.itrFormType || "ITR"} | Ack: ${itrCase.itrAcknowledgementNo || "pending"} | Recorded TDS: ₹${Number(itrCase.tdsPaid || 0).toLocaleString("en-IN")}.`,
				);
			}
		}

		const statutoryNotes = getStatutoryNotesForSection(
			notice.noticeSection,
			notice.issueCategory,
		);

		const deterministicFallback = caNoticeResolutionService.generateRebuttal(
			legacyNotice,
			input.clientName,
			maskedPan,
			input.caFirmName || "Chartered Accountants",
			input.caName || "Authorized Representative",
			input.icaiNumber,
		);

		const annexureChecklist = [
			`Copy of Notice / Intimation bearing DIN ${dinValidation.din}`,
			`Filed ITR-V / Acknowledgement & Computation for AY ${notice.assessmentYear}`,
			"Reconciled AIS / TIS / Form 26AS 3-Way Statement",
			...(notice.issueCategory === "FOREIGN_ASSETS_DISCLOSURE" ||
			notice.noticeSection === "FAST_DS_ADVISORY"
				? [
						"Foreign Broker Holding & Gain/Loss Statements (CY Jan–Dec)",
						"Schedule FA / Schedule FSI reconciliation working paper",
						"Form 67 & Foreign Tax Withholding Proof (if DTAA credit claimed)",
					]
				: []),
			...(notice.issueCategory === "CAPITAL_GAINS_MISMATCH"
				? [
						"Broker Capital Gains Statement with 31-Jan-2018 FMV grandfathering",
						"Contract notes & Section 54F/CGAS bank receipt (if exemption claimed)",
					]
				: []),
		];

		const governed = await this.buildGovernedFaspOutput({
			partnerId,
			actorUserId,
			feature: "ca_grounded_notice_rebuttal",
			eventType: "NOTICE_REBUTTAL_DRAFTED",
			entityType: "IT_NOTICE",
			entityId: dinValidation.din,
			systemPrompt:
				"You are a senior Indian Income-tax litigation counsel drafting a formal written submission for a Chartered Accountant to review and file on the ITD e-Filing Portal. Cite ONLY the statutory provisions and verified client facts supplied. Structure with: Subject, Preliminary Objections (including DIN check under CBDT Circular 19/2019), Factual Submissions & Reconciliation, Prayer, and Sign-off Placeholder. Never fabricate case citations or promise guaranteed outcomes.",
			userPrompt: JSON.stringify({
				clientName: input.clientName,
				maskedPan,
				firmName: input.caFirmName || "Chartered Accountants",
				caName: input.caName || "Authorized Representative",
				noticeSection: notice.noticeSection,
				assessmentYear: notice.assessmentYear,
				din: dinValidation.din,
				issueDescription: notice.issueDescription || "",
				extractedNoticeSnippet: maskAllPansInText(
					(notice.extractedNoticeText || "").slice(0, 2000),
				),
				groundedFactsUsed,
				statutoryNotes,
				reconciliationVariances: reconciliation.variances,
			}),
			fallbackText: deterministicFallback.formattedSubmissionText,
			factorsConsidered: [...groundedFactsUsed, ...statutoryNotes],
			baseConfidence: dinValidation.isValidDin ? 82 : 76,
			riskProfile: input.riskProfile,
			investmentHorizon: input.investmentHorizon,
			userSegment: input.userSegment,
			inputContextForAudit: {
				din: dinValidation.din,
				noticeSection: notice.noticeSection,
				assessmentYear: notice.assessmentYear,
				issueCategory: notice.issueCategory,
				maskedPan,
				demandAmount: notice.demandAmount,
			},
			maxTokens: 1600,
		});

		return {
			dinValidation,
			reconciliation,
			groundedFactsUsed,
			statutoryNotes,
			rebuttalText: governed.faspAi.recommendation,
			annexureChecklist,
			faspAi: governed.faspAi,
			wormAuditEventId: governed.wormAuditEventId,
		};
	}

	/**
	 * Contextual Client 360° "Ask Clara CA Tax Co-Pilot" grounded in masked client
	 * facts (Tax Memory lots, Schedule FA snapshots, 3-Way Recon prefill, open PBCs).
	 */
	async askClient360Copilot(
		partnerId: string,
		actorUserId: string,
		input: CaCopilotQueryInput,
	) {
		const client360 = await caCockpitTriageService.getClient360Prefill(
			partnerId,
			actorUserId,
			{
				ownerType: input.ownerType,
				ownerId: input.ownerId,
				assessmentYear: input.assessmentYear,
			},
		);

		const contextSummary = client360
			? {
					name: client360.profile.name,
					maskedPan: maskAllPansInText(client360.profile.maskedPan || ""),
					category: client360.profile.category,
					residentialStatus:
						"residentialStatus" in client360.profile
							? client360.profile.residentialStatus
							: "RESIDENT",
					casesCount: client360.cases.length,
					latestAckNo: client360.cases[0]?.itrAcknowledgementNo || null,
					taxMemoryLots: client360.taxMemorySummary?.totalLots ?? 0,
					openCarryForwardAlerts:
						client360.taxMemorySummary?.openAlertsCount ?? 0,
					foreignStcgInr:
						client360.taxMemorySummary?.foreignDisposalStcgInr ?? 0,
					foreignLtcgInr:
						client360.taxMemorySummary?.foreignDisposalLtcgInr ?? 0,
					reconPrefill: client360.reconPrefill,
					pbcRequestsCount: client360.pbcRequests.length,
				}
			: {
					ownerType: input.ownerType,
					ownerId: input.ownerId,
					note: "No specific client prefill loaded; general CA practice query.",
				};

		const modeDirective =
			input.mode === "CLIENT_VARIANCE_EMAIL"
				? "Draft a polite, clear, jargon-free client email explaining any AIS/26AS/foreign-asset variances and listing exact documents needed."
				: input.mode === "COMPUTATION_SUMMARY_NOTE"
					? "Draft an executive tax computation summary memo highlighting key income heads, TDS credits, Schedule FA status, and next filing steps."
					: input.mode === "TAX_SAVING_MEMO"
						? "Draft a FASP-AI decision-support tax planning note covering eligible statutory routes (e.g., s.54F CGAS window, s.80CCD(2) employer NPS in New Regime, s.112A harvesting, 139(5) vs FAST-DS) without guaranteeing returns."
						: "Answer the CA's specific technical question concisely using Indian Income-tax Act, 1961 / Finance Act 2024–2026 rules and the masked Client 360° context provided.";

		const fallbackText =
			`[${input.mode}] Client Context: ${JSON.stringify(contextSummary)}\n\n` +
			`Question Noted: ${maskAllPansInText(input.question)}\n` +
			`Guidance: Verify Schedule FA (Jan–Dec CY) vs Indian FY (Apr–Mar), reconcile AIS/TIS/26AS variances before submission, and validate s.54F CGAS deposit cutoffs (s.139(1) due date) where long-term capital gains are reinvested in residential property. Review with the engagement partner before sharing externally.`;

		const governed = await this.buildGovernedFaspOutput({
			partnerId,
			actorUserId,
			feature: `ca_copilot_${input.mode.toLowerCase()}`,
			eventType: "CA_COPILOT_QUERY",
			entityType: input.ownerType === "company" ? "COMPANY_ENTITY" : "INDIVIDUAL_CLIENT",
			entityId: input.ownerId,
			systemPrompt:
				`You are Clara CA Co-Pilot inside the FintekPro CA Portal. ${modeDirective} ` +
				`Strictly rely on the masked context provided — never invent client income numbers, PANs, or guaranteed tax/investment returns. Mention CA human sign-off before external sharing.`,
			userPrompt: JSON.stringify({
				assessmentYear: input.assessmentYear,
				mode: input.mode,
				clientContext: contextSummary,
				caQuestion: input.question,
				suitability: {
					riskProfile: input.riskProfile,
					investmentHorizon: input.investmentHorizon,
					userSegment: input.userSegment,
				},
			}),
			fallbackText,
			factorsConsidered: [
				`Mode: ${input.mode}`,
				`Assessment Year: ${input.assessmentYear}`,
				`Client 360° prefill loaded: ${Boolean(client360)}`,
				`Suitability: ${input.riskProfile} / ${input.investmentHorizon} / ${input.userSegment}`,
			],
			baseConfidence: client360 ? 84 : 72,
			riskProfile: input.riskProfile,
			investmentHorizon: input.investmentHorizon,
			userSegment: input.userSegment,
			inputContextForAudit: {
				mode: input.mode,
				ownerType: input.ownerType,
				ownerId: input.ownerId,
				assessmentYear: input.assessmentYear,
			},
			maxTokens: 1200,
		});

		return {
			mode: input.mode,
			answer: governed.faspAi.recommendation,
			clientContextSummary: contextSummary,
			faspAi: governed.faspAi,
			wormAuditEventId: governed.wormAuditEventId,
		};
	}
}

export const caAiCopilotService = new CaAiCopilotService();
