import AppKit
import Foundation

struct ThumbSpec {
    let file: String
    let seriesLabel: String
    let badge: String
    let line1: String
    let line2: String
    let durationLabel: String
    let cardTitle: String
    let bullets: [String]
    let accentHex: UInt32
    init(file: String, seriesLabel: String = "NISM SERIES V-D  •  MF-SIF", badge: String, line1: String, line2: String, durationLabel: String, cardTitle: String, bullets: [String], accentHex: UInt32) {
        self.file = file
        self.seriesLabel = seriesLabel
        self.badge = badge
        self.line1 = line1
        self.line2 = line2
        self.durationLabel = durationLabel
        self.cardTitle = cardTitle
        self.bullets = bullets
        self.accentHex = accentHex
    }
}

func colorFromHex(_ hex: UInt32, alpha: CGFloat = 1.0) -> NSColor {
    let r = CGFloat((hex >> 16) & 0xFF) / 255.0
    let g = CGFloat((hex >> 8) & 0xFF) / 255.0
    let b = CGFloat(hex & 0xFF) / 255.0
    return NSColor(red: r, green: g, blue: b, alpha: alpha)
}

func drawRoundedRect(_ rect: NSRect, radius: CGFloat, fill: NSColor?, stroke: NSColor? = nil, lineWidth: CGFloat = 2.0) {
    let path = NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius)
    if let f = fill {
        f.setFill()
        path.fill()
    }
    if let s = stroke {
        s.setStroke()
        path.lineWidth = lineWidth
        path.stroke()
    }
}

func drawText(_ text: String, at point: NSPoint, font: NSFont, color: NSColor) {
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: color
    ]
    (text as NSString).draw(at: point, withAttributes: attrs)
}

func measureText(_ text: String, font: NSFont) -> NSSize {
    let attrs: [NSAttributedString.Key: Any] = [.font: font]
    return (text as NSString).size(withAttributes: attrs)
}

func fitFont(_ text: String, maxWidth: CGFloat, maxSize: CGFloat, minSize: CGFloat, weight: NSFont.Weight) -> NSFont {
    var size = maxSize
    while size > minSize {
        let f = NSFont.systemFont(ofSize: size, weight: weight)
        if measureText(text, font: f).width <= maxWidth {
            return f
        }
        size -= 2
    }
    return NSFont.systemFont(ofSize: minSize, weight: weight)
}

