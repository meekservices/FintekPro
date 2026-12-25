import AVFoundation
import AppKit
import CoreGraphics
import CoreMedia
import CoreVideo
import Foundation

// ============================================================================
// FintekPro Native 30fps Broadcast Motion-Graphics Studio (YT-SOP v2.2.0)
// Zero cloud credits • VideoToolbox GPU H.264/AAC • Audio-Reactive Waveforms
// Staged Cubic-Eased Reveals • Voice-Ducked Ambient Bed • 16:9 + 9:16 + Thumbs
// ============================================================================

struct ActiveGreenSopConfig: Codable {
    let beat_duration_sec: Double?
    let thumbnail_max_words: Int?
    let hook_max_sec: Double?
}

var ACTIVE_BEAT_SCALE: Double = 1.0
var ACTIVE_THUMB_MAX_WORDS: Int = 5

func clampHeadlineWords(_ text: String, maxWords: Int) -> String {
    let limit = max(3, min(5, maxWords))
    let parts = text.split(whereSeparator: { $0.isWhitespace })
    guard parts.count > limit else { return text }
    return parts.prefix(limit).joined(separator: " ")
}

struct PackConfig: Codable {
    let packId: String
    let trackSlug: String
    let audioOutDir: String
    let thumbOutDir: String
    let videoOutDir: String
    let shortsOutDir: String
    let videos: [VideoSpec]
}

struct ShortSpec: Codable {
    let badge: String
    let hookLine1: String
    let hookLine2: String
    let formula: String
    let bullets: [String]
    let trapText: String
}

struct QuizSpec: Codable {
    let question: String
    let options: [String]
    let footerHint: String
}

struct TurnSpec: Codable {
    let speaker: String
    let role: String
    let voice: String
    let text: String
    let segmentIdx: Int
    let tag: String
    let headline: String
    let keyBox: String
    let bullets: [String]
    let examTrap: String?
    let diagramType: String
}

struct VideoSpec: Codable {
    let id: String
    let courseId: String
    let unitNum: String
    let seriesLabel: String
    let weightLabel: String
    let stem: String
    let shortStem: String
    let title: String
    let summary: String
    let accentHex: String
    let thumbBadge: String
    let thumbLine1: String
    let thumbLine2: String
    let thumbSub: String
    let trustStrip: String
    let shortSpec: ShortSpec
    let quiz: QuizSpec
    let turns: [TurnSpec]
}

struct TurnTiming: Codable {
    let index: Int
    let speaker: String
    let role: String
    let wavFile: String
    let startSec: Double
    let endSec: Double
    let durationSec: Double
    let segmentIdx: Int
}

struct VideoTimings: Codable {
    let videoId: String
    let stem: String
    let coldHookLeadSec: Double
    let turnGapSec: Double
    let quizStartSec: Double
    let quizDurationSec: Double
    let totalDurationSec: Double
    let turns: [TurnTiming]
}

// MARK: - Math & Easing Helpers

@inline(__always) func clamp01(_ x: Double) -> Double { max(0.0, min(1.0, x)) }
@inline(__always) func easeOutCubic(_ t: Double) -> Double {
    let u = 1.0 - clamp01(t)
    return 1.0 - u * u * u
}
@inline(__always) func easeOutBack(_ t: Double) -> Double {
    let c1 = 1.70158
    let c3 = c1 + 1.0
    let x = clamp01(t) - 1.0
    return 1.0 + c3 * x * x * x + c1 * x * x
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

// MARK: - WAV Reader & Procedural Voice-Ducked Audio Mixer (48kHz Stereo)

func loadWavMono48k(_ url: URL) -> [Float] {
    guard let data = try? Data(contentsOf: url), data.count > 44 else { return [] }
    // Parse RIFF/WAVE header directly (handles OpenAI streaming 0xFFFFFFFF chunk sizes cleanly!)
    var offset = 12
    var srcRate = 24000.0
    var chCount = 1
    var bitsPerSample = 16
    var dataOffset = 44
    var dataSize = data.count - 44

    func u16(_ pos: Int) -> Int {
        Int(data[pos]) | (Int(data[pos + 1]) << 8)
    }
    func u32(_ pos: Int) -> UInt32 {
        UInt32(data[pos]) | (UInt32(data[pos + 1]) << 8) | (UInt32(data[pos + 2]) << 16) | (UInt32(data[pos + 3]) << 24)
    }

    while offset + 8 <= data.count {
        let id = String(bytes: data[offset..<(offset + 4)], encoding: .ascii) ?? ""
        let cSize = u32(offset + 4)
        if id == "fmt " && offset + 24 <= data.count {
            chCount = max(1, u16(offset + 10))
            srcRate = Double(max(8000, Int(u32(offset + 12))))
            bitsPerSample = max(8, u16(offset + 22))
        } else if id == "data" {
            dataOffset = offset + 8
            let remaining = max(0, data.count - dataOffset)
            dataSize = (cSize == 0xFFFFFFFF || Int(cSize) > remaining) ? remaining : Int(cSize)
            break
        }
        if cSize == 0xFFFFFFFF { break }
        offset += 8 + Int(cSize) + (Int(cSize) % 2)
    }

    guard bitsPerSample == 16 else { return [] }
    let bytesPerFrame = chCount * 2
    let srcLen = dataSize / bytesPerFrame
    if srcLen <= 0 { return [] }

    var srcMono = [Float](repeating: 0, count: srcLen)
    data.withUnsafeBytes { raw in
        guard let base = raw.baseAddress?.advanced(by: dataOffset).assumingMemoryBound(to: Int16.self) else { return }
        for i in 0..<srcLen {
            var acc: Float = 0
            for c in 0..<chCount {
                acc += Float(Int16(littleEndian: base[i * chCount + c])) / 32768.0
            }
            srcMono[i] = acc / Float(chCount)
        }
    }

    let dstRate = 48000.0
    let dstLen = Int(Double(srcLen) * (dstRate / srcRate))
    if dstLen <= 0 { return [] }
    var out = [Float](repeating: 0, count: dstLen)
    let ratio = srcRate / dstRate
    for i in 0..<dstLen {
        let pos = Double(i) * ratio
        let i0 = min(srcLen - 1, Int(pos))
        let i1 = min(srcLen - 1, i0 + 1)
        let frac = Float(pos - Double(i0))
        out[i] = srcMono[i0] + (srcMono[i1] - srcMono[i0]) * frac
    }
    return out
}

struct MixedAudio {
    let left: [Float]
    let right: [Float]
    let frameRms: [[Float]] // [frameIdx][16 bars] for 30fps live waveform visualizer
}

func buildStudioAudioMix(
    audioDir: URL,
    turns: [(wavFile: String, startSec: Double)],
    totalDurationSec: Double,
    quizStartSec: Double?,
    fps: Int
) -> MixedAudio {
    let sr = 48000
    let totalSamples = Int(ceil(totalDurationSec * Double(sr)))
    var voice = [Float](repeating: 0, count: totalSamples)

    for t in turns {
        let samples = loadWavMono48k(audioDir.appendingPathComponent(t.wavFile))
        let startIdx = Int(t.startSec * Double(sr))
        for i in 0..<samples.count {
            let dst = startIdx + i
            if dst >= 0 && dst < totalSamples {
                voice[dst] += samples[i]
            }
        }
    }

    // Smooth voice envelope for automatic -15 dB sidechain music ducking
    var env = [Float](repeating: 0, count: totalSamples)
    var curEnv: Float = 0
    let attack: Float = 0.0025
    let release: Float = 0.00018
    for i in 0..<totalSamples {
        let a = abs(voice[i])
        if a > curEnv {
            curEnv += (a - curEnv) * attack
        } else {
            curEnv += (a - curEnv) * release
        }
        env[i] = curEnv
    }

    // Procedural copyright-free warm institutional ambient pad (Cmaj9 -> Am9 -> Fmaj7 -> G6)
    let chords: [[Double]] = [
        [130.81, 164.81, 196.00, 246.94, 293.66], // Cmaj9
        [110.00, 130.81, 164.81, 196.00, 246.94], // Am9
        [87.31,  130.81, 164.81, 174.61, 220.00], // Fmaj7
        [98.00,  146.83, 164.81, 196.00, 246.94], // G6
    ]
    let chordLenSec = 4.0

    var left = [Float](repeating: 0, count: totalSamples)
    var right = [Float](repeating: 0, count: totalSamples)
    let twoPi = 2.0 * Double.pi

    for i in 0..<totalSamples {
        let t = Double(i) / Double(sr)
        let chordIdx = Int(t / chordLenSec) % chords.count
        let localT = t.truncatingRemainder(dividingBy: chordLenSec)
        let padEnv = min(1.0, localT / 0.6) * min(1.0, (chordLenSec - localT) / 0.6)
        let freqs = chords[chordIdx]

        var padL = 0.0
        var padR = 0.0
        for (k, f) in freqs.enumerated() {
            let detune = 1.0 + Double(k - 2) * 0.0012
            let w = sin(twoPi * f * t) * 0.55 + sin(twoPi * f * 2.0 * t) * 0.12
            let wR = sin(twoPi * f * detune * t) * 0.55 + sin(twoPi * f * 2.0 * detune * t) * 0.12
            padL += w
            padR += wR
        }
        padL = (padL / Double(freqs.count)) * (0.65 + 0.35 * padEnv)
        padR = (padR / Double(freqs.count)) * (0.65 + 0.35 * padEnv)

        // Subtle crisp countdown tick pulse during 8s Quiz Outro
        var tick = 0.0
        if let qStart = quizStartSec, t >= qStart {
            let qt = t - qStart
            let beatFrac = qt.truncatingRemainder(dividingBy: 1.0)
            if beatFrac < 0.06 {
                tick = sin(twoPi * 880.0 * beatFrac) * exp(-beatFrac * 55.0) * 0.14
            }
        }

        // Duck music smoothly by ~-15 dB under speech, lift smoothly during transitions/outro
        let speechFactor = min(1.0, env[i] * 14.0)
        let musicGain: Float = (0.145 * (1.0 - 0.80 * speechFactor))
        let fadeIn = Float(min(1.0, t / 0.4))
        let fadeOut = Float(min(1.0, max(0.0, (totalDurationSec - t) / 0.6)))
        let masterEnv = fadeIn * fadeOut

        let v = voice[i] * 0.92
        left[i] = (v + (Float(padL) * musicGain + Float(tick))) * masterEnv
        right[i] = (v + (Float(padR) * musicGain + Float(tick))) * masterEnv
    }

    // Soft peak limiter to -1 dBTP (0.89)
    var maxPeak: Float = 0.001
    for i in 0..<totalSamples {
        maxPeak = max(maxPeak, max(abs(left[i]), abs(right[i])))
    }
    let normGain = min(1.15, 0.89 / maxPeak)
    for i in 0..<totalSamples {
        left[i] = max(-0.92, min(0.92, left[i] * normGain))
        right[i] = max(-0.92, min(0.92, right[i] * normGain))
    }

    // Precompute 30fps x 16-bar live voice waveform visualizer from voice PCM
    let totalFrames = Int(ceil(totalDurationSec * Double(fps)))
    let samplesPerFrame = sr / fps
    var frameRms = [[Float]](repeating: [Float](repeating: 0.08, count: 16), count: totalFrames)
    for f in 0..<totalFrames {
        let fStart = f * samplesPerFrame
        var bars = [Float](repeating: 0.08, count: 16)
        let subLen = max(1, samplesPerFrame / 16)
        for b in 0..<16 {
            var sumSq: Float = 0
            let s0 = fStart + b * subLen
            for j in 0..<subLen {
                let idx = s0 + j
                if idx < totalSamples {
                    let s = voice[idx]
                    sumSq += s * s
                }
            }
            let rms = sqrt(sumSq / Float(subLen))
            let shape: Float = 0.65 + 0.35 * sin(Float(b) * 0.42 + Float(f) * 0.25)
            bars[b] = min(1.0, max(0.08, rms * 5.2 * shape))
        }
        frameRms[f] = bars
    }

    return MixedAudio(left: left, right: right, frameRms: frameRms)
}

// MARK: - CoreGraphics Drawing Primitives (Top-Left Flipped Coordinates)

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

func drawText(
    _ text: String,
    in rect: CGRect,
    font: NSFont,
    color: NSColor,
    align: NSTextAlignment = .left,
    lineSpacing: CGFloat = 4
) {
    let para = NSMutableParagraphStyle()
    para.alignment = align
    para.lineBreakMode = .byWordWrapping
    para.lineSpacing = lineSpacing
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: color,
        .paragraphStyle: para,
    ]
    (text as NSString).draw(with: rect, options: [.usesLineFragmentOrigin, .usesFontLeading], attributes: attrs)
}

