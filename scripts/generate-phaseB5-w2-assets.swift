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
    let trustStrip: String
    let introFooter: String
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

        roundRect(NSRect(x: 56, y: 612, width: 296, height: 54), radius: 14, fill: hex(0x132863), stroke: accent.withAlphaComponent(0.75), lw: 2.2)
        roundRect(NSRect(x: 76, y: 631, width: 16, height: 16), radius: 8, fill: hex(0x10B981))
        drawStr("FINTEKPRO", at: NSPoint(x: 106, y: 624), font: .systemFont(ofSize: 24, weight: .black), color: .white)
        drawStr("ACADEMY", at: NSPoint(x: 248, y: 627), font: .systemFont(ofSize: 18, weight: .bold), color: hex(0x10B981))

        let badge = "NISM SERIES XV • RESEARCH ANALYST"
        let bFont = NSFont.systemFont(ofSize: 21, weight: .black)
        let bW = measure(badge, font: bFont).width + 52
        roundRect(NSRect(x: 1224 - bW, y: 612, width: bW, height: 54), radius: 14, fill: hex(0xF59E0B, alpha: 0.16), stroke: hex(0xF59E0B, alpha: 0.85), lw: 2.2)
        drawStr(badge, at: NSPoint(x: 1224 - bW + 26, y: 626), font: bFont, color: hex(0xFCD34D))

        let pillText = "CH \(pack.chNum)  •  \(pack.weightLabel)  •  2026"
        let pillFont = NSFont.systemFont(ofSize: 25, weight: .black)
        let pillW = measure(pillText, font: pillFont).width + 56
        roundRect(NSRect(x: 56, y: 516, width: pillW, height: 58), radius: 14, fill: accent)
        drawStr(pillText, at: NSPoint(x: 84, y: 530), font: pillFont, color: hex(0x061028))

        let f1 = fit(pack.thumbLine1, maxW: 1160, maxS: 86, minS: 56, weight: .black)
        drawStr(pack.thumbLine1, at: NSPoint(x: 56, y: 382), font: f1, color: .white)
        let f2 = fit(pack.thumbLine2, maxW: 1160, maxS: 82, minS: 52, weight: .black)
        drawStr(pack.thumbLine2, at: NSPoint(x: 56, y: 274), font: f2, color: accent)

        let sf = fit(pack.thumbSub, maxW: 1160, maxS: 30, minS: 22, weight: .bold)
        drawStr(pack.thumbSub, at: NSPoint(x: 56, y: 204), font: sf, color: hex(0xCBD5E1))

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

        let sText = "NISM SERIES XV  •  RESEARCH ANALYST (15-CH SYLLABUS)"
        let sFont = fit(sText, maxW: 960, maxS: 25, minS: 20, weight: .heavy)
        let sW = measure(sText, font: sFont).width
        roundRect(NSRect(x: 648, y: 718, width: sW + 56, height: 62), radius: 14, fill: hex(0xF59E0B, alpha: 0.16), stroke: hex(0xF59E0B, alpha: 0.8), lw: 2.5)
        drawStr(sText, at: NSPoint(x: 676, y: 733), font: sFont, color: hex(0xFCD34D))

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
        drawStr("Master NISM Series XV (Research Analyst)", at: NSPoint(x: 290, y: 610), font: .systemFont(ofSize: 60, weight: .black), color: .white)
        drawStr("Complete 15/15 Syllabus, Worked Numerics & 2026 SEBI RAASB LMS", at: NSPoint(x: 290, y: 534), font: .systemFont(ofSize: 31, weight: .semibold), color: hex(0xCBD5E1))

        roundRect(NSRect(x: 290, y: 400, width: 640, height: 90), radius: 20, fill: accent)
        drawStr("partner.fintekpro.com", at: NSPoint(x: 346, y: 424), font: .systemFont(ofSize: 42, weight: .black), color: hex(0x061028))

        roundRect(NSRect(x: 960, y: 400, width: 670, height: 90), radius: 20, fill: hex(0x132863), stroke: hex(0xFFFFFF, alpha: 0.25), lw: 2.5)
        drawStr("Subscribe: @fintekpro  •  Ch \(pack.chNum) Complete", at: NSPoint(x: 996, y: 429), font: .systemFont(ofSize: 30, weight: .bold), color: .white)

        drawStr("Disclaimer: Educational material only. Equity & commodity investments carry market risk. Verify latest SEBI/CBDT circulars.", at: NSPoint(x: 290, y: 274), font: .systemFont(ofSize: 22, weight: .medium), color: hex(0x94A3B8))
    }, outPath: outPath)
}

