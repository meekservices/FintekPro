import AppKit
import Foundation

struct CardTurn {
    let file: String
    let speaker: String
    let isQuestion: Bool
    let tag: String
    let headline: String
    let formulaOrKey: String
    let bullets: [String]
}

struct ChapterPack {
    let dir: String
    let chNum: String
    let chTitle: String
    let subtitle: String
    let accentHex: UInt32
    let turns: [CardTurn]
}

func hex(_ h: UInt32, alpha: CGFloat = 1.0) -> NSColor {
    NSColor(
        red: CGFloat((h >> 16) & 0xFF) / 255.0,
        green: CGFloat((h >> 8) & 0xFF) / 255.0,
        blue: CGFloat(h & 0xFF) / 255.0,
        alpha: alpha
    )
}

func roundRect(_ rect: NSRect, radius: CGFloat, fill: NSColor?, stroke: NSColor? = nil, lw: CGFloat = 2.5) {
    let p = NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius)
    if let f = fill { f.setFill(); p.fill() }
    if let s = stroke { s.setStroke(); p.lineWidth = lw; p.stroke() }
}

func measure(_ text: String, font: NSFont) -> NSSize {
    (text as NSString).size(withAttributes: [.font: font])
}

func fit(_ text: String, maxW: CGFloat, maxS: CGFloat, minS: CGFloat, weight: NSFont.Weight) -> NSFont {
    var s = maxS
    while s > minS {
        let f = NSFont.systemFont(ofSize: s, weight: weight)
        if measure(text, font: f).width <= maxW { return f }
        s -= 2
    }
    return NSFont.systemFont(ofSize: minS, weight: weight)
}

func drawStr(_ text: String, at pt: NSPoint, font: NSFont, color: NSColor) {
    (text as NSString).draw(at: pt, withAttributes: [.font: font, .foregroundColor: color])
}

func makeBitmap(_ draw: () -> Void, outPath: String) {
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: 1920, pixelsHigh: 1080,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
    )!
    NSGraphicsContext.saveGraphicsState()
    let ctx = NSGraphicsContext(bitmapImageRep: rep)!
    ctx.imageInterpolation = .high
    NSGraphicsContext.current = ctx
    NSColor.clear.setFill()
    NSRect(x: 0, y: 0, width: 1920, height: 1080).fill()
    draw()
    NSGraphicsContext.restoreGraphicsState()
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: outPath))
}

func renderIntro(pack: ChapterPack, outPath: String) {
    makeBitmap({
        let accent = hex(pack.accentHex)
        // Translucent dark navy broadcast lower-two-thirds hero card (leaves presenter visible subtly around edges)
        roundRect(NSRect(x: 160, y: 210, width: 1600, height: 660), radius: 34, fill: hex(0x07102B, alpha: 0.93), stroke: accent.withAlphaComponent(0.85), lw: 4)
        roundRect(NSRect(x: 160, y: 834, width: 1600, height: 36), radius: 16, fill: accent)

        // Brand + Series Pills
        roundRect(NSRect(x: 230, y: 718, width: 390, height: 62), radius: 14, fill: hex(0x132863), stroke: hex(0x10B981, alpha: 0.7), lw: 2.5)
        roundRect(NSRect(x: 256, y: 740, width: 18, height: 18), radius: 9, fill: hex(0x10B981))
        drawStr("FINTEKPRO", at: NSPoint(x: 290, y: 731), font: .systemFont(ofSize: 30, weight: .black), color: .white)
        drawStr("ACADEMY", at: NSPoint(x: 478, y: 734), font: .systemFont(ofSize: 24, weight: .bold), color: hex(0x10B981))

        let sText = "NISM SERIES I (FX)  •  SERIES XIII MODULE 3"
        let sFont = NSFont.systemFont(ofSize: 26, weight: .heavy)
        let sW = measure(sText, font: sFont).width
        roundRect(NSRect(x: 648, y: 718, width: sW + 56, height: 62), radius: 14, fill: hex(0xF59E0B, alpha: 0.16), stroke: hex(0xF59E0B, alpha: 0.8), lw: 2.5)
        drawStr(sText, at: NSPoint(x: 676, y: 733), font: sFont, color: hex(0xFCD34D))

        // Chapter pill
        let cFont = NSFont.systemFont(ofSize: 32, weight: .black)
        let cText = "CHAPTER \(pack.chNum)  •  INSTITUTIONAL Q&A"
        let cW = measure(cText, font: cFont).width
        roundRect(NSRect(x: 230, y: 604, width: cW + 56, height: 66), radius: 16, fill: accent)
        drawStr(cText, at: NSPoint(x: 258, y: 618), font: cFont, color: hex(0x061028))

        // Main Title
        let tFont = fit(pack.chTitle, maxW: 1440, maxS: 74, minS: 46, weight: .black)
        drawStr(pack.chTitle, at: NSPoint(x: 230, y: 472), font: tFont, color: .white)

        let subFont = fit(pack.subtitle, maxW: 1440, maxS: 34, minS: 24, weight: .semibold)
        drawStr(pack.subtitle, at: NSPoint(x: 230, y: 392), font: subFont, color: hex(0xCBD5E1))

        // Regulatory Badge Bar
        roundRect(NSRect(x: 230, y: 274, width: 1460, height: 74), radius: 16, fill: hex(0x0F2256), stroke: hex(0xFFFFFF, alpha: 0.18), lw: 2)
        drawStr("Aligned with RBI FEMA ETCD Directions  •  SEBI CDS Framework  •  FBIL Reference Rate  |  partner.fintekpro.com", at: NSPoint(x: 264, y: 296), font: .systemFont(ofSize: 25, weight: .bold), color: hex(0x94A3B8))
    }, outPath: outPath)
}

