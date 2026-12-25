import AVFoundation
import AppKit
import CoreGraphics
import CoreMedia
import CoreVideo
import Foundation

// ============================================================================
// FintekPro "Practice With Me" 30fps Broadcast Drill Studio (YT-SOP v3.3.0)
// Native Apple Silicon CoreGraphics + VideoToolbox H.264/AAC ($0 video credits)
// Features: Live Exam HUD • 8s Animated Radial Countdown + Procedural Tick-Tock
//           Emerald Reveal + Amber Exam-Trap Banner • Auto-Clipped 9:16 Shorts
// ============================================================================

struct PracticeQuestion: Codable {
    let id: String
    let shortClip: Bool
    let shortStem: String?
    let topic: String
    let question: String
    let options: [String]
    let correctIndex: Int
    let trapLabel: String
    let promptSpeech: String
    let revealSpeech: String
}

struct PracticePack: Codable {
    let packId: String
    let trackSlug: String
    let courseId: String
    let stem: String
    let title: String
    let badge: String
    let markingRule: String
    let accentHex: String
    let countdownSec: Double
    let audioOutDir: String
    let videoOutDir: String
    let shortsOutDir: String
    let thumbOutDir: String
    let thumbBadge: String
    let thumbLine1: String
    let thumbLine2: String
    let thumbSub: String
    let academyUrl: String
    let questions: [PracticeQuestion]
}

struct QTiming: Codable {
    let index: Int
    let id: String
    let promptWav: String
    let revealWav: String
    let qStart: Double
    let promptStart: Double
    let promptEnd: Double
    let countdownStart: Double
    let countdownEnd: Double
    let revealStart: Double
    let revealEnd: Double
    let qEnd: Double
}

struct PracticeTimings: Codable {
    let packId: String
    let stem: String
    let countdownSec: Double
    let introWav: String
    let introStart: Double
    let introEnd: Double
    let outroWav: String
    let outroStart: Double
    let outroEnd: Double
    let totalDurationSec: Double
    let questions: [QTiming]
}

// MARK: - Helpers

@inline(__always) func clamp01(_ x: Double) -> Double { max(0.0, min(1.0, x)) }
@inline(__always) func easeOutCubic(_ t: Double) -> Double {
    let u = 1.0 - clamp01(t)
    return 1.0 - u * u * u
}

func parseHex(_ str: String) -> UInt32 {
    let clean = str.replacingOccurrences(of: "#", with: "").replacingOccurrences(of: "0x", with: "")
    return UInt32(clean, radix: 16) ?? 0x0EA5E9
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

func drawRoundedRect(_ ctx: CGContext, _ rect: CGRect, radius: CGFloat, fill: CGColor?, stroke: CGColor? = nil, lineWidth: CGFloat = 1.5) {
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
    fontSize: CGFloat,
    weight: NSFont.Weight = .bold,
    colorHex: UInt32 = 0xF8FAFC,
    alpha: CGFloat = 1.0,
    align: NSTextAlignment = .left,
    lineSpacing: CGFloat = 4,
    mono: Bool = false
) {
    let font: NSFont = mono
        ? NSFont.monospacedSystemFont(ofSize: fontSize, weight: weight)
        : NSFont.systemFont(ofSize: fontSize, weight: weight)
    let para = NSMutableParagraphStyle()
    para.alignment = align
    para.lineSpacing = lineSpacing
    para.lineBreakMode = .byWordWrapping
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: nsColor(colorHex, alpha: alpha),
        .paragraphStyle: para,
    ]
    NSAttributedString(string: text, attributes: attrs).draw(in: rect)
}

func makeAmbientBg(width: Int, height: Int, accent: UInt32) -> CGImage {
    let cs = CGColorSpaceCreateDeviceRGB()
    let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    let W = CGFloat(width), H = CGFloat(height)
    let grad = CGGradient(colorsSpace: cs, colors: [cgColor(0x060B18), cgColor(0x0D172B), cgColor(0x081122)] as CFArray, locations: [0, 0.55, 1])!
    ctx.drawLinearGradient(grad, start: CGPoint(x: 0, y: 0), end: CGPoint(x: W, y: H), options: [])
    // Soft accent glow top-left & emerald bottom-right
    let glow1 = CGGradient(colorsSpace: cs, colors: [cgColor(accent, alpha: 0.16), cgColor(accent, alpha: 0)] as CFArray, locations: [0, 1])!
    ctx.drawRadialGradient(glow1, startCenter: CGPoint(x: W * 0.14, y: H * 0.86), startRadius: 20, endCenter: CGPoint(x: W * 0.14, y: H * 0.86), endRadius: W * 0.45, options: [])
    let glow2 = CGGradient(colorsSpace: cs, colors: [cgColor(0x10B981, alpha: 0.12), cgColor(0x10B981, alpha: 0)] as CFArray, locations: [0, 1])!
    ctx.drawRadialGradient(glow2, startCenter: CGPoint(x: W * 0.88, y: H * 0.16), startRadius: 20, endCenter: CGPoint(x: W * 0.88, y: H * 0.16), endRadius: W * 0.4, options: [])
    // Subtle institutional grid
    ctx.setStrokeColor(cgColor(0x38BDF8, alpha: 0.04))
    ctx.setLineWidth(1)
    stride(from: CGFloat(0), through: W, by: 64).forEach { x in ctx.move(to: CGPoint(x: x, y: 0)); ctx.addLine(to: CGPoint(x: x, y: H)) }
    stride(from: CGFloat(0), through: H, by: 64).forEach { y in ctx.move(to: CGPoint(x: 0, y: y)); ctx.addLine(to: CGPoint(x: W, y: y)) }
    ctx.strokePath()
    return ctx.makeImage()!
}

// MARK: - Audio Mixing (48kHz Stereo WAV + Procedural Countdown Tick-Tock & Reveal Chime)

