import AppKit
import Foundation

enum ThumbStyle {
    case stamp2026
    case splitAB
    case formulaHero
}

enum DiagramKind {
    case pmsMatrix50vs25
    case hwmPeakCurve
    case ipsAllocationBars
    case twrrChainTimeline
    case pmsVsMfTaxTable
    case sebi2026GovernanceGrid
}

struct BeatCard {
    let file: String
    let sideLeft: Bool
    let speaker: String
    let isQuestion: Bool
    let segmentIdx: Int // 1, 2, or 3 for bottom 3-segment progress bar
    let tag: String
    let headline: String
    let keyBox: String
    let bullets: [String]
    let examTrap: String?
    let diagram: DiagramKind?
    let coldHookBanner: String? // Only for t01 zero-delay cold hook
}

struct QuizOutro {
    let question: String
    let options: [String]
    let footerHint: String
}

struct ShortSpec {
    let file: String
    let badge: String
    let hookLine1: String
    let hookLine2: String
    let formula: String
    let bullets: [String]
    let trapText: String
}

struct UnitPack {
    let dir: String
    let stem: String
    let unitNum: String
    let weightLabel: String
    let unitTitle: String
    let thumbStyle: ThumbStyle
    let thumbBadge: String
    let thumbLine1: String
    let thumbLine2: String
    let thumbSub: String
    let trustStrip: String
    let accentHex: UInt32
    let beats: [BeatCard]
    let quiz: QuizOutro
    let shortSpec: ShortSpec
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
        s -= 1.5
    }
    return NSFont.systemFont(ofSize: minS, weight: weight)
}

func drawStr(_ text: String, at pt: NSPoint, font: NSFont, color: NSColor) {
    (text as NSString).draw(at: pt, withAttributes: [.font: font, .foregroundColor: color])
}

