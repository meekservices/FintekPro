import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
	Play,
	Pause,
	RotateCcw,
	CheckCircle2,
	ShieldCheck,
	Clock,
	Award,
	AlertCircle,
	Sparkles,
	Volume2,
	VolumeX,
	Lock,
	GraduationCap,
	Presentation,
	Video as LucideVideo,
	ExternalLink,
	ChevronLeft,
	ChevronRight,
	Layers,
	FileText,
	Check,
	BookOpen,
	Download,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

export interface NismVideoTimestamp {
	timeSec: number;
	label: string;
	description?: string;
}

export interface NismChapterVideo {
	videoUrl: string;
	title: string;
	durationMinutes: number;
	instructor?: string;
	instructorRole?: string;
	thumbnailUrl?: string;
	summary?: string;
	keyTimestamps: NismVideoTimestamp[];
	isInstitutionalAccredited?: boolean;
	officialStudyMaterialUrl?: string;
	workbookChapterRef?: string;
	youtubeChannelUrl?: string;
	youtubeVideoId?: string;
	youtubeUrl?: string;
}

export interface NismSubchapterLesson {
	code: string;
	subchapterNumber: number;
	title: string;
	pageRange: string;
	videoUrl: string;
	youtubeVideoId?: string;
	youtubeStartSec?: number;
	youtubeUrl?: string;
	durationSeconds: number;
	subTopics?: string[];
	keyPoints: string[];
	formulas?: string[];
}

interface NismInstitutionalVideoPlayerProps {
	video: NismChapterVideo;
	courseId: string;
	chapterNumber: number;
	chapterTitle: string;
	moduleTitle?: string;
	candidateName?: string;
	candidatePan?: string;
	isChapterCompleted?: boolean;
	hasPrevChapter?: boolean;
	hasNextChapter?: boolean;
	onPrevChapter?: () => void;
	onNextChapter?: () => void;
	onCompleted?: () => void;
	subchapters?: NismSubchapterLesson[];
	activeSubchapterCode?: string;
	onSelectSubchapter?: (sub: NismSubchapterLesson) => void;
}