func readWavSamples(_ path: String) -> (samples: [Float], sampleRate: Double) {
    guard let data = try? Data(contentsOf: URL(fileURLWithPath: path)), data.count > 44 else { return ([], 24000) }
    var off = 12
    var sr: Double = 24000
    var channels = 1
    var dataOff = 44
    var dataLen = data.count - 44
    while off + 8 <= data.count {
        let id = String(data: data[off..<off+4], encoding: .ascii) ?? ""
        let sz = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: off + 4, as: UInt32.self) })
        if id == "fmt " && off + 20 <= data.count {
            channels = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: off + 10, as: UInt16.self) })
            sr = Double(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: off + 12, as: UInt32.self) })
        } else if id == "data" {
            dataOff = off + 8
            dataLen = min(sz, data.count - dataOff)
            break
        }
        off += 8 + sz + (sz % 2)
    }
    let frameCount = dataLen / (2 * max(1, channels))
    var out = [Float](repeating: 0, count: frameCount)
    data.withUnsafeBytes { raw in
        for i in 0..<frameCount {
            let s16 = raw.loadUnaligned(fromByteOffset: dataOff + i * 2 * channels, as: Int16.self)
            out[i] = Float(s16) / 32768.0
        }
    }
    return (out, sr)
}

func mixSpeechInto(_ dst: inout [Float], src: [Float], srcRate: Double, dstRate: Double, atSec: Double, gain: Float = 0.96) {
    guard !src.isEmpty else { return }
    let startIdx = max(0, Int(atSec * dstRate))
    let ratio = srcRate / dstRate
    let outLen = Int(Double(src.count) / ratio)
    for i in 0..<outLen {
        let dstIdx = startIdx + i
        if dstIdx >= dst.count { break }
        let pos = Double(i) * ratio
        let i0 = Int(pos)
        let frac = Float(pos - Double(i0))
        let s0 = src[min(i0, src.count - 1)]
        let s1 = src[min(i0 + 1, src.count - 1)]
        dst[dstIdx] += (s0 + (s1 - s0) * frac) * gain
    }
}

func addTick(_ dst: inout [Float], atSec: Double, dstRate: Double, freq: Double, durSec: Double, amp: Float) {
    let startIdx = max(0, Int(atSec * dstRate))
    let n = Int(durSec * dstRate)
    for i in 0..<n {
        let idx = startIdx + i
        if idx >= dst.count { break }
        let t = Double(i) / dstRate
        let env = Float(exp(-t * 36.0))
        dst[idx] += Float(sin(2.0 * .pi * freq * t)) * env * amp
    }
}

func addRevealChime(_ dst: inout [Float], atSec: Double, dstRate: Double) {
    addTick(&dst, atSec: atSec, dstRate: dstRate, freq: 659.25, durSec: 0.25, amp: 0.14) // E5
    addTick(&dst, atSec: atSec + 0.08, dstRate: dstRate, freq: 880.0, durSec: 0.35, amp: 0.16) // A5
}

func writeStereoWav(_ mono: [Float], sampleRate: Int, to url: URL) throws {
    let numFrames = mono.count
    let dataBytes = numFrames * 4
    var header = Data(capacity: 44 + dataBytes)
    func putU32(_ v: UInt32) { var x = v.littleEndian; header.append(Data(bytes: &x, count: 4)) }
    func putU16(_ v: UInt16) { var x = v.littleEndian; header.append(Data(bytes: &x, count: 2)) }
    header.append("RIFF".data(using: .ascii)!)
    putU32(UInt32(36 + dataBytes))
    header.append("WAVEfmt ".data(using: .ascii)!)
    putU32(16); putU16(1); putU16(2)
    putU32(UInt32(sampleRate)); putU32(UInt32(sampleRate * 4))
    putU16(4); putU16(16)
    header.append("data".data(using: .ascii)!)
    putU32(UInt32(dataBytes))
    var pcm = [Int16](repeating: 0, count: numFrames * 2)
    for i in 0..<numFrames {
        let clamped = max(-0.98, min(0.98, mono[i]))
        let s = Int16(clamped * 32767.0)
        pcm[i * 2] = s
        pcm[i * 2 + 1] = s
    }
    pcm.withUnsafeBufferPointer { header.append(Data(buffer: $0)) }
    try header.write(to: url)
}

// MARK: - 3-Pass Deadlock-Free Video + Audio Export

func encodeWavToM4a(wavUrl: URL, m4aUrl: URL) throws {
    try? FileManager.default.removeItem(at: m4aUrl)
    let asset = AVURLAsset(url: wavUrl)
    let reader = try AVAssetReader(asset: asset)
    let audioTrack = asset.tracks(withMediaType: .audio).first!
    let readerOut = AVAssetReaderTrackOutput(track: audioTrack, outputSettings: [
        AVFormatIDKey: kAudioFormatLinearPCM,
        AVLinearPCMBitDepthKey: 16,
        AVLinearPCMIsFloatKey: false,
        AVLinearPCMIsNonInterleaved: false,
    ])
    reader.add(readerOut)

    let writer = try AVAssetWriter(outputURL: m4aUrl, fileType: .m4a)
    let writerIn = AVAssetWriterInput(mediaType: .audio, outputSettings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVNumberOfChannelsKey: 2,
        AVSampleRateKey: 48000,
        AVEncoderBitRateKey: 160000,
    ])
    writer.add(writerIn)
    writer.startWriting()
    reader.startReading()
    writer.startSession(atSourceTime: .zero)

    let sema = DispatchSemaphore(value: 0)
    writerIn.requestMediaDataWhenReady(on: DispatchQueue(label: "fintekpro.aac")) {
        while writerIn.isReadyForMoreMediaData {
            if let sb = readerOut.copyNextSampleBuffer() {
                writerIn.append(sb)
            } else {
                writerIn.markAsFinished()
                sema.signal()
                break
            }
        }
    }
    sema.wait()
    let finishSema = DispatchSemaphore(value: 0)
    writer.finishWriting { finishSema.signal() }
    finishSema.wait()
}

