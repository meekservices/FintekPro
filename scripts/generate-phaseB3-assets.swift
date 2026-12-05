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
    let stem: String
    let chNum: String
    let weightLabel: String
    let chTitle: String
    let thumbLine1: String
    let thumbLine2: String
    let thumbSub: String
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

func makeBitmap(w: Int, h: Int, _ draw: () -> Void, outPath: String) {
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
    )!
    NSGraphicsContext.saveGraphicsState()
    let ctx = NSGraphicsContext(bitmapImageRep: rep)!
    ctx.imageInterpolation = .high
    NSGraphicsContext.current = ctx
    NSColor.clear.setFill()
    NSRect(x: 0, y: 0, width: w, height: h).fill()
    draw()
    NSGraphicsContext.restoreGraphicsState()
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: outPath))
}

func renderThumbnail(pack: ChapterPack, outPath: String) {
    makeBitmap(w: 1280, h: 720, {
        let accent = hex(pack.accentHex)
        let bgGrad = NSGradient(starting: hex(0x060D24), ending: hex(0x11183D))!
        bgGrad.draw(in: NSRect(x: 0, y: 0, width: 1280, height: 720), angle: -28)

        accent.withAlphaComponent(0.15).setFill()
        NSBezierPath(ovalIn: NSRect(x: 820, y: 180, width: 580, height: 580)).fill()
        hex(0xFFFFFF, alpha: 0.04).setStroke()
        for gx in stride(from: 60, to: 1280, by: 80) {
            let l = NSBezierPath(); l.move(to: NSPoint(x: gx, y: 0)); l.line(to: NSPoint(x: gx, y: 720)); l.lineWidth = 1; l.stroke()
        }

        roundRect(NSRect(x: 0, y: 0, width: 18, height: 720), radius: 0, fill: accent)

        // Top-left Brand Pill
        roundRect(NSRect(x: 56, y: 612, width: 296, height: 54), radius: 14, fill: hex(0x132863), stroke: accent.withAlphaComponent(0.75), lw: 2.2)
        roundRect(NSRect(x: 76, y: 631, width: 16, height: 16), radius: 8, fill: hex(0x10B981))
        drawStr("FINTEKPRO", at: NSPoint(x: 106, y: 624), font: .systemFont(ofSize: 24, weight: .black), color: .white)
        drawStr("ACADEMY", at: NSPoint(x: 248, y: 627), font: .systemFont(ofSize: 18, weight: .bold), color: hex(0x10B981))

        // Top-right Series Badge
        roundRect(NSRect(x: 824, y: 612, width: 400, height: 54), radius: 14, fill: hex(0xF59E0B, alpha: 0.16), stroke: hex(0xF59E0B, alpha: 0.85), lw: 2.2)
        drawStr("NISM SERIES X-B • RIA LEVEL 2", at: NSPoint(x: 854, y: 626), font: .systemFont(ofSize: 22, weight: .black), color: hex(0xFCD34D))

        // Unit + Weightage Pill (dynamically sized)
        let pillText = "UNIT \(pack.chNum)  •  \(pack.weightLabel)  •  2026"
        let pillFont = NSFont.systemFont(ofSize: 25, weight: .black)
        let pillW = measure(pillText, font: pillFont).width + 56
        roundRect(NSRect(x: 56, y: 516, width: pillW, height: 58), radius: 14, fill: accent)
        drawStr(pillText, at: NSPoint(x: 84, y: 530), font: pillFont, color: hex(0x061028))

        // Giant Bold 2-Line Headline
        let f1 = fit(pack.thumbLine1, maxW: 1160, maxS: 86, minS: 56, weight: .black)
        drawStr(pack.thumbLine1, at: NSPoint(x: 56, y: 382), font: f1, color: .white)
        let f2 = fit(pack.thumbLine2, maxW: 1160, maxS: 82, minS: 52, weight: .black)
        drawStr(pack.thumbLine2, at: NSPoint(x: 56, y: 274), font: f2, color: accent)

        // Sub-headline
        let sf = fit(pack.thumbSub, maxW: 1160, maxS: 30, minS: 22, weight: .bold)
        drawStr(pack.thumbSub, at: NSPoint(x: 56, y: 204), font: sf, color: hex(0xCBD5E1))

        // Bottom Trust Strip (left-anchored to keep bottom-right duration zone clear)
        roundRect(NSRect(x: 56, y: 54, width: 910, height: 84), radius: 18, fill: hex(0x091638, alpha: 0.94), stroke: hex(0xFFFFFF, alpha: 0.18), lw: 2)
        drawStr("BUDGET 2026 & SEBI 2026 ALIGNED  •  2-MARK CASELET READY  •  2-MIN", at: NSPoint(x: 84, y: 84), font: .systemFont(ofSize: 22, weight: .heavy), color: hex(0xE2E8F0))
    }, outPath: outPath)
}