func fitFont(_ text: String, maxW: CGFloat, maxSize: CGFloat, minSize: CGFloat, weight: NSFont.Weight) -> NSFont {
    var s = maxSize
    while s > minSize {
        let f = NSFont.systemFont(ofSize: s, weight: weight)
        let w = (text as NSString).size(withAttributes: [.font: f]).width
        if w <= maxW { return f }
        s -= 2
    }
    return NSFont.systemFont(ofSize: minSize, weight: weight)
}

var bgImageCache: [String: CGImage] = [:]

func getCachedAmbientBg(width: CGFloat, height: CGFloat, accent: UInt32) -> CGImage? {
    let key = "\(Int(width))x\(Int(height))_\(accent)"
    if let cached = bgImageCache[key] { return cached }
    let w = Int(width)
    let h = Int(height)
    let cs = CGColorSpaceCreateDeviceRGB()
    let bitmapInfo = CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
    guard let offCtx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: cs, bitmapInfo: bitmapInfo) else { return nil }
    let colors = [cgColor(0x040A16), cgColor(0x0A1528), cgColor(0x06101E)] as CFArray
    let locs: [CGFloat] = [0.0, 0.52, 1.0]
    if let grad = CGGradient(colorsSpace: cs, colors: colors, locations: locs) {
        offCtx.drawLinearGradient(grad, start: CGPoint(x: 0, y: 0), end: CGPoint(x: width, y: height), options: [])
    }
    let orbColors = [cgColor(accent, alpha: 0.24), cgColor(accent, alpha: 0.0)] as CFArray
    if let rGrad = CGGradient(colorsSpace: cs, colors: orbColors, locations: [0.0, 1.0]) {
        offCtx.drawRadialGradient(rGrad, startCenter: CGPoint(x: width * 0.84, y: height * 0.80), startRadius: 10, endCenter: CGPoint(x: width * 0.84, y: height * 0.80), endRadius: width * 0.42, options: [])
    }
    let orb2Colors = [cgColor(0x10B981, alpha: 0.14), cgColor(0x10B981, alpha: 0.0)] as CFArray
    if let rGrad2 = CGGradient(colorsSpace: cs, colors: orb2Colors, locations: [0.0, 1.0]) {
        offCtx.drawRadialGradient(rGrad2, startCenter: CGPoint(x: width * 0.14, y: height * 0.18), startRadius: 10, endCenter: CGPoint(x: width * 0.14, y: height * 0.18), endRadius: width * 0.35, options: [])
    }
    if let img = offCtx.makeImage() {
        bgImageCache[key] = img
        return img
    }
    return nil
}

func drawAmbientBackground(_ ctx: CGContext, width: CGFloat, height: CGFloat, accent: UInt32, t: Double) {
    // Blit pre-rendered midnight gradient + ambient glowing orbs (<1.5ms/frame)
    if let bg = getCachedAmbientBg(width: width, height: height, accent: accent) {
        ctx.draw(bg, in: CGRect(x: 0, y: 0, width: width, height: height))
    }

    // Subtle drifting institutional grid lines (30fps motion)
    ctx.saveGState()
    ctx.setStrokeColor(cgColor(0xFFFFFF, alpha: 0.032))
    ctx.setLineWidth(1.0)
    let step: CGFloat = 64
    let driftX = CGFloat((t * 10.0).truncatingRemainder(dividingBy: Double(step)))
    let driftY = CGFloat((t * 6.0).truncatingRemainder(dividingBy: Double(step)))
    var x: CGFloat = -step + driftX
    while x < width + step {
        ctx.move(to: CGPoint(x: x, y: 0))
        ctx.addLine(to: CGPoint(x: x, y: height))
        x += step
    }
    var y: CGFloat = -step + driftY
    while y < height + step {
        ctx.move(to: CGPoint(x: 0, y: y))
        ctx.addLine(to: CGPoint(x: width, y: y))
        y += step
    }
    ctx.strokePath()
    ctx.restoreGState()
}

func drawLiveWaveform(_ ctx: CGContext, rect: CGRect, bars: [Float], accent: UInt32) {
    let count = bars.count
    let gap: CGFloat = 5
    let barW = (rect.width - gap * CGFloat(count - 1)) / CGFloat(count)
    for i in 0..<count {
        let h = max(4.0, CGFloat(bars[i]) * rect.height)
        let bx = rect.minX + CGFloat(i) * (barW + gap)
        let by = rect.midY - h / 2.0
        drawRoundedRect(ctx, CGRect(x: bx, y: by, width: barW, height: h), radius: barW / 2.0, fill: cgColor(accent, alpha: 0.9))
    }
}