func renderTurnCard(pack: ChapterPack, turn: CardTurn, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)
        let cardOnLeft = (turn.file == "card_t02.png" || turn.file == "card_t06.png")

        let hdrText = "NISM SERIES XV (RA)  •  CH \(pack.chNum): \(pack.chTitle)"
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
        drawStr("NISM Series XV  |  Ch \(pack.chNum)", at: NSPoint(x: badgeX + 32, y: 204), font: .systemFont(ofSize: 19, weight: .semibold), color: hex(0xCBD5E1))

        drawStr("© FINTEKPRO.COM • EDUCATIONAL ONLY", at: NSPoint(x: 1528, y: 24), font: .systemFont(ofSize: 16, weight: .bold), color: hex(0xE2E8F0, alpha: 0.62))
    }, outPath: outPath)
}

let baseCards = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/phaseB5-w2-cards"
let baseThumbs = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/thumbnails"

let packs: [ChapterPack] = [
    ChapterPack(
        dir: "xv_ch01", stem: "NISM_XV_Ch01_Research_Analyst_Profession_Buy_Sell_Side_16x9_v01",
        chNum: "01", weightLabel: "1 MARK",
        chTitle: "RESEARCH ANALYST PROFESSION",
        thumbLine1: "RESEARCH ANALYST", thumbLine2: "BUY vs SELL SIDE",
        thumbSub: "Sell-Side vs Buy-Side vs Independent • Primary/Secondary • UPSI Ethics",
        subtitle: "Sell-Side vs Buy-Side vs Independent RAs • Primary & Secondary Research • Ethical Walls",
        trustStrip: "UPDATED 15-CH SERIES XV SYLLABUS  •  CH 01  •  2-MIN REVISION",
        introFooter: "NISM Series XV (15-Chapter Blueprint)  •  Research Analyst Profession  |  partner.fintekpro.com",
        accentHex: 0x38BDF8,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • ROLES", headline: "Sell, Buy & Independent", formulaOrKey: "Three Institutional Research Analyst Mandates", bullets: ["Sell-Side: Broking & IB Client Reports", "Buy-Side: Internal AMC/AIF/PMS Alpha", "Independent: Pure Fee-Only Subscription"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "MANDATE MAP", headline: "Who Pays the Analyst?", formulaOrKey: "Sell-Side (Public)  |  Buy-Side (Proprietary)  |  Indep (Fee)", bullets: ["Sell-Side: Publishes Targets for Broking Flow", "Buy-Side: Exclusive Ideas for Fund Managers", "Independent: Zero IB/Broking Conflict of Interest"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • SOURCES", headline: "Primary vs Secondary", formulaOrKey: "Combining Filings With Ground Reality", bullets: ["Secondary: Annual Reports, SEBI & RBI Data", "Primary: Plant Visits & Channel Checks", "Core Traits: Skepticism & Integrity"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "ANALYST DNA", headline: "Verify Beyond Headlines", formulaOrKey: "Audited Filings + Field Checks = Institutional Conviction", bullets: ["Secondary: AR, Exchange Filings, Credit Ratings", "Primary: Mgmt Calls, Factory & Dealer Checks", "Qualities: Curiosity, Skepticism & Ethics"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • ETHICS", headline: "UPSI & Chinese Walls", formulaOrKey: "SEBI PIT & RA Ethical Boundaries", bullets: ["Zero Solicitation of Inside Info (UPSI)", "Strict Research vs Investment Banking Wall", "Documented Public-Disclosure Discipline"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "COMPLIANCE", headline: "Never Trade on UPSI", formulaOrKey: "Public Facts Only  |  Chinese Walls  |  Zero Rumors", bullets: ["Never Solicit or Act on Non-Public UPSI", "Separate Research Desks From IB Mandates", "Log Mgmt Interactions Objectively"]),
        ]
    ),
    ChapterPack(
        dir: "xv_ch04", stem: "NISM_XV_Ch04_Fundamentals_of_Research_TopDown_BottomUp_16x9_v01",
        chNum: "04", weightLabel: "5 MARKS",
        chTitle: "FUNDAMENTALS OF RESEARCH",
        thumbLine1: "RESEARCH METHODS", thumbLine2: "TOP-DOWN & EIC",
        thumbSub: "Top-Down EIC vs Bottom-Up • Fundamental vs Quant • 4-Stage Process",
        subtitle: "Top-Down (EIC) vs Bottom-Up • Fundamental vs Technical vs Quant • 4-Stage Research Cycle",
        trustStrip: "UPDATED 15-CH SERIES XV SYLLABUS  •  5 MARKS  •  2-MIN REVISION",
        introFooter: "NISM Series XV (15-Chapter Blueprint)  •  Core Research Methodology  |  partner.fintekpro.com",
        accentHex: 0xA855F7,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 5 MARKS", headline: "Top-Down vs Bottom-Up", formulaOrKey: "Macro EIC Funnel vs Stock-First Picking", bullets: ["Top-Down: Economy → Industry → Company", "Bottom-Up: Moat & Balance Sheet First", "How Institutional Desks Blend Both"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "EIC FUNNEL", headline: "Two Paths to Alpha", formulaOrKey: "Top-Down = Macro Tailwind  |  Bottom-Up = Pure Moat", bullets: ["EIC: GDP/Rates → Winning Sector → Leader", "Bottom-Up: High ROCE & Clean Books First", "Ignores Short-Term Macro Market Noise"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • PARADIGMS", headline: "Fundamental vs Quant", formulaOrKey: "Three Core Investment Research Lenses", bullets: ["Fundamental: Cash Flows & Intrinsic Value", "Technical: Price Trends & Volume Timing", "Quantitative: Factor & Statistical Models"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "3 LENSES", headline: "Value, Timing & Factors", formulaOrKey: "Fundamental (What)  |  Technical (When)  |  Quant (Scale)", bullets: ["Fundamental: Long-Term Earnings & Governance", "Technical: Charts & Momentum Entry/Exit", "Quant: Systematic Multi-Stock Bias Removal"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • WORKFLOW", headline: "4-Stage Research Process", formulaOrKey: "From Idea Discovery to Active Tracking", bullets: ["1. Data Gathering (Qual + Quant)", "2. 3-Statement Model & Peer Comps", "3–4. Valuation & Quarterly Monitoring"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "4 STAGES", headline: "Institutional Workflow", formulaOrKey: "Gather → Model → Value (MoS) → Monitor Triggers", bullets: ["Stage 1–2: Qual/Quant Inputs + 3-Stmt Model", "Stage 3: Intrinsic Value + Margin of Safety", "Stage 4: Track Earnings & Thesis Breakers"]),
        ]
    ),
    ChapterPack(
        dir: "xv_ch05", stem: "NISM_XV_Ch05_Economic_Analysis_GDP_Inflation_RBI_Fiscal_16x9_v01",
        chNum: "05", weightLabel: "5 MARKS",
        chTitle: "ECONOMIC ANALYSIS & RBI POLICY",
        thumbLine1: "MACRO ANALYSIS", thumbLine2: "GDP, CPI & RBI",
        thumbSub: "GDP = C+I+G+(X−M) • PMI >50 • RBI 4%±2% CPI • Twin Deficits & FX",
        subtitle: "Real GDP & PMI • RBI MPC 4% ± 2% Inflation Targeting • Fiscal/CAD Twin Deficits & FX",
        trustStrip: "UPDATED 15-CH SERIES XV SYLLABUS  •  5 MARKS  •  2-MIN REVISION",
        introFooter: "NISM Series XV (15-Chapter Blueprint)  •  Macroeconomics & Policy  |  partner.fintekpro.com",
        accentHex: 0x10B981,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 5 MARKS", headline: "GDP, PMI & Cycles", formulaOrKey: "GDP = C + I + G + (X − M)", bullets: ["Real vs Nominal GDP (GDP Deflator)", "PMI >50 Expansion & IIP Factory Output", "Expansion → Peak → Contraction → Trough"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "OUTPUT GAUGE", headline: "Real Growth & Cycles", formulaOrKey: "Real GDP = Nominal GDP ÷ Deflator  |  PMI >50 = Growth", bullets: ["Expenditure Equation: C + I + G + Net Exports", "PMI & IIP Give Early High-Frequency Signals", "4 Phases: Expansion, Peak, Contraction, Trough"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • RBI MPC", headline: "CPI Target & Rate Tools", formulaOrKey: "Headline CPI 4% ± 2%  (2%–6% Band)", bullets: ["CPI Retail vs WPI Wholesale Inflation", "Policy Rate: Repo, SDF & MSF Corridor", "Liquidity Tools: CRR, SLR & OMO Bond Sales"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "MONETARY TOOLS", headline: "How RBI Cools Inflation", formulaOrKey: "Higher Repo + CRR/SLR + OMO Sales = Tight Liquidity", bullets: ["MPC Mandated Band: 4% ± 2% Headline CPI", "Repo Hike Lifts Bank Borrowing & Bond Yields", "OMO Bond Sales Drain Excess Banking Cash"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • DEFICITS", headline: "Twin Deficits & FX", formulaOrKey: "Fiscal Deficit + CAD → Rupee & Sector Impact", bullets: ["Fiscal Deficit = Total Exp − Non-Debt Receipts", "Twin Deficit Pressures INR & Bond Yields", "USD/INR & Brent Crude Winners vs Losers"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SECTOR BETA", headline: "INR & Crude Sensitivity", formulaOrKey: "Weak INR Helps IT/Pharma  |  High Crude Hurts Paints/OMCs", bullets: ["High Fiscal Deficit Crowds Out Private Credit", "Fiscal + CAD = Twin Deficit INR Headwind", "Crude Spike Squeezes Airlines, Paints, Refiners"]),
        ]
    ),
    ChapterPack(
        dir: "xv_ch09", stem: "NISM_XV_Ch09_Corporate_Actions_Bonus_Split_Buyback_2026_16x9_v01",
        chNum: "09", weightLabel: "5 MARKS",
        chTitle: "CORPORATE ACTIONS & 2026 BUYBACKS",
        thumbLine1: "₹180 TERP &", thumbLine2: "2026 BUYBACK TAX",
        thumbSub: "1:1 Bonus vs 1:2 Split • TERP ₹180 • T+2 Bonus • Budget 2026 Buybacks",
        subtitle: "Bonus vs Stock Split • Worked TERP ₹180 • SEBI T+2 Bonus • Budget 2026 Buyback Tax",
        trustStrip: "UPDATED FOR UNION BUDGET 2026 (EFF. APR 1)  •  5 MARKS  •  WORKED NUMERIC",
        introFooter: "NISM Series XV • Budget 2026 Buyback Tax (CG 12.5% / Promoter 22%–30%) & SEBI T+2 Bonus  |  partner.fintekpro.com",
        accentHex: 0xF59E0B,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 5 MARKS", headline: "Bonus vs Stock Split", formulaOrKey: "₹1,000 Stock (FV ₹10) → Both Adjust to ₹500", bullets: ["1:1 Bonus: Reserves → Capital (FV Stays ₹10)", "1:2 Split: FV ₹10 → ₹5 (Reserves Unchanged)", "Zero Change in Market Cap or Wealth"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "BALANCE SHEET", headline: "FV & Reserves Test", formulaOrKey: "Bonus: FV Unchanged  |  Split: FV Halved (₹10 → ₹5)", bullets: ["1:1 Bonus Capitalizes Free Reserves to Equity", "1:2 Split Leaves Reserves 100% Untouched", "Both Cut Price ₹1,000 → ₹500; MCap Neutral"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • NUMERIC", headline: "Worked TERP & T+2 Rules", formulaOrKey: "1:4 Rights @ ₹100 on ₹200 Stock = ?", bullets: ["Weighted Average Ex-Rights Share Value", "SEBI T+1 Settlement: Ex-Date = Record Date", "SEBI Sept 2024: T+2 Bonus Share Trading"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED ₹180", headline: "TERP = ₹180 Exactly!", formulaOrKey: "TERP = (4 × ₹200 + 1 × ₹100) ÷ 5 = ₹900 ÷ 5 = ₹180", bullets: ["5 Post-Rights Shares Hold ₹900 Combined Value", "SEBI T+1 Rule: Ex-Date = Record Date", "Bonus Shares Trade on T+2 From Record Date"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • BUDGET 2026", headline: "2026 Buyback Tax & M&A", formulaOrKey: "Effective April 1, 2026: Deemed Dividend Reversed!", bullets: ["Public/Retail: Capital Gains on Net Gain", "Promoters: Anti-Arbitrage 22% / 30% Tax", "Mergers (Scale) vs Demergers (Value Unlock)"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "2026 TAX RULE", headline: "Dual-Track Buyback Tax", formulaOrKey: "Retail: 12.5% LTCG (>12m)  |  Promoters: 22% Corp / 30% Ind", bullets: ["Budget 2026 Reversed 2024 Deemed Dividend", "Net Gain = Buyback Price − Cost of Acquisition", "Mergers Scale Up | Demergers Unlock Pure Play"]),
        ]
    ),
    ChapterPack(
        dir: "xv_ch11", stem: "NISM_XV_Ch11_Commodities_CostOfCarry_Contango_MCX_16x9_v01",
        chNum: "11", weightLabel: "5 MARKS",
        chTitle: "COMMODITIES & COST OF CARRY",
        thumbLine1: "COMMODITIES", thumbLine2: "CONTANGO & MCX",
        thumbSub: "Hard vs Soft • F = S·e^((r+u−y)T) • Convenience Yield • Contango vs Backwardation",
        subtitle: "Hard vs Soft Commodities • Cost-of-Carry & Convenience Yield • Contango vs Backwardation",
        trustStrip: "NEW 15-CH SERIES XV SYLLABUS CHAPTER  •  5 MARKS  •  WORKED NUMERIC",
        introFooter: "NISM Series XV (New Ch 11)  •  MCX/NCDEX & Commodity Curve Pricing  |  partner.fintekpro.com",
        accentHex: 0xFB923C,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • NEW 5 MARKS", headline: "Hard vs Soft & MCX", formulaOrKey: "Global Benchmarks + USD/INR = Domestic MCX Price", bullets: ["Hard: Crude, NatGas, Gold, Silver, Copper", "Soft/Agri: Cotton, Soybean, Spices (NCDEX)", "OPEC Cuts, China Demand & Monsoon Cycles"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "ASSET MAP", headline: "Indian Commodity Drivers", formulaOrKey: "MCX Price = Global Spot (COMEX/Brent) × USD/INR + Duty", bullets: ["Hard: Energy & Metals (Industrial + Precious)", "Soft: Weather-Driven Agricultural Crops", "OPEC Quotas & INR Moves Reprice MCX Daily"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • FORMULA", headline: "Cost of Carry & Yield (y)", formulaOrKey: "F = S × e^((r + u − y) × T)", bullets: ["r = Financing Interest | u = Storage & Insurance", "y = Non-Monetary Convenience Yield", "Scarcity Spikes Physical Possession Premium"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "CARRY MODEL", headline: "Convenience Yield Rule", formulaOrKey: "Low Inventory → High y  |  Surplus Inventory → y ≈ 0", bullets: ["Physical Holding Costs: Interest r + Storage u", "Convenience Yield y Prevents Factory Stock-Out", "Inverse Link Between Inventory & Yield y"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • CURVES", headline: "Contango vs Backwardation", formulaOrKey: "F > S (Contango)  vs  F < S (Backwardation)", bullets: ["Upward vs Inverted Futures Curve", "Roll Yield Impact for Long Futures/ETFs", "Worked Carry Check: ₹6,000 Spot @ +6% (6m)"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED ₹6,180", headline: "Roll Yield & Curve Logic", formulaOrKey: "Contango: ₹6,000 × 1.03 ≈ ₹6,180 (Negative Roll Yield)", bullets: ["Contango (r+u > y): Surplus, F > S, −Roll Yield", "Backwardation (y > r+u): Scarcity, F < S, +Roll", "Worked Check: 6% Net Carry × 0.5yr = +₹180"]),
        ]
    ),
    ChapterPack(
        dir: "xv_ch13", stem: "NISM_XV_Ch13_Good_Research_Report_SEBI_Reg19_Reg20_16x9_v01",
        chNum: "13", weightLabel: "5 MARKS",
        chTitle: "GOOD RESEARCH REPORT (REG 19–20)",
        thumbLine1: "RESEARCH REPORT", thumbLine2: "SEBI REG 19 & 20",
        thumbSub: "Report Anatomy • Reg 20(1)-(4) 3-Yr Chart & Corroboration • Reg 19 AI Disclosures",
        subtitle: "Institutional Report Anatomy • SEBI RA Reg 20(1)–(4) Standards • Reg 19 AI & Conflicts",
        trustStrip: "UPDATED FOR SEBI RA 2025–2026 MASTER CIRCULAR  •  5 MARKS  •  2-MIN REVISION",
        introFooter: "NISM Series XV • SEBI (RA) Reg 19 & Reg 20(1)–(4) Corroboration & AI Disclosure  |  partner.fintekpro.com",
        accentHex: 0x14B8A6,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 5 MARKS", headline: "Gold-Standard Anatomy", formulaOrKey: "Decision-Ready Structure in Under 3 Minutes", bullets: ["Summary Box: Rating, Target, Horizon, Benchmark", "Thesis, Peer Positioning & Governance Check", "3-Statement Model, Valuation & Downside Risks"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "BLUEPRINT", headline: "Institutional Report Box", formulaOrKey: "Rating + Target + Upside + Thesis + Sensitivity + Risks", bullets: ["Header: Clear Rating, Horizon & Index Benchmark", "Core: Moat, Peers, Governance & 3-Stmt Forecasts", "Close: Valuation Table & Explicit Thesis Breakers"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • REG 20", headline: "SEBI Reg 20(1)–(4) Rules", formulaOrKey: "Mandatory Content, Charts & Anti-Tip Guardrail", bullets: ["Uniform Rating Definitions + Horizon + Benchmark", "Reg 20(3): 3-Yr Daily Closing Price Chart", "Reg 20(4): Corroboration Bans Casual App Tips"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "REG 20 MANDATE", headline: "3-Yr Chart & Corroboration", formulaOrKey: "≥1 Yr Coverage → Up to 3-Yr Daily Closing Price Graph", bullets: ["Reg 20(1)–(2): Reliable Data & Uniform Labels", "Reg 20(3): Daily Price Chart Mandatory ≥1 Yr", "Reg 20(4): No Tips Without Backing Research Data"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • REG 19", headline: "Conflicts, AI & Hygiene", formulaOrKey: "Reg 19 Ownership + 2026 AI Disclosure + Fact vs Opinion", bullets: ["≥1% Ownership & 12-Month Compensation Rules", "Mandatory Disclosure of AI Tools Used", "Plain Prose: Separate Facts From Opinion"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "REG 19 HYGIENE", headline: "Zero Conflicts or Hype", formulaOrKey: "Disclose ≥1% Stake + 12m IB Fees + AI Tool Extent", bullets: ["Reg 19: Financial Interests & IB Relationships", "2025–26 Rule: Explicit AI Disclosure & Liability", "Fact vs Opinion Clarity | Zero Guaranteed Returns"]),
        ]
    ),
]

let fm = FileManager.default
try! fm.createDirectory(atPath: baseThumbs, withIntermediateDirectories: true)

var totalCards = 0
for pack in packs {
    let dirPath = "\(baseCards)/\(pack.dir)"
    try! fm.createDirectory(atPath: dirPath, withIntermediateDirectories: true)
    renderThumbnail(pack: pack, outPath: "\(baseThumbs)/\(pack.stem).png")
    renderIntro(pack: pack, outPath: "\(dirPath)/intro.png")
    renderOutro(pack: pack, outPath: "\(dirPath)/outro.png")
    totalCards += 2
    for turn in pack.turns {
        renderTurnCard(pack: pack, turn: turn, outPath: "\(dirPath)/\(turn.file)")
        totalCards += 1
    }
    print("PACK_OK \(pack.dir) (thumb + 8 transparent 1920x1080 PNGs)")
}
print("DONE totalThumbs=\(packs.count) totalCards=\(totalCards)")