func renderIntro(pack: ChapterPack, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)
        roundRect(NSRect(x: 160, y: 210, width: 1600, height: 660), radius: 34, fill: hex(0x07102B, alpha: 0.93), stroke: accent.withAlphaComponent(0.85), lw: 4)
        roundRect(NSRect(x: 160, y: 834, width: 1600, height: 36), radius: 16, fill: accent)

        roundRect(NSRect(x: 230, y: 718, width: 390, height: 62), radius: 14, fill: hex(0x132863), stroke: hex(0x10B981, alpha: 0.7), lw: 2.5)
        roundRect(NSRect(x: 256, y: 740, width: 18, height: 18), radius: 9, fill: hex(0x10B981))
        drawStr("FINTEKPRO", at: NSPoint(x: 290, y: 731), font: .systemFont(ofSize: 30, weight: .black), color: .white)
        drawStr("ACADEMY", at: NSPoint(x: 478, y: 734), font: .systemFont(ofSize: 24, weight: .bold), color: hex(0x10B981))

        let sText = "NISM SERIES X-B  •  INVESTMENT ADVISER (LEVEL 2)"
        let sFont = NSFont.systemFont(ofSize: 26, weight: .heavy)
        let sW = measure(sText, font: sFont).width
        roundRect(NSRect(x: 648, y: 718, width: sW + 56, height: 62), radius: 14, fill: hex(0xF59E0B, alpha: 0.16), stroke: hex(0xF59E0B, alpha: 0.8), lw: 2.5)
        drawStr(sText, at: NSPoint(x: 676, y: 733), font: sFont, color: hex(0xFCD34D))

        let cFont = NSFont.systemFont(ofSize: 32, weight: .black)
        let cText = "UNIT \(pack.chNum) (\(pack.weightLabel))  •  INSTITUTIONAL Q&A"
        let cW = measure(cText, font: cFont).width
        roundRect(NSRect(x: 230, y: 604, width: cW + 56, height: 66), radius: 16, fill: accent)
        drawStr(cText, at: NSPoint(x: 258, y: 618), font: cFont, color: hex(0x061028))

        let tFont = fit(pack.chTitle, maxW: 1440, maxS: 74, minS: 46, weight: .black)
        drawStr(pack.chTitle, at: NSPoint(x: 230, y: 472), font: tFont, color: .white)

        let subFont = fit(pack.subtitle, maxW: 1440, maxS: 34, minS: 24, weight: .semibold)
        drawStr(pack.subtitle, at: NSPoint(x: 230, y: 392), font: subFont, color: hex(0xCBD5E1))

        roundRect(NSRect(x: 230, y: 274, width: 1460, height: 74), radius: 16, fill: hex(0x0F2256), stroke: hex(0xFFFFFF, alpha: 0.18), lw: 2)
        drawStr("Aligned with SEBI 2026 Circulars  •  Finance Act 2025 (§87A/§50AA)  •  Union Budget 2026  |  partner.fintekpro.com", at: NSPoint(x: 260, y: 296), font: .systemFont(ofSize: 23, weight: .bold), color: hex(0x94A3B8))
    }, outPath: outPath)
}

