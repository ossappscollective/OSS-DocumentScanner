import CoreGraphics
import Foundation
import UIKit

// Everything lives in the app Documents folder, see the README for the layout
enum Storage {
    static let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    static let models = documents.appendingPathComponent("models")
    static let images = documents.appendingPathComponent("images")
    static let bench = documents.appendingPathComponent("bench")
    static let benchResults = documents.appendingPathComponent("bench-results")

    static let imageExtensions: Set<String> = ["jpg", "jpeg", "png"]

    // Model sets: models/<set>/{det.mnn,rec.mnn,dict.txt}
    static func modelSets() -> [String] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: models.path)) ?? []
        return names.filter { name in
            ["det.mnn", "rec.mnn", "dict.txt"].allSatisfy { FileManager.default.fileExists(atPath: models.appendingPathComponent(name).appendingPathComponent($0).path) }
        }.sorted()
    }

    static func imageFiles(in directory: URL) -> [URL] {
        let urls = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        return urls.filter { imageExtensions.contains($0.pathExtension.lowercased()) }.sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    // An image with the EXIF orientation applied: the pixels are upright and the orientation is `.up`
    static func loadImage(at url: URL) -> CGImage? {
        guard let image = UIImage(contentsOfFile: url.path) else { return nil }
        return upright(image)
    }

    static func upright(_ image: UIImage) -> CGImage? {
        guard let cgImage = image.cgImage else { return nil }
        if image.imageOrientation == .up {
            return cgImage
        }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let size = CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
        return UIGraphicsImageRenderer(size: size, format: format).image { context in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            image.draw(in: CGRect(origin: .zero, size: size))
        }.cgImage
    }
}