func drawWrapped(_ text: String, in rect: NSRect, font: NSFont, color: NSColor, align: NSTextAlignment = .left) {
    let p = NSMutableParagraphStyle()
    p.alignment = align
    p.lineSpacing = 6
    (text as NSString).draw(in: rect, withAttributes: [.font: font, .foregroundColor: color, .paragraphStyle: p])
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

// MARK: - YT-SOP v2.0 True Vector Diagrams (Zero AI Credits, $0.00 Swift CoreGraphics)
func drawVectorDiagram(_ kind: DiagramKind, in box: NSRect, accent: NSColor) {
    roundRect(box, radius: 18, fill: hex(0x0B193D, alpha: 0.96), stroke: accent.withAlphaComponent(0.65), lw: 2.2)
    let x = box.origin.x
    let y = box.origin.y
    let w = box.width
    let h = box.height

    switch kind {
    case .pmsMatrix50vs25:
        // Side-by-side comparison cards: Standard PMS ₹50L vs 2026 PRIM ₹25L
        let colW = (w - 48) / 2.0
        roundRect(NSRect(x: x + 16, y: y + 18, width: colW, height: h - 36), radius: 14, fill: hex(0x132863), stroke: accent, lw: 2)
        drawStr("STANDARD PMS", at: NSPoint(x: x + 32, y: y + h - 58), font: .systemFont(ofSize: 20, weight: .black), color: accent)
        drawStr("₹50 LAKH", at: NSPoint(x: x + 32, y: y + h - 110), font: .systemFont(ofSize: 38, weight: .black), color: .white)
        drawStr("• Direct Stocks / Bonds / IPOs", at: NSPoint(x: x + 32, y: y + 66), font: .systemFont(ofSize: 18, weight: .bold), color: hex(0xCBD5E1))
        drawStr("• Derivatives ≤1.25× AUM (2026)", at: NSPoint(x: x + 32, y: y + 36), font: .systemFont(ofSize: 18, weight: .bold), color: hex(0xFCD34D))

        let rx = x + 32 + colW
        roundRect(NSRect(x: rx, y: y + 18, width: colW, height: h - 36), radius: 14, fill: hex(0x143330), stroke: hex(0x10B981), lw: 2)
        drawStr("NEW 2026 PRIM ROUTE", at: NSPoint(x: rx + 16, y: y + h - 58), font: .systemFont(ofSize: 20, weight: .black), color: hex(0x34D399))
        drawStr("₹25 LAKH", at: NSPoint(x: rx + 16, y: y + h - 110), font: .systemFont(ofSize: 38, weight: .black), color: .white)
        drawStr("• Direct MF Plans & ETFs Only", at: NSPoint(x: rx + 16, y: y + 66), font: .systemFont(ofSize: 18, weight: .bold), color: hex(0xCBD5E1))
        drawStr("• Effective Apr 1, 2027 (SEBI)", at: NSPoint(x: rx + 16, y: y + 36), font: .systemFont(ofSize: 18, weight: .bold), color: hex(0x6EE7B7))

    case .hwmPeakCurve:
        // Vector line chart showing HWM ₹120L dashed line, Y2 drawdown ₹90L, Y3 recovery ₹115L = ₹0 FEE!
        let p0 = NSPoint(x: x + 64, y: y + 92)    // Start ₹100L
        let p1 = NSPoint(x: x + 235, y: y + 174)  // Y1 Peak ₹120L (HWM)
        let p2 = NSPoint(x: x + 415, y: y + 58)   // Y2 Drawdown ₹90L
        let p3 = NSPoint(x: x + 595, y: y + 144)  // Y3 Recovery ₹115L (Below HWM!)

        // Dashed HWM ceiling line at y + 174
        let hwmLine = NSBezierPath()
        hwmLine.move(to: NSPoint(x: x + 36, y: y + 174))
        hwmLine.line(to: NSPoint(x: x + w - 28, y: y + 174))
        hwmLine.setLineDash([10, 6], count: 2, phase: 0)
        hex(0xF59E0B).setStroke(); hwmLine.lineWidth = 2.8; hwmLine.stroke()
        drawStr("HWM PEAK: ₹120L (NO FEE BELOW LINE)", at: NSPoint(x: x + 286, y: y + 186), font: .systemFont(ofSize: 17, weight: .black), color: hex(0xFCD34D))

        let path = NSBezierPath()
        path.move(to: p0); path.line(to: p1); path.line(to: p2); path.line(to: p3)
        accent.setStroke(); path.lineWidth = 5; path.stroke()

        let pts: [(NSPoint, String, NSColor, CGFloat, CGFloat)] = [
            (p0, "₹100L", hex(0xCBD5E1), -24, -32),
            (p1, "Y1: ₹120L", hex(0x34D399), -106, 12),
            (p2, "Y2: ₹90L", hex(0xF87171), -38, -32),
            (p3, "Y3: ₹115L (₹0 FEE)", hex(0xFCD34D), -80, -34),
        ]
        for (pt, lbl, col, dx, dy) in pts {
            roundRect(NSRect(x: pt.x - 8, y: pt.y - 8, width: 16, height: 16), radius: 8, fill: col)
            drawStr(lbl, at: NSPoint(x: pt.x + dx, y: pt.y + dy), font: .systemFont(ofSize: 17, weight: .black), color: col)
        }

    case .ipsAllocationBars:
        // Stacked horizontal bar: 70% Core + 20% Satellite + 10% Tactical + ±5% Corridor
        drawStr("CORE-SATELLITE & ±5% REBALANCING CORRIDOR", at: NSPoint(x: x + 24, y: y + h - 46), font: .systemFont(ofSize: 19, weight: .black), color: hex(0xFCD34D))
        let barY = y + 104
        let barW = w - 48
        roundRect(NSRect(x: x + 24, y: barY, width: barW * 0.65, height: 52), radius: 10, fill: accent)
        drawStr("CORE SAA (65%–70%)", at: NSPoint(x: x + 44, y: barY + 14), font: .systemFont(ofSize: 20, weight: .black), color: hex(0x061028))

        roundRect(NSRect(x: x + 24 + barW * 0.66, y: barY, width: barW * 0.22, height: 52), radius: 10, fill: hex(0xA855F7))
        drawStr("SATELLITE", at: NSPoint(x: x + 36 + barW * 0.66, y: barY + 14), font: .systemFont(ofSize: 18, weight: .black), color: .white)

        roundRect(NSRect(x: x + 24 + barW * 0.89, y: barY, width: barW * 0.11, height: 52), radius: 10, fill: hex(0xF59E0B))
        drawStr("TAA", at: NSPoint(x: x + 36 + barW * 0.89, y: barY + 14), font: .systemFont(ofSize: 18, weight: .black), color: hex(0x061028))

        drawStr("IPS Constraints:  L Liquidity  •  L Legal  •  T Time Horizon  •  T Tax  •  U Unique", at: NSPoint(x: x + 24, y: y + 40), font: .systemFont(ofSize: 19, weight: .bold), color: hex(0xE2E8F0))

    case .twrrChainTimeline:
        // Multiplicative chain diagram: Period 1 (+10%) × Period 2 (+20%) = +32.0% TWRR
        drawStr("TWRR MULTIPLICATIVE SUB-PERIOD CHAINING", at: NSPoint(x: x + 24, y: y + h - 46), font: .systemFont(ofSize: 19, weight: .black), color: accent)
        let boxY = y + 66
        roundRect(NSRect(x: x + 22, y: boxY, width: 190, height: 96), radius: 14, fill: hex(0x132863), stroke: accent, lw: 2)
        drawStr("PERIOD 1", at: NSPoint(x: x + 42, y: boxY + 60), font: .systemFont(ofSize: 17, weight: .bold), color: hex(0x94A3B8))
        drawStr("+10% (1.10)", at: NSPoint(x: x + 42, y: boxY + 24), font: .systemFont(ofSize: 26, weight: .black), color: .white)

        drawStr("×", at: NSPoint(x: x + 224, y: boxY + 30), font: .systemFont(ofSize: 34, weight: .black), color: hex(0xFCD34D))

        roundRect(NSRect(x: x + 258, y: boxY, width: 190, height: 96), radius: 14, fill: hex(0x132863), stroke: accent, lw: 2)
        drawStr("PERIOD 2", at: NSPoint(x: x + 278, y: boxY + 60), font: .systemFont(ofSize: 17, weight: .bold), color: hex(0x94A3B8))
        drawStr("+20% (1.20)", at: NSPoint(x: x + 278, y: boxY + 24), font: .systemFont(ofSize: 26, weight: .black), color: .white)

        drawStr("=", at: NSPoint(x: x + 460, y: boxY + 30), font: .systemFont(ofSize: 34, weight: .black), color: hex(0xFCD34D))

        roundRect(NSRect(x: x + 494, y: boxY, width: 244, height: 96), radius: 14, fill: hex(0x10B981, alpha: 0.22), stroke: hex(0x10B981), lw: 2.5)
        drawStr("TWRR (PURE SKILL)", at: NSPoint(x: x + 514, y: boxY + 60), font: .systemFont(ofSize: 17, weight: .black), color: hex(0x34D399))
        drawStr("32.0% EXACT", at: NSPoint(x: x + 514, y: boxY + 22), font: .systemFont(ofSize: 28, weight: .black), color: .white)

        drawStr("Cash inflows/outflows stripped out  |  APMI Mandatory TRI Benchmark", at: NSPoint(x: x + 24, y: y + 24), font: .systemFont(ofSize: 18, weight: .bold), color: hex(0xCBD5E1))

    case .pmsVsMfTaxTable:
        // Clean 3-row institutional tax table comparing Mutual Fund vs PMS
        let rows: [(String, String, String)] = [
            ("TAX TRIGGER", "MUTUAL FUND", "PMS (PASS-THROUGH)"),
            ("Internal Churn", "0% Tax (Deferred)", "Taxed Every Sale (LTCG/STCG)"),
            ("2026 Equity Rates", "12.5% / 20% on Exit", "12.5% (>12m) / 20% (≤12m)"),
            ("Mgmt Fee Deduction", "Inside NAV (TER)", "NOT Deductible (Sec 48!)"),
        ]
        for (i, r) in rows.enumerated() {
            let ry = y + h - 54 - CGFloat(i) * 44
            let bg = i == 0 ? hex(0x132863) : (i % 2 == 1 ? hex(0x0E1F4D) : hex(0x0A1636))
            roundRect(NSRect(x: x + 14, y: ry, width: w - 28, height: 38), radius: 8, fill: bg)
            let f = NSFont.systemFont(ofSize: i == 0 ? 16 : 17, weight: i == 0 ? .black : .bold)
            drawStr(r.0, at: NSPoint(x: x + 26, y: ry + 9), font: f, color: i == 0 ? accent : .white)
            drawStr(r.1, at: NSPoint(x: x + 250, y: ry + 9), font: f, color: i == 0 ? hex(0x94A3B8) : hex(0x6EE7B7))
            drawStr(r.2, at: NSPoint(x: x + 465, y: ry + 9), font: f, color: i == 0 ? hex(0xFCD34D) : (i == 3 ? hex(0xFCA5A5) : hex(0xFCD34D)))
        }

    case .sebi2026GovernanceGrid:
        // 4 statutory compliance pillars in 2x2 grid
        let items: [(String, String, UInt32)] = [
            ("₹5 CRORE", "Min Portfolio Mgr Net Worth", 0x38BDF8),
            ("TRAIL ONLY", "Zero Upfront Commission (APMI)", 0x10B981),
            ("≤30% / ≤20%", "Associate Cap (Prior Consent)", 0xF59E0B),
            ("SCORES + ODR", "2-Tier Grievance Redressal", 0xA855F7),
        ]
        let cw = (w - 42) / 2.0
        let ch = (h - 42) / 2.0
        for (i, item) in items.enumerated() {
            let col = CGFloat(i % 2)
            let row = CGFloat(1 - i / 2)
            let bx = x + 14 + col * (cw + 14)
            let by = y + 14 + row * (ch + 14)
            let c = hex(item.2)
            roundRect(NSRect(x: bx, y: by, width: cw, height: ch), radius: 12, fill: hex(0x132863), stroke: c.withAlphaComponent(0.75), lw: 2)
            drawStr(item.0, at: NSPoint(x: bx + 18, y: by + ch - 42), font: .systemFont(ofSize: 26, weight: .black), color: c)
            drawStr(item.1, at: NSPoint(x: bx + 18, y: by + 18), font: .systemFont(ofSize: 17, weight: .bold), color: .white)
        }
    }
}

// MARK: - YT-SOP v2.0 High-CTR Varied Thumbnails (1280x720)
func renderThumbnail(pack: UnitPack, outPath: String) {
    makeBitmap(w: 1280, h: 720, {
        let accent = hex(pack.accentHex)
        let bgGrad = NSGradient(starting: hex(0x050B1F), ending: hex(0x121B42))!
        bgGrad.draw(in: NSRect(x: 0, y: 0, width: 1280, height: 720), angle: -30)

        accent.withAlphaComponent(0.18).setFill()
        NSBezierPath(ovalIn: NSRect(x: 840, y: 200, width: 540, height: 540)).fill()
        hex(0xFFFFFF, alpha: 0.04).setStroke()
        for gx in stride(from: 60, to: 1280, by: 80) {
            let l = NSBezierPath(); l.move(to: NSPoint(x: gx, y: 0)); l.line(to: NSPoint(x: gx, y: 720)); l.lineWidth = 1; l.stroke()
        }

        roundRect(NSRect(x: 0, y: 0, width: 20, height: 720), radius: 0, fill: accent)

        // Brand pill top-left
        roundRect(NSRect(x: 56, y: 616, width: 296, height: 54), radius: 14, fill: hex(0x132863), stroke: accent.withAlphaComponent(0.8), lw: 2.2)
        roundRect(NSRect(x: 76, y: 635, width: 16, height: 16), radius: 8, fill: hex(0x10B981))
        drawStr("FINTEKPRO", at: NSPoint(x: 106, y: 628), font: .systemFont(ofSize: 24, weight: .black), color: .white)
        drawStr("ACADEMY", at: NSPoint(x: 248, y: 631), font: .systemFont(ofSize: 18, weight: .bold), color: hex(0x10B981))

        // Top-right varied v2.0 badge
        let badgeCol: NSColor = pack.thumbStyle == .stamp2026 ? hex(0xEF4444) : hex(0xF59E0B)
        let bFont = NSFont.systemFont(ofSize: 22, weight: .black)
        let bW = measure(pack.thumbBadge, font: bFont).width + 52
        roundRect(NSRect(x: 1224 - bW, y: 616, width: bW, height: 54), radius: 14, fill: badgeCol.withAlphaComponent(0.22), stroke: badgeCol, lw: 2.6)
        drawStr(pack.thumbBadge, at: NSPoint(x: 1224 - bW + 26, y: 630), font: bFont, color: pack.thumbStyle == .stamp2026 ? hex(0xFCA5A5) : hex(0xFCD34D))

        // Unit pill
        let pillText = "NISM XXI-A (PMS)  •  UNIT \(pack.unitNum)  •  \(pack.weightLabel)"
        let pillFont = NSFont.systemFont(ofSize: 24, weight: .black)
        let pillW = measure(pillText, font: pillFont).width + 52
        roundRect(NSRect(x: 56, y: 522, width: pillW, height: 56), radius: 14, fill: accent)
        drawStr(pillText, at: NSPoint(x: 82, y: 536), font: pillFont, color: hex(0x061028))

        // Hero 2-line punch
        let f1 = fit(pack.thumbLine1, maxW: 1160, maxS: 88, minS: 56, weight: .black)
        drawStr(pack.thumbLine1, at: NSPoint(x: 56, y: 386), font: f1, color: .white)
        let f2 = fit(pack.thumbLine2, maxW: 1160, maxS: 84, minS: 52, weight: .black)
        drawStr(pack.thumbLine2, at: NSPoint(x: 56, y: 276), font: f2, color: accent)

        let sf = fit(pack.thumbSub, maxW: 1160, maxS: 30, minS: 22, weight: .bold)
        drawStr(pack.thumbSub, at: NSPoint(x: 56, y: 204), font: sf, color: hex(0xCBD5E1))

        // Trust strip (stops at x=976 so bottom-right 220x110 duration badge stays 100% clear!)
        roundRect(NSRect(x: 56, y: 54, width: 920, height: 84), radius: 18, fill: hex(0x091638, alpha: 0.94), stroke: hex(0xFFFFFF, alpha: 0.18), lw: 2)
        let tf = fit(pack.trustStrip, maxW: 868, maxS: 22, minS: 17, weight: .heavy)
        drawStr(pack.trustStrip, at: NSPoint(x: 84, y: 84), font: tf, color: hex(0xE2E8F0))
    }, outPath: outPath)
}

// MARK: - YT-SOP v2.0 Progressive Multi-Beat Turn Card (1920x1080 Transparent PNG)
func renderBeatCard(pack: UnitPack, beat: BeatCard, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)

        // Top header bar
        let hdrText = "NISM SERIES XXI-A (PMS)  •  UNIT \(pack.unitNum): \(pack.unitTitle)"
        let hdrFont = fit(hdrText, maxW: 1160, maxS: 20, minS: 15, weight: .bold)
        let hdrW = min(measure(hdrText, font: hdrFont).width + 52, 1220)
        roundRect(NSRect(x: 42, y: 1002, width: hdrW, height: 48), radius: 24, fill: hex(0x07102B, alpha: 0.90), stroke: accent.withAlphaComponent(0.6), lw: 1.8)
        drawStr(hdrText, at: NSPoint(x: 68, y: 1014), font: hdrFont, color: hex(0xE2E8F0))

        roundRect(NSRect(x: 1588, y: 1002, width: 290, height: 48), radius: 24, fill: hex(0xFFFFFF, alpha: 0.96), stroke: hex(0xCBD5E1, alpha: 0.6), lw: 1.5)
        roundRect(NSRect(x: 1612, y: 1018, width: 16, height: 16), radius: 8, fill: hex(0x10B981))
        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 1640, y: 1014), font: .systemFont(ofSize: 20, weight: .black), color: hex(0x07102B))

        // Main card panel (left for Arjun right-side shots, right for Meera/monitor left-side shots)
        let cardX: CGFloat = beat.sideLeft ? 56 : 1024
        let innerX: CGFloat = cardX + 38
        let card = NSRect(x: cardX, y: 170, width: 840, height: 760)
        roundRect(card, radius: 28, fill: hex(0x07102B, alpha: 0.92), stroke: accent.withAlphaComponent(0.88), lw: 3.5)

        // Speaker + tag pill
        let pillFill = beat.isQuestion ? hex(0xF59E0B) : accent
        let tagText = "\(beat.speaker)  •  \(beat.tag)"
        let tagFont = NSFont.systemFont(ofSize: 24, weight: .black)
        let tagW = min(measure(tagText, font: tagFont).width + 46, 764)
        roundRect(NSRect(x: innerX, y: 844, width: tagW, height: 54), radius: 14, fill: pillFill)
        drawStr(tagText, at: NSPoint(x: innerX + 22, y: 856), font: tagFont, color: hex(0x061028))

        // Headline
        let hFont = fit(beat.headline, maxW: 764, maxS: 44, minS: 28, weight: .black)
        drawStr(beat.headline, at: NSPoint(x: innerX, y: 758), font: hFont, color: .white)

        // Key callout box
        roundRect(NSRect(x: innerX, y: 636, width: 764, height: 96), radius: 16, fill: accent.withAlphaComponent(0.16), stroke: accent.withAlphaComponent(0.78), lw: 2.4)
        let fFont = fit(beat.keyBox, maxW: 716, maxS: 29, minS: 19, weight: .heavy)
        let fh = measure(beat.keyBox, font: fFont).height
        drawStr(beat.keyBox, at: NSPoint(x: innerX + 24, y: 636 + (96 - fh) / 2.0), font: fFont, color: hex(0xFCD34D))

        if let diagram = beat.diagram {
            // Render rich Swift CoreGraphics vector diagram (230px tall) + 1 bottom highlight bullet
            drawVectorDiagram(diagram, in: NSRect(x: innerX, y: 376, width: 764, height: 238), accent: accent)
            if let firstBullet = beat.bullets.first {
                roundRect(NSRect(x: innerX, y: 266, width: 764, height: 88), radius: 16, fill: hex(0x132863, alpha: 0.94), stroke: hex(0xFFFFFF, alpha: 0.16), lw: 2)
                roundRect(NSRect(x: innerX + 24, y: 301, width: 18, height: 18), radius: 9, fill: accent)
                let bf = fit(firstBullet, maxW: 694, maxS: 27, minS: 19, weight: .bold)
                let bh = measure(firstBullet, font: bf).height
                drawStr(firstBullet, at: NSPoint(x: innerX + 56, y: 266 + (88 - bh) / 2.0), font: bf, color: .white)
            }
        } else {
            // Render bullets + optional bold red EXAM TRAP banner!
            let hasTrap = beat.examTrap != nil
            var yPos: CGFloat = 524
            let bulletH: CGFloat = hasTrap ? 84 : 96
            let stepY: CGFloat = hasTrap ? 100 : 114
            for b in beat.bullets.prefix(3) {
                roundRect(NSRect(x: innerX, y: yPos, width: 764, height: bulletH), radius: 16, fill: hex(0x132863, alpha: 0.93), stroke: hex(0xFFFFFF, alpha: 0.15), lw: 2)
                roundRect(NSRect(x: innerX + 24, y: yPos + (bulletH - 18) / 2.0, width: 18, height: 18), radius: 9, fill: accent)
                let bf = fit(b, maxW: 694, maxS: 27, minS: 19, weight: .bold)
                let bh = measure(b, font: bf).height
                drawStr(b, at: NSPoint(x: innerX + 56, y: yPos + (bulletH - bh) / 2.0), font: bf, color: .white)
                yPos -= stepY
            }
            if let trap = beat.examTrap {
                roundRect(NSRect(x: innerX, y: 192, width: 764, height: 112), radius: 16, fill: hex(0x7F1D1D, alpha: 0.92), stroke: hex(0xEF4444), lw: 2.8)
                roundRect(NSRect(x: innerX + 20, y: 266, width: 158, height: 28), radius: 8, fill: hex(0xEF4444))
                drawStr("EXAM TRAP", at: NSPoint(x: innerX + 36, y: 269), font: .systemFont(ofSize: 17, weight: .black), color: .white)
                drawWrapped(trap, in: NSRect(x: innerX + 22, y: 198, width: 720, height: 62), font: .systemFont(ofSize: 20, weight: .bold), color: hex(0xFEF2F2))
            }
        }

        // Speaker lower-third badge (or cold-hook chapter banner on t01!)
        let badgeX: CGFloat = beat.sideLeft ? 1446 : 56
        if let coldBanner = beat.coldHookBanner {
            roundRect(NSRect(x: 56, y: 170, width: 920, height: 106), radius: 18, fill: hex(0x07102B, alpha: 0.93), stroke: accent, lw: 3)
            roundRect(NSRect(x: 56, y: 170, width: 14, height: 106), radius: 7, fill: accent)
            drawStr("UNIT \(pack.unitNum) (\(pack.weightLabel))  •  0:00 COLD HOOK", at: NSPoint(x: 92, y: 234), font: .systemFont(ofSize: 22, weight: .black), color: accent)
            let cf = fit(coldBanner, maxW: 860, maxS: 28, minS: 20, weight: .bold)
            drawStr(coldBanner, at: NSPoint(x: 92, y: 192), font: cf, color: .white)
        } else {
            roundRect(NSRect(x: badgeX, y: 170, width: 416, height: 82), radius: 16, fill: hex(0x07102B, alpha: 0.88), stroke: accent.withAlphaComponent(0.75), lw: 2.5)
            roundRect(NSRect(x: badgeX, y: 170, width: 12, height: 82), radius: 6, fill: accent)
            drawStr(beat.isQuestion ? "MEERA • HOST" : "ARJUN • NISM FACULTY", at: NSPoint(x: badgeX + 30, y: 214), font: .systemFont(ofSize: 22, weight: .black), color: accent)
            drawStr("NISM XXI-A (PMS)  |  Unit \(pack.unitNum)", at: NSPoint(x: badgeX + 30, y: 184), font: .systemFont(ofSize: 19, weight: .semibold), color: hex(0xCBD5E1))
        }

        // YT-SOP v2.0 Live 3-Segment Bottom Progress Bar (Q1 • Q2 • Q3)
        let segW: CGFloat = 580
        let segGap: CGFloat = 20
        let startX: CGFloat = (1920 - (segW * 3 + segGap * 2)) / 2.0
        for s in 1...3 {
            let sx = startX + CGFloat(s - 1) * (segW + segGap)
            let active = (s <= beat.segmentIdx)
            roundRect(NSRect(x: sx, y: 54, width: segW, height: 12), radius: 6, fill: active ? accent : hex(0xFFFFFF, alpha: 0.22))
            drawStr("PART \(s)", at: NSPoint(x: sx + 4, y: 74), font: .systemFont(ofSize: 15, weight: .black), color: active ? accent : hex(0x94A3B8))
        }
        drawStr("© FINTEKPRO.COM • EDUCATIONAL ONLY", at: NSPoint(x: 1528, y: 20), font: .systemFont(ofSize: 15, weight: .bold), color: hex(0xE2E8F0, alpha: 0.62))
    }, outPath: outPath)
}

