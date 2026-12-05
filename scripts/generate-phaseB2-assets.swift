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
        let bgGrad = NSGradient(starting: hex(0x060D24), ending: hex(0x0F1F4B))!
        bgGrad.draw(in: NSRect(x: 0, y: 0, width: 1280, height: 720), angle: -28)

        // Subtle institutional glow & grid lines
        accent.withAlphaComponent(0.14).setFill()
        NSBezierPath(ovalIn: NSRect(x: 820, y: 180, width: 580, height: 580)).fill()
        hex(0xFFFFFF, alpha: 0.04).setStroke()
        for gx in stride(from: 60, to: 1280, by: 80) {
            let l = NSBezierPath(); l.move(to: NSPoint(x: gx, y: 0)); l.line(to: NSPoint(x: gx, y: 720)); l.lineWidth = 1; l.stroke()
        }

        // Left vertical accent rail
        roundRect(NSRect(x: 0, y: 0, width: 18, height: 720), radius: 0, fill: accent)

        // Top-left Brand Pill
        roundRect(NSRect(x: 56, y: 612, width: 296, height: 54), radius: 14, fill: hex(0x132863), stroke: accent.withAlphaComponent(0.75), lw: 2.2)
        roundRect(NSRect(x: 76, y: 631, width: 16, height: 16), radius: 8, fill: hex(0x10B981))
        drawStr("FINTEKPRO", at: NSPoint(x: 106, y: 624), font: .systemFont(ofSize: 24, weight: .black), color: .white)
        drawStr("ACADEMY", at: NSPoint(x: 248, y: 627), font: .systemFont(ofSize: 18, weight: .bold), color: hex(0x10B981))

        // Top-right Series Badge
        roundRect(NSRect(x: 824, y: 612, width: 400, height: 54), radius: 14, fill: hex(0xF59E0B, alpha: 0.16), stroke: hex(0xF59E0B, alpha: 0.85), lw: 2.2)
        drawStr("NISM SERIES X-A • RIA LEVEL 1", at: NSPoint(x: 854, y: 626), font: .systemFont(ofSize: 22, weight: .black), color: hex(0xFCD34D))

        // Chapter Pill
        roundRect(NSRect(x: 56, y: 516, width: 324, height: 58), radius: 14, fill: accent)
        drawStr("CHAPTER \(pack.chNum)  •  2026", at: NSPoint(x: 82, y: 530), font: .systemFont(ofSize: 26, weight: .black), color: hex(0x061028))

        // Giant Bold 2-Line Headline (High Mobile CTR)
        let f1 = fit(pack.thumbLine1, maxW: 1160, maxS: 86, minS: 56, weight: .black)
        drawStr(pack.thumbLine1, at: NSPoint(x: 56, y: 382), font: f1, color: .white)
        let f2 = fit(pack.thumbLine2, maxW: 1160, maxS: 82, minS: 52, weight: .black)
        drawStr(pack.thumbLine2, at: NSPoint(x: 56, y: 274), font: f2, color: accent)

        // Sub-headline bar
        let sf = fit(pack.thumbSub, maxW: 1160, maxS: 30, minS: 22, weight: .bold)
        drawStr(pack.thumbSub, at: NSPoint(x: 56, y: 204), font: sf, color: hex(0xCBD5E1))

        // Bottom Institutional Trust Strip (left-anchored to stay clear of YouTube bottom-right duration pill)
        roundRect(NSRect(x: 56, y: 54, width: 890, height: 84), radius: 18, fill: hex(0x091638, alpha: 0.94), stroke: hex(0xFFFFFF, alpha: 0.18), lw: 2)
        drawStr("SEBI IA 2024–26 ALIGNED  •  2-MIN QUICK REVISION  •  100 MOCK Qs", at: NSPoint(x: 88, y: 84), font: .systemFont(ofSize: 23, weight: .heavy), color: hex(0xE2E8F0))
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

        let sText = "NISM SERIES X-A  •  INVESTMENT ADVISER (LEVEL 1)"
        let sFont = NSFont.systemFont(ofSize: 26, weight: .heavy)
        let sW = measure(sText, font: sFont).width
        roundRect(NSRect(x: 648, y: 718, width: sW + 56, height: 62), radius: 14, fill: hex(0xF59E0B, alpha: 0.16), stroke: hex(0xF59E0B, alpha: 0.8), lw: 2.5)
        drawStr(sText, at: NSPoint(x: 676, y: 733), font: sFont, color: hex(0xFCD34D))

        let cFont = NSFont.systemFont(ofSize: 32, weight: .black)
        let cText = "CHAPTER \(pack.chNum)  •  INSTITUTIONAL Q&A"
        let cW = measure(cText, font: cFont).width
        roundRect(NSRect(x: 230, y: 604, width: cW + 56, height: 66), radius: 16, fill: accent)
        drawStr(cText, at: NSPoint(x: 258, y: 618), font: cFont, color: hex(0x061028))

        let tFont = fit(pack.chTitle, maxW: 1440, maxS: 74, minS: 46, weight: .black)
        drawStr(pack.chTitle, at: NSPoint(x: 230, y: 472), font: tFont, color: .white)

        let subFont = fit(pack.subtitle, maxW: 1440, maxS: 34, minS: 24, weight: .semibold)
        drawStr(pack.subtitle, at: NSPoint(x: 230, y: 392), font: subFont, color: hex(0xCBD5E1))

        roundRect(NSRect(x: 230, y: 274, width: 1460, height: 74), radius: 16, fill: hex(0x0F2256), stroke: hex(0xFFFFFF, alpha: 0.18), lw: 2)
        drawStr("Aligned with SEBI IA (2024–26) Amendments  •  IAASB (BSE)  •  IRDAI 2024  •  PFRDA NPS  |  partner.fintekpro.com", at: NSPoint(x: 260, y: 296), font: .systemFont(ofSize: 24, weight: .bold), color: hex(0x94A3B8))
    }, outPath: outPath)
}