func renderThumbnail(_ spec: ThumbSpec, outPath: String) {
    let width = 1280
    let height = 720
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: width,
        pixelsHigh: height,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!

    NSGraphicsContext.saveGraphicsState()
    let ctx = NSGraphicsContext(bitmapImageRep: rep)!
    ctx.imageInterpolation = .high
    NSGraphicsContext.current = ctx

    let accent = colorFromHex(spec.accentHex)
    let bgTop = colorFromHex(0x07102B)
    let bgBot = colorFromHex(0x0E1F52)

    // 1. Background diagonal gradient
    let grad = NSGradient(starting: bgTop, ending: bgBot)!
    grad.draw(in: NSRect(x: 0, y: 0, width: width, height: height), angle: -25)

    // 2. Subtle grid lines
    colorFromHex(0xFFFFFF, alpha: 0.04).setStroke()
    let grid = NSBezierPath()
    grid.lineWidth = 1
    for x in stride(from: 0, through: width, by: 64) {
        grid.move(to: NSPoint(x: x, y: 0))
        grid.line(to: NSPoint(x: x, y: height))
    }
    for y in stride(from: 0, through: height, by: 64) {
        grid.move(to: NSPoint(x: 0, y: y))
        grid.line(to: NSPoint(x: width, y: y))
    }
    grid.stroke()

    // 3. Soft accent glow top-right
    let glowGrad = NSGradient(starting: colorFromHex(spec.accentHex, alpha: 0.28), ending: colorFromHex(spec.accentHex, alpha: 0.0))!
    glowGrad.draw(fromCenter: NSPoint(x: 1020, y: 470), radius: 20, toCenter: NSPoint(x: 1020, y: 470), radius: 420, options: [])

    // 4. Left vertical accent stripe
    drawRoundedRect(NSRect(x: 0, y: 0, width: 16, height: height), radius: 0, fill: accent)

    // 5. Top bar pills (Y coordinates in AppKit: 0 is bottom, 720 is top)
    let brandFont = NSFont.systemFont(ofSize: 24, weight: .heavy)
    let brandPill = NSRect(x: 64, y: 604, width: 298, height: 52)
    drawRoundedRect(brandPill, radius: 12, fill: colorFromHex(0x132863), stroke: colorFromHex(0x10B981, alpha: 0.65), lineWidth: 2)
    drawRoundedRect(NSRect(x: 84, y: 622, width: 16, height: 16), radius: 8, fill: colorFromHex(0x10B981))
    drawText("FINTEKPRO", at: NSPoint(x: 112, y: 615), font: brandFont, color: .white)
    drawText("ACADEMY", at: NSPoint(x: 256, y: 617), font: NSFont.systemFont(ofSize: 19, weight: .bold), color: colorFromHex(0x10B981))

    // Series badge next to brand pill
    let seriesFont = NSFont.systemFont(ofSize: 23, weight: .heavy)
    let seriesText = spec.seriesLabel
    let sSize = measureText(seriesText, font: seriesFont)
    let seriesPill = NSRect(x: 382, y: 604, width: sSize.width + 44, height: 52)
    drawRoundedRect(seriesPill, radius: 12, fill: colorFromHex(0xF59E0B, alpha: 0.16), stroke: colorFromHex(0xF59E0B, alpha: 0.75), lineWidth: 2)
    drawText(seriesText, at: NSPoint(x: 404, y: 616), font: seriesFont, color: colorFromHex(0xFCD34D))

    // 6. Chapter Pill above headline
    let chFont = NSFont.systemFont(ofSize: 30, weight: .black)
    let chSize = measureText(spec.badge, font: chFont)
    let chPill = NSRect(x: 64, y: 492, width: chSize.width + 48, height: 58)
    drawRoundedRect(chPill, radius: 14, fill: accent)
    drawText(spec.badge, at: NSPoint(x: 88, y: 503), font: chFont, color: colorFromHex(0x061028))

    // 7. Giant high-contrast 2-line Headline (auto-fit inside 720px max width)
    let h1Font = fitFont(spec.line1, maxWidth: 720, maxSize: 82, minSize: 56, weight: .black)
    let h2Font = fitFont(spec.line2, maxWidth: 720, maxSize: 78, minSize: 54, weight: .black)
    drawText(spec.line1, at: NSPoint(x: 64, y: 374), font: h1Font, color: .white)
    drawText(spec.line2, at: NSPoint(x: 64, y: 278), font: h2Font, color: accent)

    // 8. Accent underline bar
    drawRoundedRect(NSRect(x: 64, y: 242, width: 140, height: 8), radius: 4, fill: accent)

    // 9. Bottom-left CTA / Duration badges (super readable on mobile)
    let revFont = NSFont.systemFont(ofSize: 28, weight: .heavy)
    let revSize = measureText(spec.durationLabel, font: revFont)
    drawRoundedRect(NSRect(x: 64, y: 126, width: revSize.width + 48, height: 64), radius: 14, fill: colorFromHex(0xFFFFFF), stroke: nil)
    drawText(spec.durationLabel, at: NSPoint(x: 88, y: 141), font: revFont, color: colorFromHex(0x07102B))

    let wbFont = NSFont.systemFont(ofSize: 24, weight: .bold)
    let wbText = spec.seriesLabel.contains("V-D") ? "SEPT 2026 WORKBOOK" : "2026 NISM EXAM PREP"
    let wbSize = measureText(wbText, font: wbFont)
    drawRoundedRect(NSRect(x: 64 + revSize.width + 68, y: 126, width: wbSize.width + 44, height: 64), radius: 14, fill: colorFromHex(0x132863), stroke: colorFromHex(0xFFFFFF, alpha: 0.25), lineWidth: 2)
    drawText(wbText, at: NSPoint(x: 64 + revSize.width + 90, y: 143), font: wbFont, color: colorFromHex(0xE2E8F0))

    // 10. Right-side high-contrast Topic Callout Card (positioned HIGH to leave bottom-right completely clear for YouTube duration badge!)
    let cardRect = NSRect(x: 828, y: 210, width: 392, height: 446)
    drawRoundedRect(cardRect, radius: 24, fill: colorFromHex(0x0D1B44, alpha: 0.94), stroke: colorFromHex(spec.accentHex, alpha: 0.75), lineWidth: 3)

    // Card header band
    drawRoundedRect(NSRect(x: 852, y: 582, width: 344, height: 50), radius: 12, fill: colorFromHex(spec.accentHex, alpha: 0.18))
    drawText(spec.cardTitle, at: NSPoint(x: 870, y: 594), font: NSFont.systemFont(ofSize: 23, weight: .black), color: accent)

    // Card key-exam bullet pills (3 big readable items, auto-fit width)
    var yPos: CGFloat = 486
    for b in spec.bullets {
        drawRoundedRect(NSRect(x: 852, y: yPos, width: 344, height: 74), radius: 14, fill: colorFromHex(0x162A63, alpha: 0.9), stroke: colorFromHex(0xFFFFFF, alpha: 0.10), lineWidth: 1.5)
        drawRoundedRect(NSRect(x: 872, y: yPos + 28, width: 16, height: 16), radius: 8, fill: accent)
        let bf = fitFont(b, maxWidth: 274, maxSize: 26, minSize: 20, weight: .bold)
        let bh = measureText(b, font: bf).height
        drawText(b, at: NSPoint(x: 902, y: yPos + (74 - bh) / 2.0 + 1), font: bf, color: .white)
        yPos -= 96
    }

    // Footer bar inside card
    drawText("partner.fintekpro.com", at: NSPoint(x: 882, y: 228), font: NSFont.systemFont(ofSize: 22, weight: .bold), color: colorFromHex(0x94A3B8))

    // Note: Bottom-right (x: 1040..1280, y: 0..120) intentionally left clean & uncluttered for YouTube's timestamp overlay!

    NSGraphicsContext.restoreGraphicsState()

    let data = rep.representation(using: .png, properties: [:])!
    try! data.write(to: URL(fileURLWithPath: outPath))
}