export function NismInstitutionalVideoPlayer({
	video,
	courseId,
	chapterNumber,
	chapterTitle,
	moduleTitle,
	candidateName = "Licensed Advisor",
	candidatePan = "ABCDE****F",
	isChapterCompleted = false,
	hasPrevChapter = false,
	hasNextChapter = false,
	onPrevChapter,
	onNextChapter,
	onCompleted,
	subchapters = [],
	activeSubchapterCode,
	onSelectSubchapter,
}: NismInstitutionalVideoPlayerProps) {
	const { toast } = useToast();
	const [learningMode, setLearningMode] = useState<"deck" | "video" | "workbook">("video");
	const [isPlaying, setIsPlaying] = useState(false);
	const [currentTime, setCurrentTime] = useState(0);
	const [embedStartSec, setEmbedStartSec] = useState<number>(0);
	const [embedAutoplay, setEmbedAutoplay] = useState<boolean>(false);
	const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
	const [activeTimestampSec, setActiveTimestampSec] = useState<number>(0);
	const [isCompleted, setIsCompleted] = useState(isChapterCompleted);
	const [isNarrationEnabled, setIsNarrationEnabled] = useState(true);
	const [watermarkPos, setWatermarkPos] = useState({ top: "15%", left: "20%" });
	const [internalSubCode, setInternalSubCode] = useState<string | undefined>(activeSubchapterCode);
	const [preferLocalMp4, setPreferLocalMp4] = useState(false);
	const [videoLoadFailed, setVideoLoadFailed] = useState(false);

	useEffect(() => {
		setInternalSubCode(activeSubchapterCode || subchapters[0]?.code);
		setPreferLocalMp4(false);
		setVideoLoadFailed(false);
	}, [courseId, chapterNumber, activeSubchapterCode, subchapters]);

	const activeSubchapter = useMemo(() => {
		if (!subchapters.length) return undefined;
		const code = activeSubchapterCode || internalSubCode;
		return subchapters.find((s) => s.code === code) || subchapters[0];
	}, [subchapters, activeSubchapterCode, internalSubCode]);

	const resolvedVideoUrl = activeSubchapter?.videoUrl || video.videoUrl || "";
	const isLocalMp4 = resolvedVideoUrl.endsWith(".mp4") || resolvedVideoUrl.startsWith("/videos/");
	const resolvedYoutubeId = activeSubchapter?.youtubeVideoId || video.youtubeVideoId;

	const totalDurationSec = activeSubchapter?.durationSeconds || (video.durationMinutes || 30) * 60;
	const iframeRef = useRef<HTMLIFrameElement>(null);
	const htmlVideoRef = useRef<HTMLVideoElement>(null);
	const lastTelemetryTimeRef = useRef<number>(0);
	const lastSpokenIndexRef = useRef<number>(-1);

	// Sync playback speed to native HTML5 video
	useEffect(() => {
		if (htmlVideoRef.current) {
			htmlVideoRef.current.playbackRate = playbackSpeed;
		}
	}, [playbackSpeed, resolvedVideoUrl]);

	// Extract standard 11-char YouTube video ID when URL is YouTube (excluding placeholder IDs)
	const videoId = useMemo(() => {
		const rawId = resolvedYoutubeId
			? resolvedYoutubeId
			: (resolvedVideoUrl.match(/(?:embed\/|v=|vi\/|youtu\.be\/|\/v\/)([a-zA-Z0-9_-]{11})/)?.[1] || "");
		return rawId === "4KjCmrOGxu0" ? "" : rawId;
	}, [resolvedYoutubeId, resolvedVideoUrl]);

	const useYoutubeIframe = !!videoId && (!isLocalMp4 || !preferLocalMp4);

	// Reset playhead when chapter or course changes
	useEffect(() => {
		setCurrentTime(0);
		setEmbedStartSec(0);
		setEmbedAutoplay(false);
		setActiveTimestampSec(0);
		setIsPlaying(false);
		setIsCompleted(isChapterCompleted);
		lastSpokenIndexRef.current = -1;
		if (typeof window !== "undefined" && "speechSynthesis" in window) {
			window.speechSynthesis.cancel();
		}
	}, [courseId, chapterNumber, isChapterCompleted]);

	// Dynamic drifting watermark to comply with Institutional Anti-Piracy Governance
	useEffect(() => {
		const interval = setInterval(() => {
			const randomTop = Math.floor(10 + Math.random() * 60);
			const randomLeft = Math.floor(5 + Math.random() * 55);
			setWatermarkPos({ top: `${randomTop}%`, left: `${randomLeft}%` });
		}, 8000);

		return () => clearInterval(interval);
	}, []);

	// Emit IEEE xAPI Video Telemetry
	const emitTelemetry = useCallback(
		async (verb: "initialized" | "played" | "paused" | "seeked" | "completed", timeSec: number) => {
			try {
				await apiRequest("POST", "/api/knowledge-hub/nism/video-telemetry", {
					courseId,
					chapterNumber,
					verb,
					currentTimeSec: Math.round(timeSec),
					durationSec: totalDurationSec,
					playbackSpeed,
					sessionMetadata: {
						videoTitle: video.title,
						learningMode,
						timestamp: new Date().toISOString(),
					},
				});
			} catch {
				// Non-blocking telemetry fallback
			}
		},
		[courseId, chapterNumber, totalDurationSec, playbackSpeed, video.title, learningMode],
	);

	// Initialized statement
	useEffect(() => {
		emitTelemetry("initialized", 0);
	}, [emitTelemetry]);

	// Build slide deck structures from timestamps & official syllabus
	const slides = useMemo(() => {
		if (!video.keyTimestamps || video.keyTimestamps.length === 0) {
			return [
				{
					title: video.title || chapterTitle,
					timeSec: 0,
					badge: "Executive Masterclass",
					points: [
						"SEBI Specialized Investment Fund (SIF) regulatory compliance standards.",
						"Mandatory ₹10 Lakhs minimum ticket size per investor PAN across all specialized strategies.",
						"Statutory risk management, gross exposure limits, and investor suitability controls.",
					],
					narration: `Welcome to Chapter ${chapterNumber}: ${video.title || chapterTitle}. This institutional module covers the SEBI Specialized Investment Fund framework, mandatory investment thresholds, and derivatives portfolio management.`,
				},
			];
		}

		return video.keyTimestamps.map((ts, idx) => {
			const cleanLabel = ts.label.replace(/^\d+:\d+\s*-\s*/, "");
			const points: string[] = [];

			if (ts.description) {
				points.push(ts.description);
			}

			if (cleanLabel.toLowerCase().includes("threshold") || cleanLabel.includes("10 Lakh")) {
				points.push("SEBI Mandate: Minimum ₹10 Lakhs investment threshold applies per investor PAN across all SIF strategies.");
				points.push("Joint accounts: Primary holder PAN is verified for compliance; partial redemption cannot breach ₹10L floor.");
			} else if (cleanLabel.toLowerCase().includes("derivative") || cleanLabel.toLowerCase().includes("hedg")) {
				points.push("Gross Exposure: Aggregate exposure across equity, debt, and derivative overlays must not exceed 100% of Net Assets.");
				points.push("Hedging Exemption: Pure hedging positions via index/stock futures are subject to SEBI risk mitigation caps.");
			} else if (cleanLabel.toLowerCase().includes("long-short") || cleanLabel.toLowerCase().includes("inverse")) {
				points.push("Strategy Rules: Long-short equity allows unconstrained alpha generation with defined net exposure bands.");
				points.push("Inverse & Leveraged ETFs: Must disclose daily rebalancing compounding decay and volatility drag.");
			} else if (cleanLabel.toLowerCase().includes("tax")) {
				points.push("Taxation: Specified Mutual Funds without 65% equity exposure are taxed at applicable slab rates.");
				points.push("Capital Gains: Equity-oriented SIF strategies follow 12.5% LTCG (>₹1.25L) and 20% STCG rules.");
			} else {
				points.push("High-weightage concept tested in official 150-question SEBI certification examination.");
				points.push("Requires operational mastery of investor advisory suitability and disclosure rules.");
			}

			return {
				title: cleanLabel,
				timeSec: ts.timeSec,
				badge: `Topic ${idx + 1} of ${video.keyTimestamps.length}`,
				points,
				narration: `${cleanLabel}. Key topic for Chapter ${chapterNumber}. ${points[0]}`,
			};
		});
	}, [video.keyTimestamps, video.title, chapterTitle, chapterNumber]);

	// Identify active slide index based on playback time
	const currentSlideIndex = useMemo(() => {
		if (!slides.length) return 0;
		for (let i = slides.length - 1; i >= 0; i--) {
			if (currentTime >= slides[i].timeSec) {
				return i;
			}
		}
		return 0;
	}, [currentTime, slides]);

	const activeSlide = slides[currentSlideIndex] || slides[0];

	// Speech Synthesis Audio Narration
	const speakSlide = useCallback(
		(text: string) => {
			if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
			try {
				window.speechSynthesis.cancel();
				if (!isNarrationEnabled) return;
				const utterance = new SpeechSynthesisUtterance(text);
				utterance.rate = playbackSpeed;
				utterance.pitch = 1;
				window.speechSynthesis.speak(utterance);
			} catch {
				// Non-fatal voice synthesis fallback
			}
		},
		[isNarrationEnabled, playbackSpeed],
	);

	// Trigger speech when slide index changes during playback
	useEffect(() => {
		if (isPlaying && isNarrationEnabled && currentSlideIndex !== lastSpokenIndexRef.current) {
			lastSpokenIndexRef.current = currentSlideIndex;
			speakSlide(activeSlide.narration);
		}
	}, [currentSlideIndex, isPlaying, isNarrationEnabled, activeSlide.narration, speakSlide]);

	// Clean up speech on unmount
	useEffect(() => {
		return () => {
			if (typeof window !== "undefined" && "speechSynthesis" in window) {
				window.speechSynthesis.cancel();
			}
		};
	}, []);

	// Simulate video playhead progress & heartbeat telemetry
	useEffect(() => {
		let timer: NodeJS.Timeout;
		if (isPlaying) {
			timer = setInterval(() => {
				setCurrentTime((prev) => {
					const next = prev + playbackSpeed;
					if (next >= totalDurationSec && !isCompleted) {
						setIsCompleted(true);
						emitTelemetry("completed", totalDurationSec);
						if (onCompleted) onCompleted();
						toast({
							title: "Masterclass Video Completed ✓",
							description: `Chapter ${chapterNumber} attendance recorded in your institutional LMS profile.`,
						});
					}
					// Periodic telemetry heartbeat every 30 seconds
					if (Math.abs(next - lastTelemetryTimeRef.current) >= 30) {
						lastTelemetryTimeRef.current = next;
						emitTelemetry("played", next);
					}
					return Math.min(next, totalDurationSec);
				});
			}, 1000);
		}
		return () => clearInterval(timer);
	}, [isPlaying, playbackSpeed, totalDurationSec, isCompleted, emitTelemetry, onCompleted, chapterNumber, toast]);

	// Seek to timestamp without reloading YouTube iframe on regular ticks
	const handleSeekTo = (timeSec: number) => {
		setCurrentTime(timeSec);
		setEmbedStartSec(Math.floor(timeSec));
		setEmbedAutoplay(true);
		setActiveTimestampSec(timeSec);
		emitTelemetry("seeked", timeSec);
		setIsPlaying(true);
	};

	const handleNextSlide = () => {
		if (currentSlideIndex < slides.length - 1) {
			handleSeekTo(slides[currentSlideIndex + 1].timeSec);
		}
	};

	const handlePrevSlide = () => {
		if (currentSlideIndex > 0) {
			handleSeekTo(slides[currentSlideIndex - 1].timeSec);
		}
	};

	// Format seconds to mm:ss
	const formatTime = (sec: number) => {
		const m = Math.floor(sec / 60);
		const s = Math.floor(sec % 60);
		return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
	};

	// Stable embed URL: only updates on videoId change or explicit timestamp seek
	const embedSrc = useMemo(() => {
		if (!videoId) return "";
		const startParam = embedStartSec > 0 ? `&start=${embedStartSec}` : "";
		return `https://www.youtube.com/embed/${videoId}?autoplay=${embedAutoplay ? "1" : "0"}&rel=0&modestbranding=1&controls=1&enablejsapi=1${startParam}`;
	}, [videoId, embedStartSec, embedAutoplay]);

	const youtubeWatchUrl =
		activeSubchapter?.youtubeUrl ||
		video.youtubeUrl ||
		(videoId ? `https://www.youtube.com/watch?v=${videoId}` : video.youtubeChannelUrl || "https://www.youtube.com/channel/UCmYaciIu5DxAZ5w0ydgjomg");

	const handleSelectSub = (sub: NismSubchapterLesson) => {
		setInternalSubCode(sub.code);
		setCurrentTime(0);
		setVideoLoadFailed(false);
		if (typeof sub.youtubeStartSec === "number") {
			setEmbedStartSec(sub.youtubeStartSec);
			setEmbedAutoplay(true);
		}
		if (onSelectSubchapter) onSelectSubchapter(sub);
	};

	const activeSubIdx = useMemo(
		() => (activeSubchapter ? subchapters.findIndex((s) => s.code === activeSubchapter.code) : -1),
		[activeSubchapter, subchapters],
	);

	return (
		<div className="rounded-xl border border-border/80 bg-card overflow-hidden shadow-sm space-y-0">
			{/* Header Accreditation & Mode Selector Banner */}
			<div className="px-4 py-3 bg-gradient-to-r from-amber-500/10 via-card to-card border-b border-border/70 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
				<div className="space-y-1 min-w-0">
					<div className="flex items-center gap-2 flex-wrap">
						<Badge className="bg-amber-600 text-white font-mono text-[10px] px-2 py-0.5">
							NISM STUDY MATERIAL
						</Badge>
						<Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[10px] flex items-center gap-1 font-semibold">
							<ShieldCheck className="h-3 w-3" />
							SEBI / NISM Aligned
						</Badge>
						<span className="text-[11px] text-muted-foreground font-mono hidden sm:inline">
							{video.durationMinutes || 30}m • xAPI Tracked
						</span>
					</div>
					<h3 className="text-sm sm:text-base font-bold text-foreground tracking-tight truncate">
						{activeSubchapter
							? `${activeSubchapter.code}: ${activeSubchapter.title}`
							: `${chapterNumber === 0 ? "Preamble" : `Ch. ${chapterNumber}`}: ${video.title.replace(/^Official NISM Study Material:\s*/, "")}`}
					</h3>
					<p className="text-xs text-muted-foreground line-clamp-1">
						{video.instructor} • {activeSubchapter ? `${activeSubchapter.pageRange} • ${Math.max(1, Math.round(activeSubchapter.durationSeconds))}s micro-lesson` : video.instructorRole || "Empaneled Faculty"}
					</p>
				</div>

				<div className="flex items-center gap-2 shrink-0 flex-wrap">
					{/* Tri-Mode Switcher: Video Stream vs Interactive Deck vs NISM Official Workbook */}
					<div
						role="tablist"
						aria-label="Study Mode"
						className="flex items-center gap-1 bg-muted/70 p-1 rounded-lg border border-border/70"
					>
						<button
							type="button"
							role="tab"
							aria-selected={learningMode === "video"}
							onClick={() => setLearningMode("video")}
							className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
								learningMode === "video"
									? "bg-amber-600 text-white shadow-xs"
									: "text-muted-foreground hover:text-foreground"
							}`}
							title="Official NISM study material video lecture stream"
						>
							<LucideVideo className="h-3.5 w-3.5" />
							<span>Video</span>
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={learningMode === "deck"}
							onClick={() => setLearningMode("deck")}
							className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
								learningMode === "deck"
									? "bg-amber-600 text-white shadow-xs"
									: "text-muted-foreground hover:text-foreground"
							}`}
							title="Interactive presentation with audio narration"
						>
							<Presentation className="h-3.5 w-3.5" />
							<span>Deck</span>
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={learningMode === "workbook"}
							onClick={() => setLearningMode("workbook")}
							className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
								learningMode === "workbook"
									? "bg-amber-600 text-white shadow-xs"
									: "text-muted-foreground hover:text-foreground"
							}`}
							title="Read official NISM study material workbook notes and download soft copy"
						>
							<BookOpen className="h-3.5 w-3.5" />
							<span>Workbook</span>
						</button>
					</div>

					<Button
						size="sm"
						variant={isCompleted ? "default" : "outline"}
						onClick={() => {
							const nextState = !isCompleted;
							setIsCompleted(nextState);
							if (nextState) {
								emitTelemetry("completed", totalDurationSec);
								if (onCompleted) onCompleted();
								toast({
									title: "Chapter Completed ✓",
									description: `Chapter ${chapterNumber} attendance recorded in your LMS profile.`,
								});
							}
						}}
						className={`h-8 text-xs gap-1.5 font-semibold ${
							isCompleted
								? "bg-emerald-600 hover:bg-emerald-700 text-white"
								: "border-border text-foreground hover:bg-muted"
						}`}
					>
						<CheckCircle2 className="h-3.5 w-3.5" />
						<span>{isCompleted ? "Completed" : "Mark Complete"}</span>
					</Button>
				</div>
			</div>

			{/* Canvas Container with Watermark */}
			<div className="relative aspect-video w-full bg-slate-950 flex items-center justify-center overflow-hidden group">
				{learningMode === "workbook" ? (
					/* MODE 3: Official NISM Study Material & Workbook Reader */
					<div className="w-full h-full p-4 sm:p-6 overflow-y-auto bg-slate-950 text-white space-y-4">
						<div className="flex items-center justify-between border-b border-white/10 pb-3 flex-wrap gap-2">
							<div className="flex items-center gap-2">
								<Badge className="bg-amber-600 text-white font-mono text-[10px]">
									NISM STUDY MATERIAL
								</Badge>
								<span className="text-xs text-amber-300 font-semibold truncate max-w-md">
									{chapterNumber === 0 ? "Preamble" : `Chapter ${chapterNumber}`}: {video.title.replace(/^Official NISM Study Material:\s*/, "")}
								</span>
							</div>
							<div className="flex items-center gap-2">
								<Button
									size="sm"
									variant="outline"
									className="h-7 text-[11px] bg-white/10 border-white/20 text-white hover:bg-white/20 gap-1.5"
									onClick={() => window.open(video.officialStudyMaterialUrl || "https://www.nism.ac.in/certification/study-material/", "_blank", "noopener,noreferrer")}
								>
									<BookOpen className="h-3.5 w-3.5 text-amber-400" />
									<span>NISM Study Material (Soft Copy)</span>
									<ExternalLink className="h-2.5 w-2.5 opacity-70" />
								</Button>
								<Button
									size="sm"
									variant="outline"
									className="h-7 text-[11px] bg-white/10 border-white/20 text-white hover:bg-white/20 gap-1.5"
									onClick={() => window.open("https://online.nism.ac.in/", "_blank", "noopener,noreferrer")}
								>
									<span>NISM E-Learning</span>
									<ExternalLink className="h-2.5 w-2.5 opacity-70" />
								</Button>
							</div>
						</div>

						{/* Syllabus Overview & Learning Objectives */}
						<div className="space-y-4 max-w-4xl">
							<div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs sm:text-sm text-amber-200/95 leading-relaxed">
								<p className="font-bold text-amber-300 flex items-center gap-1.5 mb-1.5">
									<BookOpen className="h-4 w-4" />
									Official NISM Certification Learning Objectives
								</p>
								<p>{video.summary}</p>
							</div>

							<div className="space-y-2.5">
								<h4 className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
									<Layers className="h-3.5 w-3.5" />
									Core Topics Tested from Official NISM Workbook
								</h4>
								<div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
									{video.keyTimestamps.map((ts, idx) => (
										<div
											key={idx}
											className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs text-white/90 flex items-start gap-2.5 shadow-xs"
										>
											<div className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
												{idx + 1}
											</div>
											<div className="space-y-1">
												<p className="font-bold text-white leading-snug">{ts.label.replace(/^\d+:\d+\s*-\s*/, "")}</p>
												<p className="text-[11px] text-white/60">
													High-weightage concept tested in NISM regulatory certification examination.
												</p>
											</div>
										</div>
									))}
								</div>
							</div>

							{/* NISM Study Material Access Card */}
							<div className="p-4 rounded-xl bg-gradient-to-r from-emerald-950/40 via-card to-card border border-emerald-500/30 flex flex-col sm:flex-row items-center justify-between gap-3 mt-4">
								<div className="space-y-1">
									<p className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
										<ShieldCheck className="h-4 w-4" />
										Official NISM Soft Copy Workbook Available Free
									</p>
									<p className="text-[11px] text-white/70">
										Candidates enrolled for NISM exams receive soft copy study material directly from the NISM portal under SEBI capacity-building mandates.
									</p>
								</div>
								<div className="flex items-center gap-2 shrink-0">
									<Button
										size="sm"
										className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1.5 h-8 font-semibold"
										onClick={() => window.open(video.officialStudyMaterialUrl || "https://www.nism.ac.in/certification/study-material/", "_blank", "noopener,noreferrer")}
									>
										<Download className="h-3.5 w-3.5" />
										<span>Download Workbook PDF</span>
									</Button>
								</div>
							</div>
						</div>
					</div>
				) : learningMode === "deck" ? (
					/* MODE 1: Self-Hosted Interactive Masterclass Lecture Deck (Guaranteed 100% Available) */
					<div className="w-full h-full p-4 sm:p-8 flex flex-col justify-between bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950/40 text-white select-none">
						{/* Top Meta Line */}
						<div className="flex items-center justify-between border-b border-white/10 pb-3">
							<div className="flex items-center gap-2">
								<Badge className="bg-amber-500/20 text-amber-300 border-amber-500/40 font-mono text-[10px]">
									{activeSlide.badge}
								</Badge>
								<span className="text-xs text-white/70 font-medium">
									{chapterNumber === 0 ? "Preamble" : `Chapter ${chapterNumber}`} • {moduleTitle || "NISM Masterclass"}
								</span>
							</div>

							<div className="flex items-center gap-2">
								<button
									type="button"
									onClick={() => {
										const next = !isNarrationEnabled;
										setIsNarrationEnabled(next);
										if (!next && typeof window !== "undefined" && "speechSynthesis" in window) {
											window.speechSynthesis.cancel();
										}
										toast({
											title: next ? "Audio Narration Enabled 🔊" : "Audio Narration Muted 🔇",
											description: next ? "Faculty speech narration active for lecture points." : "Narration muted.",
										});
									}}
									className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center gap-1.5 transition-colors border ${
										isNarrationEnabled
											? "bg-amber-500/20 text-amber-300 border-amber-500/40"
											: "bg-white/5 text-white/50 border-white/10"
									}`}
									title="Toggle institutional audio commentary"
								>
									{isNarrationEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
									<span className="hidden sm:inline">{isNarrationEnabled ? "Narration ON" : "Muted"}</span>
								</button>
								<span className="font-mono text-xs text-white/60">
									{currentSlideIndex + 1} / {slides.length}
								</span>
							</div>
						</div>

						{/* Slide Body */}
						<div className="py-4 space-y-4 max-w-3xl">
							<div className="space-y-1.5">
								<div className="flex items-center gap-2">
									<GraduationCap className="h-5 w-5 text-amber-400" />
									<h2 className="text-lg sm:text-2xl font-extrabold text-white tracking-tight leading-snug">
										{activeSlide.title}
									</h2>
								</div>
								<p className="text-xs text-amber-300/80 font-mono">
									Target SEBI Curriculum • {chapterNumber === 0 ? "Preamble Blueprint" : `Chapter ${chapterNumber}`}
								</p>
							</div>

							{/* Key Points Grid */}
							<div className="grid gap-2.5">
								{activeSlide.points.map((pt, pIdx) => (
									<div
										key={pIdx}
										className="p-3 sm:p-3.5 rounded-xl bg-white/5 border border-white/10 text-xs sm:text-sm text-white/90 flex items-start gap-3 backdrop-blur-xs leading-relaxed"
									>
										<div className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
											{pIdx + 1}
										</div>
										<span>{pt}</span>
									</div>
								))}
							</div>
						</div>

						{/* Slide Navigation Footbar */}
						<div className="flex items-center justify-between border-t border-white/10 pt-3">
							<div className="flex items-center gap-2">
								<Button
									size="sm"
									variant="ghost"
									disabled={currentSlideIndex === 0}
									onClick={handlePrevSlide}
									className="h-8 px-2.5 text-xs text-white/80 hover:text-white hover:bg-white/10"
								>
									<ChevronLeft className="h-4 w-4 mr-1" />
									Prev Topic
								</Button>
								<Button
									size="sm"
									variant="ghost"
									disabled={currentSlideIndex === slides.length - 1}
									onClick={handleNextSlide}
									className="h-8 px-2.5 text-xs text-white/80 hover:text-white hover:bg-white/10"
								>
									Next Topic
									<ChevronRight className="h-4 w-4 ml-1" />
								</Button>
							</div>

							<div className="flex items-center gap-1">
								{slides.map((_, sIdx) => (
									<button
										key={sIdx}
										type="button"
										onClick={() => handleSeekTo(slides[sIdx].timeSec)}
										className={`h-2 rounded-full transition-all ${
											sIdx === currentSlideIndex
												? "w-6 bg-amber-400"
												: "w-2 bg-white/30 hover:bg-white/60"
										}`}
										title={`Jump to Topic ${sIdx + 1}`}
									/>
								))}
							</div>
						</div>
					</div>
				) : (
					/* MODE 2: Native Watermarked Institutional MP4 Stream or YouTube Embed */
					<div className="relative w-full h-full bg-black select-none">
						{useYoutubeIframe && embedSrc ? (
							<iframe
								ref={iframeRef}
								src={embedSrc}
								title={activeSubchapter?.title || video.title}
								allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
								allowFullScreen
								className="w-full h-full border-0"
							/>
						) : resolvedVideoUrl &&
						  !resolvedVideoUrl.includes("4KjCmrOGxu0") &&
						  !resolvedVideoUrl.includes("youtube.com/channel/") &&
						  !videoLoadFailed ? (
							<video
								ref={htmlVideoRef}
								key={resolvedVideoUrl}
								src={resolvedVideoUrl}
								controls
								controlsList="nodownload noremoteplayback"
								disablePictureInPicture
								playsInline
								preload="metadata"
								onError={() => setVideoLoadFailed(true)}
								onContextMenu={(e) => e.preventDefault()}
								onPlay={() => emitTelemetry("played", htmlVideoRef.current?.currentTime || 0)}
								onPause={() => emitTelemetry("paused", htmlVideoRef.current?.currentTime || 0)}
								onSeeked={() => emitTelemetry("seeked", htmlVideoRef.current?.currentTime || 0)}
								onEnded={() => {
									emitTelemetry("completed", totalDurationSec);
									if (activeSubIdx >= 0 && activeSubIdx < subchapters.length - 1) {
										handleSelectSub(subchapters[activeSubIdx + 1]);
									} else if (!isCompleted) {
										setIsCompleted(true);
										if (onCompleted) onCompleted();
									}
								}}
								className="w-full h-full object-contain bg-slate-950"
							>
								<track kind="captions" label="English" srcLang="en" default />
							</video>
						) : (
							<div className="w-full h-full p-6 flex flex-col items-center justify-center text-center bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950/30 text-white space-y-4">
								<div className="w-12 h-12 rounded-full bg-amber-500/15 border border-amber-500/40 flex items-center justify-center">
									<Presentation className="h-6 w-6 text-amber-400" />
								</div>
								<div className="space-y-1.5 max-w-lg">
									<Badge className="bg-amber-600/20 text-amber-300 border border-amber-500/40 font-mono text-[10px]">
										SCHEDULED ON FINTEKPRO YOUTUBE QUEUE
									</Badge>
									<h4 className="text-sm sm:text-base font-bold text-white">
										{activeSubchapter
											? `${activeSubchapter.code}: ${activeSubchapter.title}`
											: `${chapterNumber === 0 ? "Preamble" : `Chapter ${chapterNumber}`}: ${video.title.replace(/^Official NISM Study Material:\s*/, "")}`}
									</h4>
									<p className="text-xs text-white/70 leading-relaxed">
										This studio HD episode is queued in our daily YouTube publish pipeline. Meanwhile, study the complete chapter right here using the interactive narrated Lecture Deck or official NISM Workbook notes.
									</p>
								</div>
								<div className="flex items-center gap-2.5 flex-wrap justify-center">
									<Button
										size="sm"
										onClick={() => {
											setLearningMode("deck");
											setIsPlaying(true);
											emitTelemetry("played", 0);
										}}
										className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold gap-1.5 h-8"
									>
										<Presentation className="h-3.5 w-3.5" />
										<span>Launch Narrated Study Deck</span>
									</Button>
									<Button
										size="sm"
										variant="outline"
										onClick={() => setLearningMode("workbook")}
										className="bg-white/10 border-white/20 text-white hover:bg-white/20 text-xs font-semibold gap-1.5 h-8"
									>
										<BookOpen className="h-3.5 w-3.5" />
										<span>Open Official Workbook</span>
									</Button>
								</div>
							</div>
						)}
					</div>
				)}

				{/* Subtle Anti-Piracy fintekpro.com Logo Watermark (Drifting in deck/video, hidden in workbook for clean reading) */}
				{learningMode !== "workbook" && (
					<div
						className="absolute pointer-events-none select-none z-20 transition-all duration-1000 ease-in-out opacity-25"
						style={{ top: watermarkPos.top, left: watermarkPos.left }}
					>
						<div className="px-2.5 py-1 rounded-md bg-white/85 border border-slate-300/40 text-[9px] font-mono text-slate-900 whitespace-nowrap flex items-center gap-1.5 shadow-sm">
							<img src="/favicon.png" alt="fintekpro.com" className="h-3.5 w-3.5 object-contain" />
							<span className="font-bold">fintekpro.com</span>
							<span>•</span>
							<Lock className="h-2.5 w-2.5 text-amber-600" />
							<span>{candidateName} ({candidatePan})</span>
						</div>
					</div>
				)}
			</div>

			{/* Control Bar & Progress */}
			<div className="p-3.5 bg-card border-t border-border/70 space-y-3">
				{/* Deck Progress & Controls (shown in deck mode) or Quick Video Footer (shown in video/workbook mode) */}
				{learningMode === "deck" ? (
					<div className="space-y-2.5">
						<div className="space-y-1">
							<div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono">
								<div className="flex items-center gap-1.5 text-foreground font-semibold">
									<Clock className="h-3 w-3 text-amber-500" />
									<span>{formatTime(currentTime)}</span>
									<span className="opacity-60">/ {formatTime(totalDurationSec)}</span>
								</div>
								<div className="flex items-center gap-2">
									<span className="text-[10px]">
										{Math.round((currentTime / totalDurationSec) * 100)}% Completed
									</span>
									{isCompleted && (
										<Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 text-[9px] px-1.5 py-0">
											Verified
										</Badge>
									)}
								</div>
							</div>
							<Progress
								value={(currentTime / totalDurationSec) * 100}
								className="h-1.5 bg-muted/60"
							/>
						</div>

						<div className="flex items-center justify-between gap-2 flex-wrap">
							<div className="flex items-center gap-2">
								<Button
									size="sm"
									variant="outline"
									onClick={() => {
										const nextPlay = !isPlaying;
										setIsPlaying(nextPlay);
										emitTelemetry(nextPlay ? "played" : "paused", currentTime);
										if (!nextPlay && typeof window !== "undefined" && "speechSynthesis" in window) {
											window.speechSynthesis.cancel();
										}
									}}
									className="h-7 px-3 text-xs gap-1.5 font-semibold"
								>
									{isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
									<span>{isPlaying ? "Pause Deck" : "Play with Narration"}</span>
								</Button>

								<Button
									size="sm"
									variant="ghost"
									onClick={() => handleSeekTo(0)}
									className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
									title="Restart deck"
								>
									<RotateCcw className="h-3.5 w-3.5" />
								</Button>
							</div>

							<div className="flex items-center gap-1 text-[11px]">
								<span className="text-[10px] text-muted-foreground font-semibold mr-1">Speed:</span>
								{[1, 1.25, 1.5, 2].map((spd) => (
									<button
										key={spd}
										type="button"
										onClick={() => setPlaybackSpeed(spd)}
										className={`px-2 py-0.5 rounded text-[10px] font-mono transition-colors ${
											playbackSpeed === spd
												? "bg-amber-500 text-black font-bold"
												: "bg-muted text-muted-foreground hover:text-foreground"
										}`}
									>
										{spd}x
									</button>
								))}
							</div>
						</div>
					</div>
				) : (
					<div className="flex items-center justify-between gap-2 flex-wrap text-xs">
						<div className="flex items-center gap-2 text-muted-foreground flex-wrap">
							<Clock className="h-3.5 w-3.5 text-amber-500" />
							<span>
								Duration:{" "}
								<strong className="text-foreground">
									{activeSubchapter
										? `${activeSubchapter.durationSeconds}s (${subchapters.length} subchapters in Ch. ${chapterNumber})`
										: `${video.durationMinutes || 30} mins`}
								</strong>
							</span>
							<span className="text-border">•</span>
							<a
								href={youtubeWatchUrl}
								target="_blank"
								rel="noreferrer"
								className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline font-semibold"
							>
								<span>FintekPro YouTube</span>
								<ExternalLink className="h-3 w-3" />
							</a>
							{isLocalMp4 && videoId && (
								<>
									<span className="text-border">•</span>
									<button
										type="button"
										onClick={() => setPreferLocalMp4((v) => !v)}
										className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
									>
										{preferLocalMp4 ? "Switch to FintekPro YouTube" : "Play Local Protected MP4"}
									</button>
								</>
							)}
							<span className="text-border hidden sm:inline">•</span>
							<a
								href={video.officialStudyMaterialUrl || "https://www.nism.ac.in/certification/study-material/"}
								target="_blank"
								rel="noreferrer"
								className="hidden sm:inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline font-medium"
							>
								<Download className="h-3 w-3" />
								<span>NISM Workbook PDF</span>
							</a>
						</div>

						{(onPrevChapter || onNextChapter) && (
							<div className="flex items-center gap-1.5">
								<Button
									size="sm"
									variant="outline"
									disabled={!hasPrevChapter}
									onClick={onPrevChapter}
									className="h-7 px-2.5 text-xs gap-1"
								>
									<ChevronLeft className="h-3.5 w-3.5" />
									<span>Prev Ch</span>
								</Button>
								<Button
									size="sm"
									variant="outline"
									disabled={!hasNextChapter}
									onClick={onNextChapter}
									className="h-7 px-2.5 text-xs gap-1"
								>
									<span>Next Ch</span>
									<ChevronRight className="h-3.5 w-3.5" />
								</Button>
							</div>
						)}
					</div>
				)}

				{/* Subchapter Micro-Lessons Switcher (when chapter has PDF subchapters) */}
				{subchapters.length > 0 && (
					<div className="pt-2.5 border-t border-border/50 space-y-2">
						<div className="flex items-center justify-between flex-wrap gap-2">
							<span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
								<Layers className="h-3.5 w-3.5 text-emerald-500" />
								Subchapter Micro-Videos ({subchapters.length} Lessons • Sept 2026 Workbook)
							</span>
							<div className="flex items-center gap-1">
								{[1, 1.25, 1.5, 2].map((spd) => (
									<button
										key={spd}
										type="button"
										onClick={() => setPlaybackSpeed(spd)}
										className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
											playbackSpeed === spd
												? "bg-amber-500 text-black font-bold"
												: "bg-muted text-muted-foreground hover:text-foreground"
										}`}
									>
										{spd}x
									</button>
								))}
							</div>
						</div>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
							{subchapters.map((sub) => {
								const isSubActive = activeSubchapter?.code === sub.code;
								return (
									<button
										key={sub.code}
										type="button"
										onClick={() => handleSelectSub(sub)}
										className={`px-2.5 py-1.5 rounded-lg text-[11px] text-left transition-all flex items-center justify-between gap-2 border ${
											isSubActive
												? "border-amber-500 bg-amber-500/15 text-amber-900 dark:text-amber-200 font-semibold shadow-xs"
												: "border-border/60 bg-muted/30 text-muted-foreground hover:border-amber-500/40 hover:text-foreground font-medium"
										}`}
									>
										<span className="truncate">
											<span className="font-mono text-amber-600 dark:text-amber-400 mr-1.5">{sub.code}</span>
											{sub.title}
										</span>
										<span className="font-mono text-[10px] shrink-0 opacity-75">{sub.durationSeconds}s</span>
									</button>
								);
							})}
						</div>
					</div>
				)}

				{/* Interactive Concept Timestamps */}
				{video.keyTimestamps && video.keyTimestamps.length > 0 && (
					<div className="pt-2.5 border-t border-border/50 space-y-2">
						<div className="flex items-center justify-between">
							<span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
								<GraduationCap className="h-3.5 w-3.5 text-amber-500" />
								Jump to Core Exam Topics
							</span>
							<span className="text-[10px] text-muted-foreground">Click to seek</span>
						</div>

						<div className="flex items-center gap-1.5 flex-wrap">
							{video.keyTimestamps.map((ts, idx) => {
								const isSelected = activeTimestampSec === ts.timeSec;
								return (
									<button
										key={idx}
										type="button"
										onClick={() => handleSeekTo(ts.timeSec)}
										className={`px-2.5 py-1 rounded-md text-[11px] text-left transition-all flex items-center gap-1.5 border ${
											isSelected
												? "border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold shadow-xs"
												: "border-border/60 bg-muted/40 text-muted-foreground hover:border-amber-500/40 hover:text-foreground font-medium"
										}`}
									>
										<span className="font-mono text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
											{formatTime(ts.timeSec)}
										</span>
										<span>{ts.label.replace(/^\d+:\d+\s*-\s*/, "")}</span>
									</button>
								);
							})}
						</div>
					</div>
				)}

				{/* Summary Callout */}
				{video.summary && (
					<p className="text-[11px] text-muted-foreground pt-2 leading-relaxed border-t border-border/40">
						{video.summary}
					</p>
				)}

				{/* Regulatory & Educational Compliance Footer */}
				<div className="pt-2 border-t border-border/40 flex items-center gap-2 text-[10px] text-muted-foreground leading-snug">
					<AlertCircle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
					<span>
						SEBI / NISM Regulatory Education Only — Aligned to official NISM workbook syllabus for distributor &amp; advisor preparation. Not personalized investment advice. Securities market investments are subject to market risks.
					</span>
				</div>
			</div>
		</div>
	);
}
