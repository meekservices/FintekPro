import AVFoundation
import AppKit
import CoreGraphics
import CoreMedia
import Foundation

// ============================================================================
// FintekPro $0 Lossless One-Shot Marathon Video Assembler (YT-SOP v2.2.0)
// Stitches already-rendered 1080p H.264/AAC chapters into high-watch-time
// "Complete One-Shot Full Syllabus Revision" flagship YouTube videos (<5s, $0!)
// Outputs: faststart .mp4 + exact 00:00 .chapters.json + 1280x720 High-CTR PNG
// ============================================================================

struct MarathonItem: Codable {
    let mp4: String
    let chapterLabel: String
}

struct MarathonSpec: Codable {
    let id: String
    let stem: String
    let accentHex: String
    let badge: String
    let durationBadge: String
    let thumbLine1: String
    let thumbLine2: String
    let thumbSub: String
    let cardBullets: [String]
    let items: [MarathonItem]
}

struct MarathonChapterOut: Codable {
    let startSec: Double
    let timestamp: String
    let label: String
}

struct MarathonManifestOut: Codable {
    let id: String
    let stem: String
    let totalDurationSec: Double
    let chapters: [MarathonChapterOut]
}

func parseHex(_ str: String) -> UInt32 {
    let clean = str.replacingOccurrences(of: "0x", with: "").replacingOccurrences(of: "#", with: "")
    return UInt32(clean, radix: 16) ?? 0x10B981
}

func cgColor(_ hex: UInt32, alpha: CGFloat = 1.0) -> CGColor {
    CGColor(
        srgbRed: CGFloat((hex >> 16) & 0xFF) / 255.0,
        green: CGFloat((hex >> 8) & 0xFF) / 255.0,
        blue: CGFloat(hex & 0xFF) / 255.0,
        alpha: alpha
    )
}

func nsColor(_ hex: UInt32, alpha: CGFloat = 1.0) -> NSColor {
    NSColor(
        srgbRed: CGFloat((hex >> 16) & 0xFF) / 255.0,
        green: CGFloat((hex >> 8) & 0xFF) / 255.0,
        blue: CGFloat(hex & 0xFF) / 255.0,
        alpha: alpha
    )
}

func fmtMMSS(_ sec: Double) -> String {
    let s = max(0, Int(sec.rounded(.down)))
    return String(format: "%02d:%02d", s / 60, s % 60)
}

func drawRoundedRect(_ ctx: CGContext, _ rect: CGRect, radius: CGFloat, fill: CGColor?, stroke: CGColor? = nil, lineWidth: CGFloat = 2.0) {
    let path = CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)
    if let f = fill {
        ctx.saveGState()
        ctx.addPath(path)
        ctx.setFillColor(f)
        ctx.fillPath()
        ctx.restoreGState()
    }
    if let s = stroke {
        ctx.saveGState()
        ctx.addPath(path)
        ctx.setStrokeColor(s)
        ctx.setLineWidth(lineWidth)
        ctx.strokePath()
        ctx.restoreGState()
    }
}

func drawText(_ text: String, in rect: CGRect, font: NSFont, color: NSColor, align: NSTextAlignment = .left) {
    let para = NSMutableParagraphStyle()
    para.alignment = align
    para.lineBreakMode = .byWordWrapping
    para.lineSpacing = 4
    let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color, .paragraphStyle: para]
    (text as NSString).draw(with: rect, options: [.usesLineFragmentOrigin, .usesFontLeading], attributes: attrs)
}

func fitFont(_ text: String, maxW: CGFloat, maxSize: CGFloat, minSize: CGFloat, weight: NSFont.Weight) -> NSFont {
    var s = maxSize
    while s > minSize {
        let f = NSFont.systemFont(ofSize: s, weight: weight)
        if (text as NSString).size(withAttributes: [.font: f]).width <= maxW { return f }
        s -= 2
    }
    return NSFont.systemFont(ofSize: minSize, weight: weight)
}

