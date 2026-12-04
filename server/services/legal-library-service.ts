/**
 * Institutional Legal Library & Advocate Problem-Solver Engine (LEGAL-LIB-v1.0)
 *
 * Strict layered architecture: /server/services/legal-library-service.ts
 * Serves Advocates (Civil, Criminal, Commercial, Arbitration, Constitutional, Regulatory),
 * and provides statutory/precedent reference aligned with FintekPro GCR v1.0 & FASP-AI v1.0.
 */

import { GoogleGenAI } from "@google/genai";
import { db } from "../db";
import {
  legalStatutes,
  legalPrecedents,
  legalProblemSolvers,
  legalAdvocateMatters,
  legalResearchLogs,
  type LegalStatute,
  type LegalPrecedent,
  type LegalProblemSolver,
  type LegalAdvocateMatter,
} from "@shared/schema";
import { eq, and, desc } from "drizzle-orm";
import { logger } from "../logger";

export const LEGAL_ENGINE_VERSION = "LEGAL-LIB-1.0.0";
export const LEGAL_LIMITATION_VERSION = "LEGAL-LIM-1.0.0";

const ai = new GoogleGenAI({
  apiKey:
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.AI_INTEGRATIONS_GOOGLE_API_KEY ||
    "",
});

export interface GoldenStatute {
  id: string;
  actCode: string;
  actName: string;
  sectionNumber: string;
  title: string;
  domain: string;
  legacyEquivalent: string | null;
  summary: string;
  fullText: string;
  ingredients: string[];
  punishmentOrRelief: string;
  cognizableStatus: string | null;
  bailableStatus: string | null;
  triableBy: string | null;
  limitationPeriod: string | null;
  tags: string[];
}

export interface GoldenPrecedent {
  id: string;
  caseTitle: string;
  citation: string;
  equivalentCitations: string[];
  court: string;
  benchStrength: string;
  judgementDate: string;
  domain: string;
  statutesInvoked: string[];
  ratioDecidendi: string;
  headnotes: string;
  treatmentStatus: "good_law" | "followed" | "distinguished" | "overruled" | "referred_to_larger_bench";
  citedByCount: number;
  keyPrinciples: string[];
}

export interface GoldenPlaybook {
  id: string;
  playbookCode: string;
  title: string;
  domain: string;
  subCategory: string;
  applicableFor: string;
  jurisdictionForum: string;
  limitationSummary: string;
  statutesInvolved: string[];
  essentialElements: string[];
  proceduralSteps: string[];
  evidenceChecklist: string[];
  defenseOrCounterAngles: string[];
  commonPitfalls: string[];
  linkedCitations: string[];
}

