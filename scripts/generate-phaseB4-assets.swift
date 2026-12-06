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
    let seriesBadge: String
    let seriesShort: String
    let seriesTitle: String
    let chNum: String
    let weightLabel: String
    let chTitle: String
    let thumbLine1: String
    let thumbLine2: String
    let thumbSub: String
    let subtitle: String
    let trustStrip: String
    let introFooter: String
    let outroSub: String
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

        // Top-right Series Badge (dynamically sized & right-aligned)
        let bFont = NSFont.systemFont(ofSize: 21, weight: .black)
        let bW = measure(pack.seriesBadge, font: bFont).width + 52
        roundRect(NSRect(x: 1224 - bW, y: 612, width: bW, height: 54), radius: 14, fill: hex(0xF59E0B, alpha: 0.16), stroke: hex(0xF59E0B, alpha: 0.85), lw: 2.2)
        drawStr(pack.seriesBadge, at: NSPoint(x: 1224 - bW + 26, y: 626), font: bFont, color: hex(0xFCD34D))

        // Chapter + Weightage Pill
        let pillText = "CH \(pack.chNum)  •  \(pack.weightLabel)  •  2026"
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
        roundRect(NSRect(x: 56, y: 54, width: 920, height: 84), radius: 18, fill: hex(0x091638, alpha: 0.94), stroke: hex(0xFFFFFF, alpha: 0.18), lw: 2)
        let tf = fit(pack.trustStrip, maxW: 868, maxS: 22, minS: 17, weight: .heavy)
        drawStr(pack.trustStrip, at: NSPoint(x: 84, y: 84), font: tf, color: hex(0xE2E8F0))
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

        let sFont = fit(pack.seriesTitle, maxW: 960, maxS: 26, minS: 20, weight: .heavy)
        let sW = measure(pack.seriesTitle, font: sFont).width
        roundRect(NSRect(x: 648, y: 718, width: sW + 56, height: 62), radius: 14, fill: hex(0xF59E0B, alpha: 0.16), stroke: hex(0xF59E0B, alpha: 0.8), lw: 2.5)
        drawStr(pack.seriesTitle, at: NSPoint(x: 676, y: 733), font: sFont, color: hex(0xFCD34D))

        let cFont = NSFont.systemFont(ofSize: 32, weight: .black)
        let cText = "CHAPTER \(pack.chNum) (\(pack.weightLabel))  •  INSTITUTIONAL Q&A"
        let cW = measure(cText, font: cFont).width
        roundRect(NSRect(x: 230, y: 604, width: cW + 56, height: 66), radius: 16, fill: accent)
        drawStr(cText, at: NSPoint(x: 258, y: 618), font: cFont, color: hex(0x061028))

        let tFont = fit(pack.chTitle, maxW: 1440, maxS: 74, minS: 46, weight: .black)
        drawStr(pack.chTitle, at: NSPoint(x: 230, y: 472), font: tFont, color: .white)

        let subFont = fit(pack.subtitle, maxW: 1440, maxS: 34, minS: 24, weight: .semibold)
        drawStr(pack.subtitle, at: NSPoint(x: 230, y: 392), font: subFont, color: hex(0xCBD5E1))

        roundRect(NSRect(x: 230, y: 274, width: 1460, height: 74), radius: 16, fill: hex(0x0F2256), stroke: hex(0xFFFFFF, alpha: 0.18), lw: 2)
        let footFont = fit(pack.introFooter, maxW: 1400, maxS: 23, minS: 18, weight: .bold)
        drawStr(pack.introFooter, at: NSPoint(x: 260, y: 296), font: footFont, color: hex(0x94A3B8))
    }, outPath: outPath)
}