func muxVideoAndAudio(videoUrl: URL, m4aUrl: URL, finalUrl: URL) throws {
    try? FileManager.default.removeItem(at: finalUrl)
    let comp = AVMutableComposition()
    let vAsset = AVURLAsset(url: videoUrl)
    let aAsset = AVURLAsset(url: m4aUrl)
    if let vt = vAsset.tracks(withMediaType: .video).first,
       let compV = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) {
        try compV.insertTimeRange(CMTimeRange(start: .zero, duration: vAsset.duration), of: vt, at: .zero)
    }
    if let at = aAsset.tracks(withMediaType: .audio).first,
       let compA = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) {
        let dur = min(vAsset.duration, aAsset.duration)
        try compA.insertTimeRange(CMTimeRange(start: .zero, duration: dur), of: at, at: .zero)
    }
    let exporter = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetPassthrough)!
    exporter.outputURL = finalUrl
    exporter.outputFileType = .mp4
    exporter.shouldOptimizeForNetworkUse = true
    let sema = DispatchSemaphore(value: 0)
    exporter.exportAsynchronously { sema.signal() }
    sema.wait()
    if exporter.status != .completed {
        throw NSError(domain: "Mux", code: 1, userInfo: [NSLocalizedDescriptionKey: exporter.error?.localizedDescription ?? "Mux failed"])
    }
}

func renderVideoFrames(
    width: Int,
    height: Int,
    fps: Int32,
    durationSec: Double,
    outUrl: URL,
    drawFrame: (CGContext, Double) -> Void
) throws {
    try? FileManager.default.removeItem(at: outUrl)
    let writer = try AVAssetWriter(outputURL: outUrl, fileType: .mp4)
    let videoSettings: [String: Any] = [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: width,
        AVVideoHeightKey: height,
        AVVideoCompressionPropertiesKey: [
            AVVideoAverageBitRateKey: width >= 1920 ? 5_200_000 : 4_200_000,
            AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
            AVVideoMaxKeyFrameIntervalKey: Int(fps) * 2,
        ],
    ]
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings)
    input.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(
        assetWriterInput: input,
        sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: width,
            kCVPixelBufferHeightKey as String: height,
        ]
    )
    writer.add(input)
    writer.startWriting()
    writer.startSession(atSourceTime: .zero)

    let totalFrames = Int(ceil(durationSec * Double(fps)))
    let cs = CGColorSpaceCreateDeviceRGB()
    let bitmapInfo = CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue

    for frameIdx in 0..<totalFrames {
        while !input.isReadyForMoreMediaData { Thread.sleep(forTimeInterval: 0.002) }
        autoreleasepool {
            var pb: CVPixelBuffer?
            CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, adaptor.pixelBufferPool!, &pb)
            guard let pixelBuffer = pb else { return }
            CVPixelBufferLockBaseAddress(pixelBuffer, [])
            if let base = CVPixelBufferGetBaseAddress(pixelBuffer) {
                let bpr = CVPixelBufferGetBytesPerRow(pixelBuffer)
                if let ctx = CGContext(data: base, width: width, height: height, bitsPerComponent: 8, bytesPerRow: bpr, space: cs, bitmapInfo: bitmapInfo) {
                    NSGraphicsContext.saveGraphicsState()
                    NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
                    drawFrame(ctx, Double(frameIdx) / Double(fps))
                    NSGraphicsContext.restoreGraphicsState()
                }
            }
            CVPixelBufferUnlockBaseAddress(pixelBuffer, [])
            let pts = CMTime(value: CMTimeValue(frameIdx), timescale: fps)
            adaptor.append(pixelBuffer, withPresentationTime: pts)
        }
    }
    input.markAsFinished()
    let sema = DispatchSemaphore(value: 0)
    writer.finishWriting { sema.signal() }
    sema.wait()
}

// MARK: - 16:9 Frame Renderer (1920x1080)

func drawCountdownRing(_ ctx: CGContext, center: CGPoint, radius: CGFloat, frac: Double, secLeft: Int, accent: UInt32) {
    ctx.saveGState()
    // Background circle
    ctx.setFillColor(cgColor(0x0F172A, alpha: 0.92))
    ctx.addArc(center: center, radius: radius + 8, startAngle: 0, endAngle: .pi * 2, clockwise: false)
    ctx.fillPath()
    ctx.setStrokeColor(cgColor(0x334155, alpha: 0.8))
    ctx.setLineWidth(10)
    ctx.addArc(center: center, radius: radius, startAngle: 0, endAngle: .pi * 2, clockwise: false)
    ctx.strokePath()
    // Progress arc (top = pi/2, going clockwise)
    let ringColor: UInt32 = secLeft <= 3 ? 0xF59E0B : accent
    ctx.setStrokeColor(cgColor(ringColor, alpha: 1.0))
    ctx.setLineWidth(10)
    ctx.setLineCap(.round)
    let startA = CGFloat.pi / 2.0
    let endA = startA - CGFloat(clamp01(frac)) * CGFloat.pi * 2.0
    ctx.addArc(center: center, radius: radius, startAngle: startA, endAngle: endA, clockwise: true)
    ctx.strokePath()
    ctx.restoreGState()

    drawText("\(secLeft)", in: CGRect(x: center.x - 45, y: center.y - 26, width: 90, height: 54), fontSize: 44, weight: .black, colorHex: ringColor, align: .center, mono: true)
    drawText("SEC", in: CGRect(x: center.x - 40, y: center.y - 48, width: 80, height: 22), fontSize: 13, weight: .bold, colorHex: 0x94A3B8, align: .center, mono: true)
}

