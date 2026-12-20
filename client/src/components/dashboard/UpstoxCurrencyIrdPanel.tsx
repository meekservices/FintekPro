import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertCircle,
  CheckCircle2,
  ArrowRightLeft,
  ShieldCheck,
  Calculator,
  Layers,
  TrendingUp,
  RefreshCw,
} from "lucide-react";
import { authedFetch } from "@/lib/queryClient";

interface CdsStatusResponse {
  success: boolean;
  data: {
    broker: string;
    configured: boolean;
    targetSegment: "NCD_FO" | "BCD_FO";
    cdsEnabled: boolean;
    enabledExchanges: string[];
  };
}

interface CdsContract {
  id: string;
  instrumentKey: string;
  exchange: string;
  tradingsymbol: string;
  underlyingSymbol: string;
  instrumentType: string;
  expiryDate: string;
  lotSize: number;
  tickSize: string;
}

interface CdsContractsResponse {
  success: boolean;
  data: {
    contracts: CdsContract[];
    pagination: { page: number; limit: number; total: number };
  };
}

interface LiveQuoteResponse {
  success: boolean;
  data: {
    symbol: string;
    underlying: string;
    ltp: number;
    change: number;
    changePercent: number;
    fbilReferenceRate: number;
    spotRate: number;
    basis: number;
    annualizedCarryPct: number;
    isLiveTick: boolean;
  };
}

interface OptionLegQuote {
  instrumentKey: string;
  tradingsymbol: string;
  ltp: number;
  oi: number;
  iv: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  isLive: boolean;
}

interface OptionChainResponse {
  success: boolean;
  data: {
    underlying: string;
    exchange: "NCD_FO" | "BCD_FO";
    spotRate: number;
    fbilReferenceRate: number;
    futuresPrice: number;
    expiryDate: string;
    availableExpiries: string[];
    pcr: number;
    isIndicative: boolean;
    rows: Array<{
      strike: number;
      isAtm: boolean;
      ce: OptionLegQuote | null;
      pe: OptionLegQuote | null;
    }>;
  };
}

interface MarginEstimateResponse {
  success: boolean;
  data: {
    notionalValueInr: number;
    spanMarginInr: number;
    exposureMarginInr: number;
    totalMarginRequiredInr: number;
    charges: {
      brokerageInr: number;
      exchangeTxnInr: number;
      sebiTurnoverInr: number;
      stampDutyInr: number;
      gstInr: number;
      totalChargesInr: number;
    };
  };
}

interface IrdHedgeResponse {
  success: boolean;
  data: {
    impliedYieldPct: number;
    contractModifiedDuration: number;
    portfolioDv01Inr: number;
    contractDv01PerLotInr: number;
    recommendedShortLots: number;
    hedgeCoveragePct: number;
  };
}

interface ExposureDeclarationResponse {
  success: boolean;
  data: {
    declared: boolean;
    exposureType: "CONTRACTED" | "PROSPECTIVE" | "HEDGING_EXEMPT" | null;
    purpose: string;
    declaredLimitUsd: number;
    attestedAt: string | null;
    validUntil: string | null;
  };
}

interface CdsPosition {
  symbol: string;
  instrumentToken?: string;
  exchange?: string;
  assetClass: string;
  qty: number;
  avgPrice: number;
  ltp: number;
  unrealizedPnl: number;
  product?: string;
}

export interface UpstoxCurrencyIrdPanelProps {
  initialSymbol?: string;
  initialSide?: "buy" | "sell";
  initialLimitPrice?: string;
  initialAssetClass?: "CURRENCY_DERIVATIVES" | "INTEREST_RATE_DERIVATIVES";
}

/**
 * Interactive Upstox Currency Derivatives (NCD_FO / BCD_FO) & Interest Rate Futures workspace.
 * Includes Order Ticket (with Lots, SL/SL-M, MIS/NRML, IOC/DAY), RBI/FEMA Exposure Declaration,
 * Pre-Trade SPAN+Exposure Margin, Option Chain with Black-76 Greeks, IRD DV01 Hedge Calculator,
 * and Live Positions with 1-Click Square-Off.
 */
