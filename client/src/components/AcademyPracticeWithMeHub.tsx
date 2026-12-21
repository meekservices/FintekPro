import { useEffect, useMemo, useState } from "react";
import {
	AlertTriangle,
	Bookmark,
	BookOpen,
	Calculator,
	CheckCircle2,
	ChevronLeft,
	ChevronRight,
	Flame,
	Layers,
	Lightbulb,
	Play,
	Printer,
	RotateCcw,
	Sparkles,
	Timer,
	Trophy,
	XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { authedFetch } from "@/lib/queryClient";

export interface PracticeQuestionItem {
	id: string;
	question: string;
	options: string[];
	correctIndex: number;
	explanation: string;
	chapterTitle: string;
	topic: string;
}

export interface PracticeCheatSheet {
	seriesCode: string;
	regulatoryEdition: string;
	formulas: Array<{ label: string; formula: string; workedExample: string }>;
	examTraps: string[];
}

export interface PracticeVideoItem {
	id: string;
	courseId: string;
	badge: string;
	title: string;
	durationLabel: string;
	youtubeId: string;
	shortYoutubeId?: string;
}

interface MistakeRecord {
	id: string;
	wrongAttempts: number;
	bookmarked: boolean;
	resolved: boolean;
	lastWrongOption?: number;
	updatedAt: string;
}

interface FlashcardItem {
	id: string;
	kind: "formula" | "trap";
	front: string;
	back: string;
	workedExample?: string;
	badge: string;
}

type NumericalLabPreset =
	| "irdai_room_rent"
	| "irdai_motor_idv"
	| "tax_112a_87a"
	| "cfp_fisher_corpus"
	| "bond_mod_duration";

interface AcademyPracticeWithMeHubProps {
	trackSlug: string;
	trackName: string;
	governingBody: string;
	questions: PracticeQuestionItem[];
	cheatSheet?: PracticeCheatSheet;
	videoLessons?: PracticeVideoItem[];
	trademarkDisclaimer: string;
	candidateLabel?: string;
	isAuthenticated?: boolean;
}

const LAB_ENGINE_VERSION = "fintekpro-numerical-lab-1.0.0";

/**
 * Computes deterministic, explainable Indian financial exam numericals (GCR v1.0 compliant).
 *
 * Purpose: Provide step-by-step interactive formula proofs for IRDAI, NISM, CFP, and CFA exam prep.
 * Inputs: preset identifier and numeric field map.
 * Outputs: Inputs summary, exact formula string, ordered intermediate steps, and final KPI outputs.
 * Edge cases: Guards against zero/negative divisors and clamps percentages safely.
 */
function evaluateNumericalPreset(
	preset: NumericalLabPreset,
	vals: Record<string, number>,
): {
	engine_version: string;
	calculation_timestamp: string;
	formula: string;
	steps: string[];
	outputs: Array<{ label: string; value: string; highlight?: boolean }>;
	examTrap: string;
} {
	const ts = new Date().toISOString();
	if (preset === "irdai_room_rent") {
		const cap = Math.max(500, vals.roomCap || 5000);
		const chosen = Math.max(cap, vals.chosenRoom || 8000);
		const days = Math.max(1, vals.days || 5);
		const assocBill = Math.max(0, vals.assocBill || 160000);
		const ratio = cap / chosen;
		const roomBilled = chosen * days;
		const roomPayable = cap * days;
		const assocPayable = Math.round(assocBill * ratio);
		const totalBill = roomBilled + assocBill;
		const totalPayable = roomPayable + assocPayable;
		const outOfPocket = Math.max(0, totalBill - totalPayable);
		return {
			engine_version: LAB_ENGINE_VERSION,
			calculation_timestamp: ts,
			formula:
				"Proportionate Factor = Eligible Room Cap ÷ Actual Room Rent; Payable Associate Charges = Associate Bill × Factor",
			steps: [
				`Step 1 (Room Ratio): ₹${cap.toLocaleString("en-IN")} ÷ ₹${chosen.toLocaleString("en-IN")} = ${(ratio * 100).toFixed(2)}% eligibility`,
				`Step 2 (Room Rent): Billed ₹${roomBilled.toLocaleString("en-IN")} (${days}d) → Insurer pays ₹${roomPayable.toLocaleString("en-IN")}`,
				`Step 3 (Associate Medical Charges): ₹${assocBill.toLocaleString("en-IN")} × ${(ratio * 100).toFixed(2)}% = ₹${assocPayable.toLocaleString("en-IN")}`,
				`Step 4 (Total Settlement): Insurer pays ₹${totalPayable.toLocaleString("en-IN")} out of ₹${totalBill.toLocaleString("en-IN")} → Candidate out-of-pocket = ₹${outOfPocket.toLocaleString("en-IN")}`,
			],
			outputs: [
				{ label: "Proportionate Ratio", value: `${(ratio * 100).toFixed(1)}%` },
				{ label: "Insurer Payable", value: `₹${totalPayable.toLocaleString("en-IN")}`, highlight: true },
				{ label: "Patient Out-of-Pocket", value: `₹${outOfPocket.toLocaleString("en-IN")}` },
			],
			examTrap:
				"IRDAI IC-38 Health Trap: Room-rent sub-limit triggers proportionate deduction on doctor/surgeon/OT charges too — NOT just the room bill (pharmacy/consumables at MRP are excluded per IRDAI 2024 guidelines).",
		};
	}

	if (preset === "irdai_motor_idv") {
		const exShowroom = Math.max(50000, vals.exShowroom || 1200000);
		const ageYears = Math.max(0, vals.ageYears ?? 2.5);
		const depPct =
			ageYears <= 0.5 ? 5 : ageYears <= 1 ? 15 : ageYears <= 2 ? 20 : ageYears <= 3 ? 30 : ageYears <= 4 ? 40 : 50;
		const idv = Math.round(exShowroom * (1 - depPct / 100));
		const claimAmt = Math.min(idv, Math.max(0, vals.claimAmt || 150000));
		const deductible = Math.max(0, vals.deductible ?? 1000);
		const netPayout = Math.max(0, claimAmt - deductible);
		return {
			engine_version: LAB_ENGINE_VERSION,
			calculation_timestamp: ts,
			formula: "IDV = Manufacturer's Listed Selling Price × (1 − Age Depreciation %); Net Claim = Assessed Loss − Compulsory Deductible",
			steps: [
				`Step 1 (Age Slab): Vehicle age ${ageYears} yr(s) maps to IMT depreciation slab = ${depPct}%`,
				`Step 2 (IDV): ₹${exShowroom.toLocaleString("en-IN")} × (1 − ${depPct}%) = ₹${idv.toLocaleString("en-IN")}`,
				`Step 3 (Compulsory Deductible): ₹${claimAmt.toLocaleString("en-IN")} − ₹${deductible.toLocaleString("en-IN")} = ₹${netPayout.toLocaleString("en-IN")} payable`,
				"Step 4 (NCB Effect): Filing an Own-Damage (OD) claim resets No-Claim Bonus (up to 50%) to 0% on next renewal unless NCB Protect add-on is active.",
			],
			outputs: [
				{ label: "Depreciation Slab", value: `${depPct}%` },
				{ label: "Insured Declared Value", value: `₹${idv.toLocaleString("en-IN")}`, highlight: true },
				{ label: "Net Claim Payout", value: `₹${netPayout.toLocaleString("en-IN")}` },
			],
			examTrap:
				"IC-38 General Trap: NCB follows the INSURED (policyholder), NOT the vehicle — and if OD claim < NCB discount loss, paying out-of-pocket can preserve 50% NCB.",
		};
	}

	if (preset === "tax_112a_87a") {
		const normalIncome = Math.max(0, vals.normalIncome ?? 1100000);
		const ltcgGain = Math.max(0, vals.ltcgGain ?? 325000);
		const exemption112A = 125000;
		const taxableLtcg = Math.max(0, ltcgGain - exemption112A);
		const ltcgTax = Math.round(taxableLtcg * 0.125);
		const normalSlabTax =
			normalIncome <= 1200000
				? 0
				: Math.round(
						Math.max(0, Math.min(normalIncome, 800000) - 400000) * 0.05 +
							Math.max(0, Math.min(normalIncome, 1200000) - 800000) * 0.1 +
							Math.max(0, Math.min(normalIncome, 1600000) - 1200000) * 0.15 +
							Math.max(0, Math.min(normalIncome, 2000000) - 1600000) * 0.2 +
							Math.max(0, Math.min(normalIncome, 2400000) - 2000000) * 0.25 +
							Math.max(0, normalIncome - 2400000) * 0.3,
					);
		const totalTaxWithCess = Math.round((normalSlabTax + ltcgTax) * 1.04);
		return {
			engine_version: LAB_ENGINE_VERSION,
			calculation_timestamp: ts,
			formula: "§112A Tax = max(0, Equity LTCG − ₹1,25,000) × 12.5% (strictly excluded from §87A rebate) + 4% Cess",
			steps: [
				`Step 1 (Normal Income under §115BAC): ₹${normalIncome.toLocaleString("en-IN")} → ${normalIncome <= 1200000 ? "₹0 tax via §87A rebate (≤₹12L normal income)" : `Slab tax ₹${normalSlabTax.toLocaleString("en-IN")}`}`,
				`Step 2 (§112A Exemption): ₹${ltcgGain.toLocaleString("en-IN")} − ₹1,25,000 = ₹${taxableLtcg.toLocaleString("en-IN")} taxable equity LTCG`,
				`Step 3 (Special-Rate Tax @ 12.5%): ₹${taxableLtcg.toLocaleString("en-IN")} × 12.5% = ₹${ltcgTax.toLocaleString("en-IN")} (NO §87A rebate allowed!)`,
				`Step 4 (+4% Health & Education Cess): ₹${(normalSlabTax + ltcgTax).toLocaleString("en-IN")} × 1.04 = ₹${totalTaxWithCess.toLocaleString("en-IN")}`,
			],
			outputs: [
				{ label: "Normal Income Tax", value: `₹${normalSlabTax.toLocaleString("en-IN")}` },
				{ label: "§112A LTCG Tax (12.5%)", value: `₹${ltcgTax.toLocaleString("en-IN")}`, highlight: true },
				{ label: "Total Tax (+4% Cess)", value: `₹${totalTaxWithCess.toLocaleString("en-IN")}` },
			],
			examTrap:
				"Finance Act 2025 / Budget 2026 #1 Exam Trap: Even when total income is under ₹12L, special-rate §112A LTCG (12.5%) & §111A STCG (20%) NEVER qualify for the §87A rebate.",
		};
	}

	if (preset === "cfp_fisher_corpus") {
		const annualExp = Math.max(100000, vals.annualExp || 1200000);
		const nominalPct = Math.max(1, vals.nominalPct || 10);
		const inflationPct = Math.max(0, vals.inflationPct || 6);
		const yearsInRet = Math.max(1, vals.yearsInRet || 25);
		const realRate = (1 + nominalPct / 100) / (1 + inflationPct / 100) - 1;
		const pvAnnuityDue =
			Math.abs(realRate) < 1e-6
				? annualExp * yearsInRet
				: annualExp * ((1 - (1 + realRate) ** -yearsInRet) / realRate) * (1 + realRate);
		const corpusRounded = Math.round(pvAnnuityDue);
		return {
			engine_version: LAB_ENGINE_VERSION,
			calculation_timestamp: ts,
			formula: "r_real = [(1 + R_nom) ÷ (1 + i)] − 1; Corpus (Annuity Due) = Exp × [(1 − (1 + r)^−n) ÷ r] × (1 + r)",
			steps: [
				`Step 1 (Exact Fisher Real Rate): (1.${String(nominalPct).padStart(2, "0")} ÷ 1.${String(inflationPct).padStart(2, "0")}) − 1 = ${(realRate * 100).toFixed(4)}% p.a. (NOT simple ${nominalPct - inflationPct}%)`,
				`Step 2 (Ordinary PV Factor for ${yearsInRet} yrs): ${((1 - (1 + realRate) ** -yearsInRet) / realRate).toFixed(4)}`,
				`Step 3 (BGN / Annuity Due Adjustment × (1 + r)): Withdrawals occur at start of each year → Corpus = ₹${corpusRounded.toLocaleString("en-IN")}`,
			],
			outputs: [
				{ label: "Fisher Real Return", value: `${(realRate * 100).toFixed(2)}%` },
				{ label: "Required Corpus (BGN)", value: `₹${(corpusRounded / 10000000).toFixed(2)} Cr`, highlight: true },
				{ label: "Exact Corpus (₹)", value: `₹${corpusRounded.toLocaleString("en-IN")}` },
			],
			examTrap:
				"CFP® India Exam Trap: Always use exact Fisher [(1+R)/(1+i)−1] AND set calculator to BGN (Annuity Due) because retirement expenses start on Day 1 of retirement.",
		};
	}

	// bond_mod_duration
	const macDur = Math.max(0.5, vals.macDur || 7.2);
	const ytmPct = Math.max(0.5, vals.ytmPct || 7.0);
	const freq = Math.max(1, vals.freq || 2);
	const shockBps = vals.shockBps ?? 100;
	const modDur = macDur / (1 + ytmPct / 100 / freq);
	const deltaYPct = shockBps / 100;
	const priceChangePct = -modDur * deltaYPct;
	const newPrice1000 = 1000 * (1 + priceChangePct / 100);
	return {
		engine_version: LAB_ENGINE_VERSION,
		calculation_timestamp: ts,
		formula: "Modified Duration = Macaulay Duration ÷ (1 + YTM/m); ΔP% ≈ −D_mod × Δy",
		steps: [
			`Step 1 (Periodic Yield y/m): ${ytmPct}% ÷ ${freq} = ${(ytmPct / freq).toFixed(2)}% per period`,
			`Step 2 (Modified Duration): ${macDur} ÷ (1 + ${(ytmPct / 100 / freq).toFixed(4)}) = ${modDur.toFixed(3)} years`,
			`Step 3 (Price Shock for ${shockBps >= 0 ? "+" : ""}${shockBps} bps): −${modDur.toFixed(3)} × ${deltaYPct.toFixed(2)}% = ${priceChangePct.toFixed(2)}%`,
			`Step 4 (Per ₹1,000 Bond): New approximate price = ₹${newPrice1000.toFixed(2)}`,
		],
		outputs: [
			{ label: "Modified Duration", value: `${modDur.toFixed(3)} yrs` },
			{ label: "Est. Price Change", value: `${priceChangePct >= 0 ? "+" : ""}${priceChangePct.toFixed(2)}%`, highlight: true },
			{ label: "New Price (₹1,000 Par)", value: `₹${newPrice1000.toFixed(2)}` },
		],
		examTrap:
			"NISM V-D / CFA Trap: For semi-annual bonds, divide YTM by 2 BEFORE computing Modified Duration; forgetting m=2 overstates price sensitivity.",
	};
}

/**
 * Interactive "Practice With Me" Learning Hub for FintekPro Academy tracks.
 *
 * Purpose: Unifies split-screen timed active-recall drills, 3D spaced-repetition flip flashcards,
 * auto-captured Mistake Notebook with wrong-only re-attempt, deterministic Step-by-Step Numerical Lab,
 * Socratic trap explanations (FASP-AI v1.0 compliant), Exam Readiness score, and watermarked A4 PDF print.
 * Inputs: Track metadata, audited MCQ pool, cheat sheet preview, and live youtube-nocookie.com lessons.
 * Outputs: Interactive multi-tab teaching & learning workstation with persistent localStorage progress.
 * Edge cases: Works gracefully for guests & logged-in learners, handles empty video lists or small MCQ sets.
 */
export function AcademyPracticeWithMeHub({
	trackSlug,
	trackName,
	governingBody,
	questions,
	cheatSheet,
	videoLessons = [],
	trademarkDisclaimer,
	candidateLabel = "FintekPro Academy Learner",
	isAuthenticated = false,
}: AcademyPracticeWithMeHubProps) {
	const storageKey = `fintekpro_academy_pwm_v1_${trackSlug}`;
	const flashKey = `fintekpro_academy_flash_v1_${trackSlug}`;
	const [cloudSynced, setCloudSynced] = useState(false);
	const [hydratedFromCloud, setHydratedFromCloud] = useState(false);

	// Active-Recall Practice With Me state
	const [drillMode, setDrillMode] = useState<"all" | "mistakes">("all");
	const [secondsPerQ, setSecondsPerQ] = useState<number>(15);
	const [qIndex, setQIndex] = useState(0);
	const [timeLeft, setTimeLeft] = useState(15);
	const [timerRunning, setTimerRunning] = useState(false);
	const [selectedOption, setSelectedOption] = useState<number | null>(null);
	const [showTutorBreakdown, setShowTutorBreakdown] = useState(false);
	const [sessionScore, setSessionScore] = useState({ correct: 0, attempted: 0 });
	const [activeVideoId, setActiveVideoId] = useState<string>(videoLessons[0]?.youtubeId || "");

	// Mistake Notebook state (persisted per track)
	const [mistakes, setMistakes] = useState<Record<string, MistakeRecord>>(() => {
		try {
			const raw = localStorage.getItem(storageKey);
			return raw ? (JSON.parse(raw) as Record<string, MistakeRecord>) : {};
		} catch {
			return {};
		}
	});

	// Flashcards mastery state
	const [masteredCards, setMasteredCards] = useState<Record<string, boolean>>(() => {
		try {
			const raw = localStorage.getItem(flashKey);
			return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
		} catch {
			return {};
		}
	});
	const [cardIndex, setCardIndex] = useState(0);
	const [cardFlipped, setCardFlipped] = useState(false);

	// Step-by-Step Numerical Lab state
	const defaultPreset: NumericalLabPreset =
		trackSlug === "irdai"
			? "irdai_room_rent"
			: trackSlug === "cfp"
				? "cfp_fisher_corpus"
				: trackSlug === "cfa" || trackSlug === "frm"
					? "bond_mod_duration"
					: "tax_112a_87a";
	const [labPreset, setLabPreset] = useState<NumericalLabPreset>(defaultPreset);
	const [labInputs, setLabInputs] = useState<Record<string, number>>({
		roomCap: 5000,
		chosenRoom: 8000,
		days: 5,
		assocBill: 160000,
		exShowroom: 1200000,
		ageYears: 2.5,
		claimAmt: 150000,
		deductible: 1000,
		normalIncome: 1100000,
		ltcgGain: 325000,
		annualExp: 1200000,
		nominalPct: 10,
		inflationPct: 6,
		yearsInRet: 25,
		macDur: 7.2,
		ytmPct: 7.0,
		freq: 2,
		shockBps: 100,
	});

	useEffect(() => {
		if (videoLessons.length > 0 && !activeVideoId) {
			setActiveVideoId(videoLessons[0].youtubeId);
		}
	}, [videoLessons, activeVideoId]);

	// Cross-device PostgreSQL hydration for signed-in learners (seamless merge with localStorage)
	useEffect(() => {
		if (!isAuthenticated) {
			setCloudSynced(false);
			setHydratedFromCloud(false);
			return;
		}
		let cancelled = false;
		authedFetch(`/api/academy/practice-state/${encodeURIComponent(trackSlug)}`, { credentials: "include" })
			.then((r) => (r.ok ? r.json() : null))
			.then((json: { success?: boolean; data?: { mistakes?: Record<string, MistakeRecord>; masteredCards?: Record<string, boolean>; synced?: boolean } } | null) => {
				if (cancelled || !json?.success || !json.data) return;
				if (json.data.mistakes && Object.keys(json.data.mistakes).length > 0) {
					setMistakes((prev) => ({ ...json.data!.mistakes, ...prev }));
				}
				if (json.data.masteredCards && Object.keys(json.data.masteredCards).length > 0) {
					setMasteredCards((prev) => ({ ...json.data!.masteredCards, ...prev }));
				}
				setCloudSynced(Boolean(json.data.synced));
				setHydratedFromCloud(true);
			})
			.catch(() => {
				if (!cancelled) setHydratedFromCloud(true);
			});
		return () => {
			cancelled = true;
		};
	}, [isAuthenticated, trackSlug]);

	useEffect(() => {
		try {
			localStorage.setItem(storageKey, JSON.stringify(mistakes));
		} catch {
			// Ignore storage quota errors in restricted browsing modes
		}
	}, [mistakes, storageKey]);

	useEffect(() => {
		try {
			localStorage.setItem(flashKey, JSON.stringify(masteredCards));
		} catch {
			// Ignore storage quota errors
		}
	}, [masteredCards, flashKey]);

	// Build flashcards from cheatSheet formulas + examTraps
	const flashcards: FlashcardItem[] = useMemo(() => {
		const list: FlashcardItem[] = [];
		for (let i = 0; i < (cheatSheet?.formulas.length ?? 0); i++) {
			const f = cheatSheet!.formulas[i];
			list.push({
				id: `formula-${i}`,
				kind: "formula",
				badge: `FORMULA ${i + 1}`,
				front: f.label,
				back: f.formula,
				workedExample: f.workedExample,
			});
		}
		for (let i = 0; i < (cheatSheet?.examTraps.length ?? 0); i++) {
			const t = cheatSheet!.examTraps[i];
			const splitIdx = t.indexOf(":");
			const front =
				splitIdx > 8 && splitIdx < 70
					? `Exam Trap: ${t.slice(0, splitIdx).trim()}?`
					: `High-Yield Exam Trap #${i + 1} (${cheatSheet?.seriesCode || trackName})`;
			list.push({
				id: `trap-${i}`,
				kind: "trap",
				badge: `EXAM TRAP ${i + 1}`,
				front,
				back: t,
			});
		}
		return list;
	}, [cheatSheet, trackName]);

	const unresolvedMistakeQuestions = useMemo(
		() => questions.filter((q) => mistakes[q.id] && !mistakes[q.id].resolved),
		[questions, mistakes],
	);

	const activePool = useMemo(() => {
		if (drillMode === "mistakes" && unresolvedMistakeQuestions.length > 0) {
			return unresolvedMistakeQuestions;
		}
		return questions;
	}, [drillMode, unresolvedMistakeQuestions, questions]);

	const currentQ = activePool[qIndex % Math.max(1, activePool.length)];

	// Countdown ticker
	useEffect(() => {
		if (!timerRunning || secondsPerQ <= 0 || selectedOption !== null) return;
		if (timeLeft <= 0) {
			setTimerRunning(false);
			return;
		}
		const id = window.setTimeout(() => setTimeLeft((t) => Math.max(0, t - 1)), 1000);
		return () => window.clearTimeout(id);
	}, [timerRunning, timeLeft, secondsPerQ, selectedOption]);

	const handleSelectOption = (idx: number) => {
		if (!currentQ || selectedOption !== null) return;
		setSelectedOption(idx);
		setTimerRunning(false);
		const isCorrect = idx === currentQ.correctIndex;
		setSessionScore((prev) => ({
			correct: prev.correct + (isCorrect ? 1 : 0),
			attempted: prev.attempted + 1,
		}));

		if (!isCorrect) {
			setMistakes((prev) => ({
				...prev,
				[currentQ.id]: {
					id: currentQ.id,
					wrongAttempts: (prev[currentQ.id]?.wrongAttempts ?? 0) + 1,
					bookmarked: prev[currentQ.id]?.bookmarked ?? false,
					resolved: false,
					lastWrongOption: idx,
					updatedAt: new Date().toISOString(),
				},
			}));
		} else if (mistakes[currentQ.id] && !mistakes[currentQ.id].resolved) {
			setMistakes((prev) => ({
				...prev,
				[currentQ.id]: {
					...prev[currentQ.id],
					resolved: true,
					updatedAt: new Date().toISOString(),
				},
			}));
		}
	};

	const toggleBookmark = (qId: string) => {
		setMistakes((prev) => {
			const existing = prev[qId];
			if (existing) {
				return {
					...prev,
					[qId]: { ...existing, bookmarked: !existing.bookmarked, updatedAt: new Date().toISOString() },
				};
			}
			return {
				...prev,
				[qId]: {
					id: qId,
					wrongAttempts: 0,
					bookmarked: true,
					resolved: false,
					updatedAt: new Date().toISOString(),
				},
			};
		});
	};

	const advanceQuestion = (delta: number) => {
		if (activePool.length === 0) return;
		const nextIdx = (qIndex + delta + activePool.length) % activePool.length;
		setQIndex(nextIdx);
		setSelectedOption(null);
		setShowTutorBreakdown(false);
		setTimeLeft(secondsPerQ);
		setTimerRunning(secondsPerQ > 0);
	};

	// Exam Readiness Gauge calculation (deterministic weighted score)
	const masteredCardCount = flashcards.filter((c) => masteredCards[c.id]).length;
	const flashPct = flashcards.length > 0 ? Math.round((masteredCardCount / flashcards.length) * 100) : 0;
	const drillAccPct =
		sessionScore.attempted > 0 ? Math.round((sessionScore.correct / sessionScore.attempted) * 100) : 0;
	const unresolvedCount = unresolvedMistakeQuestions.length;
	const readinessPct = Math.min(
		100,
		Math.max(
			0,
			Math.round(
				(sessionScore.attempted > 0 ? drillAccPct * 0.6 : 0) +
					flashPct * 0.4 -
					Math.min(15, unresolvedCount * 3),
			),
		),
	);

	// Debounced cross-device cloud save when signed-in learner updates Mistake Notebook or Flashcards
	useEffect(() => {
		if (!isAuthenticated || !hydratedFromCloud) return;
		const timer = window.setTimeout(() => {
			authedFetch(`/api/academy/practice-state/${encodeURIComponent(trackSlug)}`, {
				method: "PUT",
				credentials: "include",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ mistakes, masteredCards, readinessPct }),
			})
				.then((r) => {
					if (r.ok) setCloudSynced(true);
				})
				.catch(() => {
					// Graceful localStorage fallback
				});
		}, 900);
		return () => window.clearTimeout(timer);
	}, [isAuthenticated, hydratedFromCloud, trackSlug, mistakes, masteredCards, readinessPct]);

	const labResult = useMemo(() => evaluateNumericalPreset(labPreset, labInputs), [labPreset, labInputs]);

	const handlePrintRevisionPdf = () => {
		const win = window.open("", "_blank", "width=900,height=700");
		if (!win) return;
		const formulasHtml = (cheatSheet?.formulas ?? [])
			.map(
				(f) =>
					`<div class="box"><strong>${f.label}</strong><div class="mono">${f.formula}</div><div class="muted">Example: ${f.workedExample}</div></div>`,
			)
			.join("");
		const trapsHtml = (cheatSheet?.examTraps ?? []).map((t) => `<li>${t}</li>`).join("");
		win.document.write(`<!doctype html>
<html><head><title>${trackName} — FintekPro 1-Page Revision Sheet</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;padding:28px;color:#0f172a;position:relative;}
.wm{position:fixed;top:45%;left:12%;font-size:44px;color:rgba(15,23,42,0.06);transform:rotate(-28deg);pointer-events:none;font-weight:800;}
h1{font-size:20px;margin:0 0 4px;} .sub{font-size:12px;color:#475569;margin-bottom:14px;}
h2{font-size:14px;border-bottom:2px solid #0284c7;padding-bottom:3px;margin:16px 0 8px;}
.box{border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;margin-bottom:8px;page-break-inside:avoid;}
.mono{font-family:ui-monospace,SFMono-Regular,monospace;font-size:12px;color:#0369a1;margin:4px 0;}
.muted{font-size:11px;color:#475569;} ul{padding-left:18px;font-size:12px;} li{margin-bottom:5px;}
.footer{margin-top:18px;font-size:10px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:8px;}
</style></head><body>
<div class="wm">FINTEKPRO.COM • ${candidateLabel.toUpperCase()}</div>
<h1>${trackName} — 1-Page Exam Revision Sheet</h1>
<div class="sub">${cheatSheet?.seriesCode || governingBody} • ${cheatSheet?.regulatoryEdition || "2026 Edition"} • Issued to ${candidateLabel}</div>
<h2>High-Yield Formulas & Worked Examples</h2>${formulasHtml || "<p class='muted'>See Academy portal for full syllabus sheet.</p>"}
<h2>Top Regulatory Exam Traps</h2><ul>${trapsHtml || "<li>Review timed drills inside academy.fintekpro.com.</li>"}</ul>
<div class="footer">${trademarkDisclaimer} • Generated via academy.fintekpro.com (Zero-Cost Printable Study Aid)</div>
<script>window.onload=function(){window.print();}</script>
</body></html>`);
		win.document.close();
	};

	const activeCard = flashcards[cardIndex % Math.max(1, flashcards.length)];

	return (
		<section className="p-5 rounded-2xl border-2 border-indigo-500/30 bg-card shadow-sm space-y-4">
			{/* Top Readiness & Toolbar Header */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/60">
				<div className="space-y-0.5">
					<div className="flex items-center gap-2 flex-wrap">
						<Badge className="bg-indigo-600 text-white text-[10px] font-mono">
							PRACTICE WITH ME STUDIO
						</Badge>
						<Badge variant="outline" className="text-[10px] font-mono border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
							{questions.length} Drills • {flashcards.length} Flashcards
						</Badge>
						{cloudSynced && (
							<Badge variant="outline" className="text-[10px] font-mono border-sky-500/40 text-sky-600 dark:text-sky-400">
								Cloud Synced ✓
							</Badge>
						)}
					</div>
					<h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
						<Flame className="h-4 w-4 text-amber-500" />
						Interactive Active-Recall &amp; Numerical Lab
					</h2>
				</div>

				<div className="flex items-center gap-2 flex-wrap">
					<div className="px-3 py-1.5 rounded-xl bg-muted/60 border border-border flex items-center gap-2">
						<Trophy className="h-3.5 w-3.5 text-amber-500" />
						<div className="text-[11px]">
							<span className="text-muted-foreground">Readiness: </span>
							<strong className="font-mono text-foreground">{readinessPct}%</strong>
						</div>
					</div>
					<Button
						type="button"
						size="sm"
						variant="outline"
						onClick={handlePrintRevisionPdf}
						className="h-8 text-xs font-semibold gap-1.5"
					>
						<Printer className="h-3.5 w-3.5 text-sky-500" />
						<span>1-Page PDF</span>
					</Button>
				</div>
			</div>

			<Tabs defaultValue="practice" className="w-full">
				<TabsList className="grid w-full grid-cols-2 sm:grid-cols-4 h-auto gap-1 p-1">
					<TabsTrigger value="practice" className="text-xs font-bold gap-1.5 py-2">
						<Timer className="h-3.5 w-3.5 text-indigo-500" />
						<span>Practice With Me</span>
					</TabsTrigger>
					<TabsTrigger value="flashcards" className="text-xs font-bold gap-1.5 py-2">
						<Layers className="h-3.5 w-3.5 text-amber-500" />
						<span>Flashcards ({masteredCardCount}/{flashcards.length})</span>
					</TabsTrigger>
					<TabsTrigger value="mistakes" className="text-xs font-bold gap-1.5 py-2">
						<Bookmark className="h-3.5 w-3.5 text-rose-500" />
						<span>Mistake Book ({unresolvedCount})</span>
					</TabsTrigger>
					<TabsTrigger value="lab" className="text-xs font-bold gap-1.5 py-2">
						<Calculator className="h-3.5 w-3.5 text-emerald-500" />
						<span>Numerical Lab</span>
					</TabsTrigger>
				</TabsList>

				{/* TAB 1: SPLIT-SCREEN PRACTICE WITH ME TIMED DRILL */}
				<TabsContent value="practice" className="pt-3 space-y-4">
					{activePool.length === 0 ? (
						<div className="p-4 rounded-xl border border-border text-xs text-muted-foreground">
							Questions for this track are loading. Use Flashcards or Numerical Lab to revise right away.
						</div>
					) : (
						<div className={videoLessons.length > 0 ? "grid grid-cols-1 xl:grid-cols-12 gap-4 items-start" : "space-y-3"}>
							{/* Optional Split-Screen Video Sync Player (Zero GCP hosting: youtube-nocookie.com only) */}
							{videoLessons.length > 0 && (
								<div className="xl:col-span-5 space-y-2.5">
									<div className="relative w-full aspect-video rounded-xl overflow-hidden bg-slate-950 border border-border">
										<iframe
											src={`https://www.youtube-nocookie.com/embed/${activeVideoId || videoLessons[0].youtubeId}?rel=0&modestbranding=1`}
											title="Practice With Me Guided Video"
											className="w-full h-full border-0"
											allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
											allowFullScreen
										/>
										<div className="pointer-events-none absolute top-2 right-2 px-2 py-0.5 rounded bg-black/50 text-[9px] font-mono text-white/75">
											fintekpro.com • {candidateLabel}
										</div>
									</div>
									<div className="flex items-center gap-1.5 overflow-x-auto pb-1">
										{videoLessons.slice(0, 6).map((v) => (
											<button
												key={v.id}
												type="button"
												onClick={() => setActiveVideoId(v.youtubeId)}
												className={`px-2.5 py-1 rounded-lg border text-[10px] font-mono shrink-0 transition-colors flex items-center gap-1 ${
													activeVideoId === v.youtubeId
														? "border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-bold"
														: "border-border bg-muted/40 text-muted-foreground hover:text-foreground"
												}`}
											>
												<Play className="h-2.5 w-2.5" />
												<span>{v.badge}</span>
											</button>
										))}
									</div>
								</div>
							)}

							{/* Active-Recall Timed MCQ Pad */}
							<div className={videoLessons.length > 0 ? "xl:col-span-7 space-y-3" : "space-y-3"}>
								{/* Control Bar */}
								<div className="flex items-center justify-between gap-2 flex-wrap">
									<div className="flex items-center gap-1.5 flex-wrap">
										<Badge variant="outline" className="font-mono text-[10px]">
											Q {(qIndex % activePool.length) + 1} / {activePool.length}
										</Badge>
										{drillMode === "mistakes" && (
											<Badge className="bg-rose-600 text-white text-[10px] font-mono">
												MISTAKE RE-ATTEMPT MODE
											</Badge>
										)}
										<Badge variant="secondary" className="text-[10px] font-mono">
											Score: {sessionScore.correct}/{sessionScore.attempted}
										</Badge>
									</div>

									<div className="flex items-center gap-1.5">
										{[10, 15, 0].map((sec) => (
											<button
												key={sec}
												type="button"
												onClick={() => {
													setSecondsPerQ(sec);
													setTimeLeft(sec);
													setTimerRunning(sec > 0 && selectedOption === null);
												}}
												className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
													secondsPerQ === sec
														? "border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-bold"
														: "border-border text-muted-foreground"
												}`}
											>
												{sec === 0 ? "Untimed" : `${sec}s`}
											</button>
										))}
										{secondsPerQ > 0 && selectedOption === null && (
											<Button
												type="button"
												size="sm"
												variant={timerRunning ? "destructive" : "default"}
												className="h-6 px-2 text-[10px] font-mono gap-1"
												onClick={() => {
													if (!timerRunning && timeLeft === 0) setTimeLeft(secondsPerQ);
													setTimerRunning((r) => !r);
												}}
											>
												<Timer className="h-3 w-3" />
												<span>{timerRunning ? `${timeLeft}s` : "Start Timer"}</span>
											</Button>
										)}
									</div>
								</div>

								{/* Visual Countdown Bar */}
								{secondsPerQ > 0 && (
									<Progress
										value={selectedOption !== null ? 100 : Math.round((timeLeft / secondsPerQ) * 100)}
										className="h-1.5"
									/>
								)}

								{/* Question Card */}
								{currentQ && (
									<div className="p-4 rounded-xl border border-border bg-muted/20 space-y-3">
										<div className="flex items-start justify-between gap-2">
											<div className="space-y-1">
												<div className="text-[10px] font-mono uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
													{currentQ.topic} • {currentQ.chapterTitle}
												</div>
												<p className="text-sm font-bold text-foreground leading-snug">
													{currentQ.question}
												</p>
											</div>
											<Button
												type="button"
												size="icon"
												variant="ghost"
												aria-label="Bookmark to Mistake Notebook"
												onClick={() => toggleBookmark(currentQ.id)}
												className="h-7 w-7 shrink-0"
											>
												<Bookmark
													className={`h-4 w-4 ${
														mistakes[currentQ.id]?.bookmarked
															? "fill-amber-500 text-amber-500"
															: "text-muted-foreground"
													}`}
												/>
											</Button>
										</div>

										{timeLeft === 0 && selectedOption === null && secondsPerQ > 0 && (
											<div className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs text-amber-700 dark:text-amber-300 font-semibold">
												Time&apos;s up! Pick your best answer below to reveal the regulatory explanation.
											</div>
										)}

										<div className="space-y-2">
											{currentQ.options.map((opt, idx) => {
												const isPicked = selectedOption === idx;
												const isCorrect = idx === currentQ.correctIndex;
												const revealed = selectedOption !== null;
												let cls =
													"border-border bg-card hover:border-indigo-500/60 text-foreground";
												if (revealed && isCorrect) {
													cls =
														"border-emerald-500 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200 font-semibold";
												} else if (revealed && isPicked && !isCorrect) {
													cls =
														"border-rose-500 bg-rose-500/15 text-rose-900 dark:text-rose-200";
												}
												return (
													<button
														key={`${currentQ.id}-opt-${idx}`}
														type="button"
														disabled={revealed}
														onClick={() => handleSelectOption(idx)}
														className={`w-full text-left px-3 py-2.5 rounded-lg border text-xs transition-all flex items-center justify-between gap-2 ${cls}`}
													>
														<span>
															<strong className="font-mono mr-2">
																{String.fromCharCode(65 + idx)}.
															</strong>
															{opt}
														</span>
														{revealed && isCorrect && (
															<CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
														)}
														{revealed && isPicked && !isCorrect && (
															<XCircle className="h-4 w-4 text-rose-500 shrink-0" />
														)}
													</button>
												);
											})}
										</div>

										{selectedOption !== null && (
											<div className="space-y-2 pt-1">
												<div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs leading-relaxed">
													<strong className="text-emerald-700 dark:text-emerald-300">
														Regulatory Explanation:{" "}
													</strong>
													{currentQ.explanation}
												</div>

												<div className="flex items-center justify-between gap-2 flex-wrap">
													<Button
														type="button"
														size="sm"
														variant="outline"
														onClick={() => setShowTutorBreakdown((s) => !s)}
														className="h-7 text-[11px] gap-1"
													>
														<Lightbulb className="h-3.5 w-3.5 text-amber-500" />
														<span>
															{showTutorBreakdown
																? "Hide Exam Tutor Hint"
																: "Ask Clara: Why Do Candidates Miss This?"}
														</span>
													</Button>

													<div className="flex items-center gap-1.5">
														<Button
															type="button"
															size="sm"
															variant="outline"
															className="h-7 px-2 text-xs"
															onClick={() => advanceQuestion(-1)}
														>
															<ChevronLeft className="h-3.5 w-3.5" />
														</Button>
														<Button
															type="button"
															size="sm"
															className="h-7 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold gap-1"
															onClick={() => advanceQuestion(1)}
														>
															<span>Next Question</span>
															<ChevronRight className="h-3.5 w-3.5" />
														</Button>
													</div>
												</div>

												{showTutorBreakdown && (
													<div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs space-y-1.5">
														<div className="font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
															<Sparkles className="h-3.5 w-3.5" />
															<span>Exam Tutor Socratic Breakdown ({currentQ.topic})</span>
														</div>
														<p className="text-foreground/90">
															<strong>Key Anchor:</strong> Option{" "}
															<span className="font-mono font-bold">
																{String.fromCharCode(65 + currentQ.correctIndex)}
															</span>{" "}
															matches the statutory/syllabus rule in{" "}
															<em>{currentQ.chapterTitle}</em>.
															{selectedOption !== currentQ.correctIndex
																? ` Your pick (${String.fromCharCode(65 + selectedOption)}) is a classic exam distractor and has been saved to your Mistake Notebook for spaced re-attempt.`
																: " Great recall — eliminate distractors that cite outdated pre-2024 slabs or reversed formulas."}
														</p>
														<p className="text-[10px] text-muted-foreground">
															Educational decision-support guidance only (FASP-AI v1.0). Always verify statutory thresholds against the official workbook.
														</p>
													</div>
												)}
											</div>
										)}
									</div>
								)}
							</div>
						</div>
					)}
				</TabsContent>

				{/* TAB 2: 3D FLIP FLASHCARDS (SPACED REPETITION) */}
				<TabsContent value="flashcards" className="pt-3 space-y-3">
					{flashcards.length === 0 ? (
						<div className="p-4 rounded-xl border border-border text-xs text-muted-foreground">
							Flashcards auto-populate from this track&apos;s formula &amp; exam-trap cheat sheet.
						</div>
					) : (
						activeCard && (
							<div className="space-y-3">
								<div className="flex items-center justify-between text-xs">
									<span className="text-muted-foreground">
										Card {(cardIndex % flashcards.length) + 1} of {flashcards.length} •{" "}
										<strong>{flashPct}% Mastered</strong>
									</span>
									<Button
										type="button"
										size="sm"
										variant="ghost"
										className="h-7 text-[11px] gap-1"
										onClick={() => {
											setMasteredCards({});
											setCardIndex(0);
											setCardFlipped(false);
										}}
									>
										<RotateCcw className="h-3 w-3" />
										<span>Reset Deck</span>
									</Button>
								</div>
								<Progress value={flashPct} className="h-1.5" />

								<button
									type="button"
									onClick={() => setCardFlipped((f) => !f)}
									className="w-full min-h-[170px] p-6 rounded-2xl border-2 border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-card to-indigo-500/10 text-left transition-all hover:border-amber-500/60 flex flex-col justify-between gap-3"
								>
									<div className="flex items-center justify-between">
										<Badge className={activeCard.kind === "formula" ? "bg-indigo-600 text-white text-[10px] font-mono" : "bg-amber-600 text-white text-[10px] font-mono"}>
											{activeCard.badge}
										</Badge>
										<span className="text-[10px] font-mono uppercase text-muted-foreground">
											{cardFlipped ? "ANSWER SIDE • TAP TO FLIP" : "PROMPT SIDE • TAP TO REVEAL"}
										</span>
									</div>

									{!cardFlipped ? (
										<div className="py-3 text-base sm:text-lg font-extrabold text-foreground">
											{activeCard.front}
										</div>
									) : (
										<div className="space-y-2 py-1">
											<div className="text-sm font-mono font-bold text-indigo-700 dark:text-indigo-300">
												{activeCard.back}
											</div>
											{activeCard.workedExample && (
												<div className="text-xs text-muted-foreground bg-background/70 border border-border rounded-lg p-2.5">
													<strong>Worked Example:</strong> {activeCard.workedExample}
												</div>
											)}
										</div>
									)}

									<div className="text-[11px] text-muted-foreground flex items-center justify-between">
										<span>{cheatSheet?.regulatoryEdition || governingBody}</span>
										{masteredCards[activeCard.id] && (
											<span className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
												<CheckCircle2 className="h-3.5 w-3.5" /> Mastered
											</span>
										)}
									</div>
								</button>

								<div className="flex items-center justify-between gap-2 flex-wrap">
									<div className="flex items-center gap-2">
										<Button
											type="button"
											size="sm"
											variant="outline"
											className="h-8 text-xs gap-1 border-rose-500/40 text-rose-600 dark:text-rose-400"
											onClick={() => {
												setMasteredCards((prev) => ({ ...prev, [activeCard.id]: false }));
												setCardFlipped(false);
												setCardIndex((i) => (i + 1) % flashcards.length);
											}}
										>
											<RotateCcw className="h-3.5 w-3.5" />
											<span>Review Again</span>
										</Button>
										<Button
											type="button"
											size="sm"
											className="h-8 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
											onClick={() => {
												setMasteredCards((prev) => ({ ...prev, [activeCard.id]: true }));
												setCardFlipped(false);
												setCardIndex((i) => (i + 1) % flashcards.length);
											}}
										>
											<CheckCircle2 className="h-3.5 w-3.5" />
											<span>Got It — Mastered</span>
										</Button>
									</div>

									<div className="flex items-center gap-1.5">
										<Button
											type="button"
											size="sm"
											variant="outline"
											className="h-8 px-2.5"
											onClick={() => {
												setCardFlipped(false);
												setCardIndex((i) => (i - 1 + flashcards.length) % flashcards.length);
											}}
										>
											<ChevronLeft className="h-4 w-4" />
										</Button>
										<Button
											type="button"
											size="sm"
											variant="outline"
											className="h-8 px-2.5"
											onClick={() => {
												setCardFlipped(false);
												setCardIndex((i) => (i + 1) % flashcards.length);
											}}
										>
											<ChevronRight className="h-4 w-4" />
										</Button>
									</div>
								</div>
							</div>
						)
					)}
				</TabsContent>

				{/* TAB 3: AUTO-CAPTURED MISTAKE NOTEBOOK */}
				<TabsContent value="mistakes" className="pt-3 space-y-3">
					{unresolvedMistakeQuestions.length === 0 ? (
						<div className="p-5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-center space-y-1.5">
							<BookOpen className="h-6 w-6 text-emerald-500 mx-auto" />
							<div className="text-sm font-bold">Your Mistake Notebook Is Clean!</div>
							<p className="text-xs text-muted-foreground">
								Any wrong answer or bookmarked question in Practice With Me is automatically logged here for targeted re-attempt.
							</p>
						</div>
					) : (
						<div className="space-y-3">
							<div className="flex items-center justify-between gap-2 flex-wrap">
								<p className="text-xs text-muted-foreground">
									<strong>{unresolvedMistakeQuestions.length}</strong> question(s) need review. Answering correctly in Re-Attempt Mode marks them resolved automatically.
								</p>
								<Button
									type="button"
									size="sm"
									className="h-8 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold gap-1.5"
									onClick={() => {
										setDrillMode("mistakes");
										setQIndex(0);
										setSelectedOption(null);
										setTimeLeft(secondsPerQ);
									}}
								>
									<Flame className="h-3.5 w-3.5" />
									<span>Re-Attempt Wrong Questions Only</span>
								</Button>
							</div>
							<div className="space-y-2">
								{unresolvedMistakeQuestions.map((q) => {
									const rec = mistakes[q.id];
									return (
										<div
											key={q.id}
											className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/5 space-y-1.5"
										>
											<div className="flex items-center justify-between gap-2">
												<Badge variant="outline" className="text-[10px] font-mono border-rose-500/40 text-rose-600 dark:text-rose-400">
													{q.topic} • {rec?.wrongAttempts || 0} miss(es)
												</Badge>
												<Button
													type="button"
													size="sm"
													variant="ghost"
													className="h-6 text-[10px]"
													onClick={() =>
														setMistakes((prev) => ({
															...prev,
															[q.id]: { ...prev[q.id], resolved: true, updatedAt: new Date().toISOString() },
														}))
													}
												>
													Mark Resolved ✓
												</Button>
											</div>
											<p className="text-xs font-bold text-foreground">{q.question}</p>
											<p className="text-[11px] text-emerald-700 dark:text-emerald-300">
												<strong>Correct ({String.fromCharCode(65 + q.correctIndex)}):</strong>{" "}
												{q.options[q.correctIndex]}
											</p>
										</div>
									);
								})}
							</div>
						</div>
					)}
				</TabsContent>

				{/* TAB 4: STEP-BY-STEP INTERACTIVE EXAM NUMERICAL LAB */}
				<TabsContent value="lab" className="pt-3 space-y-3">
					<div className="flex items-center gap-1.5 flex-wrap">
						{(
							[
								{ id: "irdai_room_rent", label: "IRDAI Room-Rent Proportionate" },
								{ id: "irdai_motor_idv", label: "IRDAI Motor IDV & NCB" },
								{ id: "tax_112a_87a", label: "Budget 2026 §112A & §87A Trap" },
								{ id: "cfp_fisher_corpus", label: "CFP Fisher Real Corpus" },
								{ id: "bond_mod_duration", label: "Bond Modified Duration" },
							] as Array<{ id: NumericalLabPreset; label: string }>
						).map((p) => (
							<button
								key={p.id}
								type="button"
								onClick={() => setLabPreset(p.id)}
								className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-all ${
									labPreset === p.id
										? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
										: "border-border bg-muted/40 text-muted-foreground hover:text-foreground"
								}`}
							>
								{p.label}
							</button>
						))}
					</div>

					{/* Preset Dynamic Inputs */}
					<div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-muted/30 border border-border">
						{labPreset === "irdai_room_rent" && (
							<>
								<div className="space-y-1">
									<label htmlFor="lab-room-cap" className="text-[10px] text-muted-foreground font-mono">Room Cap (₹/day)</label>
									<Input id="lab-room-cap" type="number" className="h-8 text-xs font-mono" value={labInputs.roomCap} onChange={(e) => setLabInputs((v) => ({ ...v, roomCap: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-chosen-room" className="text-[10px] text-muted-foreground font-mono">Chosen Room (₹/day)</label>
									<Input id="lab-chosen-room" type="number" className="h-8 text-xs font-mono" value={labInputs.chosenRoom} onChange={(e) => setLabInputs((v) => ({ ...v, chosenRoom: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-days" className="text-[10px] text-muted-foreground font-mono">Days</label>
									<Input id="lab-days" type="number" className="h-8 text-xs font-mono" value={labInputs.days} onChange={(e) => setLabInputs((v) => ({ ...v, days: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-assoc-bill" className="text-[10px] text-muted-foreground font-mono">Associate Bill (₹)</label>
									<Input id="lab-assoc-bill" type="number" className="h-8 text-xs font-mono" value={labInputs.assocBill} onChange={(e) => setLabInputs((v) => ({ ...v, assocBill: Number(e.target.value) }))} />
								</div>
							</>
						)}
						{labPreset === "irdai_motor_idv" && (
							<>
								<div className="space-y-1">
									<label htmlFor="lab-ex-showroom" className="text-[10px] text-muted-foreground font-mono">Ex-Showroom (₹)</label>
									<Input id="lab-ex-showroom" type="number" className="h-8 text-xs font-mono" value={labInputs.exShowroom} onChange={(e) => setLabInputs((v) => ({ ...v, exShowroom: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-age-yrs" className="text-[10px] text-muted-foreground font-mono">Vehicle Age (Yrs)</label>
									<Input id="lab-age-yrs" type="number" step="0.5" className="h-8 text-xs font-mono" value={labInputs.ageYears} onChange={(e) => setLabInputs((v) => ({ ...v, ageYears: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-claim-amt" className="text-[10px] text-muted-foreground font-mono">Assessed Claim (₹)</label>
									<Input id="lab-claim-amt" type="number" className="h-8 text-xs font-mono" value={labInputs.claimAmt} onChange={(e) => setLabInputs((v) => ({ ...v, claimAmt: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-deductible" className="text-[10px] text-muted-foreground font-mono">Deductible (₹)</label>
									<Input id="lab-deductible" type="number" className="h-8 text-xs font-mono" value={labInputs.deductible} onChange={(e) => setLabInputs((v) => ({ ...v, deductible: Number(e.target.value) }))} />
								</div>
							</>
						)}
						{labPreset === "tax_112a_87a" && (
							<>
								<div className="space-y-1 col-span-2">
									<label htmlFor="lab-normal-inc" className="text-[10px] text-muted-foreground font-mono">Normal Taxable Income (§115BAC ₹)</label>
									<Input id="lab-normal-inc" type="number" className="h-8 text-xs font-mono" value={labInputs.normalIncome} onChange={(e) => setLabInputs((v) => ({ ...v, normalIncome: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1 col-span-2">
									<label htmlFor="lab-ltcg-gain" className="text-[10px] text-muted-foreground font-mono">Equity / MF LTCG §112A (₹)</label>
									<Input id="lab-ltcg-gain" type="number" className="h-8 text-xs font-mono" value={labInputs.ltcgGain} onChange={(e) => setLabInputs((v) => ({ ...v, ltcgGain: Number(e.target.value) }))} />
								</div>
							</>
						)}
						{labPreset === "cfp_fisher_corpus" && (
							<>
								<div className="space-y-1">
									<label htmlFor="lab-ann-exp" className="text-[10px] text-muted-foreground font-mono">Annual Expense (₹)</label>
									<Input id="lab-ann-exp" type="number" className="h-8 text-xs font-mono" value={labInputs.annualExp} onChange={(e) => setLabInputs((v) => ({ ...v, annualExp: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-nom-pct" className="text-[10px] text-muted-foreground font-mono">Nominal Return %</label>
									<Input id="lab-nom-pct" type="number" step="0.5" className="h-8 text-xs font-mono" value={labInputs.nominalPct} onChange={(e) => setLabInputs((v) => ({ ...v, nominalPct: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-inf-pct" className="text-[10px] text-muted-foreground font-mono">Inflation %</label>
									<Input id="lab-inf-pct" type="number" step="0.5" className="h-8 text-xs font-mono" value={labInputs.inflationPct} onChange={(e) => setLabInputs((v) => ({ ...v, inflationPct: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-ret-yrs" className="text-[10px] text-muted-foreground font-mono">Retirement Yrs</label>
									<Input id="lab-ret-yrs" type="number" className="h-8 text-xs font-mono" value={labInputs.yearsInRet} onChange={(e) => setLabInputs((v) => ({ ...v, yearsInRet: Number(e.target.value) }))} />
								</div>
							</>
						)}
						{labPreset === "bond_mod_duration" && (
							<>
								<div className="space-y-1">
									<label htmlFor="lab-mac-dur" className="text-[10px] text-muted-foreground font-mono">Macaulay Dur (Yrs)</label>
									<Input id="lab-mac-dur" type="number" step="0.1" className="h-8 text-xs font-mono" value={labInputs.macDur} onChange={(e) => setLabInputs((v) => ({ ...v, macDur: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-ytm-pct" className="text-[10px] text-muted-foreground font-mono">YTM (%)</label>
									<Input id="lab-ytm-pct" type="number" step="0.1" className="h-8 text-xs font-mono" value={labInputs.ytmPct} onChange={(e) => setLabInputs((v) => ({ ...v, ytmPct: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-freq" className="text-[10px] text-muted-foreground font-mono">Coupons / Yr (m)</label>
									<Input id="lab-freq" type="number" className="h-8 text-xs font-mono" value={labInputs.freq} onChange={(e) => setLabInputs((v) => ({ ...v, freq: Number(e.target.value) }))} />
								</div>
								<div className="space-y-1">
									<label htmlFor="lab-shock-bps" className="text-[10px] text-muted-foreground font-mono">Yield Shock (bps)</label>
									<Input id="lab-shock-bps" type="number" step="25" className="h-8 text-xs font-mono" value={labInputs.shockBps} onChange={(e) => setLabInputs((v) => ({ ...v, shockBps: Number(e.target.value) }))} />
								</div>
							</>
						)}
					</div>

					{/* Live Deterministic Step-by-Step Proof */}
					<div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/30 space-y-3">
						<div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
							{labResult.outputs.map((o) => (
								<div key={o.label} className="p-2.5 rounded-lg bg-card border border-border">
									<div className="text-[10px] font-mono uppercase text-muted-foreground">{o.label}</div>
									<div className={`text-sm font-extrabold font-mono ${o.highlight ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"}`}>
										{o.value}
									</div>
								</div>
							))}
						</div>
						<div className="text-[11px] font-mono bg-background/80 border border-border rounded-lg px-3 py-2">
							{labResult.formula}
						</div>
						<ul className="space-y-1.5 text-xs text-muted-foreground">
							{labResult.steps.map((s) => (
								<li key={s.slice(0, 24)} className="flex items-start gap-1.5">
									<CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
									<span>{s}</span>
								</li>
							))}
						</ul>
						<div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs flex items-start gap-2">
							<AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
							<span>{labResult.examTrap}</span>
						</div>
						<div className="text-[10px] font-mono text-muted-foreground flex items-center justify-between">
							<span>Engine: {labResult.engine_version}</span>
							<span>Deterministic Exam Proof</span>
						</div>
					</div>
				</TabsContent>
			</Tabs>
		</section>
	);
}