func drawAnimatedDiagram(_ ctx: CGContext, type: String, rect: CGRect, accent: UInt32, progress: Double, turn: TurnSpec) {
    let p = easeOutCubic(progress)
    drawRoundedRect(ctx, rect, radius: 22, fill: cgColor(0x0D1B32, alpha: 0.88), stroke: cgColor(accent, alpha: 0.42), lineWidth: 2.0)

    let inner = rect.insetBy(dx: 24, dy: 22)
    drawText("VISUAL EXAM ARCHITECTURE", in: CGRect(x: inner.minX, y: inner.minY, width: inner.width, height: 22), font: .monospacedSystemFont(ofSize: 13, weight: .bold), color: nsColor(accent))

    let contentY = inner.minY + 34
    let contentH = inner.height - 38

    if type == "timeline_bars" {
        let labels = ["RULE 1", "RULE 2", "RULE 3"]
        let ratios: [CGFloat] = [0.68, 0.86, 1.0]
        let rowH = (contentH - 24) / 3.0
        for i in 0..<3 {
            let rp = easeOutCubic((progress - Double(i) * 0.14) / 0.65)
            let y = contentY + CGFloat(i) * (rowH + 12)
            let bulletText = i < turn.bullets.count ? turn.bullets[i] : labels[i]
            drawText(bulletText, in: CGRect(x: inner.minX, y: y, width: inner.width, height: 34), font: .systemFont(ofSize: 16, weight: .semibold), color: nsColor(0xE2E8F0))
            let track = CGRect(x: inner.minX, y: y + 40, width: inner.width, height: 14)
            drawRoundedRect(ctx, track, radius: 7, fill: cgColor(0x1E293B))
            let fillW = max(14, track.width * ratios[i] * CGFloat(rp))
            drawRoundedRect(ctx, CGRect(x: track.minX, y: track.minY, width: fillW, height: 14), radius: 7, fill: cgColor(i == 2 ? 0xF59E0B : accent))
        }
    } else if type == "compare_ab" {
        let parts = turn.keyBox.components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }
        let leftTxt = parts.first ?? turn.keyBox
        let rightTxt = parts.count > 1 ? parts[1] : (turn.bullets.first ?? "IRDAI 2024 Standard")
        let cardH = (contentH - 18) / 2.0
        let c1 = CGRect(x: inner.minX, y: contentY, width: inner.width, height: cardH)
        let c2 = CGRect(x: inner.minX, y: contentY + cardH + 18, width: inner.width, height: cardH)
        let slide1 = CGFloat((1.0 - p) * 24.0)
        drawRoundedRect(ctx, c1.offsetBy(dx: 0, dy: slide1), radius: 16, fill: cgColor(accent, alpha: 0.16), stroke: cgColor(accent, alpha: 0.6), lineWidth: 2)
        drawText("PILLAR A", in: CGRect(x: c1.minX + 18, y: c1.minY + 14 + slide1, width: 160, height: 20), font: .monospacedSystemFont(ofSize: 13, weight: .bold), color: nsColor(accent))
        drawText(leftTxt, in: CGRect(x: c1.minX + 18, y: c1.minY + 40 + slide1, width: c1.width - 36, height: c1.height - 50), font: .systemFont(ofSize: 21, weight: .bold), color: .white)

        let p2 = easeOutCubic((progress - 0.18) / 0.7)
        let slide2 = CGFloat((1.0 - p2) * 24.0)
        drawRoundedRect(ctx, c2.offsetBy(dx: 0, dy: slide2), radius: 16, fill: cgColor(0xF59E0B, alpha: 0.16), stroke: cgColor(0xF59E0B, alpha: 0.6), lineWidth: 2)
        drawText("PILLAR B", in: CGRect(x: c2.minX + 18, y: c2.minY + 14 + slide2, width: 160, height: 20), font: .monospacedSystemFont(ofSize: 13, weight: .bold), color: nsColor(0xFBBF24))
        drawText(rightTxt, in: CGRect(x: c2.minX + 18, y: c2.minY + 40 + slide2, width: c2.width - 36, height: c2.height - 50), font: .systemFont(ofSize: 21, weight: .bold), color: .white)
    } else if type == "formula_steps" {
        let stepBoxH = (contentH - 24) / 3.0
        for i in 0..<min(3, turn.bullets.count) {
            let sp = easeOutCubic((progress - Double(i) * 0.16) / 0.65)
            let dx = CGFloat((1.0 - sp) * 32.0)
            let box = CGRect(x: inner.minX + dx, y: contentY + CGFloat(i) * (stepBoxH + 12), width: inner.width, height: stepBoxH)
            let col = i == 2 ? 0x10B981 : accent
            drawRoundedRect(ctx, box, radius: 16, fill: cgColor(0x132645, alpha: CGFloat(0.95 * sp)), stroke: cgColor(col, alpha: CGFloat(0.65 * sp)), lineWidth: 2)
            drawRoundedRect(ctx, CGRect(x: box.minX + 18, y: box.midY - 22, width: 44, height: 44), radius: 22, fill: cgColor(col, alpha: CGFloat(sp)))
            drawText("0\(i + 1)", in: CGRect(x: box.minX + 18, y: box.midY - 12, width: 44, height: 24), font: .monospacedSystemFont(ofSize: 18, weight: .black), color: nsColor(0x04101C), align: .center)
            drawText("STEP 0\(i + 1)", in: CGRect(x: box.minX + 78, y: box.minY + 26, width: box.width - 96, height: 20), font: .monospacedSystemFont(ofSize: 13, weight: .black), color: nsColor(col, alpha: CGFloat(sp)))
            drawText(turn.bullets[i], in: CGRect(x: box.minX + 78, y: box.minY + 54, width: box.width - 96, height: box.height - 68), font: .systemFont(ofSize: 22, weight: .bold), color: nsColor(0xF8FAFC, alpha: CGFloat(sp)))
        }
    } else {
        // three_cards / posp_pillars / stat_boxes — executive staggered insight cards
        let cardH = (contentH - 24) / 3.0
        let palette: [UInt32] = [accent, 0x10B981, 0xF59E0B]
        let tags = ["01 • CORE RULE", "02 • COMPLIANCE LIMIT", "03 • EXAM PRIORITY"]
        for i in 0..<min(3, turn.bullets.count) {
            let sp = easeOutCubic((progress - Double(i) * 0.14) / 0.65)
            let dy = CGFloat((1.0 - sp) * 20.0)
            let box = CGRect(x: inner.minX, y: contentY + CGFloat(i) * (cardH + 12) + dy, width: inner.width, height: cardH)
            let col = palette[i % palette.count]
            drawRoundedRect(ctx, box, radius: 16, fill: cgColor(col, alpha: CGFloat(0.14 * sp)), stroke: cgColor(col, alpha: CGFloat(0.55 * sp)), lineWidth: 2)
            drawRoundedRect(ctx, CGRect(x: box.minX, y: box.minY + 14, width: 7, height: box.height - 28), radius: 3.5, fill: cgColor(col, alpha: CGFloat(sp)))
            drawRoundedRect(ctx, CGRect(x: box.minX + 24, y: box.minY + 22, width: 220, height: 28), radius: 8, fill: cgColor(col, alpha: CGFloat(0.24 * sp)))
            drawText(tags[i % tags.count], in: CGRect(x: box.minX + 34, y: box.minY + 28, width: 204, height: 18), font: .monospacedSystemFont(ofSize: 13, weight: .black), color: nsColor(col, alpha: CGFloat(sp)))
            drawText(turn.bullets[i], in: CGRect(x: box.minX + 24, y: box.minY + 64, width: box.width - 42, height: box.height - 76), font: .systemFont(ofSize: 23, weight: .bold), color: nsColor(0xF8FAFC, alpha: CGFloat(sp)), lineSpacing: 5)
        }
    }
}

// MARK: - 16:9 Frame Renderer (1920x1080)