// MARK: - YT-SOP v2.0 8-Second Interactive Active-Recall Quiz Outro (1920x1080)
func renderQuizOutro(pack: UnitPack, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)
        roundRect(NSRect(x: 110, y: 110, width: 1700, height: 860), radius: 34, fill: hex(0x060E26, alpha: 0.95), stroke: accent, lw: 4)
        roundRect(NSRect(x: 110, y: 936, width: 1700, height: 34), radius: 16, fill: accent)

        // Top badge row
        roundRect(NSRect(x: 170, y: 826, width: 450, height: 60), radius: 14, fill: hex(0xEF4444))
        drawStr("1-MARK ACTIVE RECALL QUIZ", at: NSPoint(x: 200, y: 840), font: .systemFont(ofSize: 26, weight: .black), color: .white)

        roundRect(NSRect(x: 646, y: 826, width: 580, height: 60), radius: 14, fill: hex(0xF59E0B, alpha: 0.18), stroke: hex(0xF59E0B), lw: 2.2)
        drawStr("PAUSE & COMMENT A / B / C / D BELOW!", at: NSPoint(x: 676, y: 841), font: .systemFont(ofSize: 24, weight: .black), color: hex(0xFCD34D))

        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 1420, y: 840), font: .systemFont(ofSize: 28, weight: .black), color: hex(0x10B981))

        // Question box
        roundRect(NSRect(x: 170, y: 636, width: 1580, height: 156), radius: 22, fill: hex(0x102152), stroke: accent.withAlphaComponent(0.75), lw: 2.5)
        drawWrapped(pack.quiz.question, in: NSRect(x: 206, y: 650, width: 1508, height: 126), font: .systemFont(ofSize: 34, weight: .bold), color: .white)

        // 2x2 Options Grid
        let optW: CGFloat = 770
        let optH: CGFloat = 104
        for (i, opt) in pack.quiz.options.prefix(4).enumerated() {
            let col = CGFloat(i % 2)
            let row = CGFloat(1 - i / 2)
            let ox = 170 + col * (optW + 40)
            let oy = 376 + row * (optH + 26)
            roundRect(NSRect(x: ox, y: oy, width: optW, height: optH), radius: 18, fill: hex(0x0D1B44), stroke: hex(0xFFFFFF, alpha: 0.22), lw: 2.2)
            let of = fit(opt, maxW: optW - 44, maxS: 28, minS: 20, weight: .bold)
            let oh = measure(opt, font: of).height
            drawStr(opt, at: NSPoint(x: ox + 26, y: oy + (optH - oh) / 2.0), font: of, color: .white)
        }

        // Bottom CTA strip (clean runway for End Screen)
        roundRect(NSRect(x: 170, y: 230, width: 640, height: 84), radius: 18, fill: accent)
        drawStr("partner.fintekpro.com  •  100+ PMS MCQs", at: NSPoint(x: 206, y: 256), font: .systemFont(ofSize: 28, weight: .black), color: hex(0x061028))

        roundRect(NSRect(x: 840, y: 230, width: 910, height: 84), radius: 18, fill: hex(0x132863), stroke: hex(0x10B981), lw: 2.2)
        let hf = fit(pack.quiz.footerHint, maxW: 860, maxS: 24, minS: 18, weight: .bold)
        drawStr(pack.quiz.footerHint, at: NSPoint(x: 870, y: 258), font: hf, color: hex(0x6EE7B7))

        drawStr("Educational Series XXI-A prep only. PMS investments carry market risk. Verify latest SEBI/APMI circulars.", at: NSPoint(x: 170, y: 152), font: .systemFont(ofSize: 22, weight: .medium), color: hex(0x94A3B8))
    }, outPath: outPath)
}