func generateMarathonThumb(_ spec: MarathonSpec, outUrl: URL) throws {
    let W = 1280
    let H = 720
    let accent = parseHex(spec.accentHex)
    guard let cs = CGColorSpace(name: CGColorSpace.sRGB),
          let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { throw NSError(domain: "MarathonThumb", code: 1) }

    ctx.translateBy(x: 0, y: CGFloat(H))
    ctx.scaleBy(x: 1, y: -1)
    let nsCtx = NSGraphicsContext(cgContext: ctx, flipped: true)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = nsCtx

    let colors = [cgColor(0x040A16), cgColor(0x0A1528), cgColor(0x06101E)] as CFArray
    if let grad = CGGradient(colorsSpace: cs, colors: colors, locations: [0.0, 0.55, 1.0]) {
        ctx.drawLinearGradient(grad, start: .zero, end: CGPoint(x: CGFloat(W), y: CGFloat(H)), options: [])
    }
    let orb = [cgColor(accent, alpha: 0.28), cgColor(accent, alpha: 0.0)] as CFArray
    if let rGrad = CGGradient(colorsSpace: cs, colors: orb, locations: [0.0, 1.0]) {
        ctx.drawRadialGradient(rGrad, startCenter: CGPoint(x: 1050, y: 120), startRadius: 10, endCenter: CGPoint(x: 1050, y: 120), endRadius: 520, options: [])
    }

    drawRoundedRect(ctx, CGRect(x: 0, y: 0, width: 18, height: CGFloat(H)), radius: 0, fill: cgColor(0xF59E0B))
    drawRoundedRect(ctx, CGRect(x: 56, y: 48, width: 250, height: 48), radius: 24, fill: cgColor(0xF59E0B))
    drawText(spec.badge, in: CGRect(x: 56, y: 60, width: 250, height: 28), font: .monospacedSystemFont(ofSize: 20, weight: .black), color: nsColor(0x040A16), align: .center)

    drawRoundedRect(ctx, CGRect(x: 322, y: 48, width: 240, height: 48), radius: 24, fill: cgColor(0x1E293B), stroke: cgColor(accent, alpha: 0.8), lineWidth: 2)
    drawText(spec.durationBadge, in: CGRect(x: 322, y: 60, width: 240, height: 28), font: .monospacedSystemFont(ofSize: 18, weight: .black), color: nsColor(0xFFFFFF), align: .center)

    drawText(spec.thumbLine1, in: CGRect(x: 56, y: 140, width: 730, height: 96), font: fitFont(spec.thumbLine1, maxW: 720, maxSize: 78, minSize: 52, weight: .black), color: .white)
    drawText(spec.thumbLine2, in: CGRect(x: 56, y: 234, width: 730, height: 96), font: fitFont(spec.thumbLine2, maxW: 720, maxSize: 78, minSize: 52, weight: .black), color: nsColor(0xFBBF24))

    drawRoundedRect(ctx, CGRect(x: 56, y: 364, width: 710, height: 58), radius: 14, fill: cgColor(accent, alpha: 0.2), stroke: cgColor(accent, alpha: 0.8), lineWidth: 2)
    drawText(spec.thumbSub, in: CGRect(x: 72, y: 380, width: 678, height: 30), font: .monospacedSystemFont(ofSize: 19, weight: .heavy), color: nsColor(0xFEF3C7))

    drawText("FINTEKPRO ACADEMY  •  COMPLETE MARATHON", in: CGRect(x: 56, y: 636, width: 720, height: 32), font: .monospacedSystemFont(ofSize: 21, weight: .black), color: nsColor(0x34D399))

    // Right card (keeps bottom-right 220x110 duration badge 100% clear)
    let cardRect = CGRect(x: 816, y: 48, width: 416, height: 500)
    drawRoundedRect(ctx, cardRect, radius: 24, fill: cgColor(0x0D1C34, alpha: 0.94), stroke: cgColor(0xF59E0B, alpha: 0.75), lineWidth: 3)
    drawRoundedRect(ctx, CGRect(x: cardRect.minX + 24, y: cardRect.minY + 24, width: 250, height: 36), radius: 10, fill: cgColor(accent))
    drawText("ALL-IN-ONE SYLLABUS", in: CGRect(x: cardRect.minX + 24, y: cardRect.minY + 32, width: 250, height: 22), font: .monospacedSystemFont(ofSize: 16, weight: .black), color: nsColor(0x040A16), align: .center)

    for (i, b) in spec.cardBullets.prefix(3).enumerated() {
        let by = cardRect.minY + 86 + CGFloat(i) * 126
        drawRoundedRect(ctx, CGRect(x: cardRect.minX + 22, y: by, width: cardRect.width - 44, height: 106), radius: 16, fill: cgColor(0x132645))
        drawText(b, in: CGRect(x: cardRect.minX + 38, y: by + 18, width: cardRect.width - 76, height: 78), font: .systemFont(ofSize: 21, weight: .bold), color: .white)
    }

    NSGraphicsContext.restoreGraphicsState()
    guard let cgImg = ctx.makeImage(), let png = NSBitmapImageRep(cgImage: cgImg).representation(using: .png, properties: [:]) else {
        throw NSError(domain: "MarathonThumb", code: 2)
    }
    try png.write(to: outUrl)
}