func renderFrame16x9(
    ctx: CGContext,
    video: VideoSpec,
    timings: VideoTimings,
    t: Double,
    bars: [Float]
) {
    let W: CGFloat = 1920
    let H: CGFloat = 1080
    let accent = parseHex(video.accentHex)

    // Flip to top-left origin for crisp AppKit text layout
    ctx.saveGState()
    ctx.translateBy(x: 0, y: H)
    ctx.scaleBy(x: 1, y: -1)
    let nsCtx = NSGraphicsContext(cgContext: ctx, flipped: true)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = nsCtx

    drawAmbientBackground(ctx, width: W, height: H, accent: accent, t: t)

    // Top Broadcast Header Bar
    drawRoundedRect(ctx, CGRect(x: 56, y: 36, width: W - 112, height: 68), radius: 18, fill: cgColor(0x0B162A, alpha: 0.90), stroke: cgColor(0xFFFFFF, alpha: 0.12), lineWidth: 1.5)
    drawRoundedRect(ctx, CGRect(x: 74, y: 50, width: 40, height: 40), radius: 10, fill: cgColor(accent))
    drawText("UR", in: CGRect(x: 74, y: 58, width: 40, height: 26), font: .systemFont(ofSize: 20, weight: .black), color: nsColor(0x050C18), align: .center)
    drawText("UPRANK BY FINTEKPRO", in: CGRect(x: 126, y: 48, width: 340, height: 24), font: .systemFont(ofSize: 18, weight: .heavy), color: .white)
    drawText(video.seriesLabel, in: CGRect(x: 126, y: 72, width: 440, height: 20), font: .monospacedSystemFont(ofSize: 13, weight: .bold), color: nsColor(accent))

    // Weight pill + live MM:SS studio clock
    drawRoundedRect(ctx, CGRect(x: W - 490, y: 50, width: 290, height: 40), radius: 12, fill: cgColor(accent, alpha: 0.18), stroke: cgColor(accent, alpha: 0.55), lineWidth: 1.5)
    drawText(video.weightLabel, in: CGRect(x: W - 490, y: 59, width: 290, height: 24), font: .monospacedSystemFont(ofSize: 13, weight: .bold), color: .white, align: .center)

    let mins = Int(t) / 60
    let secs = Int(t) % 60
    let timeStr = String(format: "%02d:%02d", mins, secs)
    drawRoundedRect(ctx, CGRect(x: W - 186, y: 50, width: 112, height: 40), radius: 12, fill: cgColor(0x1E293B))
    drawText(timeStr, in: CGRect(x: W - 186, y: 58, width: 112, height: 24), font: .monospacedSystemFont(ofSize: 18, weight: .bold), color: nsColor(0xFBBF24), align: .center)

    // Determine if we're in the 8-second Interactive Quiz Outro or an active Turn
    if t >= timings.quizStartSec {
        let qt = t - timings.quizStartSec
        let qp = easeOutCubic(qt / 0.55)
        let remaining = max(1, Int(ceil(timings.quizDurationSec - qt)))

        // Quiz Header Banner
        let headerY: CGFloat = 145 + CGFloat((1.0 - qp) * 24.0)
        drawRoundedRect(ctx, CGRect(x: 80, y: headerY, width: 340, height: 42), radius: 21, fill: cgColor(0xF59E0B))
        drawText("1-MARK INTERACTIVE EXAM QUIZ", in: CGRect(x: 80, y: headerY + 10, width: 340, height: 24), font: .monospacedSystemFont(ofSize: 15, weight: .black), color: nsColor(0x040A16), align: .center)

        // Radial 8->1 Countdown Ring on top right
        let ringCenter = CGPoint(x: W - 180, y: 215)
        let ringRadius: CGFloat = 64
        ctx.saveGState()
        ctx.addArc(center: ringCenter, radius: ringRadius, startAngle: 0, endAngle: .pi * 2, clockwise: false)
        ctx.setStrokeColor(cgColor(0x1E293B))
        ctx.setLineWidth(12)
        ctx.strokePath()

        let frac = clamp01(1.0 - qt / timings.quizDurationSec)
        ctx.addArc(center: ringCenter, radius: ringRadius, startAngle: -.pi / 2, endAngle: -.pi / 2 + CGFloat(frac * 2.0 * .pi), clockwise: false)
        ctx.setStrokeColor(cgColor(0xF59E0B))
        ctx.setLineWidth(12)
        ctx.setLineCap(.round)
        ctx.strokePath()
        ctx.restoreGState()
        drawText("\(remaining)", in: CGRect(x: ringCenter.x - 45, y: ringCenter.y - 26, width: 90, height: 52), font: .systemFont(ofSize: 44, weight: .black), color: nsColor(0xFBBF24), align: .center)

        // Quiz Question Card
        drawRoundedRect(ctx, CGRect(x: 80, y: 210, width: W - 380, height: 150), radius: 22, fill: cgColor(0x0E1D36, alpha: 0.95), stroke: cgColor(accent, alpha: 0.55), lineWidth: 2.5)
        drawText(video.quiz.question, in: CGRect(x: 112, y: 235, width: W - 444, height: 115), font: .systemFont(ofSize: 30, weight: .bold), color: .white, lineSpacing: 6)

        // 4 Staggered Option Cards (2x2 Grid)
        let optW = (W - 200) / 2.0
        let optH: CGFloat = 140
        for (idx, opt) in video.quiz.options.prefix(4).enumerated() {
            let op = easeOutCubic((qt - 0.20 - Double(idx) * 0.14) / 0.45)
            let col = idx % 2
            let row = idx / 2
            let ox = 80 + CGFloat(col) * (optW + 40)
            let oy = 400 + CGFloat(row) * (optH + 28) + CGFloat((1.0 - op) * 28.0)
            drawRoundedRect(ctx, CGRect(x: ox, y: oy, width: optW, height: optH), radius: 20, fill: cgColor(0x112240, alpha: CGFloat(0.95 * op)), stroke: cgColor(accent, alpha: CGFloat(0.45 * op)), lineWidth: 2.0)
            drawText(opt, in: CGRect(x: ox + 28, y: oy + 38, width: optW - 56, height: 80), font: .systemFont(ofSize: 25, weight: .bold), color: nsColor(0xF8FAFC, alpha: CGFloat(op)))
        }

        // CTA Footer Strip
        drawRoundedRect(ctx, CGRect(x: 80, y: 760, width: W - 160, height: 90), radius: 20, fill: cgColor(0x10B981, alpha: 0.16), stroke: cgColor(0x10B981, alpha: 0.7), lineWidth: 2.5)
        drawText(video.quiz.footerHint, in: CGRect(x: 100, y: 788, width: W - 200, height: 40), font: .systemFont(ofSize: 25, weight: .heavy), color: nsColor(0x34D399), align: .center)

        let disclaimerLine = video.trustStrip.isEmpty
            ? "Educational preparation only • Independent UpRank by FintekPro study material"
            : "\(video.trustStrip) • Educational preparation only"
        drawText(disclaimerLine, in: CGRect(x: 80, y: 905, width: W - 160, height: 28), font: .systemFont(ofSize: 16, weight: .medium), color: nsColor(0x94A3B8), align: .center)
    } else {
        // Find active turn
        var activeIdx = 0
        for (idx, tt) in timings.turns.enumerated() {
            if t >= tt.startSec - 0.15 { activeIdx = idx }
        }
        let tt = timings.turns[min(activeIdx, timings.turns.count - 1)]
        let turn = video.turns[min(activeIdx, video.turns.count - 1)]
        let localT = max(0.0, t - tt.startSec)
        let localFrac = clamp01(localT / max(0.5, tt.durationSec))

        // Smooth fade in/out across transitions
        let fadeIn = easeOutCubic(localT / 0.30)
        let fadeOut = t > tt.endSec ? clamp01(1.0 - (t - tt.endSec) / max(0.1, timings.turnGapSec)) : 1.0
        let alpha = CGFloat(min(fadeIn, max(0.25, fadeOut)))

        let isHost = turn.role == "host"
        let speakerAccent: UInt32 = isHost ? 0x10B981 : accent

        // Left Content Column (x: 56..1156)
        let leftX: CGFloat = 56
        let leftW: CGFloat = 1090

        // Active Speaker Pill + Live 16-Bar Audio-Reactive Waveform
        let spY: CGFloat = 132
        drawRoundedRect(ctx, CGRect(x: leftX, y: spY, width: 470, height: 64), radius: 32, fill: cgColor(0x0E1D36, alpha: 0.95), stroke: cgColor(speakerAccent, alpha: 0.75), lineWidth: 2.0)
        drawRoundedRect(ctx, CGRect(x: leftX + 10, y: spY + 10, width: 44, height: 44), radius: 22, fill: cgColor(speakerAccent))
        drawText(isHost ? "M" : "A", in: CGRect(x: leftX + 10, y: spY + 18, width: 44, height: 28), font: .systemFont(ofSize: 22, weight: .black), color: nsColor(0x040A16), align: .center)
        drawText(isHost ? "MEERA • HOST" : "ARJUN • FACULTY", in: CGRect(x: leftX + 68, y: spY + 12, width: 210, height: 22), font: .monospacedSystemFont(ofSize: 15, weight: .black), color: .white)
        drawText(turn.tag, in: CGRect(x: leftX + 68, y: spY + 35, width: 210, height: 20), font: .monospacedSystemFont(ofSize: 12, weight: .bold), color: nsColor(speakerAccent))
        drawLiveWaveform(ctx, rect: CGRect(x: leftX + 292, y: spY + 14, width: 156, height: 36), bars: bars, accent: speakerAccent)

        // Headline (cubic slide-up reveal)
        let hSlide = CGFloat((1.0 - easeOutCubic(localT / 0.42)) * 26.0)
        let hFont = fitFont(turn.headline, maxW: leftW, maxSize: 48, minSize: 32, weight: .black)
        drawText(turn.headline, in: CGRect(x: leftX, y: 224 + hSlide, width: leftW, height: 118), font: hFont, color: nsColor(0xFFFFFF, alpha: alpha), lineSpacing: 4)

        // Glowing Key Formula / Statutory Rule Hero Box
        let kProg = easeOutCubic((localT - 0.18) / 0.50)
        let kRect = CGRect(x: leftX, y: 358 + CGFloat((1.0 - kProg) * 20.0), width: leftW, height: 108)
        drawRoundedRect(ctx, kRect, radius: 18, fill: cgColor(accent, alpha: CGFloat(0.18 * kProg)), stroke: cgColor(accent, alpha: CGFloat(0.85 * kProg)), lineWidth: 2.5)
        // Animated highlight sweep bar across top edge of formula box
        let sweepW = kRect.width * CGFloat(clamp01(localT / 1.1))
        drawRoundedRect(ctx, CGRect(x: kRect.minX, y: kRect.minY, width: sweepW, height: 5), radius: 2.5, fill: cgColor(0xFBBF24, alpha: CGFloat(0.9 * kProg)))
        let kFont = fitFont(turn.keyBox, maxW: leftW - 48, maxSize: 27, minSize: 19, weight: .bold)
        drawText(turn.keyBox, in: CGRect(x: kRect.minX + 24, y: kRect.minY + 32, width: leftW - 48, height: 64), font: kFont, color: nsColor(0xFEF3C7, alpha: CGFloat(kProg)))

        // Staggered Bullet Cards
        let bStartY: CGFloat = 496
        for (bi, bullet) in turn.bullets.prefix(3).enumerated() {
            let bp = easeOutCubic((localT - 0.45 - Double(bi) * 0.35) / 0.45)
            let by = bStartY + CGFloat(bi) * 96 + CGFloat((1.0 - bp) * 20.0)
            let bRect = CGRect(x: leftX, y: by, width: leftW, height: 80)
            drawRoundedRect(ctx, bRect, radius: 16, fill: cgColor(0x0E1B30, alpha: CGFloat(0.92 * bp)), stroke: cgColor(0xFFFFFF, alpha: CGFloat(0.10 * bp)), lineWidth: 1.5)
            drawRoundedRect(ctx, CGRect(x: leftX + 18, y: by + 23, width: 34, height: 34), radius: 17, fill: cgColor(0x10B981, alpha: CGFloat(0.22 * bp)), stroke: cgColor(0x10B981, alpha: CGFloat(bp)), lineWidth: 2)
            drawText("✓", in: CGRect(x: leftX + 18, y: by + 28, width: 34, height: 24), font: .systemFont(ofSize: 18, weight: .black), color: nsColor(0x34D399, alpha: CGFloat(bp)), align: .center)
            drawText(bullet, in: CGRect(x: leftX + 68, y: by + 22, width: leftW - 92, height: 50), font: .systemFont(ofSize: 23, weight: .semibold), color: nsColor(0xF1F5F9, alpha: CGFloat(bp)))
        }

        // Spring-Bounce EXAM TRAP Alert Banner (if present)
        if let trap = turn.examTrap, !trap.isEmpty {
            let trapDelay = max(1.4, tt.durationSec * 0.38)
            if localT >= trapDelay {
                let tp = easeOutBack((localT - trapDelay) / 0.45)
                let pulse = 0.88 + 0.12 * sin(localT * 5.5)
                let trapRect = CGRect(x: leftX, y: 804, width: leftW, height: 86)
                ctx.saveGState()
                let cx = trapRect.midX
                let cy = trapRect.midY
                ctx.translateBy(x: cx, y: cy)
                let sc = CGFloat(0.88 + 0.12 * tp)
                ctx.scaleBy(x: sc, y: sc)
                ctx.translateBy(x: -cx, y: -cy)
                drawRoundedRect(ctx, trapRect, radius: 18, fill: cgColor(0x7C2D12, alpha: CGFloat(0.85 * pulse)), stroke: cgColor(0xF59E0B), lineWidth: 3.0)
                drawRoundedRect(ctx, CGRect(x: trapRect.minX + 18, y: trapRect.minY + 22, width: 132, height: 42), radius: 10, fill: cgColor(0xF59E0B))
                drawText("EXAM TRAP", in: CGRect(x: trapRect.minX + 18, y: trapRect.minY + 32, width: 132, height: 24), font: .monospacedSystemFont(ofSize: 15, weight: .black), color: nsColor(0x040A16), align: .center)
                drawText(trap, in: CGRect(x: trapRect.minX + 166, y: trapRect.minY + 26, width: trapRect.width - 186, height: 48), font: .systemFont(ofSize: 21, weight: .bold), color: nsColor(0xFEF3C7))
                ctx.restoreGState()
            }
        } else {
            // Subtle institutional watermark bar when no trap on turn
            drawText(video.trustStrip, in: CGRect(x: leftX, y: 836, width: leftW, height: 28), font: .monospacedSystemFont(ofSize: 16, weight: .semibold), color: nsColor(0x64748B))
        }

        // Right Animated Vector Diagram Panel (x: 1184..1864) — pacing governed by active Green-Zone beat_duration_sec
        let diagRect = CGRect(x: 1184, y: 132, width: 680, height: 758)
        drawAnimatedDiagram(ctx, type: turn.diagramType, rect: diagRect, accent: accent, progress: localFrac * 1.8 * ACTIVE_BEAT_SCALE + 0.15, turn: turn)
    }

    // Bottom Smooth 0%->100% Chapter Scrub Progress Bar (Safe above bottom edge)
    let barY: CGFloat = 958
    let barW: CGFloat = W - 112
    drawRoundedRect(ctx, CGRect(x: 56, y: barY, width: barW, height: 12), radius: 6, fill: cgColor(0x1E293B))
    let totalFrac = clamp01(t / max(1.0, timings.totalDurationSec))
    drawRoundedRect(ctx, CGRect(x: 56, y: barY, width: max(12, barW * CGFloat(totalFrac)), height: 12), radius: 6, fill: cgColor(accent))

    // Footer Brand Line (Track-Aware)
    let trackFooter: String = {
        switch pack.trackSlug {
        case "cfp", "cfp-india":
            return "uprank.fintekpro.com/tracks/cfp-india  •  Free CFP Exam Calculator + 187+ MCQs (UPRANK20)"
        case "frm", "frm-part1":
            return "uprank.fintekpro.com/tracks/frm-part1  •  Free FRM Quant Calculator + 314+ MCQs (UPRANK20)"
        case "irdai":
            return "uprank.fintekpro.com/tracks/irdai  •  Free Videos + 400+ Updated IRDAI 2024 MCQs"
        case "ce":
            return "uprank.fintekpro.com  •  14 CE/CPE/CPD + 20 Certification Tracks • Free CBT Mocks (UPRANK20)"
        default:
            return "uprank.fintekpro.com/tracks/\(pack.trackSlug)  •  Free Videos, Calculators & Exam Mocks"
        }
    }()
    drawText(trackFooter, in: CGRect(x: 56, y: 988, width: 1320, height: 28), font: .systemFont(ofSize: 18, weight: .bold), color: nsColor(0x94A3B8))
    drawText("SUBSCRIBE @uprankbyfintekpro", in: CGRect(x: W - 430, y: 988, width: 374, height: 28), font: .monospacedSystemFont(ofSize: 17, weight: .black), color: nsColor(0xFBBF24), align: .right)

    NSGraphicsContext.restoreGraphicsState()
    ctx.restoreGState()
}

