import CoreGraphics
import Foundation
import Vision

final class VisionEngine: OCREngine {
    let info: EngineInfo
    private let settings: VisionSettings

    init(settings: VisionSettings) {
        self.settings = settings
        let revision = VNRecognizeTextRequest().revision
        let tag = settings.languages.isEmpty ? (settings.autoDetectLanguage ? "auto" : "default") : settings.languages.joined(separator: "+")
        info = EngineInfo(engine: .vision, model: "VNRecognizeTextRequest rev\(revision) accurate", tag: tag, fp16: nil, threads: nil, maxSide: nil, fixRotation: nil)
    }

    // The languages of the revision the app really uses on this iOS
    static func supportedLanguages() -> (revision: Int, languages: [String]) {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        let languages = (try? request.supportedRecognitionLanguages()) ?? []
        return (request.revision, languages)
    }

    func recognize(_ image: CGImage) throws -> OCRResult {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        request.automaticallyDetectsLanguage = settings.autoDetectLanguage
        if !settings.languages.isEmpty {
            request.recognitionLanguages = settings.languages
        }
        let start = nowMs()
        try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
        let width = CGFloat(image.width)
        let height = CGFloat(image.height)
        // Vision is normalised with the origin at the bottom-left
        func point(_ corner: CGPoint) -> CGPoint {
            CGPoint(x: corner.x * width, y: (1 - corner.y) * height)
        }
        var lines: [OCRLine] = []
        for observation in request.results ?? [] {
            guard let candidate = observation.topCandidates(1).first else { continue }
            let quad = [point(observation.topLeft), point(observation.topRight), point(observation.bottomRight), point(observation.bottomLeft)]
            let minX = quad.map(\.x).min() ?? 0
            let maxX = quad.map(\.x).max() ?? 0
            let minY = quad.map(\.y).min() ?? 0
            let maxY = quad.map(\.y).max() ?? 0
            let box = CGRect(x: floor(minX), y: floor(minY), width: ceil(maxX) - floor(minX), height: ceil(maxY) - floor(minY))
            lines.append(OCRLine(text: candidate.string, confidence: candidate.confidence, quad: quad, box: box))
        }
        let elapsed = nowMs() - start
        return OCRResult(lines: lines, detMs: 0, recMs: elapsed, detectedBoxes: lines.count, rotation: 0)
    }
}
