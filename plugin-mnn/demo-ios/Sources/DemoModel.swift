import CoreGraphics
import Foundation
import SwiftUI

@MainActor
final class DemoModel: ObservableObject {
    @Published var settings = EngineSettings()
    @Published var languagesText = ""
    @Published var modelSets: [String] = []
    @Published var documentImages: [URL] = []
    @Published var image: CGImage?
    @Published var imageName = ""
    @Published var result: OCRResult?
    @Published var status = ""
    @Published var isBusy = false
    @Published var benchRuns = 3
    // MNN only: one benchmark file per value, empty = the selected max side
    @Published var benchMaxSidesText = ""
    // MNN only, launch argument -benchThreads: compares thread counts (0 = auto) with the runs interleaved, one file per value
    var benchThreadsText = ""
    @Published var visionRevision = 0
    @Published var visionLanguages: [String] = []

    private let factory = EngineFactory()

    func start() async {
        // a benchmark started from the command line stops when the screen locks
        UIApplication.shared.isIdleTimerDisabled = true
        reloadFiles()
        let vision = VisionEngine.supportedLanguages()
        visionRevision = vision.revision
        visionLanguages = vision.languages
        log("iOS \(UIDevice.current.systemVersion), vision revision \(vision.revision), \(vision.languages.count) languages: \(vision.languages.joined(separator: ", "))")
        applyLaunchArguments()
    }

    func reloadFiles() {
        modelSets = Storage.modelSets()
        if !modelSets.contains(settings.mnn.setName) {
            settings.mnn.setName = modelSets.first ?? ""
        }
        documentImages = Storage.imageFiles(in: Storage.images) + Storage.imageFiles(in: Storage.bench)
    }

    func load(url: URL) {
        let isScoped = url.startAccessingSecurityScopedResource()
        defer { if isScoped { url.stopAccessingSecurityScopedResource() } }
        guard let loaded = Storage.loadImage(at: url) else {
            status = "cannot read \(url.lastPathComponent)"
            return
        }
        setImage(loaded, name: url.lastPathComponent)
    }

    func load(data: Data, name: String) {
        guard let source = UIImage(data: data), let loaded = Storage.upright(source) else {
            status = "cannot decode the picked image"
            return
        }
        setImage(loaded, name: name)
    }

    private func setImage(_ loaded: CGImage, name: String) {
        image = loaded
        imageName = name
        result = nil
        status = "\(loaded.width) x \(loaded.height)"
    }

    private var currentSettings: EngineSettings {
        var current = settings
        current.vision.languages = languagesText.split(whereSeparator: { $0 == "," || $0 == " " }).map(String.init)
        return current
    }

    func run() {
        guard let image, !isBusy else { return }
        let current = currentSettings
        isBusy = true
        status = "running"
        let factory = factory
        let name = imageName
        Task.detached {
            do {
                let engine = try factory.make(current)
                let result = try engine.recognize(image)
                let line = Bench.jsonLine(file: name, image: image, info: engine.info, detMs: result.detMs, recMs: result.recMs, last: result)
                await self.finishRun(result, line: line)
            } catch {
                await self.fail(error)
            }
        }
    }

    func runBench() {
        guard !isBusy else { return }
        let current = currentSettings
        let runs = benchRuns
        let maxSides = current.kind == .mnn ? benchMaxSidesText.split(whereSeparator: { $0 == "," || $0 == " " }).compactMap { Int($0) } : []
        let threadCounts = current.kind == .mnn ? benchThreadsText.split(whereSeparator: { $0 == "," || $0 == " " }).compactMap { Int($0) } : []
        isBusy = true
        status = "benchmark"
        let factory = factory
        Task.detached {
            do {
                var urls: [URL] = []
                if !threadCounts.isEmpty {
                    let engines = try threadCounts.map { threads -> OCREngine in
                        var sweep = current
                        sweep.mnn.threads = threads
                        return try factory.make(sweep)
                    }
                    urls = try Bench.run(engines: engines, runs: runs) { message in
                        Task { @MainActor in self.status = "benchmark threads \(message)" }
                    }
                }
                for maxSide in threadCounts.isEmpty ? (maxSides.isEmpty ? [current.mnn.detMaxSide] : maxSides) : [] {
                    var sweep = current
                    sweep.mnn.detMaxSide = maxSide
                    let engine = try factory.make(sweep)
                    urls += try Bench.run(engines: [engine], runs: runs) { message in
                        Task { @MainActor in self.status = "benchmark \(current.kind == .mnn ? "\(maxSide) " : "")\(message)" }
                    }
                }
                await self.finishBench(urls)
            } catch {
                await self.fail(error)
            }
        }
    }