// MARK: - YT-SOP v2.0 Companion 9:16 Vertical YouTube Short Card (1080x1920, $0.00!)
func renderShortCard(pack: UnitPack, outPath: String) {
    makeBitmap(w: 1080, h: 1920, {
        let accent = hex(pack.accentHex)
        let bgGrad = NSGradient(starting: hex(0x050B1F), ending: hex(0x101B45))!
        bgGrad.draw(in: NSRect(x: 0, y: 0, width: 1080, height: 1920), angle: -45)

        roundRect(NSRect(x: 0, y: 1898, width: 1080, height: 22), radius: 0, fill: accent)

        // Safe-zone top header (below top 180px YouTube Shorts chrome)
        roundRect(NSRect(x: 64, y: 1640, width: 410, height: 64), radius: 16, fill: hex(0x132863), stroke: accent, lw: 2.5)
        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 100, y: 1656), font: .systemFont(ofSize: 28, weight: .black), color: .white)

        let bFont = NSFont.systemFont(ofSize: 24, weight: .black)
        let bW = measure(pack.shortSpec.badge, font: bFont).width + 44
        roundRect(NSRect(x: 1016 - bW, y: 1640, width: bW, height: 64), radius: 16, fill: hex(0xEF4444))
        drawStr(pack.shortSpec.badge, at: NSPoint(x: 1016 - bW + 22, y: 1656), font: bFont, color: .white)

        // Hero Hook
        let h1 = fit(pack.shortSpec.hookLine1, maxW: 952, maxS: 74, minS: 48, weight: .black)
        drawStr(pack.shortSpec.hookLine1, at: NSPoint(x: 64, y: 1490), font: h1, color: .white)
        let h2 = fit(pack.shortSpec.hookLine2, maxW: 952, maxS: 72, minS: 46, weight: .black)
        drawStr(pack.shortSpec.hookLine2, at: NSPoint(x: 64, y: 1392), font: h2, color: accent)

        // Formula box
        roundRect(NSRect(x: 64, y: 1210, width: 952, height: 130), radius: 22, fill: accent.withAlphaComponent(0.18), stroke: accent, lw: 3)
        let ff = fit(pack.shortSpec.formula, maxW: 900, maxS: 34, minS: 22, weight: .black)
        let fh = measure(pack.shortSpec.formula, font: ff).height
        drawStr(pack.shortSpec.formula, at: NSPoint(x: 90, y: 1210 + (130 - fh) / 2.0), font: ff, color: hex(0xFCD34D))

        // 3 Vertical bullets (keep right-edge clear of Shorts like/comment rail at x>910)
        var py: CGFloat = 1044
        for b in pack.shortSpec.bullets.prefix(3) {
            roundRect(NSRect(x: 64, y: py, width: 830, height: 118), radius: 20, fill: hex(0x132863, alpha: 0.94), stroke: hex(0xFFFFFF, alpha: 0.16), lw: 2.2)
            roundRect(NSRect(x: 92, y: py + 49, width: 20, height: 20), radius: 10, fill: accent)
            let bf = fit(b, maxW: 740, maxS: 30, minS: 21, weight: .bold)
            let bh = measure(b, font: bf).height
            drawStr(b, at: NSPoint(x: 130, y: py + (118 - bh) / 2.0), font: bf, color: .white)
            py -= 142
        }

        // Red EXAM TRAP callout
        roundRect(NSRect(x: 64, y: 540, width: 830, height: 150), radius: 22, fill: hex(0x7F1D1D, alpha: 0.94), stroke: hex(0xEF4444), lw: 3)
        drawStr("EXAM TRAP TO AVOID", at: NSPoint(x: 94, y: 644), font: .systemFont(ofSize: 24, weight: .black), color: hex(0xFCA5A5))
        drawWrapped(pack.shortSpec.trapText, in: NSRect(x: 94, y: 556, width: 770, height: 80), font: .systemFont(ofSize: 26, weight: .bold), color: .white)

        // Bottom CTA (above bottom 340px Shorts caption/title safe zone!)
        roundRect(NSRect(x: 64, y: 370, width: 830, height: 116), radius: 22, fill: accent)
        drawStr("FULL 2-MIN LESSON LINKED BELOW", at: NSPoint(x: 110, y: 432), font: .systemFont(ofSize: 30, weight: .black), color: hex(0x061028))
        drawStr("NISM XXI-A (PMS) Unit \(pack.unitNum)  •  @fintekpro", at: NSPoint(x: 110, y: 392), font: .systemFont(ofSize: 24, weight: .bold), color: hex(0x061028))
    }, outPath: outPath)
}