func draw16x9Frame(ctx: CGContext, bg: CGImage, pack: PracticePack, timings: PracticeTimings, t: Double, accent: UInt32) {
    let W: CGFloat = 1920, H: CGFloat = 1080
    ctx.draw(bg, in: CGRect(x: 0, y: 0, width: W, height: H))

    // Top Exam HUD bar
    drawRoundedRect(ctx, CGRect(x: 56, y: H - 104, width: W - 112, height: 64), radius: 14, fill: cgColor(0x0F172A, alpha: 0.88), stroke: cgColor(accent, alpha: 0.45), lineWidth: 1.5)
    drawRoundedRect(ctx, CGRect(x: 74, y: H - 90, width: 255, height: 36), radius: 8, fill: cgColor(accent))
    drawText(pack.badge, in: CGRect(x: 74, y: H - 86, width: 255, height: 28), fontSize: 18, weight: .black, colorHex: 0x04101E, align: .center, mono: true)
    drawText("UPRANK BY FINTEKPRO  •  IRDAI 2024 TIMED DRILL", in: CGRect(x: 348, y: H - 86, width: 920, height: 30), fontSize: 21, weight: .bold, colorHex: 0xE2E8F0)
    drawRoundedRect(ctx, CGRect(x: W - 360, y: H - 90, width: 286, height: 36), radius: 8, fill: cgColor(0x1E293B), stroke: cgColor(0x10B981, alpha: 0.6))
    drawText(pack.markingRule, in: CGRect(x: W - 360, y: H - 85, width: 286, height: 26), fontSize: 17, weight: .bold, colorHex: 0x34D399, align: .center, mono: true)

    // Determine active phase: intro / question / outro
    if t < (timings.questions.first?.qStart ?? 8.0) {
        let p = easeOutCubic(t / 0.65)
        drawRoundedRect(ctx, CGRect(x: 160, y: 240, width: W - 320, height: 580), radius: 28, fill: cgColor(0x0F172A, alpha: 0.90), stroke: cgColor(accent, alpha: 0.7), lineWidth: 2.5)
        drawText("ACTIVE-RECALL TIMED MOCK DRILL", in: CGRect(x: 200, y: 710, width: W - 400, height: 42), fontSize: 26, weight: .bold, colorHex: accent, align: .center, mono: true)
        drawText("10 IRDAI 2024 EXAM TRAPS", in: CGRect(x: 200, y: 580 - CGFloat((1 - p) * 20), width: W - 400, height: 110), fontSize: 78, weight: .black, colorHex: 0xF8FAFC, align: .center)
        drawText("8 Seconds Per Question  •  Track Your Score / 10  •  Comment Below!", in: CGRect(x: 220, y: 475, width: W - 440, height: 56), fontSize: 32, weight: .semibold, colorHex: 0xCBD5E1, align: .center)
        drawRoundedRect(ctx, CGRect(x: 560, y: 315, width: W - 1120, height: 84), radius: 16, fill: cgColor(0x10B981, alpha: 0.16), stroke: cgColor(0x10B981, alpha: 0.8), lineWidth: 2)
        drawText("POSP  •  IC-38 (LIFE / HEALTH / GENERAL)  •  BROKER BQP", in: CGRect(x: 560, y: 339, width: W - 1120, height: 40), fontSize: 24, weight: .bold, colorHex: 0x34D399, align: .center, mono: true)
    } else if t >= timings.outroStart - 0.2 {
        drawRoundedRect(ctx, CGRect(x: 140, y: 180, width: W - 280, height: 690), radius: 28, fill: cgColor(0x0F172A, alpha: 0.92), stroke: cgColor(0xF59E0B, alpha: 0.8), lineWidth: 2.5)
        drawText("HOW DID YOU SCORE?", in: CGRect(x: 200, y: 750, width: W - 400, height: 80), fontSize: 64, weight: .black, colorHex: 0xF8FAFC, align: .center)
        let bands: [(String, String, UInt32)] = [
            ("8 – 10 / 10", "EXAM READY! Take our 100-Q Timed Mock at uprank.fintekpro.com", 0x10B981),
            ("5 – 7 / 10", "ALMOST THERE! Revise 2024 PED, SSV & Room-Rent Traps", 0xF59E0B),
            ("0 – 4 / 10", "GRAB THE FREE 1-PAGE FORMULA SHEET at uprank.fintekpro.com/tracks/irdai", 0x38BDF8),
        ]
        for (i, b) in bands.enumerated() {
            let y: CGFloat = 580 - CGFloat(i) * 124
            drawRoundedRect(ctx, CGRect(x: 220, y: y, width: W - 440, height: 98), radius: 16, fill: cgColor(b.2, alpha: 0.14), stroke: cgColor(b.2, alpha: 0.75), lineWidth: 2)
            drawText(b.0, in: CGRect(x: 250, y: y + 26, width: 250, height: 48), fontSize: 34, weight: .black, colorHex: b.2, mono: true)
            drawText(b.1, in: CGRect(x: 520, y: y + 30, width: W - 780, height: 46), fontSize: 25, weight: .bold, colorHex: 0xF8FAFC)
        }
        drawText("DROP YOUR SCORE (/10) IN COMMENTS!  •  SUBSCRIBE @UPRANKBYFINTEKPRO", in: CGRect(x: 140, y: 215, width: W - 280, height: 42), fontSize: 24, weight: .heavy, colorHex: 0xFBBF24, align: .center, mono: true)
    } else if let qt = timings.questions.first(where: { t >= $0.qStart && t < $0.qEnd + 0.15 }) ?? timings.questions.last {
        let q = pack.questions[qt.index]
        let isCounting = t >= qt.countdownStart && t < qt.countdownEnd
        let isRevealed = t >= qt.revealStart
        let enterP = easeOutCubic((t - qt.qStart) / 0.45)

        // Progress strip (10 pills)
        let pillW: CGFloat = (W - 112 - 90) / 10.0
        for i in 0..<pack.questions.count {
            let px = 56 + CGFloat(i) * (pillW + 10)
            let pColor: UInt32 = i < qt.index ? 0x10B981 : (i == qt.index ? accent : 0x1E293B)
            drawRoundedRect(ctx, CGRect(x: px, y: H - 132, width: pillW, height: 12), radius: 6, fill: cgColor(pColor))
        }

        // Question Header Card
        let qCardY: CGFloat = 670 - CGFloat((1 - enterP) * 16)
        drawRoundedRect(ctx, CGRect(x: 56, y: qCardY, width: W - 320, height: 246), radius: 22, fill: cgColor(0x0F172A, alpha: 0.92), stroke: cgColor(accent, alpha: 0.65), lineWidth: 2)
        drawRoundedRect(ctx, CGRect(x: 84, y: qCardY + 188, width: 170, height: 36), radius: 8, fill: cgColor(accent, alpha: 0.2), stroke: cgColor(accent))
        drawText(String(format: "Q %02d / %02d", qt.index + 1, pack.questions.count), in: CGRect(x: 84, y: qCardY + 193, width: 170, height: 28), fontSize: 19, weight: .black, colorHex: accent, align: .center, mono: true)
        drawText(q.topic.uppercased(), in: CGRect(x: 274, y: qCardY + 193, width: 1180, height: 28), fontSize: 19, weight: .bold, colorHex: 0x94A3B8, mono: true)
        drawText(q.question, in: CGRect(x: 84, y: qCardY + 24, width: W - 380, height: 152), fontSize: 33, weight: .bold, colorHex: 0xF8FAFC, lineSpacing: 7)

        // Right-side Countdown Ring / Status Orb
        let orbCenter = CGPoint(x: W - 152, y: qCardY + 123)
        if isCounting {
            let rem = max(0.0, qt.countdownEnd - t)
            let frac = rem / max(0.1, timings.countdownSec)
            drawCountdownRing(ctx, center: orbCenter, radius: 74, frac: frac, secLeft: max(1, Int(ceil(rem))), accent: accent)
        } else if isRevealed {
            drawRoundedRect(ctx, CGRect(x: orbCenter.x - 86, y: orbCenter.y - 86, width: 172, height: 172), radius: 86, fill: cgColor(0x10B981, alpha: 0.18), stroke: cgColor(0x10B981), lineWidth: 6)
            let letter = String(UnicodeScalar(65 + q.correctIndex)!)
            drawText("ANS", in: CGRect(x: orbCenter.x - 60, y: orbCenter.y + 18, width: 120, height: 28), fontSize: 20, weight: .bold, colorHex: 0x6EE7B7, align: .center, mono: true)
            drawText(letter, in: CGRect(x: orbCenter.x - 60, y: orbCenter.y - 54, width: 120, height: 74), fontSize: 64, weight: .black, colorHex: 0x34D399, align: .center, mono: true)
        } else {
            drawCountdownRing(ctx, center: orbCenter, radius: 74, frac: 1.0, secLeft: Int(timings.countdownSec), accent: accent)
        }

        // 4 Option Cards (2x2 clean grid)
        let cardW: CGFloat = (W - 140) / 2.0
        let cardH: CGFloat = 152
        for i in 0..<min(4, q.options.count) {
            let col = i % 2
            let row = i / 2
            let ox = 56 + CGFloat(col) * (cardW + 28)
            let oy = 480 - CGFloat(row) * (cardH + 22)
            let isCorrect = i == q.correctIndex
            let fillHex: UInt32 = (isRevealed && isCorrect) ? 0x064E3B : 0x111C33
            let strokeHex: UInt32 = (isRevealed && isCorrect) ? 0x10B981 : (isRevealed ? 0x1E293B : 0x334155)
            let alpha: CGFloat = (isRevealed && !isCorrect) ? 0.45 : 0.95
            drawRoundedRect(ctx, CGRect(x: ox, y: oy, width: cardW, height: cardH), radius: 18, fill: cgColor(fillHex, alpha: alpha), stroke: cgColor(strokeHex, alpha: isRevealed && isCorrect ? 1.0 : 0.7), lineWidth: (isRevealed && isCorrect) ? 3.5 : 1.5)
            let badgeFill: UInt32 = (isRevealed && isCorrect) ? 0x10B981 : accent
            drawRoundedRect(ctx, CGRect(x: ox + 22, y: oy + cardH - 72, width: 52, height: 52), radius: 12, fill: cgColor(badgeFill, alpha: isRevealed && !isCorrect ? 0.3 : 1.0))
            let letter = String(UnicodeScalar(65 + i)!)
            drawText(letter, in: CGRect(x: ox + 22, y: oy + cardH - 66, width: 52, height: 42), fontSize: 30, weight: .black, colorHex: 0x04101E, align: .center, mono: true)
            drawText(q.options[i], in: CGRect(x: ox + 92, y: oy + 16, width: cardW - 114, height: cardH - 32), fontSize: 27, weight: isRevealed && isCorrect ? .heavy : .semibold, colorHex: 0xF8FAFC, alpha: alpha, lineSpacing: 5)
        }

        // Bottom Banner: Exam Trap Reveal OR Prompt CTA
        if isRevealed {
            drawRoundedRect(ctx, CGRect(x: 56, y: 88, width: W - 112, height: 180), radius: 18, fill: cgColor(0x451A03, alpha: 0.92), stroke: cgColor(0xF59E0B), lineWidth: 2.5)
            drawRoundedRect(ctx, CGRect(x: 84, y: 214, width: 230, height: 34), radius: 8, fill: cgColor(0xF59E0B))
            drawText("EXAM TRAP RULE", in: CGRect(x: 84, y: 218, width: 230, height: 26), fontSize: 17, weight: .black, colorHex: 0x0F172A, align: .center, mono: true)
            drawText(q.trapLabel, in: CGRect(x: 84, y: 108, width: W - 168, height: 96), fontSize: 28, weight: .bold, colorHex: 0xFEF3C7, lineSpacing: 6)
        } else {
            drawRoundedRect(ctx, CGRect(x: 56, y: 132, width: W - 112, height: 94), radius: 16, fill: cgColor(0x0F172A, alpha: 0.8), stroke: cgColor(0x334155))
            drawText(isCounting ? "⏱  LOCK YOUR ANSWER (A / B / C / D) — PAUSE FOR NUMERICALS!" : "LISTEN CAREFULLY & PREPARE YOUR ANSWER...", in: CGRect(x: 84, y: 158, width: W - 168, height: 44), fontSize: 26, weight: .bold, colorHex: isCounting ? 0xFBBF24 : 0x94A3B8, align: .center, mono: true)
        }
    }

    // Subtle footer watermark
    drawText("uprank.fintekpro.com/tracks/irdai  •  Educational Prep Only (Not Affiliated with IRDAI / III)", in: CGRect(x: 56, y: 24, width: W - 112, height: 28), fontSize: 16, weight: .medium, colorHex: 0x64748B, align: .center, mono: true)
}

