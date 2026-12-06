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
        drawStr("100 Practice Questions, Caselets & 2026 SEBI RAASB Readiness LMS", at: NSPoint(x: 290, y: 534), font: .systemFont(ofSize: 31, weight: .semibold), color: hex(0xCBD5E1))

        roundRect(NSRect(x: 290, y: 400, width: 640, height: 90), radius: 20, fill: accent)
        drawStr("partner.fintekpro.com", at: NSPoint(x: 346, y: 424), font: .systemFont(ofSize: 42, weight: .black), color: hex(0x061028))

        roundRect(NSRect(x: 960, y: 400, width: 670, height: 90), radius: 20, fill: hex(0x132863), stroke: hex(0xFFFFFF, alpha: 0.25), lw: 2.5)
        drawStr("Subscribe: @fintekpro  •  Ch \(pack.chNum) Complete", at: NSPoint(x: 996, y: 429), font: .systemFont(ofSize: 30, weight: .bold), color: .white)

        drawStr("Disclaimer: Educational material only. Equity research & securities investments carry market risk. Verify latest SEBI/RAASB circulars.", at: NSPoint(x: 290, y: 274), font: .systemFont(ofSize: 22, weight: .medium), color: hex(0x94A3B8))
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

let baseCards = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/phaseB5-cards"
let baseThumbs = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/thumbnails"

