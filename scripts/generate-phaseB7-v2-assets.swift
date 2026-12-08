import AppKit
import Foundation

enum ThumbStyle {
    case stamp2026
    case splitAB
    case formulaHero
}

enum DiagramKind {
    case aifCategoriesSponsorGrid
    case proRataDematFlow
    case borrowingVs2xLeverage
    case waterfallTvpiJCurve
    case aifTax115ubMatrix
    case dissolution75vs25Flow
}

struct BeatCard {
    let file: String
    let sideLeft: Bool
    let speaker: String
    let isQuestion: Bool
    let segmentIdx: Int
    let tag: String
    let headline: String
    let keyBox: String
    let bullets: [String]
    let examTrap: String?
    let diagram: DiagramKind?
    let coldHookBanner: String?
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

// MARK: - YT-SOP v2.0 True Vector Diagrams (Phase B7 AIF Mega-Bundle)
func drawVectorDiagram(_ kind: DiagramKind, in box: NSRect, accent: NSColor) {
    roundRect(box, radius: 18, fill: hex(0x0B193D, alpha: 0.96), stroke: accent.withAlphaComponent(0.65), lw: 2.2)
    let x = box.origin.x
    let y = box.origin.y
    let w = box.width
    let h = box.height

    switch kind {
    case .aifCategoriesSponsorGrid:
        let colW = (w - 48) / 2.0
        roundRect(NSRect(x: x + 16, y: y + 18, width: colW, height: h - 36), radius: 14, fill: hex(0x132863), stroke: accent, lw: 2)
        drawStr("CATEGORY I & II AIF", at: NSPoint(x: x + 32, y: y + h - 56), font: .systemFont(ofSize: 20, weight: .black), color: accent)
        drawStr("2.5% OR ₹5 CR", at: NSPoint(x: x + 32, y: y + h - 106), font: .systemFont(ofSize: 34, weight: .black), color: .white)
        drawStr("• Lower of 2.5% Corpus / ₹5 Cr", at: NSPoint(x: x + 32, y: y + 66), font: .systemFont(ofSize: 17, weight: .bold), color: hex(0xCBD5E1))
        drawStr("• VC, PE, Private Credit, Real Estate", at: NSPoint(x: x + 32, y: y + 36), font: .systemFont(ofSize: 17, weight: .bold), color: hex(0xFCD34D))

        let rx = x + 32 + colW
        roundRect(NSRect(x: rx, y: y + 18, width: colW, height: h - 36), radius: 14, fill: hex(0x2D1B4E), stroke: hex(0xA855F7), lw: 2)
        drawStr("CATEGORY III AIF", at: NSPoint(x: rx + 16, y: y + h - 56), font: .systemFont(ofSize: 20, weight: .black), color: hex(0xD8B4FE))
        drawStr("5% OR ₹10 CR", at: NSPoint(x: rx + 16, y: y + h - 106), font: .systemFont(ofSize: 34, weight: .black), color: .white)
        drawStr("• Lower of 5% Corpus / ₹10 Cr", at: NSPoint(x: rx + 16, y: y + 66), font: .systemFont(ofSize: 17, weight: .bold), color: hex(0xCBD5E1))
        drawStr("• Hedge Funds, Long-Short, PIPE", at: NSPoint(x: rx + 16, y: y + 36), font: .systemFont(ofSize: 17, weight: .bold), color: hex(0xE9D5FF))

    case .proRataDematFlow:
        let items: [(String, String, UInt32)] = [
            ("REG 20(21)-(22)", "Strict Pro-Rata & Pari-Passu Rights", 0x38BDF8),
            ("DEMAT MANDATE", "Portfolio & Units on NSDL / CDSL", 0x10B981),
            ("REG 17A CIV", "Dedicated Co-Investment Vehicles", 0xF59E0B),
            ("TRUST + PPM", "Merchant Banker Filing & Custodian", 0xA855F7),
        ]
        let cw = (w - 42) / 2.0
        let ch = (h - 42) / 2.0
        for (i, item) in items.enumerated() {
            let col = CGFloat(i % 2)
            let row = CGFloat(1 - i / 2)
            let bx = x + 14 + col * (cw + 14)
            let by = y + 14 + row * (ch + 14)
            let c = hex(item.2)
            roundRect(NSRect(x: bx, y: by, width: cw, height: ch), radius: 12, fill: hex(0x132863), stroke: c.withAlphaComponent(0.78), lw: 2)
            drawStr(item.0, at: NSPoint(x: bx + 18, y: by + ch - 42), font: .systemFont(ofSize: 24, weight: .black), color: c)
            drawStr(item.1, at: NSPoint(x: bx + 18, y: by + 18), font: .systemFont(ofSize: 16, weight: .bold), color: .white)
        }

    case .borrowingVs2xLeverage:
        let colW = (w - 48) / 2.0
        roundRect(NSRect(x: x + 16, y: y + 18, width: colW, height: h - 36), radius: 14, fill: hex(0x132863), stroke: hex(0xF59E0B), lw: 2)
        drawStr("CAT I & II BORROWING", at: NSPoint(x: x + 30, y: y + h - 56), font: .systemFont(ofSize: 19, weight: .black), color: hex(0xFCD34D))
        drawStr("≤30 DAYS ONLY", at: NSPoint(x: x + 30, y: y + h - 102), font: .systemFont(ofSize: 30, weight: .black), color: .white)
        drawStr("• Min(20% Deal, 10% Funds, Undrawn)", at: NSPoint(x: x + 30, y: y + 66), font: .systemFont(ofSize: 15.5, weight: .bold), color: hex(0xCBD5E1))
        drawStr("• Max 4×/Yr • 30d Cool-Off • Defaulter Pays", at: NSPoint(x: x + 30, y: y + 36), font: .systemFont(ofSize: 15.5, weight: .bold), color: hex(0xFCA5A5))

        let rx = x + 32 + colW
        roundRect(NSRect(x: rx, y: y + 18, width: colW, height: h - 36), radius: 14, fill: hex(0x143330), stroke: hex(0x10B981), lw: 2)
        drawStr("CAT III LEVERAGE CAP", at: NSPoint(x: rx + 16, y: y + h - 56), font: .systemFont(ofSize: 19, weight: .black), color: hex(0x34D399))
        drawStr("MAX 2× NAV", at: NSPoint(x: rx + 16, y: y + h - 102), font: .systemFont(ofSize: 32, weight: .black), color: .white)
        drawStr("• ₹100Cr NAV → ≤₹200Cr Exposure", at: NSPoint(x: rx + 16, y: y + 66), font: .systemFont(ofSize: 16.5, weight: .bold), color: hex(0xCBD5E1))
        drawStr("• Investor Consent + Daily Risk Check", at: NSPoint(x: rx + 16, y: y + 36), font: .systemFont(ofSize: 16.5, weight: .bold), color: hex(0x6EE7B7))

    case .waterfallTvpiJCurve:
        drawStr("WORKED AIF MULTIPLES: ₹100Cr CALLED", at: NSPoint(x: x + 24, y: y + h - 44), font: .systemFont(ofSize: 19, weight: .black), color: accent)
        let boxY = y + 66
        roundRect(NSRect(x: x + 20, y: boxY, width: 194, height: 96), radius: 14, fill: hex(0x132863), stroke: accent, lw: 2)
        drawStr("DPI (REALIZED)", at: NSPoint(x: x + 36, y: boxY + 60), font: .systemFont(ofSize: 16, weight: .bold), color: hex(0x94A3B8))
        drawStr("0.60× (₹60Cr)", at: NSPoint(x: x + 32, y: boxY + 26), font: .systemFont(ofSize: 21.5, weight: .black), color: .white)

        drawStr("+", at: NSPoint(x: x + 226, y: boxY + 30), font: .systemFont(ofSize: 34, weight: .black), color: hex(0xFCD34D))

        roundRect(NSRect(x: x + 260, y: boxY, width: 204, height: 96), radius: 14, fill: hex(0x132863), stroke: hex(0xA855F7), lw: 2)
        drawStr("RVPI (RESIDUAL)", at: NSPoint(x: x + 276, y: boxY + 60), font: .systemFont(ofSize: 16, weight: .bold), color: hex(0x94A3B8))
        drawStr("0.90× (₹90Cr)", at: NSPoint(x: x + 272, y: boxY + 26), font: .systemFont(ofSize: 21.5, weight: .black), color: .white)

        drawStr("=", at: NSPoint(x: x + 476, y: boxY + 30), font: .systemFont(ofSize: 34, weight: .black), color: hex(0xFCD34D))

        roundRect(NSRect(x: x + 508, y: boxY, width: 234, height: 96), radius: 14, fill: hex(0x10B981, alpha: 0.22), stroke: hex(0x10B981), lw: 2.5)
        drawStr("TVPI (TOTAL VALUE)", at: NSPoint(x: x + 524, y: boxY + 60), font: .systemFont(ofSize: 16, weight: .black), color: hex(0x34D399))
        drawStr("1.50× EXACT", at: NSPoint(x: x + 524, y: boxY + 22), font: .systemFont(ofSize: 28, weight: .black), color: .white)

        drawStr("European Waterfall: 100% Capital → 8-10% Hurdle → Catch-Up → 80/20 Carry", at: NSPoint(x: x + 24, y: y + 24), font: .systemFont(ofSize: 17, weight: .bold), color: hex(0xCBD5E1))

    case .aifTax115ubMatrix:
        let rows: [(String, String, String)] = [
            ("TAX PROVISION", "CAT I & II (§115UB)", "CAT III (NO §115UB)"),
            ("Non-Business Gain", "Investor Pass-Through", "Taxed at Fund Level"),
            ("Finance Act §2(14)", "Deemed Capital Asset!", "Trust §161 / §164 MMR"),
            ("TDS / GIFT IFSC", "10% §194LBB (Form 64C)", "GIFT IFSC §10(4D) Exempt"),
        ]
        for (i, r) in rows.enumerated() {
            let ry = y + h - 54 - CGFloat(i) * 44
            let bg = i == 0 ? hex(0x132863) : (i % 2 == 1 ? hex(0x0E1F4D) : hex(0x0A1636))
            roundRect(NSRect(x: x + 14, y: ry, width: w - 28, height: 38), radius: 8, fill: bg)
            let f = NSFont.systemFont(ofSize: i == 0 ? 15.5 : 16.5, weight: i == 0 ? .black : .bold)
            drawStr(r.0, at: NSPoint(x: x + 26, y: ry + 9), font: f, color: i == 0 ? accent : .white)
            drawStr(r.1, at: NSPoint(x: x + 236, y: ry + 9), font: f, color: i == 0 ? hex(0x94A3B8) : hex(0x6EE7B7))
            drawStr(r.2, at: NSPoint(x: x + 485, y: ry + 9), font: f, color: i == 0 ? hex(0xFCD34D) : (i == 1 ? hex(0xFCA5A5) : hex(0xFCD34D)))
        }

    case .dissolution75vs25Flow:
        drawStr("SEBI REG 29B DISSOLUTION PERIOD (LIQUIDATION SCHEME BANNED!)", at: NSPoint(x: x + 22, y: y + h - 44), font: .systemFont(ofSize: 17.5, weight: .black), color: hex(0xFCA5A5))
        let boxY = y + 66
        roundRect(NSRect(x: x + 20, y: boxY, width: 218, height: 98), radius: 14, fill: hex(0x132863), stroke: accent, lw: 2)
        drawStr("STEP 1: EXIT BIDS", at: NSPoint(x: x + 36, y: boxY + 62), font: .systemFont(ofSize: 16, weight: .black), color: accent)
        drawStr("≥25% VALUE", at: NSPoint(x: x + 36, y: boxY + 24), font: .systemFont(ofSize: 27, weight: .black), color: .white)

        drawStr("→", at: NSPoint(x: x + 248, y: boxY + 32), font: .systemFont(ofSize: 30, weight: .black), color: hex(0xFCD34D))

        roundRect(NSRect(x: x + 282, y: boxY, width: 218, height: 98), radius: 14, fill: hex(0x143330), stroke: hex(0x10B981), lw: 2)
        drawStr("STEP 2: LP VOTE", at: NSPoint(x: x + 298, y: boxY + 62), font: .systemFont(ofSize: 16, weight: .black), color: hex(0x34D399))
        drawStr("≥75% VALUE", at: NSPoint(x: x + 298, y: boxY + 24), font: .systemFont(ofSize: 27, weight: .black), color: .white)

        drawStr("→", at: NSPoint(x: x + 510, y: boxY + 32), font: .systemFont(ofSize: 30, weight: .black), color: hex(0xFCD34D))

        roundRect(NSRect(x: x + 544, y: boxY, width: 200, height: 98), radius: 14, fill: hex(0x2D1B4E), stroke: hex(0xA855F7), lw: 2)
        drawStr("STEP 3: CAP", at: NSPoint(x: x + 560, y: boxY + 62), font: .systemFont(ofSize: 16, weight: .black), color: hex(0xD8B4FE))
        drawStr("≤ ORIG TENURE", at: NSPoint(x: x + 560, y: boxY + 26), font: .systemFont(ofSize: 22, weight: .black), color: .white)

        drawStr("Merchant Banker IM Required  •  25% Dissenting LPs Guaranteed Cash Exit", at: NSPoint(x: x + 22, y: y + 24), font: .systemFont(ofSize: 17, weight: .bold), color: hex(0xCBD5E1))
    }
}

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