const GOLDEN_STATUTES: GoldenStatute[] = [
  // ── CRIMINAL (BNS / BNSS / BSA 2023 + IPC / CrPC / IEA Crosswalk) ──
  {
    id: "bns-318-4",
    actCode: "BNS_2023",
    actName: "Bharatiya Nyaya Sanhita, 2023",
    sectionNumber: "Section 318(4)",
    title: "Cheating and dishonestly inducing delivery of property",
    domain: "criminal",
    legacyEquivalent: "IPC Section 420",
    summary: "Whoever cheats and thereby dishonestly induces the person deceived to deliver any property to any person, or to make, alter or destroy the whole or any part of a valuable security.",
    fullText: "Whoever cheats and thereby dishonestly induces the person deceived to deliver any property to any person, or to make, alter or destroy the whole or any part of a valuable security, or anything which is signed or sealed, and which is capable of being converted into a valuable security, shall be punished with imprisonment of either description for a term which may extend to seven years, and shall also be liable to fine.",
    ingredients: [
      "Deception of any person by false representation or concealment",
      "Fraudulent or dishonest inducement from the very inception (ab initio mens rea)",
      "Delivery of property or making/altering/destroying a valuable security",
      "Distinction from mere civil breach of contract (must prove dishonest intention at inception)"
    ],
    punishmentOrRelief: "Imprisonment up to 7 years and fine",
    cognizableStatus: "Cognizable",
    bailableStatus: "Non-Bailable",
    triableBy: "Magistrate of the First Class",
    limitationPeriod: "No limitation (punishment > 3 years; Sec 514 BNSS / Sec 468 CrPC)",
    tags: ["BNS 318", "IPC 420", "Cheating", "Mens Rea", "Economic Offence", "Commercial vs Criminal"],
  },
  {
    id: "bns-316",
    actCode: "BNS_2023",
    actName: "Bharatiya Nyaya Sanhita, 2023",
    sectionNumber: "Section 316(2) & 316(5)",
    title: "Criminal Breach of Trust (including by Banker, Merchant, Broker or Agent)",
    domain: "criminal",
    legacyEquivalent: "IPC Section 406 & 409",
    summary: "Dishonest misappropriation or conversion to own use of property entrusted in any manner or in the capacity of a banker, merchant, factor, broker, attorney or agent.",
    fullText: "Whoever commits criminal breach of trust shall be punished with imprisonment up to 5 years or fine or both u/s 316(2); and if committed by a public servant, banker, merchant, factor, broker, attorney or agent u/s 316(5), imprisonment for life or up to 10 years and fine.",
    ingredients: [
      "Entrustment of property or dominion over property",
      "Dishonest misappropriation, conversion, use, or disposal in violation of legal direction/contract",
      "Fiduciary/agency relationship for aggravated offence u/s 316(5)"
    ],
    punishmentOrRelief: "Sec 316(2): Up to 5 years / fine; Sec 316(5): Life or up to 10 years + fine",
    cognizableStatus: "Cognizable",
    bailableStatus: "Non-Bailable",
    triableBy: "Magistrate of the First Class",
    limitationPeriod: "No limitation",
    tags: ["BNS 316", "IPC 406", "IPC 409", "Entrustment", "Fiduciary", "Misappropriation"],
  },
  {
    id: "bns-336-338",
    actCode: "BNS_2023",
    actName: "Bharatiya Nyaya Sanhita, 2023",
    sectionNumber: "Section 336 & 338",
    title: "Forgery and Forgery of Valuable Security, Will, or Authority",
    domain: "criminal",
    legacyEquivalent: "IPC Section 465, 467 & 468",
    summary: "Making a false document or electronic record with intent to cause damage, support a claim, or commit fraud; aggravated when the forged document is a valuable security or authority to transfer shares/funds.",
    fullText: "Punishes making false documents or false electronic records under Sec 336 and forgery of valuable security, will, or authority to make/transfer valuable security under Sec 338.",
    ingredients: [
      "Creation of a false document or electronic record (Sec 335 BNS / 464 IPC)",
      "Intent to cause damage/injury or commit fraud or enter express/implied contract",
      "Execution/signing without authority or dishonest alteration of material part"
    ],
    punishmentOrRelief: "Sec 336(2): Up to 2 years; Sec 338: Imprisonment for life or up to 10 years + fine",
    cognizableStatus: "Non-Cognizable (336(2)) / Cognizable (338)",
    bailableStatus: "Bailable (336(2)) / Non-Bailable (338)",
    triableBy: "Magistrate of the First Class",
    limitationPeriod: "No limitation for Sec 338",
    tags: ["BNS 336", "BNS 338", "IPC 465", "IPC 467", "Forgery", "False Document"],
  },
  {
    id: "bnss-173",
    actCode: "BNSS_2023",
    actName: "Bharatiya Nagarik Suraksha Sanhita, 2023",
    sectionNumber: "Section 173",
    title: "Information in Cognizable Cases (FIR, Zero FIR & e-FIR)",
    domain: "criminal",
    legacyEquivalent: "CrPC Section 154",
    summary: "Mandates recording of every information relating to commission of a cognizable offence irrespective of territorial jurisdiction (Zero FIR) and permits electronic communication (e-FIR) confirmed by signature within 3 days.",
    fullText: "Every information relating to the commission of a cognizable offence, irrespective of the area where the offence is committed, may be given orally or by electronic communication... Preliminary inquiry (up to 14 days) permitted with DSP approval for offences punishable 3 to <7 years.",
    ingredients: [
      "Information must disclose a cognizable offence",
      "Zero FIR mandatory regardless of territorial jurisdiction",
      "e-FIR requires informant signature within 3 days",
      "Sec 173(3): Preliminary inquiry (14 days) optional with DSP permission for 3–7 yr offences",
      "Sec 173(4): Remedy to SP before approaching Magistrate u/s 175(3)"
    ],
    punishmentOrRelief: "Procedural right; remedy u/s 173(4) SP + Sec 175(3) Magistrate",
    cognizableStatus: "Procedural",
    bailableStatus: "N/A",
    triableBy: "Police / Magistrate oversight",
    limitationPeriod: "Prompt reporting expected; delay must be satisfactorily explained",
    tags: ["BNSS 173", "CrPC 154", "FIR", "Zero FIR", "e-FIR", "Preliminary Inquiry"],
  },
  {
    id: "bnss-106-107",
    actCode: "BNSS_2023",
    actName: "Bharatiya Nagarik Suraksha Sanhita, 2023",
    sectionNumber: "Section 106 & 107",
    title: "Police Power to Seize Property & Bank Account Freeze / Attachment of Proceeds of Crime",
    domain: "criminal",
    legacyEquivalent: "CrPC Section 102 (plus new Sec 107 BNSS Attachment)",
    summary: "Governs seizure of suspected stolen/offence-linked property (including cyber-fraud bank account lien/freeze) and Magistrate-approved attachment & forfeiture of proceeds of crime.",
    fullText: "Under Sec 106 BNSS, police may seize property alleged/suspected to be stolen or creating suspicion of an offence and must forthwith report seizure to the Magistrate. Under Sec 107 BNSS, police (with SP/CP approval) may apply to Magistrate for attachment of proceeds of crime with show-cause notice (14 days) to affected party.",
    ingredients: [
      "Nexus between seized bank account/property and alleged cognizable offence",
      "Mandatory prompt reporting to jurisdictional Magistrate u/s 106(3)",
      "Immovable property CANNOT be seized u/s 106 (Nevada Properties precedent)",
      "Sec 107 requires Magistrate order + opportunity of hearing before attachment"
    ],
    punishmentOrRelief: "De-freezing / Superdari application u/s 497/503 BNSS (451/457 CrPC) or Sec 528 BNSS",
    cognizableStatus: "Procedural",
    bailableStatus: "N/A",
    triableBy: "Jurisdictional Magistrate",
    limitationPeriod: "14-day show cause u/s 107 BNSS",
    tags: ["BNSS 106", "BNSS 107", "CrPC 102", "Bank Freeze", "Cyber Crime", "Superdari"],
  },
  {
    id: "bnss-482",
    actCode: "BNSS_2023",
    actName: "Bharatiya Nagarik Suraksha Sanhita, 2023",
    sectionNumber: "Section 482",
    title: "Direction for grant of bail to person apprehending arrest (Anticipatory Bail)",
    domain: "criminal",
    legacyEquivalent: "CrPC Section 438",
    summary: "Empowers High Court or Court of Session to direct release on bail in the event of arrest on accusation of a non-bailable offence, weighing nature/gravity of accusation, antecedents, flight risk, and mala fide implication.",
    fullText: "When any person has reason to believe that he may be arrested on an accusation of having committed a non-bailable offence, he may apply to the High Court or the Court of Session for a direction that in the event of such arrest, he shall be released on bail.",
    ingredients: [
      "Reasonable apprehension of arrest for a non-bailable offence",
      "Evaluation of gravity of accusation & specific role attributed",
      "Antecedents and likelihood of fleeing from justice or tampering with evidence",
      "Note: Barred for SC/ST Atrocities Act unless no prima facie case (Prathvi Raj Chauhan)"
    ],
    punishmentOrRelief: "Pre-arrest bail protection (interim & final)",
    cognizableStatus: "N/A",
    bailableStatus: "Remedy for Non-Bailable Offences",
    triableBy: "Court of Session or High Court",
    limitationPeriod: "Prior to arrest; no fixed period",
    tags: ["BNSS 482", "CrPC 438", "Anticipatory Bail", "Arrest Protection", "Sushila Aggarwal"],
  },
  {
    id: "bnss-483",
    actCode: "BNSS_2023",
    actName: "Bharatiya Nagarik Suraksha Sanhita, 2023",
    sectionNumber: "Section 483",
    title: "Special powers of High Court or Court of Session regarding Regular Bail",
    domain: "criminal",
    legacyEquivalent: "CrPC Section 439",
    summary: "Grants wide concurrent discretion to Sessions Court and High Court to grant regular bail to a person in judicial custody, or set aside/modify bail conditions.",
    fullText: "A High Court or Court of Session may direct that any person accused of an offence and in custody be released on bail, and if the offence is of the nature specified in sub-section (3) of section 480, may impose any condition necessary.",
    ingredients: [
      "Accused must be in custody (actual physical or constructive custody)",
      "Triple test: Flight risk, tampering with evidence, influencing witnesses",
      "Period of incarceration, completion of investigation/chargesheet, parity with co-accused",
      "Default bail u/s 187(3) BNSS (167(2) CrPC) is an indefeasible statutory right (60/90 days)"
    ],
    punishmentOrRelief: "Release from custody on bail bond & sureties",
    cognizableStatus: "N/A",
    bailableStatus: "Remedy for Non-Bailable Custody",
    triableBy: "Court of Session / High Court",
    limitationPeriod: "Default bail: 60 days (<10 yr offences) or 90 days (>=10 yr / death / life)",
    tags: ["BNSS 483", "CrPC 439", "Regular Bail", "Default Bail", "Triple Test"],
  },
  {
    id: "bnss-528",
    actCode: "BNSS_2023",
    actName: "Bharatiya Nagarik Suraksha Sanhita, 2023",
    sectionNumber: "Section 528",
    title: "Saving of inherent powers of High Court (Quashing of FIR / Chargesheet / Summons)",
    domain: "criminal",
    legacyEquivalent: "CrPC Section 482",
    summary: "Preserves inherent powers of the High Court to prevent abuse of the process of any Court or otherwise to secure the ends of justice, including quashing of civil disputes dressed as criminal FIRs and compounded non-heinous disputes.",
    fullText: "Nothing in this Sanhita shall be deemed to limit or affect the inherent powers of the High Court to make such orders as may be necessary to give effect to any order under this Sanhita, or to prevent abuse of the process of any Court or otherwise to secure the ends of justice.",
    ingredients: [
      "Uncontroverted allegations in FIR/complaint fail to constitute any prima facie offence (Bhajan Lal)",
      "Civil/commercial breach given criminal cloak without initial dishonest intention",
      "Proceeding is manifestly attended with mala fides or barred by express legal bar",
      "Settlement/compromise quashing for private/commercial non-heinous offences (Gian Singh / Narinder Singh)"
    ],
    punishmentOrRelief: "Quashing of FIR, Chargesheet, Summoning Order, or Stay of Investigation",
    cognizableStatus: "N/A",
    bailableStatus: "N/A",
    triableBy: "High Court only",
    limitationPeriod: "No rigid limitation; laches/delay considered",
    tags: ["BNSS 528", "CrPC 482", "Quashing", "Bhajan Lal", "Inherent Power", "High Court"],
  },
  {
    id: "bsa-63",
    actCode: "BSA_2023",
    actName: "Bharatiya Sakshya Adhiniyam, 2023",
    sectionNumber: "Section 63",
    title: "Admissibility of Electronic Records & Mandatory Hash/Certificate",
    domain: "criminal",
    legacyEquivalent: "Indian Evidence Act Section 65B",
    summary: "Governs admissibility of secondary electronic evidence (WhatsApp chats, emails, CCTV, server logs, call detail records) requiring a signed certificate + hash value (Part A & Part B Schedule) unless primary device is produced.",
    fullText: "Any information contained in an electronic record printed on paper, stored, recorded or copied in optical or magnetic media or semiconductor memory shall be deemed a document if conditions in sub-section (2) and Schedule certificate u/s 63(4) are satisfied (with hash value authentication).",
    ingredients: [
      "Certificate u/s 63(4) signed by person in charge of device/system AND an expert (Schedule Part A & B)",
      "Cryptographic Hash Value (SHA-256 / MD5 etc.) specified in Schedule",
      "Primary evidence exception if original phone/laptop/server itself is produced (Arjun Panditrao Khotkar)"
    ],
    punishmentOrRelief: "Evidentiary admissibility bar if non-compliant",
    cognizableStatus: "Evidentiary",
    bailableStatus: "N/A",
    triableBy: "All Criminal & Civil Courts",
    limitationPeriod: "Produced with evidence/trial stage",
    tags: ["BSA 63", "IEA 65B", "Electronic Evidence", "WhatsApp", "CCTV", "Hash Value"],
  },

  // ── CIVIL & COMMERCIAL & CONTRACT ──
  {
    id: "cpc-o37",
    actCode: "CPC_1908",
    actName: "Code of Civil Procedure, 1908",
    sectionNumber: "Order XXXVII Rules 1–7",
    title: "Summary Procedure for Recovery Suits (Cheques, Bills, Written Contracts)",
    domain: "civil",
    legacyEquivalent: null,
    summary: "Fast-track civil recovery procedure where defendant has no right to defend unless granted Leave to Defend upon showing a substantial or triable defence within 10 days of summons for judgment.",
    fullText: "Applies to suits upon bills of exchange, hundies, promissory notes, and suits in which plaintiff seeks only to recover a debt or liquidated demand in money payable by defendant arising on a written contract, enactment, or guarantee.",
    ingredients: [
      "Debt or liquidated sum arising from written contract, cheque, promissory note, or guarantee",
      "Defendant must enter appearance within 10 days of summons",
      "Plaintiff serves Summons for Judgment; Defendant applies for Leave to Defend within 10 days",
      "Leave refused -> immediate decree; Moonshine defence -> conditional deposit (IDBI Trusteeship)"
    ],
    punishmentOrRelief: "Fast-track money decree with pendente lite & future interest",
    cognizableStatus: "Civil",
    bailableStatus: "N/A",
    triableBy: "Civil Judge / Commercial Court",
    limitationPeriod: "3 years from date debt becomes due (Limitation Act)",
    tags: ["Order 37", "CPC", "Summary Suit", "Leave to Defend", "Money Recovery"],
  },
  {
    id: "cpc-o39",
    actCode: "CPC_1908",
    actName: "Code of Civil Procedure, 1908",
    sectionNumber: "Order XXXIX Rules 1 & 2",
    title: "Temporary Injunctions & Interlocutory Restraint Orders",
    domain: "civil",
    legacyEquivalent: null,
    summary: "Empowers civil/commercial courts to grant ad-interim or temporary injunctions restraining alienation of property, breach of contract, or injury pending disposal of suit.",
    fullText: "Court may grant temporary injunction where property in dispute is in danger of being wasted, damaged, or alienated, or defendant threatens to dispose property to defraud creditors, or to restrain breach of contract/injury.",
    ingredients: [
      "Strong Prima Facie Case (serious triable issue)",
      "Balance of Convenience in favour of applicant",
      "Irreparable Loss/Injury not compensable in money",
      "Clean hands & full disclosure of material facts (Rule 3 compliance for ex-parte)"
    ],
    punishmentOrRelief: "Ad-interim / temporary injunction; disobedience punishable under Order XXXIX Rule 2A (attachment/civil prison up to 3 months)",
    cognizableStatus: "Civil",
    bailableStatus: "N/A",
    triableBy: "Civil / Commercial Court",
    limitationPeriod: "Interlocutory during pendency of suit",
    tags: ["Order 39", "Injunction", "Stay", "Prima Facie", "Balance of Convenience"],
  },
  {
    id: "cpc-o7-r11",
    actCode: "CPC_1908",
    actName: "Code of Civil Procedure, 1908",
    sectionNumber: "Order VII Rule 11",
    title: "Rejection of Plaint at Threshold",
    domain: "civil",
    legacyEquivalent: null,
    summary: "Mandatory rejection of plaint at threshold where it discloses no cause of action, is undervalued, insufficiently stamped, or appears from plaint statements to be barred by any law (e.g., Limitation Act, Sec 12A CCA, Arbitration Sec 8).",
    fullText: "The plaint shall be rejected in the following cases: (a) where it does not disclose a cause of action; (b) undervalued; (c) insufficiently stamped; (d) where the suit appears from the statement in the plaint to be barred by any law...",
    ingredients: [
      "Only averments in the plaint and annexed documents can be examined (not written statement)",
      "Clever drafting creating illusion of cause of action can be nipped in the bud (Dahiben v. Arvindbhai)",
      "Order rejecting plaint is a 'decree' u/s 2(2) CPC -> Regular First Appeal lies"
    ],
    punishmentOrRelief: "Dismissal/rejection of suit without full trial",
    cognizableStatus: "Civil",
    bailableStatus: "N/A",
    triableBy: "Trial Court",
    limitationPeriod: "Can be raised at any stage of suit",
    tags: ["Order 7 Rule 11", "Rejection of Plaint", "Limitation Bar", "Threshold Dismissal"],
  },
  {
    id: "ica-27",
    actCode: "ICA_1872",
    actName: "Indian Contract Act, 1872",
    sectionNumber: "Section 27",
    title: "Agreement in Restraint of Trade Void (Non-Compete Clauses)",
    domain: "commercial",
    legacyEquivalent: null,
    summary: "Every agreement by which anyone is restrained from exercising a lawful profession, trade or business of any kind is to that extent void, except sale of goodwill.",
    fullText: "Every agreement by which any one is restrained from exercising a lawful profession, trade or business of any kind, is to that extent void. Exception 1: Saving of agreement not to carry on business of which goodwill is sold.",
    ingredients: [
      "During subsistence of employment/franchise: reasonable negative covenants ARE enforceable (Niranjan Shankar Golikari)",
      "Post-termination non-compete: VOID u/s 27 even if reasonable or limited in time/geography (Percept D'Mark)",
      "Confidentiality, IP protection & non-solicitation of trade secrets survive if not disguised restraint of trade"
    ],
    punishmentOrRelief: "Clause declared void & unenforceable; injunction denied post-termination",
    cognizableStatus: "Civil / Commercial",
    bailableStatus: "N/A",
    triableBy: "Civil / Commercial Court / Arbitral Tribunal",
    limitationPeriod: "3 years from breach",
    tags: ["Section 27", "Non-Compete", "Restraint of Trade", "Employment", "Agreement Vetting"],
  },
  {
    id: "ica-74",
    actCode: "ICA_1872",
    actName: "Indian Contract Act, 1872",
    sectionNumber: "Section 73 & 74",
    title: "Compensation for Breach & Liquidated Damages / Penalty",
    domain: "commercial",
    legacyEquivalent: null,
    summary: "Damages cannot exceed the named liquidated sum; party must still prove actual loss unless loss is impossible/difficult to prove and the named sum is a genuine pre-estimate of damages (not a penalty).",
    fullText: "When a contract has been broken, if a sum is named in the contract as the amount to be paid in case of such breach, or if the contract contains any other stipulation by way of penalty, the party complaining of the breach is entitled, whether or not actual damage or loss is proved to have been caused thereby, to receive reasonable compensation not exceeding the amount so named.",
    ingredients: [
      "Section 73: Direct/natural consequences + mitigation duty; remote/indirect damages barred",
      "Section 74: Named sum is an upper ceiling, NOT automatic entitlement",
      "Proof of actual loss required wherever loss can be proved (Kailash Nath v. DDA)",
      "Genuine pre-estimate vs unconscionable penalty distinction"
    ],
    punishmentOrRelief: "Reasonable compensation capped at liquidated damages figure",
    cognizableStatus: "Civil / Commercial",
    bailableStatus: "N/A",
    triableBy: "Commercial Court / Arbitral Tribunal",
    limitationPeriod: "3 years from breach",
    tags: ["Section 74", "Liquidated Damages", "Penalty", "Breach of Contract", "Kailash Nath"],
  },
  {
    id: "nia-138",
    actCode: "NIA_1881",
    actName: "Negotiable Instruments Act, 1881",
    sectionNumber: "Section 138, 141 & 142",
    title: "Dishonour of Cheque for Insufficiency of Funds & Vicarious Director Liability",
    domain: "commercial",
    legacyEquivalent: null,
    summary: "Quasi-criminal remedy for cheque dishonour against legally enforceable debt/liability subject to strict statutory timelines (3 months presentation, 30 days notice, 15 days cure period, 30 days complaint) and Sec 143A interim 20% compensation.",
    fullText: "Where any cheque drawn by a person on an account maintained by him for discharge of any debt or other liability is returned unpaid for insufficiency of funds or exceeding arrangement, such person shall be deemed to have committed an offence punishable up to 2 years or twice cheque amount.",
    ingredients: [
      "Cheque presented within 3 months (validity period)",
      "Statutory Demand Notice in writing within 30 days of receiving bank return memo",
      "Drawer fails to pay within 15 days of receipt of notice",
      "Complaint filed before Magistrate within 1 month from expiry of 15-day grace period",
      "Sec 141: Specific averment that accused director was in charge of & responsible for day-to-day business"
    ],
    punishmentOrRelief: "Imprisonment up to 2 years, or fine up to twice cheque amount, or both; Sec 143A up to 20% interim compensation",
    cognizableStatus: "Non-Cognizable (Private Complaint)",
    bailableStatus: "Bailable",
    triableBy: "JMFC / Metropolitan Magistrate",
    limitationPeriod: "Strict 30d Notice -> 15d Pay Window -> 30d Complaint (delay condonable u/s 142(1)(b) proviso)",
    tags: ["NI Act 138", "Cheque Bounce", "Section 141", "Interim Compensation", "Demand Notice"],
  },
  {
    id: "arb-9-11-34",
    actCode: "ARB_1996",
    actName: "Arbitration and Conciliation Act, 1996",
    sectionNumber: "Section 9, 11, 21 & 34",
    title: "Interim Measures, Appointment of Arbitrator, Invocation & Setting Aside Award",
    domain: "arbitration",
    legacyEquivalent: null,
    summary: "Governs urgent interim relief from Court (Sec 9), Court appointment of arbitrator on failure of mechanism (Sec 11), commencement notice (Sec 21), and narrow grounds for challenging arbitral award (Sec 34) within 3 months + max 30 days.",
    fullText: "Section 21 commences arbitration on receipt of invocation notice. Section 9 allows interim protection before/during/post award (subject to 90-day commencement rule). Section 34 limits challenge to patent illegality (domestic), public policy, incapacity, or natural justice violations.",
    ingredients: [
      "Valid arbitration agreement u/s 7 (unstamped agreements valid for Sec 11 per 7-Judge Bench In Re: Interplay)",
      "Section 21 Notice mandatory to stop limitation & trigger Sec 11",
      "Section 34 limitation: 3 months from receipt of signed award + max 30 days condonable (NO Sec 5 Limitation Act beyond 120 days)",
      "Seat determines supervisory High Court jurisdiction (BGS SGS Soma)"
    ],
    punishmentOrRelief: "Interim injunction/security, arbitrator appointment, or setting aside award",
    cognizableStatus: "Commercial",
    bailableStatus: "N/A",
    triableBy: "Commercial Court / High Court / Supreme Court (ICA)",
    limitationPeriod: "Sec 11: 3 years from Sec 21 failure; Sec 34: 3 months + 30 days hard cap",
    tags: ["Arbitration", "Section 9", "Section 11", "Section 34", "Seat vs Venue"],
  },
  {
    id: "ibc-7-9",
    actCode: "IBC_2016",
    actName: "Insolvency and Bankruptcy Code, 2016",
    sectionNumber: "Section 7, 8 & 9",
    title: "Corporate Insolvency Resolution Process (Financial & Operational Creditors)",
    domain: "insolvency",
    legacyEquivalent: null,
    summary: "Enables Financial Creditors (Sec 7) and Operational Creditors (Sec 8/9 after 10-day Form 3/4 demand notice) to trigger CIRP before NCLT for corporate defaults >= ₹1 Crore, provided no pre-existing dispute exists for operational debt.",
    fullText: "Default threshold ₹1 Crore (Sec 4). Operational creditor must serve 10-day Demand Notice u/s 8 before filing Sec 9 petition; existence of genuine pre-existing dispute defeats Sec 9 (Mobilox Innovations). Financial creditor u/s 7 needs debt + default proof.",
    ingredients: [
      "Minimum default of ₹1 Crore against a Corporate Debtor",
      "Sec 8 Demand Notice (10 days) mandatory for Operational Creditors",
      "No pre-existing dispute raised before demand notice for Sec 9",
      "Limitation: 3 years from date of default (Art 137 Limitation Act; Sec 18 acknowledgment extends)"
    ],
    punishmentOrRelief: "Admission into CIRP, Sec 14 Moratorium & Resolution Professional takeover",
    cognizableStatus: "Insolvency",
    bailableStatus: "N/A",
    triableBy: "NCLT -> Appeal to NCLAT (30 + 15 days)",
    limitationPeriod: "3 years from default (Art 137 Limitation Act)",
    tags: ["IBC", "NCLT", "Section 7", "Section 9", "Pre-existing Dispute", "Demand Notice"],
  },
  {
    id: "const-226",
    actCode: "CONST_INDIA",
    actName: "Constitution of India",
    sectionNumber: "Article 226 & 227",
    title: "Writ Jurisdiction & Supervisory Jurisdiction of High Courts",
    domain: "constitutional",
    legacyEquivalent: null,
    summary: "Empowers High Courts to issue writs (Habeas Corpus, Mandamus, Certiorari, Prohibition, Quo Warranto) against State/statutory authorities for Fundamental Rights or any other legal right, plus Art 227 supervisory jurisdiction over subordinate courts/tribunals.",
    fullText: "Every High Court shall have power, throughout the territories in relation to which it exercises jurisdiction, to issue to any person or authority, including in appropriate cases, any Government, directions, orders or writs...",
    ingredients: [
      "Respondent must be 'State' (Art 12) or discharging a public duty",
      "Whirlpool exceptions bypass alternative remedy bar: (1) Fundamental Right violation, (2) Violation of Principles of Natural Justice, (3) Order wholly without jurisdiction, (4) Challenge to vires of statute",
      "Territorial nexus: Cause of action wholly or partly arises within State (Art 226(2))"
    ],
    punishmentOrRelief: "Quashing of arbitrary administrative/quasi-judicial orders, stay, or mandamus",
    cognizableStatus: "Constitutional",
    bailableStatus: "N/A",
    triableBy: "High Court",
    limitationPeriod: "No fixed statutory limitation; undue unexplained delay/laches scrutinized",
    tags: ["Article 226", "Writ Petition", "Natural Justice", "Whirlpool", "Certiorari", "Mandamus"],
  },
  {
    id: "sebi-15t",
    actCode: "SEBI_1992",
    actName: "SEBI Act, 1992",
    sectionNumber: "Section 11B & 15T",
    title: "SEBI Directions, Adjudication & Appeal to Securities Appellate Tribunal (SAT)",
    domain: "regulatory",
    legacyEquivalent: null,
    summary: "Governs remedial/preventive directions by SEBI u/s 11B and statutory appeal to SAT u/s 15T within 45 days against SEBI Adjudicating Officer, Whole-Time Member, or Stock Exchange orders.",
    fullText: "Any person aggrieved by an order of the Board or by an order made by an adjudicating officer under this Act may prefer an appeal to a Securities Appellate Tribunal having jurisdiction in the matter within a period of forty-five days from the date on which a copy of the order is received.",
    ingredients: [
      "Copy of impugned SEBI / Exchange / Depository order",
      "45-day filing limitation from receipt of order (condonable on sufficient cause)",
      "Pre-deposit / interim stay plea demonstrating prima facie error & balance of convenience",
      "Further appeal to Supreme Court u/s 15Z within 60 days solely on question of law"
    ],
    punishmentOrRelief: "Stay/quashing of disgorgement, debarment, or monetary penalty",
    cognizableStatus: "Regulatory",
    bailableStatus: "N/A",
    triableBy: "SAT (Mumbai) -> Supreme Court u/s 15Z",
    limitationPeriod: "45 days from order receipt (SAT); 60 days to SC",
    tags: ["SEBI", "SAT", "Section 15T", "Section 11B", "Show Cause Notice", "Securities Law"],
  },
];