func renderOutro(pack: ChapterPack, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)
        roundRect(NSRect(x: 210, y: 220, width: 1500, height: 640), radius: 34, fill: hex(0x07102B, alpha: 0.94), stroke: hex(0x10B981, alpha: 0.85), lw: 4)
        roundRect(NSRect(x: 210, y: 824, width: 1500, height: 36), radius: 16, fill: hex(0x10B981))

        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 290, y: 716), font: .systemFont(ofSize: 34, weight: .black), color: hex(0x10B981))
        drawStr("Master NISM Series X-B (RIA Level 2)", at: NSPoint(x: 290, y: 610), font: .systemFont(ofSize: 64, weight: .black), color: .white)
        drawStr("2-Mark Caselets, Worked Numerics & SEBI RIA Readiness LMS", at: NSPoint(x: 290, y: 534), font: .systemFont(ofSize: 32, weight: .semibold), color: hex(0xCBD5E1))

        roundRect(NSRect(x: 290, y: 400, width: 640, height: 90), radius: 20, fill: accent)
        drawStr("partner.fintekpro.com", at: NSPoint(x: 346, y: 424), font: .systemFont(ofSize: 42, weight: .black), color: hex(0x061028))

        roundRect(NSRect(x: 960, y: 400, width: 670, height: 90), radius: 20, fill: hex(0x132863), stroke: hex(0xFFFFFF, alpha: 0.25), lw: 2.5)
        drawStr("Subscribe: @fintekpro  •  Unit \(pack.chNum) Complete", at: NSPoint(x: 996, y: 429), font: .systemFont(ofSize: 30, weight: .bold), color: .white)

        drawStr("Disclaimer: Educational material only. Securities & tax planning decisions carry market risk. Verify latest SEBI/CBDT circulars.", at: NSPoint(x: 290, y: 274), font: .systemFont(ofSize: 22, weight: .medium), color: hex(0x94A3B8))
    }, outPath: outPath)
}

func renderTurnCard(pack: ChapterPack, turn: CardTurn, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)
        let cardOnLeft = (turn.file == "card_t02.png" || turn.file == "card_t06.png")

        let hdrText = "NISM SERIES X-B (IA L2)  •  UNIT \(pack.chNum): \(pack.chTitle)"
        let hdrFont = NSFont.systemFont(ofSize: 20, weight: .bold)
        let hdrW = min(measure(hdrText, font: hdrFont).width + 52, 1200)
        roundRect(NSRect(x: 42, y: 1002, width: hdrW, height: 48), radius: 24, fill: hex(0x07102B, alpha: 0.88), stroke: accent.withAlphaComponent(0.55), lw: 1.8)
        drawStr(hdrText, at: NSPoint(x: 68, y: 1014), font: hdrFont, color: hex(0xE2E8F0))

        roundRect(NSRect(x: 1588, y: 1002, width: 290, height: 48), radius: 24, fill: hex(0xFFFFFF, alpha: 0.96), stroke: hex(0xCBD5E1, alpha: 0.6), lw: 1.5)
        roundRect(NSRect(x: 1612, y: 1018, width: 16, height: 16), radius: 8, fill: hex(0x10B981))
        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 1640, y: 1014), font: .systemFont(ofSize: 20, weight: .black), color: hex(0x07102B))

        let cardX: CGFloat = cardOnLeft ? 60 : 1020
        let innerX: CGFloat = cardX + 40
        let card = NSRect(x: cardX, y: 190, width: 840, height: 730)
        roundRect(card, radius: 28, fill: hex(0x07102B, alpha: 0.91), stroke: accent.withAlphaComponent(0.85), lw: 3.5)

        let pillFill = turn.isQuestion ? hex(0xF59E0B) : accent
        let tagText = "\(turn.speaker)  •  \(turn.tag)"
        let tagFont = NSFont.systemFont(ofSize: 25, weight: .black)
        let tagW = min(measure(tagText, font: tagFont).width + 48, 770)
        roundRect(NSRect(x: innerX, y: 824, width: tagW, height: 56), radius: 14, fill: pillFill)
        drawStr(tagText, at: NSPoint(x: innerX + 24, y: 836), font: tagFont, color: hex(0x061028))

        let hFont = fit(turn.headline, maxW: 760, maxS: 44, minS: 30, weight: .black)
        drawStr(turn.headline, at: NSPoint(x: innerX, y: 736), font: hFont, color: .white)

        roundRect(NSRect(x: innerX, y: 604, width: 760, height: 102), radius: 18, fill: accent.withAlphaComponent(0.16), stroke: accent.withAlphaComponent(0.75), lw: 2.5)
        let fFont = fit(turn.formulaOrKey, maxW: 710, maxS: 30, minS: 21, weight: .heavy)
        let fh = measure(turn.formulaOrKey, font: fFont).height
        drawStr(turn.formulaOrKey, at: NSPoint(x: innerX + 26, y: 604 + (102 - fh) / 2.0), font: fFont, color: hex(0xFCD34D))

        var yPos: CGFloat = 480
        for b in turn.bullets {
            roundRect(NSRect(x: innerX, y: yPos, width: 760, height: 96), radius: 16, fill: hex(0x132863, alpha: 0.92), stroke: hex(0xFFFFFF, alpha: 0.14), lw: 2)
            roundRect(NSRect(x: innerX + 26, y: yPos + 38, width: 18, height: 18), radius: 9, fill: accent)
            let bf = fit(b, maxW: 690, maxS: 29, minS: 21, weight: .bold)
            let bh = measure(b, font: bf).height
            drawStr(b, at: NSPoint(x: innerX + 60, y: yPos + (96 - bh) / 2.0), font: bf, color: .white)
            yPos -= 116
        }

        let badgeX: CGFloat = cardOnLeft ? 1446 : 64
        roundRect(NSRect(x: badgeX, y: 190, width: 410, height: 82), radius: 16, fill: hex(0x07102B, alpha: 0.88), stroke: accent.withAlphaComponent(0.7), lw: 2.5)
        roundRect(NSRect(x: badgeX, y: 190, width: 12, height: 82), radius: 6, fill: accent)
        drawStr(turn.isQuestion ? "MEERA • HOST" : "ARJUN • NISM FACULTY", at: NSPoint(x: badgeX + 32, y: 234), font: .systemFont(ofSize: 22, weight: .black), color: accent)
        drawStr("NISM Series X-B  |  Unit \(pack.chNum)", at: NSPoint(x: badgeX + 32, y: 204), font: .systemFont(ofSize: 19, weight: .semibold), color: hex(0xCBD5E1))

        drawStr("© FINTEKPRO.COM • EDUCATIONAL ONLY", at: NSPoint(x: 1528, y: 24), font: .systemFont(ofSize: 16, weight: .bold), color: hex(0xE2E8F0, alpha: 0.62))
    }, outPath: outPath)
}