// MARK: - 9:16 Vertical Short Renderer (1080x1920)

func renderFrame9x16(
    ctx: CGContext,
    video: VideoSpec,
    t: Double,
    totalDur: Double,
    bars: [Float]
) {
    let W: CGFloat = 1080
    let H: CGFloat = 1920
    let accent = parseHex(video.accentHex)

    ctx.saveGState()
    ctx.translateBy(x: 0, y: H)
    ctx.scaleBy(x: 1, y: -1)
    let nsCtx = NSGraphicsContext(cgContext: ctx, flipped: true)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = nsCtx

    drawAmbientBackground(ctx, width: W, height: H, accent: accent, t: t)

    // Top Safe Zone Badge (below YouTube Shorts UI chrome)
    let p0 = easeOutCubic(t / 0.4)
    drawRoundedRect(ctx, CGRect(x: 72, y: 150, width: 480, height: 54), radius: 27, fill: cgColor(accent))
    drawText(video.shortSpec.badge, in: CGRect(x: 72, y: 164, width: 480, height: 30), font: .monospacedSystemFont(ofSize: 22, weight: .black), color: nsColor(0x040A16), align: .center)

    // Giant Punchy 2-Line Hook
    let dy = CGFloat((1.0 - p0) * 32.0)
    drawText(video.shortSpec.hookLine1, in: CGRect(x: 72, y: 240 + dy, width: W - 144, height: 96), font: fitFont(video.shortSpec.hookLine1, maxW: W - 144, maxSize: 78, minSize: 52, weight: .black), color: .white)
    drawText(video.shortSpec.hookLine2, in: CGRect(x: 72, y: 336 + dy, width: W - 144, height: 96), font: fitFont(video.shortSpec.hookLine2, maxW: W - 144, maxSize: 78, minSize: 52, weight: .black), color: nsColor(0xFBBF24))

    // Live Studio Waveform Bar
    drawRoundedRect(ctx, CGRect(x: 72, y: 465, width: W - 144, height: 86), radius: 22, fill: cgColor(0x0E1D36, alpha: 0.92), stroke: cgColor(accent, alpha: 0.55), lineWidth: 2)
    drawText("UPRANK BY FINTEKPRO", in: CGRect(x: 102, y: 493, width: 390, height: 32), font: .monospacedSystemFont(ofSize: 22, weight: .black), color: .white)
    drawLiveWaveform(ctx, rect: CGRect(x: 490, y: 485, width: 480, height: 46), bars: bars, accent: accent)

    // Formula / Key Rule Hero Card
    let fp = easeOutCubic((t - 0.35) / 0.55)
    let fRect = CGRect(x: 72, y: 590 + CGFloat((1.0 - fp) * 26.0), width: W - 144, height: 170)
    drawRoundedRect(ctx, fRect, radius: 24, fill: cgColor(accent, alpha: CGFloat(0.20 * fp)), stroke: cgColor(accent, alpha: CGFloat(0.9 * fp)), lineWidth: 3)
    drawText(video.shortSpec.formula, in: CGRect(x: fRect.minX + 28, y: fRect.minY + 42, width: fRect.width - 56, height: 110), font: .systemFont(ofSize: 34, weight: .heavy), color: nsColor(0xFEF3C7, alpha: CGFloat(fp)), align: .center)

    // 3 Staggered Vertical Insight Cards
    for (i, b) in video.shortSpec.bullets.prefix(3).enumerated() {
        let bp = easeOutCubic((t - 1.0 - Double(i) * 0.9) / 0.5)
        let by = 800 + CGFloat(i) * 165 + CGFloat((1.0 - bp) * 26.0)
        drawRoundedRect(ctx, CGRect(x: 72, y: by, width: W - 144, height: 140), radius: 22, fill: cgColor(0x0F1F38, alpha: CGFloat(0.94 * bp)), stroke: cgColor(0xFFFFFF, alpha: CGFloat(0.14 * bp)), lineWidth: 2)
        drawText("0\(i + 1)", in: CGRect(x: 100, y: by + 44, width: 64, height: 48), font: .monospacedSystemFont(ofSize: 34, weight: .black), color: nsColor(accent, alpha: CGFloat(bp)))
        drawText(b, in: CGRect(x: 176, y: by + 30, width: W - 280, height: 96), font: .systemFont(ofSize: 30, weight: .bold), color: nsColor(0xF8FAFC, alpha: CGFloat(bp)))
    }

    // Bouncing Exam Trap Box (safe above Shorts bottom captions/buttons)
    let tp = easeOutBack((t - 4.5) / 0.5)
    let tRect = CGRect(x: 72, y: 1320, width: W - 144, height: 165)
    if t >= 4.5 {
        drawRoundedRect(ctx, tRect, radius: 24, fill: cgColor(0x7C2D12, alpha: CGFloat(0.92 * min(1.0, tp))), stroke: cgColor(0xF59E0B), lineWidth: 3.5)
        drawText(video.shortSpec.trapText, in: CGRect(x: tRect.minX + 28, y: tRect.minY + 38, width: tRect.width - 56, height: 106), font: .systemFont(ofSize: 31, weight: .heavy), color: nsColor(0xFEF3C7), align: .center)
    }

    // Bottom CTA Pill & Smooth Progress Bar (safe above Shorts bottom overlay at y=1620)
    drawRoundedRect(ctx, CGRect(x: 72, y: 1525, width: W - 144, height: 78), radius: 39, fill: cgColor(0x10B981))
    drawText("Free Mocks → uprank.fintekpro.com", in: CGRect(x: 72, y: 1546, width: W - 144, height: 40), font: .systemFont(ofSize: 30, weight: .black), color: nsColor(0x040A16), align: .center)

    drawRoundedRect(ctx, CGRect(x: 72, y: 1630, width: W - 144, height: 12), radius: 6, fill: cgColor(0x1E293B))
    drawRoundedRect(ctx, CGRect(x: 72, y: 1630, width: max(12, (W - 144) * CGFloat(clamp01(t / max(1.0, totalDur)))), height: 12), radius: 6, fill: cgColor(0xFBBF24))

    NSGraphicsContext.restoreGraphicsState()
    ctx.restoreGState()
}

