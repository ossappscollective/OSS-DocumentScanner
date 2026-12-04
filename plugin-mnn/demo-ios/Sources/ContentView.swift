import PhotosUI
import SwiftUI

struct ContentView: View {
    @StateObject private var model = DemoModel()
    @State private var pickedPhoto: PhotosPickerItem?
    @State private var isImportingFile = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Picker("Engine", selection: $model.settings.kind) {
                        ForEach(EngineKind.allCases) { Text($0 == .mnn ? "MNN PP-OCR" : "Apple Vision").tag($0) }
                    }
                    .pickerStyle(.segmented)
                    if model.settings.kind == .mnn {
                        mnnOptions
                    } else {
                        visionOptions
                    }
                    imageButtons
                    HStack {
                        Button("Run") { model.run() }
                            .buttonStyle(.borderedProminent)
                            .disabled(model.image == nil || model.isBusy)
                        Button("Benchmark") { model.runBench() }
                            .buttonStyle(.bordered)
                            .disabled(model.isBusy)
                        Stepper("\(model.benchRuns) runs", value: $model.benchRuns, in: 1...20)
                        if model.isBusy { ProgressView() }
                    }
                    Text(model.status).font(.footnote.monospaced())
                    if let image = model.image {
                        Image(decorative: image, scale: 1)
                            .resizable()
                            .aspectRatio(contentMode: .fit)
                            .overlay {
                                if let result = model.result {
                                    OverlayView(imageSize: CGSize(width: image.width, height: image.height), lines: result.lines)
                                }
                            }
                    }
                    if let result = model.result {
                        ForEach(result.lines.indices, id: \.self) { index in
                            HStack(alignment: .firstTextBaseline) {
                                Text(String(format: "%.2f", result.lines[index].confidence)).font(.caption.monospaced()).foregroundColor(.secondary)
                                Text(result.lines[index].text)
                            }
                        }
                    }
                }
                .padding()
            }
            .navigationTitle("MNN OCR demo")
            .navigationBarTitleDisplayMode(.inline)
        }
        .task { await model.start() }
        .onChange(of: pickedPhoto) { item in
            Task {
                if let data = try? await item?.loadTransferable(type: Data.self) {
                    model.load(data: data, name: "photo")
                }
            }
        }
        .fileImporter(isPresented: $isImportingFile, allowedContentTypes: [.image]) { selection in
            if case .success(let url) = selection {
                model.load(url: url)
            }
        }
    }

    private var mnnOptions: some View {
        VStack(alignment: .leading) {
            if model.modelSets.isEmpty {
                Text("No model set in Documents/models/<set>/{det.mnn,rec.mnn,dict.txt}").font(.footnote).foregroundColor(.red)
            } else {
                Picker("Model set", selection: $model.settings.mnn.setName) {
                    ForEach(model.modelSets, id: \.self) { Text($0).tag($0) }
                }
            }
            Picker("Det max side", selection: $model.settings.mnn.detMaxSide) {
                ForEach([960, 1280, 1600, 1920, 2560], id: \.self) { Text("\($0)").tag($0) }
            }
            .pickerStyle(.segmented)
            Stepper("Threads \(model.settings.mnn.threads == 0 ? "auto" : String(model.settings.mnn.threads))", value: $model.settings.mnn.threads, in: 0...8)
            Toggle("fp16", isOn: $model.settings.mnn.fp16)
            Toggle("Fix rotation", isOn: $model.settings.mnn.fixRotation)
            TextField("Benchmark max sides, e.g. 960,1920,2560 (empty = selected)", text: $model.benchMaxSidesText)
                .textFieldStyle(.roundedBorder)
                .keyboardType(.numbersAndPunctuation)
            DisclosureGroup("Thresholds") {
                slider("Bin", value: $model.settings.mnn.binThresh, range: 0.1...0.9)
                slider("Box", value: $model.settings.mnn.boxThresh, range: 0.1...0.95)
                slider("Unclip", value: $model.settings.mnn.unclipRatio, range: 1...3)
                slider("Drop score", value: $model.settings.mnn.dropScore, range: 0...0.95)
            }
        }
    }

    private var visionOptions: some View {
        VStack(alignment: .leading) {
            Toggle("Automatic language detection", isOn: $model.settings.vision.autoDetectLanguage)
            TextField("recognitionLanguages, e.g. en-US, fr-FR (empty = default)", text: $model.languagesText)
                .textFieldStyle(.roundedBorder)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
            DisclosureGroup("Supported languages (revision \(model.visionRevision), \(model.visionLanguages.count))") {
                Text(model.visionLanguages.joined(separator: ", ")).font(.footnote.monospaced())
            }
        }
    }

    private var imageButtons: some View {
        HStack {
            PhotosPicker(selection: $pickedPhoto, matching: .images) { Label("Photos", systemImage: "photo") }
            Button { isImportingFile = true } label: { Label("Files", systemImage: "folder") }
            Menu {
                ForEach(model.documentImages, id: \.self) { url in
                    Button(url.deletingLastPathComponent().lastPathComponent + "/" + url.lastPathComponent) { model.load(url: url) }
                }
                Button("Reload", action: model.reloadFiles)
            } label: { Label("Documents", systemImage: "doc") }
        }
        .buttonStyle(.bordered)
    }

    private func slider(_ title: String, value: Binding<Double>, range: ClosedRange<Double>) -> some View {
        HStack {
            Text(title).frame(width: 90, alignment: .leading)
            Slider(value: value, in: range)
            Text(String(format: "%.2f", value.wrappedValue)).font(.caption.monospaced())
        }
    }
}