let packs: [ChapterPack] = [
    ChapterPack(
        dir: "xv_ch06", stem: "NISM_XV_Ch06_Industry_Analysis_Porter_BCG_16x9_v01",
        chNum: "06", weightLabel: "8 MARKS",
        chTitle: "INDUSTRY ANALYSIS & MOATS",
        thumbLine1: "INDUSTRY ANALYSIS", thumbLine2: "PORTER 5 & BCG",
        thumbSub: "Michael Porter's 5 Forces • PESTLE & SCP • BCG Matrix • Industry Life Cycle",
        subtitle: "Porter's 5 Forces • PESTLE & SCP • BCG Matrix • Cyclical vs Defensive Life Cycles",
        trustStrip: "UPDATED 15-CH SERIES XV SYLLABUS  •  8 MARKS  •  2-MIN REVISION",
        introFooter: "NISM Series XV (15-Chapter Blueprint)  •  Top-Down Sector Analysis  |  partner.fintekpro.com",
        accentHex: 0x38BDF8,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 8 MARKS", headline: "Porter's Five Forces", formulaOrKey: "Gauging Structural Industry Profitability", bullets: ["Entry Barriers & Substitute Threats", "Buyer vs Supplier Bargaining Power", "Competitive Rivalry & ROCE Durability"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "STRUCTURAL EDGE", headline: "5 Forces Protect ROCE", formulaOrKey: "High Entry Barriers + Low Buyer Power = High ROCE", bullets: ["1–2: New Entrants & Threat of Substitutes", "3–4: Buyer & Supplier Bargaining Power", "5: Rivalry Intensity Sets Pricing Margins"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • FRAMEWORKS", headline: "PESTLE, SCP & BCG Matrix", formulaOrKey: "Top-Down Sector Screening Toolkit", bullets: ["6 Macro Dimensions of PESTLE", "Structure → Conduct → Performance", "BCG Growth-Share Quadrant Strategy"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "BCG & SCP", headline: "Stars, Cows, ? & Dogs", formulaOrKey: "Stars (Hi/Hi)  |  Cash Cows (Lo Growth / Hi Share)", bullets: ["PESTLE: Political, Econ, Social, Tech, Legal, Env", "SCP: Market Concentration Drives Margins", "Question Marks: Selective Bet | Dogs: Divest"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • CYCLES", headline: "Life Cycle & Cyclicality", formulaOrKey: "4 Industry Stages + GDP Sensitivity", bullets: ["Pioneering → Growth → Maturity → Decline", "Cyclical Autos/Metals vs Defensive FMCG", "Secular Structural Compounders"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SECTOR CYCLES", headline: "4-Stage Industry Cycle", formulaOrKey: "Pioneering → Growth → Maturity (Peak) → Decline", bullets: ["Cyclicals: Autos & Metals Swing With GDP", "Defensives: FMCG & Pharma Hold in Slumps", "Secular: Structural Multi-Year Compounding"]),
        ]
    ),
    ChapterPack(
        dir: "xv_ch07", stem: "NISM_XV_Ch07_Company_Business_Governance_Moats_16x9_v01",
        chNum: "07", weightLabel: "6 MARKS",
        chTitle: "MOATS & GOVERNANCE RED FLAGS",
        thumbLine1: "ECONOMIC MOATS", thumbLine2: "& GOVERNANCE FLAGS",
        thumbSub: "5 Moat Sources • SEBI LODR Board (50% Indep) • RPTs & Promoter Pledge Alarms",
        subtitle: "Economic Moats & SWOT • SEBI LODR Independent Directors • Forensic Governance Red Flags",
        trustStrip: "SEBI LODR GOVERNANCE & FORENSIC CHECKLIST  •  6 MARKS  •  2-MIN",
        introFooter: "Qualitative Equity Research & SEBI LODR Governance Mastery  |  partner.fintekpro.com",
        accentHex: 0x10B981,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • MOAT ANALYSIS", headline: "Durable Economic Moats", formulaOrKey: "Sustaining ROE Above Cost of Capital", bullets: ["Temporary Spike vs Structural Moat", "5 Core Competitive Moat Sources", "SWOT & Inflation Pricing Power"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "5 MOAT PILLARS", headline: "5 Sources of Economic Moat", formulaOrKey: "Cost • Switching • Network • Brand/IP • Scale", bullets: ["Shields ROE > Cost of Equity for 10+ Yrs", "Validate via Customer Concentration Checks", "True Moat Passes Raw-Material Inflation"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • SEBI LODR", headline: "Board & Audit Governance", formulaOrKey: "SEBI LODR Independent Director Quotas", bullets: ["1/3rd vs 1/2 Independent Board Rule", "Audit Committee 2/3rd Independence", "Arm's-Length Related-Party Scrutiny"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SEBI LODR NORMS", headline: "Board Independence Rules", formulaOrKey: "Non-Exec Chair: ≥1/3 Indep  |  Exec Chair: ≥1/2 Indep", bullets: ["Audit Committee: Minimum 2/3rd Independent", "Scrutinizes Related-Party Transactions (RPTs)", "Protects Minority Shareholders From Leakage"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • FORENSIC CHECK", headline: "Annual Report Red Flags", formulaOrKey: "5 Governance Alarms to Avoid Value Traps", bullets: ["Promoter Pledging & Auditor Exits", "Related-Party Loans & Qualified Audits", "Receivables Outpacing Sales Growth"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "RED FLAG MATRIX", headline: "5 Classic Governance Alarms", formulaOrKey: "Pledge >30% • Auditor Exit • RPT Loans • Recv Surge", bullets: ["Qualified Audit Opinions Signal Risk", "Receivables Growing >> Revenue = Fictitious?", "Always Audit Footnotes & MD&A First"]),
        ]
    ),
    ChapterPack(
        dir: "xv_ch08", stem: "NISM_XV_Ch08_Financial_Analysis_DuPont_CCC_16x9_v01",
        chNum: "08", weightLabel: "12 MARKS",
        chTitle: "FINANCIAL ANALYSIS & DUPONT",
        thumbLine1: "DUPONT ROE 18%", thumbLine2: "& 50-DAY CCC MATH",
        thumbSub: "3-Step DuPont Numeric • Cash Conversion Cycle • CFO/EBITDA Earnings Quality",
        subtitle: "3-Step DuPont ROE (18.0%) • Cash Conversion Cycle (50d) • CFO/EBITDA & Interest Coverage",
        trustStrip: "12-MARK CORE QUANT HUB  •  2 WORKED NUMERICS  •  2-MIN",
        introFooter: "NISM Series XV Ch 8 (12 Marks)  •  Ind AS Ratio & Cash Flow Forensics  |  partner.fintekpro.com",
        accentHex: 0xF59E0B,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 12-MARK HUB", headline: "3-Step DuPont ROE", formulaOrKey: "Net Margin 10% × Turn 1.2× × Leverage 1.5×", bullets: ["Decomposing True Drivers of ROE", "Operating Efficiency vs Debt Risk", "Exact Worked DuPont Calculation"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC 1", headline: "DuPont ROE = 18.0%", formulaOrKey: "ROE = 10% (NPM) × 1.2 (AT) × 1.5 (EM) = 18.0%", bullets: ["Net Margin Measures Pricing & Cost Control", "Asset Turnover Measures Capital Efficiency", "Check If Leverage Masks Weak Operations"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • WORKING CAP", headline: "Cash Conversion Cycle", formulaOrKey: "DIO 60d + DSO 45d − DPO 55d → Exact CCC?", bullets: ["Measuring Cash Locked in Operations", "Inventory, Receivables & Payables Days", "Why Negative CCC Is an Institutional Moat"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC 2", headline: "CCC = 50 Cash Days", formulaOrKey: "CCC = 60 (DIO) + 45 (DSO) − 55 (DPO) = 50 Days", bullets: ["50 Days of Cash Funded by Working Capital", "Rising DSO or DIO Signals Liquidity Stress", "Negative CCC = Suppliers Fund Your Growth"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • IND AS QUALITY", headline: "Earnings Quality & Solvency", formulaOrKey: "CFO/EBITDA Conversion & Interest Coverage", bullets: ["Why PAT Alone Can Mislead Analysts", "Free Cash Flow After Capex Check", "EBIT / Interest Safety Threshold"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "CASH FLOW CHECK", headline: "CFO/EBITDA ≥ 70–80%", formulaOrKey: "Healthy: CFO/EBITDA ≥ 70%  |  EBIT/Int > 3×", bullets: ["Positive Free Cash Flow Confirms Profit", "Positive PAT + Negative CFO = Accrual Trap", "Interest Coverage < 2× Flags Debt Distress"]),
        ]
    ),
    ChapterPack(
        dir: "xv_ch10", stem: "NISM_XV_Ch10_Valuation_DCF_DDM_Multiples_16x9_v01",
        chNum: "10", weightLabel: "12 MARKS",
        chTitle: "DCF, DDM & RELATIVE VALUATION",
        thumbLine1: "VALUATION: ₹250 DDM", thumbLine2: "DCF, WACC & EV/EBITDA",
        thumbSub: "Gordon DDM Numeric (₹250) • FCFF/WACC vs FCFE/Ke • PEG, EV/EBITDA & P/B-ROE",
        subtitle: "Gordon Growth DDM (₹250) • FCFF@WACC vs FCFE@Ke • P/E, PEG, EV/EBITDA, P/B-ROE & SOTP",
        trustStrip: "12-MARK VALUATION CORE  •  WORKED DDM NUMERIC  •  2-MIN",
        introFooter: "Intrinsic DCF/DDM & Relative Valuation Multiples Mastery  |  partner.fintekpro.com",
        accentHex: 0xA855F7,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 12-MARK HUB", headline: "Gordon Growth DDM", formulaOrKey: "D₁ = ₹15, Ke = 12%, g = 6% → Intrinsic Value?", bullets: ["Constant-Growth Dividend Valuation", "Why Next Year's D₁ Is Mandatory", "Strict Condition: Growth g < Ke"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "WORKED NUMERIC", headline: "Intrinsic Value = ₹250", formulaOrKey: "P₀ = D₁ / (Ke − g) = ₹15 / (0.12 − 0.06) = ₹250", bullets: ["Use D₁ = D₀(1+g), Never Historical D₀", "Model Breaks Whenever g ≥ Cost of Equity", "Best for Mature, Steady Dividend Payers"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • DCF MATCHING", headline: "FCFF vs FCFE Discounting", formulaOrKey: "Matching Cash Flows to WACC vs Ke", bullets: ["Who Owns FCFF vs Who Owns FCFE?", "Enterprise Value to Equity Value Bridge", "Avoiding the Classic Discount-Rate Trap"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "DCF DISCIPLINE", headline: "FCFF → WACC | FCFE → Ke", formulaOrKey: "EV = PV(FCFF @ WACC)  →  Equity = EV − Net Debt", bullets: ["FCFF Belongs to Debt + Equity → Use WACC", "FCFE Belongs Only to Equity → Use Ke", "Never Discount FCFF at Ke (Exam Trap!)"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • MULTIPLES", headline: "Sector Relative Multiples", formulaOrKey: "P/E, PEG, EV/EBITDA, P/B & SOTP Rules", bullets: ["PEG < 1 for Growth at Reasonable Price", "Capital-Structure Neutral EV/EBITDA", "Banks/NBFCs (P/B) & Conglomerates (SOTP)"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "MULTIPLE MATRIX", headline: "Right Multiple by Sector", formulaOrKey: "GARP: PEG < 1  |  Capex: EV/EBITDA  |  Banks: P/B", bullets: ["EV/EBITDA Strips Leverage & Depreciation", "Banks/NBFCs: Pair Price/Book With ROE", "Conglomerates: Sum-of-the-Parts (SOTP)"]),
        ]
    ),
    ChapterPack(
        dir: "xv_ch14", stem: "NISM_XV_Ch14_SEBI_RA_Regulations_RAASB_2026_16x9_v01",
        chNum: "14", weightLabel: "10 MARKS",
        chTitle: "SEBI RAASB & 2026 RA RULES",
        thumbLine1: "SEBI RA 2026 RULES", thumbLine2: "RAASB • ₹1.51L • AI",
        thumbSub: "BSE RAASB Deposits (₹1L–₹10L) • ₹1.51L Cap • AI Disclosure • MITC • 30d/5d Rule",
        subtitle: "SEBI RA 3rd Amendment (Dec 2024 & 2025–26): BSE RAASB • ₹1.51L Cap • AI/MITC • Reg 16 30d/5d",
        trustStrip: "2024–2026 SEBI RAASB OVERHAUL UPDATED  •  10 MARKS  •  2-MIN",
        introFooter: "Updated for SEBI (RA) 3rd Amendment (Dec 16, 2024) & Jan 2025–26 RAASB Guidelines  |  partner.fintekpro.com",
        accentHex: 0xEF4444,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 2026 OVERHAUL", headline: "BSE RAASB & Deposit Slabs", formulaOrKey: "Dec 16, 2024 SEBI (RA) Third Amendment", bullets: ["Abolished ₹1L / ₹25L Legacy Net Worth", "Lien-Marked Deposit to BSE RAASB", "Client-Tiered Slabs & Apr 30 Revision"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "RAASB DEPOSITS", headline: "₹1L / ₹2L / ₹5L / ₹10L Slabs", formulaOrKey: "≤150: ₹1L | 151–300: ₹2L | 301–1K: ₹5L | >1K: ₹10L", bullets: ["BSE Acts as RAASB Supervisory Body", "Deposit Held Under Lien (FD / Liquid MF)", "Revise Slab by April 30 Each Financial Year"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • 2025–26 NORMS", headline: "Fee Cap, MITC, AI & Models", formulaOrKey: "₹1.51L Family Cap + AI Tool Accountability", bullets: ["Max Fee & Advance Limit for Retail/HUF", "Mandatory MITC & Explicit Client Consent", "AI Disclosures & Model Portfolio Audits"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "SEBI RA 2025–26", headline: "₹1.51L Cap, MITC & AI Rules", formulaOrKey: "Max ₹1,51,000 / Family / Yr  |  Max 1-Yr Advance", bullets: ["MITC + Explicit Consent Mandatory for Retail", "Disclose AI Tools; Human RA Bears 100% Liability", "Model Portfolios Require Independent Audit"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • REG 16 BLACKOUT", headline: "Personal Trading & Conflicts", formulaOrKey: "30-Day Pre / 5-Day Post Report Window", bullets: ["Preventing Front-Running & Contrary Trades", "1% Ownership & Banking Disclosures", "SEBI PIT & PFUTP Prohibitions"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "REGULATION 16", headline: "30d Pre / 5d Post Blackout", formulaOrKey: "No Personal Trade: 30d BEFORE & 5d AFTER Report", bullets: ["Strictly Barred From Contrary Trading", "Disclose ≥1% Holding & IB / MB Conflicts", "Zero Guaranteed-Return Promises (PIT/PFUTP)"]),
        ]
    ),
    ChapterPack(
        dir: "xv_ch15", stem: "NISM_XV_Ch15_Technical_Analysis_Candles_RSI_MACD_16x9_v01",
        chNum: "15", weightLabel: "15 MARKS • #1 WEIGHT",
        chTitle: "TECHNICAL ANALYSIS & INDICATORS",
        thumbLine1: "TECHNICAL ANALYSIS", thumbLine2: "15 MARKS • #1 WEIGHT",
        thumbSub: "Dow Theory • Hammer/Engulfing • H&S Reversals • Golden Cross, RSI 70/30 & MACD",
        subtitle: "Dow Theory & Candles • Reversal vs Continuation Patterns • Golden Cross, RSI, MACD & Bollinger",
        trustStrip: "#1 HIGHEST-WEIGHTAGE SERIES XV CHAPTER (15 MARKS)  •  2-MIN",
        introFooter: "NISM Series XV Ch 15 (15 Marks — Updated 15-Chapter Syllabus)  |  partner.fintekpro.com",
        accentHex: 0x06B6D4,
        turns: [
            CardTurn(file: "card_t01.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q1 • 15 MARKS (#1)", headline: "Dow Theory & Candlesticks", formulaOrKey: "Trend Structure, Volume & Candle Signals", bullets: ["3 Market Trends & Volume Confirmation", "Doji Indecision vs Hammer Reversal", "Bullish & Bearish Engulfing Candles"]),
            CardTurn(file: "card_t02.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "PRICE ACTION", headline: "Dow Pillars & Key Candles", formulaOrKey: "Price Discounts All • 3 Trends • Volume Confirms", bullets: ["Doji: Open ≈ Close (Market Indecision)", "Hammer: Long Lower Wick at Downtrend Low", "Engulfing: Full Body Reversal With Volume"]),
            CardTurn(file: "card_t03.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q2 • CHART PATTERNS", headline: "Reversal vs Continuation", formulaOrKey: "Head & Shoulders vs Flags & Triangles", bullets: ["Neckline Breakdowns on Rising Volume", "Double Tops & Double Bottoms", "Resistance Flipping Into New Support"]),
            CardTurn(file: "card_t04.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "PATTERN RULES", headline: "H&S Reversal vs Flag Pause", formulaOrKey: "Reversal: H&S / Double Top  |  Cont: Flag / Triangle", bullets: ["H&S Confirmed Only on Neckline Break + Vol", "Flags & Pennants Pause Before Trend Resumes", "Broken Resistance Polarity Flips to Support"]),
            CardTurn(file: "card_t05.png", speaker: "MEERA ASKS", isQuestion: true, tag: "Q3 • OSCILLATORS", headline: "MA Cross, RSI, MACD & BB", formulaOrKey: "50/200 Golden Cross, RSI 70/30 & 12-26-9", bullets: ["Golden Cross vs Death Cross Signals", "Overbought/Oversold & RSI Divergence", "MACD Signal Line & 20-Day ±2σ Bands"]),
            CardTurn(file: "card_t06.png", speaker: "ARJUN EXPLAINS", isQuestion: false, tag: "INDICATOR MATRIX", headline: "Golden Cross, RSI & MACD", formulaOrKey: "Golden: 50>200 MA  |  RSI: 70/30  |  MACD: 12-26-9", bullets: ["Death Cross: 50-DMA Drops Below 200-DMA", "RSI Divergence Signals Early Trend Exhaustion", "Bollinger Bands: 20-SMA ± 2 Standard Dev"]),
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
print("ALL_PHASE_B5_ASSETS_DONE: \(packs.count) thumbs + \(packs.count * 8) cards")