func renderOutro(pack: ChapterPack, outPath: String) {
    makeBitmap({
        let accent = hex(pack.accentHex)
        roundRect(NSRect(x: 210, y: 220, width: 1500, height: 640), radius: 34, fill: hex(0x07102B, alpha: 0.94), stroke: hex(0x10B981, alpha: 0.85), lw: 4)
        roundRect(NSRect(x: 210, y: 824, width: 1500, height: 36), radius: 16, fill: hex(0x10B981))

        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 290, y: 716), font: .systemFont(ofSize: 34, weight: .black), color: hex(0x10B981))
        drawStr("Master NISM Series I & Series XIII", at: NSPoint(x: 290, y: 610), font: .systemFont(ofSize: 68, weight: .black), color: .white)
        drawStr("Interactive Mock Exams, Worked Numerics & LMS Progress Tracking", at: NSPoint(x: 290, y: 534), font: .systemFont(ofSize: 32, weight: .semibold), color: hex(0xCBD5E1))

        roundRect(NSRect(x: 290, y: 400, width: 640, height: 90), radius: 20, fill: accent)
        drawStr("partner.fintekpro.com", at: NSPoint(x: 346, y: 424), font: .systemFont(ofSize: 42, weight: .black), color: hex(0x061028))

        roundRect(NSRect(x: 960, y: 400, width: 670, height: 90), radius: 20, fill: hex(0x132863), stroke: hex(0xFFFFFF, alpha: 0.25), lw: 2.5)
        drawStr("Subscribe: @fintekpro  •  Ch. \(pack.chNum) Complete", at: NSPoint(x: 1004, y: 429), font: .systemFont(ofSize: 30, weight: .bold), color: .white)

        drawStr("Disclaimer: Educational material only. Currency & securities derivatives carry high market risk & RBI FEMA exposure rules apply.", at: NSPoint(x: 290, y: 274), font: .systemFont(ofSize: 22, weight: .medium), color: hex(0x94A3B8))
    }, outPath: outPath)
}

