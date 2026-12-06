/**
 * @file client/src/components/research/AlphaBasketsPanel.tsx
 * @description FintekPro Bharat AlphaBaskets UI — Monthly-Rebalanced Algorithmic Equity Strategies
 *              featuring audited TWRR Strategy vs Benchmark curves, 5-Pillar Financial Health badges,
 *              6-Model Fair Value upside, and the transparent Added / Removed / Retained ledger.
 */

import React, { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  Sparkles,
  TrendingUp,
  ShieldCheck,
  RefreshCw,
  PlusCircle,
  MinusCircle,
  CheckCircle2,
  AlertTriangle,
  Scale,
} from "lucide-react";

interface StrategyOverviewItem {
  slug: string;
  name: string;
  tagline: string;
  benchmarkSymbol: string;
  universeSegment: string;
  riskProfile: string;
  investmentHorizon: string;
  targetHoldingsCount: number;
  twrr1Y: number;
  twrr3Y: number;
  twrrSinceInception: number;
  benchmarkTwrrSinceInception: number;
  alphaSinceInception: number;
  winRatePct: number;
  sharpeRatio: number;
  lastRebalanceMonth: string;
}

interface ConstituentRow {
  symbol: string;
  companyName: string;
  sector: string;
  marketCapCategory: string;
  weightPct: number;
  entryPrice: number;
  currentPrice: number;
  returnSinceEntryPct: number;
  fairValue: number | null;
  fairValueUpsidePct: number | null;
  financialHealthScore: number;
  mlCompositeScore: number;
  rationale: string;
}

interface RotationRow {
  symbol: string;
  companyName: string;
  action: "ADDED" | "REMOVED" | "RETAINED";
  weightPct: number;
  entryDate: string | null;
  entryPrice: number | null;
  exitDate: string | null;
  exitPrice: number | null;
  realizedOrLiveReturnPct: number | null;
  rationale: string;
  financialHealthScore: number | null;
  fairValueUpsidePct: number | null;
}

interface StrategyDetailPayload {
  strategy: StrategyOverviewItem & {
    description: string;
    maxDrawdownPct: number;
    equityCurve: Array<{
      date: string;
      strategyNav: number;
      benchmarkNav: number;
      strategyCumulativePct: number;
      benchmarkCumulativePct: number;
    }>;
  };
  currentCohort: {
    cohortMonth: string;
    rebalanceDate: string;
    addedCount: number;
    removedCount: number;
    retainedCount: number;
    constituents: ConstituentRow[];
  };
  rotations: RotationRow[];
  faspAdvisory: {
    recommendation: string;
    confidence_score: number;
    human_advisor_suggested: boolean;
    risk_profile: string;
    investment_horizon: string;
    model_version: string;
    disclaimer: string;
  };
}