    private func finishRun(_ finished: OCRResult, line: String) {
        result = finished
        isBusy = false
        status = String(format: "det %.0f ms, rec %.0f ms, total %.0f ms, %d boxes, %d lines, rotation %d", finished.detMs, finished.recMs, finished.totalMs, finished.detectedBoxes, finished.lines.count, finished.rotation)
        log(line)
        exitIfRequested(code: 0)
    }

    private func finishBench(_ urls: [URL]) {
        isBusy = false
        status = "benchmark done: \(urls.map(\.lastPathComponent).joined(separator: ", "))"
        log("bench done \(urls.map(\.path).joined(separator: " "))")
        exitIfRequested(code: 0)
    }

    private func fail(_ error: Error) {
        isBusy = false
        status = "error: \(error.localizedDescription)"
        log(status)
        exitIfRequested(code: 1)
    }

    // With -exitWhenDone YES the process ends after the work, so that `devicectl device process launch --console` returns
    private func exitIfRequested(code: Int32) {
        if UserDefaults.standard.bool(forKey: "exitWhenDone") {
            exit(code)
        }
    }

    // -engine mnn|vision  -set <model set>  -maxSide N  -maxSides N,N,...  -threads N (0 = auto)  -fp16 YES  -fixRotation NO  -image <file in Documents/images or bench>
    // -run YES  or  -bench YES [-benchRuns N] [-benchThreads 1,2,4,0]  [-exitWhenDone YES]
    private func applyLaunchArguments() {
        let defaults = UserDefaults.standard
        if let value = defaults.string(forKey: "engine"), let kind = EngineKind(rawValue: value) {
            settings.kind = kind
        }
        if let value = defaults.string(forKey: "set") {
            settings.mnn.setName = value
        }
        if defaults.integer(forKey: "maxSide") > 0 {
            settings.mnn.detMaxSide = defaults.integer(forKey: "maxSide")
        }
        if defaults.object(forKey: "threads") != nil {
            settings.mnn.threads = max(0, defaults.integer(forKey: "threads"))
        }
        settings.mnn.fp16 = defaults.bool(forKey: "fp16")
        if let value = defaults.string(forKey: "fixRotation") {
            settings.mnn.fixRotation = ["YES", "true", "1"].contains(value)
        }
        if let value = defaults.string(forKey: "maxSides") {
            benchMaxSidesText = value
        }
        if let value = defaults.string(forKey: "benchThreads") {
            benchThreadsText = value
        }
        if let value = defaults.string(forKey: "languages") {
            languagesText = value
        }
        if let value = defaults.string(forKey: "autoDetect") {
            settings.vision.autoDetectLanguage = ["YES", "true", "1"].contains(value)
        }
        if defaults.integer(forKey: "benchRuns") > 0 {
            benchRuns = defaults.integer(forKey: "benchRuns")
        }
        if let name = defaults.string(forKey: "image"), let url = documentImages.first(where: { $0.lastPathComponent == name }) {
            load(url: url)
        }
        if defaults.bool(forKey: "run") {
            run()
        } else if defaults.bool(forKey: "bench") {
            runBench()
        } else {
            exitIfRequested(code: 0)
        }
    }
}

func log(_ message: String) {
    fputs(message + "\n", stderr)
}
