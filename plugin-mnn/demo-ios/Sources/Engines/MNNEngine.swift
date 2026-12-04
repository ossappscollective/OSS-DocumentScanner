import CoreGraphics
import Foundation

final class MNNEngine: OCREngine {
    let info: EngineInfo
    private let bridge: MNNOcrBridge

    init(settings: MNNSettings) throws {
        let directory = Storage.models.appendingPathComponent(settings.setName)
        let options = MNNOcrOptions()
        options.detMaxSide = settings.detMaxSide
        options.threads = settings.threads
        options.fp16 = settings.fp16
        options.fixRotation = settings.fixRotation
        options.binThresh = Float(settings.binThresh)
        options.boxThresh = Float(settings.boxThresh)
        options.unclipRatio = Float(settings.unclipRatio)
        options.dropScore = Float(settings.dropScore)
        bridge = try MNNOcrBridge(
            detPath: directory.appendingPathComponent("det.mnn").path,
            recPath: directory.appendingPathComponent("rec.mnn").path,
            dictPath: directory.appendingPathComponent("dict.txt").path,
            options: options)
        info = EngineInfo(engine: .mnn, model: settings.setName, tag: settings.setName, fp16: settings.fp16, threads: settings.threads, maxSide: settings.detMaxSide, fixRotation: settings.fixRotation)
    }

    func recognize(_ image: CGImage) throws -> OCRResult {
        let width = image.width
        let height = image.height
        let bytesPerRow = width * 4
        var pixels = [UInt8](repeating: 0, count: bytesPerRow * height)
        let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
            guard let context = CGContext(
                data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: bytesPerRow,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)
            else { return false }
            context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
            context.fill(CGRect(x: 0, y: 0, width: width, height: height))
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        guard drawn else { throw DemoError.message("cannot create the RGB buffer") }

        let result = try pixels.withUnsafeBufferPointer { buffer -> MNNOcrResult in
            guard let base = buffer.baseAddress else { throw DemoError.message("empty RGB buffer") }
            return try bridge.recognizeRGBA(base, width: width, height: height, bytesPerRow: bytesPerRow)
        }
        let lines = result.lines.map { line in
            OCRLine(text: line.text, confidence: line.confidence, quad: line.quad.map { $0.cgPointValue }, box: line.box)
        }
        return OCRResult(lines: lines, detMs: result.detMs, recMs: result.recMs, detectedBoxes: result.detectedBoxes, rotation: result.rotation)
    }
}
