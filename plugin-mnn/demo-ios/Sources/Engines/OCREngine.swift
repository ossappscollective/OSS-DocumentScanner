import CoreGraphics
import Foundation

enum EngineKind: String, CaseIterable, Identifiable {
    case mnn
    case vision

    var id: String { rawValue }
}

struct OCRLine {
    let text: String
    let confidence: Float
    // top-left, top-right, bottom-right, bottom-left, in image pixels, origin at the top-left
    let quad: [CGPoint]
    let box: CGRect
}

struct OCRResult {
    let lines: [OCRLine]
    let detMs: Double
    let recMs: Double
    let detectedBoxes: Int
    // degrees clockwise applied to the input to read it upright, always 0 for Vision
    let rotation: Int

    var totalMs: Double { detMs + recMs }
}

// What the benchmark writes next to the lines, nil when the setting does not apply to the engine
struct EngineInfo {
    let engine: EngineKind
    let model: String
    // part of the benchmark file name
    let tag: String
    let fp16: Bool?
    let threads: Int?
    let maxSide: Int?
    let fixRotation: Bool?
}

protocol OCREngine {
    var info: EngineInfo { get }
    // Blocking: call it off the main thread
    func recognize(_ image: CGImage) throws -> OCRResult
}

struct MNNSettings: Equatable {
    var setName = ""
    var detMaxSide = 1920
    // 0: automatic, the performance cores of the phone
    var threads = 0
    var fp16 = false
    var fixRotation = true
    var binThresh = 0.3
    var boxThresh = 0.6
    var unclipRatio = 1.5
    var dropScore = 0.5
}

struct VisionSettings: Equatable {
    var autoDetectLanguage = true
    var languages: [String] = []
}

struct EngineSettings: Equatable {
    var kind = EngineKind.mnn
    var mnn = MNNSettings()
    var vision = VisionSettings()
}

// Keeps the MNN engine (the models stay loaded) while its settings do not change
final class EngineFactory {
    private var cachedMNN: (settings: MNNSettings, engine: MNNEngine)?

    func make(_ settings: EngineSettings) throws -> OCREngine {
        switch settings.kind {
        case .vision:
            return VisionEngine(settings: settings.vision)
        case .mnn:
            if let cachedMNN, cachedMNN.settings == settings.mnn {
                return cachedMNN.engine
            }
            let engine = try MNNEngine(settings: settings.mnn)
            cachedMNN = (settings.mnn, engine)
            return engine
        }
    }
}

enum DemoError: LocalizedError {
    case message(String)

    var errorDescription: String? {
        switch self {
        case .message(let text): return text
        }
    }
}

func nowMs() -> Double {
    Double(DispatchTime.now().uptimeNanoseconds) / 1_000_000
}
