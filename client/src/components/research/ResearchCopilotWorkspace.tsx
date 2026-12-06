/**
 * @file client/src/components/research/ResearchCopilotWorkspace.tsx
 * @description FintekPro Unified Research Copilot UI — Fast vs Senior Analyst Mode,
 *              Multimodal Vision "Analyze Chart" drawer, Natural-Language Screener tables,
 *              Peer Comparison cards, Earnings Concall Synthesis, and FASP-AI governance badges.
 */

import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Sparkles,
  Brain,
  Zap,
  LineChart,
  Send,
  Loader2,
  ShieldCheck,
  FileText,
  Scale,
  Upload,
} from "lucide-react";

type AnalystMode = "fast" | "senior_analyst";

interface WidgetCard {
  type: "peer_comparison" | "nl_screener" | "financial_health" | "concall_brief" | "alpha_baskets";
  title: string;
  payload: any;
}

interface CopilotTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  mode?: AnalystMode;
  toolsInvoked?: string[];
  widgets?: WidgetCard[];
  followUps?: string[];
  faspAdvisory?: {
    recommendation: string;
    confidence_score: number;
    human_advisor_suggested: boolean;
    model_version: string;
    disclaimer: string;
  };
}

export const ResearchCopilotWorkspace: React.FC = () => {
  const [mode, setMode] = useState<AnalystMode>("senior_analyst");
  const [prompt, setPrompt] = useState("");
  const [turns, setTurns] = useState<CopilotTurn[]>([]);
  const [showChartAnalyzer, setShowChartAnalyzer] = useState(false);
  const [chartSymbol, setChartSymbol] = useState("RELIANCE");
  const [chartTimeframe, setChartTimeframe] = useState<"1M" | "3M" | "1Y">("3M");
  const [chartBase64, setChartBase64] = useState<string>("");

  const queryMutation = useMutation({
    mutationFn: async (q: string) =>
      apiRequest("/api/research-copilot/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: q, mode }),
      }),
    onSuccess: (resp: any) => {
      const data = resp?.data;
      if (!data) return;
      setTurns((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          role: "assistant",
          text: data.reply,
          mode: data.mode,
          toolsInvoked: data.toolsInvoked,
          widgets: data.widgets,
          followUps: data.suggestedFollowUps,
          faspAdvisory: data.faspAdvisory,
        },
      ]);
    },
  });

  const chartMutation = useMutation({
    mutationFn: async () =>
      apiRequest("/api/research-copilot/analyze-chart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: chartSymbol,
          timeframe: chartTimeframe,
          chartImageBase64: chartBase64 || undefined,
        }),
      }),
    onSuccess: (resp: any) => {
      const d = resp?.data;
      if (!d) return;
      const summary = [
        `### Chart Analysis: ${d.symbol} (${d.timeframe}) — ${d.setupBias.replace(/_/g, " ")}`,
        d.summaryNarrative,
        `- **Support Band:** ₹${d.scenarioLevels.supportBand[0]} – ₹${d.scenarioLevels.supportBand[1]} | **Resistance Band:** ₹${d.scenarioLevels.resistanceBand[0]} – ₹${d.scenarioLevels.resistanceBand[1]}`,
        `- **Invalidation Level:** ₹${d.scenarioLevels.invalidationLevel} | **Upside Objective:** ₹${d.scenarioLevels.upsideObjectiveZone} (**R:R ${d.scenarioLevels.impliedRiskRewardRatio}x**)`,
        `- **Patterns Flagged:** ${d.detectedPatterns.join(" · ") || "Range Consolidation"}`,
      ].join("\n\n");

      setTurns((prev) => [
        ...prev,
        {
          id: `chart-${Date.now()}`,
          role: "assistant",
          text: summary,
          mode: "senior_analyst",
          toolsInvoked: [
            "computeDeterministicChartIndicators",
            ...(d.visionImageInspected ? ["geminiVisionChartInspector"] : []),
          ],
          faspAdvisory: d.faspAdvisory,
        },
      ]);
      setShowChartAnalyzer(false);
    },
  });

  const submitPrompt = (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    setTurns((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", text: clean },
    ]);
    setPrompt("");
    queryMutation.mutate(clean);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setChartBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const renderWidget = (w: WidgetCard, idx: number) => {
    if (w.type === "nl_screener" && w.payload?.stocks) {
      return (
        <Card key={idx} className="border-border/60 bg-background/80 mt-2">
          <CardHeader className="py-2.5 px-3">
            <CardTitle className="text-xs font-semibold flex items-center justify-between">
              <span>{w.title}</span>
              <Badge variant="outline" className="text-[10px]">
                {w.payload.total} Matches
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Symbol</TableHead>
                  <TableHead>LTP</TableHead>
                  <TableHead>P/E</TableHead>
                  <TableHead>ROE %</TableHead>
                  <TableHead>D/E</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {w.payload.stocks.slice(0, 8).map((s: any) => (
                  <TableRow key={s.symbol}>
                    <TableCell className="text-xs font-semibold">{s.symbol}</TableCell>
                    <TableCell className="text-xs font-mono">
                      {s.currentPrice != null ? `₹${s.currentPrice}` : "—"}
                    </TableCell>
                    <TableCell className="text-xs font-mono">{s.peRatio ?? "—"}</TableCell>
                    <TableCell className="text-xs font-mono">{s.roePct ?? "—"}</TableCell>
                    <TableCell className="text-xs font-mono">{s.debtToEquity ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      );
    }

    if (w.type === "peer_comparison" && w.payload?.peers) {
      return (
        <Card key={idx} className="border-border/60 bg-background/80 mt-2">
          <CardHeader className="py-2.5 px-3">
            <CardTitle className="text-xs font-semibold">{w.title}</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Peer</TableHead>
                  <TableHead>Health (1-5)</TableHead>
                  <TableHead>Fair Value</TableHead>
                  <TableHead>P/E</TableHead>
                  <TableHead>ROE</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {w.payload.peers.map((p: any) => (
                  <TableRow key={p.symbol}>
                    <TableCell className="text-xs font-semibold">{p.symbol}</TableCell>
                    <TableCell className="text-xs font-mono">
                      {p.financialHealth1To5 != null ? `${p.financialHealth1To5.toFixed(1)}/5` : "—"}
                    </TableCell>
                    <TableCell className="text-xs font-mono">
                      {p.fairValue != null ? `₹${p.fairValue} (${p.fairValueUpsidePct ?? 0}%)` : "—"}
                    </TableCell>
                    <TableCell className="text-xs font-mono">{p.peRatio ?? "—"}</TableCell>
                    <TableCell className="text-xs font-mono">{p.roe ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      );
    }

    if (w.type === "financial_health" && w.payload) {
      const h = w.payload;
      return (
        <Card key={idx} className="border-emerald-500/30 bg-emerald-950/10 mt-2">
          <CardContent className="p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                {w.title}
              </span>
              <Badge variant="outline" className="text-[10px]">
                {h.healthLabel}
              </Badge>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
              <div>Value: <strong>{h.pillars?.relativeValue}</strong></div>
              <div>Momentum: <strong>{h.pillars?.priceMomentum}</strong></div>
              <div>Cash Flow: <strong>{h.pillars?.cashFlowHealth}</strong></div>
              <div>Profitability: <strong>{h.pillars?.profitabilityHealth}</strong></div>
              <div>Growth: <strong>{h.pillars?.growthHealth}</strong></div>
            </div>
            {h.fairValue?.compositeFairValue != null && (
              <div className="pt-1 border-t border-border/40 font-mono">
                6-Model Fair Value: <strong>₹{h.fairValue.compositeFairValue}</strong> ({h.fairValue.upsidePct >= 0 ? "+" : ""}{h.fairValue.upsidePct}% · {h.fairValue.valuationLabel})
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (w.type === "concall_brief" && w.payload) {
      const c = w.payload;
      return (
        <Card key={idx} className="border-blue-500/30 bg-blue-950/10 mt-2">
          <CardContent className="p-3 space-y-1.5 text-xs">
            <div className="font-semibold flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-blue-500" />
              {w.title} · Tone: <Badge variant="outline" className="text-[10px]">{c.managementTone}</Badge>
            </div>
            <p className="text-muted-foreground">{c.executiveSummary}</p>
          </CardContent>
        </Card>
      );
    }

    return null;
  };

  return (
    <div className="flex flex-col h-full gap-3">
      {/* Mode & Multimodal Controls */}
      <div className="flex items-center justify-between flex-wrap gap-2 rounded-lg border border-border/60 bg-muted/20 p-2.5">
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant={mode === "fast" ? "default" : "ghost"}
            className="h-7 text-xs gap-1"
            onClick={() => setMode("fast")}
          >
            <Zap className="h-3.5 w-3.5" />
            Fast Analyst
          </Button>
          <Button
            size="sm"
            variant={mode === "senior_analyst" ? "default" : "ghost"}
            className="h-7 text-xs gap-1"
            onClick={() => setMode("senior_analyst")}
          >
            <Brain className="h-3.5 w-3.5" />
            Senior Analyst (Deep Research)
          </Button>
        </div>

        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs gap-1.5 border-primary/40"
          onClick={() => setShowChartAnalyzer(!showChartAnalyzer)}
        >
          <LineChart className="h-3.5 w-3.5 text-primary" />
          Analyze Chart (Vision AI)
        </Button>
      </div>

      {/* Vision AI Chart Analyzer Drawer */}
      {showChartAnalyzer && (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="p-3 space-y-3">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Multimodal Vision + Deterministic Indicator Chart Analyzer
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <Input
                value={chartSymbol}
                onChange={(e) => setChartSymbol(e.target.value.toUpperCase())}
                placeholder="Ticker (e.g. RELIANCE)"
                className="h-8 text-xs"
              />
              <div className="flex gap-1">
                {(["1M", "3M", "1Y"] as const).map((tf) => (
                  <Button
                    key={tf}
                    type="button"
                    size="sm"
                    variant={chartTimeframe === tf ? "default" : "outline"}
                    className="h-8 text-xs flex-1"
                    onClick={() => setChartTimeframe(tf)}
                  >
                    {tf}
                  </Button>
                ))}
              </div>
              <label className="flex items-center justify-center gap-1.5 h-8 px-2 rounded-md border border-dashed border-border text-xs cursor-pointer hover:bg-muted/50">
                <Upload className="h-3.5 w-3.5" />
                <span className="truncate">
                  {chartBase64 ? "Chart Image Ready" : "Optional Chart PNG"}
                </span>
                <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
              </label>
              <Button
                size="sm"
                className="h-8 text-xs"
                disabled={chartMutation.isPending || !chartSymbol.trim()}
                onClick={() => chartMutation.mutate()}
              >
                {chartMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  "Run Chart Setup"
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Conversation Stream */}
      <Card className="flex-1 overflow-hidden">
        <ScrollArea className="h-[460px] p-4">
          {turns.length === 0 ? (
            <div className="space-y-4 py-6 text-center">
              <Sparkles className="h-8 w-8 text-primary mx-auto" />
              <div className="space-y-1">
                <h3 className="font-semibold text-sm">FintekPro Research Copilot (FASP-AI v3.0)</h3>
                <p className="text-xs text-muted-foreground max-w-lg mx-auto">
                  Screen 3,300+ NSE/BSE stocks in plain English, evaluate 5-Pillar Financial Health & 6-Model Fair Value,
                  synthesize quarterly concalls, compare peers, or inspect Bharat AlphaBaskets.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 max-w-2xl mx-auto pt-2">
                {[
                  "Find debt-free mid-cap IT or defence stocks with ROE > 18% and P/E below 30",
                  "Compare TCS vs INFY vs HCLTECH on Financial Health and Fair Value",
                  "Summarize RELIANCE earnings concall and exchange filings",
                  "Show FintekPro Bharat AlphaBaskets monthly strategies",
                ].map((starter) => (
                  <Button
                    key={starter}
                    variant="outline"
                    size="sm"
                    className="text-xs h-auto py-1.5 whitespace-normal text-left"
                    onClick={() => submitPrompt(starter)}
                  >
                    {starter}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {turns.map((t) => (
                <div
                  key={t.id}
                  className={`flex flex-col ${t.role === "user" ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[90%] rounded-lg p-3 text-xs leading-relaxed whitespace-pre-wrap ${
                      t.role === "user"
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/60 border border-border/60 text-foreground"
                    }`}
                  >
                    {t.toolsInvoked && t.toolsInvoked.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap mb-2">
                        {t.toolsInvoked.map((tool) => (
                          <Badge key={tool} variant="secondary" className="text-[9px] font-mono">
                            {tool}
                          </Badge>
                        ))}
                      </div>
                    )}
                    <div>{t.text}</div>
                    {t.widgets?.map((w, i) => renderWidget(w, i))}
                    {t.faspAdvisory && (
                      <div className="mt-2.5 pt-2 border-t border-border/40 text-[10px] text-muted-foreground flex items-center justify-between gap-2 flex-wrap">
                        <span className="flex items-center gap-1">
                          <Scale className="h-3 w-3 text-amber-500" />
                          FASP Confidence: <strong>{t.faspAdvisory.confidence_score}%</strong> · {t.faspAdvisory.model_version}
                        </span>
                        <span>SEBI Decision Support Only</span>
                      </div>
                    )}
                  </div>
                  {t.followUps && t.followUps.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {t.followUps.map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => submitPrompt(f)}
                          className="text-[11px] px-2.5 py-1 rounded-full border border-border hover:bg-muted transition-colors"
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {queryMutation.isPending && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Executing grounded financial tools ({mode === "senior_analyst" ? "Senior Analyst Deep Mode" : "Fast Mode"})...
                </div>
              )}
            </div>
          )}
        </ScrollArea>
      </Card>

      {/* Input Bar */}
      <div className="flex gap-2">
        <Input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submitPrompt(prompt);
            }
          }}
          placeholder="Ask about any NSE/BSE stock, peer comparison, concall guidance, or plain-English stock screen..."
          className="text-xs"
          disabled={queryMutation.isPending}
        />
        <Button
          onClick={() => submitPrompt(prompt)}
          disabled={!prompt.trim() || queryMutation.isPending}
          className="gap-1.5"
        >
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
};

export default ResearchCopilotWorkspace;