func renderOutro(pack: ChapterPack, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)
        roundRect(NSRect(x: 210, y: 220, width: 1500, height: 640), radius: 34, fill: hex(0x07102B, alpha: 0.94), stroke: hex(0x10B981, alpha: 0.85), lw: 4)
        roundRect(NSRect(x: 210, y: 824, width: 1500, height: 36), radius: 16, fill: hex(0x10B981))

        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 290, y: 716), font: .systemFont(ofSize: 34, weight: .black), color: hex(0x10B981))
        drawStr("Master NISM Series X-A (RIA Level 1)", at: NSPoint(x: 290, y: 610), font: .systemFont(ofSize: 64, weight: .black), color: .white)
        drawStr("100 Accredited Mock Qs, Worked Numerics & RIA Readiness LMS", at: NSPoint(x: 290, y: 534), font: .systemFont(ofSize: 32, weight: .semibold), color: hex(0xCBD5E1))

        roundRect(NSRect(x: 290, y: 400, width: 640, height: 90), radius: 20, fill: accent)
        drawStr("partner.fintekpro.com", at: NSPoint(x: 346, y: 424), font: .systemFont(ofSize: 42, weight: .black), color: hex(0x061028))

        roundRect(NSRect(x: 960, y: 400, width: 670, height: 90), radius: 20, fill: hex(0x132863), stroke: hex(0xFFFFFF, alpha: 0.25), lw: 2.5)
        drawStr("Subscribe: @fintekpro  •  Ch. \(pack.chNum) Complete", at: NSPoint(x: 1004, y: 429), font: .systemFont(ofSize: 30, weight: .bold), color: .white)

        drawStr("Disclaimer: Educational material only. Securities & advisory decisions carry market risk. Verify latest SEBI/IAASB circulars.", at: NSPoint(x: 290, y: 274), font: .systemFont(ofSize: 22, weight: .medium), color: hex(0x94A3B8))
    }, outPath: outPath)
}