export function UpstoxCurrencyIrdPanel({
  initialSymbol,
  initialSide,
  initialLimitPrice,
  initialAssetClass,
}: UpstoxCurrencyIrdPanelProps = {}) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState("trade");
  const [exchange, setExchange] = useState<"NCD_FO" | "BCD_FO">("NCD_FO");
  const [assetClass, setAssetClass] = useState<"CURRENCY_DERIVATIVES" | "INTEREST_RATE_DERIVATIVES">(
    initialAssetClass || "CURRENCY_DERIVATIVES"
  );
  const [search, setSearch] = useState("");
  const [symbol, setSymbol] = useState(initialSymbol || "USDINR");
  const [selectedLotSize, setSelectedLotSize] = useState(1);
  const [side, setSide] = useState<"buy" | "sell">(initialSide || "buy");
  const [orderType, setOrderType] = useState<"limit" | "market" | "stop" | "stop_limit">("limit");
  const [product, setProduct] = useState<"D" | "I">("D");
  const [timeInForce, setTimeInForce] = useState<"day" | "ioc">("day");
  const [lots, setLots] = useState(1);
  const [limitPrice, setLimitPrice] = useState(initialLimitPrice || "");
  const [stopPrice, setStopPrice] = useState("");
  const [orderFeedback, setOrderFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // RBI/FEMA Exposure Declaration modal state
  const [exposureModalOpen, setExposureModalOpen] = useState(false);
  const [exposureType, setExposureType] = useState<"CONTRACTED" | "PROSPECTIVE" | "HEDGING_EXEMPT">(
    "CONTRACTED"
  );
  const [exposurePurpose, setExposurePurpose] = useState("Import/Export & Portfolio FX Risk Hedging");
  const [exposureLimitUsd, setExposureLimitUsd] = useState("100000");

  // Option chain state
  const [ocUnderlying, setOcUnderlying] = useState<"USDINR" | "EURINR" | "GBPINR" | "JPYINR">("USDINR");
  const [ocExpiry, setOcExpiry] = useState<string>("");

  // IRD DV01 Hedge Calculator state
  const [irdSymbol, setIrdSymbol] = useState<"654GS2032" | "91DTB">("654GS2032");
  const [irdPrice, setIrdPrice] = useState("99.85");
  const [portfolioValueInr, setPortfolioValueInr] = useState("10000000");
  const [portfolioDuration, setPortfolioDuration] = useState("5.2");

  useEffect(() => {
    if (initialSymbol) setSymbol(initialSymbol);
    if (initialSide) setSide(initialSide);
    if (initialLimitPrice) setLimitPrice(initialLimitPrice);
    if (initialAssetClass) setAssetClass(initialAssetClass);
  }, [initialSymbol, initialSide, initialLimitPrice, initialAssetClass]);

  const { data: statusData } = useQuery<CdsStatusResponse>({
    queryKey: [`/api/currency-derivatives/status?exchange=${exchange}`],
  });

  const { data: contractsData, isLoading: contractsLoading } = useQuery<CdsContractsResponse>({
    queryKey: [
      `/api/currency-derivatives/contracts?exchange=${exchange}&assetClass=${assetClass}&limit=10&search=${encodeURIComponent(search)}`,
    ],
  });

  const { data: quoteData } = useQuery<LiveQuoteResponse>({
    queryKey: [`/api/currency-derivatives/quotes?symbol=${encodeURIComponent(symbol || "USDINR")}`],
    refetchInterval: 10_000,
  });

  const { data: exposureData } = useQuery<ExposureDeclarationResponse>({
    queryKey: ["/api/currency-derivatives/exposure-declaration"],
  });

  const { data: optionChainData, isLoading: ocLoading } = useQuery<OptionChainResponse>({
    queryKey: [
      `/api/currency-derivatives/option-chain?underlying=${ocUnderlying}&exchange=${exchange}${ocExpiry ? `&expiryDate=${ocExpiry}` : ""}`,
    ],
    enabled: activeTab === "option-chain",
  });

  const { data: positionsData, isLoading: positionsLoading, refetch: refetchPositions } = useQuery<{
    success: boolean;
    data: { positions: CdsPosition[] };
  }>({
    queryKey: ["/api/currency-derivatives/positions"],
    enabled: activeTab === "positions",
  });

  const effectivePrice = Number(limitPrice) > 0 ? Number(limitPrice) : quoteData?.data?.ltp || 84.45;
  const totalUnits = Math.max(1, lots) * Math.max(1, selectedLotSize);

  const { data: marginData } = useQuery<MarginEstimateResponse>({
    queryKey: [
      "/api/currency-derivatives/margin",
      symbol,
      exchange,
      assetClass,
      side,
      lots,
      selectedLotSize,
      effectivePrice,
      product,
    ],
    queryFn: async () => {
      const resp = await authedFetch("/api/currency-derivatives/margin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          symbol: symbol.trim().toUpperCase() || "USDINR",
          exchange,
          assetClass,
          side,
          lots: Math.max(1, lots),
          lotSize: Math.max(1, selectedLotSize),
          price: effectivePrice,
          product,
        }),
      });
      return resp.json();
    },
    enabled: activeTab === "trade",
  });

  const { data: irdHedgeData } = useQuery<IrdHedgeResponse>({
    queryKey: ["/api/currency-derivatives/ird-hedge-calc", irdSymbol, irdPrice, portfolioValueInr, portfolioDuration],
    queryFn: async () => {
      const resp = await authedFetch("/api/currency-derivatives/ird-hedge-calc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          irfSymbol: irdSymbol,
          irfPrice: Number(irdPrice) || 99.85,
          couponPct: irdSymbol === "654GS2032" ? 6.54 : 0,
          maturityYears: irdSymbol === "654GS2032" ? 6.5 : 0.25,
          portfolioValueInr: Number(portfolioValueInr) || 10000000,
          portfolioModifiedDuration: Number(portfolioDuration) || 5.2,
        }),
      });
      return resp.json();
    },
    enabled: activeTab === "ird-hedge",
  });

  const saveExposureMutation = useMutation({
    mutationFn: async () => {
      const resp = await authedFetch("/api/currency-derivatives/exposure-declaration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          exposureType,
          purpose: exposurePurpose.trim(),
          declaredLimitUsd: Number(exposureLimitUsd) || 100000,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json?.message || "Failed to save exposure declaration");
      return json;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/currency-derivatives/exposure-declaration"] });
      setExposureModalOpen(false);
    },
  });

  const placeOrderMutation = useMutation({
    mutationFn: async () => {
      const resp = await authedFetch("/api/currency-derivatives/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          symbol: symbol.trim().toUpperCase(),
          exchange,
          assetClass,
          side,
          qty: totalUnits,
          orderType,
          limitPrice: orderType === "limit" || orderType === "stop_limit" ? Number(limitPrice) : undefined,
          stopPrice: orderType === "stop" || orderType === "stop_limit" ? Number(stopPrice) : undefined,
          product,
          timeInForce,
          idempotencyKey: `fp-cds-${Date.now()}`,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        throw new Error(json?.message || "Order rejected");
      }
      return json;
    },
    onSuccess: (res) => {
      setOrderFeedback({
        ok: true,
        message: `Order submitted via Upstox (${exchange}). ID: ${res?.data?.brokerOrderId || "OK"}`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/currency-derivatives/positions"] });
    },
    onError: (err: Error) => {
      setOrderFeedback({ ok: false, message: err.message });
    },
  });

  const squareOffMutation = useMutation({
    mutationFn: async (pos: CdsPosition) => {
      const resp = await authedFetch("/api/currency-derivatives/positions/square-off", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          symbol: pos.instrumentToken || pos.symbol,
          exchange: pos.exchange === "BCD_FO" ? "BCD_FO" : "NCD_FO",
          assetClass:
            pos.assetClass === "INTEREST_RATE_DERIVATIVES"
              ? "INTEREST_RATE_DERIVATIVES"
              : "CURRENCY_DERIVATIVES",
          currentQty: pos.qty,
          product: pos.product === "I" ? "I" : "D",
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json?.message || "Square-off failed");
      return json;
    },
    onSuccess: () => {
      refetchPositions();
    },
  });

  const cdsEnabled = statusData?.data?.cdsEnabled ?? false;
  const contracts = contractsData?.data?.contracts ?? [];
  const exposureDeclared = exposureData?.data?.declared ?? false;
  const quote = quoteData?.data;
  const margin = marginData?.data;
  const irdHedge = irdHedgeData?.data;
  const positions = positionsData?.data?.positions ?? [];

  return (
    <Card className="mt-4" data-testid="upstox-cds-ird-panel">
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <CardTitle className="flex items-center text-base">
          <ArrowRightLeft className="h-4 w-4 mr-2 text-blue-600" />
          Upstox Currency &amp; Interest Rate Derivatives ({exchange})
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={exposureDeclared ? "outline" : "destructive"}
            className="h-7 text-xs"
            onClick={() => setExposureModalOpen(true)}
            data-testid="button-rbi-exposure-declaration"
          >
            <ShieldCheck className="h-3.5 w-3.5 mr-1" />
            {exposureDeclared
              ? `RBI/FEMA Verified ($${(exposureData?.data?.declaredLimitUsd || 0).toLocaleString()})`
              : "Declare FX Exposure (Required)"}
          </Button>
          <Badge variant={cdsEnabled ? "default" : "secondary"}>
            {cdsEnabled ? (
              <span className="flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3" /> CDS Enabled
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <AlertCircle className="h-3 w-3" /> CDS Not Verified
              </span>
            )}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="trade" data-testid="tab-cds-trade">
              Order &amp; Margin
            </TabsTrigger>
            <TabsTrigger value="option-chain" data-testid="tab-cds-option-chain">
              Option Chain
            </TabsTrigger>
            <TabsTrigger value="ird-hedge" data-testid="tab-cds-ird-hedge">
              IRD Yield &amp; DV01
            </TabsTrigger>
            <TabsTrigger value="positions" data-testid="tab-cds-positions">
              Positions
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: ORDER TICKET + LIVE QUOTE + MARGIN PREVIEW */}
          <TabsContent value="trade" className="space-y-4 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <Label>Exchange Segment</Label>
                <Select value={exchange} onValueChange={(v) => setExchange(v as "NCD_FO" | "BCD_FO")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NCD_FO">NSE CDS (NCD_FO)</SelectItem>
                    <SelectItem value="BCD_FO">BSE CDS (BCD_FO)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Derivative Class</Label>
                <Select
                  value={assetClass}
                  onValueChange={(v) => {
                    const next = v as "CURRENCY_DERIVATIVES" | "INTEREST_RATE_DERIVATIVES";
                    setAssetClass(next);
                    if (next === "INTEREST_RATE_DERIVATIVES" && symbol === "USDINR") {
                      setSymbol("654GS2032");
                    } else if (next === "CURRENCY_DERIVATIVES" && symbol === "654GS2032") {
                      setSymbol("USDINR");
                    }
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CURRENCY_DERIVATIVES">Currency Derivatives (FUTCUR/OPTCUR)</SelectItem>
                    <SelectItem value="INTEREST_RATE_DERIVATIVES">Interest Rate Futures (G-Sec/T-Bill/MIBOR)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Filter Synced Contracts</Label>
                <Input
                  placeholder="e.g. USDINR, EURINR, 654GS"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            {quote && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-md bg-muted/50 border text-xs">
                <div>
                  <span className="text-muted-foreground">LTP ({quote.underlying})</span>
                  <div className="font-semibold text-sm flex items-center gap-1.5">
                    ₹{quote.ltp.toFixed(4)}
                    <span className={quote.change >= 0 ? "text-green-600" : "text-red-600"}>
                      ({quote.changePercent >= 0 ? "+" : ""}
                      {quote.changePercent}%)
                    </span>
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">FBIL / Ref Rate</span>
                  <div className="font-semibold text-sm">₹{quote.fbilReferenceRate.toFixed(4)}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Spot–Fut Basis</span>
                  <div className="font-semibold text-sm">
                    {quote.basis >= 0 ? "+" : ""}
                    {quote.basis.toFixed(4)}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Annualized Carry</span>
                  <div className="font-semibold text-sm">{quote.annualizedCarryPct}% p.a.</div>
                </div>
              </div>
            )}

            {!contractsLoading && contracts.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {contracts.slice(0, 6).map((c) => (
                  <Button
                    key={c.instrumentKey}
                    type="button"
                    size="sm"
                    variant={symbol === c.instrumentKey ? "default" : "outline"}
                    onClick={() => {
                      setSymbol(c.instrumentKey);
                      setSelectedLotSize(Math.max(1, c.lotSize || 1));
                    }}
                  >
                    {c.tradingsymbol} (Lot {c.lotSize})
                  </Button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
              <div className="md:col-span-2">
                <Label>Contract / Instrument Key</Label>
                <Input
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  placeholder="NCD_FO|123456 or USDINR26DECFUT"
                />
              </div>
              <div>
                <Label>Side</Label>
                <Select value={side} onValueChange={(v) => setSide(v as "buy" | "sell")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="buy">BUY</SelectItem>
                    <SelectItem value="sell">SELL</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Lots (1 Lot = {selectedLotSize} u)</Label>
                <Input
                  type="number"
                  min={1}
                  value={lots}
                  onChange={(e) => setLots(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
              <div>
                <Label>Product &amp; Validity</Label>
                <div className="flex gap-1.5">
                  <Select value={product} onValueChange={(v) => setProduct(v as "D" | "I")}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="D">NRML</SelectItem>
                      <SelectItem value="I">MIS</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={timeInForce} onValueChange={(v) => setTimeInForce(v as "day" | "ioc")}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="day">DAY</SelectItem>
                      <SelectItem value="ioc">IOC</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label>Order Type</Label>
                <Select
                  value={orderType}
                  onValueChange={(v) => setOrderType(v as "limit" | "market" | "stop" | "stop_limit")}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="limit">LIMIT</SelectItem>
                    <SelectItem value="market">MARKET</SelectItem>
                    <SelectItem value="stop_limit">SL (Limit)</SelectItem>
                    <SelectItem value="stop">SL-M</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {(orderType === "limit" || orderType === "stop" || orderType === "stop_limit") && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(orderType === "limit" || orderType === "stop_limit") && (
                  <div>
                    <Label>Limit Price (₹)</Label>
                    <Input
                      type="number"
                      step="0.0025"
                      placeholder={quote ? quote.ltp.toFixed(4) : "84.4500"}
                      value={limitPrice}
                      onChange={(e) => setLimitPrice(e.target.value)}
                    />
                  </div>
                )}
                {(orderType === "stop" || orderType === "stop_limit") && (
                  <div>
                    <Label>Trigger Price (₹)</Label>
                    <Input
                      type="number"
                      step="0.0025"
                      placeholder="Trigger price"
                      value={stopPrice}
                      onChange={(e) => setStopPrice(e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}

            {margin && (
              <div
                className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-md border bg-blue-50/40 dark:bg-blue-950/20 text-xs"
                data-testid="cds-margin-preview"
              >
                <div>
                  <span className="text-muted-foreground">Est. Notional ({totalUnits} u)</span>
                  <div className="font-semibold">₹{margin.notionalValueInr.toLocaleString("en-IN")}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">SPAN + Exposure</span>
                  <div className="font-semibold">
                    ₹{margin.spanMarginInr.toLocaleString("en-IN")} + ₹{margin.exposureMarginInr.toLocaleString("en-IN")}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Total Margin Req.</span>
                  <div className="font-bold text-blue-700 dark:text-blue-400">
                    ₹{margin.totalMarginRequiredInr.toLocaleString("en-IN")}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Est. Brokerage &amp; Taxes</span>
                  <div className="font-semibold">₹{margin.charges.totalChargesInr.toFixed(2)}</div>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <p className="text-xs text-muted-foreground">
                Requires Enhanced KYC, active Upstox CDS segment &amp; RBI/FEMA Underlying FX Exposure Declaration for INR pairs.
              </p>
              <Button
                type="button"
                disabled={placeOrderMutation.isPending || !symbol.trim()}
                onClick={() => {
                  if (assetClass === "CURRENCY_DERIVATIVES" && !exposureDeclared) {
                    setExposureModalOpen(true);
                    return;
                  }
                  placeOrderMutation.mutate();
                }}
              >
                {placeOrderMutation.isPending ? "Submitting..." : `Place ${side.toUpperCase()} (${lots} Lot${lots > 1 ? "s" : ""})`}
              </Button>
            </div>

            {orderFeedback && (
              <div
                className={`text-xs p-2 rounded border ${
                  orderFeedback.ok
                    ? "border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-400"
                    : "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400"
                }`}
              >
                {orderFeedback.message}
              </div>
            )}
          </TabsContent>

          {/* TAB 2: CURRENCY OPTION CHAIN (OPTCUR) */}
          <TabsContent value="option-chain" className="space-y-3 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Select
                  value={ocUnderlying}
                  onValueChange={(v) => setOcUnderlying(v as "USDINR" | "EURINR" | "GBPINR" | "JPYINR")}
                >
                  <SelectTrigger className="w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="USDINR">USDINR</SelectItem>
                    <SelectItem value="EURINR">EURINR</SelectItem>
                    <SelectItem value="GBPINR">GBPINR</SelectItem>
                    <SelectItem value="JPYINR">JPYINR</SelectItem>
                  </SelectContent>
                </Select>
                {optionChainData?.data?.availableExpiries?.length ? (
                  <Select
                    value={ocExpiry || optionChainData.data.expiryDate}
                    onValueChange={setOcExpiry}
                  >
                    <SelectTrigger className="w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {optionChainData.data.availableExpiries.map((exp) => (
                        <SelectItem key={exp} value={exp}>
                          {exp}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}
              </div>
              {optionChainData?.data && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline">Spot: ₹{optionChainData.data.spotRate}</Badge>
                  <Badge variant="outline">PCR: {optionChainData.data.pcr}</Badge>
                  {optionChainData.data.isIndicative && (
                    <Badge variant="secondary">Indicative Black-76 Chain</Badge>
                  )}
                </div>
              )}
            </div>

            {ocLoading ? (
              <p className="text-xs text-muted-foreground py-4">Loading option chain &amp; Black-76 Greeks...</p>
            ) : (
              <div className="overflow-x-auto border rounded-md">
                <table className="w-full text-xs">
                  <thead className="bg-muted/60 border-b">
                    <tr>
                      <th className="p-2 text-left">CE OI</th>
                      <th className="p-2 text-right">CE Delta</th>
                      <th className="p-2 text-right">CE LTP</th>
                      <th className="p-2 text-center bg-muted">Strike</th>
                      <th className="p-2 text-left">PE LTP</th>
                      <th className="p-2 text-left">PE Delta</th>
                      <th className="p-2 text-right">PE OI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(optionChainData?.data?.rows || []).map((row) => (
                      <tr
                        key={row.strike}
                        className={`border-b last:border-0 ${row.isAtm ? "bg-amber-500/10 font-medium" : ""}`}
                      >
                        <td className="p-2 text-left">{row.ce ? row.ce.oi.toLocaleString() : "-"}</td>
                        <td className="p-2 text-right">{row.ce ? row.ce.delta.toFixed(2) : "-"}</td>
                        <td className="p-2 text-right">
                          {row.ce ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-6 px-1.5 text-green-700 dark:text-green-400"
                              onClick={() => {
                                setAssetClass("CURRENCY_DERIVATIVES");
                                setSymbol(row.ce!.instrumentKey);
                                setLimitPrice(row.ce!.ltp.toFixed(4));
                                setOrderType("limit");
                                setActiveTab("trade");
                              }}
                            >
                              ₹{row.ce.ltp.toFixed(4)}
                            </Button>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td className="p-2 text-center font-semibold bg-muted/40">{row.strike.toFixed(2)}</td>
                        <td className="p-2 text-left">
                          {row.pe ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-6 px-1.5 text-red-700 dark:text-red-400"
                              onClick={() => {
                                setAssetClass("CURRENCY_DERIVATIVES");
                                setSymbol(row.pe!.instrumentKey);
                                setLimitPrice(row.pe!.ltp.toFixed(4));
                                setOrderType("limit");
                                setActiveTab("trade");
                              }}
                            >
                              ₹{row.pe.ltp.toFixed(4)}
                            </Button>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td className="p-2 text-left">{row.pe ? row.pe.delta.toFixed(2) : "-"}</td>
                        <td className="p-2 text-right">{row.pe ? row.pe.oi.toLocaleString() : "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          {/* TAB 3: IRD YIELD (YTM) & DV01 DURATION HEDGE CALCULATOR */}
          <TabsContent value="ird-hedge" className="space-y-4 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <Label>IRF Benchmark</Label>
                <Select
                  value={irdSymbol}
                  onValueChange={(v) => {
                    const next = v as "654GS2032" | "91DTB";
                    setIrdSymbol(next);
                    setIrdPrice(next === "654GS2032" ? "99.85" : "98.40");
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="654GS2032">10Y G-Sec (654GS2032)</SelectItem>
                    <SelectItem value="91DTB">91-Day T-Bill (91DTB)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>IRF Clean Price (₹)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={irdPrice}
                  onChange={(e) => setIrdPrice(e.target.value)}
                />
              </div>
              <div>
                <Label>Debt Portfolio Value (₹)</Label>
                <Input
                  type="number"
                  step="100000"
                  value={portfolioValueInr}
                  onChange={(e) => setPortfolioValueInr(e.target.value)}
                />
              </div>
              <div>
                <Label>Portfolio Mod. Duration (Yrs)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={portfolioDuration}
                  onChange={(e) => setPortfolioDuration(e.target.value)}
                />
              </div>
            </div>

            {irdHedge && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 p-3 rounded-md border bg-muted/40 text-xs">
                <div>
                  <span className="text-muted-foreground">Implied Yield (YTM)</span>
                  <div className="text-base font-bold text-primary">{irdHedge.impliedYieldPct}%</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Portfolio DV01</span>
                  <div className="text-sm font-semibold">₹{irdHedge.portfolioDv01Inr.toLocaleString("en-IN")}/bps</div>
                </div>
                <div>
                  <span className="text-muted-foreground">1 IRF Lot DV01</span>
                  <div className="text-sm font-semibold">₹{irdHedge.contractDv01PerLotInr.toLocaleString("en-IN")}/bps</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Recommended Hedge</span>
                  <div className="text-base font-bold text-amber-600">
                    SHORT {irdHedge.recommendedShortLots} Lots
                  </div>
                </div>
                <div className="flex items-center justify-end">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setAssetClass("INTEREST_RATE_DERIVATIVES");
                      setSymbol(irdSymbol);
                      setSide("sell");
                      setLots(Math.max(1, irdHedge.recommendedShortLots));
                      setLimitPrice(irdPrice);
                      setOrderType("limit");
                      setActiveTab("trade");
                    }}
                  >
                    <Calculator className="h-3.5 w-3.5 mr-1" />
                    Load Hedge Order
                  </Button>
                </div>
              </div>
            )}
          </TabsContent>

          {/* TAB 4: LIVE POSITIONS & 1-CLICK SQUARE-OFF */}
          <TabsContent value="positions" className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                Open Currency Derivatives &amp; Interest Rate Futures positions synced from Upstox.
              </p>
              <Button type="button" size="sm" variant="outline" onClick={() => refetchPositions()}>
                <RefreshCw className="h-3.5 w-3.5 mr-1" /> Refresh
              </Button>
            </div>
            {positionsLoading ? (
              <p className="text-xs text-muted-foreground py-4">Fetching positions...</p>
            ) : positions.length === 0 ? (
              <div className="text-xs text-muted-foreground p-6 text-center border rounded-md">
                No open Currency or IRD positions found.
              </div>
            ) : (
              <div className="overflow-x-auto border rounded-md">
                <table className="w-full text-xs">
                  <thead className="bg-muted/60 border-b">
                    <tr>
                      <th className="p-2 text-left">Contract</th>
                      <th className="p-2 text-left">Class</th>
                      <th className="p-2 text-right">Qty</th>
                      <th className="p-2 text-right">Avg Price</th>
                      <th className="p-2 text-right">LTP</th>
                      <th className="p-2 text-right">MTM P&amp;L</th>
                      <th className="p-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {positions.map((pos) => (
                      <tr key={pos.instrumentToken || pos.symbol} className="border-b last:border-0">
                        <td className="p-2 font-medium">{pos.symbol}</td>
                        <td className="p-2">{pos.assetClass}</td>
                        <td className="p-2 text-right">{pos.qty}</td>
                        <td className="p-2 text-right">₹{pos.avgPrice.toFixed(4)}</td>
                        <td className="p-2 text-right">₹{pos.ltp.toFixed(4)}</td>
                        <td
                          className={`p-2 text-right font-semibold ${
                            pos.unrealizedPnl >= 0 ? "text-green-600" : "text-red-600"
                          }`}
                        >
                          ₹{pos.unrealizedPnl.toFixed(2)}
                        </td>
                        <td className="p-2 text-right">
                          {pos.qty !== 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              className="h-6 text-xs"
                              disabled={squareOffMutation.isPending}
                              onClick={() => squareOffMutation.mutate(pos)}
                            >
                              Square Off
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>
        </Tabs>

        {/* RBI/FEMA UNDERLYING EXPOSURE DECLARATION MODAL */}
        <Dialog open={exposureModalOpen} onOpenChange={setExposureModalOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-blue-600" />
                RBI / FEMA Underlying FX Exposure Declaration
              </DialogTitle>
              <DialogDescription>
                Per RBI (Oct/Dec 2026) &amp; SEBI (Nov 2026) Exchange-Traded Currency Derivatives (ETCD)
                regulations, positions above USD 5 million equivalent combined across all exchanges and pairs
                require substantiated contracted underlying FX exposure, and cancelled INR FX derivative
                contracts cannot be rebooked.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div>
                <Label>Exposure Category</Label>
                <Select
                  value={exposureType}
                  onValueChange={(v) =>
                    setExposureType(v as "CONTRACTED" | "PROSPECTIVE" | "HEDGING_EXEMPT")
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CONTRACTED">Contracted FX Exposure (Invoices / Loans)</SelectItem>
                    <SelectItem value="PROSPECTIVE">Prospective FX Exposure (Anticipated Cashflows)</SelectItem>
                    <SelectItem value="HEDGING_EXEMPT">Permitted Hedging / Institutional Exemption</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Declared Underlying Limit (USD Equivalent)</Label>
                <Input
                  type="number"
                  min={1000}
                  max={100000000}
                  value={exposureLimitUsd}
                  onChange={(e) => setExposureLimitUsd(e.target.value)}
                />
              </div>
              <div>
                <Label>Purpose / Underlying Rationale</Label>
                <Input
                  value={exposurePurpose}
                  onChange={(e) => setExposurePurpose(e.target.value)}
                  placeholder="e.g. USD import payable hedging / global portfolio FX hedge"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setExposureModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={saveExposureMutation.isPending || exposurePurpose.trim().length < 5}
                onClick={() => saveExposureMutation.mutate()}
              >
                {saveExposureMutation.isPending ? "Recording..." : "Confirm & Attest"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