let outDir = "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/thumbnails"
try! FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)

let specs: [ThumbSpec] = [
    ThumbSpec(file: "ch00_preamble.png", badge: "PREAMBLE • START HERE", line1: "EXAM BLUEPRINT", line2: "& SYLLABUS", durationLabel: "2-MIN OVERVIEW", cardTitle: "NISM V-D EXAM GUIDE", bullets: ["22 Chapters Mapped", "Passing Rules & Marks", "Nov 2026 Effective"], accentHex: 0xF59E0B),
    ThumbSpec(file: "ch01.png", badge: "CHAPTER 01", line1: "INVESTMENT", line2: "LANDSCAPE", durationLabel: "3-MIN REVISION", cardTitle: "KEY EXAM TOPICS", bullets: ["Real vs Nominal Return", "Asset Allocation", "Behavioural Biases"], accentHex: 0x10B981),
    ThumbSpec(file: "ch02.png", badge: "CHAPTER 02", line1: "MUTUAL FUND", line2: "CONCEPT & ROLE", durationLabel: "2-MIN REVISION", cardTitle: "KEY EXAM TOPICS", bullets: ["SEBI Fund Categories", "Active vs Passive", "India MF Industry"], accentHex: 0x06B6D4),
    ThumbSpec(file: "ch03.png", badge: "CHAPTER 03", line1: "LEGAL STRUCTURE", line2: "OF MUTUAL FUNDS", durationLabel: "2-MIN REVISION", cardTitle: "KEY EXAM TOPICS", bullets: ["3-Tier Trust Structure", "AMC, Custodian & RTA", "Role of AMFI"], accentHex: 0x6366F1),
    ThumbSpec(file: "ch04.png", badge: "CHAPTER 04", line1: "SEBI & LEGAL", line2: "FRAMEWORK", durationLabel: "2-MIN REVISION", cardTitle: "KEY EXAM TOPICS", bullets: ["SEBI MF Regulations", "SCORES Grievance", "AMFI Code of Conduct"], accentHex: 0xF59E0B),
    ThumbSpec(file: "ch05.png", badge: "CHAPTER 05", line1: "SID, SAI, KIM", line2: "& FACTSHEET", durationLabel: "2-MIN REVISION", cardTitle: "7-MARK CHAPTER", bullets: ["Mandatory Documents", "TER & NAV Valuation", "Monthly Factsheet"], accentHex: 0x10B981),
    ThumbSpec(file: "ch06.png", badge: "CHAPTER 06", line1: "DISTRIBUTION", line2: "& CHANNELS", durationLabel: "2-MIN REVISION", cardTitle: "KEY EXAM TOPICS", bullets: ["ARN & EUIN Rules", "Full Trail Commission", "MFD vs RIA Role"], accentHex: 0x14B8A6),
    ThumbSpec(file: "ch07.png", badge: "CHAPTER 07", line1: "NAV, TER &", line2: "UNIT PRICING", durationLabel: "2-MIN REVISION", cardTitle: "KEY EXAM TOPICS", bullets: ["NAV Formula & Pricing", "Exit Load & IDCW", "Segregated Portfolio"], accentHex: 0x38BDF8),
    ThumbSpec(file: "ch08.png", badge: "CHAPTER 08", line1: "MUTUAL FUND", line2: "TAXATION", durationLabel: "2-MIN REVISION", cardTitle: "HIGH-WEIGHTAGE", bullets: ["LTCG 12.5% & STCG", "STT, Stamp Duty & TDS", "Sec 80C & GST Rules"], accentHex: 0xF43F5E),
    ThumbSpec(file: "ch09.png", badge: "CHAPTER 09", line1: "INVESTOR", line2: "SERVICES & KYC", durationLabel: "2-MIN REVISION", cardTitle: "KEY EXAM TOPICS", bullets: ["NFO & Cut-Off Times", "SIP, STP & SWP Rules", "KYC & Folio Freeze"], accentHex: 0xA855F7),
    ThumbSpec(file: "ch10.png", badge: "CHAPTER 10", line1: "RISK, RETURN", line2: "& PERFORMANCE", durationLabel: "2-MIN REVISION", cardTitle: "5-MARK CHAPTER", bullets: ["CAGR vs XIRR Norms", "Sharpe, Beta & SD", "9-Cell PRC Matrix"], accentHex: 0xFB923C),
    ThumbSpec(file: "ch11.png", badge: "CHAPTER 11", line1: "BENCHMARKS &", line2: "PERFORMANCE", durationLabel: "2-MIN REVISION", cardTitle: "KEY EXAM TOPICS", bullets: ["PRI vs TRI Index", "Equity & Debt Tier 1", "Alpha & Tracking Error"], accentHex: 0x10B981),
    ThumbSpec(file: "ch12.png", badge: "CHAPTER 12", line1: "MUTUAL FUND", line2: "SCHEME SELECTION", durationLabel: "2-MIN REVISION", cardTitle: "KEY EXAM TOPICS", bullets: ["Risk-Profile Mapping", "Strategy & AMC Checks", "Do's & Don'ts Rules"], accentHex: 0x06B6D4),
    ThumbSpec(file: "ch13.png", badge: "CHAPTER 13", line1: "BASICS OF", line2: "DERIVATIVES", durationLabel: "2-MIN REVISION", cardTitle: "MODULE 2 • EQUITY", bullets: ["Hedgers & Arbitragers", "OTC vs Exchange", "Derivatives Risk Types"], accentHex: 0x6366F1),
    ThumbSpec(file: "ch14.png", badge: "CHAPTER 14", line1: "UNDERSTANDING", line2: "THE INDEX", durationLabel: "2-MIN REVISION", cardTitle: "MODULE 2 • EQUITY", bullets: ["Free-Float Market Cap", "Impact Cost & Beta", "Index Funds & ETFs"], accentHex: 0xF59E0B),
    ThumbSpec(file: "ch15.png", badge: "CHAPTER 15", line1: "FORWARDS &", line2: "FUTURES", durationLabel: "2-MIN REVISION", cardTitle: "MODULE 2 • EQUITY", bullets: ["Cost-of-Carry Pricing", "Basis & Convergence", "Hedging & Speculation"], accentHex: 0x14B8A6),
    ThumbSpec(file: "ch16.png", badge: "CHAPTER 16", line1: "INTRODUCTION", line2: "TO OPTIONS", durationLabel: "2-MIN REVISION", cardTitle: "MODULE 2 • EQUITY", bullets: ["ITM, ATM & OTM Rules", "Intrinsic & Time Value", "Option Greeks & IV"], accentHex: 0x38BDF8),
    ThumbSpec(file: "ch17.png", badge: "CHAPTER 17", line1: "FUTURES & OPTIONS", line2: "STRATEGIES", durationLabel: "2-MIN REVISION", cardTitle: "MODULE 2 • EQUITY", bullets: ["Hedging & Arbitrage", "Put-Call Parity", "Delta Hedging & PCR"], accentHex: 0xF43F5E),
    ThumbSpec(file: "ch18.png", badge: "CHAPTER 18", line1: "INTEREST RATES &", line2: "FIXED INCOME", durationLabel: "2-MIN REVISION", cardTitle: "MODULE 3 • IRD", bullets: ["Term Structure & Spot", "Bond YTM & Pricing", "Duration & Debt Market"], accentHex: 0xA855F7),
    ThumbSpec(file: "ch19.png", badge: "CHAPTER 19", line1: "INTEREST RATE", line2: "DERIVATIVES", durationLabel: "2-MIN REVISION", cardTitle: "MODULE 3 • IRD", bullets: ["IRD Economic Role", "Underlying G-Secs", "OTC vs Exchange IRD"], accentHex: 0xFB923C),
    ThumbSpec(file: "ch20.png", badge: "CHAPTER 20", line1: "INTEREST RATE", line2: "FUTURES (IRF)", durationLabel: "2-MIN REVISION", cardTitle: "MODULE 3 • IRD", bullets: ["IRF Contract Specs", "Lot & Tick Size Value", "IRF Pricing vs FRA"], accentHex: 0x10B981),
    ThumbSpec(file: "ch21.png", badge: "CHAPTER 21", line1: "INTEREST RATE", line2: "OPTIONS (IRO)", durationLabel: "2-MIN REVISION", cardTitle: "MODULE 3 • IRD", bullets: ["IRO Greeks & Pricing", "Implied Volatility", "Exchange vs OTC IRO"], accentHex: 0x06B6D4),
    ThumbSpec(file: "ch22.png", badge: "CHAPTER 22", line1: "ETIRD TRADING", line2: "STRATEGIES", durationLabel: "2-MIN REVISION", cardTitle: "MODULE 3 • IRD", bullets: ["Bond Portfolio Hedging", "Option & Spread Trades", "Hedging Limitations"], accentHex: 0xF59E0B),

    // Phase A Delta Chapters (NISM Series V-A, VIII, IV — $0 local Swift rendering)
    ThumbSpec(file: "NISM_VA_Ch11_Financial_Planning_16x9_v01.png", seriesLabel: "NISM SERIES V-A  •  MFD", badge: "CHAPTER 11", line1: "FINANCIAL PLANNING", line2: "& ASSET ALLOCATION", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["Goal-Based Planning", "Strategic vs Tactical", "Rebalancing Rules"], accentHex: 0x10B981),
    ThumbSpec(file: "NISM_VA_Ch12_Choosing_Right_Schemes_16x9_v01.png", seriesLabel: "NISM SERIES V-A  •  MFD", badge: "CHAPTER 12", line1: "CHOOSING RIGHT", line2: "MF SCHEMES", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["Risk-Profile Mapping", "Active vs Passive Pick", "Exit & Tax Checks"], accentHex: 0x06B6D4),
    ThumbSpec(file: "NISM_VIII_Ch06_Option_Pricing_Greeks_16x9_v01.png", seriesLabel: "NISM SERIES VIII  •  F&O", badge: "CHAPTER 06", line1: "OPTION PRICING", line2: "& THE GREEKS", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["Delta, Gamma & Vega", "Theta Time Decay", "Implied Volatility"], accentHex: 0x6366F1),
    ThumbSpec(file: "NISM_VIII_Ch07_Trading_Systems_16x9_v01.png", seriesLabel: "NISM SERIES VIII  •  F&O", badge: "CHAPTER 07", line1: "TRADING SYSTEMS", line2: "& ORDER MATCHING", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["Price-Time Priority", "IOC, Stop-Loss & Limit", "Risk Controls & DMA"], accentHex: 0xF59E0B),
    ThumbSpec(file: "NISM_VIII_Ch08_Clearing_Settlement_16x9_v01.png", seriesLabel: "NISM SERIES VIII  •  F&O", badge: "CHAPTER 08", line1: "CLEARING, SPAN", line2: "& SETTLEMENT", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["SPAN & ELM Margins", "MTM Daily Settlement", "Physical Delivery Rules"], accentHex: 0x14B8A6),
    ThumbSpec(file: "NISM_VIII_Ch09_Legal_Regulatory_16x9_v01.png", seriesLabel: "NISM SERIES VIII  •  F&O", badge: "CHAPTER 09", line1: "SEBI LEGAL, SCRA", line2: "& MWPL 95% BAN", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["SCRA & SEBI Act Rules", "MWPL 95% Ban Period", "Surveillance & Limits"], accentHex: 0xF43F5E),
    ThumbSpec(file: "NISM_VIII_Ch10_Accounting_Tax_Sales_16x9_v01.png", seriesLabel: "NISM SERIES VIII  •  F&O", badge: "CHAPTER 10", line1: "F&O TAX SEC 43(5)", line2: "& SALES PRACTICES", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["Non-Speculative Sec 43(5)", "Tax Audit Turnover", "Client Risk Disclosure"], accentHex: 0xFB923C),
    ThumbSpec(file: "NISM_IV_Ch02_Money_Market_Rates_16x9_v01.png", seriesLabel: "NISM SERIES IV  •  IRD", badge: "CHAPTER 02", line1: "INTEREST RATES &", line2: "MONEY MARKETS", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["T-Bills, CP & CD", "Repo & Reverse Repo", "MIBOR & Yield Curve"], accentHex: 0x38BDF8),
    ThumbSpec(file: "NISM_IV_Ch03_Bond_Valuation_Pricing_16x9_v01.png", seriesLabel: "NISM SERIES IV  •  IRD", badge: "CHAPTER 03", line1: "BOND VALUATION,", line2: "CLEAN PRICE & YTM", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["Clean vs Dirty Price", "Accrued Interest", "YTM & Spot Rates"], accentHex: 0xA855F7),
    ThumbSpec(file: "NISM_IV_Ch04_Duration_Convexity_16x9_v01.png", seriesLabel: "NISM SERIES IV  •  IRD", badge: "CHAPTER 04", line1: "DURATION, DV01", line2: "& CONVEXITY", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["Macaulay & Mod Duration", "DV01 / PVBP Risk", "Convexity Adjustment"], accentHex: 0x10B981),
    ThumbSpec(file: "NISM_IV_Ch07_IRF_Pricing_CTD_16x9_v01.png", seriesLabel: "NISM SERIES IV  •  IRD", badge: "CHAPTER 07", line1: "IRF PRICING &", line2: "CTD BOND RULES", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["Conversion Factor", "Cheapest-to-Deliver", "Cash-and-Carry Arb"], accentHex: 0x06B6D4),
    ThumbSpec(file: "NISM_IV_Ch10_Clearing_Margins_Regs_16x9_v01.png", seriesLabel: "NISM SERIES IV  •  IRD", badge: "CHAPTER 10", line1: "IRD CLEARING &", line2: "RBI-SEBI RULES", durationLabel: "2-MIN REVISION", cardTitle: "INSTITUTIONAL Q&A", bullets: ["SPAN & ELM Margins", "RBI-SEBI Governance", "Position Limit Caps"], accentHex: 0xF59E0B),

    // Phase B1 Delta Chapters (NISM Series I: Currency Derivatives — unlocks BOTH Series I & Series XIII)
    ThumbSpec(file: "NISM_I_Ch01_Currency_Markets_FX_Basics_16x9_v01.png", seriesLabel: "NISM SERIES I  •  FX", badge: "CHAPTER 01", line1: "CURRENCY MARKETS", line2: "& FX QUOTATIONS", durationLabel: "2-MIN REVISION", cardTitle: "SERIES I & XIII", bullets: ["Base vs Quote Currency", "Direct & Cross Rates", "Spot, Tom & Forward"], accentHex: 0x10B981),
    ThumbSpec(file: "NISM_I_Ch02_FX_Derivatives_Forwards_Futures_16x9_v01.png", seriesLabel: "NISM SERIES I  •  FX", badge: "CHAPTER 02", line1: "FX FORWARDS &", line2: "CURRENCY FUTURES", durationLabel: "2-MIN REVISION", cardTitle: "SERIES I & XIII", bullets: ["Interest Rate Parity", "Forward Premium / Disc", "OTC vs Exchange ETCD"], accentHex: 0x06B6D4),
    ThumbSpec(file: "NISM_I_Ch03_ETCD_Contract_Specs_FBIL_16x9_v01.png", seriesLabel: "NISM SERIES I  •  FX", badge: "CHAPTER 03", line1: "ETCD CONTRACTS", line2: "& FBIL SETTLEMENT", durationLabel: "2-MIN REVISION", cardTitle: "SERIES I & XIII", bullets: ["USD/EUR/GBP/JPY Pairs", "Tick ₹0.0025 & Lot 1000", "FBIL 12:30 PM T-2 Rate"], accentHex: 0x6366F1),
    ThumbSpec(file: "NISM_I_Ch04_Currency_Options_Black76_16x9_v01.png", seriesLabel: "NISM SERIES I  •  FX", badge: "CHAPTER 04", line1: "CURRENCY OPTIONS", line2: "& BLACK-76 GREEKS", durationLabel: "2-MIN REVISION", cardTitle: "SERIES I & XIII", bullets: ["European Cash-Settled", "Black-76 & Put-Call", "Delta, Gamma & Vega"], accentHex: 0xF59E0B),
    ThumbSpec(file: "NISM_I_Ch05_FX_Hedging_Trading_Strategies_16x9_v01.png", seriesLabel: "NISM SERIES I  •  FX", badge: "CHAPTER 05", line1: "FX HEDGING &", line2: "ARBITRAGE TRADES", durationLabel: "2-MIN REVISION", cardTitle: "SERIES I & XIII", bullets: ["Exporter/Importer Hedge", "Calendar Spreads", "Cash-Futures Arbitrage"], accentHex: 0x14B8A6),
    ThumbSpec(file: "NISM_I_Ch06_CDS_Trading_Clearing_Margins_16x9_v01.png", seriesLabel: "NISM SERIES I  •  FX", badge: "CHAPTER 06", line1: "CDS CLEARING,", line2: "SPAN & MTM RULES", durationLabel: "2-MIN REVISION", cardTitle: "SERIES I & XIII", bullets: ["9 AM – 5 PM IST Hours", "SPAN + ELM Margins", "Daily MTM & T+2 Final"], accentHex: 0x38BDF8),
    ThumbSpec(file: "NISM_I_Ch07_RBI_FEMA_ETCD_Underlying_Rules_16x9_v01.png", seriesLabel: "NISM SERIES I  •  FX", badge: "CHAPTER 07", line1: "RBI FEMA RULES &", line2: "EXPOSURE LIMITS", durationLabel: "2-MIN REVISION", cardTitle: "HIGH-WEIGHTAGE", bullets: ["Underlying FX Exposure", "USD 100M Proof Cap", "6% OI / USD 10M Limit"], accentHex: 0xF43F5E),
    ThumbSpec(file: "NISM_I_Ch08_CDS_Accounting_Tax_Code_Conduct_16x9_v01.png", seriesLabel: "NISM SERIES I  •  FX", badge: "CHAPTER 08", line1: "FX ACCOUNTING,", line2: "TAX & COMPLIANCE", durationLabel: "2-MIN REVISION", cardTitle: "SERIES I & XIII", bullets: ["Ind AS / MTM Accounting", "Sec 43(5) Tax Treatment", "SEBI Code & Grievance"], accentHex: 0xA855F7),
]