// MARK: - High-CTR 1280x720 Thumbnail Generator (Bottom-Right Safe Zone Unobstructed)

func generateThumbnail(_ video: VideoSpec, outUrl: URL) throws {
    let W = 1280
    let H = 720
    let accent = parseHex(video.accentHex)
    guard let cs = CGColorSpace(name: CGColorSpace.sRGB),
          let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { throw NSError(domain: "Thumb", code: 1) }

    ctx.translateBy(x: 0, y: CGFloat(H))
    ctx.scaleBy(x: 1, y: -1)
    let nsCtx = NSGraphicsContext(cgContext: ctx, flipped: true)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = nsCtx

    drawAmbientBackground(ctx, width: CGFloat(W), height: CGFloat(H), accent: accent, t: 2.5)

    // Left accent vertical stripe
    drawRoundedRect(ctx, CGRect(x: 0, y: 0, width: 16, height: CGFloat(H)), radius: 0, fill: cgColor(accent))

    // Top-left course badge + 2-MIN REVISION pill
    drawRoundedRect(ctx, CGRect(x: 56, y: 48, width: 220, height: 46), radius: 23, fill: cgColor(accent))
    drawText(video.thumbBadge, in: CGRect(x: 56, y: 59, width: 220, height: 28), font: .monospacedSystemFont(ofSize: 20, weight: .black), color: nsColor(0x040A16), align: .center)

    drawRoundedRect(ctx, CGRect(x: 292, y: 48, width: 215, height: 46), radius: 23, fill: cgColor(0x1E293B), stroke: cgColor(0xFBBF24, alpha: 0.7), lineWidth: 2)
    drawText("2-MIN REVISION", in: CGRect(x: 292, y: 59, width: 215, height: 28), font: .monospacedSystemFont(ofSize: 18, weight: .bold), color: nsColor(0xFBBF24), align: .center)

    // Giant Mobile-Legible 2-Line Hero Headline (clamped by active Green-Zone thumbnail_max_words)
    let thumbL1 = clampHeadlineWords(video.thumbLine1, maxWords: ACTIVE_THUMB_MAX_WORDS)
    let thumbL2 = clampHeadlineWords(video.thumbLine2, maxWords: ACTIVE_THUMB_MAX_WORDS)
    let l1Font = fitFont(thumbL1, maxW: 720, maxSize: 78, minSize: 54, weight: .black)
    let l2Font = fitFont(thumbL2, maxW: 720, maxSize: 78, minSize: 54, weight: .black)
    drawText(thumbL1, in: CGRect(x: 56, y: 140, width: 730, height: 96), font: l1Font, color: .white)
    drawText(thumbL2, in: CGRect(x: 56, y: 232, width: 730, height: 96), font: l2Font, color: nsColor(0xFBBF24))

    // Sub-headline statutory strip
    drawRoundedRect(ctx, CGRect(x: 56, y: 364, width: 710, height: 56), radius: 14, fill: cgColor(accent, alpha: 0.18), stroke: cgColor(accent, alpha: 0.7), lineWidth: 2)
    drawText(video.thumbSub, in: CGRect(x: 72, y: 379, width: 678, height: 30), font: .monospacedSystemFont(ofSize: 19, weight: .heavy), color: nsColor(0xFEF3C7))

    // Bottom-left Brand Trust Strip (bottom-right 220x110 stays 100% clear for YouTube duration badge!)
    drawText("UPRANK BY FINTEKPRO  •  FREE MOCKS", in: CGRect(x: 56, y: 636, width: 680, height: 32), font: .monospacedSystemFont(ofSize: 21, weight: .black), color: nsColor(0x34D399))

    // Right-Side High-Yield Exam Card (y: 48..560 — safely above bottom-right 220x110 duration badge!)
    let cardRect = CGRect(x: 816, y: 48, width: 416, height: 500)
    drawRoundedRect(ctx, cardRect, radius: 24, fill: cgColor(0x0D1C34, alpha: 0.94), stroke: cgColor(accent, alpha: 0.65), lineWidth: 3)
    drawRoundedRect(ctx, CGRect(x: cardRect.minX + 24, y: cardRect.minY + 24, width: 220, height: 36), radius: 10, fill: cgColor(0xF59E0B))
    let badgeYear = pack.trackSlug == "irdai" ? "HIGH-YIELD 2024" : "HIGH-YIELD 2026"
    drawText(badgeYear, in: CGRect(x: cardRect.minX + 24, y: cardRect.minY + 32, width: 220, height: 22), font: .monospacedSystemFont(ofSize: 16, weight: .black), color: nsColor(0x040A16), align: .center)

    for (i, b) in video.shortSpec.bullets.prefix(3).enumerated() {
        let by = cardRect.minY + 86 + CGFloat(i) * 126
        drawRoundedRect(ctx, CGRect(x: cardRect.minX + 22, y: by, width: cardRect.width - 44, height: 106), radius: 16, fill: cgColor(0x132645))
        drawText(b, in: CGRect(x: cardRect.minX + 38, y: by + 18, width: cardRect.width - 76, height: 78), font: .systemFont(ofSize: 21, weight: .bold), color: .white)
    }

    NSGraphicsContext.restoreGraphicsState()

    guard let cgImg = ctx.makeImage() else { throw NSError(domain: "Thumb", code: 2) }
    let rep = NSBitmapImageRep(cgImage: cgImg)
    guard let png = rep.representation(using: .png, properties: [:]) else { throw NSError(domain: "Thumb", code: 3) }
    try png.write(to: outUrl)
}