// MARK: - 9:16 Vertical Short Renderer (1080x1920)

func draw9x16ShortFrame(ctx: CGContext, bg: CGImage, pack: PracticePack, q: PracticeQuestion, promptDur: Double, countdownSec: Double, t: Double, accent: UInt32) {
    let W: CGFloat = 1080, H: CGFloat = 1920
    ctx.draw(bg, in: CGRect(x: 0, y: 0, width: W, height: H))

    let countdownStart = promptDur + 0.15
    let countdownEnd = countdownStart + countdownSec
    let revealStart = countdownEnd + 0.15
    let isCounting = t >= countdownStart && t < countdownEnd
    let isRevealed = t >= revealStart

    // Top Safe Zone Pill (below YouTube Shorts top bar)
    drawRoundedRect(ctx, CGRect(x: 72, y: H - 230, width: W - 144, height: 68), radius: 16, fill: cgColor(accent))
    drawText("1-MARK IRDAI 2024 CHALLENGE", in: CGRect(x: 72, y: H - 216, width: W - 144, height: 42), fontSize: 28, weight: .black, colorHex: 0x04101E, align: .center, mono: true)

    // Question Box
    drawRoundedRect(ctx, CGRect(x: 56, y: 1210, width: W - 112, height: 420), radius: 26, fill: cgColor(0x0F172A, alpha: 0.92), stroke: cgColor(accent, alpha: 0.7), lineWidth: 2.5)
    drawText(q.topic.uppercased(), in: CGRect(x: 88, y: 1560, width: W - 176, height: 34), fontSize: 22, weight: .bold, colorHex: accent, mono: true)
    drawText(q.question, in: CGRect(x: 88, y: 1245, width: W - 176, height: 300), fontSize: 40, weight: .heavy, colorHex: 0xF8FAFC, lineSpacing: 8)

    // Countdown Bar
    let frac = isCounting ? max(0.0, (countdownEnd - t) / countdownSec) : (isRevealed ? 0.0 : 1.0)
    drawRoundedRect(ctx, CGRect(x: 56, y: 1140, width: W - 112, height: 34), radius: 17, fill: cgColor(0x1E293B))
    if frac > 0.01 {
        drawRoundedRect(ctx, CGRect(x: 56, y: 1140, width: (W - 112) * CGFloat(frac), height: 34), radius: 17, fill: cgColor(isCounting ? 0xF59E0B : accent))
    }

    // 4 Stacked Option Cards
    for i in 0..<min(4, q.options.count) {
        let oy: CGFloat = 950 - CGFloat(i) * 144
        let isCorrect = i == q.correctIndex
        let fillHex: UInt32 = (isRevealed && isCorrect) ? 0x064E3B : 0x111C33
        let strokeHex: UInt32 = (isRevealed && isCorrect) ? 0x10B981 : 0x334155
        let alpha: CGFloat = (isRevealed && !isCorrect) ? 0.42 : 0.96
        drawRoundedRect(ctx, CGRect(x: 56, y: oy, width: W - 112, height: 122), radius: 18, fill: cgColor(fillHex, alpha: alpha), stroke: cgColor(strokeHex), lineWidth: isRevealed && isCorrect ? 4 : 1.5)
        drawRoundedRect(ctx, CGRect(x: 78, y: oy + 32, width: 58, height: 58), radius: 12, fill: cgColor(isRevealed && isCorrect ? 0x10B981 : accent))
        let letter = String(UnicodeScalar(65 + i)!)
        drawText(letter, in: CGRect(x: 78, y: oy + 38, width: 58, height: 44), fontSize: 32, weight: .black, colorHex: 0x04101E, align: .center, mono: true)
        drawText(q.options[i], in: CGRect(x: 154, y: oy + 16, width: W - 232, height: 92), fontSize: 30, weight: .bold, colorHex: 0xF8FAFC, alpha: alpha, lineSpacing: 4)
    }

    // Reveal Trap Banner above Shorts bottom UI zone (y >= 260)
    if isRevealed {
        drawRoundedRect(ctx, CGRect(x: 56, y: 270, width: W - 112, height: 220), radius: 22, fill: cgColor(0x451A03, alpha: 0.94), stroke: cgColor(0xF59E0B), lineWidth: 3)
        drawText("EXAM TRAP: \(q.trapLabel)", in: CGRect(x: 84, y: 292, width: W - 168, height: 176), fontSize: 31, weight: .heavy, colorHex: 0xFEF3C7, lineSpacing: 6)
    } else {
        drawText(isCounting ? "⏱  \(max(1, Int(ceil(countdownEnd - t))))s LEFT — COMMENT A, B, C OR D!" : "CAN YOU SOLVE THIS IN 5 SECONDS?", in: CGRect(x: 56, y: 340, width: W - 112, height: 60), fontSize: 30, weight: .black, colorHex: 0xFBBF24, align: .center, mono: true)
    }
}