func renderTurnCard(pack: ChapterPack, turn: CardTurn, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)
        let cardOnLeft = (turn.file == "card_t02.png" || turn.file == "card_t06.png")

        let hdrText = "NISM SERIES X-A (IA L1)  •  CHAPTER \(pack.chNum): \(pack.chTitle)"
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
        drawStr("NISM Series X-A  |  Ch. \(pack.chNum)", at: NSPoint(x: badgeX + 32, y: 204), font: .systemFont(ofSize: 19, weight: .semibold), color: hex(0xCBD5E1))

        drawStr("© FINTEKPRO.COM • EDUCATIONAL ONLY", at: NSPoint(x: 1528, y: 24), font: .systemFont(ofSize: 16, weight: .bold), color: hex(0xE2E8F0, alpha: 0.62))
    }, outPath: outPath)
}

let baseCards = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/phaseB2-cards"
let baseThumbs = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/thumbnails"

let packs: [ChapterPack] = [
    ChapterPack(
        dir: "ch01", stem: "NISM_XA_Ch01_Financial_Planning_TVM_Fisher_16x9_v01", chNum: "01",
        chTitle: "FINANCIAL PLANNING & TVM MATH",
        thumbLine1: "FINANCIAL PLANNING", thumbLine2: "& TIME VALUE OF MONEY",
        thumbSub: "6-Step Process • Exact Fisher Equation (5.66%) • EAR • Annuity Due & IRR",
        subtitle: "6-Step Process • PV/FV • Fisher Real Return • EAR • Annuity Due • NPV/IRR",
        accentHex: 0x10B981,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 6-STEP PROCESS", headline: "Planning Process & TVM Core", formulaOrKey: "6 Official Steps + Compounding vs Discounting", bullets: ["Client Engagement & Data Gathering", "Analysis, Plan Design & Implementation", "Future Value vs Present Value Engine"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "CORE FRAMEWORK", headline: "6-Step RIA Process & TVM", formulaOrKey: "FV = PV × (1 + r)^n  |  PV = FV / (1 + r)^n", bullets: ["1–3: Engage, Gather Data, Analyze Gaps", "4–6: Develop, Implement, Periodic Review", "TVM Anchors Every Retirement & Goal Plan"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • EXAM TRAPS", headline: "Fisher Real Return & EAR", formulaOrKey: "Why (12% − 6% = 6%) Is WRONG in NISM X-A!", bullets: ["Exact Fisher Equation vs Approximation", "Nominal vs Effective Annual Rate (EAR)", "Quarterly Compounding Numeric Trap"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "Exact Fisher = 5.66% (Not 6%!)", formulaOrKey: "Real = (1.12 / 1.06) − 1 = 5.66%  |  EAR = 12.55%", bullets: ["Formula: ((1 + r_nom) / (1 + i)) − 1", "12% Quarterly: (1.03)^4 − 1 = 12.55%", "EXAM TRAP: Never Subtract Inflation Directly!"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • CASH FLOWS", headline: "Annuities, NPV & IRR Rules", formulaOrKey: "Ordinary Annuity vs Annuity Due + IRR Decision", bullets: ["End-of-Period (EMI) vs Start (SIP/Rent)", "Annuity Due Multiplier: × (1 + r)", "Positive NPV & IRR Break-Even Rule"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "VALUATION RULE", headline: "Annuity Due, NPV & IRR", formulaOrKey: "FV_Due = FV_Ordinary × (1 + r)  |  IRR → NPV = 0", bullets: ["Ordinary = End (EMIs) | Due = Start (SIPs)", "Accept Investments When NPV > 0", "IRR = Exact Rate Where PV(In) = PV(Out)"]),
        ]
    ),
    ChapterPack(
        dir: "ch03", stem: "NISM_XA_Ch03_Financial_Ratios_CashFlow_NetWorth_16x9_v01", chNum: "03",
        chTitle: "FINANCIAL RATIOS & CASH FLOW",
        thumbLine1: "FINANCIAL RATIOS", thumbLine2: "& NET-WORTH AUDIT",
        thumbSub: "Liquidity (3–6 Mo) • Savings & DTI (<40%) • Solvency + Debt/Asset = 100%",
        subtitle: "Market-Value Net Worth • Liquidity Ratio • Savings & DTI • Good vs Bad Debt",
        accentHex: 0x06B6D4,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • BALANCE SHEET", headline: "Net Worth & Liquidity Ratio", formulaOrKey: "Diagnosing Household Financial Health First", bullets: ["Market Value vs Purchase Cost Rule", "Liquid Assets / Monthly Expenses", "Institutional Emergency Reserve Target"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED RATIO", headline: "Net Worth & 6-Mo Liquidity", formulaOrKey: "Liquidity = ₹4.5L ÷ ₹75,000 = 6.0 Months", bullets: ["Net Worth = Market Value Assets − Debt", "Safe Benchmark: 3 to 6 Months Expenses", "EXAM TRAP: Never Use Historical Cost!"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • KEY RATIOS", headline: "Savings, DTI & Solvency", formulaOrKey: "Exact NISM Safe Zones & Identity Formula", bullets: ["Savings Ratio (20%–30%+ Target)", "Debt-to-Income / EMI Cap (<35%–40%)", "Solvency + Debt-to-Asset Identity"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "FORMULA MATRIX", headline: "Solvency + Debt/Asset = 100%", formulaOrKey: "DTI < 35–40%  |  Solvency = Net Worth / Assets", bullets: ["Savings = Monthly Savings ÷ Gross Income", "DTI = Monthly Debt EMIs ÷ Gross Income", "Solvency (70%) + Debt/Asset (30%) = 100%"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • BUDGETING", headline: "Good Debt vs Bad Debt", formulaOrKey: "Sequencing Debt Payoff & Emergency Funds", bullets: ["Appreciating Asset vs Consumption Debt", "36%–42% Credit Card APR Danger", "Debt Retirement Before Volatile Equity"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "ADVISORY PRIORITY", headline: "Retire Bad Debt First", formulaOrKey: "1. Emergency Fund → 2. Kill High-APR Debt → 3. Invest", bullets: ["Good: Reasonable Home / Education Loan", "Bad: 36–42% Revolving Credit Card Debt", "Fund Instant Liquidity Before Equity Risk"]),
        ]
    ),
    ChapterPack(
        dir: "ch04", stem: "NISM_XA_Ch04_Insurance_Planning_HLV_IRDAI_16x9_v01", chNum: "04",
        chTitle: "INSURANCE & IRDAI 2024 NORMS",
        thumbLine1: "INSURANCE PLANNING", thumbLine2: "& IRDAI 30-DAY RULE",
        thumbSub: "HLV vs Need-Based Gap • Pure Term vs ULIP • IRDAI 2024 Free-Look & Sec 45",
        subtitle: "HLV vs Need-Based • Insurance Principles • IRDAI 2024 30-Day Free-Look • Sec 45",
        accentHex: 0x6366F1,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • LIFE COVER", headline: "HLV vs Need-Based Cover", formulaOrKey: "Calculating Exact Life Insurance Requirements", bullets: ["PV of Future Net Earnings (HLV)", "Liabilities + Living Corpus + Goals", "Subtract Existing Liquid Assets & Cover"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SIZING METHODS", headline: "HLV & Need-Based Gap", formulaOrKey: "Gap = (Debt + Corpus + Goals) − (Liquid + Cover)", bullets: ["HLV: PV of Net Future Breadwinner Income", "Need-Based Captures Exact Family Goals", "Always Deduct Existing Cover & Liquid Assets"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • CONTRACT LAW", headline: "Insurance Law & Term Plans", formulaOrKey: "Why RIAs Separate Protection from Investment", bullets: ["Uberrimae Fidei & Insurable Interest", "Indemnity Rule (Non-Life Only)", "Pure Term vs Endowment / ULIP Drag"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "FIDUCIARY RULE", headline: "Principles & Pure Term Cover", formulaOrKey: "Indemnity = Restore Pre-Loss Position (No Profit)", bullets: ["Utmost Good Faith, Insurable Interest, Cause", "Pure Term = Max Cover per ₹1 Premium", "Avoid Bundled Endowment / High-Load ULIPs"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • IRDAI 2024", headline: "IRDAI 2024 Free-Look Update", formulaOrKey: "Critical 2024 Policyholder Protection Rule!", bullets: ["Uniform Free-Look Period (≥1 Yr Term)", "Replacing Old 15-Day Exam Answer", "Section 45 3-Year Indisputability Rule"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "2024 EXAM UPDATE", headline: "30-Day Free-Look & Sec 45", formulaOrKey: "IRDAI PoPI 2024: Uniform 30 Days (Life & Health)", bullets: ["Applies to ALL Physical & Digital Policies", "Old 15-Day Rule Replaced Across India!", "Sec 45: No Policy Questioned After 3 Years"]),
        ]
    ),
    ChapterPack(
        dir: "ch05", stem: "NISM_XA_Ch05_Retirement_Planning_NPS_Annuity_16x9_v01", chNum: "05",
        chTitle: "RETIREMENT, NPS 14% & ANNUITY",
        thumbLine1: "RETIREMENT & NPS", thumbLine2: "14% TAX & ANNUITY",
        thumbSub: "2-Step Corpus Math • NPS §80CCD(2) 14% New Regime • 60/40 Exit • ₹7.5L Cap",
        subtitle: "2-Step Inflation Corpus • NPS Tier I/II • §80CCD(2) 14% • 60/40 Exit • ₹7.5L Cap",
        accentHex: 0xF59E0B,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • CORPUS MATH", headline: "2-Step Retirement Corpus", formulaOrKey: "Accumulation + Distribution Phase Modeling", bullets: ["Inflate Today's Expense to Retirement", "Fisher Real Return in Distribution Phase", "PV of Inflation-Adjusted Annuity Due"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "₹6L → ₹19.24L in 20 Years", formulaOrKey: "FV = ₹6L × (1.06)^20 = ₹19.24L/Yr at Retirement", bullets: ["Step 1: Inflate Expense to Retirement Age", "Step 2: PV of Annuity Due @ Fisher Real Rate", "Never Use Nominal Rate for Real Withdrawals"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • NPS TAX", headline: "NPS Tier I/II & 14% §80CCD(2)", formulaOrKey: "Latest Finance Act 2024–26 Employer NPS Limit", bullets: ["Tier I Locked vs Tier II Liquid Account", "Private Sector: 14% New vs 10% Old Regime", "Extra ₹50,000 §80CCD(1B) (Old Regime)"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "BUDGET UPDATE", headline: "14% Employer NPS (New Regime)", formulaOrKey: "§80CCD(2): 14% New Regime (§115BAC) | 10% Old", bullets: ["Applies to Private-Sector Employees Too!", "Tier I = Retirement | Tier II = No 80C Lock", "§80CCD(1B) ₹50K Extra = Old Regime Only"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • EXIT & CAP", headline: "NPS Age-60 Exit & ₹7.5L Cap", formulaOrKey: "60/40 Split, Small Corpus & Perquisite Rule", bullets: ["60% Tax-Free Lump Sum at Age 60", "40% Mandatory Annuity (Slab Taxable)", "§17(2)(vii) ₹7.5 Lakh Employer Cap"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "PFRDA & CBDT RULE", headline: "60/40 Exit & ₹7.5L Perquisite", formulaOrKey: "≤ ₹5L Corpus = 100% Exit | > ₹7.5L Emp. = Perq.", bullets: ["60% Lump Sum Tax-Free; 40% PFRDA Annuity", "Annuity Pension Taxed at Income Slab Rate", "EPF + NPS + Superann. > ₹7.5L/Yr Taxable"]),
        ]
    ),
    ChapterPack(
        dir: "ch08", stem: "NISM_XA_Ch08_Direct_Equity_Debt_PMS_AIF_SIF_16x9_v01", chNum: "08",
        chTitle: "EQUITY, BONDS, PMS, AIF & SIF",
        thumbLine1: "PMS, AIF, SIF", thumbLine2: "& BOND DURATION",
        thumbSub: "SEBI Ladder (₹10L SIF / ₹50L PMS / ₹1Cr AIF) • Modified Duration • REITs 90%",
        subtitle: "SEBI Ticket Ladder (SIF/PMS/AIF) • Bond Duration & YTM • REITs/InvITs • SGBs",
        accentHex: 0x14B8A6,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • SEBI LADDER", headline: "SIF, PMS & AIF Ticket Sizes", formulaOrKey: "Exact SEBI Minimum Investment Thresholds", bullets: ["Retail MF vs Specialized Investment Fund", "Portfolio Management Services (PMS)", "Category I, II & III AIF Thresholds"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SEBI THRESHOLDS", headline: "₹10L SIF → ₹50L PMS → ₹1Cr AIF", formulaOrKey: "MF ₹100 | SIF ₹10L | PMS ₹50L | AIF ₹1 Cr", bullets: ["SIF (2025): ₹10L Across Strategies", "PMS: ₹50L Min, Direct Demat Ownership", "AIF: ₹1 Cr Min (₹25L Employees/Directors)"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • VALUATION", headline: "Bond Duration & Equity Ratios", formulaOrKey: "YTM, Modified Duration, P/E & EV/EBITDA", bullets: ["Inverse Bond Price–Yield Relationship", "Modified Duration % Sensitivity Rule", "Neutralizing Leverage with EV/EBITDA"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "Mod. Duration 6 → −6% per +1%", formulaOrKey: "ΔPrice% ≈ −Mod. Duration × ΔYield", bullets: ["YTM Assumes Reinvestment at Same YTM", "Yield +100 bps on 6-Yr Duration ≈ −6%", "EV/EBITDA Compares Differing Debt Loads"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • REAL ASSETS", headline: "REITs, InvITs & Gold Bonds", formulaOrKey: "Yield Distribution & Section 47 SGB Tax", bullets: ["Mandatory NDCF Payout % for REITs/InvITs", "Fractional Liquidity vs Physical Property", "8-Year Sovereign Gold Bond Tax Rule"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "ALLOCATION RULE", headline: "90% NDCF Payout & SGB Sec 47", formulaOrKey: "REIT/InvIT ≥ 90% NDCF | SGB 8-Yr Maturity = 0% Tax", bullets: ["Liquid, Regulated Commercial & Infra Yield", "Gold ETFs / SGBs Hedge Inflation & INR", "SGB Maturity Redemption Exempt Under §47"]),
        ]
    ),
    ChapterPack(
        dir: "ch10", stem: "NISM_XA_Ch10_Behavioural_Finance_Client_Biases_16x9_v01", chNum: "10",
        chTitle: "BEHAVIOURAL FINANCE & BIASES",
        thumbLine1: "BEHAVIOURAL FINANCE", thumbLine2: "& CLIENT BIASES",
        thumbSub: "Prospect Theory • 2× Loss Aversion • Disposition Effect • IPS Safeguards",
        subtitle: "Prospect Theory • Loss Aversion • Disposition Effect • Cognitive Biases • IPS",
        accentHex: 0x38BDF8,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • PROSPECT THEORY", headline: "Behavioural vs Traditional", formulaOrKey: "Kahneman & Tversky's Loss Aversion Effect", bullets: ["Rational Utility vs Real Human Behaviour", "2× Psychological Pain of Losses", "Disposition Effect in Equity Portfolios"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "CORE THEORY", headline: "Loss Aversion & Disposition", formulaOrKey: "Pain(−₹1L) ≈ 2× Pleasure(+₹1L) → Hold Losers!", bullets: ["Traditional Assumes Rational EMH Investors", "Disposition: Sell Winners Early, Ride Losers", "Anchored to Purchase Price to Break Even"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • COGNITIVE BIAS", headline: "4 Classic Cognitive Biases", formulaOrKey: "Anchoring, Mental Accounting, Confirmation & Recency", bullets: ["Fixating on 52-Week Highs (Anchoring)", "Treating Bonus ≠ Salary (Mental Acct.)", "Chasing Last Year's Top Sector (Recency)"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "EXAM DEFINITIONS", headline: "Moderating Cognitive Biases", formulaOrKey: "Cognitive = Reasoning Errors (Educate to Fix)", bullets: ["Anchoring: Irrelevant Past Price Reference", "Mental Accounting Ignores Money Fungibility", "Confirmation & Recency → Buy High, Sell Low"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • RIA PLAYBOOK", headline: "Neutralizing Client Biases", formulaOrKey: "Institutional Safeguards in Client Advisory", bullets: ["Written Investment Policy Statement (IPS)", "Automated SIP / STP & Rebalancing", "Goal Funding Ratio vs Short-Term Noise"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "ADVISORY DISCIPLINE", headline: "IPS + Automated Rebalancing", formulaOrKey: "Written IPS + Auto-SIP + Logged Behaviour Reviews", bullets: ["Lock Allocation Bands Before Drawdowns", "Automate Discipline to Cut Emotional Timing", "Review Goal Progress & Log Any Overrides"]),
        ]
    ),
    ChapterPack(
        dir: "ch11", stem: "NISM_XA_Ch11_SEBI_IA_Regulations_Fees_Deposits_16x9_v01", chNum: "11",
        chTitle: "SEBI IA RULES (2024–26 UPDATE)",
        thumbLine1: "SEBI IA REGULATIONS", thumbLine2: "₹1.51L FEE & DEPOSITS",
        thumbSub: "Dec 2024 Amendments • ₹1L–₹10L IAASB Deposits • Part-Time IA (75) • 300/₹3Cr",
        subtitle: "Dec 2024 SEBI IA Amendments • Lien Deposits • ₹1.51L / 2.5% Caps • Reg 22 Segregation",
        accentHex: 0xF43F5E,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • DEC 2024 AMEND.", headline: "SEBI IA 2024 Overhaul", formulaOrKey: "Qualifications, Deposits & Part-Time IAs", bullets: ["Graduate Qualification Relaxation", "Net Worth Abolished → IAASB Deposits", "Part-Time Investment Adviser (PTIA) Cap"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "2024–26 STATUTE", headline: "Deposits (₹1L–₹10L) & PTIA", formulaOrKey: "≤150: ₹1L | 151–300: ₹2L | 301–1K: ₹5L | >1K: ₹10L", bullets: ["ANY Discipline Graduate + NISM X-A & X-B", "Old ₹5L/₹50L Net Worth Replaced by Lien!", "Part-Time IA Strictly Capped at 75 Clients"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • FEE CAPS", headline: "RIA Fee Caps & Corporatization", formulaOrKey: "Exact Individual/HUF Fee Ceilings & 300/₹3Cr Rule", bullets: ["AUA 2.5% vs Fixed Fee ₹1.51 Lakh Cap", "2-Quarter Maximum Advance Fee Limit", "300 Clients OR ₹3 Cr Corporatization Rule"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "EXAM TRAP • FEES", headline: "2.5% AUA OR ₹1.51L Fixed", formulaOrKey: "1 Mode/Family | Advance ≤ 2 Qtrs | >300 / ₹3Cr Corp.", bullets: ["Fixed Fee Revised via CII: ₹1.25L → ₹1.51L!", "NEVER Mix AUA & Fixed for Same Family", ">300 Clients or >₹3Cr → Convert in 3+3 Mo"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • SEGREGATION", headline: "Reg 22 Segregation & Exemptions", formulaOrKey: "Advisory vs Distribution Wall & Incidental Advice", bullets: ["Individual RIA: Zero Distribution Allowed", "Non-Individual: Family PAN Segregation", "MFDs, Brokers, CAs & Lawyers Exemption"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "REGULATION 22", headline: "Strict Advisory-Dist. Wall", formulaOrKey: "Individual RIA = 0% Commission | Same PAN Wall", bullets: ["Individual RIAs Cannot Earn Trail Commission", "Entities: Separate Dept., Never Same PAN", "Exempt ONLY If Strictly Incidental & No Fee"]),
        ]
    ),
    ChapterPack(
        dir: "ch12", stem: "NISM_XA_Ch12_RIA_Compliance_Audit_SMART_ODR_16x9_v01", chNum: "12",
        chTitle: "RIA COMPLIANCE, AUDIT & ODR",
        thumbLine1: "RIA COMPLIANCE", thumbLine2: "AUDIT & SMART ODR",
        thumbSub: "Reg 16/17/19 • 5-Yr Records • Zero Client Funds • IAASB Audit • SCORES 2.0",
        subtitle: "Reg 16/17/19 Onboarding & 5-Yr Records • Annual Audit • AI Disclosures • SMART ODR",
        accentHex: 0xA855F7,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • REG 16/17/19", headline: "Onboarding, Risk & Records", formulaOrKey: "Mandatory Pre-Advice Fiduciary Workflow", bullets: ["Written IA Agreement & KYC First", "Documented Risk Profile Shared to Client", "Minimum Record Retention Duration"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "FIDUCIARY MANDATE", headline: "Risk Profile + 5-Year Records", formulaOrKey: "Agreement + KYC + Risk Score + Suitability → 5 Yrs", bullets: ["Must Communicate Risk Score Back to Client", "Reg 17: Match Product to Risk & Objectives", "Reg 19: Preserve All Advice Logs ≥ 5 Years"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • AUDIT & ADS", headline: "Annual Audit, Ads & AI Tools", formulaOrKey: "Zero Client Funds, IAASB Audit & Ad Approval", bullets: ["Ban on Holding Client Funds / PoA", "Annual ICAI / ICSI / ICMAI Audit (6 Mo)", "IAASB Prior Ad Approval & AI Disclosure"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "COMPLIANCE RULE", headline: "Zero Funds + 6-Mo Audit", formulaOrKey: "NO Client Money/PoA | Audit Within 6 Mo of FY End", bullets: ["RIAs Never Execute Trades with Client Funds", "Submit Audit + ATR Findings to IAASB (BSE)", "Ads Need IAASB Approval + AI Tool Disclosure"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • REDRESSAL", headline: "SCORES 2.0 & SMART ODR", formulaOrKey: "SEBI 3-Tier Investor Grievance Escalation", bullets: ["RIA Direct Resolution SLA (21 Days)", "SCORES 2.0 → IAASB & SEBI Reviews", "SMART ODR Online Conciliation & Arb."]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "DISPUTE LADDER", headline: "21-Day SLA → SCORES → ODR", formulaOrKey: "1. RIA (21 Days) → 2. SCORES 2.0 → 3. SMART ODR", bullets: ["Auto-Routed to IAASB (L1) & SEBI (L2)", "SMART ODR: Online Conciliation/Arbitration", "Practice 100 X-A Qs on partner.fintekpro.com!"]),
        ]
    ),
]

try! FileManager.default.createDirectory(atPath: baseThumbs, withIntermediateDirectories: true)
var cardCount = 0
var thumbCount = 0
for p in packs {
    let dirPath = "\(baseCards)/\(p.dir)"
    try! FileManager.default.createDirectory(atPath: dirPath, withIntermediateDirectories: true)
    renderThumbnail(pack: p, outPath: "\(baseThumbs)/\(p.stem).png")
    thumbCount += 1
    renderIntro(pack: p, outPath: "\(dirPath)/intro_card.png")
    renderOutro(pack: p, outPath: "\(dirPath)/outro_card.png")
    cardCount += 2
    for t in p.turns {
        renderTurnCard(pack: p, turn: t, outPath: "\(dirPath)/\(t.file)")
        cardCount += 1
    }
}
print("Generated \(thumbCount) Phase B2 1280x720 thumbnails + \(cardCount) broadcast 1920x1080 overlay PNGs ($0.00)")
