import AVFoundation
import CoreMedia
import Foundation
import Speech

struct Segment: Codable {
    let start: Double
    let end: Double
    let text: String
    let alternatives: [String]
}

enum TranscriptionError: Error, CustomStringConvertible {
    case usage
    case unsupportedLocale(String)
    case installationUnavailable(String)

    var description: String {
        switch self {
        case .usage:
            return "Usage: apple_transcribe INPUT_AUDIO OUTPUT_JSON [LOCALE]"
        case .unsupportedLocale(let locale):
            return "Apple Speech does not support a locale equivalent to \(locale)"
        case .installationUnavailable(let locale):
            return "Apple Speech could not create a model installation request for \(locale)"
        }
    }
}

@main
struct AppleTranscribe {
    static func main() async throws {
        guard CommandLine.arguments.count == 3 || CommandLine.arguments.count == 4 else {
            throw TranscriptionError.usage
        }

        let inputURL = URL(fileURLWithPath: CommandLine.arguments[1])
        let outputURL = URL(fileURLWithPath: CommandLine.arguments[2])
        let requestedIdentifier = CommandLine.arguments.count == 4 ? CommandLine.arguments[3] : "es-MX"
        let requestedLocale = Locale(identifier: requestedIdentifier)
        guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: requestedLocale) else {
            throw TranscriptionError.unsupportedLocale(requestedIdentifier)
        }

        let transcriber = SpeechTranscriber(locale: locale, preset: .timeIndexedTranscriptionWithAlternatives)
        let initialStatus = await AssetInventory.status(forModules: [transcriber])
        fputs("Apple model status: \(initialStatus)\n", stderr)
        if initialStatus != .installed {
            guard let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) else {
                throw TranscriptionError.installationUnavailable(requestedIdentifier)
            }
            fputs("Downloading and installing Apple model for \(requestedIdentifier)...\n", stderr)
            try await request.downloadAndInstall()
        }

        let audioFile = try AVAudioFile(forReading: inputURL)
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        let resultTask = Task<[Segment], Error> {
            var segments: [Segment] = []
            for try await result in transcriber.results {
                guard result.isFinal else { continue }
                let text = String(result.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)
                guard !text.isEmpty else { continue }
                let start = CMTimeGetSeconds(result.range.start)
                let end = CMTimeGetSeconds(CMTimeRangeGetEnd(result.range))
                segments.append(Segment(
                    start: start.isFinite ? start : 0,
                    end: end.isFinite ? end : 0,
                    text: text,
                    alternatives: result.alternatives.map { String($0.characters) }
                ))
            }
            return segments
        }

        let lastTime = try await analyzer.analyzeSequence(from: audioFile)
        if let lastTime {
            try await analyzer.finalizeAndFinish(through: lastTime)
        } else {
            try await analyzer.finalizeAndFinishThroughEndOfInput()
        }
        let segments = try await resultTask.value
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        try encoder.encode(segments).write(to: outputURL, options: .atomic)
        fputs("Apple segments written: \(segments.count)\n", stderr)
    }
}