func renderTurnCard(pack: ChapterPack, turn: CardTurn, outPath: String) {
    makeBitmap({
        let accent = hex(pack.accentHex)
        let cardOnLeft = (turn.file == "card_t02.png" || turn.file == "card_t06.png")

        // Broadcast Header Bar (exact per-chapter Phase B1 metadata — replaces legacy V-D brand_overlay!)
        let hdrText = "NISM SERIES I (FX)  •  CHAPTER \(pack.chNum): \(pack.chTitle)"
        let hdrFont = NSFont.systemFont(ofSize: 20, weight: .bold)
        let hdrW = min(measure(hdrText, font: hdrFont).width + 52, 1180)
        roundRect(NSRect(x: 42, y: 1002, width: hdrW, height: 48), radius: 24, fill: hex(0x07102B, alpha: 0.88), stroke: accent.withAlphaComponent(0.55), lw: 1.8)
        drawStr(hdrText, at: NSPoint(x: 68, y: 1014), font: hdrFont, color: hex(0xE2E8F0))

        // Top-Right FintekPro Academy Pill
        roundRect(NSRect(x: 1588, y: 1002, width: 290, height: 48), radius: 24, fill: hex(0xFFFFFF, alpha: 0.96), stroke: hex(0xCBD5E1, alpha: 0.6), lw: 1.5)
        roundRect(NSRect(x: 1612, y: 1018, width: 16, height: 16), radius: 8, fill: hex(0x10B981))
        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 1640, y: 1014), font: .systemFont(ofSize: 20, weight: .black), color: hex(0x07102B))

        // Broadcast Callout Glass Card:
        // Left side (x: 60..900) for Arjun close-up turns (t02, t06) where Arjun stands on the right;
        // Right side (x: 1020..1860) for Meera turns (t01, t03, t05) & Trading Monitor (t04).
        // Bottom band (y: 0..185) kept 100% CLEAR for YouTube soft .srt captions (zero overlap!)
        let cardX: CGFloat = cardOnLeft ? 60 : 1020
        let innerX: CGFloat = cardX + 40
        let card = NSRect(x: cardX, y: 190, width: 840, height: 730)
        roundRect(card, radius: 28, fill: hex(0x07102B, alpha: 0.91), stroke: accent.withAlphaComponent(0.85), lw: 3.5)

        // Top speaker/topic pill
        let pillFill = turn.isQuestion ? hex(0xF59E0B) : accent
        let tagText = "\(turn.speaker)  •  \(turn.tag)"
        let tagFont = NSFont.systemFont(ofSize: 25, weight: .black)
        let tagW = min(measure(tagText, font: tagFont).width + 48, 770)
        roundRect(NSRect(x: innerX, y: 824, width: tagW, height: 56), radius: 14, fill: pillFill)
        drawStr(tagText, at: NSPoint(x: innerX + 24, y: 836), font: tagFont, color: hex(0x061028))

        // Headline
        let hFont = fit(turn.headline, maxW: 760, maxS: 44, minS: 30, weight: .black)
        drawStr(turn.headline, at: NSPoint(x: innerX, y: 736), font: hFont, color: .white)

        // Highlight Formula / Key Rule Box
        roundRect(NSRect(x: innerX, y: 604, width: 760, height: 102), radius: 18, fill: accent.withAlphaComponent(0.16), stroke: accent.withAlphaComponent(0.75), lw: 2.5)
        let fFont = fit(turn.formulaOrKey, maxW: 710, maxS: 30, minS: 21, weight: .heavy)
        let fh = measure(turn.formulaOrKey, font: fFont).height
        drawStr(turn.formulaOrKey, at: NSPoint(x: innerX + 26, y: 604 + (102 - fh) / 2.0), font: fFont, color: hex(0xFCD34D))

        // 3 Bullet Cards
        var yPos: CGFloat = 480
        for b in turn.bullets {
            roundRect(NSRect(x: innerX, y: yPos, width: 760, height: 96), radius: 16, fill: hex(0x132863, alpha: 0.92), stroke: hex(0xFFFFFF, alpha: 0.14), lw: 2)
            roundRect(NSRect(x: innerX + 26, y: yPos + 38, width: 18, height: 18), radius: 9, fill: accent)
            let bf = fit(b, maxW: 690, maxS: 29, minS: 21, weight: .bold)
            let bh = measure(b, font: bf).height
            drawStr(b, at: NSPoint(x: innerX + 60, y: yPos + (96 - bh) / 2.0), font: bf, color: .white)
            yPos -= 116
        }

        // Presenter lower-third badge on opposite side of card (above y=190 so soft captions never collide!)
        let badgeX: CGFloat = cardOnLeft ? 1446 : 64
        roundRect(NSRect(x: badgeX, y: 190, width: 410, height: 82), radius: 16, fill: hex(0x07102B, alpha: 0.88), stroke: accent.withAlphaComponent(0.7), lw: 2.5)
        roundRect(NSRect(x: badgeX, y: 190, width: 12, height: 82), radius: 6, fill: accent)
        drawStr(turn.isQuestion ? "MEERA • HOST" : "ARJUN • NISM FACULTY", at: NSPoint(x: badgeX + 32, y: 234), font: .systemFont(ofSize: 22, weight: .black), color: accent)
        drawStr("NISM Series I & XIII  |  Ch. \(pack.chNum)", at: NSPoint(x: badgeX + 32, y: 204), font: .systemFont(ofSize: 19, weight: .semibold), color: hex(0xCBD5E1))

        // Subtle Bottom-Right Compliance Watermark
        drawStr("© FINTEKPRO.COM • EDUCATIONAL ONLY", at: NSPoint(x: 1528, y: 24), font: .systemFont(ofSize: 16, weight: .bold), color: hex(0xE2E8F0, alpha: 0.62))
    }, outPath: outPath)
}