func renderOutro(pack: ChapterPack, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)
        roundRect(NSRect(x: 210, y: 220, width: 1500, height: 640), radius: 34, fill: hex(0x07102B, alpha: 0.94), stroke: hex(0x10B981, alpha: 0.85), lw: 4)
        roundRect(NSRect(x: 210, y: 824, width: 1500, height: 36), radius: 16, fill: hex(0x10B981))

        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 290, y: 716), font: .systemFont(ofSize: 34, weight: .black), color: hex(0x10B981))
        let hFont = fit("Master \(pack.seriesShort) & Series XIII", maxW: 1340, maxS: 62, minS: 44, weight: .black)
        drawStr("Master \(pack.seriesShort) & Series XIII", at: NSPoint(x: 290, y: 610), font: hFont, color: .white)
        let sFont = fit(pack.outroSub, maxW: 1340, maxS: 32, minS: 22, weight: .semibold)
        drawStr(pack.outroSub, at: NSPoint(x: 290, y: 534), font: sFont, color: hex(0xCBD5E1))

        roundRect(NSRect(x: 290, y: 400, width: 640, height: 90), radius: 20, fill: accent)
        drawStr("partner.fintekpro.com", at: NSPoint(x: 346, y: 424), font: .systemFont(ofSize: 42, weight: .black), color: hex(0x061028))

        roundRect(NSRect(x: 960, y: 400, width: 670, height: 90), radius: 20, fill: hex(0x132863), stroke: hex(0xFFFFFF, alpha: 0.25), lw: 2.5)
        drawStr("Subscribe: @fintekpro  •  Ch \(pack.chNum) Complete", at: NSPoint(x: 996, y: 429), font: .systemFont(ofSize: 30, weight: .bold), color: .white)

        drawStr("Disclaimer: Educational material only. Derivatives & fixed income carry market, leverage, and interest rate risk.", at: NSPoint(x: 290, y: 274), font: .systemFont(ofSize: 22, weight: .medium), color: hex(0x94A3B8))
    }, outPath: outPath)
}

func renderTurnCard(pack: ChapterPack, turn: CardTurn, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)
        let cardOnLeft = (turn.file == "card_t02.png" || turn.file == "card_t06.png")

        let hdrText = "\(pack.seriesShort.uppercased())  •  CH \(pack.chNum): \(pack.chTitle)"
        let hdrFont = fit(hdrText, maxW: 1140, maxS: 20, minS: 15, weight: .bold)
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
        let fFont = fit(turn.formulaOrKey, maxW: 710, maxS: 30, minS: 20, weight: .heavy)
        let fh = measure(turn.formulaOrKey, font: fFont).height
        drawStr(turn.formulaOrKey, at: NSPoint(x: innerX + 26, y: 604 + (102 - fh) / 2.0), font: fFont, color: hex(0xFCD34D))

        var yPos: CGFloat = 480
        for b in turn.bullets {
            roundRect(NSRect(x: innerX, y: yPos, width: 760, height: 96), radius: 16, fill: hex(0x132863, alpha: 0.92), stroke: hex(0xFFFFFF, alpha: 0.14), lw: 2)
            roundRect(NSRect(x: innerX + 26, y: yPos + 38, width: 18, height: 18), radius: 9, fill: accent)
            let bf = fit(b, maxW: 690, maxS: 29, minS: 20, weight: .bold)
            let bh = measure(b, font: bf).height
            drawStr(b, at: NSPoint(x: innerX + 60, y: yPos + (96 - bh) / 2.0), font: bf, color: .white)
            yPos -= 116
        }

        let badgeX: CGFloat = cardOnLeft ? 1446 : 64
        roundRect(NSRect(x: badgeX, y: 190, width: 410, height: 82), radius: 16, fill: hex(0x07102B, alpha: 0.88), stroke: accent.withAlphaComponent(0.7), lw: 2.5)
        roundRect(NSRect(x: badgeX, y: 190, width: 12, height: 82), radius: 6, fill: accent)
        drawStr(turn.isQuestion ? "MEERA • HOST" : "ARJUN • NISM FACULTY", at: NSPoint(x: badgeX + 32, y: 234), font: .systemFont(ofSize: 22, weight: .black), color: accent)
        drawStr("\(pack.seriesShort)  |  Ch \(pack.chNum)", at: NSPoint(x: badgeX + 32, y: 204), font: .systemFont(ofSize: 19, weight: .semibold), color: hex(0xCBD5E1))

        drawStr("© FINTEKPRO.COM • EDUCATIONAL ONLY", at: NSPoint(x: 1528, y: 24), font: .systemFont(ofSize: 16, weight: .bold), color: hex(0xE2E8F0, alpha: 0.62))
    }, outPath: outPath)
}

let baseCards = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/phaseB4-cards"
let baseThumbs = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/thumbnails"