        roundRect(NSRect(x: 56, y: 616, width: 296, height: 54), radius: 14, fill: hex(0x132863), stroke: accent.withAlphaComponent(0.8), lw: 2.2)
        roundRect(NSRect(x: 76, y: 635, width: 16, height: 16), radius: 8, fill: hex(0x10B981))
        drawStr("FINTEKPRO", at: NSPoint(x: 106, y: 628), font: .systemFont(ofSize: 24, weight: .black), color: .white)
        drawStr("ACADEMY", at: NSPoint(x: 248, y: 631), font: .systemFont(ofSize: 18, weight: .bold), color: hex(0x10B981))

        let badgeCol: NSColor = pack.thumbStyle == .stamp2026 ? hex(0xEF4444) : hex(0xF59E0B)
        let bFont = NSFont.systemFont(ofSize: 22, weight: .black)
        let bW = measure(pack.thumbBadge, font: bFont).width + 52
        roundRect(NSRect(x: 1224 - bW, y: 616, width: bW, height: 54), radius: 14, fill: badgeCol.withAlphaComponent(0.22), stroke: badgeCol, lw: 2.6)
        drawStr(pack.thumbBadge, at: NSPoint(x: 1224 - bW + 26, y: 630), font: bFont, color: pack.thumbStyle == .stamp2026 ? hex(0xFCA5A5) : hex(0xFCD34D))

        let pillText = "NISM XIX-A/B/C (AIF)  •  UNIT \(pack.unitNum)  •  \(pack.weightLabel)"
        let pillFont = NSFont.systemFont(ofSize: 24, weight: .black)
        let pillW = measure(pillText, font: pillFont).width + 52
        roundRect(NSRect(x: 56, y: 522, width: pillW, height: 56), radius: 14, fill: accent)
        drawStr(pillText, at: NSPoint(x: 82, y: 536), font: pillFont, color: hex(0x061028))