// MARK: - 1280x720 High-CTR Thumbnail (Bottom-Right Safe Zone Clear)

func renderThumbnail(pack: PracticePack, accent: UInt32, outPath: String) throws {
    let W = 1280, H = 720
    let bg = makeAmbientBg(width: W, height: H, accent: accent)
    let cs = CGColorSpaceCreateDeviceRGB()
    let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
    ctx.draw(bg, in: CGRect(x: 0, y: 0, width: CGFloat(W), height: CGFloat(H)))

    // Left Hero
    drawRoundedRect(ctx, CGRect(x: 56, y: 580, width: 350, height: 54), radius: 12, fill: cgColor(0xF59E0B))
    drawText(pack.thumbBadge, in: CGRect(x: 56, y: 589, width: 350, height: 38), fontSize: 26, weight: .black, colorHex: 0x0F172A, align: .center, mono: true)
    drawText(pack.thumbLine1, in: CGRect(x: 56, y: 420, width: 760, height: 130), fontSize: 94, weight: .black, colorHex: 0xF8FAFC)
    drawText(pack.thumbLine2, in: CGRect(x: 56, y: 300, width: 760, height: 120), fontSize: 96, weight: .black, colorHex: 0x38BDF8)
    drawText(pack.thumbSub, in: CGRect(x: 56, y: 224, width: 760, height: 54), fontSize: 24, weight: .bold, colorHex: 0xCBD5E1, mono: true)
    drawRoundedRect(ctx, CGRect(x: 56, y: 114, width: 490, height: 68), radius: 14, fill: cgColor(0x10B981, alpha: 0.2), stroke: cgColor(0x10B981), lineWidth: 2.5)
    drawText("8-SEC TIMER  •  SCORE / 10", in: CGRect(x: 56, y: 129, width: 490, height: 42), fontSize: 28, weight: .black, colorHex: 0x34D399, align: .center, mono: true)

    // Top-Right Score Card (keeps bottom-right 220x110 duration badge zone 100% clear!)
    drawRoundedRect(ctx, CGRect(x: 840, y: 210, width: 384, height: 424), radius: 22, fill: cgColor(0x0F172A, alpha: 0.92), stroke: cgColor(accent), lineWidth: 2.5)
    drawText("CAN YOU SCORE", in: CGRect(x: 860, y: 560, width: 344, height: 34), fontSize: 22, weight: .bold, colorHex: 0x94A3B8, align: .center, mono: true)
    drawText("8 / 10?", in: CGRect(x: 860, y: 458, width: 344, height: 96), fontSize: 78, weight: .black, colorHex: 0x10B981, align: .center, mono: true)
    let checks = ["✓ 30-Day Free-Look", "✓ 36m PED & 60m Morat.", "✓ Year-1 SSV & Room Rent"]
    for (i, c) in checks.enumerated() {
        drawText(c, in: CGRect(x: 874, y: 376 - CGFloat(i) * 56, width: 320, height: 40), fontSize: 23, weight: .bold, colorHex: 0xF8FAFC)
    }
    NSGraphicsContext.restoreGraphicsState()

    let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
    try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: outPath))
}