const GOLDEN_PRECEDENTS: GoldenPrecedent[] = [
  {
    id: "prec-bhajan-lal",
    caseTitle: "State of Haryana v. Bhajan Lal",
    citation: "1992 Supp (1) SCC 335",
    equivalentCitations: ["AIR 1992 SC 604", "1992 Cri LJ 527"],
    court: "Supreme Court of India",
    benchStrength: "2-Judge Bench",
    judgementDate: "1990-11-21",
    domain: "criminal",
    statutesInvoked: ["BNSS 528 / CrPC 482", "Article 226"],
    ratioDecidendi: "High Courts may exercise inherent power u/s 482 CrPC (now Sec 528 BNSS) or Art 226 to quash an FIR/criminal proceeding falling under 7 illustrative categories, including where allegations taken at face value do not constitute any offence or where proceedings are manifestly mala fide.",
    headnotes: "Lays down the authoritative 7-point test for quashing of criminal proceedings at the threshold while cautioning that power must be exercised sparingly.",
    treatmentStatus: "followed",
    citedByCount: 18400,
    keyPrinciples: [
      "Category 1: Uncontroverted allegations in FIR do not prima facie constitute any offence",
      "Category 3: Uncontroverted allegations & evidence do not disclose commission of any offence",
      "Category 5: Allegations so absurd and inherently improbable that no prudent person can reach just conclusion",
      "Category 7: Criminal proceeding manifestly attended with mala fide / ulterior motive for wreaking vengeance"
    ],
  },
  {
    id: "prec-arnesh-kumar",
    caseTitle: "Arnesh Kumar v. State of Bihar",
    citation: "(2014) 8 SCC 273",
    equivalentCitations: ["AIR 2014 SC 2756"],
    court: "Supreme Court of India",
    benchStrength: "2-Judge Bench",
    judgementDate: "2014-07-02",
    domain: "criminal",
    statutesInvoked: ["BNSS 35(3) / CrPC 41A", "BNS 85 / IPC 498A"],
    ratioDecidendi: "In all offences punishable with imprisonment up to 7 years, police officers shall not automatically arrest the accused without recording written reasons and serving a mandatory Notice of Appearance u/s 41A CrPC (now Sec 35(3) BNSS).",
    headnotes: "Mandatory checklist before arrest for <=7 year offences; Magistrate cannot mechanically authorize detention; contempt & departmental action against erring officers.",
    treatmentStatus: "followed",
    citedByCount: 14200,
    keyPrinciples: [
      "No automatic arrest for offences punishable <= 7 years (including cheating u/s 318(4) BNS)",
      "Mandatory Sec 35(3) BNSS / 41A CrPC notice within 2 weeks of FIR",
      "Magistrate must verify checklist compliance before remanding to custody"
    ],
  },
  {
    id: "prec-sushila-aggarwal",
    caseTitle: "Sushila Aggarwal v. State (NCT of Delhi)",
    citation: "(2020) 5 SCC 1",
    equivalentCitations: ["AIR 2020 SC 831"],
    court: "Supreme Court of India",
    benchStrength: "5-Judge Constitution Bench",
    judgementDate: "2020-01-29",
    domain: "criminal",
    statutesInvoked: ["BNSS 482 / CrPC 438"],
    ratioDecidendi: "Anticipatory bail protection should not invariably be limited to a fixed period (such as until filing of chargesheet) and can normally continue until the end of the trial unless special circumstances justify time-limited conditions.",
    headnotes: "Resolved conflict between Salauddin and Siddharam Satlingappa; clarifies anticipatory bail does not hamper police custodial interrogation if conditions are imposed.",
    treatmentStatus: "good_law",
    citedByCount: 6800,
    keyPrinciples: [
      "Anticipatory bail need not expire on filing of chargesheet",
      "Courts may impose restrictive conditions considering gravity and investigation needs",
      "Special conditions must be grounded in specific case facts, not routine formulae"
    ],
  },
  {
    id: "prec-satender-antil",
    caseTitle: "Satender Kumar Antil v. CBI",
    citation: "(2022) 10 SCC 51",
    equivalentCitations: ["2022 SCC OnLine SC 825"],
    court: "Supreme Court of India",
    benchStrength: "2-Judge Bench",
    judgementDate: "2022-07-11",
    domain: "criminal",
    statutesInvoked: ["BNSS 480 / CrPC 437", "BNSS 483 / CrPC 439", "BNSS 35 / CrPC 41"],
    ratioDecidendi: "Bail is the rule and jail is the exception; where the accused was not arrested during investigation and cooperated, courts should ordinarily grant bail upon appearance after chargesheet without insisting on judicial custody.",
    headnotes: "Categorized offences (A, B, C, D) and issued binding directions across trial courts & High Courts to decide regular bail applications expeditiously.",
    treatmentStatus: "followed",
    citedByCount: 9500,
    keyPrinciples: [
      "Category A (<=7 yrs): Appearance via summons, bail without custody if cooperated during probe",
      "Violation of Sec 41/41A (Sec 35 BNSS) entitles accused to bail",
      "Bail applications to be decided within 2 weeks; anticipatory bail within 6 weeks"
    ],
  },
  {
    id: "prec-arjun-panditrao",
    caseTitle: "Arjun Panditrao Khotkar v. Kailash Kushanrao Gorantyal",
    citation: "(2020) 7 SCC 1",
    equivalentCitations: ["AIR 2020 SC 4908"],
    court: "Supreme Court of India",
    benchStrength: "3-Judge Bench",
    judgementDate: "2020-07-14",
    domain: "criminal",
    statutesInvoked: ["BSA 63 / IEA 65B"],
    ratioDecidendi: "A certificate under Section 65B(4) (now Sec 63(4) BSA with hash value) is a mandatory condition precedent to admissibility of secondary electronic evidence; exempted only when the owner of the original primary device steps into the witness box and proves the original.",
    headnotes: "Overruled Shafhi Mohammad; affirmed Anvar P.V.; directed courts to summon certificate if party took all possible steps and authority refused.",
    treatmentStatus: "good_law",
    citedByCount: 5100,
    keyPrinciples: [
      "Sec 65B(4) / BSA 63(4) certificate mandatory for secondary electronic records",
      "Primary evidence (original phone/server) does not need certificate",
      "Trial Court can direct third-party telecom/platform to produce certificate if party cannot obtain it"
    ],
  },
  {
    id: "prec-dashrath-rathod",
    caseTitle: "Dashrath Rupsingh Rathod v. State of Maharashtra",
    citation: "(2014) 9 SCC 129",
    equivalentCitations: ["AIR 2014 SC 3519"],
    court: "Supreme Court of India",
    benchStrength: "3-Judge Bench",
    judgementDate: "2014-08-01",
    domain: "commercial",
    statutesInvoked: ["NI Act 138", "NI Act 142(2)"],
    ratioDecidendi: "Held territorial jurisdiction u/s 138 NI Act lies strictly where the drawee bank dishonours the cheque. STATUTORILY OVERRULED by NI (Amendment) Act, 2015 inserting Sec 142(2) — jurisdiction now lies at the payee's collecting bank branch (for account payee cheques).",
    headnotes: "CITATOR ALERT: No longer good law post-2015 legislative amendment; always cite Sec 142(2) NI Act and Bridgestone India (2016) 2 SCC 75.",
    treatmentStatus: "overruled",
    citedByCount: 4300,
    keyPrinciples: [
      "OVERRULED by NI (Amendment) Act, 2015 (Sec 142(2))",
      "Current law: Jurisdiction lies where payee maintains bank account (collecting bank) for account-payee cheques"
    ],
  },
  {
    id: "prec-sms-pharma",
    caseTitle: "SMS Pharmaceuticals Ltd. v. Neeta Bhalla",
    citation: "(2005) 8 SCC 89",
    equivalentCitations: ["AIR 2005 SC 3512"],
    court: "Supreme Court of India",
    benchStrength: "3-Judge Bench",
    judgementDate: "2005-09-20",
    domain: "commercial",
    statutesInvoked: ["NI Act 138", "NI Act 141"],
    ratioDecidendi: "To fasten vicarious criminal liability u/s 141 NI Act, the complaint must contain specific averments showing how and in what manner the accused director was in charge of and responsible for the conduct of the company's business at the time of the offence.",
    headnotes: "Managing Director and signatory are deemed liable; non-executive/independent directors cannot be prosecuted on bald assertions.",
    treatmentStatus: "followed",
    citedByCount: 7200,
    keyPrinciples: [
      "Specific statutory averment u/s 141 mandatory in complaint",
      "Non-signatory / independent directors shielded absent specific operational role",
      "Signatory & Managing Director cannot seek threshold quashing on lack of averment"
    ],
  },
  {
    id: "prec-idbi-hubtown",
    caseTitle: "IDBI Trusteeship Services Ltd. v. Hubtown Ltd.",
    citation: "(2017) 1 SCC 568",
    equivalentCitations: ["AIR 2016 SC 5321"],
    court: "Supreme Court of India",
    benchStrength: "2-Judge Bench",
    judgementDate: "2016-11-15",
    domain: "civil",
    statutesInvoked: ["CPC Order XXXVII Rule 3"],
    ratioDecidendi: "Restated governing principles for Leave to Defend in Order XXXVII Summary Suits: unconditional leave where substantial defence is shown; conditional deposit where defence is plausible but doubtful; refusal where defence is frivolous or moonshine.",
    headnotes: "Modified Mechelec Engineers to align with the 1976 CPC amendment; requires deposit of admitted amount before leave.",
    treatmentStatus: "good_law",
    citedByCount: 3900,
    keyPrinciples: [
      "Substantial/fair triable defence -> Unconditional leave",
      "Doubtful/plausible defence -> Conditional leave with security/deposit",
      "Frivolous/moonshine defence -> Leave refused, plaintiff entitled to immediate judgment"
    ],
  },
  {
    id: "prec-patil-automation",
    caseTitle: "Patil Automation Pvt. Ltd. v. Rakheja Engineers Pvt. Ltd.",
    citation: "(2022) 10 SCC 1",
    equivalentCitations: ["2022 SCC OnLine SC 1028"],
    court: "Supreme Court of India",
    benchStrength: "2-Judge Bench",
    judgementDate: "2022-08-17",
    domain: "commercial",
    statutesInvoked: ["Commercial Courts Act 2015 Sec 12A", "CPC Order VII Rule 11"],
    ratioDecidendi: "Section 12A of the Commercial Courts Act, 2015 (pre-institution mediation) is MANDATORY for commercial suits not contemplating urgent interim relief; non-compliance warrants rejection of plaint under Order VII Rule 11 CPC.",
    headnotes: "Prospectively effective from 20-08-2022; Yamini Manohar (2024) clarified courts examine plaint holistically to detect sham urgent relief pleas.",
    treatmentStatus: "good_law",
    citedByCount: 2400,
    keyPrinciples: [
      "Sec 12A pre-institution mediation is mandatory, not directory",
      "Plain failure without urgent interim relief -> Plaint rejected u/O VII R 11",
      "Urgent interim relief plea must be genuine, not a device to bypass Sec 12A"
    ],
  },
  {
    id: "prec-mobilox",
    caseTitle: "Mobilox Innovations Pvt. Ltd. v. Kirusa Software Pvt. Ltd.",
    citation: "(2018) 1 SCC 353",
    equivalentCitations: ["AIR 2017 SC 4532"],
    court: "Supreme Court of India",
    benchStrength: "2-Judge Bench",
    judgementDate: "2017-09-21",
    domain: "insolvency",
    statutesInvoked: ["IBC Sec 8", "IBC Sec 9"],
    ratioDecidendi: "In an Operational Creditor petition u/s 9 IBC, NCLT must reject the application if a genuine pre-existing dispute existed before receipt of the Sec 8 demand notice, provided the dispute is a 'plausible contention' and not a patently feeble legal argument.",
    headnotes: "NCLT need not conduct a civil trial on merits of the dispute at admission stage—only verify whether a real dispute existed prior to demand notice.",
    treatmentStatus: "followed",
    citedByCount: 6400,
    keyPrinciples: [
      "Dispute must exist PRIOR to Sec 8 Demand Notice",
      "Test is 'plausible contention requiring further investigation', not final proof",
      "IBC is not a debt recovery forum for disputed operational claims"
    ],
  },
  {
    id: "prec-kailash-nath",
    caseTitle: "Kailash Nath Associates v. DDA",
    citation: "(2015) 4 SCC 136",
    equivalentCitations: ["2015 SCC OnLine SC 19"],
    court: "Supreme Court of India",
    benchStrength: "2-Judge Bench",
    judgementDate: "2015-01-09",
    domain: "commercial",
    statutesInvoked: ["Indian Contract Act Sec 74"],
    ratioDecidendi: "Under Section 74 of the Contract Act, proof of actual damage or loss is a sine qua non for claiming liquidated damages unless it is impossible or difficult to prove loss and the named sum represents a genuine pre-estimate of loss.",
    headnotes: "Harmonizes Fateh Chand and ONGC v. Saw Pipes; prohibits windfall forfeiture when no loss occurred.",
    treatmentStatus: "followed",
    citedByCount: 4100,
    keyPrinciples: [
      "Named liquidated sum is only a ceiling, not automatic entitlement",
      "Where loss can be proved, claimant must prove actual loss",
      "Forfeiture of earnest money without breach or loss is arbitrary"
    ],
  },
  {
    id: "prec-bgs-sgs",
    caseTitle: "BGS SGS Soma JV v. NHPC Ltd.",
    citation: "(2020) 4 SCC 234",
    equivalentCitations: ["2019 SCC OnLine SC 1585"],
    court: "Supreme Court of India",
    benchStrength: "3-Judge Bench",
    judgementDate: "2019-12-10",
    domain: "arbitration",
    statutesInvoked: ["Arbitration & Conciliation Act 1996 Sec 20 & 34"],
    ratioDecidendi: "Whenever an arbitration clause designates a 'venue' of arbitration without specifying a different 'seat' and without significant contrary indicia, the chosen venue is the juridical seat of arbitration conferring exclusive supervisory jurisdiction on courts at that seat.",
    headnotes: "Clarified BALCO and overruled Hardy Exploration on venue-as-seat test.",
    treatmentStatus: "followed",
    citedByCount: 3600,
    keyPrinciples: [
      "Bright-line test: Named 'venue' = juridical 'seat' absent contrary indicia",
      "Seat court has exclusive jurisdiction over Sec 9, 11, and 34 applications"
    ],
  },
  {
    id: "prec-whirlpool",
    caseTitle: "Whirlpool Corporation v. Registrar of Trade Marks",
    citation: "(1998) 8 SCC 1",
    equivalentCitations: ["AIR 1999 SC 22"],
    court: "Supreme Court of India",
    benchStrength: "2-Judge Bench",
    judgementDate: "1998-10-26",
    domain: "constitutional",
    statutesInvoked: ["Constitution of India Art 226"],
    ratioDecidendi: "Availability of an alternative statutory remedy does not operate as an absolute bar to High Court writ jurisdiction under Art 226 in at least three contingencies: (i) enforcement of Fundamental Rights, (ii) violation of Principles of Natural Justice, or (iii) where the order/proceedings are wholly without jurisdiction or the vires of an Act is challenged.",
    headnotes: "Cornerstone precedent cited in tax, SEBI, and administrative writ petitions to bypass appellate pre-deposit bars.",
    treatmentStatus: "followed",
    citedByCount: 15800,
    keyPrinciples: [
      "Alternative remedy is a rule of self-restraint, not a jurisdictional bar",
      "Breach of Audi Alteram Partem (Natural Justice) opens Art 226 directly",
      "Lack of inherent jurisdiction or challenge to statute vires bypasses appeal"
    ],
  },
];