// MARK: - AVAssetWriter Hardware H.264 + Stereo AAC Exporter (Zero-Deadlock 2-Pass + Passthrough Mux)

func exportMovie(
    outUrl: URL,
    width: Int,
    height: Int,
    fps: Int,
    totalDurationSec: Double,
    audio: MixedAudio,
    drawFrame: @escaping (CGContext, Double, [Float]) -> Void
) throws {
    let fm = FileManager.default
    let tmpVideoUrl = outUrl.deletingLastPathComponent().appendingPathComponent(".\(outUrl.deletingPathExtension().lastPathComponent).video.tmp.mp4")
    let tmpAudioUrl = outUrl.deletingLastPathComponent().appendingPathComponent(".\(outUrl.deletingPathExtension().lastPathComponent).audio.tmp.m4a")
    for u in [outUrl, tmpVideoUrl, tmpAudioUrl] {
        if fm.fileExists(atPath: u.path) { try fm.removeItem(at: u) }
    }

    let startWall = Date()
    let totalFrames = Int(ceil(totalDurationSec * Double(fps)))

    // PASS 1: Single-Track Hardware H.264 Video (Zero multi-track interleave deadlock!)
    do {
        let vWriter = try AVAssetWriter(outputURL: tmpVideoUrl, fileType: .mp4)
        let videoSettings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: width >= 1920 ? 6_500_000 : 5_000_000,
                AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                AVVideoMaxKeyFrameIntervalKey: fps * 2,
            ],
        ]
        let videoInput = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings)
        videoInput.expectsMediaDataInRealTime = false
        let pixelAttrs: [String: Any] = [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: width,
            kCVPixelBufferHeightKey as String: height,
        ]
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: videoInput, sourcePixelBufferAttributes: pixelAttrs)
        vWriter.add(videoInput)
        vWriter.startWriting()
        vWriter.startSession(atSourceTime: .zero)

        let cs = CGColorSpaceCreateDeviceRGB()
        let bitmapInfo = CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue

        for frameIdx in 0..<totalFrames {
            while !videoInput.isReadyForMoreMediaData {
                if vWriter.status == .failed || vWriter.status == .cancelled {
                    throw vWriter.error ?? NSError(domain: "VideoExport", code: 1)
                }
                Thread.sleep(forTimeInterval: 0.001)
            }
            autoreleasepool {
                if let pool = adaptor.pixelBufferPool {
                    var pbOut: CVPixelBuffer?
                    CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &pbOut)
                    if let pb = pbOut {
                        CVPixelBufferLockBaseAddress(pb, [])
                        if let base = CVPixelBufferGetBaseAddress(pb) {
                            let bpr = CVPixelBufferGetBytesPerRow(pb)
                            if let ctx = CGContext(data: base, width: width, height: height, bitsPerComponent: 8, bytesPerRow: bpr, space: cs, bitmapInfo: bitmapInfo) {
                                let t = Double(frameIdx) / Double(fps)
                                let bars = frameIdx < audio.frameRms.count ? audio.frameRms[frameIdx] : [Float](repeating: 0.08, count: 16)
                                drawFrame(ctx, t, bars)
                            }
                        }
                        CVPixelBufferUnlockBaseAddress(pb, [])
                        let pts = CMTime(value: CMTimeValue(frameIdx), timescale: CMTimeScale(fps))
                        _ = adaptor.append(pb, withPresentationTime: pts)
                    }
                }
            }
            if frameIdx == 29 || (frameIdx + 1) % 600 == 0 || frameIdx + 1 == totalFrames {
                let pct = Int((Double(frameIdx + 1) / Double(max(1, totalFrames))) * 100.0)
                let el = Date().timeIntervalSince(startWall)
                let curFps = Double(frameIdx + 1) / max(0.01, el)
                fputs(String(format: "  [video %dx%d] %d/%d (%d%%) %.1f fps (%.1fs)\n", width, height, frameIdx + 1, totalFrames, pct, curFps, el), stderr)
                fflush(stderr)
            }
        }
        videoInput.markAsFinished()
        let vSem = DispatchSemaphore(value: 0)
        vWriter.finishWriting { vSem.signal() }
        vSem.wait()
        if vWriter.status != .completed {
            throw vWriter.error ?? NSError(domain: "VideoExport", code: 2)
        }
    }

    // PASS 2: Single-Track Stereo AAC 192kbps 48kHz Audio (.m4a)
    do {
        let aWriter = try AVAssetWriter(outputURL: tmpAudioUrl, fileType: .m4a)
        let audioSettings: [String: Any] = [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVNumberOfChannelsKey: 2,
            AVSampleRateKey: 48000,
            AVEncoderBitRateKey: 192_000,
        ]
        let audioInput = AVAssetWriterInput(mediaType: .audio, outputSettings: audioSettings)
        audioInput.expectsMediaDataInRealTime = false
        aWriter.add(audioInput)
        aWriter.startWriting()
        aWriter.startSession(atSourceTime: .zero)

        var asbd = AudioStreamBasicDescription(
            mSampleRate: 48000,
            mFormatID: kAudioFormatLinearPCM,
            mFormatFlags: kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked,
            mBytesPerPacket: 4,
            mFramesPerPacket: 1,
            mBytesPerFrame: 4,
            mChannelsPerFrame: 2,
            mBitsPerChannel: 16,
            mReserved: 0
        )
        var formatDesc: CMAudioFormatDescription?
        CMAudioFormatDescriptionCreate(allocator: kCFAllocatorDefault, asbd: &asbd, layoutSize: 0, layout: nil, magicCookieSize: 0, magicCookie: nil, extensions: nil, formatDescriptionOut: &formatDesc)

        let totalSamples = audio.left.count
        var sampleOffset = 0
        let chunkFrames = 8192
        while sampleOffset < totalSamples {
            while !audioInput.isReadyForMoreMediaData {
                if aWriter.status == .failed || aWriter.status == .cancelled {
                    throw aWriter.error ?? NSError(domain: "AudioExport", code: 1)
                }
                Thread.sleep(forTimeInterval: 0.001)
            }
            autoreleasepool {
                let count = min(chunkFrames, totalSamples - sampleOffset)
                let byteLen = count * 4
                var blockBuf: CMBlockBuffer?
                CMBlockBufferCreateWithMemoryBlock(allocator: kCFAllocatorDefault, memoryBlock: nil, blockLength: byteLen, blockAllocator: kCFAllocatorDefault, customBlockSource: nil, offsetToData: 0, dataLength: byteLen, flags: 0, blockBufferOut: &blockBuf)
                if let bb = blockBuf, let fd = formatDesc {
                    var pcm = [Int16](repeating: 0, count: count * 2)
                    for i in 0..<count {
                        let l = max(-1.0, min(1.0, audio.left[sampleOffset + i]))
                        let r = max(-1.0, min(1.0, audio.right[sampleOffset + i]))
                        pcm[i * 2] = Int16(l * 32767.0)
                        pcm[i * 2 + 1] = Int16(r * 32767.0)
                    }
                    pcm.withUnsafeBytes { raw in
                        _ = CMBlockBufferReplaceDataBytes(with: raw.baseAddress!, blockBuffer: bb, offsetIntoDestination: 0, dataLength: byteLen)
                    }
                    var sampleBuf: CMSampleBuffer?
                    let pts = CMTime(value: CMTimeValue(sampleOffset), timescale: 48000)
                    let st = CMAudioSampleBufferCreateReadyWithPacketDescriptions(
                        allocator: kCFAllocatorDefault,
                        dataBuffer: bb,
                        formatDescription: fd,
                        sampleCount: count,
                        presentationTimeStamp: pts,
                        packetDescriptions: nil,
                        sampleBufferOut: &sampleBuf
                    )
                    if st == noErr, let sb = sampleBuf {
                        _ = audioInput.append(sb)
                    }
                }
                sampleOffset += count
            }
        }
        audioInput.markAsFinished()
        let aSem = DispatchSemaphore(value: 0)
        aWriter.finishWriting { aSem.signal() }
        aSem.wait()
        if aWriter.status != .completed {
            throw aWriter.error ?? NSError(domain: "AudioExport", code: 2)
        }
    }

    // PASS 3: Lossless Passthrough Mux (.mp4 + faststart moov atom) in <0.2s
    let comp = AVMutableComposition()
    let vAsset = AVURLAsset(url: tmpVideoUrl)
    let aAsset = AVURLAsset(url: tmpAudioUrl)
    if let vSrc = vAsset.tracks(withMediaType: .video).first,
       let vDst = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) {
        try vDst.insertTimeRange(CMTimeRange(start: .zero, duration: vAsset.duration), of: vSrc, at: .zero)
    }
    if let aSrc = aAsset.tracks(withMediaType: .audio).first,
       let aDst = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) {
        let dur = min(vAsset.duration, aAsset.duration)
        try aDst.insertTimeRange(CMTimeRange(start: .zero, duration: dur), of: aSrc, at: .zero)
    }

    guard let exporter = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetPassthrough) else {
        throw NSError(domain: "Mux", code: 1)
    }
    exporter.outputURL = outUrl
    exporter.outputFileType = .mp4
    exporter.shouldOptimizeForNetworkUse = true
    let muxSem = DispatchSemaphore(value: 0)
    exporter.exportAsynchronously { muxSem.signal() }
    muxSem.wait()
    try? fm.removeItem(at: tmpVideoUrl)
    try? fm.removeItem(at: tmpAudioUrl)
    if exporter.status != .completed {
        throw exporter.error ?? NSError(domain: "Mux", code: 2)
    }
}