// MARK: - Main

func main() throws {
    let args = CommandLine.arguments
    guard args.count >= 2 else {
        fputs("Usage: swift scripts/fintekpro-practice-studio.swift <pack.json>\n", stderr)
        exit(1)
    }
    let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    let packUrl = URL(fileURLWithPath: args[1], relativeTo: root)
    let pack = try JSONDecoder().decode(PracticePack.self, from: Data(contentsOf: packUrl))
    let audioDir = root.appendingPathComponent(pack.audioOutDir)
    let videoDir = root.appendingPathComponent(pack.videoOutDir)
    let shortsDir = root.appendingPathComponent(pack.shortsOutDir)
    let thumbDir = root.appendingPathComponent(pack.thumbOutDir)
    try FileManager.default.createDirectory(at: videoDir, withIntermediateDirectories: true)
    try FileManager.default.createDirectory(at: shortsDir, withIntermediateDirectories: true)
    try FileManager.default.createDirectory(at: thumbDir, withIntermediateDirectories: true)

    let timings = try JSONDecoder().decode(PracticeTimings.self, from: Data(contentsOf: audioDir.appendingPathComponent("timings.json")))
    let accent = parseHex(pack.accentHex)

    // 1. Thumbnail
    let thumbPath = thumbDir.appendingPathComponent("\(pack.stem).png").path
    try renderThumbnail(pack: pack, accent: accent, outPath: thumbPath)
    print("{\"event\":\"PRACTICE_THUMB_OK\",\"path\":\"\(thumbPath)\"}")

    // 2. Mix 48kHz Audio Track (speech + procedural tick-tock + reveal chimes)
    let sr = 48000
    let totalSamples = Int(ceil(timings.totalDurationSec * Double(sr)))
    var mix = [Float](repeating: 0, count: totalSamples)
    let introS = readWavSamples(audioDir.appendingPathComponent(timings.introWav).path)
    mixSpeechInto(&mix, src: introS.samples, srcRate: introS.sampleRate, dstRate: Double(sr), atSec: timings.introStart)

    for qt in timings.questions {
        let pS = readWavSamples(audioDir.appendingPathComponent(qt.promptWav).path)
        let rS = readWavSamples(audioDir.appendingPathComponent(qt.revealWav).path)
        mixSpeechInto(&mix, src: pS.samples, srcRate: pS.sampleRate, dstRate: Double(sr), atSec: qt.promptStart)
        // Procedural tick-tock during countdown
        let ticks = Int(timings.countdownSec)
        for s in 0..<ticks {
            addTick(&mix, atSec: qt.countdownStart + Double(s), dstRate: Double(sr), freq: s % 2 == 0 ? 1150 : 880, durSec: 0.06, amp: s >= ticks - 3 ? 0.16 : 0.10)
        }
        addRevealChime(&mix, atSec: qt.revealStart - 0.12, dstRate: Double(sr))
        mixSpeechInto(&mix, src: rS.samples, srcRate: rS.sampleRate, dstRate: Double(sr), atSec: qt.revealStart)
    }

    let outroS = readWavSamples(audioDir.appendingPathComponent(timings.outroWav).path)
    mixSpeechInto(&mix, src: outroS.samples, srcRate: outroS.sampleRate, dstRate: Double(sr), atSec: timings.outroStart)

    let tmpDir = URL(fileURLWithPath: "/tmp")
    let masterWav = tmpDir.appendingPathComponent("\(pack.stem)_mix.wav")
    let masterM4a = tmpDir.appendingPathComponent("\(pack.stem)_mix.m4a")
    let masterRawMp4 = tmpDir.appendingPathComponent("\(pack.stem)_raw.mp4")
    let finalMp4 = videoDir.appendingPathComponent("\(pack.stem).mp4")

    try writeStereoWav(mix, sampleRate: sr, to: masterWav)
    try encodeWavToM4a(wavUrl: masterWav, m4aUrl: masterM4a)

    // 3. Render 16:9 Master (30fps)
    let bg16 = makeAmbientBg(width: 1920, height: 1080, accent: accent)
    let t0 = Date()
    try renderVideoFrames(width: 1920, height: 1080, fps: 30, durationSec: timings.totalDurationSec, outUrl: masterRawMp4) { ctx, t in
        draw16x9Frame(ctx: ctx, bg: bg16, pack: pack, timings: timings, t: t, accent: accent)
    }
    try muxVideoAndAudio(videoUrl: masterRawMp4, m4aUrl: masterM4a, finalUrl: finalMp4)
    try? FileManager.default.removeItem(at: masterWav)
    try? FileManager.default.removeItem(at: masterM4a)
    try? FileManager.default.removeItem(at: masterRawMp4)
    let elapsed = Date().timeIntervalSince(t0)
    print(String(format: "{\"event\":\"PRACTICE_MASTER_OK\",\"file\":\"%@\",\"durationSec\":%.1f,\"renderSec\":%.1f}", finalMp4.lastPathComponent, timings.totalDurationSec, elapsed))

    // 4. Auto-Clip 9:16 "1-Mark Challenge" Shorts ($0 extra TTS!)
    let bg9 = makeAmbientBg(width: 1080, height: 1920, accent: accent)
    for qt in timings.questions {
        let q = pack.questions[qt.index]
        guard q.shortClip, let shortStem = q.shortStem else { continue }
        let pS = readWavSamples(audioDir.appendingPathComponent(qt.promptWav).path)
        let rS = readWavSamples(audioDir.appendingPathComponent(qt.revealWav).path)
        let pDur = Double(pS.samples.count) / max(1.0, pS.sampleRate)
        let rDur = Double(rS.samples.count) / max(1.0, rS.sampleRate)
        let shortCountdown = 5.0
        let totalS = pDur + 0.15 + shortCountdown + 0.15 + rDur + 1.0

        var sMix = [Float](repeating: 0, count: Int(ceil(totalS * Double(sr))))
        mixSpeechInto(&sMix, src: pS.samples, srcRate: pS.sampleRate, dstRate: Double(sr), atSec: 0.1)
        for s in 0..<Int(shortCountdown) {
            addTick(&sMix, atSec: pDur + 0.15 + Double(s), dstRate: Double(sr), freq: s % 2 == 0 ? 1150 : 880, durSec: 0.06, amp: 0.14)
        }
        addRevealChime(&sMix, atSec: pDur + 0.15 + shortCountdown + 0.05, dstRate: Double(sr))
        mixSpeechInto(&sMix, src: rS.samples, srcRate: rS.sampleRate, dstRate: Double(sr), atSec: pDur + 0.15 + shortCountdown + 0.15)

        let sWav = tmpDir.appendingPathComponent("\(shortStem).wav")
        let sM4a = tmpDir.appendingPathComponent("\(shortStem).m4a")
        let sRaw = tmpDir.appendingPathComponent("\(shortStem)_raw.mp4")
        let sFinal = shortsDir.appendingPathComponent("\(shortStem).mp4")
        try writeStereoWav(sMix, sampleRate: sr, to: sWav)
        try encodeWavToM4a(wavUrl: sWav, m4aUrl: sM4a)
        try renderVideoFrames(width: 1080, height: 1920, fps: 30, durationSec: totalS, outUrl: sRaw) { ctx, t in
            draw9x16ShortFrame(ctx: ctx, bg: bg9, pack: pack, q: q, promptDur: pDur, countdownSec: shortCountdown, t: t, accent: accent)
        }
        try muxVideoAndAudio(videoUrl: sRaw, m4aUrl: sM4a, finalUrl: sFinal)
        try? FileManager.default.removeItem(at: sWav)
        try? FileManager.default.removeItem(at: sM4a)
        try? FileManager.default.removeItem(at: sRaw)
        print(String(format: "{\"event\":\"PRACTICE_SHORT_OK\",\"file\":\"%@\",\"durationSec\":%.1f}", sFinal.lastPathComponent, totalS))
    }
}

try main()