const GOLDEN_PLAYBOOKS: GoldenPlaybook[] = [
  {
    id: "pb-anticipatory-bail",
    playbookCode: "CRIM_ANTICIPATORY_BAIL",
    title: "Anticipatory & Regular Bail Strategy (BNSS Sec 482 / 483)",
    domain: "criminal",
    subCategory: "Bail & Arrest Protection",
    applicableFor: "accused",
    jurisdictionForum: "Court of Session (first instance normally) -> High Court (concurrent u/s 482/483 BNSS)",
    limitationSummary: "Pre-arrest (BNSS 482); Default bail u/s 187(3) BNSS: 60 days (<10 yr) or 90 days (>=10 yr)",
    statutesInvolved: ["BNSS 482 (CrPC 438)", "BNSS 483 (CrPC 439)", "BNSS 35(3) (CrPC 41A)", "BNSS 187(3) (CrPC 167(2))"],
    essentialElements: [
      "Establish reasonable apprehension of arrest in a non-bailable offence (FIR copy / Sec 35(3) notice / complaint)",
      "Demonstrate documentary / civil nature of dispute or absence of mens rea at inception",
      "Show deep roots in society, clean antecedents, and full readiness to join investigation",
      "Distinguish specific overt act attributed to applicant vs co-accused (parity)"
    ],
    proceduralSteps: [
      "Obtain certified/web copy of FIR (Sec 173 BNSS) and check maximum punishment (<=7 yrs triggers Arnesh Kumar / Sec 35(3) protection).",
      "Move urgent Anticipatory Bail u/s 482 BNSS before Sessions Court with interim protection prayer ('No Coercive Steps').",
      "If Sessions rejects, file before High Court with Sessions order + cooperation proof.",
      "If arrested, verify grounds of arrest in writing (Pankaj Bansal / Prabir Purkayastha) and remand checklist u/s 35 BNSS; seek regular bail u/s 483 BNSS."
    ],
    evidenceChecklist: [
      "Copy of FIR / Complaint & Sec 35(3) BNSS Notice",
      "Contracts, invoices, bank statements showing commercial/civil transaction",
      "Medical records / age / clean criminal record affidavit",
      "Proof of fixed residence and employment/practice"
    ],
    defenseOrCounterAngles: [
      "Prosecution will argue custodial interrogation is required for recovery of money/devices — counter with readiness to deposit disputed security or hand over devices under Sec 63 BSA.",
      "Check statutory bars (SC/ST Act Sec 18, PMLA Sec 45 twin conditions, NDPS Sec 37)."
    ],
    commonPitfalls: [
      "Approaching High Court directly without exceptional reasons bypassed Sessions Court.",
      "Failing to annex proof of prior cooperation with IO.",
      "Ignoring PMLA/Special Act twin-bail conditions."
    ],
    linkedCitations: ["(2020) 5 SCC 1", "(2014) 8 SCC 273", "(2022) 10 SCC 51"],
  },
  {
    id: "pb-fir-quashing",
    playbookCode: "CRIM_FIR_QUASHING",
    title: "FIR / Chargesheet Quashing & Stay of Investigation (BNSS Sec 528)",
    domain: "criminal",
    subCategory: "Quashing & Inherent Jurisdiction",
    applicableFor: "accused",
    jurisdictionForum: "High Court (Criminal Miscellaneous / Writ Petition u/s 528 BNSS r/w Art 226)",
    limitationSummary: "No fixed limitation; file promptly before chargesheet/framing of charge",
    statutesInvolved: ["BNSS 528 (CrPC 482)", "Constitution Art 226", "BNS 318 / 316"],
    essentialElements: [
      "Map allegations strictly against Bhajan Lal 7 categories",
      "Prove dispute is purely civil/commercial (breach of contract, unpaid invoice, partnership dispute) without initial fraudulent intent",
      "Demonstrate unimpeachable, sterling-quality public documents demolishing prosecution story (Rajiv Thapar)"
    ],
    proceduralSteps: [
      "Extract exact paragraphs of FIR/complaint and tabulate missing statutory ingredients of each invoked BNS section.",
      "Draft Sec 528 BNSS petition praying for quashing + interim stay of coercive steps / chargesheet filing.",
      "If matter is settled between parties in non-heinous compoundable/private dispute, file Joint Compromise Affidavit for settlement quashing."
    ],
    evidenceChecklist: [
      "Certified copy of FIR, Chargesheet, and Summoning Order",
      "Executed agreements, arbitration notice, or pending civil suit pleadings showing civil nature",
      "Sterling quality uncontroverted documents (MCA filings, bank UTRs, registered deeds)"
    ],
    defenseOrCounterAngles: [
      "State/Complainant will argue mini-trial cannot be held u/s 528 BNSS (Neeharika Infrastructure) — keep arguments restricted to face-value reading of FIR + sterling uncontroverted docs."
    ],
    commonPitfalls: [
      "Relying on disputed defence documents that require trial evidence.",
      "Delaying petition until trial witnesses are examined."
    ],
    linkedCitations: ["1992 Supp (1) SCC 335", "(2022) 10 SCC 51"],
  },
  {
    id: "pb-cyber-freeze",
    playbookCode: "CRIM_CYBER_BANK_FREEZE",
    title: "Cyber Crime / Bank Account Lien & De-Freezing (BNSS Sec 106 / 497)",
    domain: "criminal",
    subCategory: "Bank Freeze & Asset Release",
    applicableFor: "both",
    jurisdictionForum: "Jurisdictional Judicial Magistrate (Sec 497/503 BNSS) or High Court Writ (Art 226)",
    limitationSummary: "Urgent filing recommended; check IO compliance u/s 106(3) BNSS",
    statutesInvolved: ["BNSS 106 (CrPC 102)", "BNSS 107", "BNSS 497/503 (CrPC 451/457)", "IT Act 2000", "Art 226"],
    essentialElements: [
      "Verify whether entire account is frozen vs only disputed lien amount (disputed amount marking is standard)",
      "Check if IO reported seizure forthwith to Magistrate u/s 106(3) BNSS",
      "Establish bona fide business/trading consideration for credited funds (e.g., invoice/P2P trade/SEBI-compliant transaction)"
    ],
    proceduralSteps: [
      "Obtain Cyber Cell acknowledgement / NCRP complaint number & bank freeze intimation letter.",
      "Serve representation to IO + Bank seeking restriction of freeze strictly to the disputed transaction amount rather than entire account balance.",
      "Move Superdari / De-freeze application u/s 497/503 BNSS before jurisdictional Magistrate, or Art 226 Writ in High Court if multi-state cyber cells froze account without notice."
    ],
    evidenceChecklist: [
      "Bank freeze email/letter with NCRP / Crime Number",
      "KYC, GST invoices, delivery proofs, or brokerage contract notes proving legitimate consideration",
      "Bank statement highlighting the exact disputed credit"
    ],
    defenseOrCounterAngles: [
      "IO may object that money trail investigation is ongoing — offer indemnity bond/lien strictly on disputed sum so rest of business account operates."
    ],
    commonPitfalls: [
      "Filing in local Magistrate Court when freeze originated from another State's Cyber Police Station (High Court Art 226(2) often faster if part cause of action arose locally)."
    ],
    linkedCitations: ["(1998) 8 SCC 1"],
  },
  {
    id: "pb-ni-138",
    playbookCode: "COMM_NI_138_CHEQUE",
    title: "Cheque Dishonour Prosecution & Defence (NI Act Sec 138 / 141)",
    domain: "commercial",
    subCategory: "Negotiable Instruments",
    applicableFor: "both",
    jurisdictionForum: "JMFC / Metropolitan Magistrate where Payee maintains collecting bank (Sec 142(2))",
    limitationSummary: "3 months cheque validity -> 30d Demand Notice -> 15d Pay Window -> 30d Complaint",
    statutesInvolved: ["NI Act Sec 138", "NI Act Sec 139", "NI Act Sec 141", "NI Act Sec 142(2)", "NI Act Sec 143A"],
    essentialElements: [
      "Legally enforceable debt or liability on date of presentation (security cheque defence if liability not crystallized)",
      "Strict compliance with 30d-15d-30d statutory dates + proof of service",
      "For company drawers: specific Sec 141 averment against active directors"
    ],
    proceduralSteps: [
      "Complainant: Issue Registered AD + Speed Post + Email Demand Notice within 30 days of Return Memo; wait full 15 clear days from delivery before filing complaint within next 30 days; apply for 20% interim compensation u/s 143A.",
      "Accused/Defence: Send detailed Reply Notice within 15 days disputing liability; check time-barred debt, blank security cheque misuse, or lack of Sec 141 role for quashing u/s 528 BNSS."
    ],
    evidenceChecklist: [
      "Original dishonoured cheque & stamped Bank Return Memo",
      "Statutory Demand Notice, postal receipts & India Post tracking / AD card",
      "Underlying loan agreement / ledger / GST invoices & Sec 63 BSA certificate for email/WhatsApp"
    ],
    defenseOrCounterAngles: [
      "Accused can rebut Sec 139 presumption on 'preponderance of probabilities' via cross-examination without stepping into witness box (Rangappa / Basalingappa)."
    ],
    commonPitfalls: [
      "Filing complaint BEFORE expiry of 15 days from notice receipt (premature complaint is fatal — Yogendra Pratap Singh).",
      "Omitting Sec 141 operational averments against directors.",
      "Citing overruled Dashrath Rupsingh Rathod instead of Sec 142(2)."
    ],
    linkedCitations: ["(2005) 8 SCC 89", "(2014) 9 SCC 129"],
  },
  {
    id: "pb-summary-suit",
    playbookCode: "CIVIL_SUMMARY_SUIT_RECOVERY",
    title: "Commercial / Civil Money Recovery & Order XXXVII Summary Suit",
    domain: "civil",
    subCategory: "Debt & Contract Recovery",
    applicableFor: "both",
    jurisdictionForum: "Commercial Court (if >= ₹3 Lakhs & commercial dispute) else Civil Court",
    limitationSummary: "3 years from default/invoice due date (Limitation Act); Sec 12A mediation mandatory if commercial without urgent relief",
    statutesInvolved: ["CPC Order XXXVII", "Commercial Courts Act Sec 2(1)(c) & 12A", "Indian Contract Act Sec 73/74", "CPC Order VII Rule 11"],
    essentialElements: [
      "Written contract, admitted ledger/balance confirmation, invoice, or negotiable instrument with liquidated sum",
      "Compliance with Sec 12A Commercial Courts pre-institution mediation (Patil Automation)",
      "No unliquidated damages claim mixed into Order XXXVII plaint"
    ],
    proceduralSteps: [
      "Send formal Legal Demand Notice claiming principal + contractual interest.",
      "If Commercial Dispute (>= ₹3 Lakhs) and no urgent interim attachment (Order XXXVIII Rule 5), complete Sec 12A Mediation application first.",
      "File Summary Suit u/O XXXVII CPC; after defendant enters appearance (10d), serve Summons for Judgment; oppose Leave to Defend citing IDBI Trusteeship."
    ],
    evidenceChecklist: [
      "Executed contract / Purchase Order / Work Order + Tax Invoices",
      "Delivery challans / acceptance emails / TDS Form 26AS deductions proving admission",
      "Sec 12A Non-Starter Report (if commercial suit)"
    ],
    defenseOrCounterAngles: [
      "Defendant should seek Rejection of Plaint u/O VII Rule 11 if Sec 12A was bypassed without urgent relief, or plead substantial counterclaim/defective goods to win unconditional Leave to Defend."
    ],
    commonPitfalls: [
      "Including unliquidated damages in an Order XXXVII suit (converts it into an ordinary suit).",
      "Skipping Sec 12A mediation in a commercial recovery suit."
    ],
    linkedCitations: ["(2017) 1 SCC 568", "(2022) 10 SCC 1", "(2015) 4 SCC 136"],
  },
  {
    id: "pb-injunction",
    playbookCode: "CIVIL_TEMPORARY_INJUNCTION",
    title: "Injunctions, Property Disputes & Specific Performance (Order XXXIX / SRA)",
    domain: "civil",
    subCategory: "Injunction & Property",
    applicableFor: "both",
    jurisdictionForum: "Civil Court / Commercial Court where immovable property lies (Sec 16 CPC) or defendant resides",
    limitationSummary: "Specific performance: 3 years from date fixed or refusal (Art 54 Limitation Act)",
    statutesInvolved: ["CPC Order XXXIX Rules 1–3", "Specific Relief Act 1963 Sec 14, 16(c), 20, 41", "Transfer of Property Act Sec 52 (Lis Pendens)"],
    essentialElements: [
      "Prima facie title/possession or valid concluded agreement",
      "Balance of convenience & irreparable injury",
      "Continuous 'readiness and willingness' u/s 16(c) SRA for specific performance"
    ],
    proceduralSteps: [
      "Check registration & stamp duty sufficiency of Agreement to Sell / Lease (Sec 17 & 49 Registration Act).",
      "File Suit for Specific Performance / Declaration / Permanent Injunction with IA u/O XXXIX Rules 1 & 2 for status quo.",
      "Register Lis Pendens (where applicable in State like Maharashtra/Gujarat) to bind third-party purchasers."
    ],
    evidenceChecklist: [
      "Title chain deeds, registered/stamped agreement, revenue records (7/12, Mutation, Khata)",
      "Bank proof of readiness & willingness (funds availability + payment receipts)",
      "Photographs / possession proofs / legal notice"
    ],
    defenseOrCounterAngles: [
      "Bar of injunction u/s 41 SRA (where equally efficacious compensation remedy exists or plaintiff suppressed facts).",
      "Check bar under Sec 20A / 41(ha) SRA for infrastructure project contracts."
    ],
    commonPitfalls: [
      "Unregistered/insufficiently stamped agreement risking impounding u/s 33/35 Stamp Act.",
      "Suppressing prior litigation (fatal to discretionary equitable relief)."
    ],
    linkedCitations: ["(2015) 4 SCC 136"],
  },
  {
    id: "pb-arbitration",
    playbookCode: "ARB_INVOCATION_34",
    title: "Arbitration Invocation, Sec 9 Interim Relief & Sec 34 Award Challenge",
    domain: "arbitration",
    subCategory: "Arbitration & ADR",
    applicableFor: "both",
    jurisdictionForum: "Seat Court (High Court for Sec 11; Commercial/High Court for Sec 9 & Sec 34)",
    limitationSummary: "Sec 21 Invocation within 3 yrs; Sec 34 challenge: 3 months + max 30 days hard cap",
    statutesInvolved: ["Arbitration Act Sec 7, 9, 11, 12(5), 21, 29A, 34, 37"],
    essentialElements: [
      "Existence of valid arbitration clause (even unstamped contracts proceed u/s 11; tribunal decides stamping)",
      "Unilateral appointment of sole arbitrator by one party is VOID u/s 12(5) (Perkins Eastman / TRF)",
      "Strict 3-month + 30-day deadline for Sec 34 (no Sec 5 Limitation Act condonation)"
    ],
    proceduralSteps: [
      "Serve formal Notice Invoking Arbitration u/s 21 stating disputes, claims & proposed independent arbitrator(s).",
      "Seek urgent interim relief u/s 9 (bank guarantee restraint, asset preservation) if tribunal not yet constituted (commence arbitration within 90 days).",
      "If counterparty refuses/fails within 30 days, file Sec 11(6) petition before Seat High Court."
    ],
    evidenceChecklist: [
      "Executed contract containing arbitration clause + seat/venue wording",
      "Sec 21 Notice + delivery proof",
      "Correspondence showing failure of appointment or unilateral appointment objection"
    ],
    defenseOrCounterAngles: [
      "Challenge unilateral arbitrator appointments immediately u/s 12(5) & 14.",
      "Under Sec 34, avoid re-appreciation of evidence; anchor solely on patent illegality on face of award or breach of natural justice."
    ],
    commonPitfalls: [
      "Missing the 120-day absolute ceiling u/s 34(3).",
      "Filing in Venue court when a distinct Seat was designated."
    ],
    linkedCitations: ["(2020) 4 SCC 234"],
  },
  {
    id: "pb-ibc-cirp",
    playbookCode: "INSOLV_IBC_7_9",
    title: "NCLT Insolvency (IBC Sec 7 / Sec 9) Initiation & Pre-Existing Dispute Defence",
    domain: "insolvency",
    subCategory: "Insolvency & Bankruptcy",
    applicableFor: "both",
    jurisdictionForum: "NCLT Bench having jurisdiction over Corporate Debtor's registered office -> NCLAT",
    limitationSummary: "3 years from default (Art 137); Sec 10A COVID exclusion (25-03-2020 to 24-03-2021) permanently barred",
    statutesInvolved: ["IBC Sec 4, 7, 8, 9, 10A, 14, 61", "Limitation Act Art 137 & Sec 18"],
    essentialElements: [
      "Debt + Default >= ₹1 Crore (not falling in Sec 10A COVID window)",
      "Operational Creditor: Mandatory 10-day Form 3/4 Demand Notice u/s 8",
      "Absence of genuine pre-existing dispute prior to Sec 8 notice (Mobilox)"
    ],
    proceduralSteps: [
      "Operational Creditor: Serve Form 3/4 Demand Notice u/s 8; wait 10 days; file Form 5 petition u/s 9.",
      "Corporate Debtor Defence: Reply within 10 days citing prior emails/notices/quality disputes/arbitration invocation + check limitation & Sec 10A bar."
    ],
    evidenceChecklist: [
      "NeSL Information Utility default record, MCA master data, balance sheet acknowledgments",
      "Invoices, agreements & prior dispute emails/letters dated BEFORE Demand Notice"
    ],
    defenseOrCounterAngles: [
      "Pre-existing dispute need only be a 'plausible contention', not proved to trial standard (Mobilox)."
    ],
    commonPitfalls: [
      "Filing Sec 9 for defaults occurring during Sec 10A COVID window.",
      "Ignoring 10-day reply window to Sec 8 notice."
    ],
    linkedCitations: ["(2018) 1 SCC 353"],
  },
  {
    id: "pb-writ-226",
    playbookCode: "CONST_WRIT_226",
    title: "High Court Writ Petition (Art 226) Against Arbitrary State / Tax / Regulatory Orders",
    domain: "constitutional",
    subCategory: "Constitutional & Administrative",
    applicableFor: "petitioner",
    jurisdictionForum: "High Court under Article 226 / 227",
    limitationSummary: "No fixed statute of limitation; file promptly (ordinarily within 90 days–6 months) to avoid laches",
    statutesInvolved: ["Constitution Art 14, 19, 21, 226, 227"],
    essentialElements: [
      "Demonstrate Whirlpool exception to bypass alternative statutory appeal (natural justice violation, lack of jurisdiction, cryptic non-speaking order, or vires challenge)",
      "Establish violation of Audi Alteram Partem (no personal hearing / relied-upon material not supplied)"
    ],
    proceduralSteps: [
      "Document procedural chronology showing Show Cause Notice, reply filed, denial of hearing/cross-examination, and unreasoned order.",
      "Draft Writ Petition u/Art 226 pleading specific Whirlpool grounds + interim stay prayer.",
      "Serve advance copy to Standing Counsel / Government Pleader as per High Court rules."
    ],
    evidenceChecklist: [
      "Impugned Order, Show Cause Notice, Reply & hearing adjournment requests",
      "Postal/portal timestamps proving non-consideration of reply"
    ],
    defenseOrCounterAngles: [
      "Respondent will plead statutory alternative appeal (e.g., GST Appellate Authority, CIT(A), SAT) — anchor firmly on denial of natural justice or lack of jurisdiction."
    ],
    commonPitfalls: [
      "Raising pure disputed questions of fact in Writ jurisdiction.",
      "Suppressing availability or prior invocation of statutory appeal."
    ],
    linkedCitations: ["(1998) 8 SCC 1"],
  },
  {
    id: "pb-sebi-sat",
    playbookCode: "REG_SEBI_SAT_DEFENCE",
    title: "SEBI Show Cause Notice Reply, Settlement & SAT Appeal (Sec 15T)",
    domain: "regulatory",
    subCategory: "Securities & Financial Regulation",
    applicableFor: "respondent",
    jurisdictionForum: "SEBI Whole-Time Member / Adjudicating Officer -> SAT Mumbai (Sec 15T) -> Supreme Court (Sec 15Z)",
    limitationSummary: "SCN reply as specified (often 14–21 days); Settlement application within 60 days of SCN; SAT Appeal within 45 days",
    statutesInvolved: ["SEBI Act Sec 11, 11B, 15HA, 15J, 15T", "SEBI Settlement Regulations 2018", "SEBI PFUTP / IA / LODR Regulations"],
    essentialElements: [
      "Right to inspection & supply of all relied-upon and relevant documents (T. Takano v. SEBI)",
      "Proportionality of penalty u/s 15J (disproportionate gain, loss to investors, repetitive nature)",
      "Clear separation of inadvertent operational error vs fraudulent intent (PFUTP)"
    ],
    proceduralSteps: [
      "File formal Inspection & Document Supply Request citing T. Takano v. SEBI before submitting final SCN reply.",
      "Evaluate SEBI Settlement Regulations 2018 within 60 days if violation is compoundable/non-systemic.",
      "File Appeal u/s 15T before SAT within 45 days of order with stay/waiver application."
    ],
    evidenceChecklist: [
      "Show Cause Notice + Annexures + Inspection Minutes",
      "Compliance logs, audit trails, client consent records, KYC/risk profiling records"
    ],
    defenseOrCounterAngles: [
      "Challenge ex-parte interim restraint/impounding orders where urgency criteria or natural justice are violated."
    ],
    commonPitfalls: [
      "Missing the 60-day SEBI Settlement window.",
      "Failing to demand complete inspection of investigation report extracts relied upon by SEBI."
    ],
    linkedCitations: ["(1998) 8 SCC 1"],
  },
];