for s in specs {
    renderThumbnail(s, outPath: "\(outDir)/\(s.file)")
}
print("Generated \(specs.count) custom 1280x720 thumbnails in \(outDir)")

// Also render a clean, high-contrast 800x800 icon-only Profile Avatar & 150x150 Watermark
func renderAvatar(size: Int, outPath: String) {
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: size,
        pixelsHigh: size,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
    let s = CGFloat(size)
    NSGraphicsContext.saveGraphicsState()
    let ctx = NSGraphicsContext(bitmapImageRep: rep)!
    ctx.imageInterpolation = .high
    NSGraphicsContext.current = ctx

    let grad = NSGradient(starting: colorFromHex(0x09163B), ending: colorFromHex(0x132B6E))!
    grad.draw(in: NSRect(x: 0, y: 0, width: s, height: s), angle: -45)

    // Subtle emerald glow
    let glow = NSGradient(starting: colorFromHex(0x10B981, alpha: 0.22), ending: colorFromHex(0x10B981, alpha: 0.0))!
    glow.draw(fromCenter: NSPoint(x: s * 0.5, y: s * 0.5), radius: 0, toCenter: NSPoint(x: s * 0.5, y: s * 0.5), radius: s * 0.48, options: [])

    // 3 bold ascending emerald bars
    let barW = s * 0.115
    let barGap = s * 0.055
    let startX = s * 0.22
    let baseY = s * 0.22
    let heights: [CGFloat] = [s * 0.18, s * 0.30, s * 0.44]
    let barColors: [UInt32] = [0x059669, 0x10B981, 0x34D399]
    for i in 0..<3 {
        let bx = startX + CGFloat(i) * (barW + barGap)
        drawRoundedRect(NSRect(x: bx, y: baseY, width: barW, height: heights[i]), radius: s * 0.025, fill: colorFromHex(barColors[i]))
    }

    // Crisp upward gold/white trend arrow above the bars
    let arrow = NSBezierPath()
    arrow.lineWidth = s * 0.045
    arrow.lineCapStyle = .round
    arrow.lineJoinStyle = .round
    arrow.move(to: NSPoint(x: s * 0.19, y: s * 0.44))
    arrow.line(to: NSPoint(x: s * 0.44, y: s * 0.58))
    arrow.line(to: NSPoint(x: s * 0.56, y: s * 0.53))
    arrow.line(to: NSPoint(x: s * 0.77, y: s * 0.76))
    colorFromHex(0xFBBF24).setStroke()
    arrow.stroke()

    // Arrowhead
    let head = NSBezierPath()
    head.move(to: NSPoint(x: s * 0.80, y: s * 0.79))
    head.line(to: NSPoint(x: s * 0.65, y: s * 0.77))
    head.line(to: NSPoint(x: s * 0.76, y: s * 0.64))
    head.close()
    colorFromHex(0xFBBF24).setFill()
    head.fill()

    // Bold clean Rupee symbol top-left inside safe circle
    let rupeeFont = NSFont.systemFont(ofSize: s * 0.26, weight: .black)
    drawText("₹", at: NSPoint(x: s * 0.22, y: s * 0.57), font: rupeeFont, color: .white)

    NSGraphicsContext.restoreGraphicsState()
    let data = rep.representation(using: .png, properties: [:])!
    try! data.write(to: URL(fileURLWithPath: outPath))
}

renderAvatar(size: 800, outPath: "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/profile-avatar-800x800.png")
renderAvatar(size: 150, outPath: "/Users/sangrammohanty/Documents/GitHub/FintekPro/assets/youtube/video-watermark-150x150.png")
print("Generated high-contrast 800x800 avatar and 150x150 watermark")
