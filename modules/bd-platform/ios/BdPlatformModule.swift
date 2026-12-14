import AVFoundation
import CommonCrypto
import CryptoKit
import ExpoModulesCore
import Foundation
import React
import Security

private final class TactileSoundSynthesizer {
  static let shared = TactileSoundSynthesizer()

  private let queue = DispatchQueue(label: "com.siccalabs.bdtracker.sound", qos: .userInteractive)
  private let engine = AVAudioEngine()
  private let player = AVAudioPlayerNode()
  private let format: AVAudioFormat
  private var buffers: [String: AVAudioPCMBuffer] = [:]
  private var started = false

  private init() {
    format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)!
    engine.attach(player)
    engine.connect(player, to: engine.mainMixerNode, format: format)
    engine.mainMixerNode.outputVolume = 0.28
    prebuildBuffers()
  }

  private func prebuildBuffers() {
    // Crisp tactile click (20ms damped sine sweep)
    buffers["tap"] = synthesize(notes: [(920, 520, 0.0, 0.022, 0.28)])
    // Subtle selection tick (18ms soft pop)
    buffers["select"] = synthesize(notes: [(760, 880, 0.0, 0.018, 0.22)])
    // Rewarding two-note harmonic marimba chime (C6 -> G6)
    buffers["confirm"] = synthesize(notes: [
      (1046.5, 1046.5, 0.0, 0.095, 0.34),
      (1567.98, 1567.98, 0.055, 0.145, 0.30),
    ])
    // Ascending fintech transfer chime (E5 -> B5)
    buffers["transfer"] = synthesize(notes: [
      (659.25, 659.25, 0.0, 0.085, 0.30),
      (987.77, 987.77, 0.050, 0.135, 0.32),
    ])
    // Soft descending undo/delete pluck (G4 -> D4)
    buffers["undo"] = synthesize(notes: [
      (392.0, 392.0, 0.0, 0.060, 0.26),
      (293.66, 293.66, 0.045, 0.095, 0.24),
    ])
    // Gentle low warning/error double tap
    buffers["warning"] = synthesize(notes: [
      (310.0, 260.0, 0.0, 0.065, 0.28),
      (250.0, 210.0, 0.085, 0.085, 0.26),
    ])
    buffers["error"] = buffers["warning"]
    // Signature 3-act Chaos-to-Clarity opening soundscape (~2.45s):
    // Act I (0.00s): warm obsidian swell (D4 -> A4)
    // Act II (1.12s): magnetic alignment chord (D5 -> F#5)
    // Act III (1.92s): crystalline clarity shimmer (A5 + D6)
    buffers["intro"] = synthesize(notes: [
      (293.66, 293.66, 0.00, 0.78, 0.24),
      (440.00, 440.00, 0.24, 0.70, 0.22),
      (587.33, 587.33, 1.12, 0.62, 0.30),
      (739.99, 739.99, 1.24, 0.68, 0.30),
      (880.00, 880.00, 1.92, 0.76, 0.28),
      (1174.66, 1174.66, 2.04, 0.80, 0.20),
    ])
  }

  private func synthesize(
    notes: [(startHz: Double, endHz: Double, delaySec: Double, durSec: Double, gain: Double)]
  ) -> AVAudioPCMBuffer? {
    let sr = format.sampleRate
    let totalSec = notes.map { $0.delaySec + $0.durSec }.max() ?? 0.05
    let totalFrames = AVAudioFrameCount(ceil(totalSec * sr))
    guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: totalFrames),
          let data = buffer.floatChannelData?[0] else {
      return nil
    }
    buffer.frameLength = totalFrames
    for i in 0..<Int(totalFrames) {
      data[i] = 0
    }

    for note in notes {
      let startIdx = Int(note.delaySec * sr)
      let count = Int(note.durSec * sr)
      var phase = 0.0
      for i in 0..<count {
        let idx = startIdx + i
        if idx >= Int(totalFrames) { break }
        let t = Double(i) / Double(max(count, 1))
        let freq = note.startHz + (note.endHz - note.startHz) * t
        phase += 2.0 * Double.pi * freq / sr
        let attack = min(1.0, Double(i) / (0.004 * sr))
        let decay = exp(-5.2 * t)
        // Fundamental + gentle 2nd harmonic warmth
        let sample = (sin(phase) * 0.82 + sin(phase * 2.0) * 0.18) * attack * decay * note.gain
        data[idx] += Float(sample)
      }
    }
    return buffer
  }

  func play(_ effect: String) {
    queue.async { [weak self] in
      guard let self = self, let buf = self.buffers[effect] else { return }
      do {
        if !self.started {
          let session = AVAudioSession.sharedInstance()
          try session.setCategory(.ambient, mode: .default, options: [.mixWithOthers])
          try session.setActive(true, options: [])
          try self.engine.start()
          self.started = true
        } else if !self.engine.isRunning {
          try self.engine.start()
        }
        if !self.player.isPlaying {
          self.player.play()
        }
        self.player.scheduleBuffer(buf, at: nil, options: .interrupts, completionHandler: nil)
      } catch {
        // Non-fatal: audio session may be unavailable in background/simulator
      }
    }
  }
}