export interface LimitationInput {
  causeType:
    | "ni_138_cheque_dishonour"
    | "arbitration_sec34_challenge"
    | "civil_money_recovery_suit"
    | "specific_performance_suit"
    | "consumer_complaint"
    | "sat_sebi_appeal"
    | "nclat_ibc_appeal"
    | "criminal_appeal_sessions_hc";
  triggerDate: string; // YYYY-MM-DD
  noticeReceiptDate?: string; // Optional for NI 138
}

export interface LimitationResult {
  engine_version: string;
  calculation_timestamp: string;
  inputs_used: LimitationInput;
  formula_applied: string;
  statutory_provision: string;
  deadline_date: string;
  condonable_outer_date?: string;
  days_remaining: number;
  is_expired: boolean;
  intermediate_steps: Array<{ step: string; date: string; rule: string }>;
  explainability_notes: string;
}

export interface ProblemSolverRequest {
  domain: string;
  partyRole: string;
  stage: string;
  jurisdiction?: string;
  factPattern: string;
  reliefSought?: string;
  userId?: string;
  userRole?: string;
}

export interface ProblemSolverOutput {
  model_version: string;
  timestamp: string;
  confidence_score: number;
  factors_considered: string[];
  analysis: {
    case_classification: string;
    recommended_forum: string;
    limitation_and_urgency: string;
    applicable_statutes: Array<{
      provision: string;
      legacyEquivalent?: string;
      relevance: string;
    }>;
    essential_ingredients_and_burden: string[];
    step_by_step_strategy: string[];
    evidence_and_documents_required: string[];
    opposing_counter_arguments_and_rebuttal: Array<{
      counterArgument: string;
      rebuttal: string;
    }>;
    precedents_cited: Array<{
      citation: string;
      caseTitle: string;
      court: string;
      treatmentStatus: string;
      ratio: string;
    }>;
    draft_action_outline: string;
  };
  mandatory_disclaimer: string;
  fallbackUsed: boolean;
}