let packs: [ChapterPack] = [
    ChapterPack(
        dir: "viii_ch10", stem: "NISM_VIII_Ch10_Accounting_Tax_Sales_16x9_v01",
        seriesBadge: "NISM SERIES VIII • EQUITY DERIVATIVES",
        seriesShort: "NISM Series VIII",
        seriesTitle: "NISM SERIES VIII  •  EQUITY DERIVATIVES",
        chNum: "10", weightLabel: "FINALE • 10 MARKS",
        chTitle: "F&O TAX, 2026 STT & SALES",
        thumbLine1: "F&O TAX & 2026 STT", thumbLine2: "§43(5) • §44AB • ODR",
        thumbSub: "Budget 2026 STT (0.05% Fut / 0.15% Opt) • Tax Audit Turnover • RDD & SCORES 2.0",
        subtitle: "Sec 43(5) PGBP • ICAI Turnover (§44AB) • Budget 2026 STT (0.05%/0.15%) • RDD & SMART ODR",
        trustStrip: "BUDGET 2026 STT UPDATED (APR 1, 2026)  •  COMPLETES SERIES VIII  •  2-MIN",
        introFooter: "Updated for Union Budget 2026 F&O STT (eff. Apr 1, 2026)  •  SEBI SCORES 2.0 & SMART ODR  |  partner.fintekpro.com",
        outroSub: "10/10 Equity Derivatives Complete • Unlocks Series XIII Ch 10",
        accentHex: 0xF59E0B,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • TAX CLASSIFICATION", headline: "Section 43(5) F&O Income", formulaOrKey: "Why Non-Speculative Business (PGBP)?", bullets: ["Not Capital Gains & Not Speculative", "Same-Year Loss Set-Off Rules", "8-Year Carry-Forward Condition"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "INCOME TAX ACT", headline: "Sec 43(5) Non-Speculative", formulaOrKey: "Exchange F&O = Non-Speculative Business (PGBP)", bullets: ["Offset Loss vs Rent, Business & Cap Gains", "NEVER Offset F&O Loss Against Salary", "8 Assessment Yrs Carry-Forward (Timely ITR)"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • BUDGET 2026 STT", headline: "§44AB Turnover & 2026 STT", formulaOrKey: "ICAI Turnover Formula + Apr 1, 2026 STT Hike", bullets: ["Why Notional Value Is NEVER Turnover", "₹10 Cr Digital Audit Threshold (>95%)", "New Futures & Options Sell STT Rates"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "BUDGET 2026 RATES", headline: "Turnover & Hiked 2026 STT", formulaOrKey: "Fut Sell: 0.05%  |  Opt Sell: 0.15%  |  Exer: 0.15%", bullets: ["Turnover = Σ|Profit| + Σ|Loss| + Opt Sell Prem", "§44AB Tax Audit > ₹10 Cr (>95% Digital)", "Budget 2026 STT Hike Eff. April 1, 2026"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • INVESTOR SAFETY", headline: "Sales Practices & ODR", formulaOrKey: "Mandatory SEBI Broker Conduct & Grievances", bullets: ["Risk Disclosure Document (RDD) Rules", "Prohibited Churning & Fake Guarantees", "SCORES 2.0 & SMART ODR Escalation"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SEBI COMPLIANCE", headline: "RDD, AML & SMART ODR", formulaOrKey: "RDD + Login Risk Warning + SCORES 2.0 (21d)", bullets: ["Zero Churning or Guaranteed-Return Claims", "Strict PMLA KYC & Suspicious Trade Checks", "SMART ODR: Online Conciliation → Arbitration"]),
        ]
    ),
    ChapterPack(
        dir: "iv_ch02", stem: "NISM_IV_Ch02_Money_Market_Rates_16x9_v01",
        seriesBadge: "NISM SERIES IV • INTEREST RATE DERIVATIVES",
        seriesShort: "NISM Series IV",
        seriesTitle: "NISM SERIES IV  •  INTEREST RATE DERIVATIVES",
        chNum: "02", weightLabel: "10% WEIGHT",
        chTitle: "MONEY MARKETS & FBIL SORR",
        thumbLine1: "MONEY MARKETS", thumbLine2: "& FBIL SORR 2026",
        thumbSub: "T-Bill Yield Numeric (6.73%) • TREPS/CP/CD • Yield Curve & SORR-OIS",
        subtitle: "T-Bills (91/182/364d) • Worked Yield Numeric (6.73%) • Yield Curve • FBIL SORR (2025–26)",
        trustStrip: "FBIL SORR & FIMMDA SORR-OIS 2026 UPDATED  •  WORKED NUMERIC  •  2-MIN",
        introFooter: "Updated for FBIL SORR (Jul 7, 2025) & FIMMDA SORR-OIS (Dec 2025)  |  partner.fintekpro.com",
        outroSub: "Interest Rate Derivatives Mastery • Unlocks Series XIII Ch 12",
        accentHex: 0x38BDF8,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • SHORT CURVE", headline: "India's Money Market Stack", formulaOrKey: "T-Bills, CP, CD, Call/Notice & TREPS", bullets: ["Sovereign T-Bill Tenors & Day Count", "CP & CD Minimum Lot Denominations", "Overnight Interbank Liquidity Venues"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "INSTRUMENTS", headline: "T-Bills, CP/CD & TREPS", formulaOrKey: "T-Bills: 91d / 182d / 364d  |  Actual/365", bullets: ["Zero-Coupon Discount Instruments (<₹100)", "CP & CD Minimum Denomination: ₹5 Lakh", "Call (1d) • Notice (2–14d) • CCIL TREPS"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • EXAM NUMERIC", headline: "T-Bill Yield Calculation", formulaOrKey: "91-Day T-Bill @ ₹98.35 → Annualized Yield?", bullets: ["Par ₹100 − Purchase Price Discount Gain", "Annualizing on Actual/365 Convention", "Inverse Price-Yield Relationship"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "T-Bill Yield = 6.73% p.a.", formulaOrKey: "Y = [(100 − 98.35) / 98.35] × (365 / 91) = 6.73%", bullets: ["Discount Gain = ₹1.65 on ₹98.35 Outlay", "Annualization Factor = 365 / 91 = 4.011×", "Higher Yields Always Lower T-Bill Prices"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • 2026 BENCHMARK", headline: "Yield Curve & FBIL SORR", formulaOrKey: "Bear Flattening vs Bull Steepening + SORR", bullets: ["Upward vs Inverted Term Structure", "Secured Overnight Rupee Rate (2025)", "FIMMDA SORR-OIS vs Legacy MIBOR"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "2025–26 UPDATE", headline: "Curve Shifts & FBIL SORR", formulaOrKey: "FBIL SORR (Jul 2025): 3-Hr Basket Repo + TREPS", bullets: ["Bear Flattening: Short Yields Spike Faster", "Bull Steepening: Short Yields Drop Fastest", "FIMMDA SORR-OIS Conventions (Dec 2025)"]),
        ]
    ),
    ChapterPack(
        dir: "iv_ch03", stem: "NISM_IV_Ch03_Bond_Valuation_Pricing_16x9_v01",
        seriesBadge: "NISM SERIES IV • INTEREST RATE DERIVATIVES",
        seriesShort: "NISM Series IV",
        seriesTitle: "NISM SERIES IV  •  INTEREST RATE DERIVATIVES",
        chNum: "03", weightLabel: "10% WEIGHT",
        chTitle: "BOND VALUATION & FORWARDS",
        thumbLine1: "BOND VALUATION", thumbLine2: "CLEAN/DIRTY & YTM",
        thumbSub: "30/360 Accrued Interest Numeric (₹102.37) • Spot Zero Rates • 2025 RBI Bond Forwards",
        subtitle: "Clean vs Dirty Price (30/360 Numeric) • CY/YTM/YTC • Spot Rates • RBI 2025 Bond Forwards",
        trustStrip: "RBI 2025 BOND FORWARDS DIRECTIONS INCLUDED  •  WORKED NUMERIC  •  2-MIN",
        introFooter: "Updated for RBI Forward Contracts in G-Sec Directions (eff. May 2, 2025)  |  partner.fintekpro.com",
        outroSub: "Fixed Income Valuation Mastery • Unlocks Series XIII Ch 13",
        accentHex: 0x10B981,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 30/360 NUMERIC", headline: "Clean vs Dirty Bond Price", formulaOrKey: "7% G-Sec @ ₹101.20 Clean, 60 Days Elapsed", bullets: ["Why Clean Price Strips Accrued Coupon", "India G-Sec 30/360 Day-Count Rule", "Exact Settlement Dirty Price Formula"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "Dirty Price = ₹102.3667", formulaOrKey: "AI = ₹3.50 × (60 / 180) = ₹1.1667  →  ₹102.3667", bullets: ["Clean Price Tracks Pure Yield Movements", "Semi-Annual Coupon = ₹3.50 per ₹100 Par", "Dirty Price = Clean ₹101.20 + AI ₹1.1667"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • YIELD METRICS", headline: "Current Yield, YTM & YTC", formulaOrKey: "Valuing Premium & Callable Bonds Accurately", bullets: ["Why Current Yield Ignores Pull-to-Par", "YTM Reinvestment Rate Assumption", "When Yield-to-Call Overrides YTM"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "YIELD FRAMEWORK", headline: "CY vs YTM vs Yield-to-Call", formulaOrKey: "CY = Coupon/Price  |  YTM = IRR  |  Callable → YTC", bullets: ["Current Yield Misses Maturity Gain/Loss", "YTM Assumes Coupons Reinvest at YTM", "Premium Callable Bonds Quote YTC First"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • 2025 RBI RULE", headline: "Spot Rates & Bond Forwards", formulaOrKey: "Zero-Curve Discounting + May 2025 RBI Rule", bullets: ["Arbitrage-Free Spot Zero Rate Bootstrapping", "Implied Forward Rates for FRAs & Swaps", "New OTC G-Sec Bond Forwards Market"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "RBI 2025 UPDATE", headline: "Zero Curve & Bond Forwards", formulaOrKey: "RBI Bond Forwards (May 2, 2025): Physical / Cash", bullets: ["Discount Each Cash Flow at Maturity Spot Rate", "Market Makers: SCBs & Standalone PDs", "Users: MFs, Insurers, ₹500Cr+ Corporates"]),
        ]
    ),
    ChapterPack(
        dir: "iv_ch04", stem: "NISM_IV_Ch04_Duration_Convexity_16x9_v01",
        seriesBadge: "NISM SERIES IV • INTEREST RATE DERIVATIVES",
        seriesShort: "NISM Series IV",
        seriesTitle: "NISM SERIES IV  •  INTEREST RATE DERIVATIVES",
        chNum: "04", weightLabel: "10% WEIGHT",
        chTitle: "DURATION, PVBP & CONVEXITY",
        thumbLine1: "DURATION, PVBP", thumbLine2: "& CONVEXITY MATH",
        thumbSub: "D_mod 6.00 • ₹60,000 DV01 Numeric • +0.25% Convexity Cushion (−5.75%)",
        subtitle: "Macaulay vs Modified Duration (6.00) • ₹60,000 PVBP/DV01 • Convexity (−5.75%) & Callable Trap",
        trustStrip: "3 WORKED INSTITUTIONAL NUMERICS  •  NISM IV & XIII  •  2-MIN",
        introFooter: "Institutional Fixed-Income Risk & Hedging Quant Mastery  |  partner.fintekpro.com",
        outroSub: "Bond Risk Quant Mastery • Unlocks Series XIII Ch 14",
        accentHex: 0xA855F7,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • DURATION MATH", headline: "Macaulay vs Modified", formulaOrKey: "D_mac = 6.21 Yrs, 7% Semi-Annual → D_mod?", bullets: ["PV-Weighted Time vs Rate Sensitivity", "Zero-Coupon Duration = Exact Maturity", "Semi-Annual Periodic Yield Adjustment"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC 1", headline: "Modified Duration = 6.00", formulaOrKey: "D_mod = 6.21 / (1 + 0.07/2) = 6.21 / 1.035 = 6.00", bullets: ["Higher Coupon = Shorter Macaulay Duration", "D_mod Measures % Price Move per 100 bps", "Zero-Coupon Bond: D_mac Always = Maturity"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • RUPEE RISK", headline: "Portfolio PVBP / DV01", formulaOrKey: "₹10 Crore G-Sec Book @ D_mod 6.00", bullets: ["Exact Rupee Impact per 1 Basis Point", "Scaling Risk to a +100 bps Rate Shock", "Why Treasury Desks Hedge with DV01"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC 2", headline: "PVBP = ₹60,000 / bps", formulaOrKey: "PVBP = ₹10 Cr × 6.00 × 0.0001 = ₹60,000 / 1 bps", bullets: ["1 bps (0.01%) Yield Move = ₹60,000 P&L", "+100 bps Hike Linear Drop = −6.00% (−₹60L)", "Hedge Ratio = Portfolio PVBP / IRF PVBP"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • LARGE SHOCKS", headline: "Positive vs Negative Convexity", formulaOrKey: "Why Duration Misses +100 bps Curve Moves", bullets: ["Straight Tangent Line Approximation Error", "Convexity Formula: +0.5 × C × (Δy)²", "Callable Bond Negative Convexity Trap"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC 3", headline: "True Drop = −5.75% (C=50)", formulaOrKey: "ΔP/P = −6.00% + 0.5×50×(0.01)² = −5.75%", bullets: ["Positive Convexity Adds +0.25% Cushion", "Boosts Gains on Rate Cuts, Cuts Hike Losses", "Callable Bonds Turn Negatively Convex Near Call"]),
        ]
    ),
    ChapterPack(
        dir: "iv_ch07", stem: "NISM_IV_Ch07_IRF_Pricing_CTD_16x9_v01",
        seriesBadge: "NISM SERIES IV • INTEREST RATE DERIVATIVES",
        seriesShort: "NISM Series IV",
        seriesTitle: "NISM SERIES IV  •  INTEREST RATE DERIVATIVES",
        chNum: "07", weightLabel: "20% HIGHEST WEIGHT",
        chTitle: "IRF SPECS, CTD & PRICING",
        thumbLine1: "IRF PRICING & CTD", thumbLine2: "₹99.75 FAIR VALUE",
        thumbSub: "₹2L Lot • 6% Conversion Factor • CTD Yield >6% Rule • Worked Cash-and-Carry",
        subtitle: "NSE IRF Specs (₹2L Lot/₹0.0025 Tick) • 6% CF & Invoice Price • CTD/IRR • ₹99.75 Fair Value",
        trustStrip: "20% HIGHEST-WEIGHTAGE SERIES IV HUB  •  WORKED NUMERIC  •  2-MIN",
        introFooter: "NSE/BSE G-Sec IRF Contract Specifications, CTD & Cost-of-Carry Mastery  |  partner.fintekpro.com",
        outroSub: "IRF Pricing & CTD Mastery • Unlocks Series XIII Ch 17",
        accentHex: 0xF97316,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 20% WEIGHTAGE", headline: "NSE IRF Specs & CF", formulaOrKey: "Lot Size, Tick, Conversion Factor & Invoice", bullets: ["Standard G-Sec IRF Lot & Tick Size", "Why 6% Notional Yield Sets Conversion Factor", "Delivery Invoice Price Calculation"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "CONTRACT SPECS", headline: "₹2L Lot & Invoice Price", formulaOrKey: "Invoice Price = (Futures × CF) + Accrued Interest", bullets: ["Lot: ₹2 Lakh (2,000 × ₹100) | Tick: ₹0.0025 (₹5)", "Expiry: Last Thursday of Contract Month", "CF = Clean Price of ₹1 Par @ 6% Notional"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • DELIVERY OPTION", headline: "Cheapest-to-Deliver (CTD)", formulaOrKey: "Net Basis & Implied Repo Rate (IRR) Rule", bullets: ["Short Seller's Basket Delivery Choice", "Lowest Net Basis = Highest Implied Repo", "Yield > 6% vs Yield < 6% Duration Flip"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "CTD EXAM RULE", headline: "CTD = Max IRR / Min Basis", formulaOrKey: "Yield > 6% → High-Dur CTD  |  < 6% → Low-Dur CTD", bullets: ["Short Maximizes (Invoice Price − Spot Cost)", "CTD Always Has Lowest Net Basis & Max IRR", "Yield > 6%: Long-Duration Low-Coupon Wins"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • COST OF CARRY", headline: "Fair IRF & Cash-and-Carry", formulaOrKey: "Spot ₹100, Repo ₹1.53, Coupon Carry ₹1.78", bullets: ["Positive vs Negative Carry Futures Pricing", "Exact Fair Futures Value Calculation", "Arbitrage Trigger: Implied Repo > Repo"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "Fair IRF = ₹99.75", formulaOrKey: "F = ₹100.00 + ₹1.53 (Repo) − ₹1.78 (Carry) = ₹99.75", bullets: ["Coupon Carry > Repo = Futures Below Spot", "If Market IRF > ₹99.75: IRR > Actual Repo", "Arbitrage: Buy Spot in Repo + Short IRF"]),
        ]
    ),
    ChapterPack(
        dir: "iv_ch10", stem: "NISM_IV_Ch10_Clearing_Margins_Regs_16x9_v01",
        seriesBadge: "NISM SERIES IV • SERIES XIII FINALE",
        seriesShort: "NISM Series IV",
        seriesTitle: "NISM SERIES IV  •  CLEARING & 2026 GOVERNANCE",
        chNum: "10", weightLabel: "FINALE • 3-COURSE UNLOCK",
        chTitle: "IRD CLEARING & RBI 2026",
        thumbLine1: "IRD CLEARING &", thumbLine2: "RBI 2026 RULES",
        thumbSub: "RBI IRD Dir 2025 (Mar 2026) • SPAN/ELM • 3%/₹400Cr Limits • NDS-OM FSP",
        subtitle: "RBI Rupee IRD Dir 2025 (eff. Mar 1, 2026) • SPAN/ELM • Bucket Limits • NDS-OM 2-Hr FSP",
        trustStrip: "COMPLETES SERIES IV (10/10) & SERIES XIII (28/28)  •  RBI 2026  •  2-MIN",
        introFooter: "Updated for RBI Rupee IRD Directions 2025 (eff. Mar 1, 2026) & Sept 2026 Novation  |  partner.fintekpro.com",
        outroSub: "10/10 Series IV & 28/28 Series XIII Common Derivatives Complete!",
        accentHex: 0x06B6D4,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • MARCH 2026 RULE", headline: "RBI 2025–26 IRD Split", formulaOrKey: "RBI Rupee IRD Directions (eff. Mar 1, 2026)", bullets: ["RBI Authority Over G-Secs & OTC IRDs", "SEBI Oversight of Exchange IRFs & IROs", "CCIL Trade Repository & Sept 2026 Novation"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "RBI & SEBI 2026", headline: "Dual Regulator Architecture", formulaOrKey: "RBI IRD Dir 2025 (Mar 1, 2026) + CCIL Reporting", bullets: ["RBI: Retail/Non-Retail Classes & OTC Novation", "SEBI: Exchange IRFs/IROs, Members & CCPs", "Joint Body: RBI–SEBI Standing Tech Committee"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • RISK WATERFALL", headline: "SPAN, ELM & Bucket Limits", formulaOrKey: "99% VaR Margining + SEBI OI Caps", bullets: ["16-Scenario SPAN + Extreme Loss Margin", "Daily T+1 Cash Mark-to-Market Settlement", "Client vs Institutional 8–11 Yr Bucket Caps"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "MARGINS & LIMITS", headline: "SPAN/ELM & Bucket OI Caps", formulaOrKey: "Client: 3% OI / ₹200Cr (₹400Cr in 8–11 Yr Bucket)", bullets: ["CCP Legal Novation + 99% VaR SPAN + ELM", "TM / FPI / AMC: 10% OI / ₹600Cr (₹1,200Cr 8–11y)", "Drop in OI: No Forced Close, No Fresh Adds"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • EXPIRY & CONDUCT", headline: "NDS-OM FSP & Investor Care", formulaOrKey: "Expiry Thursday Price Fixing & DDPI / ODR", bullets: ["Last 2 Hours NDS-OM Weighted Average", "FIMMDA / FBIL Fallback (< 5 Trades Rule)", "DDPI, SCORES 2.0 & SMART ODR Protection"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SETTLEMENT & ODR", headline: "NDS-OM 2-Hr FSP & ODR", formulaOrKey: "FSP = Last 2-Hr NDS-OM VWAP (FIMMDA if <5 Trades)", bullets: ["Cash Settled T+1 Under Full CCP Novation", "Strict Client Segregation + 4-Purpose DDPI", "Disputes: SEBI SCORES 2.0 & SMART ODR"]),
        ]
    ),
]

let fm = FileManager.default
try! fm.createDirectory(atPath: baseThumbs, withIntermediateDirectories: true)

for p in packs {
    let dirPath = "\(baseCards)/\(p.dir)"
    try! fm.createDirectory(atPath: dirPath, withIntermediateDirectories: true)
    renderThumbnail(pack: p, outPath: "\(baseThumbs)/\(p.stem).png")
    renderIntro(pack: p, outPath: "\(dirPath)/intro.png")
    renderOutro(pack: p, outPath: "\(dirPath)/outro.png")
    for t in p.turns {
        renderTurnCard(pack: p, turn: t, outPath: "\(dirPath)/\(t.file)")
    }
    print("OK \(p.dir): 1 thumb + 8 cards")
}
print("ALL_PHASE_B4_ASSETS_DONE: \(packs.count) thumbs + \(packs.count * 8) cards")