// MARK: - Main Entry Point

let args = CommandLine.arguments
guard args.count >= 2 else {
    fputs("Usage: fintekpro-motion-studio <pack.json> [--only <videoId>]\n", stderr)
    exit(1)
}
let packPath = args[1]
let onlyId: String? = {
    if let idx = args.firstIndex(of: "--only"), idx + 1 < args.count { return args[idx + 1] }
    return nil
}()
let thumbsOnly = args.contains("--thumbs-only")

let rootUrl = URL(fileURLWithPath: packPath).deletingLastPathComponent().deletingLastPathComponent()
let packData = try Data(contentsOf: URL(fileURLWithPath: packPath))
let pack = try JSONDecoder().decode(PackConfig.self, from: packData)

let sopConfigUrl = rootUrl.appendingPathComponent("scripts/active-green-zone-sop.json")
if let sopData = try? Data(contentsOf: sopConfigUrl),
   let sopCfg = try? JSONDecoder().decode(ActiveGreenSopConfig.self, from: sopData) {
    let clampedBeat = max(6.0, min(11.0, sopCfg.beat_duration_sec ?? 9.0))
    ACTIVE_BEAT_SCALE = 9.0 / clampedBeat
    ACTIVE_THUMB_MAX_WORDS = max(3, min(5, sopCfg.thumbnail_max_words ?? 5))
}

let fm = FileManager.default
let audioBase = rootUrl.appendingPathComponent(pack.audioOutDir)
let thumbDir = rootUrl.appendingPathComponent(pack.thumbOutDir)
let videoDir = rootUrl.appendingPathComponent(pack.videoOutDir)
let shortsDir = rootUrl.appendingPathComponent(pack.shortsOutDir)
try fm.createDirectory(at: thumbDir, withIntermediateDirectories: true)
try fm.createDirectory(at: videoDir, withIntermediateDirectories: true)
try fm.createDirectory(at: shortsDir, withIntermediateDirectories: true)

let fps = 30
for video in pack.videos {
    if let f = onlyId, f != video.id { continue }
    let t0 = Date()
    let vidAudioDir = audioBase.appendingPathComponent(video.id)
    let timingUrl = vidAudioDir.appendingPathComponent("timings.json")
    guard fm.fileExists(atPath: timingUrl.path) else {
        fputs("{\"event\":\"STUDIO_SKIP_NO_TIMINGS\",\"videoId\":\"\(video.id)\"}\n", stderr)
        continue
    }
    let timings = try JSONDecoder().decode(VideoTimings.self, from: Data(contentsOf: timingUrl))

    // 1. High-CTR 1280x720 Thumbnail PNG
    let thumbUrl = thumbDir.appendingPathComponent("\(video.stem).png")
    try generateThumbnail(video, outUrl: thumbUrl)
    if thumbsOnly {
        print("{\"event\":\"STUDIO_THUMB_RENDERED\",\"videoId\":\"\(video.id)\",\"status\":\"ok\"}")
        continue
    }

    // 2. Full 16:9 1080p 30fps Broadcast Master MP4
    let fullAudio = buildStudioAudioMix(
        audioDir: vidAudioDir,
        turns: timings.turns.map { ($0.wavFile, $0.startSec) },
        totalDurationSec: timings.totalDurationSec,
        quizStartSec: timings.quizStartSec,
        fps: fps
    )
    let mp4Url = videoDir.appendingPathComponent("\(video.stem).mp4")
    try exportMovie(outUrl: mp4Url, width: 1920, height: 1080, fps: fps, totalDurationSec: timings.totalDurationSec, audio: fullAudio) { ctx, t, bars in
        renderFrame16x9(ctx: ctx, video: video, timings: timings, t: t, bars: bars)
    }

    // 3. Companion 9:16 1080x1920 Animated YouTube Short (Reuses Turn 1 + Turn 2 WAVs -> $0 Extra TTS!)
    let shortTurns = Array(timings.turns.prefix(2))
    let shortDur = (shortTurns.last?.endSec ?? 32.0) + 1.8
    let shortAudio = buildStudioAudioMix(
        audioDir: vidAudioDir,
        turns: shortTurns.map { ($0.wavFile, $0.startSec) },
        totalDurationSec: shortDur,
        quizStartSec: nil,
        fps: fps
    )
    let shortUrl = shortsDir.appendingPathComponent("\(video.shortStem).mp4")
    try exportMovie(outUrl: shortUrl, width: 1080, height: 1920, fps: fps, totalDurationSec: shortDur, audio: shortAudio) { ctx, t, bars in
        renderFrame9x16(ctx: ctx, video: video, t: t, totalDur: shortDur, bars: bars)
    }

    let mp4Mb = Double((try fm.attributesOfItem(atPath: mp4Url.path)[.size] as? NSNumber)?.intValue ?? 0) / (1024 * 1024)
    let shortMb = Double((try fm.attributesOfItem(atPath: shortUrl.path)[.size] as? NSNumber)?.intValue ?? 0) / (1024 * 1024)
    let elapsed = Date().timeIntervalSince(t0)
    print(String(format: "{\"event\":\"STUDIO_RENDERED\",\"videoId\":\"%@\",\"durationSec\":%.1f,\"mp4MB\":%.2f,\"shortMB\":%.2f,\"elapsedSec\":%.1f,\"status\":\"ok\"}", video.id, timings.totalDurationSec, mp4Mb, shortMb, elapsed))
}