func assembleMarathon(_ spec: MarathonSpec, rootUrl: URL) throws {
    let fm = FileManager.default
    let exportsDir = rootUrl.appendingPathComponent("exports")
    let thumbDir = rootUrl.appendingPathComponent("assets/youtube/thumbnails")
    let outMp4 = exportsDir.appendingPathComponent("\(spec.stem).mp4")
    let outChapters = exportsDir.appendingPathComponent("\(spec.stem).chapters.json")
    let outThumb = thumbDir.appendingPathComponent("\(spec.stem).png")

    if fm.fileExists(atPath: outMp4.path) { try fm.removeItem(at: outMp4) }

    let comp = AVMutableComposition()
    guard let vTrack = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid),
          let aTrack = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
    else { throw NSError(domain: "Marathon", code: 1) }

    var cursor = CMTime.zero
    var chapters: [MarathonChapterOut] = []

    for item in spec.items {
        let url = exportsDir.appendingPathComponent(item.mp4)
        guard fm.fileExists(atPath: url.path) else {
            fputs("SKIP missing: \(item.mp4)\n", stderr)
            continue
        }
        let asset = AVURLAsset(url: url)
        guard let srcV = asset.tracks(withMediaType: .video).first else { continue }
        let dur = asset.duration
        let startSec = cursor.seconds
        chapters.append(MarathonChapterOut(startSec: startSec, timestamp: fmtMMSS(startSec), label: item.chapterLabel))
        try vTrack.insertTimeRange(CMTimeRange(start: .zero, duration: dur), of: srcV, at: cursor)
        if let srcA = asset.tracks(withMediaType: .audio).first {
            let aDur = min(dur, srcA.timeRange.duration)
            try aTrack.insertTimeRange(CMTimeRange(start: .zero, duration: aDur), of: srcA, at: cursor)
        }
        cursor = CMTimeAdd(cursor, dur)
    }

    guard let exporter = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetPassthrough) else {
        throw NSError(domain: "Marathon", code: 2)
    }
    exporter.outputURL = outMp4
    exporter.outputFileType = .mp4
    exporter.shouldOptimizeForNetworkUse = true
    let sem = DispatchSemaphore(value: 0)
    exporter.exportAsynchronously { sem.signal() }
    sem.wait()
    if exporter.status != .completed {
        throw exporter.error ?? NSError(domain: "Marathon", code: 3)
    }

    try generateMarathonThumb(spec, outUrl: outThumb)
    let manifest = MarathonManifestOut(id: spec.id, stem: spec.stem, totalDurationSec: cursor.seconds, chapters: chapters)
    let enc = JSONEncoder()
    enc.outputFormatting = [.prettyPrinted]
    try enc.encode(manifest).write(to: outChapters)

    let mb = Double((try fm.attributesOfItem(atPath: outMp4.path)[.size] as? NSNumber)?.intValue ?? 0) / (1024 * 1024)
    print(String(format: "{\"event\":\"MARATHON_ASSEMBLED\",\"id\":\"%@\",\"chapters\":%d,\"durationSec\":%.1f,\"sizeMB\":%.1f,\"status\":\"ok\"}", spec.id, chapters.count, cursor.seconds, mb))
}

let args = CommandLine.arguments
guard args.count >= 2 else {
    fputs("Usage: build-marathon-oneshot <marathons.json>\n", stderr)
    exit(1)
}
let specPath = URL(fileURLWithPath: args[1])
let rootUrl = specPath.deletingLastPathComponent().deletingLastPathComponent()
let specs = try JSONDecoder().decode([MarathonSpec].self, from: Data(contentsOf: specPath))
for spec in specs {
    try assembleMarathon(spec, rootUrl: rootUrl)
}
