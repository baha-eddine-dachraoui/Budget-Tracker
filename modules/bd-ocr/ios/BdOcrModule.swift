import ExpoModulesCore
import Foundation
import ImageIO
import UIKit
import Vision

public final class BdOcrModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BdOcr")

    AsyncFunction("getHealthStatus") { () -> [String: Any] in
      let supported = (try? VNRecognizeTextRequest().supportedRecognitionLanguages()) ?? []
      let hasArabic = supported.contains { $0.lowercased().hasPrefix("ar") }
      return [
        "ready": true,
        "arabicSupported": hasArabic,
      ]
    }

    AsyncFunction("recognizeReceipt") { (imageUri: String) -> [String: Any] in
      let startTime = CFAbsoluteTimeGetCurrent()
      let url = Self.resolveFileURL(imageUri)
      guard let image = UIImage(contentsOfFile: url.path) else {
        throw NSError(
          domain: "BdOcr",
          code: 1001,
          userInfo: [NSLocalizedDescriptionKey: "Unable to load receipt image at \(imageUri)"]
        )
      }

      let upright = Self.normalizeOrientation(image)
      guard let cgImage = upright.cgImage else {
        throw NSError(
          domain: "BdOcr",
          code: 1002,
          userInfo: [NSLocalizedDescriptionKey: "Unable to create CGImage from receipt"]
        )
      }

      var recognizedBlocks: [[String: Any]] = []
      let request = VNRecognizeTextRequest { req, _ in
        guard let observations = req.results as? [VNRecognizedTextObservation] else { return }
        for obs in observations {
          guard let candidate = obs.topCandidates(1).first else { continue }
          let rect = obs.boundingBox
          // Flip Apple Vision bottom-left origin to top-left [0..1]
          let topLeftY = max(0.0, min(1.0, 1.0 - rect.origin.y - rect.height))
          recognizedBlocks.append([
            "text": candidate.string,
            "bbox": [
              "x": Double(rect.origin.x),
              "y": Double(topLeftY),
              "width": Double(rect.width),
              "height": Double(rect.height),
            ],
            "confidence": Double(candidate.confidence),
            "source": "apple_vision",
          ])
        }
      }
      request.recognitionLevel = .accurate
      request.recognitionLanguages = ["fr-FR", "ar-SA", "en-US"]
      request.usesLanguageCorrection = true

      let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])
      try handler.perform([request])

      let durationMs = Int((CFAbsoluteTimeGetCurrent() - startTime) * 1000.0)
      return [
        "blocks": recognizedBlocks,
        "engine": "apple_vision",
        "durationMs": durationMs,
      ]
    }
  }

  private static func resolveFileURL(_ rawPath: String) -> URL {
    if rawPath.hasPrefix("file://"), let url = URL(string: rawPath) {
      return url
    }
    return URL(fileURLWithPath: rawPath)
  }

  private static func normalizeOrientation(_ image: UIImage) -> UIImage {
    if image.imageOrientation == .up {
      return image
    }
    let renderer = UIGraphicsImageRenderer(size: image.size)
    return renderer.image { _ in
      image.draw(in: CGRect(origin: .zero, size: image.size))
    }
  }
}