        let f1 = fit(pack.thumbLine1, maxW: 1160, maxS: 88, minS: 56, weight: .black)
        drawStr(pack.thumbLine1, at: NSPoint(x: 56, y: 386), font: f1, color: .white)
        let f2 = fit(pack.thumbLine2, maxW: 1160, maxS: 84, minS: 52, weight: .black)
        drawStr(pack.thumbLine2, at: NSPoint(x: 56, y: 276), font: f2, color: accent)

        let sf = fit(pack.thumbSub, maxW: 1160, maxS: 30, minS: 22, weight: .bold)
        drawStr(pack.thumbSub, at: NSPoint(x: 56, y: 204), font: sf, color: hex(0xCBD5E1))

        roundRect(NSRect(x: 56, y: 54, width: 920, height: 84), radius: 18, fill: hex(0x091638, alpha: 0.94), stroke: hex(0xFFFFFF, alpha: 0.18), lw: 2)
        let tf = fit(pack.trustStrip, maxW: 868, maxS: 22, minS: 17, weight: .heavy)
        drawStr(pack.trustStrip, at: NSPoint(x: 84, y: 84), font: tf, color: hex(0xE2E8F0))
    }, outPath: outPath)
}

func renderBeatCard(pack: UnitPack, beat: BeatCard, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)

        let hdrText = "NISM SERIES XIX-A/B/C (AIF)  •  UNIT \(pack.unitNum): \(pack.unitTitle)"
        let hdrFont = fit(hdrText, maxW: 1160, maxS: 20, minS: 15, weight: .bold)
        let hdrW = min(measure(hdrText, font: hdrFont).width + 52, 1220)
        roundRect(NSRect(x: 42, y: 1002, width: hdrW, height: 48), radius: 24, fill: hex(0x07102B, alpha: 0.90), stroke: accent.withAlphaComponent(0.6), lw: 1.8)
        drawStr(hdrText, at: NSPoint(x: 68, y: 1014), font: hdrFont, color: hex(0xE2E8F0))

        roundRect(NSRect(x: 1588, y: 1002, width: 290, height: 48), radius: 24, fill: hex(0xFFFFFF, alpha: 0.96), stroke: hex(0xCBD5E1, alpha: 0.6), lw: 1.5)
        roundRect(NSRect(x: 1612, y: 1018, width: 16, height: 16), radius: 8, fill: hex(0x10B981))
        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 1640, y: 1014), font: .systemFont(ofSize: 20, weight: .black), color: hex(0x07102B))

        let cardX: CGFloat = beat.sideLeft ? 56 : 1024
        let innerX: CGFloat = cardX + 38
        let card = NSRect(x: cardX, y: 170, width: 840, height: 760)
        roundRect(card, radius: 28, fill: hex(0x07102B, alpha: 0.92), stroke: accent.withAlphaComponent(0.88), lw: 3.5)

        let pillFill = beat.isQuestion ? hex(0xF59E0B) : accent
        let tagText = "\(beat.speaker)  •  \(beat.tag)"
        let tagFont = NSFont.systemFont(ofSize: 24, weight: .black)
        let tagW = min(measure(tagText, font: tagFont).width + 46, 764)
        roundRect(NSRect(x: innerX, y: 844, width: tagW, height: 54), radius: 14, fill: pillFill)
        drawStr(tagText, at: NSPoint(x: innerX + 22, y: 856), font: tagFont, color: hex(0x061028))

        let hFont = fit(beat.headline, maxW: 764, maxS: 44, minS: 28, weight: .black)
        drawStr(beat.headline, at: NSPoint(x: innerX, y: 758), font: hFont, color: .white)

        roundRect(NSRect(x: innerX, y: 636, width: 764, height: 96), radius: 16, fill: accent.withAlphaComponent(0.16), stroke: accent.withAlphaComponent(0.78), lw: 2.4)
        let fFont = fit(beat.keyBox, maxW: 716, maxS: 29, minS: 19, weight: .heavy)
        let fh = measure(beat.keyBox, font: fFont).height
        drawStr(beat.keyBox, at: NSPoint(x: innerX + 24, y: 636 + (96 - fh) / 2.0), font: fFont, color: hex(0xFCD34D))

        if let diagram = beat.diagram {
            drawVectorDiagram(diagram, in: NSRect(x: innerX, y: 376, width: 764, height: 238), accent: accent)
            if let firstBullet = beat.bullets.first {
                roundRect(NSRect(x: innerX, y: 266, width: 764, height: 88), radius: 16, fill: hex(0x132863, alpha: 0.94), stroke: hex(0xFFFFFF, alpha: 0.16), lw: 2)
                roundRect(NSRect(x: innerX + 24, y: 301, width: 18, height: 18), radius: 9, fill: accent)
                let bf = fit(firstBullet, maxW: 694, maxS: 27, minS: 19, weight: .bold)
                let bh = measure(firstBullet, font: bf).height
                drawStr(firstBullet, at: NSPoint(x: innerX + 56, y: 266 + (88 - bh) / 2.0), font: bf, color: .white)
            }
        } else {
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
            drawStr("NISM XIX (AIF)  |  Unit \(pack.unitNum)", at: NSPoint(x: badgeX + 30, y: 184), font: .systemFont(ofSize: 19, weight: .semibold), color: hex(0xCBD5E1))
        }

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

func renderQuizOutro(pack: UnitPack, outPath: String) {
    makeBitmap(w: 1920, h: 1080, {
        let accent = hex(pack.accentHex)
        roundRect(NSRect(x: 110, y: 110, width: 1700, height: 860), radius: 34, fill: hex(0x060E26, alpha: 0.95), stroke: accent, lw: 4)
        roundRect(NSRect(x: 110, y: 936, width: 1700, height: 34), radius: 16, fill: accent)

        roundRect(NSRect(x: 170, y: 826, width: 450, height: 60), radius: 14, fill: hex(0xEF4444))
        drawStr("1-MARK ACTIVE RECALL QUIZ", at: NSPoint(x: 200, y: 840), font: .systemFont(ofSize: 26, weight: .black), color: .white)

        roundRect(NSRect(x: 646, y: 826, width: 580, height: 60), radius: 14, fill: hex(0xF59E0B, alpha: 0.18), stroke: hex(0xF59E0B), lw: 2.2)
        drawStr("PAUSE & COMMENT A / B / C / D BELOW!", at: NSPoint(x: 676, y: 841), font: .systemFont(ofSize: 24, weight: .black), color: hex(0xFCD34D))

        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 1420, y: 840), font: .systemFont(ofSize: 28, weight: .black), color: hex(0x10B981))

        roundRect(NSRect(x: 170, y: 636, width: 1580, height: 156), radius: 22, fill: hex(0x102152), stroke: accent.withAlphaComponent(0.75), lw: 2.5)
        drawWrapped(pack.quiz.question, in: NSRect(x: 206, y: 650, width: 1508, height: 126), font: .systemFont(ofSize: 34, weight: .bold), color: .white)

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

        roundRect(NSRect(x: 170, y: 230, width: 640, height: 84), radius: 18, fill: accent)
        drawStr("partner.fintekpro.com  •  AIF Mock Exams", at: NSPoint(x: 206, y: 256), font: .systemFont(ofSize: 28, weight: .black), color: hex(0x061028))

        roundRect(NSRect(x: 840, y: 230, width: 910, height: 84), radius: 18, fill: hex(0x132863), stroke: hex(0x10B981), lw: 2.2)
        let hf = fit(pack.quiz.footerHint, maxW: 860, maxS: 24, minS: 18, weight: .bold)
        drawStr(pack.quiz.footerHint, at: NSPoint(x: 870, y: 258), font: hf, color: hex(0x6EE7B7))

        drawStr("Educational Series XIX-A/B/C prep only. AIF investments carry high market & illiquidity risk. Verify latest SEBI circulars.", at: NSPoint(x: 170, y: 152), font: .systemFont(ofSize: 22, weight: .medium), color: hex(0x94A3B8))
    }, outPath: outPath)
}