public final class BdPlatformModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BdPlatform")

    AsyncFunction("sha256File") { (filePath: String) -> String in
      let url = Self.resolveFileURL(filePath)
      let handle = try FileHandle(forReadingFrom: url)
      defer { try? handle.close() }

      var hasher = SHA256()
      let chunkSize = 65_536
      while autoreleasepool(invoking: {
        let data = try? handle.read(upToCount: chunkSize)
        guard let chunk = data, !chunk.isEmpty else {
          return false
        }
        hasher.update(data: chunk)
        return true
      }) {}

      let digest = hasher.finalize()
      return digest.map { String(format: "%02x", $0) }.joined()
    }

    AsyncFunction("excludeFromCloudBackup") { (path: String) in
      var url = Self.resolveFileURL(path)
      var resourceValues = URLResourceValues()
      resourceValues.isExcludedFromBackup = true
      try url.setResourceValues(resourceValues)

      try FileManager.default.setAttributes(
        [.protectionKey: FileProtectionType.completeUnlessOpen],
        ofItemAtPath: url.path
      )
    }

    AsyncFunction("canScheduleExactAlarms") { () -> Bool in
      return true
    }

    AsyncFunction("reloadApp") { () in
      DispatchQueue.main.async {
        RCTTriggerReloadCommandListeners("BD Tracker RTL/language reload")
      }
    }

    Function("playSound") { (effect: String) in
      TactileSoundSynthesizer.shared.play(effect)
    }

    AsyncFunction("setSecureItem") { (key: String, value: String) in
      let service = "com.siccalabs.bdtracker.secrets"
      let data = Data(value.utf8)
      let baseQuery: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: key,
      ]
      SecItemDelete(baseQuery as CFDictionary)
      var addQuery = baseQuery
      addQuery[kSecValueData as String] = data
      addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
      let status = SecItemAdd(addQuery as CFDictionary, nil)
      if status != errSecSuccess {
        throw NSError(
          domain: "BdPlatformKeychain",
          code: Int(status),
          userInfo: [NSLocalizedDescriptionKey: "Keychain save failed (OSStatus \(status))"]
        )
      }
    }

    AsyncFunction("getSecureItem") { (key: String) -> String? in
      let service = "com.siccalabs.bdtracker.secrets"
      let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: key,
        kSecReturnData as String: true,
        kSecMatchLimit as String: kSecMatchLimitOne,
      ]
      var item: CFTypeRef?
      let status = SecItemCopyMatching(query as CFDictionary, &item)
      if status == errSecItemNotFound {
        return nil
      }
      if status != errSecSuccess {
        throw NSError(
          domain: "BdPlatformKeychain",
          code: Int(status),
          userInfo: [NSLocalizedDescriptionKey: "Keychain read failed (OSStatus \(status))"]
        )
      }
      guard let data = item as? Data, let str = String(data: data, encoding: .utf8) else {
        return nil
      }
      return str
    }

    AsyncFunction("deleteSecureItem") { (key: String) in
      let service = "com.siccalabs.bdtracker.secrets"
      let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: key,
      ]
      SecItemDelete(query as CFDictionary)
    }

    AsyncFunction("pbkdf2Sha256") { (secret: String, saltHex: String, iterations: Int) -> String in
      let passwordData = Data(secret.utf8)
      let saltData = Data(saltHex.utf8)
      let derivedLen = 32
      var derived = Data(repeating: 0, count: derivedLen)
      let rounds = UInt32(max(10_000, min(500_000, iterations)))

      let status = derived.withUnsafeMutableBytes { derivedPtr in
        saltData.withUnsafeBytes { saltPtr in
          passwordData.withUnsafeBytes { passPtr in
            CCKeyDerivationPBKDF(
              CCPBKDFAlgorithm(kCCPBKDF2),
              passPtr.baseAddress?.assumingMemoryBound(to: Int8.self),
              passwordData.count,
              saltPtr.baseAddress?.assumingMemoryBound(to: UInt8.self),
              saltData.count,
              CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
              rounds,
              derivedPtr.baseAddress?.assumingMemoryBound(to: UInt8.self),
              derivedLen
            )
          }
        }
      }
      guard status == kCCSuccess else {
        throw NSError(
          domain: "BdPlatformCrypto",
          code: Int(status),
          userInfo: [NSLocalizedDescriptionKey: "PBKDF2 derivation failed"]
        )
      }
      return derived.map { String(format: "%02x", $0) }.joined()
    }

    AsyncFunction("hmacSha256") { (key: String, message: String) -> String in
      let symKey = SymmetricKey(data: Data(key.utf8))
      let mac = HMAC<SHA256>.authenticationCode(for: Data(message.utf8), using: symKey)
      return mac.map { String(format: "%02x", $0) }.joined()
    }
  }

  private static func resolveFileURL(_ rawPath: String) -> URL {
    if rawPath.hasPrefix("file://"), let url = URL(string: rawPath) {
      return url
    }
    return URL(fileURLWithPath: rawPath)
  }
}