let baseOut = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/phaseB1-cards"

let packs: [ChapterPack] = [
    ChapterPack(dir: "ch01", chNum: "01", chTitle: "CURRENCY MARKETS & FX QUOTATIONS", subtitle: "Base vs Quote • Cross Rates • Spot/Tom/Forward • RBI Managed Float", accentHex: 0x10B981, turns: [
        CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • FX QUOTES", headline: "Base, Quote & Bid-Ask Spreads", formulaOrKey: "USDINR 84.50 / 84.52 — How Do Dealers Quote?", bullets: ["Direct vs Indirect Quotes in India", "Base Currency = Always 1 Unit", "Bank Bid (Buy) vs Ask (Sell) Rule"]),
        CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "KEY RULE • DIRECT QUOTE", headline: "Reading USDINR Dealer Quotes", formulaOrKey: "USD (Base = 1) / INR (Quote) → Spread = ₹0.02", bullets: ["Direct Quote = INR per 1 Foreign Unit", "Dealer Buys USD @ Lower Bid (84.50)", "Dealer Sells USD @ Higher Ask (84.52)"]),
        CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • CROSS RATES", headline: "Cross-Rates & FX Value Dates", formulaOrKey: "EURINR Calculation & Cash / Tom / Spot Dates", bullets: ["Chaining Non-USD Pairs via USD", "T+0 Cash vs T+1 Tom vs T+2 Spot", "Forward Contracts (> T+2 Days)"]),
        CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "Cross-Rate & Value Date Matrix", formulaOrKey: "EURINR = 1.0800 × 84.50 = ₹91.26", bullets: ["Cash = T+0  |  Tom = T+1 Business Day", "Spot = T+2 Business Days (Standard)", "Forward = Any Settlement Beyond T+2"]),
        CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • MACRO & RBI", headline: "Macro Drivers & RBI Float", formulaOrKey: "What Moves INR & How Does RBI Intervene?", bullets: ["Inflation & RBI vs US Fed Rates", "CAD, Crude Oil & FPI Capital Flows", "India's Managed Float FX Regime"]),
        CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "REGULATORY RULE", headline: "INR Drivers & Managed Float", formulaOrKey: "RBI Curbs Volatility — Never Defends Fixed Peg", bullets: ["Higher Domestic Inflation Weakens INR", "Fed Hikes / High Crude Pressure INR", "RBI Intervenes via Forex Reserves Only"]),
    ]),
    ChapterPack(dir: "ch02", chNum: "02", chTitle: "FX FORWARDS & CURRENCY FUTURES", subtitle: "OTC vs ETCD • Covered Interest Rate Parity (IRP) • Basis Convergence", accentHex: 0x06B6D4, turns: [
        CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • OTC VS ETCD", headline: "OTC Forwards vs FX Futures", formulaOrKey: "Core Structural Differences for NISM I & XIII", bullets: ["Counterparty Credit Risk Exposure", "Standardization & Cash Settlement", "Role of Clearing Corp Novation"]),
        CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "STRUCTURAL MATRIX", headline: "OTC vs NSE/BSE CDS Futures", formulaOrKey: "ETCD = Standardized + Novation + Daily MTM", bullets: ["OTC: Customized, Credit Risk, Physical", "ETCD: Cash-Settled in INR on NSE/BSE", "Daily MTM Eliminates Default Risk"]),
        CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • IRP FORMULA", headline: "Covered Interest Rate Parity", formulaOrKey: "How Is Theoretical Fair USDINR Futures Priced?", bullets: ["Spot Rate + Domestic vs Foreign Rate", "Forward Premium vs Forward Discount", "High-Frequency NISM Exam Trap"]),
        CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "IRP Pricing & Exam Trap", formulaOrKey: "F = 84.00 × (1.07 / 1.05) = ₹85.60", bullets: ["Formula: S × (1 + r_INR·t) / (1 + r_USD·t)", "EXAM TRAP: Higher-Rate INR = Discount", "Lower-Rate USD Trades at Forward Premium"]),
        CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • CONVERGENCE", headline: "Basis Convergence & Arbitrage", formulaOrKey: "What Happens to (Futures − Spot) at Expiry?", bullets: ["Time-to-Maturity t Approaches Zero", "Convergence to FBIL Reference Rate", "Cash-and-Carry Carry Arbitrage"]),
        CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "ARBITRAGE MECHANIC", headline: "Basis → 0 at FBIL Expiry", formulaOrKey: "If F_Market > F_IRP → Buy Spot + Short Futures", bullets: ["Carry Evaporates as t → 0 on Expiry", "Futures Converge to FBIL Spot Rate", "Borrow INR + Buy USD + Short Futures"]),
    ]),
    ChapterPack(dir: "ch03", chNum: "03", chTitle: "ETCD CONTRACTS & FBIL SETTLEMENT", subtitle: "USD/EUR/GBP/JPY Lot Sizes • ₹0.0025 Tick Math • T-2 FBIL 12:30 PM Rate", accentHex: 0x6366F1, turns: [
        CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • PAIRS & LOTS", headline: "NSE/BSE CDS Pairs & Lot Sizes", formulaOrKey: "INR Pairs, Cross Pairs & Exact Contract Sizes", bullets: ["4 INR Pairs: USD, EUR, GBP, JPY", "3 Cross Pairs: EURUSD, GBPUSD, USDJPY", "Classic JPYINR Lot Size Exam Trap"]),
        CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "CONTRACT SPECS", headline: "Lot Sizes & JPYINR Trap", formulaOrKey: "USD/EUR/GBP = 1,000  |  JPYINR = 1,00,000 JPY", bullets: ["USDINR, EURINR, GBPINR: 1,000 Units", "EXAM TRAP: JPYINR Quoted per 100 Yen", "Cross Pairs: EURUSD, GBPUSD, USDJPY"]),
        CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • TICK P&L", headline: "Tick Size & Rupee P&L Math", formulaOrKey: "Minimum Tick ₹0.0025 → Exact P&L Formula", bullets: ["1 Tick = One-Fourth of a Paisa", "Rupee Value per Tick per Lot", "10-Lot USDINR Worked P&L Problem"]),
        CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "1 Tick = ₹2.50 per Lot", formulaOrKey: "Long 10 Lots (+₹0.25) = 0.25 × 1,000 × 10 = ₹2,500", bullets: ["Minimum Tick (All 4 INR Pairs): ₹0.0025", "1 Tick × 1,000 USD Lot = ₹2.50 / Lot", "84.5000 → 84.7500 on 10 Lots = +₹2,500"]),
        CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • EXPIRY", headline: "Expiry Cycle & FBIL Settlement", formulaOrKey: "When Do Contracts Expire & Which Rate Settles?", bullets: ["12 Serial Monthly Contracts Available", "Last Trading Day: T-2 Working Days", "FBIL 12:30 PM Official Reference Rate"]),
        CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SETTLEMENT RULE", headline: "T-2 12:30 PM FBIL Cash Settle", formulaOrKey: "Final Settlement = FBIL 12:30 PM Rate (INR Cash)", bullets: ["Up to 12 Serial Monthly Contracts", "Expires 2 Working Days Before Month-End", "Strictly INR Cash-Settled vs FBIL Rate"]),
    ]),
    ChapterPack(dir: "ch04", chNum: "04", chTitle: "CURRENCY OPTIONS & BLACK-76 GREEKS", subtitle: "European Cash-Settled • ₹0.25 Strikes • Put-Call Parity • Delta/Gamma/Vega", accentHex: 0xF59E0B, turns: [
        CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • OPTION SPECS", headline: "Option Style & Moneyness", formulaOrKey: "European vs American, Strikes & Breakeven", bullets: ["NSE/BSE CDS Option Exercise Style", "ITM / ATM / OTM Moneyness Rules", "Call vs Put Buyer Breakeven Points"]),
        CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "CONTRACT RULES", headline: "European INR Cash-Settled", formulaOrKey: "Call BE = K + Premium  |  Put BE = K − Premium", bullets: ["European-Style ONLY (Exercise at Expiry)", "Strike Interval = ₹0.25 on USDINR", "Call ITM: Spot > K  |  Put ITM: Spot < K"]),
        CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • BLACK-76", headline: "Black-76 & Put-Call Parity", formulaOrKey: "Why Black-76 / Garman-Kohlhagen for FX?", bullets: ["Foreign Interest Rate r_f = Yield", "Pricing Directly Off Futures Price F", "Synthetic Parity Arbitrage Rule"]),
        CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "PRICING FORMULA", headline: "Black-76 & Put-Call Parity", formulaOrKey: "Call − Put = PV(Futures − Strike)", bullets: ["Foreign Rate r_f Acts as Dividend Yield", "Black-76 Uses Futures Price F Directly", "Parity Breach → Instant Synthetic Arb"]),
        CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • GREEKS", headline: "High-Weightage FX Greeks", formulaOrKey: "Delta, Gamma, Vega & Theta for FX Desks", bullets: ["ATM Call & Put Delta Benchmarks", "Gamma Convexity Near Expiry", "Vega (IV) & Theta (Time Decay)"]),
        CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "GREEKS CHEAT SHEET", headline: "Mastering FX Option Greeks", formulaOrKey: "ATM Delta ≈ ±0.50  |  Vega (+) Buyers  |  Theta (−)", bullets: ["Delta: Premium Move per ₹1 FX Shift", "Gamma: Delta Convexity, Peaks ATM Expiry", "Vega: IV Sensitivity; Theta: Daily Decay"]),
    ]),
    ChapterPack(dir: "ch05", chNum: "05", chTitle: "FX HEDGING & ARBITRAGE STRATEGIES", subtitle: "Exporter Short Hedge • Importer Long Hedge • Zero-Cost Collar • Spreads", accentHex: 0x14B8A6, turns: [
        CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • CORPORATE HEDGE", headline: "Exporter vs Importer Hedging", formulaOrKey: "Hedging a USD 100,000 Receivable vs Payable", bullets: ["Which Direction Does an Exporter Fear?", "Which Direction Does an Importer Fear?", "Exact Lot Calculation (1,000 USD/Lot)"]),
        CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED HEDGE", headline: "Short for Exporter, Long Importer", formulaOrKey: "USD 100K ÷ 1,000 = 100 Lots USDINR Futures", bullets: ["Exporter Fears INR Rise (USDINR ↓) → SHORT", "Importer Fears INR Fall (USDINR ↑) → LONG", "Locks INR Realization / Caps INR Outflow"]),
        CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • OPTION HEDGES", headline: "Protective Options & Collar", formulaOrKey: "Downside Protection + Zero Upfront Premium", bullets: ["Protective Put for Exporters", "Protective Call for Importers", "Zero-Cost Collar Construction"]),
        CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "TREASURY STRATEGY", headline: "Zero-Cost Collar Structure", formulaOrKey: "Buy OTM Put (Floor) + Sell OTM Call (Cap)", bullets: ["Protective Put/Call Retains FX Upside", "Short OTM Call Finances Long OTM Put", "Locks Realization Inside Defined INR Band"]),
        CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • SPREADS & ARB", headline: "Calendar Spreads & FX Arb", formulaOrKey: "Trading Forward Carry & OTC-ETCD Spreads", bullets: ["Near-Month vs Far-Month Spread", "Reduced SPAN Spread Margin Benefit", "OTC Forward vs Exchange Futures Arb"]),
        CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "DESK EXECUTION", headline: "Calendar Spreads & Cash-Fut Arb", formulaOrKey: "Long Month 1 + Short Month 2 → Lower SPAN", bullets: ["Bets on Interest Carry / Premium Shift", "Far Lower Margin Than Outright Futures", "Simultaneous OTC vs ETCD Mispricing Arb"]),
    ]),
    ChapterPack(dir: "ch06", chNum: "06", chTitle: "CDS CLEARING, SPAN & MTM RULES", subtitle: "9 AM–5 PM IST Hours • NCL/ICCL Novation • SPAN + ELM • T+1 MTM & T+2 Final", accentHex: 0x38BDF8, turns: [
        CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • MARKET HOURS", headline: "CDS Hours & Order Matching", formulaOrKey: "Official NSE/BSE CDS Timings & Order Types", bullets: ["CDS Hours vs Equity F&O Hours Trap", "Anonymous Electronic Order Book", "Supported Order Conditions"]),
        CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "EXAM TRAP • TIMINGS", headline: "09:00 AM – 05:00 PM IST", formulaOrKey: "CDS = 9:00 AM – 5:00 PM  (NOT 9:15 – 3:30!)", bullets: ["Strict Price-Time Priority Matching", "Limit, Market, Stop-Loss, IOC & Spreads", "Expiry Contracts Close at 12:30 PM T-2"]),
        CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • MARGINS", headline: "Novation, SPAN & ELM Margins", formulaOrKey: "How Clearing Corporations Guarantee Settlement", bullets: ["NCL & ICCL Legal Counterparty Role", "SPAN 99% VaR + Extreme Loss Margin", "Option Buyers vs Option Sellers Margin"]),
        CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "RISK ARCHITECTURE", headline: "SPAN (99% VaR) + ELM Margin", formulaOrKey: "Option Buyer = Premium Only | Seller = SPAN+ELM", bullets: ["Novation Eliminates Counterparty Risk", "SPAN Covers 99% 1-Day VaR Stress Moves", "ELM Buffers Extreme Tail Volatility"]),
        CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • SETTLEMENT", headline: "Daily MTM & T+2 Final Cash", formulaOrKey: "Exact Daily & Expiry Cash Settlement Timelines", bullets: ["Daily MTM Closing Price Settlement", "T+1 Morning Cash Pay-in / Pay-out", "T+2 Final Expiry Settlement vs FBIL"]),
        CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SETTLEMENT TIMELINE", headline: "T+1 Daily MTM & T+2 Expiry", formulaOrKey: "100% INR Cash-Settled — Zero Physical Delivery", bullets: ["Daily Futures MTM Settled T+1 Morning", "Unexpired Positions Close 12:30 PM T-2", "Final Cash Settlement on T+2 vs FBIL"]),
    ]),
    ChapterPack(dir: "ch07", chNum: "07", chTitle: "RBI FEMA RULES & EXPOSURE LIMITS", subtitle: "RBI-SEBI Governance • Underlying FX Exposure • USD 100M Proof • 6% OI / $10M", accentHex: 0xF43F5E, turns: [
        CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • RBI FEMA", headline: "RBI-SEBI Oversight & FEMA Rule", formulaOrKey: "High-Weightage RBI ETCD Underlying Exposure Rule", bullets: ["RBI (FEMA 1999) vs SEBI (SCRA) Split", "Resident Participation in INR Pairs", "Contracted & Prospective Exposure Rule"]),
        CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "STATUTORY MANDATE", headline: "Mandatory Underlying Exposure", formulaOrKey: "RBI FEMA Directions: INR ETCD Requires FX Exposure", bullets: ["RBI: Eligibility & FEMA Participation", "SEBI: Exchanges, Clearing & Surveillance", "Residents Need Contracted/Prospective FX"]),
        CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • USD 100M CAP", headline: "Documentary Proof Threshold", formulaOrKey: "When Are Invoices / AD Bank Proof Required?", bullets: ["Self-Declaration Limit Across Exchanges", "Threshold Requiring AD Bank Appointment", "Acceptable Documentary Evidence"]),
        CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "COMPLIANCE LIMIT", headline: "USD 100M Proof Threshold", formulaOrKey: "≤ USD 100M = Self-Declaration | > $100M = Proof", bullets: ["≤ $100M Cumulative: Declaration Only", "> $100M: Appoint Authorized Dealer Bank", "Proof: Export/Import Invoices, ECB Loans"]),
        CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • POSITION CAPS", headline: "Client-Level Position Limits", formulaOrKey: "SEBI / Exchange Gross Open Interest Caps", bullets: ["USDINR Client Open Position Cap", "EURINR / GBPINR / JPYINR Caps", "Higher-Of vs Lower-Of Exam Trap"]),
        CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "EXAM TRAP • LIMITS", headline: "6% OI or USD 10M (HIGHER)", formulaOrKey: "USDINR: Max(6% OI, $10M) | Others: Max(6% OI, $5M)", bullets: ["USDINR: 6% Total OI or USD 10 Million", "EUR/GBP/JPY: 6% Total OI or USD 5M Eq.", "EXAM TRAP: Whichever Is HIGHER!"]),
    ]),
    ChapterPack(dir: "ch08", chNum: "08", chTitle: "FX ACCOUNTING, TAX & COMPLIANCE", subtitle: "Ind AS 109 • Sec 43(5) Non-Speculative • Zero STT • SCORES 2.0 & SMART ODR", accentHex: 0xA855F7, turns: [
        CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • ACCOUNTING", headline: "Margin & Ind AS 109 Accounting", formulaOrKey: "How Are Initial Margins & MTM Recorded?", bullets: ["Initial SPAN/ELM Margin Classification", "Daily MTM Margin Ledger Tracking", "Non-Hedge P&L vs Cash-Flow Hedge OCI"]),
        CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "ICAI / IND AS 109", headline: "Margins = Current Asset", formulaOrKey: "Initial Margin = Current Asset (NOT an Expense!)", bullets: ["Track Daily MTM in MTM Margin Account", "Ind AS 109: Fair Value at Balance Sheet", "Non-Hedge → P&L | Effective Hedge → OCI"]),
        CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • TAX & AUDIT", headline: "Sec 43(5) Tax & Audit Turnover", formulaOrKey: "ETCD Income Tax Classification & §44AB Math", bullets: ["Speculative vs Non-Speculative Income", "Does STT Apply to Currency Derivatives?", "Exact Tax Audit Turnover Calculation"]),
        CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "EXAM TRAP • TAX", headline: "Sec 43(5) + ZERO STT", formulaOrKey: "Turnover = ∑|Profit| + ∑|Loss|  (NEVER Notional!)", bullets: ["§43(5): Non-Speculative Business Income", "Loss Carry-Forward: Up to 8 Assessment Yrs", "EXAM TRAP: ZERO STT on Currency F&O!"]),
        CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • COMPLIANCE", headline: "SEBI Code & Grievance Portal", formulaOrKey: "Broker Duties & Investor Dispute Redressal", bullets: ["Mandatory Client Onboarding Documents", "Client Fund Segregation Mandate", "SCORES 2.0 & SMART ODR Escalation"]),
        CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "FIDUCIARY CODE", headline: "Segregation, SCORES & ODR", formulaOrKey: "KYC + RDD + FEMA Decl. + Strict Fund Segregation", bullets: ["Zero Assured Returns or Unlicensed Tips", "Client Funds Segregated from Prop Books", "Disputes: SEBI SCORES 2.0 & SMART ODR"]),
    ]),
]

var total = 0
for p in packs {
    let dirPath = "\(baseOut)/\(p.dir)"
    try! FileManager.default.createDirectory(atPath: dirPath, withIntermediateDirectories: true)
    renderIntro(pack: p, outPath: "\(dirPath)/intro_card.png")
    renderOutro(pack: p, outPath: "\(dirPath)/outro_card.png")
    total += 2
    for t in p.turns {
        renderTurnCard(pack: p, turn: t, outPath: "\(dirPath)/\(t.file)")
        total += 1
    }
}
print("Generated \(total) broadcast 1920x1080 Phase B1 overlay PNGs in \(baseOut)")