func renderShortCard(pack: UnitPack, outPath: String) {
    makeBitmap(w: 1080, h: 1920, {
        let accent = hex(pack.accentHex)
        let bgGrad = NSGradient(starting: hex(0x050B1F), ending: hex(0x101B45))!
        bgGrad.draw(in: NSRect(x: 0, y: 0, width: 1080, height: 1920), angle: -45)

        roundRect(NSRect(x: 0, y: 1898, width: 1080, height: 22), radius: 0, fill: accent)

        roundRect(NSRect(x: 64, y: 1640, width: 410, height: 64), radius: 16, fill: hex(0x132863), stroke: accent, lw: 2.5)
        drawStr("FINTEKPRO ACADEMY", at: NSPoint(x: 100, y: 1656), font: .systemFont(ofSize: 28, weight: .black), color: .white)

        let bFont = NSFont.systemFont(ofSize: 24, weight: .black)
        let bW = measure(pack.shortSpec.badge, font: bFont).width + 44
        roundRect(NSRect(x: 1016 - bW, y: 1640, width: bW, height: 64), radius: 16, fill: hex(0xEF4444))
        drawStr(pack.shortSpec.badge, at: NSPoint(x: 1016 - bW + 22, y: 1656), font: bFont, color: .white)

        let h1 = fit(pack.shortSpec.hookLine1, maxW: 952, maxS: 74, minS: 48, weight: .black)
        drawStr(pack.shortSpec.hookLine1, at: NSPoint(x: 64, y: 1490), font: h1, color: .white)
        let h2 = fit(pack.shortSpec.hookLine2, maxW: 952, maxS: 72, minS: 46, weight: .black)
        drawStr(pack.shortSpec.hookLine2, at: NSPoint(x: 64, y: 1392), font: h2, color: accent)

        roundRect(NSRect(x: 64, y: 1210, width: 952, height: 130), radius: 22, fill: accent.withAlphaComponent(0.18), stroke: accent, lw: 3)
        let ff = fit(pack.shortSpec.formula, maxW: 900, maxS: 34, minS: 22, weight: .black)
        let fh = measure(pack.shortSpec.formula, font: ff).height
        drawStr(pack.shortSpec.formula, at: NSPoint(x: 90, y: 1210 + (130 - fh) / 2.0), font: ff, color: hex(0xFCD34D))

        var py: CGFloat = 1044
        for b in pack.shortSpec.bullets.prefix(3) {
            roundRect(NSRect(x: 64, y: py, width: 830, height: 118), radius: 20, fill: hex(0x132863, alpha: 0.94), stroke: hex(0xFFFFFF, alpha: 0.16), lw: 2.2)
            roundRect(NSRect(x: 92, y: py + 49, width: 20, height: 20), radius: 10, fill: accent)
            let bf = fit(b, maxW: 740, maxS: 30, minS: 21, weight: .bold)
            let bh = measure(b, font: bf).height
            drawStr(b, at: NSPoint(x: 130, y: py + (118 - bh) / 2.0), font: bf, color: .white)
            py -= 142
        }

        roundRect(NSRect(x: 64, y: 540, width: 830, height: 150), radius: 22, fill: hex(0x7F1D1D, alpha: 0.94), stroke: hex(0xEF4444), lw: 3)
        drawStr("EXAM TRAP TO AVOID", at: NSPoint(x: 94, y: 644), font: .systemFont(ofSize: 24, weight: .black), color: hex(0xFCA5A5))
        drawWrapped(pack.shortSpec.trapText, in: NSRect(x: 94, y: 556, width: 770, height: 80), font: .systemFont(ofSize: 26, weight: .bold), color: .white)

        roundRect(NSRect(x: 64, y: 370, width: 830, height: 116), radius: 22, fill: accent)
        drawStr("FULL 2-MIN LESSON LINKED BELOW", at: NSPoint(x: 110, y: 432), font: .systemFont(ofSize: 30, weight: .black), color: hex(0x061028))
        drawStr("NISM XIX (AIF) Unit \(pack.unitNum)  •  @fintekpro", at: NSPoint(x: 110, y: 392), font: .systemFont(ofSize: 24, weight: .bold), color: hex(0x061028))
    }, outPath: outPath)
}

let baseCards = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/phaseB7-v2-cards"
let baseShorts = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/phaseB7-shorts-cards"
let baseThumbs = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/thumbnails"

