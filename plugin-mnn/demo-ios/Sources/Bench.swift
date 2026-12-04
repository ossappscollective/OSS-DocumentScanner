import Foundation
import CoreGraphics

// Same JSON lines as the host command line (cpp/cli/ocr_cli.cpp), plus engine, model, device, fp16, threads, maxSide, thermalState
// (ProcessInfo.ThermalState: 0 nominal, 1 fair, 2 serious, 3 critical)
enum Bench {
    // The first run of every image is a warm-up and is not counted, unless there is only one
    // With several engines (threads sweep) the runs alternate between them on every image, so that the heating of the phone does
    // not favour the ones measured first. One file per engine, `-t<threads>` in the name.
    static func run(engines: [OCREngine], runs: Int, progress: (String) -> Void) throws -> [URL] {
        let images = Storage.imageFiles(in: Storage.bench)
        guard !images.isEmpty else { throw DemoError.message("no jpg/png in Documents/bench") }
        var outputs = [String](repeating: "", count: engines.count)
        for (index, url) in images.enumerated() {
            progress("\(index + 1)/\(images.count) \(url.lastPathComponent)")
            guard let image = Storage.loadImage(at: url) else { throw DemoError.message("cannot read \(url.lastPathComponent)") }
            var results = [[OCRResult]](repeating: [], count: engines.count)
            for round in 0..<max(1, runs) {
                for offset in 0..<engines.count {
                    let engineIndex = (offset + round) % engines.count
                    results[engineIndex].append(try engines[engineIndex].recognize(image))
                }
            }
            for (engineIndex, engineResults) in results.enumerated() {
                let counted = engineResults.count > 1 ? Array(engineResults.dropFirst()) : engineResults
                let last = engineResults[engineResults.count - 1]
                outputs[engineIndex] += jsonLine(file: url.lastPathComponent, image: image, info: engines[engineIndex].info, detMs: median(counted.map(\.detMs)), recMs: median(counted.map(\.recMs)), last: last) + "\n"
            }
        }

        try FileManager.default.createDirectory(at: Storage.benchResults, withIntermediateDirectories: true)
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyyMMdd-HHmmss"
        let stamp = formatter.string(from: Date())
        return try zip(engines, outputs).map { engine, output in
            let maxSide = engine.info.maxSide.map { "-\($0)" } ?? ""
            let threads = engines.count > 1 ? engine.info.threads.map { "-t\($0)" } ?? "" : ""
            let name = "\(engine.info.engine.rawValue)-\(engine.info.tag)\(maxSide)\(threads)-\(stamp).jsonl"
            let url = Storage.benchResults.appendingPathComponent(name)
            try output.write(to: url, atomically: true, encoding: .utf8)
            return url
        }
    }

    static func jsonLine(file: String, image: CGImage, info: EngineInfo, detMs: Double, recMs: Double, last: OCRResult) -> String {
        let lines = last.lines.map { line -> String in
            let quad = line.quad.map { String(format: "[%.1f,%.1f]", $0.x, $0.y) }.joined(separator: ",")
            let box = line.box
            return "{\"text\":\(quote(line.text)),\"confidence\":\(String(format: "%.3f", line.confidence)),\"box\":{\"x\":\(Int(box.minX)),\"y\":\(Int(box.minY)),\"width\":\(Int(box.width)),\"height\":\(Int(box.height))},\"quad\":[\(quad)]}"
        }.joined(separator: ",")
        let fp16 = info.fp16.map { $0 ? "true" : "false" } ?? "null"
        let threads = info.threads.map(String.init) ?? "null"
        let maxSide = info.maxSide.map(String.init) ?? "null"
        let fixRotation = info.fixRotation.map { $0 ? "true" : "false" } ?? "null"
        return "{\"file\":\(quote(file)),\"imageWidth\":\(image.width),\"imageHeight\":\(image.height),\"detMs\":\(String(format: "%.1f", detMs)),\"recMs\":\(String(format: "%.1f", recMs)),\"detectedBoxes\":\(last.detectedBoxes),\"rotation\":\(last.rotation),\"lines\":[\(lines)],"
            + "\"engine\":\"\(info.engine.rawValue)\",\"model\":\(quote(info.model)),\"device\":\(quote(deviceName())),\"fp16\":\(fp16),\"threads\":\(threads),\"maxSide\":\(maxSide),\"fixRotation\":\(fixRotation),\"thermalState\":\(ProcessInfo.processInfo.thermalState.rawValue)}"
    }

    static func median(_ values: [Double]) -> Double {
        let sorted = values.sorted()
        return sorted.isEmpty ? 0 : sorted[sorted.count / 2]
    }

    static func quote(_ value: String) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .withoutEscapingSlashes
        guard let data = try? encoder.encode(value), let text = String(data: data, encoding: .utf8) else { return "\"\"" }
        return text
    }

    // iPhone17,1 on a device, the simulated model plus "simulator" on the simulator
    static func deviceName() -> String {
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] {
            return "\(simulated) (simulator)"
        }
        var system = utsname()
        uname(&system)
        let machine = withUnsafeBytes(of: &system.machine) { Array($0) }
        return String(decoding: machine.prefix { $0 != 0 }, as: UTF8.self)
    }
}