let baseCards = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/phaseB6-v2-cards"
let baseShorts = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/phaseB6-shorts-cards"
let baseThumbs = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/thumbnails"

let packs: [UnitPack] = [
    UnitPack(
        dir: "pms_u07", stem: "NISM_XXIA_U07_Role_of_PMS_50L_PRIM_25L_2026_16x9_v01",
        unitNum: "07", weightLabel: "10 MARKS", unitTitle: "ROLE OF PORTFOLIO MANAGERS",
        thumbStyle: .stamp2026, thumbBadge: "2026 NEW SEBI RULE",
        thumbLine1: "₹50L PMS vs", thumbLine2: "₹25L PRIM ROUTE",
        thumbSub: "Discretionary vs Non-Discretionary • 2026 SEBI Regs • 1.25× Derivatives",
        trustStrip: "SEBI PMS REGS 2026 (EFF. APR 2027)  •  10 MARKS  •  QUIZ INSIDE",
        accentHex: 0x38BDF8,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • 2026 RULES", headline: "₹50L PMS vs ₹25L PRIM", keyBox: "3 PMS Mandates + New 2026 Mutual-Fund Route", bullets: ["Discretionary vs Non-Discretionary vs Advisory", "Standard ₹50L Minimum Ticket Size", "New 2026 PRIM Route at ₹25L (Direct MFs)"], examTrap: nil, diagram: nil, coldHookBanner: "SEBI PMS Regs 2026: ₹50L Standard vs ₹25L PRIM & 1.25× Derivatives"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "3 PMS MANDATES", headline: "Who Pulls the Trigger?", keyBox: "Discretionary (PM Acts) | Non-Disc (Client OK) | Advisory (Advice)", bullets: ["Discretionary: PM Independently Executes Trades", "Non-Discretionary: PM Executes After Approval", "Advisory: Non-Binding Advice; Client Executes"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "2026 TICKET SIZE", headline: "₹50L Standard vs ₹25L PRIM", keyBox: "SEBI (Portfolio Managers) Regulations, 2026", bullets: ["PRIM Holds Direct MF Plans, ETFs & Index Funds Only"], examTrap: nil, diagram: .pmsMatrix50vs25, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • STRUCTURE", headline: "PMS vs Mutual Funds", keyBox: "Segregated Demat Ownership + 2026 Asset Classes", bullets: ["Direct Securities in Client's Own Demat A/c", "Concentrated 15–25 Stock Custom Mandates", "IPOs, LRS Foreign Assets & 1.25× Derivatives"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "SEGREGATED DEMAT", headline: "Direct Stock Ownership", keyBox: "MF = Pooled Units  |  PMS = Your Own Demat Securities", bullets: ["Zero Pooling: Transparent Stock-Level Custody", "Bespoke Sector/ESG Exclusions Per HNI Client", "Concentrated High-Conviction Alpha Portfolios"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "2026 EXPANSION", headline: "Expanded 2026 Asset Rules", keyBox: "Effective Apr 1, 2027: Broader Permissible Instruments", bullets: ["IPOs, Primary Debt & Foreign Securities (LRS)", "Unlisted IG Non-Convertible Debt ≤10% (Disc.)", "Derivatives Permitted Up to 1.25× Client AUM"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • EXAM TRAP", headline: "HNI Fit & Advisory Trap", keyBox: "Who Should Invest + Classic Unit 7 Distractor", bullets: ["HNI Profile: ≥₹50L, High Risk, 3–5 Yr Horizon", "Execution Boundary: Non-Discretionary vs Advisory", "10% Negative Marking Check (0.10/Q)"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "CLIENT SUITABILITY", headline: "Ideal PMS Investor Profile", keyBox: "₹50L+ Ticket  •  High Risk Capacity  •  3–5 Yr Horizon", bullets: ["Seeks Concentrated Alpha Beyond Broad Index", "Comfortable With Higher Volatility & Churn", "Understands Segregated Demat & Tax Pass-Through"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "UNIT 7 TRAP", headline: "Non-Disc vs Advisory Split", keyBox: "Execution Authority Is the Exact Exam Divider!", bullets: ["Non-Discretionary PM: Executes After Approval", "Advisory PM: Advice Only — Client Executes"], examTrap: "Advisory PMS managers NEVER execute or settle trades on client behalf!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: Under SEBI (Portfolio Managers) Regulations, 2026, what is the minimum investment for Standard PMS vs the new mutual-fund-only PRIM route?",
            options: ["A) ₹25 Lakh / ₹10 Lakh", "B) ₹50 Lakh / ₹25 Lakh", "C) ₹1 Crore / ₹50 Lakh", "D) ₹50 Lakh / ₹5 Lakh"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer Pinned in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "pms_u07_short.png", badge: "2026 NEW RULE",
            hookLine1: "₹50L PMS vs", hookLine2: "₹25L PRIM ROUTE!",
            formula: "Standard PMS = ₹50L  |  New PRIM (MF-Only) = ₹25L",
            bullets: ["Discretionary: PM Acts Independently", "Non-Discretionary: Client Approval + PM Execution", "2026 Regs Allow Derivatives ≤1.25× AUM"],
            trapText: "Advisory PMS managers NEVER execute trades — only Non-Discretionary PMs execute after approval!"
        )
    ),
    UnitPack(
        dir: "pms_u08", stem: "NISM_XXIA_U08_PMS_Operations_Direct_HWM_Worked_16x9_v01",
        unitNum: "08", weightLabel: "13 MARKS", unitTitle: "OPERATIONAL ASPECTS & HWM",
        thumbStyle: .formulaHero, thumbBadge: "WORKED HWM NUMERIC",
        thumbLine1: "HIGH WATER MARK", thumbLine2: "₹0 FEE TRAP!",
        thumbSub: "Direct Onboarding • Segregated Custodian • HWM Worked • 3-2-1-0% Exit Load",
        trustStrip: "13 MARKS WEIGHTAGE  •  WORKED ₹120L HWM NUMERIC  •  QUIZ INSIDE",
        accentHex: 0xF59E0B,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • 13 MARKS", headline: "Direct Option & Custody", keyBox: "Mandatory Investor Protections Before Deployment", bullets: ["Mandatory Zero-Commission Direct Onboarding", "SEBI-Filed Disclosure Document & Agreement", "Independent SEBI-Registered Custodian"], examTrap: nil, diagram: nil, coldHookBanner: "Unit 8 (13 Marks): Direct Onboarding, Custodians & ₹0 HWM Fee Trap"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "DIRECT ROUTE", headline: "Zero-Commission Direct Option", keyBox: "100% Commission Savings Passed Directly to Client", bullets: ["Every PMS Must Offer Direct Client Onboarding", "Zero Distributor Upfront or Trail Fee Charged", "Full Fee Schedule Signed in Client Agreement"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "SAFEGUARDS", headline: "Disclosure Doc & Custodian", keyBox: "Independent Custodian Mandatory (Excl. Advisory PMS)", bullets: ["Disclosure Doc: Strategy Risks + 3-Yr Audit", "Segregated Client Demat Custody (Zero Pooling)", "Pure Advisory PMS Exempt From Custodian Rule"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • NUMERIC", headline: "Worked High Water Mark", keyBox: "₹100L → ₹120L → ₹90L → ₹115L: Year 3 Fee = ?", bullets: ["20% Profit-Share Above 8% Hurdle Rate", "HWM Principle Over Life of Investment", "Exact Year 3 Performance Fee Calculation"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "HWM CURVE", headline: "Year 3 Fee = ₹0 Exactly!", keyBox: "HWM Peak = ₹120L  |  Y3 Value = ₹115L (< ₹120L)", bullets: ["No Fee Charged on Recovery Until ₹120L Peak Is Surpassed"], examTrap: nil, diagram: .hwmPeakCurve, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "HWM RULE", headline: "Over Life of Investment", keyBox: "HWM Never Resets Downward After a Drawdown!", bullets: ["Protects Clients From Paying Twice on Recovery", "Hurdle Rate Agreed Contractually With Client"], examTrap: "Even if Y3 jumps +27.8% (₹90L → ₹115L), performance fee is STRICTLY ₹0 below ₹120L HWM!", diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • CAPS & TRAPS", headline: "Exit Load & Cash Ban", keyBox: "SEBI Fee Billing Frequency & Onboarding Rules", bullets: ["Minimum Performance Fee Billing Frequency", "SEBI 3% / 2% / 1% / 0% Exit Load Ladder", "Prohibition on Cash & Securities Borrowing"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "EXIT LOAD CAP", headline: "3% → 2% → 1% → 0% Cap", keyBox: "Perf Fee Billing: Min Quarterly  |  Exit Load: 0% After Yr 3", bullets: ["Year 1 Exit: Max 3%  |  Year 2 Exit: Max 2%", "Year 3 Exit: Max 1%  |  Post Year 3: 0% Cap", "Cannot Bill Performance Fees Monthly!"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "UNIT 8 TRAP", headline: "Zero Cash or Borrowing", keyBox: "Bank Channels or Demat Stock Transfer Only", bullets: ["PM Cannot Accept Cash From Any Client", "PM Cannot Borrow/Lend Client Securities"], examTrap: "Never accept cash onboarding or bill performance fees faster than quarterly!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: A ₹100L PMS hits ₹120L in Year 1 (HWM set), drops to ₹90L in Year 2, and recovers to ₹115L in Year 3. What performance fee is payable in Year 3?",
            options: ["A) 20% of ₹25 Lakh", "B) 20% of ₹15 Lakh", "C) ₹0 (Below ₹120L HWM)", "D) 10% of ₹15 Lakh"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer Pinned in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "pms_u08_short.png", badge: "13 MARKS TRAP",
            hookLine1: "₹90L → ₹115L", hookLine2: "PMS FEE = ₹0?!",
            formula: "HWM Peak = ₹120L  >  Recovery ₹115L  ⇒  ₹0 Fee",
            bullets: ["High Water Mark Applies Over Investment Life", "Exit Load Capped at 3% / 2% / 1% / 0% (Yr 4+)", "Min Quarterly Performance Fee Billing"],
            trapText: "A +27.8% rebound from ₹90L to ₹115L STILL owes ₹0 performance fee until ₹120L HWM is crossed!"
        )
    ),
    UnitPack(
        dir: "pms_u09", stem: "NISM_XXIA_U09_Portfolio_Process_IPS_Rebalancing_16x9_v01",
        unitNum: "09", weightLabel: "15 MARKS", unitTitle: "PORTFOLIO MANAGEMENT PROCESS",
        thumbStyle: .splitAB, thumbBadge: "#1 WEIGHTAGE • 15 MARKS",
        thumbLine1: "IPS (LLTTU) &", thumbLine2: "REBALANCING",
        thumbSub: "Investment Policy Statement • SAA vs TAA • Core-Satellite • Corridor Drift",
        trustStrip: "#1 HIGHEST WEIGHTAGE UNIT (15 MARKS)  •  NISM XXI-A  •  QUIZ INSIDE",
        accentHex: 0x10B981,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • 15 MARKS", headline: "IPS & LLTTU Blueprint", keyBox: "Stage 1 Roadmap Before Deploying a Single Rupee", bullets: ["2 Objectives: Return & Risk Tolerance", "5 Constraints: LLTTU Framework", "Binding Anchor for All Buy/Sell Decisions"], examTrap: nil, diagram: nil, coldHookBanner: "Unit 9 (#1 Hub — 15 Marks): IPS (LLTTU), SAA vs TAA & Rebalancing"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "IPS OBJECTIVES", headline: "Objectives + Constraints", keyBox: "IPS = Return + Risk Tolerance + 5 Constraints (LLTTU)", bullets: ["Risk Ability (Wealth) vs Willingness (Mindset)", "Drafted & Signed Before Capital Deployment", "Reviewed Periodically on Life/Goal Shifts"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "LLTTU MNEMONIC", headline: "Master All 5 Constraints", keyBox: "Liquidity • Legal • Time Horizon • Tax • Unique", bullets: ["Liquidity: Cash Withdrawals | Legal: SEBI Caps", "Time Horizon: 3–5+ Yrs | Tax: Slab & CG Drag", "Unique: ESG / Tobacco / Sector Exclusions"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • ALLOCATION", headline: "SAA, TAA & Core-Satellite", keyBox: "Balancing Long-Term Targets With Valuation Tilts", bullets: ["Strategic Asset Allocation (SAA) Weights", "Tactical Asset Allocation (TAA) Short Tilts", "Core-Satellite Alpha Sleeve Construction"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "ALLOCATION MAP", headline: "SAA Drives >80% Variance", keyBox: "SAA (Long-Term Target)  +  TAA (Valuation Tilt)", bullets: ["Core Low-Cost Index + Concentrated Satellite Alpha"], examTrap: nil, diagram: .ipsAllocationBars, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "SLEEVE LOGIC", headline: "Core-Satellite Discipline", keyBox: "Core Anchors Beta  |  Satellite Hunts Concentrated Alpha", bullets: ["SAA Anchors Long-Term 70/30 Risk Budget", "TAA Exploits Temporary Macro/Valuation Gaps", "Satellite Sleeves Add Focused 15–25 Stock Bets"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • REBALANCING", headline: "Drift & Execution Costs", keyBox: "Calendar vs Threshold Rebalancing + Churn Tax", bullets: ["Fixed Quarterly/Annual vs ±5% Corridor", "Selling Winners & Buying Laggards Discipline", "Impact Cost, STT & Immediate Client Tax"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "DRIFT CONTROL", headline: "Calendar vs ±5% Corridor", keyBox: "Calendar (Time Trigger)  vs  Threshold (Drift Trigger)", bullets: ["Calendar: Fixed Quarterly or Annual Reset", "Threshold: Trades Only Past ±5% Weight Drift", "Enforces Systematic Buy-Low / Trim-High"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "UNIT 9 TRAP", headline: "Churn Erodes Post-Tax Alpha", keyBox: "Brokerage + STT + Impact Cost + Client CG Tax", bullets: ["Every PMS Rebalance Hits Client Tax Return", "High Turnover Can Wipe Out Gross Alpha"], examTrap: "Unlike Mutual Funds, PMS rebalancing triggers immediate client-level Capital Gains tax!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: Which five investor constraints are documented inside an institutional Investment Policy Statement (IPS)?",
            options: ["A) ROE, Beta, Alpha, Sharpe, VaR", "B) Liquidity, Legal, Time, Tax, Unique (LLTTU)", "C) HWM, Hurdle, Exit Load, GST, STT", "D) SAA, TAA, Core, Satellite, Drift"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer Pinned in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "pms_u09_short.png", badge: "15 MARKS #1 HUB",
            hookLine1: "IPS (LLTTU) &", hookLine2: "±5% REBALANCING",
            formula: "IPS = Return + Risk + L·L·T·T·U Constraints",
            bullets: ["SAA Drives >80% of Long-Term Return Variance", "Threshold Rebalancing Triggers Beyond ±5% Drift", "Core-Satellite Blends Index Beta + Alpha Sleeve"],
            trapText: "PMS rebalancing triggers immediate client-level Capital Gains tax + STT — over-churning kills alpha!"
        )
    ),
    UnitPack(
        dir: "pms_u10", stem: "NISM_XXIA_U10_Performance_TWRR_APMI_Sharpe_Alpha_16x9_v01",
        unitNum: "10", weightLabel: "10 MARKS", unitTitle: "PERFORMANCE & TWRR",
        thumbStyle: .formulaHero, thumbBadge: "WORKED 32% TWRR",
        thumbLine1: "32% TWRR vs XIRR", thumbLine2: "& APMI RATIOS",
        thumbSub: "Worked TWRR Numeric • APMI TRI Benchmarks • Sharpe vs Treynor vs Alpha",
        trustStrip: "10 MARKS WEIGHTAGE  •  SEBI MANDATORY TWRR  •  QUIZ INSIDE",
        accentHex: 0xA855F7,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • 10 MARKS", headline: "Why SEBI Mandates TWRR", keyBox: "Solved in 15s: +10% Period 1 & +20% Period 2 = ?", bullets: ["TWRR Strips Out Cash-Flow Timing Bias", "MWRR / XIRR Reflects Client Cash Timing", "Mandatory Across Every Indian PMS Factsheet"], examTrap: nil, diagram: nil, coldHookBanner: "Unit 10 (10 Marks): Worked 32.0% TWRR, APMI Benchmarks & Ratios"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "WORKED 32.0%", headline: "TWRR = 32.0% Exactly!", keyBox: "TWRR = (1 + 0.10) × (1 + 0.20) − 1 = 32.0%", bullets: ["Measures Pure Portfolio Manager Skill Only"], examTrap: nil, diagram: .twrrChainTimeline, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "TWRR vs XIRR", headline: "Skill vs Cash-Flow Timing", keyBox: "TWRR = Manager Skill  |  MWRR (XIRR) = Client Experience", bullets: ["Client Deposits/Withdrawals Distort XIRR", "TWRR Enables Fair Apples-to-Apples Ranking", "Never Add 10% + 20% = 30% (Always Compound!)"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • APMI RULES", headline: "APMI TRI Benchmarks", keyBox: "Stopping Cherry-Picked Benchmarks Across PMS", bullets: ["1 SEBI/APMI Benchmark Per Strategy Category", "Total Return Index (TRI) Includes Dividends", "Mandatory Annual Performance Audits"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "TRI STANDARD", headline: "1 Approved Benchmark", keyBox: "BSE 500 TRI / Nifty 50 TRI (Includes Reinvested Dividends)", bullets: ["Mapped Strictly to Strategy Asset Class", "Reported Net of All Management & Perf Fees", "Publicly Comparable on APMI Industry Portal"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "AUDIT HYGIENE", headline: "Audited Net-of-Fee TWRR", keyBox: "Annual Independent Performance Audit Submitted to APMI", bullets: ["Eliminates Survivorship & Selection Bias", "Compares Strategy vs Peer Median & TRI", "Client Reports Show Both TWRR & Benchmark"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • RATIOS", headline: "Sharpe, Treynor & Alpha", keyBox: "4 Must-Know Risk-Adjusted Performance Formulas", bullets: ["Sharpe (Total Risk σ) vs Treynor (Beta β)", "Information Ratio (Active Return ÷ TE)", "Jensen's Alpha Above CAPM Expected Return"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "4 FORMULAS", headline: "Lock In the Denominators", keyBox: "Sharpe ÷ σ  |  Treynor ÷ β  |  IR ÷ Tracking Error", bullets: ["Sharpe = (Rp − Rf) ÷ Standard Deviation σ", "Treynor = (Rp − Rf) ÷ Systematic Beta β", "Jensen's Alpha = Rp − [Rf + β(Rm − Rf)]"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "UNIT 10 TRAP", headline: "When to Use Sharpe vs Treynor", keyBox: "Total Portfolio → Sharpe  |  Diversified Sleeve → Treynor", bullets: ["Information Ratio Tracks Active Consistency", "Positive Jensen's Alpha = True Manager Value"], examTrap: "Never use Treynor on an undiversified concentrated portfolio — use Sharpe Ratio!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: A PMS strategy delivers +10% in H1 and +20% in H2 (after an interim client infusion). What is its full-year SEBI-mandated TWRR?",
            options: ["A) 15.0%", "B) 30.0%", "C) 32.0%", "D) 28.5%"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer Pinned in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "pms_u10_short.png", badge: "WORKED 32% TWRR",
            hookLine1: "+10% & +20% =", hookLine2: "32% TWRR (NOT 30%)",
            formula: "TWRR = (1.10 × 1.20) − 1 = 32.0%",
            bullets: ["SEBI Mandates TWRR to Strip Cash-Flow Bias", "APMI Requires Net-of-Fee TRI Benchmarks", "Sharpe Uses Total Risk σ | Treynor Uses Beta β"],
            trapText: "Never add sub-period returns (10%+20%=30%) — ALWAYS multiply and subtract 1!"
        )
    ),
    UnitPack(
        dir: "pms_u11", stem: "NISM_XXIA_U11_PMS_Taxation_PassThrough_2026_Fees_16x9_v01",
        unitNum: "11", weightLabel: "5 MARKS", unitTitle: "PMS TAXATION (2026 RULES)",
        thumbStyle: .stamp2026, thumbBadge: "2026 TAX UPDATE",
        thumbLine1: "PMS TAXATION", thumbLine2: "NO FEE DEDUCTION!",
        thumbSub: "Pass-Through Churn Tax • 12.5% LTCG / 20% STCG • Budget 2026 Buybacks",
        trustStrip: "FINANCE ACT 2024–2026 ALIGNED  •  5 MARKS  •  QUIZ INSIDE",
        accentHex: 0xFB923C,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • 5 MARKS", headline: "Pass-Through Churn Tax", keyBox: "Why PMS Tax Differs Sharply From Mutual Funds", bullets: ["MF Internal Churn = 0% Tax Until Redemption", "PMS Churn = Taxable Event Every Single Sale", "Tax Owed Even With Zero Bank Withdrawal"], examTrap: nil, diagram: nil, coldHookBanner: "Unit 11 (5 Marks): PMS Pass-Through Tax, 2026 Rates & Non-Deductible Fees"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "TAX COMPARISON", headline: "PMS vs Mutual Fund Tax", keyBox: "Direct Demat Ownership = Investor-Level Pass-Through", bullets: ["Every Trade Inside PMS Reports on Client AIS & ITR"], examTrap: nil, diagram: .pmsVsMfTaxTable, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "PASS-THROUGH", headline: "Annual Advance Tax Impact", keyBox: "Realized Gains Taxed in Same Financial Year!", bullets: ["No Tax Deferral on Rebalancing Like MFs", "Clients Must Pay Quarterly Advance Tax on Gains", "PMS Provides Annual Audited Tax Statements"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • 2026 RATES", headline: "Equity CG, Dividend & Buyback", keyBox: "Current Finance Act 2024–2026 Statutory Rates", bullets: ["§112A LTCG (>12m): 12.5% Above ₹1.25L", "§111A STCG (≤12m): 20% Flat Rate", "Dividends (Slab) + Budget 2026 Buyback CG"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "LTCG / STCG", headline: "12.5% LTCG & 20% STCG", keyBox: "LTCG (>12m): 12.5% Above ₹1.25L  |  STCG (≤12m): 20%", bullets: ["No Indexation on Listed Equity Capital Gains", "Dividends Taxed at Slab (10% TDS >₹10,000)", "STCL Offsets Both STCG & LTCG; LTCL Only LTCG"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "BUDGET 2026", headline: "2026 Buyback Tax Reversal", keyBox: "Effective Apr 1, 2026: Public Buybacks = Capital Gains!", bullets: ["Reversed 2024 Deemed-Dividend Buyback Tax", "Public/Retail Pay CG on Net Gain (12.5% >12m)", "Promoters Face 22% (Corp) / 30% (Non-Corp)"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • SEC 48 TRAP", headline: "Are PMS Fees Deductible?", keyBox: "Management Fees, Profit-Share, GST & STT Rule", bullets: ["Section 48 Transfer Expense Rules", "Brokerage vs PMS Advisory/Mgmt Fees", "Securities Transaction Tax (STT) Treatment"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "SEC 48 RULE", headline: "Only Direct Brokerage Counts", keyBox: "Allowed: Direct Brokerage  |  Disallowed: PMS Fees & STT", bullets: ["PMS Mgmt & Performance Fees Are NOT Deductible", "STT Is Strictly Non-Deductible Under CG", "GST on PMS Fees Also Non-Deductible in CG"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "UNIT 11 TRAP", headline: "Never Promise Fee Tax Shield", keyBox: "PMS Fees Do NOT Reduce Your Capital Gains Tax!", bullets: ["IT Tribunal Rulings Strictly Bar Fee Deduction", "Always Model Net Post-Fee, Post-Tax Returns"], examTrap: "Exam Killer: PMS Management Fees, Profit-Share & STT are NEVER deductible under Sec 48!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: When computing Capital Gains on listed equities sold inside a Discretionary PMS account, which of the following is NOT deductible under Section 48?",
            options: ["A) Direct equity brokerage", "B) PMS Management & Performance Fees", "C) Cost of Acquisition", "D) Transfer stamp duty"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer Pinned in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "pms_u11_short.png", badge: "TAX EXAM KILLER",
            hookLine1: "ARE PMS FEES", hookLine2: "TAX DEDUCTIBLE?",
            formula: "Sec 48: PMS Mgmt Fees, Profit-Share & STT = NOT Deductible!",
            bullets: ["PMS Is Pass-Through: Every Sale Triggers Tax", "Equity LTCG 12.5% (>₹1.25L) | STCG 20%", "Only Direct Brokerage Reduces Capital Gains"],
            trapText: "NEVER deduct PMS management fees or STT from Capital Gains — #1 NISM XXI-A Unit 11 trap!"
        )
    ),
    UnitPack(
        dir: "pms_u12", stem: "NISM_XXIA_U12_SEBI_PMS_Regulations_2026_APMI_Ethics_16x9_v01",
        unitNum: "12", weightLabel: "10 MARKS", unitTitle: "SEBI 2026 REGS & APMI ETHICS",
        thumbStyle: .splitAB, thumbBadge: "SEBI 2026 + APMI",
        thumbLine1: "₹5 CR NET WORTH", thumbLine2: "& TRAIL-ONLY PMS",
        thumbSub: "SEBI 2026 PMS Regs • APMI APRN • Zero Upfront • Associate 30% Cap • ODR",
        trustStrip: "10 MARKS WEIGHTAGE  •  SEBI + APMI CODE  •  QUIZ INSIDE",
        accentHex: 0x14B8A6,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • 10 MARKS", headline: "Registration & Governance", keyBox: "SEBI PMS Net Worth, APMI & Key Officers", bullets: ["₹5 Crore Continuous Minimum Net Worth", "Mandatory APMI Industry Membership", "Principal Officer + Independent Compliance Officer"], examTrap: nil, diagram: nil, coldHookBanner: "Unit 12 (10 Marks): ₹5Cr Net Worth, Trail-Only Commissions & SCORES/ODR"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "4 PILLARS", headline: "SEBI & APMI Governance", keyBox: "SEBI PMS Regs 2020 → 2026 (Eff. Apr 1, 2027)", bullets: ["Harmonized Digital Disclosures Across PMS & PRIM"], examTrap: nil, diagram: .sebi2026GovernanceGrid, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "KEY OFFICERS", headline: "Principal & Compliance Roles", keyBox: "Min Net Worth ₹5 Cr Maintained Continuously", bullets: ["Principal Officer: Manages Investment Decisions", "Compliance Officer: Independent SEBI Reporting", "APMI Registration Mandatory for All PMS Firms"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • DISTRIBUTORS", headline: "APRN & Trail-Only Rules", keyBox: "What Every NISM XXI-A Distributor Must Follow", bullets: ["NISM Series XXI-A + APMI APRN Registration", "100% Ban on Upfront Commissions in PMS", "Zero Rebates, Pass-Backs or Assured Returns"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "ZERO UPFRONT", headline: "Strict Trail-Only Payouts", keyBox: "Trail Commission Paid Strictly Out of Client Fees", bullets: ["Pass NISM XXI-A + Hold Valid APMI APRN", "Upfront PMS Commissions Completely Banned", "Disclose All Distributor Fees Transparently"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "ETHICS CODE", headline: "APMI Code of Conduct", keyBox: "Fiduciary Suitability Over Commission Chasing", bullets: ["Zero Commission Pass-Backs or Hidden Rebates", "Never Promise Guaranteed or Indicative Returns", "Match Strategy Risk Strictly to Signed IPS"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • CONFLICTS", headline: "Associate Caps & SMART ODR", keyBox: "Related-Party Limits + 2-Tier Redressal", bullets: ["30% Total / 20% Single Associate Cap", "Explicit Prior Written Client Consent", "SCORES 2.0 → SMART ODR Arbitration"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "CONFLICT CAPS", headline: "30% / 20% Associate Limits", keyBox: "Max 30% Total Associates  |  Max 20% Single Associate", bullets: ["Requires Prior Informed Client Consent", "Segregated Client Bank & Demat Accounts", "Grievances: SCORES 2.0 → SMART ODR Portal"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "EXAM STRATEGY", headline: "10% Negative Marking Rule!", keyBox: "NISM XXI-A Deducts 0.10 Per Wrong Answer (NOT 0.25!)", bullets: ["100 MCQs • 2 Hours • 60% Passing Threshold", "Eliminate Distractors Before Smart Guessing"], examTrap: "NISM XXI-A has 10% negative marking (0.10/Q) — unlike 25% on Series VIII/XV!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: Under SEBI & APMI rules for PMS Distributors, how may distribution commissions be paid, and what is the minimum Net Worth for a SEBI-registered Portfolio Manager?",
            options: ["A) Upfront + Trail; ₹2 Crore", "B) Trail-only from client fees; ₹5 Crore", "C) Upfront capped at 1%; ₹10 Crore", "D) Advisory retainer; ₹1 Crore"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer Pinned in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "pms_u12_short.png", badge: "SEBI + APMI CODE",
            hookLine1: "₹5 CR NET WORTH", hookLine2: "& ZERO UPFRONT!",
            formula: "Net Worth ≥₹5 Cr  |  Trail-Only  |  Associates ≤30%/20%",
            bullets: ["NISM XXI-A + APMI APRN Mandatory for Distributors", "Upfront Commissions Strictly Banned by SEBI", "Grievances: SCORES 2.0 → SMART ODR"],
            trapText: "NISM XXI-A carries 10% negative marking (0.10/Q) — NOT 25% like Derivatives or RA!"
        )
    ),
]

let fm = FileManager.default
try! fm.createDirectory(atPath: baseThumbs, withIntermediateDirectories: true)
try! fm.createDirectory(atPath: baseShorts, withIntermediateDirectories: true)

var totalCards = 0
for pack in packs {
    let dirPath = "\(baseCards)/\(pack.dir)"
    try! fm.createDirectory(atPath: dirPath, withIntermediateDirectories: true)
    renderThumbnail(pack: pack, outPath: "\(baseThumbs)/\(pack.stem).png")
    renderQuizOutro(pack: pack, outPath: "\(dirPath)/quiz_outro.png")
    renderShortCard(pack: pack, outPath: "\(baseShorts)/\(pack.shortSpec.file)")
    totalCards += 1
    for beat in pack.beats {
        renderBeatCard(pack: pack, beat: beat, outPath: "\(dirPath)/\(beat.file)")
        totalCards += 1
    }
    print("V2_PACK_OK \(pack.dir) (thumb + 9 multi-beat cards + quiz_outro + 9:16 Short card)")
}
print("DONE totalThumbs=\(packs.count) total16x9Cards=\(totalCards) totalShortsCards=\(packs.count)")