let packs: [UnitPack] = [
    UnitPack(
        dir: "aif_u01", stem: "NISM_XIX_U01_AIF_Categories_Corpus_Sponsor_2026_16x9_v01",
        unitNum: "01", weightLabel: "CORE AIF", unitTitle: "AIF CATEGORIES & SPONSOR RULES",
        thumbStyle: .stamp2026, thumbBadge: "2026 ANGEL OVERHAUL",
        thumbLine1: "₹20Cr AIF CORPUS", thumbLine2: "& 5%/₹10Cr TRAP!",
        thumbSub: "Cat I vs II vs III • Sponsor Continuing Interest • Accredited-Only Angels",
        trustStrip: "SEBI AIF MASTER CIRCULAR 2026  •  XIX-A / B / C  •  QUIZ INSIDE",
        accentHex: 0x38BDF8,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • AIF BASICS", headline: "Cat I, II & III Essentials", keyBox: "Statutory Corpus Floors + Sponsor Skin-in-the-Game", bullets: ["Cat I (VC/Infra/Angel) vs Cat II (PE/Credit) vs Cat III", "₹20Cr Min Corpus & ₹1Cr Investor Ticket", "Post-Sept 2025 Accredited-Only Angel Funds"], examTrap: nil, diagram: nil, coldHookBanner: "SEBI AIF 2026: Cat I/II/III, ₹20Cr Corpus & Sponsor Interest Trap"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "3 AIF CATEGORIES", headline: "Where Each AIF Invests", keyBox: "Cat I: Desirable  |  Cat II: PE/Debt  |  Cat III: Hedge", bullets: ["Cat I: VC, SME, Social Impact, Infra & Angel", "Cat II: Private Equity, Private Credit, Real Estate, FoF", "Cat III: Hedge, Long-Short & Complex Derivatives"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "STATUTORY FLOORS", headline: "Corpus, Ticket & Cap", keyBox: "₹20Cr Corpus  •  ₹1Cr Ticket  •  Max 1,000 LPs", bullets: ["Social Impact Min ₹10Cr | Angel Fund Min ₹5Cr", "Employees/Directors of AIF/Manager: ₹25L Min", "Hard Investor Ceiling: 1,000 Per AIF Scheme"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • SKIN IN GAME", headline: "Sponsor Continuing Interest", keyBox: "Mandatory Manager/Sponsor Capital Commitment", bullets: ["Cat I & II Formula: Lower of 2.5% or ₹5 Cr", "Cat III Formula: Lower of 5% or ₹10 Cr", "Zero Waiver via Management Fee Offsets"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "CONTINUING INTEREST", headline: "2.5%/₹5Cr vs 5%/₹10Cr", keyBox: "SEBI Mandates Genuine Committed Capital Over Life", bullets: ["Sponsor/Manager Continuing Interest Cannot Be Waived"], examTrap: nil, diagram: .aifCategoriesSponsorGrid, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "SPONSOR TRAP", headline: "Lower Of — Not Higher!", keyBox: "Exam Distractor Swaps 'Lower' for 'Higher'!", bullets: ["Cat I & II: LOWER of 2.5% Corpus or ₹5 Cr", "Cat III: LOWER of 5% Corpus or ₹10 Cr"], examTrap: "Continuing interest CANNOT be met via fee waivers — must be genuine committed capital!", diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • 2026 REFORM", headline: "Angel Funds & Accredited LPs", keyBox: "Post-Sept 2025 SEBI Angel Fund Overhaul", bullets: ["New Angel Funds: 100% Accredited Investors Only", "Legacy Angel Transition Cutoff: March 31, 2027", "Accredited LP Ticket Exemption & LVF Access"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "2025–2026 UPDATE", headline: "Accredited-Only Angels", keyBox: "Post-Sept 2025: Exclusively Accredited Investors", bullets: ["All New Angel Funds Onboard Only Accredited LPs", "Legacy Angel Funds: Transition by Mar 31, 2027", "Chapter III-A Governs Standalone Angel Structures"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "TICKET EXEMPTION", headline: "Accredited vs Standard LPs", keyBox: "Accredited LPs Bypass ₹1Cr Floor & Unlock LVFs", bullets: ["Standard AIF Investor Floor Always ₹1 Crore", "Accredited Investors Unlock Large Value Funds"], examTrap: "Only Accredited Investors (or ₹25L AIF employees) get relief from the ₹1 Crore floor!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: What is the mandatory minimum Sponsor/Manager Continuing Interest for a Category III AIF under SEBI Regulations?",
            options: ["A) Lower of 2.5% or ₹5 Cr", "B) Lower of 5% or ₹10 Cr", "C) Higher of 5% or ₹10 Cr", "D) 1% of Daily NAV"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "aif_u01_short.png", badge: "2026 AIF RULE",
            hookLine1: "CAT I/II vs CAT III", hookLine2: "SPONSOR INTEREST!",
            formula: "Cat I/II: min(2.5%, ₹5Cr)  |  Cat III: min(5%, ₹10Cr)",
            bullets: ["Min Corpus: ₹20Cr (Social ₹10Cr, Angel ₹5Cr)", "Min Ticket: ₹1Cr (AIF Employees ₹25L)", "Post-Sept 2025 Angel Funds: Accredited LPs Only"],
            trapText: "Always LOWER of % or ₹ cap — and NEVER waived via management fee offsets!"
        )
    ),
    UnitPack(
        dir: "aif_u02", stem: "NISM_XIX_U02_AIF_Structuring_PPM_ProRata_Demat_16x9_v01",
        unitNum: "02", weightLabel: "STRUCTURING", unitTitle: "TRUST, PPM, PRO-RATA & DEMAT",
        thumbStyle: .splitAB, thumbBadge: "REG 20(21) MANDATE",
        thumbLine1: "SIDE-LETTER BAN:", thumbLine2: "PRO-RATA & DEMAT",
        thumbSub: "Why Trusts Dominate • Merchant Banker PPM • Reg 17A CIV • NSDL/CDSL",
        trustStrip: "SEBI REG 20(21)–(22) & REG 17A CIV  •  XIX-A / B / C  •  QUIZ INSIDE",
        accentHex: 0x10B981,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • STRUCTURE", headline: "Why 90%+ AIFs Are Trusts", keyBox: "Trust vs LLP vs Company + Side-Letter Crackdown", bullets: ["Indian Trusts Act 1882 Multi-Scheme Agility", "Merchant Banker PPM Filing & Custodian Setup", "SEBI Reg 20(21) Pro-Rata & Pari-Passu Mandate"], examTrap: nil, diagram: nil, coldHookBanner: "AIF Architecture: Trusts, Merchant Banker PPM, Reg 20(21) & Demat"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "LEGAL VEHICLES", headline: "Trust vs LLP vs Company", keyBox: "Trusts Dominate India (>90% of All Registered AIFs)", bullets: ["Trust (1882 Act): Multi-Scheme & Clean Governance", "Independent Trustee Safeguards Investor Interests", "Lower Statutory Filings vs Companies Act Entities"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "FUND ECOSYSTEM", headline: "PPM & Key Service Providers", keyBox: "PPM Filed via SEBI-Registered Merchant Banker", bullets: ["Private Placement Memorandum (PPM) + Contribution Agmt", "Independent Custodian Mandatory for Asset Safekeeping", "RTA Manages Unit Registry & Investor KYC"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • LP PARITY", headline: "SEBI Reg 20(21)–(22) Rule", keyBox: "Ending Discriminatory VIP Side Letters in AIFs", bullets: ["Strict Pro-Rata Capital Drawdowns & Distributions", "Pari-Passu Treatment Across Scheme Investors", "Narrow Carve-Outs: Excused, Defaulting & Fee Classes"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "2026 ARCHITECTURE", headline: "Pro-Rata, Demat & CIVs", keyBox: "4 Pillars of Modern SEBI AIF Governance", bullets: ["Every Investor Participates Pro-Rata to Commitment"], examTrap: nil, diagram: .proRataDematFlow, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "PERMITTED EXCEPTIONS", headline: "3 Narrow Carve-Outs Only", keyBox: "Only Statutory Exceptions Allow Non-Pro-Rata Split", bullets: ["Excused / Excluded Investors (Legal/Regulatory Bar)", "Defaulting LPs Failing Capital Drawdown Calls"], examTrap: "Secret side letters giving VIP LPs cherry-picked deals violate Reg 20(21)–(22)!", diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • DEMAT & CIV", headline: "Demat Units & Reg 17A CIV", keyBox: "NSDL/CDSL Reporting + Co-Investment Vehicles", bullets: ["Mandatory Demat of Underlying AIF Investments", "AIF Investor Units Reported to NSDL & CDSL", "Reg 17A Dedicated CIV Schemes & LVF Exemptions"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "CUSTODY INTEGRITY", headline: "Mandatory Demat Ecosystem", keyBox: "Portfolio Securities + Investor Units on Depositories", bullets: ["Underlying Investments Held in Demat Form", "AIF Unit Values & Details Synced to NSDL/CDSL", "Prevents Unauthorized Issuance & Aids Transfers"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "CO-INVESTMENT", headline: "Reg 17A CIV & LVF Relief", keyBox: "Dedicated CIVs Run Alongside Cat I & II Main Funds", bullets: ["Reg 17A: Co-Investment Vehicle (CIV) Scheme Route", "LVFs (Accredited LPs): Streamlined PPM Exemptions"], examTrap: "PPM MUST be filed through a Merchant Banker — standard AIFs cannot skip it!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: Under SEBI Regulations 20(21) and 20(22), capital drawdowns and distribution of proceeds in an AIF scheme must strictly follow:",
            options: ["A) Fund Manager's Discretion", "B) Pro-Rata & Pari-Passu Rights", "C) First-Come First-Served Priority", "D) Equal Fixed Rupee Amounts"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "aif_u02_short.png", badge: "REG 20(21) RULE",
            hookLine1: "SECRET AIF SIDE", hookLine2: "LETTERS BANNED!",
            formula: "Reg 20(21)-(22) = Strict Pro-Rata & Pari-Passu LP Rights",
            bullets: [">90% Indian AIFs = Trusts (Indian Trusts Act 1882)", "PPM Filed Through SEBI-Registered Merchant Banker", "Portfolio & Investor Units Reported to NSDL/CDSL"],
            trapText: "Only Excused LPs, Defaulting LPs, or Disclosed Fee Classes allow non-pro-rata splits!"
        )
    ),
    UnitPack(
        dir: "aif_u03", stem: "NISM_XIX_U03_AIF_Concentration_Borrowing_2x_Leverage_16x9_v01",
        unitNum: "03", weightLabel: "RISK & CAPS", unitTitle: "25% CAP, 30D BORROWING & 2× NAV",
        thumbStyle: .formulaHero, thumbBadge: "HIGH-YIELD CAPS",
        thumbLine1: "25% CAP vs", thumbLine2: "CAT III 2× NAV!",
        thumbSub: "Concentration Limits • Cat I/II 30-Day Drawdown Borrowing • 4×/Yr Guardrail",
        trustStrip: "SEBI REG 16/17 DRAWDOWN BORROWING  •  CAT III 2× NAV  •  QUIZ INSIDE",
        accentHex: 0xF59E0B,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • HARD CAPS", headline: "Concentration & Leverage", keyBox: "Single-Company Caps + Cat I/II Borrowing vs Cat III 2×", bullets: ["Cat I & II: 25% Standard / 50% LVF Single-Company", "Cat III: 10% Standard / 20% LVF Single-Company", "Cat I/II 30-Day Borrowing vs Cat III 2× NAV Ceiling"], examTrap: nil, diagram: nil, coldHookBanner: "AIF Risk Guardrails: 25%/10% Caps, 30-Day Borrowing & 2× NAV Leverage"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "CAT I & II CAP", headline: "25% Single-Company Limit", keyBox: "Cat I & II: ≤25% Investable Funds (≤50% for LVFs)", bullets: ["Standard Cat I & II: Max 25% in 1 Investee Co.", "Large Value Funds (LVFs): Doubled to Max 50%", "Measured on Investable Funds (Net of Expenses)"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "CAT III CAP", headline: "10% Tighter Hedge Cap", keyBox: "Cat III: ≤10% Investable Funds / NAV (≤20% LVFs)", bullets: ["Closed-Ended Cat III: ≤10% of Investable Funds", "Open-Ended Cat III: ≤10% of Net Asset Value (NAV)", "LVF Accredited Cat III: Expanded to ≤20% Cap"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • BORROWING TRAP", headline: "Can Cat I/II Ever Borrow?", keyBox: "No Investment Leverage — Strict Drawdown Exception", bullets: ["Reg 16 & 17 Ban Leverage for Making Investments", "Temporary Borrowing Allowed for Drawdown Shortfall", "4 Strict SEBI Guardrails + Defaulter Pays Interest"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "BORROWING VS LEVERAGE", headline: "30-Day Rule vs 2× NAV", keyBox: "Compare Cat I/II Emergency Bridge vs Cat III Leverage", bullets: ["Cat I/II Borrowing Strictly Covers Delayed LP Drawdowns"], examTrap: nil, diagram: .borrowingVs2xLeverage, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "4 HARD GUARDRAILS", headline: "Drawdown Borrowing Caps", keyBox: "Min(20% Deal, 10% Funds, Undrawn) • ≤30d • 4×/Yr", bullets: ["30-Day Mandatory Cooling-Off Between Borrowings", "Tenure Cannot Exceed 30 Days (Max 4 Occasions/Yr)"], examTrap: "Borrowing interest MUST be charged EXCLUSIVELY to the defaulting investor — never pooled!", diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • CAT III 2×", headline: "Category III 2× Leverage", keyBox: "Futures, Options & Prime Brokerage Risk Ceiling", bullets: ["Hard Ceiling: Gross Leveraged Exposure ≤2× NAV", "Requires Explicit Investor Consent in PPM", "Immediate SEBI + Investor Reporting on Breach"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "HEDGE LEVERAGE", headline: "2× NAV Hard Ceiling", keyBox: "Gross Exposure / NAV ≤ 2.00× (With PPM Consent)", bullets: ["Permitted Only for Category III AIF Schemes", "Includes Derivatives Exposure & Prime Borrowing", "Continuous End-of-Day Leverage Monitoring Required"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "WORKED CHECK", headline: "₹100Cr NAV → ₹200Cr Max", keyBox: "Breach of 2× NAV Triggers Immediate SEBI Report!", bullets: ["₹100Cr NAV × 2 = ₹200Cr Max Gross Exposure", "Any Passive/Active Breach Reported Immediately"], examTrap: "Cat III leverage is capped at 2× NAV — NOT 2× Corpus or 1.25× (that's PMS 2026)!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: What are the standard single-company concentration cap for Category I/II AIFs and the maximum leverage ceiling for Category III AIFs?",
            options: ["A) 10% & 1.25× AUM", "B) 25% & 2× NAV", "C) 50% & 3× NAV", "D) 15% & 2× Corpus"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "aif_u03_short.png", badge: "EXAM KILLER",
            hookLine1: "CAT I/II 30-DAY RULE", hookLine2: "vs CAT III 2× NAV!",
            formula: "Cat I/II Cap = 25% (50% LVF)  |  Cat III = 10% & ≤2× NAV",
            bullets: ["Cat I/II Borrow: Min(20% Deal, 10% Funds, Undrawn)", "Max 30 Days • Max 4×/Yr • 30-Day Cooling-Off", "Cat III: ₹100Cr NAV → Max ₹200Cr Gross Exposure"],
            trapText: "Drawdown-shortfall borrowing interest MUST be charged solely to the defaulting LP!"
        )
    ),
    UnitPack(
        dir: "aif_u04", stem: "NISM_XIX_U04_AIF_Waterfall_IRR_TVPI_DPI_Valuation_16x9_v01",
        unitNum: "04", weightLabel: "NUMERICALS", unitTitle: "TVPI 1.50×, WATERFALL & VALUATION",
        thumbStyle: .formulaHero, thumbBadge: "WORKED NUMERIC",
        thumbLine1: "TVPI = 1.50×", thumbLine2: "& 80/20 WATERFALL!",
        thumbSub: "DPI + RVPI Worked • J-Curve • European vs American Clawback • IPEV 6-Mo",
        trustStrip: "WORKED TVPI/DPI/RVPI  •  EUROPEAN WATERFALL  •  SEBI IPEV VALUATION",
        accentHex: 0xA855F7,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • MULTIPLES", headline: "DPI, RVPI & TVPI Worked", keyBox: "₹100Cr Called • ₹60Cr Distributed • ₹90Cr Residual", bullets: ["DPI (Realized) + RVPI (Unrealized) = TVPI (Total)", "J-Curve Early Dip Before Private Equity Exits", "European Waterfall, 8% Hurdle & IPEV Valuation"], examTrap: nil, diagram: nil, coldHookBanner: "Worked AIF Numeric: DPI 0.60× + RVPI 0.90× = TVPI 1.50× & Waterfall"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "WORKED FORMULA", headline: "DPI 0.60× + RVPI 0.90×", keyBox: "TVPI = DPI + RVPI = 0.60× + 0.90× = 1.50×!", bullets: ["Paid-In Capital = ₹100Cr; Total Value = ₹150Cr"], examTrap: nil, diagram: .waterfallTvpiJCurve, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "J-CURVE & IRR", headline: "Why Early IRR Looks Red", keyBox: "Early Fees & Drawdowns Create the Classic J-Curve", bullets: ["DPI Tracks Hard Cash Returned to LPs", "RVPI Tracks Unsold Fair Market Value (Unrealized)", "J-Curve Inflects Upward Once Exits Harvest Gains"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • WATERFALL", headline: "European vs American Split", keyBox: "Capital → 8-10% Hurdle → Catch-Up → 80/20 Carry", bullets: ["European Whole-Fund: LPs Recover 100% Capital First", "American Deal-by-Deal: Earlier GP Carry Payouts", "Clawback Protects LPs If Later Deals Lose Money"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "EUROPEAN WATERFALL", headline: "LP-Friendly 4-Tier Cascade", keyBox: "Tier 1: Capital → Tier 2: 8–10% Hurdle → Catch-Up → 80/20", bullets: ["100% Paid-In Capital Returned to LPs First", "Preferred Hurdle Rate (8%–10% Compounded Annually)", "GP Catch-Up Then 80% LP / 20% GP Carried Interest"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "CLAWBACK GUARDRAIL", headline: "American Waterfall Risk", keyBox: "Deal-by-Deal Carry Requires Mandatory Clawback!", bullets: ["American Waterfall Pays GP Carry on Early Winners", "Clawback Forces GP to Return Excess Carry at End"], examTrap: "European (Whole-Fund) is MORE LP-friendly than American (Deal-by-Deal)!", diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • VALUATION", headline: "SEBI IPEV & Benchmarking", keyBox: "Standardized Fair Valuation & 7-Month Reporting", bullets: ["IPEV Guidelines + Independent Valuer Every 6 Months", "7-Month Audited Submission to Benchmarking Agencies", "CRISIL, NSE Data & Preqin Net IRR / PME Benchmarks"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "SEBI VALUATION", headline: "IPEV + 6-Month Independent", keyBox: "Independent Registered Valuer Every 6 Months (Cat I/II)", bullets: ["Valuation Method Aligned With IPEV Standards", "Material Changes in Methodology Require Disclosure", "Ensures Fair NAV & Transparent RVPI Reporting"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "BENCHMARKING", headline: "7-Month Benchmarking Rule", keyBox: "Submit Audited Data Within 7 Months of FY-End", bullets: ["SEBI Agencies: CRISIL, NSE Data & Analytics, Preqin", "Compares Net IRR & Public Market Equivalent (PME)"], examTrap: "Benchmarking deadline is 7 MONTHS after FY-end — independent valuation every 6 MONTHS!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: An AIF has ₹100 Cr Paid-In Capital, ₹60 Cr Distributed to LPs, and ₹90 Cr Residual Portfolio Value. What is its TVPI?",
            options: ["A) 0.60×", "B) 0.90×", "C) 1.50× (DPI 0.60× + RVPI 0.90×)", "D) 2.50×"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "aif_u04_short.png", badge: "WORKED NUMERIC",
            hookLine1: "DPI 0.60× + RVPI 0.90×", hookLine2: "= TVPI 1.50×!",
            formula: "TVPI = (Distributed + Residual) ÷ Paid-In Capital",
            bullets: ["European Waterfall: 100% Capital → 8% Hurdle → 80/20", "American Deal-by-Deal Requires GP Clawback Clause", "IPEV Valuer Every 6 Mo • Benchmarking Within 7 Mo"],
            trapText: "European (Whole-Fund) is LP-friendly; American (Deal-by-Deal) pays GP earlier!"
        )
    ),
    UnitPack(
        dir: "aif_u05", stem: "NISM_XIX_U05_AIF_Taxation_115UB_Sec2_14_Cat3_2026_16x9_v01",
        unitNum: "05", weightLabel: "20% WEIGHT", unitTitle: "AIF TAXATION: §115UB & §2(14)",
        thumbStyle: .stamp2026, thumbBadge: "FINANCE ACT §2(14)",
        thumbLine1: "AIF TAX 2026:", thumbLine2: "§115UB vs CAT III!",
        thumbSub: "Cat I/II Pass-Through • Sec 2(14) Capital Asset Shield • 10% §194LBB TDS",
        trustStrip: "FINANCE ACT 2025–2026 SEC 2(14)  •  15–20% EXAM WEIGHT  •  QUIZ INSIDE",
        accentHex: 0xEF4444,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • TAX PASS-THROUGH", headline: "Cat I/II vs Cat III Taxation", keyBox: "Sec 115UB Pass-Through vs Cat III Fund-Level Tax", bullets: ["Cat I & II: Non-Business Income Taxed at Investor Level", "Finance Act §2(14): Cat I/II Securities = Capital Assets", "Cat III: Zero §115UB Pass-Through (Fund Pays Tax!)"], examTrap: nil, diagram: nil, coldHookBanner: "AIF Taxation 2026: Sec 115UB Pass-Through, Sec 2(14) Shield & Cat III"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "CAT I & II TAX", headline: "Sec 10(23FBA) & §115UB", keyBox: "Capital Gains, Dividends & Interest Pass Through!", bullets: ["Listed Equity: 12.5% LTCG (>12m) / 20% STCG", "Unlisted Shares: 12.5% LTCG (>24m Holding)", "Income Retains Exact Character in LP's Hands"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "LOSS & MMR TRAP", headline: "Business Income = MMR!", keyBox: "Business Profits Taxed Inside Fund at MMR!", bullets: ["Business Income NEVER Passes Through to LPs", "Capital Losses Pass Through Only If Units Held ≥12m"], examTrap: "Units held under 12 months CANNOT pass capital losses through to investors!", diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • §2(14) SHIELD", headline: "Finance Act Sec 2(14) Fix", keyBox: "Statutory Capital Asset Characterisation + TDS", bullets: ["Ends Litigation Re-Characterising PE as Business", "Sec 194LBB: 10% TDS (Residents) / DTAA (NRIs)", "Form 64C to Investors & Form 64D to Income Tax"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "TAX COMPARISON", headline: "Cat I/II vs Cat III Matrix", keyBox: "Statutory §2(14) Shield Protects Cat I & II Pass-Through", bullets: ["Sec 2(14) Deems ALL Cat I/II AIF Securities Capital Assets"], examTrap: nil, diagram: .aifTax115ubMatrix, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "TDS & FORMS", headline: "Sec 194LBB & Form 64C/64D", keyBox: "10% Resident TDS  •  Rates in Force for NRIs (DTAA)", bullets: ["Form 64C: Annual Income Statement Issued to LPs", "Form 64D: Statutory Filing to Income Tax Dept"], examTrap: "Cat I/II TDS under Sec 194LBB is 10% for Residents — NOT 20% or 30%!", diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • CAT III & GIFT", headline: "Cat III & GIFT IFSC Tax", keyBox: "Fund-Level Trust Taxation vs IFSC Exemption", bullets: ["Cat III: NO Pass-Through Under Section 115UB", "Determinate Trust (§161) vs Indeterminate (§164 MMR)", "GIFT City IFSC Specified Fund: Sec 10(4D) Shield"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "CAT III FUND TAX", headline: "Taxed at Entity Level", keyBox: "Determinate Trust (§161) vs Indeterminate (§164 MMR)", bullets: ["Cat III Pays Tax Before Distributing Net Returns", "Determinate: Shares Known → Investor-Rate Tax", "Indeterminate: Shares Unknown → Max Marginal Rate"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "GIFT IFSC BONUS", headline: "GIFT IFSC Sec 10(4D)", keyBox: "Specified Cat III Funds in IFSC Unlock NRI Exemptions", bullets: ["Eligible Non-Resident LPs Enjoy Sec 10(4D) Relief", "Major Catalyst for Global Hedge Funds in GIFT City"], examTrap: "NEVER mark Cat III as pass-through — ONLY Cat I & Cat II qualify under Sec 115UB!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: Under Section 194LBB of the Income Tax Act, what TDS rate does a Category I or II AIF deduct on non-business distributions to Resident Investors?",
            options: ["A) 0% Exempt", "B) 10% (With Form 64C)", "C) 20% Flat", "D) 30% Maximum Marginal Rate"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "aif_u05_short.png", badge: "FINANCE ACT §2(14)",
            hookLine1: "CAT I/II PASS-THROUGH", hookLine2: "vs CAT III FUND TAX!",
            formula: "Cat I/II: §115UB + §2(14) Capital Asset + 10% §194LBB TDS",
            bullets: ["Business Income Taxed Inside Fund at MMR", "Capital Loss Passes Through Only If Held ≥12m", "Cat III: Zero §115UB; GIFT IFSC Gets §10(4D)"],
            trapText: "Cat III AIFs NEVER get Section 115UB pass-through — tax is paid at the fund level!"
        )
    ),
    UnitPack(
        dir: "aif_u06", stem: "NISM_XIX_U06_AIF_Dissolution_Period_75Pct_Governance_16x9_v01",
        unitNum: "06", weightLabel: "2026 GOVERNANCE", unitTitle: "REG 29B DISSOLUTION & CTR",
        thumbStyle: .stamp2026, thumbBadge: "REG 29B NEW RULE",
        thumbLine1: "LIQUIDATION BANNED:", thumbLine2: "75% & 25% RULE!",
        thumbSub: "SEBI Reg 29B Dissolution Period • 30-Day Annual CTR • 25% Neg Marking",
        trustStrip: "SEBI REG 29B & 2026 INOPERATIVE FUNDS  •  XIX-A / B / C  •  QUIZ INSIDE",
        accentHex: 0x06B6D4,
        beats: [
            BeatCard(file: "card_t01.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 1, tag: "Q1 • REG 29B", headline: "Liquidation Scheme Ban!", keyBox: "SEBI Replaced Liquidation Schemes With Dissolution Period", bullets: ["Permanent Ban on Launching New Liquidation Schemes", "Reg 29B: ≥75% LP Approval + ≥25% Mandatory Bids", "30-Day Annual CTR & 25% Negative Marking Strategy"], examTrap: nil, diagram: nil, coldHookBanner: "SEBI Reg 29B Overhaul: 75% Approval, 25% Bids & 2026 Governance"),
            BeatCard(file: "card_t02a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "TENURE & EXIT", headline: "Extension & Ban Rule", keyBox: "Max 2-Yr Extension (2/3 Vote) + 1-Yr Liquidation", bullets: ["Close-Ended AIF: Tenure + ≤2 Yr Extension (66.7%)", "1-Year Standard Liquidation Period Post-Tenure", "SEBI Permanently Banned New Liquidation Schemes!"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t02b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 1, tag: "REG 29B", headline: "The Dissolution Period", keyBox: "≥75% LP Vote by Value + Merchant Banker IM", bullets: ["Unsold Assets Stay Inside Same Scheme (No Swap)", "Duration Cannot Exceed Original Scheme Tenure", "No Further Extension Allowed After Dissolution"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t03.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 2, tag: "Q2 • 25% GUARDRAIL", headline: "Protecting Dissenting LPs", keyBox: "Mandatory ≥25% Manager-Arranged Bids Before Vote", bullets: ["Guarantees Cash Exit for Dissenting 25% LPs", "2026 Winding-Up Liability Retention Provision", "2026 Light-Touch Inoperative Fund Framework"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t04a.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "3-STEP PROTOCOL", headline: "25% Bids → 75% Vote → Cap", keyBox: "SEBI Reg 29B Statutory Wind-Down Sequence", bullets: ["Manager Arranges Binding Bids BEFORE Seeking LP Vote"], examTrap: nil, diagram: .dissolution75vs25Flow, coldHookBanner: nil),
            BeatCard(file: "card_t04b.png", sideLeft: false, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 2, tag: "2026 UPDATES", headline: "Winding-Up & Inoperative", keyBox: "SEBI 2026 Circular Streamlines Final Surrender", bullets: ["Restricted Retention Permitted for Pending Liabilities", "Inoperative Funds: Reduced Compliance Until Surrender"], examTrap: "Do NOT confuse 2/3 (66.7%) tenure extension with ≥75% Reg 29B Dissolution consent!", diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t05.png", sideLeft: false, speaker: "MEERA ASKS", isQuestion: true, segmentIdx: 3, tag: "Q3 • CTR & EXAM", headline: "CTR, Ethics & Exam Math", keyBox: "30-Day Annual CTR + 25% Negative Marking Rule", bullets: ["Annual CTR Submitted Within 30 Days of FY-End", "Dedicated Compliance Officer + SCORES 2.0 / ODR", "100 Marks (80 MCQ + 5×4 Caselets) • 60% Pass • -0.25"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06a.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "GOVERNANCE", headline: "30-Day CTR & ODR Stack", keyBox: "Manager → Trustee & Sponsor CTR Within 30 Days", bullets: ["Annual Compliance Test Report (CTR) Every Year", "Mandatory Compliance Officer & Conflict Disclosures", "2-Tier Redressal: SCORES 2.0 → SMART ODR"], examTrap: nil, diagram: nil, coldHookBanner: nil),
            BeatCard(file: "card_t06b.png", sideLeft: true, speaker: "ARJUN EXPLAINS", isQuestion: false, segmentIdx: 3, tag: "EXAM STRATEGY", headline: "Beat 25% Negative Marking", keyBox: "80 MCQs + 5 Caselets (20m) • 60% Pass • −0.25/Wrong", bullets: ["Caselets Test Worked Multiples, Tax & Reg 29B", "Skip Wild Guesses to Protect 60/100 Passing Buffer"], examTrap: "Series XIX deducts 0.25 marks per wrong answer (2.5× harsher than Series XXI-A's 10%)!", diagram: nil, coldHookBanner: nil),
        ],
        quiz: QuizOutro(
            question: "Q: Under SEBI Reg 29B, entering a Dissolution Period requires investor approval (by value) AND manager-arranged exit bids of at least:",
            options: ["A) 50% & 10%", "B) 66.7% & 20%", "C) ≥75% & ≥25%", "D) 100% Unanimous"],
            footerHint: "Subscribe @fintekpro  •  Verified Answer in Comments!"
        ),
        shortSpec: ShortSpec(
            file: "aif_u06_short.png", badge: "REG 29B KILLER",
            hookLine1: "LIQUIDATION SCHEMES", hookLine2: "BANNED! 75% / 25%",
            formula: "Reg 29B: ≥25% Bids + ≥75% Vote + ≤Original Tenure",
            bullets: ["Tenure Extension = 2/3 (66.7%) for Max 2 Years", "Annual CTR Filed Within 30 Days of FY-End", "Series XIX Exam: 60% Pass & 25% Negative Marking"],
            trapText: "2/3 (66.7%) is for Tenure Extension; ≥75% + ≥25% Bids is for Reg 29B Dissolution!"
        )
    ),
]

let fm = FileManager.default
try! fm.createDirectory(atPath: baseThumbs, withIntermediateDirectories: true)
try! fm.createDirectory(atPath: baseShorts, withIntermediateDirectories: true)

var cardCount = 0
for pack in packs {
    let dirPath = "\(baseCards)/\(pack.dir)"
    try! fm.createDirectory(atPath: dirPath, withIntermediateDirectories: true)
    renderThumbnail(pack: pack, outPath: "\(baseThumbs)/\(pack.stem).png")
    renderShortCard(pack: pack, outPath: "\(baseShorts)/\(pack.shortSpec.file)")
    for b in pack.beats {
        renderBeatCard(pack: pack, beat: b, outPath: "\(dirPath)/\(b.file)")
        cardCount += 1
    }
    renderQuizOutro(pack: pack, outPath: "\(dirPath)/quiz_outro.png")
    cardCount += 1
}

print("PHASE_B7_V2_ASSETS_OK thumbs=\(packs.count) cards_and_quizzes=\(cardCount) shorts=\(packs.count)")