export const AlphaBasketsPanel: React.FC = () => {
  const [selectedSlug, setSelectedSlug] = useState<string>("bharat-market-outperformers");
  const [rotationFilter, setRotationFilter] = useState<"ALL" | "ADDED" | "REMOVED" | "RETAINED">("ALL");

  const { data: listResp, isLoading: loadingList } = useQuery<{
    success: boolean;
    data: StrategyOverviewItem[];
  }>({
    queryKey: ["/api/alpha-baskets"],
  });

  const { data: detailResp, isLoading: loadingDetail } = useQuery<{
    success: boolean;
    data: StrategyDetailPayload;
  }>({
    queryKey: [`/api/alpha-baskets/${selectedSlug}`],
    enabled: Boolean(selectedSlug),
  });

  const rebalanceMutation = useMutation({
    mutationFn: async (slug: string) =>
      apiRequest(`/api/alpha-baskets/${slug}/rebalance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: `ui-rebal-${slug}-${Date.now()}` }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/alpha-baskets/${selectedSlug}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/alpha-baskets"] });
    },
  });

  const strategies = listResp?.data ?? [];
  const detail = detailResp?.data;
  const filteredRotations = (detail?.rotations ?? []).filter(
    (r) => rotationFilter === "ALL" || r.action === rotationFilter,
  );

  return (
    <div className="space-y-6">
      {/* ── Strategy Selector Cards ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {loadingList
          ? Array.from({ length: 6 }).map((_, i) => (
              <Card key={i} className="h-32 animate-pulse bg-muted/30" />
            ))
          : strategies.map((s) => {
              const active = s.slug === selectedSlug;
              return (
                <Card
                  key={s.slug}
                  onClick={() => setSelectedSlug(s.slug)}
                  className={`cursor-pointer transition-all ${
                    active
                      ? "border-emerald-500/60 bg-emerald-950/15 shadow-sm"
                      : "border-border/60 hover:border-primary/40"
                  }`}
                >
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline" className="text-[10px] uppercase">
                        {s.universeSegment}
                      </Badge>
                      <span className="text-xs font-mono font-bold text-emerald-500">
                        +{s.alphaSinceInception.toFixed(1)}% Alpha
                      </span>
                    </div>
                    <h3 className="font-semibold text-sm text-foreground">{s.name}</h3>
                    <p className="text-xs text-muted-foreground line-clamp-2">{s.tagline}</p>
                    <div className="flex items-center justify-between pt-1 text-[11px] text-muted-foreground border-t border-border/40">
                      <span>TWRR: <strong className="text-foreground">{s.twrrSinceInception.toFixed(1)}%</strong></span>
                      <span>vs {s.benchmarkSymbol} ({s.benchmarkTwrrSinceInception.toFixed(1)}%)</span>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
      </div>

      {/* ── Active Strategy Workspace ── */}
      {loadingDetail || !detail ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          Computing monthly cohort, 5-Pillar Financial Health, and TWRR curve...
        </Card>
      ) : (
        <Card className="border-border/60">
          <CardHeader className="pb-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge className="bg-emerald-600 text-white text-[10px]">
                    Monthly Equal-Weight ({detail.strategy.targetHoldingsCount} Stocks)
                  </Badge>
                  <Badge variant="outline" className="text-[10px]">
                    Cohort: {detail.currentCohort.cohortMonth}
                  </Badge>
                  <Badge variant="outline" className="text-[10px]">
                    FASP Confidence: {detail.faspAdvisory.confidence_score}%
                  </Badge>
                  {detail.faspAdvisory.human_advisor_suggested && (
                    <Badge variant="destructive" className="text-[10px] gap-1">
                      <AlertTriangle className="h-3 w-3" /> Advisor Review Suggested
                    </Badge>
                  )}
                </div>
                <CardTitle className="text-xl flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-emerald-500" />
                  {detail.strategy.name}
                </CardTitle>
                <CardDescription>{detail.strategy.description}</CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs shrink-0"
                disabled={rebalanceMutation.isPending}
                onClick={() => rebalanceMutation.mutate(detail.strategy.slug)}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${rebalanceMutation.isPending ? "animate-spin" : ""}`} />
                Recompute Cohort
              </Button>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-3">
              <div className="rounded-lg border border-border/50 p-2.5 bg-muted/20">
                <span className="text-[10px] text-muted-foreground block">Annualised TWRR</span>
                <span className="text-sm font-bold text-emerald-500">
                  +{detail.strategy.twrrSinceInception.toFixed(2)}%
                </span>
              </div>
              <div className="rounded-lg border border-border/50 p-2.5 bg-muted/20">
                <span className="text-[10px] text-muted-foreground block">{detail.strategy.benchmarkSymbol}</span>
                <span className="text-sm font-bold text-foreground">
                  +{detail.strategy.benchmarkTwrrSinceInception.toFixed(2)}%
                </span>
              </div>
              <div className="rounded-lg border border-border/50 p-2.5 bg-muted/20">
                <span className="text-[10px] text-muted-foreground block">Sharpe / Win Rate</span>
                <span className="text-sm font-bold text-foreground">
                  {detail.strategy.sharpeRatio.toFixed(2)} · {detail.strategy.winRatePct.toFixed(0)}%
                </span>
              </div>
              <div className="rounded-lg border border-border/50 p-2.5 bg-muted/20">
                <span className="text-[10px] text-muted-foreground block">Monthly Turnover</span>
                <span className="text-xs font-semibold">
                  <span className="text-emerald-500">+{detail.currentCohort.addedCount} Added</span>
                  {" · "}
                  <span className="text-rose-500">-{detail.currentCohort.removedCount} Exited</span>
                </span>
              </div>
              <div className="rounded-lg border border-border/50 p-2.5 bg-muted/20">
                <span className="text-[10px] text-muted-foreground block">Suitability</span>
                <span className="text-xs font-semibold capitalize">
                  {detail.faspAdvisory.risk_profile} · {detail.faspAdvisory.investment_horizon}
                </span>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-5">
            {/* Strategy vs Benchmark Equity Curve */}
            <div className="rounded-lg border border-border/50 p-3 bg-background/50">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
                  3-Year TWRR Indexed Performance (Base 100) vs {detail.strategy.benchmarkSymbol}
                </span>
                <span className="text-[10px] text-muted-foreground">SEBI IA Regs TWRR Methodology</span>
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={detail.strategy.equityCurve}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={32} />
                    <YAxis tick={{ fontSize: 10 }} domain={["auto", "auto"]} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line
                      type="monotone"
                      dataKey="strategyNav"
                      name={detail.strategy.name}
                      stroke="#10b981"
                      strokeWidth={2.2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="benchmarkNav"
                      name={detail.strategy.benchmarkSymbol}
                      stroke="#64748b"
                      strokeWidth={1.6}
                      strokeDasharray="4 4"
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Holdings vs Monthly Add/Drop Rationale Ledger */}
            <Tabs defaultValue="constituents">
              <TabsList>
                <TabsTrigger value="constituents" className="text-xs">
                  Active Equal-Weight Portfolio ({detail.currentCohort.constituents.length})
                </TabsTrigger>
                <TabsTrigger value="rotations" className="text-xs">
                  Monthly Add / Drop Rationale Ledger ({detail.rotations.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="constituents" className="pt-3">
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Stock</TableHead>
                        <TableHead>Weight</TableHead>
                        <TableHead>LTP / Entry</TableHead>
                        <TableHead>Fair Value (6-Model)</TableHead>
                        <TableHead>5-Pillar Health</TableHead>
                        <TableHead>Transparent AI Selection Rationale</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {detail.currentCohort.constituents.map((c) => (
                        <TableRow key={c.symbol}>
                          <TableCell>
                            <div className="font-semibold text-xs">{c.symbol}</div>
                            <div className="text-[11px] text-muted-foreground truncate max-w-[170px]">
                              {c.companyName}
                            </div>
                          </TableCell>
                          <TableCell className="font-mono text-xs">{c.weightPct.toFixed(2)}%</TableCell>
                          <TableCell className="text-xs font-mono">
                            <div>₹{c.currentPrice.toLocaleString("en-IN")}</div>
                            <div className="text-[10px] text-muted-foreground">
                              Entry ₹{c.entryPrice.toLocaleString("en-IN")}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs font-mono">
                            {c.fairValue !== null ? (
                              <div>
                                <span>₹{c.fairValue.toLocaleString("en-IN")}</span>
                                {c.fairValueUpsidePct !== null && (
                                  <span
                                    className={`ml-1.5 font-semibold ${
                                      c.fairValueUpsidePct >= 0 ? "text-emerald-500" : "text-rose-500"
                                    }`}
                                  >
                                    ({c.fairValueUpsidePct >= 0 ? "+" : ""}
                                    {c.fairValueUpsidePct.toFixed(1)}%)
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="font-mono text-xs gap-1">
                              <ShieldCheck className="h-3 w-3 text-emerald-500" />
                              {c.financialHealthScore.toFixed(1)} / 5.0
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-md">
                            {c.rationale}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>

              <TabsContent value="rotations" className="pt-3 space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  {(["ALL", "ADDED", "REMOVED", "RETAINED"] as const).map((f) => (
                    <Button
                      key={f}
                      size="sm"
                      variant={rotationFilter === f ? "default" : "outline"}
                      className="text-xs h-7"
                      onClick={() => setRotationFilter(f)}
                    >
                      {f}
                    </Button>
                  ))}
                </div>
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Action</TableHead>
                        <TableHead>Stock</TableHead>
                        <TableHead>Entry / Exit</TableHead>
                        <TableHead>Why AI Rotated / Retained This Position</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredRotations.map((r) => (
                        <TableRow key={`${r.symbol}-${r.action}`}>
                          <TableCell>
                            {r.action === "ADDED" && (
                              <Badge className="bg-emerald-600/20 text-emerald-500 border-emerald-500/30 gap-1 text-[10px]">
                                <PlusCircle className="h-3 w-3" /> ADDED
                              </Badge>
                            )}
                            {r.action === "REMOVED" && (
                              <Badge className="bg-rose-600/20 text-rose-500 border-rose-500/30 gap-1 text-[10px]">
                                <MinusCircle className="h-3 w-3" /> REMOVED
                              </Badge>
                            )}
                            {r.action === "RETAINED" && (
                              <Badge variant="outline" className="gap-1 text-[10px]">
                                <CheckCircle2 className="h-3 w-3 text-blue-500" /> RETAINED
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="font-semibold text-xs">{r.symbol}</div>
                            <div className="text-[11px] text-muted-foreground">{r.companyName}</div>
                          </TableCell>
                          <TableCell className="text-xs font-mono">
                            {r.entryPrice ? `In: ₹${r.entryPrice.toLocaleString("en-IN")}` : ""}
                            {r.exitPrice ? ` · Out: ₹${r.exitPrice.toLocaleString("en-IN")}` : ""}
                          </TableCell>
                          <TableCell className="text-xs text-foreground/90 max-w-xl">
                            {r.rationale}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>
            </Tabs>

            {/* Mandatory FASP-AI & SEBI Disclosure Footer */}
            <div className="rounded-md bg-muted/40 border border-border/50 p-3 text-[11px] text-muted-foreground flex items-start gap-2">
              <Scale className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
              <span>{detail.faspAdvisory.disclaimer}</span>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default AlphaBasketsPanel;