export interface DraftPleadingRequest {
  pleadingType:
    | "legal_notice_recovery"
    | "ni_138_demand_notice"
    | "anticipatory_bail_bnss_482"
    | "regular_bail_bnss_483"
    | "quashing_petition_bnss_528"
    | "cyber_defreeze_application"
    | "arbitration_invocation_sec21"
    | "civil_plaint_summary_o37"
    | "written_statement"
    | "writ_petition_226"
    | "custom_pleading";
  customTitle?: string;
  forum: string;
  petitionerOrClient: string;
  respondentOrOpponent: string;
  factsAndGrounds: string;
  statutes?: string[];
  reliefPrayed: string;
  userId?: string;
  userRole?: string;
}

function addDaysISO(baseISO: string, days: number): string {
  const d = new Date(`${baseISO}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMonthsISO(baseISO: string, months: number): string {
  const d = new Date(`${baseISO}T00:00:00Z`);
  const origDay = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() < origDay) {
    d.setUTCDate(0);
  }
  return d.toISOString().slice(0, 10);
}

function addYearsISO(baseISO: string, years: number): string {
  const d = new Date(`${baseISO}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

/**
 * Boolean-capable matcher supporting AND, OR, NOT keywords across target strings.
 */
function matchesBooleanQuery(haystack: string, rawQuery?: string): boolean {
  if (!rawQuery || !rawQuery.trim()) return true;
  const text = haystack.toLowerCase();
  const q = rawQuery.trim();

  // Split by OR (case-sensitive OR or lowercase ' or ')
  const orGroups = q.split(/\s+OR\s+/i);
  return orGroups.some((group) => {
    const tokens = group.split(/\s+AND\s+/i).flatMap((part) => {
      // Handle NOT prefix inside a clause
      const trimmed = part.trim();
      if (!trimmed) return [];
      return [trimmed];
    });

    return tokens.every((token) => {
      const notMatch = token.match(/^NOT\s+(.+)$/i);
      if (notMatch) {
        return !text.includes(notMatch[1].trim().toLowerCase());
      }
      // If plain multi-word phrase without operators, check all words exist
      if (!q.match(/\s+(AND|OR|NOT)\s+/i)) {
        const words = token.toLowerCase().split(/\s+/).filter(Boolean);
        return words.every((w) => text.includes(w));
      }
      return text.includes(token.toLowerCase());
    });
  });
}

class LegalLibraryService {
  /**
   * Search Bare Acts & Statutes with Boolean query, domain, and act filters.
   */
  async searchStatutes(params: {
    q?: string;
    domain?: string;
    actCode?: string;
    page?: number;
    limit?: number;
  }) {
    let customRows: GoldenStatute[] = [];
    try {
      const rows = await db.select().from(legalStatutes).where(eq(legalStatutes.isActive, true));
      customRows = rows.map((r) => ({
        id: r.id,
        actCode: r.actCode,
        actName: r.actName,
        sectionNumber: r.sectionNumber,
        title: r.title,
        domain: r.domain,
        legacyEquivalent: r.legacyEquivalent,
        summary: r.summary,
        fullText: r.fullText,
        ingredients: r.ingredients || [],
        punishmentOrRelief: r.punishmentOrRelief || "",
        cognizableStatus: r.cognizableStatus,
        bailableStatus: r.bailableStatus,
        triableBy: r.triableBy,
        limitationPeriod: r.limitationPeriod,
        tags: r.tags || [],
      }));
    } catch {
      // Fall back gracefully to golden library when DB unavailable
    }

    const merged = [...customRows, ...GOLDEN_STATUTES];
    const filtered = merged.filter((s) => {
      if (params.domain && params.domain !== "all" && s.domain !== params.domain) {
        return false;
      }
      if (params.actCode && params.actCode !== "all" && s.actCode !== params.actCode) {
        return false;
      }
      const haystack = [
        s.actCode,
        s.actName,
        s.sectionNumber,
        s.title,
        s.legacyEquivalent || "",
        s.summary,
        s.fullText,
        ...s.tags,
        ...s.ingredients,
      ].join(" ");
      return matchesBooleanQuery(haystack, params.q);
    });

    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 25));
    const start = (page - 1) * limit;

    return {
      statutes: filtered.slice(start, start + limit),
      total: filtered.length,
      page,
      limit,
    };
  }

  /**
   * Search Case-Law Precedents & Citator with Boolean query, domain, and treatment status filters.
   */
  async searchPrecedents(params: {
    q?: string;
    domain?: string;
    treatmentStatus?: string;
    court?: string;
    page?: number;
    limit?: number;
  }) {
    let customRows: GoldenPrecedent[] = [];
    try {
      const rows = await db.select().from(legalPrecedents);
      customRows = rows.map((r) => ({
        id: r.id,
        caseTitle: r.caseTitle,
        citation: r.citation,
        equivalentCitations: r.equivalentCitations || [],
        court: r.court,
        benchStrength: r.benchStrength || "Bench",
        judgementDate: r.judgementDate || "",
        domain: r.domain,
        statutesInvoked: r.statutesInvoked || [],
        ratioDecidendi: r.ratioDecidendi,
        headnotes: r.headnotes,
        treatmentStatus: r.treatmentStatus as GoldenPrecedent["treatmentStatus"],
        citedByCount: r.citedByCount || 0,
        keyPrinciples: r.keyPrinciples || [],
      }));
    } catch {
      // Fallback to golden precedents
    }

    const seenCitations = new Set<string>();
    const merged: GoldenPrecedent[] = [];
    for (const p of [...customRows, ...GOLDEN_PRECEDENTS]) {
      if (!seenCitations.has(p.citation)) {
        seenCitations.add(p.citation);
        merged.push(p);
      }
    }

    const filtered = merged.filter((p) => {
      if (params.domain && params.domain !== "all" && p.domain !== params.domain) {
        return false;
      }
      if (
        params.treatmentStatus &&
        params.treatmentStatus !== "all" &&
        p.treatmentStatus !== params.treatmentStatus
      ) {
        return false;
      }
      if (
        params.court &&
        params.court !== "all" &&
        !p.court.toLowerCase().includes(params.court.toLowerCase())
      ) {
        return false;
      }
      const haystack = [
        p.caseTitle,
        p.citation,
        ...p.equivalentCitations,
        p.court,
        p.ratioDecidendi,
        p.headnotes,
        ...p.statutesInvoked,
        ...p.keyPrinciples,
      ].join(" ");
      return matchesBooleanQuery(haystack, params.q);
    });

    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 25));
    const start = (page - 1) * limit;

    return {
      precedents: filtered.slice(start, start + limit),
      total: filtered.length,
      page,
      limit,
    };
  }

  /**
   * Retrieve Structured Problem-Solver Playbooks across domains.
   */
  async getProblemSolvers(params: { q?: string; domain?: string }) {
    let customRows: GoldenPlaybook[] = [];
    try {
      const rows = await db.select().from(legalProblemSolvers);
      customRows = rows.map((r) => ({
        id: r.id,
        playbookCode: r.playbookCode,
        title: r.title,
        domain: r.domain,
        subCategory: r.subCategory,
        applicableFor: r.applicableFor,
        jurisdictionForum: r.jurisdictionForum,
        limitationSummary: r.limitationSummary,
        statutesInvolved: r.statutesInvolved || [],
        essentialElements: r.essentialElements || [],
        proceduralSteps: r.proceduralSteps || [],
        evidenceChecklist: r.evidenceChecklist || [],
        defenseOrCounterAngles: r.defenseOrCounterAngles || [],
        commonPitfalls: r.commonPitfalls || [],
        linkedCitations: r.linkedCitations || [],
      }));
    } catch {
      // Fallback
    }

    const seen = new Set<string>();
    const merged: GoldenPlaybook[] = [];
    for (const pb of [...customRows, ...GOLDEN_PLAYBOOKS]) {
      if (!seen.has(pb.playbookCode)) {
        seen.add(pb.playbookCode);
        merged.push(pb);
      }
    }

    const filtered = merged.filter((pb) => {
      if (params.domain && params.domain !== "all" && pb.domain !== params.domain) {
        return false;
      }
      const haystack = [
        pb.title,
        pb.subCategory,
        pb.jurisdictionForum,
        ...pb.statutesInvolved,
        ...pb.essentialElements,
        ...pb.proceduralSteps,
      ].join(" ");
      return matchesBooleanQuery(haystack, params.q);
    });

    return { playbooks: filtered, total: filtered.length };
  }

  /**
   * Purpose: Deterministic Indian Limitation Act & Statutory Deadline Calculator.
   * Inputs: LimitationInput (causeType, triggerDate YYYY-MM-DD, optional noticeReceiptDate).
   * Outputs: LimitationResult with deadline_date, condonable_outer_date, intermediate_steps, and GCR v1.0 metadata.
   * Edge cases: Validates ISO dates and handles NI Act Sec 138 3-stage cascading dates and Sec 34 Arbitration hard cap.
   */
  calculateLimitation(input: LimitationInput): LimitationResult {
    const calculationTimestamp = new Date().toISOString();
    const todayISO = calculationTimestamp.slice(0, 10);
    const parsed = new Date(`${input.triggerDate}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error("Invalid triggerDate; expected YYYY-MM-DD");
    }

    let deadlineDate = input.triggerDate;
    let condonableOuterDate: string | undefined;
    let formulaApplied = "";
    let statutoryProvision = "";
    const intermediateSteps: Array<{ step: string; date: string; rule: string }> = [];

    switch (input.causeType) {
      case "ni_138_cheque_dishonour": {
        statutoryProvision = "Sections 138 & 142(1)(b), Negotiable Instruments Act, 1881";
        formulaApplied = "Return Memo + 30d Notice -> Receipt + 15d Pay Window -> +30d Complaint";
        const noticeLastDate = addDaysISO(input.triggerDate, 30);
        const receiptBase = input.noticeReceiptDate || noticeLastDate;
        const payWindowEnd = addDaysISO(receiptBase, 15);
        deadlineDate = addDaysISO(payWindowEnd, 30);
        intermediateSteps.push(
          { step: "Bank Return Memo Date", date: input.triggerDate, rule: "Trigger u/s 138(b)" },
          { step: "Last Date for Statutory Demand Notice", date: noticeLastDate, rule: "+30 days u/s 138(b)" },
          { step: "15-Day Cure / Payment Window Expires", date: payWindowEnd, rule: "+15 days from notice receipt u/s 138(c)" },
          { step: "Last Date to File Magistrate Complaint", date: deadlineDate, rule: "+30 days u/s 142(1)(b)" },
        );
        break;
      }
      case "arbitration_sec34_challenge": {
        statutoryProvision = "Section 34(3), Arbitration and Conciliation Act, 1996";
        formulaApplied = "Signed Award Receipt + 3 Calendar Months (+30 Days Condonable Hard Cap)";
        deadlineDate = addMonthsISO(input.triggerDate, 3);
        condonableOuterDate = addDaysISO(deadlineDate, 30);
        intermediateSteps.push(
          { step: "Receipt of Signed Arbitral Award", date: input.triggerDate, rule: "Trigger u/s 34(3)" },
          { step: "Primary 3-Month Limitation", date: deadlineDate, rule: "+3 months u/s 34(3)" },
          { step: "Absolute Hard Cap (with Sufficient Cause)", date: condonableOuterDate, rule: "+30 days proviso (NO Sec 5 Limitation Act beyond this)" },
        );
        break;
      }
      case "civil_money_recovery_suit": {
        statutoryProvision = "Articles 19 / 55, Schedule to Limitation Act, 1963";
        formulaApplied = "Date of Default / Breach + 3 Years";
        deadlineDate = addYearsISO(input.triggerDate, 3);
        intermediateSteps.push(
          { step: "Date Debt Became Due / Breach Occurred", date: input.triggerDate, rule: "Art 19 / Art 55" },
          { step: "Suit Filing Deadline", date: deadlineDate, rule: "+3 years (extendable by Sec 18 written acknowledgment)" },
        );
        break;
      }
      case "specific_performance_suit": {
        statutoryProvision = "Article 54, Schedule to Limitation Act, 1963";
        formulaApplied = "Date Fixed for Performance (or Notice of Refusal) + 3 Years";
        deadlineDate = addYearsISO(input.triggerDate, 3);
        intermediateSteps.push(
          { step: "Date Fixed / Notice of Refusal", date: input.triggerDate, rule: "Art 54 Limitation Act" },
          { step: "Suit Filing Deadline", date: deadlineDate, rule: "+3 years" },
        );
        break;
      }
      case "consumer_complaint": {
        statutoryProvision = "Section 69, Consumer Protection Act, 2019";
        formulaApplied = "Date of Cause of Action + 2 Years";
        deadlineDate = addYearsISO(input.triggerDate, 2);
        intermediateSteps.push(
          { step: "Date Cause of Action Arose", date: input.triggerDate, rule: "Sec 69(1) CPA 2019" },
          { step: "Complaint Filing Deadline (DCDRC/SCDRC/NCDRC)", date: deadlineDate, rule: "+2 years (condonable u/s 69(2))" },
        );
        break;
      }
      case "sat_sebi_appeal": {
        statutoryProvision = "Section 15T(3), SEBI Act, 1992";
        formulaApplied = "Copy of Impugned SEBI Order Received + 45 Days";
        deadlineDate = addDaysISO(input.triggerDate, 45);
        intermediateSteps.push(
          { step: "Receipt of SEBI / AO / Exchange Order", date: input.triggerDate, rule: "Sec 15T(3)" },
          { step: "SAT Appeal Filing Deadline", date: deadlineDate, rule: "+45 days (condonable on sufficient cause)" },
        );
        break;
      }
      case "nclat_ibc_appeal": {
        statutoryProvision = "Section 61(2), Insolvency and Bankruptcy Code, 2016";
        formulaApplied = "NCLT Order Date + 30 Days (+15 Days Condonable Hard Cap)";
        deadlineDate = addDaysISO(input.triggerDate, 30);
        condonableOuterDate = addDaysISO(deadlineDate, 15);
        intermediateSteps.push(
          { step: "Pronouncement / Certified Copy Excluded Period Start", date: input.triggerDate, rule: "Sec 61(2) IBC" },
          { step: "Primary Appeal Deadline", date: deadlineDate, rule: "+30 days" },
          { step: "Outer Condonable Cap", date: condonableOuterDate, rule: "+15 days max u/s 61(2) proviso" },
        );
        break;
      }
      case "criminal_appeal_sessions_hc": {
        statutoryProvision = "Article 115, Schedule to Limitation Act, 1963";
        formulaApplied = "Order / Sentence Date + 60 Days (High Court) / 30 Days (Sessions)";
        deadlineDate = addDaysISO(input.triggerDate, 60);
        condonableOuterDate = addDaysISO(input.triggerDate, 90);
        intermediateSteps.push(
          { step: "Impugned Judgment / Sentence Date", date: input.triggerDate, rule: "Art 115 Limitation Act" },
          { step: "High Court Appeal Deadline (excl. copy time)", date: deadlineDate, rule: "+60 days (Art 115(b)(i))" },
          { step: "State Appeal / Special Leave Reference", date: condonableOuterDate, rule: "+90 days (Art 114/131)" },
        );
        break;
      }
    }

    const diffMs = new Date(`${deadlineDate}T00:00:00Z`).getTime() - new Date(`${todayISO}T00:00:00Z`).getTime();
    const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    return {
      engine_version: LEGAL_LIMITATION_VERSION,
      calculation_timestamp: calculationTimestamp,
      inputs_used: input,
      formula_applied: formulaApplied,
      statutory_provision: statutoryProvision,
      deadline_date: deadlineDate,
      condonable_outer_date: condonableOuterDate,
      days_remaining: daysRemaining,
      is_expired: daysRemaining < 0,
      intermediate_steps: intermediateSteps,
      explainability_notes:
        "Calculated deterministically excluding Section 12 certified-copy exclusion days and court vacation rules (Sec 4 Limitation Act); verify court-specific filing rules before submission.",
    };
  }

  /**
   * Purpose: AI + Precedent-Grounded Legal Problem Solver across Civil, Criminal, Commercial, Writ & Regulatory issues.
   * Inputs: ProblemSolverRequest (domain, partyRole, stage, jurisdiction, factPattern, reliefSought).
   * Outputs: ProblemSolverOutput with statutory analysis, counter-argument stress test, precedents, and draft outline.
   * Edge cases: Uses curated GOLDEN_STATUTES/GOLDEN_PRECEDENTS/GOLDEN_PLAYBOOKS retrieval first; falls back deterministically if AI fails.
   */
  async solveLegalProblem(req: ProblemSolverRequest): Promise<ProblemSolverOutput> {
    const timestamp = new Date().toISOString();
    const disclaimer =
      "DECISION SUPPORT ONLY (FASP-AI v1.0): This legal strategy memo is generated for qualified Advocates/Legal Counsel as research assistance. All statutory cross-references, limitation dates, and judicial citations must be independently verified against official SCC/Court records prior to court filing.";

    // Ground retrieval from curated institutional corpus
    const { statutes } = await this.searchStatutes({
      q: req.factPattern.slice(0, 120),
      domain: req.domain,
      limit: 6,
    });
    const { precedents } = await this.searchPrecedents({
      q: req.factPattern.slice(0, 120),
      domain: req.domain,
      limit: 6,
    });
    const { playbooks } = await this.getProblemSolvers({ domain: req.domain });

    const contextStatutes = statutes.length > 0 ? statutes : GOLDEN_STATUTES.filter((s) => req.domain === "all" || s.domain === req.domain).slice(0, 5);
    const contextPrecedents = precedents.length > 0 ? precedents : GOLDEN_PRECEDENTS.filter((p) => req.domain === "all" || p.domain === req.domain).slice(0, 5);
    const matchedPlaybook = playbooks[0] || GOLDEN_PLAYBOOKS[0];

    const hasApiKey = Boolean(
      process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_API_KEY ||
        process.env.AI_INTEGRATIONS_GOOGLE_API_KEY,
    );

    let output: ProblemSolverOutput;

    if (!hasApiKey) {
      output = this.buildDeterministicProblemSolverFallback({
        req,
        timestamp,
        disclaimer,
        statutes: contextStatutes,
        precedents: contextPrecedents,
        playbook: matchedPlaybook,
      });
    } else {
      const prompt = `You are a Senior Advocate / Institutional Legal Research Assistant in India (benchmarking SCC Online, Manupatra, CaseMine, and Practical Law).
Analyze the legal problem below and produce a rigorous, court-ready strategy memo.

MATTER INPUT:
- Domain: ${req.domain}
- Client / Party Position: ${req.partyRole}
- Procedural Stage: ${req.stage}
- Jurisdiction / Forum: ${req.jurisdiction || "India (specify appropriate forum)"}
- Fact Pattern: ${req.factPattern}
- Relief Sought: ${req.reliefSought || "Optimal legal remedy / protection"}

VERIFIED STATUTES IN FINTEKPRO CORPUS:
${contextStatutes.map((s) => `- ${s.actName} ${s.sectionNumber}${s.legacyEquivalent ? ` (formerly ${s.legacyEquivalent})` : ""}: ${s.summary}`).join("\n")}

VERIFIED PRECEDENTS IN FINTEKPRO CITATOR:
${contextPrecedents.map((p) => `- ${p.caseTitle} (${p.citation}) [${p.treatmentStatus.toUpperCase()}]: ${p.ratioDecidendi}`).join("\n")}

Respond strictly in JSON format:
{
  "confidence_score": <0-100>,
  "case_classification": "<concise classification e.g. Criminal Economic Offence / Commercial Summary Recovery>",
  "recommended_forum": "<exact court/tribunal & territorial jurisdiction rule>",
  "limitation_and_urgency": "<applicable limitation / statutory notice timelines>",
  "applicable_statutes": [
    { "provision": "<Act & Section>", "legacyEquivalent": "<IPC/CrPC/IEA if applicable>", "relevance": "<how it applies to these facts>" }
  ],
  "essential_ingredients_and_burden": ["<ingredient to prove or defeat & who bears burden>"],
  "step_by_step_strategy": ["<ordered concrete procedural steps for the advocate>"],
  "evidence_and_documents_required": ["<specific documents / BSA Sec 63 certificates / notices needed>"],
  "opposing_counter_arguments_and_rebuttal": [
    { "counterArgument": "<strongest opposing plea>", "rebuttal": "<how to counter it legally>" }
  ],
  "precedents_cited": [
    { "citation": "<citation>", "caseTitle": "<case name>", "court": "<court>", "treatmentStatus": "<good_law|followed|distinguished|overruled>", "ratio": "<applicable proposition>" }
  ],
  "draft_action_outline": "<structured outline of petition/notice/reply to file next>"
}`;

      try {
        const response = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: prompt,
          config: {
            temperature: 0.2,
            maxOutputTokens: 7000,
            responseMimeType: "application/json",
          },
        });
        const raw = (response.text || "{}")
          .replace(/```json\n?/g, "")
          .replace(/```\n?/g, "")
          .trim();
        const parsed = JSON.parse(raw);

        output = {
          model_version: "FASP-LEGAL-AI-v1.0",
          timestamp,
          confidence_score: Number(parsed.confidence_score) || 82,
          factors_considered: [
            `Domain: ${req.domain}`,
            `Party Position: ${req.partyRole}`,
            `Stage: ${req.stage}`,
            `${contextStatutes.length} verified statutory provisions`,
            `${contextPrecedents.length} citator precedents`,
          ],
          analysis: {
            case_classification: parsed.case_classification || `${req.domain.toUpperCase()} Matter`,
            recommended_forum: parsed.recommended_forum || matchedPlaybook.jurisdictionForum,
            limitation_and_urgency: parsed.limitation_and_urgency || matchedPlaybook.limitationSummary,
            applicable_statutes: Array.isArray(parsed.applicable_statutes) ? parsed.applicable_statutes : [],
            essential_ingredients_and_burden: Array.isArray(parsed.essential_ingredients_and_burden)
              ? parsed.essential_ingredients_and_burden
              : matchedPlaybook.essentialElements,
            step_by_step_strategy: Array.isArray(parsed.step_by_step_strategy)
              ? parsed.step_by_step_strategy
              : matchedPlaybook.proceduralSteps,
            evidence_and_documents_required: Array.isArray(parsed.evidence_and_documents_required)
              ? parsed.evidence_and_documents_required
              : matchedPlaybook.evidenceChecklist,
            opposing_counter_arguments_and_rebuttal: Array.isArray(parsed.opposing_counter_arguments_and_rebuttal)
              ? parsed.opposing_counter_arguments_and_rebuttal
              : [],
            precedents_cited: Array.isArray(parsed.precedents_cited) ? parsed.precedents_cited : [],
            draft_action_outline: parsed.draft_action_outline || "",
          },
          mandatory_disclaimer: disclaimer,
          fallbackUsed: false,
        };
      } catch (err) {
        logger.error("Legal Problem Solver AI fallback triggered", { error: String(err) });
        output = this.buildDeterministicProblemSolverFallback({
          req,
          timestamp,
          disclaimer,
          statutes: contextStatutes,
          precedents: contextPrecedents,
          playbook: matchedPlaybook,
        });
      }
    }

    // Audit log (best-effort; non-blocking in isolated tests)
    try {
      await db.insert(legalResearchLogs).values({
        userId: req.userId,
        userRole: req.userRole || "advocate",
        toolType: "problem_solver",
        domain: req.domain,
        queryPrompt: req.factPattern.slice(0, 1500),
        statutesCited: output.analysis.applicable_statutes.map((s) => s.provision),
        precedentsCited: output.analysis.precedents_cited.map((p) => p.citation),
        outputSummary: output.analysis.case_classification,
        confidenceScore: String(output.confidence_score),
        modelVersion: output.model_version,
        mandatoryDisclaimer: disclaimer,
      });
    } catch {
      // Non-fatal in test/disconnected DB environments
    }

    return output;
  }

  private buildDeterministicProblemSolverFallback(params: {
    req: ProblemSolverRequest;
    timestamp: string;
    disclaimer: string;
    statutes: GoldenStatute[];
    precedents: GoldenPrecedent[];
    playbook: GoldenPlaybook;
  }): ProblemSolverOutput {
    const { req, timestamp, disclaimer, statutes, precedents, playbook } = params;
    return {
      model_version: "FASP-LEGAL-PLAYBOOK-v1.0",
      timestamp,
      confidence_score: 74,
      factors_considered: [
        `Domain: ${req.domain}`,
        `Party Role: ${req.partyRole}`,
        `Stage: ${req.stage}`,
        `Matched Institutional Playbook: ${playbook.playbookCode}`,
      ],
      analysis: {
        case_classification: `${playbook.title} (${req.domain.toUpperCase()} — ${req.partyRole})`,
        recommended_forum: req.jurisdiction
          ? `${playbook.jurisdictionForum} (Jurisdiction: ${req.jurisdiction})`
          : playbook.jurisdictionForum,
        limitation_and_urgency: playbook.limitationSummary,
        applicable_statutes: statutes.slice(0, 5).map((s) => ({
          provision: `${s.actName} — ${s.sectionNumber}`,
          legacyEquivalent: s.legacyEquivalent || undefined,
          relevance: s.summary,
        })),
        essential_ingredients_and_burden: playbook.essentialElements,
        step_by_step_strategy: playbook.proceduralSteps,
        evidence_and_documents_required: playbook.evidenceChecklist,
        opposing_counter_arguments_and_rebuttal: playbook.defenseOrCounterAngles.map((angle) => ({
          counterArgument: angle,
          rebuttal: `Address proactively through documentary evidence and verify against ${playbook.commonPitfalls[0] || "statutory thresholds"}.`,
        })),
        precedents_cited: precedents
          .filter((p) => p.treatmentStatus !== "overruled")
          .slice(0, 4)
          .map((p) => ({
            citation: p.citation,
            caseTitle: p.caseTitle,
            court: p.court,
            treatmentStatus: p.treatmentStatus,
            ratio: p.ratioDecidendi,
          })),
        draft_action_outline: `1. Caption & Forum: ${playbook.jurisdictionForum}\n2. Cause of Action / Facts Summary: ${req.factPattern.slice(0, 300)}\n3. Statutory Invocation: ${playbook.statutesInvolved.join(", ")}\n4. Prayer / Relief: ${req.reliefSought || "Appropriate interim & final relief as per law."}`,
      },
      mandatory_disclaimer: disclaimer,
      fallbackUsed: true,
    };
  }

  /**
   * Purpose: Draft institutional pleadings, legal notices, bail applications, quashing petitions, or writ synopses.
   * Inputs: DraftPleadingRequest (pleadingType, forum, parties, factsAndGrounds, statutes, reliefPrayed).
   * Outputs: Formatted pleading draft, checklist, citations, and FASP-AI metadata.
   */
  async draftPleading(req: DraftPleadingRequest) {
    const startTime = Date.now();
    const readableType = (req.customTitle?.trim() || req.pleadingType.replace(/_/g, " ")).replace(
      /\b\w/g,
      (c) => c.toUpperCase(),
    );
    const disclaimer =
      "DECISION SUPPORT ONLY: Advocate must verify court rules, High Court / Trial Court formatting, verification affidavits, court fees, and annexure numbering prior to filing.";

    const hasApiKey = Boolean(
      process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_API_KEY ||
        process.env.AI_INTEGRATIONS_GOOGLE_API_KEY,
    );

    if (hasApiKey) {
      try {
        const prompt = `You are a Senior Litigation Advocate in India drafting a formal ${readableType}.
Draft a complete, court-ready pleading/notice with proper Indian court/notice format, verification/affidavit markers, and numbered paragraphs.

DETAILS:
- Document Type: ${readableType}
- Forum / Court: ${req.forum}
- Petitioner / Plaintiff / Sender: ${req.petitionerOrClient}
- Respondent / Accused / Noticee: ${req.respondentOrOpponent}
- Statutes Invoked: ${(req.statutes || []).join(", ") || "Applicable Indian Laws"}
- Facts & Grounds: ${req.factsAndGrounds}
- Prayer / Relief Sought: ${req.reliefPrayed}

Respond strictly in JSON:
{
  "title": "<formal court cause-title or notice subject>",
  "draftText": "<complete formatted pleading/notice text>",
  "filingChecklist": ["<court fee, Vakalatnama, Sec 63 BSA / 65B affidavit, index, urgent listing memo>"]
}`;
        const response = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: prompt,
          config: {
            temperature: 0.2,
            maxOutputTokens: 7000,
            responseMimeType: "application/json",
          },
        });
        const raw = (response.text || "{}")
          .replace(/```json\n?/g, "")
          .replace(/```\n?/g, "")
          .trim();
        const parsed = JSON.parse(raw);
        if (parsed.draftText) {
          return {
            title: parsed.title || `${readableType} — ${req.petitionerOrClient} v. ${req.respondentOrOpponent}`,
            draftText: parsed.draftText,
            filingChecklist: Array.isArray(parsed.filingChecklist) ? parsed.filingChecklist : [],
            disclaimer,
            engine_version: LEGAL_ENGINE_VERSION,
            calculation_timestamp: new Date().toISOString(),
            processingTimeMs: Date.now() - startTime,
            fallbackUsed: false,
          };
        }
      } catch (err) {
        logger.error("Legal pleading AI draft fallback", { error: String(err) });
      }
    }

    const title = `${readableType} — ${req.petitionerOrClient} vs ${req.respondentOrOpponent}`;
    const draftText = `IN THE ${req.forum.toUpperCase()}
${readableType.toUpperCase()}
${req.statutes && req.statutes.length > 0 ? `UNDER ${req.statutes.join(", ").toUpperCase()}` : ""}

IN THE MATTER OF:
${req.petitionerOrClient}                                     ... PETITIONER / APPLICANT / SENDER

VERSUS

${req.respondentOrOpponent}                                  ... RESPONDENT / OPPOSITE PARTY

MOST RESPECTFULLY SHOWETH:

1. PARTIES & JURISDICTION
1.1 That the Petitioner/Applicant is approaching this Hon'ble Forum invoking its jurisdiction at ${req.forum}.
1.2 That the cause of action arose within the territorial and pecuniary jurisdiction of this Hon'ble Forum.

2. BRIEF FACTS & GROUNDS
${req.factsAndGrounds}

3. LEGAL GROUNDS
3.1 That the impugned action / omission is contrary to settled principles of law and ${req.statutes?.join(", ") || "applicable statutory provisions"}.
3.2 That the Applicant has a strong prima facie case, balance of convenience, and will suffer irreparable prejudice if relief is withheld.
3.3 That the Applicant has not filed any other similar proceeding on the same cause of action before any other Court/Tribunal (save as disclosed).

4. PRAYER
In light of the facts and grounds stated above, it is most respectfully prayed that this Hon'ble Forum may graciously be pleased to:
(a) ${req.reliefPrayed}; and
(b) Pass such other and further order(s) as may be deemed fit and proper in the interest of justice.

PLACE: [CITY]                                                DRAWN & FILED BY
DATE: ${new Date().toISOString().slice(0, 10)}              [ADVOCATE NAME & ENROLLMENT NO.]
                                                             COUNSEL FOR PETITIONER / APPLICANT

VERIFICATION / AFFIDAVIT
Verified at [CITY] on this [DATE] that the contents of paragraphs 1 to 4 are true to my knowledge/record and legal submissions are believed to be true on legal advice.`;

    return {
      title,
      draftText,
      filingChecklist: [
        "Execute Vakalatnama / Memo of Appearance with Advocate Welfare Stamp",
        "Attach Court Fee / Process Fee as per local High Court / District Court Schedule",
        "Annex Supporting Affidavit & Section 63 BSA (65B IEA) Certificate for electronic evidence",
        "Prepare Chronological List of Dates & Events + Index of Annexures (P-1, P-2...)",
      ],
      disclaimer,
      engine_version: LEGAL_ENGINE_VERSION,
      calculation_timestamp: new Date().toISOString(),
      processingTimeMs: Date.now() - startTime,
      fallbackUsed: true,
    };
  }

  // ── ADVOCATE-ISOLATED MATTER WORKSPACE CRUD ──
  async listAdvocateMatters(advocateUserId: string, domain?: string): Promise<LegalAdvocateMatter[]> {
    const conditions = [eq(legalAdvocateMatters.advocateUserId, advocateUserId)];
    if (domain && domain !== "all") {
      conditions.push(eq(legalAdvocateMatters.domain, domain));
    }
    return db
      .select()
      .from(legalAdvocateMatters)
      .where(and(...conditions))
      .orderBy(desc(legalAdvocateMatters.updatedAt));
  }

  async createAdvocateMatter(
    advocateUserId: string,
    data: {
      title: string;
      domain: string;
      courtForum: string;
      caseNumber?: string;
      clientAlias?: string;
      opposingParty?: string;
      partyRole?: string;
      stage?: string;
      nextHearingDate?: string;
      limitationDeadline?: string;
      statutesInvolved?: string[];
      strategyNotes?: string;
      aiBriefSummary?: string;
    },
  ): Promise<LegalAdvocateMatter> {
    const matterNumber = `MAT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const [created] = await db
      .insert(legalAdvocateMatters)
      .values({
        advocateUserId,
        matterNumber,
        title: data.title,
        domain: data.domain,
        courtForum: data.courtForum,
        caseNumber: data.caseNumber,
        clientAlias: data.clientAlias,
        opposingParty: data.opposingParty,
        partyRole: data.partyRole || "petitioner",
        stage: data.stage || "intake",
        nextHearingDate: data.nextHearingDate,
        limitationDeadline: data.limitationDeadline,
        statutesInvolved: data.statutesInvolved || [],
        strategyNotes: data.strategyNotes,
        aiBriefSummary: data.aiBriefSummary,
        status: "active",
        source: "api",
      })
      .returning();
    return created;
  }

  async updateAdvocateMatter(
    matterId: string,
    advocateUserId: string,
    updates: Partial<{
      stage: string;
      status: string;
      nextHearingDate: string;
      limitationDeadline: string;
      strategyNotes: string;
      aiBriefSummary: string;
    }>,
  ): Promise<LegalAdvocateMatter | null> {
    const [updated] = await db
      .update(legalAdvocateMatters)
      .set({ ...updates, updatedAt: new Date() })
      .where(
        and(
          eq(legalAdvocateMatters.id, matterId),
          eq(legalAdvocateMatters.advocateUserId, advocateUserId),
        ),
      )
      .returning();
    return updated || null;
  }
}

export const legalLibraryService = new LegalLibraryService();
export default legalLibraryService;