let baseCards = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/phaseB3-cards"
let baseThumbs = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/thumbnails"

let packs: [ChapterPack] = [
    ChapterPack(
        dir: "ch01", stem: "NISM_XB_Ch01_Securities_Markets_Indices_Performance_16x9_v01", chNum: "01", weightLabel: "20% WEIGHT",
        chTitle: "SECURITIES MARKETS & PERFORMANCE",
        thumbLine1: "SECURITIES MARKETS", thumbLine2: "& ALPHA ATTRIBUTION",
        thumbSub: "IPO Book Building (50/15/35) • Circuit Breakers • Sharpe, Treynor & Jensen's α",
        subtitle: "SEBI ICDR Book Building • Green Shoe (15%/30d) • Circuit Breakers • Sharpe/Treynor/Alpha",
        accentHex: 0x10B981,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 20% WEIGHTAGE", headline: "IPO Mechanics & SEBI ICDR", formulaOrKey: "Book Building Quotas + Green Shoe Option", bullets: ["Reg 6(1) Profitable vs Reg 6(2) Route", "QIB, NII & Retail Allocation Slabs", "Post-Listing Price Stabilization Rules"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "PRIMARY MARKETS", headline: "ICDR Quotas & Green Shoe", formulaOrKey: "Reg 6(1): QIB ≥50% | NII ≥15% | RII ≥35%", bullets: ["Reg 6(2): QIB ≥75% | NII ≤15% | RII ≤10%", "Green Shoe: Max 15% Over-Allotment", "Stabilization Window: Max 30 Calendar Days"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • MARKET INFRA", headline: "Indices & Circuit Breakers", formulaOrKey: "Free-Float Weighting & 10% / 15% / 20% Halts", bullets: ["Why Promoter Shares Are Excluded", "Nifty 50 & BSE Sensex Trigger Rules", "Time-of-Day Trading Halt Windows"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "CIRCUIT MATRIX", headline: "Market-Wide Circuit Breakers", formulaOrKey: "10% → 45m (<1 PM)  |  15% → 1h45m  |  20% → Day", bullets: ["Free-Float Mcap = True Tradeable Liquidity", "10% Move (1–2:30 PM): 15-Min Market Halt", "15% Move (≥2 PM) or 20% Anytime: Day Close"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • 2-MARK NUMERIC", headline: "Sharpe, Treynor & Jensen's α", formulaOrKey: "Rp=16% | Rf=6% | Rm=13% | β=1.2 | σ=15%", bullets: ["Total Risk (σ) vs Systematic Risk (β)", "CAPM Expected Return Benchmark", "Active Manager Outperformance (α)"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "Jensen's Alpha = +1.60%", formulaOrKey: "E(R) = 6 + 1.2×(13−6) = 14.4%  →  α = +1.60%", bullets: ["Sharpe = (16 − 6) / 15 = 0.67 (Total Risk)", "Treynor = (16 − 6) / 1.2 = 8.33% (Beta)", "Info Ratio = Active Return / Tracking Error"]),
        ]
    ),
    ChapterPack(
        dir: "ch02", stem: "NISM_XB_Ch02_Operations_DDPI_NRI_LRS_TCS_2026_16x9_v01", chNum: "02", weightLabel: "12% WEIGHT",
        chTitle: "OPERATIONS, DDPI, NRI & LRS TCS",
        thumbLine1: "DDPI, NRI & BUDGET", thumbLine2: "2026 LRS TCS (2% / 20%)",
        thumbSub: "T+1 Settlement • SEBI May 2026 (3 Nominees) • NRE/NRO/FCNR(B) • ₹10L LRS",
        subtitle: "T+1 Clearing • DDPI vs PoA • SEBI 2026 Nomination • FEMA NRI • Budget 2026 LRS TCS",
        accentHex: 0x06B6D4,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • DEMAT OPS", headline: "DDPI & SEBI 2026 Nomination", formulaOrKey: "T+1 Settlement + May 29, 2026 Circular Update", bullets: ["Replacing Broad PoA With 4-Purpose DDPI", "ASBA / UPI IPO Fund Blocking", "Latest Demat & MF Nominee Limit"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SEBI 2026 RULE", headline: "DDPI & 3-Nominee Cap (Sept '26)", formulaOrKey: "May 29, 2026 Circular: Max 3 Nominees (Not 10!)", bullets: ["T+1 Rolling Settlement via NSE Clearing/ICCL", "DDPI: Strictly 4 Scoped Actions (Pay-in/Pledge)", "Single Holder: Mandatory Nominee or Opt-Out"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • FEMA RULES", headline: "NRE vs NRO vs FCNR(B)", formulaOrKey: "Repatriation Caps, TDS & Currency Risk", bullets: ["Foreign Earnings vs Indian-Sourced Income", "Section 10(4) Tax Exemption vs Sec 195 TDS", "USD 1 Million Annual Repatriation Limit"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "NRI MATRIX", headline: "FEMA NRI Account Rules", formulaOrKey: "NRE: Tax-Free & Repatriable | NRO: 30% TDS + $1M Cap", bullets: ["NRE: INR Account, Free Repatriation, §10(4)", "NRO: Rent/Dividends, 30%+Cess TDS u/s 195", "FCNR(B): Foreign-Currency FD (1–5 Yrs), Tax-Free"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • BUDGET 2026", headline: "2026 LRS TCS Rate Matrix", formulaOrKey: "Effective April 1, 2026 — ₹10L Threshold", bullets: ["Section 80E Education Loan Remittances", "Self-Funded Education & Medical Cut to 2%", "Overseas Tour Packages vs Equity Investments"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "BUDGET 2026 UPDATE", headline: "LRS TCS Slabs (Eff. Apr 2026)", formulaOrKey: "₹10L Limit: 0% (§80E) | 2% (Edu/Med/Tour) | 20% (Other)", bullets: ["Edu/Medical >₹10L: Cut From 5% → 2% TCS", "Overseas Tour Packages: Flat 2% From ₹1", "Overseas Equity/Property >₹10L: 20% (ITR Credit)"]),
        ]
    ),
    ChapterPack(
        dir: "ch03", stem: "NISM_XB_Ch03_Tax_Planning_87A_12L_50AA_SGB_2026_16x9_v01", chNum: "03", weightLabel: "8% WEIGHT",
        chTitle: "PERSONAL TAX PLANNING (2025–26)",
        thumbLine1: "₹12L §87A TRAP,", thumbLine2: "§50AA & SGB 2026 TAX",
        thumbSub: "Special-Rate Gains Excluded • Gold ETFs 12.5% LTCG • SGB Secondary 12.5% Rule",
        subtitle: "§115BAC ₹12L/₹12.75L Rebate • §111A/§112A • §50AA >65% Debt • Budget 2026 SGB • Clubbing",
        accentHex: 0xF59E0B,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • EXAM KILLER", headline: "New Regime §87A ₹12L Trap", formulaOrKey: "Why Zero-Tax Clients Still Pay 20% STCG!", bullets: ["₹60,000 Rebate → ₹12L (₹12.75L Salaried)", "Special-Rate Income Exclusion (§111A/§112A)", "Marginal Relief Above ₹12L Normal Income"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "FINANCE ACT 2025", headline: "§87A Excludes Special-Rate Gains", formulaOrKey: "Normal Income ≤₹12L = ₹0  |  STCG/LTCG = FULL TAX!", bullets: ["Salaried: ₹12L + ₹75K Std Deduction = ₹12.75L", "§87A Cannot Offset §111A (20%) or §112A (12.5%)", "₹6L Salary + ₹1L STCG → Still Pays ₹20K + Cess!"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • §50AA SHIFT", headline: "Equity, Debt & Gold ETF Taxes", formulaOrKey: "Eff. Apr 2025: §50AA Narrowed to >65% Debt", bullets: ["Equity STCG 20% vs LTCG 12.5% (>₹1.25L)", "Debt MFs (>65% Debt/MM): Always Slab Rate", "Gold ETFs & Intl FoFs Restored to 12.5% LTCG!"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "2025–26 TAX MATRIX", headline: "Capital Gains & §50AA Carve-Out", formulaOrKey: "Gold ETF >12m = 12.5%  |  Gold/Intl FoF >24m = 12.5%", bullets: ["Listed Equity/MF: 20% STCG | 12.5% LTCG (>₹1.25L)", "§50AA (>65% Debt/Money Market): Slab Always", "No Indexation on Financial Assets Post Jul 2024"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • BUDGET 2026", headline: "SGB 2026 Rule, Clubbing & Losses", formulaOrKey: "SGB Secondary-Market Exemption Closed Apr 2026!", bullets: ["Primary RBI Subscribers vs Secondary Buyers", "Section 64 Minor Child Income Clubbing", "STCL vs LTCL Set-Off & 8-Year Carry Forward"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "STATUTORY RULES", headline: "SGB 2026 & Capital Loss Rules", formulaOrKey: "Secondary SGB = 12.5% LTCG | LTCL → LTCG Only (8 Yrs)", bullets: ["SGB Tax-Free Maturity: ONLY Primary Subscribers", "Sec 64(1A): Minor Income → Higher-Earning Parent", "STCL Offsets STCG+LTCG; Timely §139(1) ITR Needed"]),
        ]
    ),
    ChapterPack(
        dir: "ch04", stem: "NISM_XB_Ch04_Comprehensive_Financial_Estate_Trusts_16x9_v01", chNum: "04", weightLabel: "14% WEIGHT",
        chTitle: "ESTATE PLANNING, WILLS & TRUSTS",
        thumbLine1: "WILL vs NOMINATION", thumbLine2: "& FAMILY TRUST TAX",
        thumbSub: "Nominee = Trustee Not Owner • §63 Execution & Probate • Revocable vs Discretionary",
        subtitle: "Nomination Law • §63 Unprivileged Will • Probate (Mumbai/Kolkata/Chennai) • Private Trusts",
        accentHex: 0x8B5CF6,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • ESTATE TRAP", headline: "Nomination vs Beneficial Will", formulaOrKey: "Does a Demat/MF Nominee Inherit the Asset?", bullets: ["Custodian/Trustee vs Ultimate Beneficial Owner", "Testamentary (Will) vs Intestate Succession", "Hindu Succession Act Class I Heirs"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SETTLED LAW", headline: "Nominee = Trustee, NOT Owner!", formulaOrKey: "Nominee Gives AMC/DP Valid Discharge Only", bullets: ["Ownership Strictly Follows Valid Will or Law", "Intestate: Hindu Succession Act 1956 Class I", "Without a Will, Nominee Must Hand to Legal Heirs"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • SUCCESSION ACT", headline: "Valid Will (§63) & Probate", formulaOrKey: "Witness Rules, Codicil & Mandatory Probate Cities", bullets: ["Testator Signature + 2 Attesting Witnesses", "Optional Registration & Codicil Amendments", "Probate vs Letter of Administration"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WILL EXECUTION", headline: "§63 Formalities & Probate Rule", formulaOrKey: "2 Non-Beneficiary Witnesses | Probate: BOM/CCU/MAA", bullets: ["Sound-Mind Adult Signature + 2 Witnesses (§63)", "Codicil Modifies Existing Will; Registration Optional", "Intestate Estate Needs Letter of Administration"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • PRIVATE TRUSTS", headline: "Family Trusts & Trust Taxation", formulaOrKey: "Indian Trusts Act 1882: Settlor → Trustee → Beneficiary", bullets: ["Creditor Ring-Fencing & Special-Needs Care", "Revocable Trust Clubbing (§61–63)", "Specific vs Discretionary Trust Tax Rates"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "TRUST TAX MATRIX", headline: "Revocable vs Discretionary Trusts", formulaOrKey: "Revocable → Settlor (§61) | Discretionary → MMR (§164)", bullets: ["Irrevocable Trust Protects From Business Risk", "Specific Trust (Fixed Shares): Beneficiary Slabs", "Discretionary Trust (Indeterminate): Max Marginal Rate"]),
        ]
    ),
    ChapterPack(
        dir: "ch05", stem: "NISM_XB_Ch05_Product_Analysis_MPT_CAPM_Rebalancing_16x9_v01", chNum: "05", weightLabel: "20% WEIGHT",
        chTitle: "MPT, CAPM & PORTFOLIO REBALANCING",
        thumbLine1: "MPT, CAPM & CPPI", thumbLine2: "REBALANCING MATH",
        thumbSub: "CML vs SML • Constant-Mix vs Buy-Hold vs CPPI • ₹100L Worked Numeric • Bond Ladder",
        subtitle: "Markowitz Efficient Frontier • CML vs SML • Constant-Mix vs CPPI • Bullet/Ladder/Barbell",
        accentHex: 0x3B82F6,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 20% WEIGHTAGE", headline: "MPT, Efficient Frontier & CAPM", formulaOrKey: "Correlation ρ < +1 + CML (σ) vs SML (β)", bullets: ["Diversification Risk Reduction Principle", "Capital Market Line vs Security Market Line", "Identifying Undervalued Positive-Alpha Stocks"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "PORTFOLIO THEORY", headline: "CML vs SML & CAPM Pricing", formulaOrKey: "E(R) = Rf + β × (Rm − Rf)  |  Above SML = Undervalued", bullets: ["Any ρ < +1 Cuts Portfolio σ Without Cutting Return", "CML Uses Total Risk (σ); SML Uses Beta (β)", "Stocks Above SML Deliver Positive Alpha (+α)"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • REBALANCING", headline: "Buy-Hold vs Constant-Mix vs CPPI", formulaOrKey: "Payoff Shapes in Trending vs Choppy Markets", bullets: ["Strategic IPS Weights vs Tactical Tilts", "Concave Constant-Mix vs Convex CPPI", "Which Strategy Wins in Sideways Volatility?"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "STRATEGY PAYOFFS", headline: "Rebalancing Regime Playbook", formulaOrKey: "CPPI: Equity = m × (Portfolio Value − Floor)", bullets: ["Buy-and-Hold (Linear): Best in Strong Bull Trends", "Constant-Mix (Concave): Wins in Choppy Markets!", "CPPI (Convex): Protects Downside Capital Floor"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • WORKED CPPI", headline: "CPPI Numeric & Bond Strategies", formulaOrKey: "₹100L Portfolio | ₹80L Floor | m = 3 → ?", bullets: ["Computing Initial Cushion & Equity Allocation", "Dynamic Re-Sizing After a 10% Equity Drop", "Bullet vs Ladder vs Barbell Fixed Income"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "CPPI = ₹60L Eq → Drops to ₹42L", formulaOrKey: "Cushion ₹20L × 3 = ₹60L Eq | −10% → ₹14L×3 = ₹42L", bullets: ["Initial: ₹60L Equity + ₹40L Debt (Floor ₹80L)", "Bullet = Single Goal; Ladder = Liquidity/Yield", "Barbell = Short + Long Maturity High Convexity"]),
        ]
    ),
    ChapterPack(
        dir: "ch07", stem: "NISM_XB_Ch07_RIA_Case_Studies_2Mark_Caselets_16x9_v01", chNum: "07", weightLabel: "64 MARKS",
        chTitle: "2-MARK CASELET MASTERCLASS",
        thumbLine1: "64-MARK X-B CASELET", thumbLine2: "SOLVER MASTERCLASS",
        thumbSub: "Goal SIP Sizing (₹28,930/mo) • Pre-2024 Property 12.5% vs 20% • −0.47% FD Trap",
        subtitle: "8 Caselets × 4 × 2 Marks = 64% of Exam • Education SIP • CII 376 Property Choice • Post-Tax Real Return",
        accentHex: 0xEF4444,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "CASELET 1 • 64 MARKS", headline: "Multi-Goal Education SIP Sizing", formulaOrKey: "₹25L MBA Today | 8 Yrs | 8% Inflation | 12% SIP", bullets: ["64/100 Marks = 8 Caselets (−0.50 Neg Mark!)", "Step 1: Inflate Present Cost to Future Value", "Step 2: Monthly Compounding SIP Required"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SOLVED CASELET 1", headline: "Target ₹46.27L → ₹28,930/Mo SIP", formulaOrKey: "25×(1.08)^8 = ₹46.27L  |  FV Factor(1%,96m) = 159.93", bullets: ["Always Run 2 Steps: Inflate First, SIP Second", "12% p.a. = 1%/mo × 96 Months → Factor 159.93", "Required Monthly SIP: ₹46.27L / 159.93 = ₹28,930"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "CASELET 2 • PROPERTY", headline: "12.5% vs 20% Indexation Choice", formulaOrKey: "Bought FY15-16 (CII 254) ₹50L → Sold FY25-26 (376) ₹1.1Cr", bullets: ["Grandfathered Pre-Jul 23, 2024 Property Rule", "Available to Resident Individuals & HUFs Only", "Which Regime Saves More Capital Gains Tax?"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SOLVED CASELET 2", headline: "20% Indexation Saves ₹30,300!", formulaOrKey: "No Index: ₹7.50L Tax  vs  Indexed (₹74.02L): ₹7.20L", bullets: ["12.5% Flat: (₹110L − ₹50L) × 12.5% = ₹7.50L", "Indexed: 50 × (376/254) = ₹74.02L → ₹35.98L×20%", "Resident Picks LOWER Tax = ₹7.20L (§112 Proviso)"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "CASELET 3 • REAL RETURN", headline: "Corporate FD Post-Tax Trap", formulaOrKey: "8% FD | 30% Slab (+4% Cess = 31.2%) | 6% CPI", bullets: ["Why 8% − 6% = +2% Is Dangerously Wrong", "Apply Effective Tax Rate Including 4% Cess", "Exact Fisher Equation on Post-Tax Nominal"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SOLVED CASELET 3", headline: "Real Return = −0.47% (Negative!)", formulaOrKey: "Post-Tax = 8%×(1−0.312) = 5.504% → (1.05504/1.06)−1", bullets: ["Effective Tax = 30% × 1.04 = 31.2% → 5.504% Net", "Exact Fisher Real Return = −0.47% Per Year!", "Free 30-Caselet X-B Practice: partner.fintekpro.com"]),
        ]
    ),
]

let fm = FileManager.default
try! fm.createDirectory(atPath: baseThumbs, withIntermediateDirectories: true)

for p in packs {
    let dirPath = "\(baseCards)/\(p.dir)"
    try! fm.createDirectory(atPath: dirPath, withIntermediateDirectories: true)
    renderThumbnail(pack: p, outPath: "\(baseThumbs)/\(p.stem).png")
    renderIntro(pack: p, outPath: "\(dirPath)/intro_card.png")
    renderOutro(pack: p, outPath: "\(dirPath)/outro_card.png")
    for t in p.turns {
        renderTurnCard(pack: p, turn: t, outPath: "\(dirPath)/\(t.file)")
    }
    print("OK \(p.dir): 1 thumb + 8 cards -> \(p.stem)")
}
print("ALL_B3_ASSETS_OK: \(packs.count) thumbs + \(packs.count * 8) cards")
