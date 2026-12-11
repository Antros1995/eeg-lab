import Foundation

/// The CSV recordings, in the Documents folder of the app: with UIFileSharingEnabled and
/// LSSupportsOpeningDocumentsInPlace (Info.plist) they are visible in the Files app, under "On My iPhone › EEG Lab".
/// The page writes them one piece at a time (web/js/chords/files.js):
///   create(name, text) → append(name, text) … → close(name); write(name, text); appendTo(name, text, header);
///   list(); reading goes through eeglab://app/recordings/<name> (AppFiles in WebView.swift).
/// The sessions of the "My EEG Lab" tiles are in subfolders: sessioni/<date_time_kind>/... (web/js/eeglab/session.js).
@MainActor
final class Recordings {
    static let folder: URL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    static let location = tr("Files app › On My iPhone › EEG Lab", "app File › Sul mio iPhone › EEG Lab")

    struct Failure: LocalizedError {
        let errorDescription: String?
        init(_ text: String) { errorDescription = text }
    }

    private var open: [String: FileHandle] = [:]

    /// A path inside the folder: simple name ("test.csv") or with subfolders
    /// ("sessioni/2026-01-15_09-30-00_controllo_segnale/info.json"). No "..", "." or hidden files.
    static func path(_ name: String) -> URL? {
        let parts = name.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        guard !parts.isEmpty, parts.count <= 4 else { return nil }
        for part in parts {
            guard !part.isEmpty, !part.hasPrefix("."), !part.contains("\\"), part.count <= 120 else { return nil }
        }
        return parts.reduce(folder) { $0.appendingPathComponent($1) }
    }

    private static func prepare(_ name: String) throws -> URL {
        guard let url = path(name) else { throw Failure(tr("Invalid file name: \(name)", "Nome di file non valido: \(name)")) }
        try FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        return url
    }

    func create(_ name: String, _ text: String) throws {
        let url = try Self.prepare(name)
        try? open.removeValue(forKey: name)?.close()
        try Data(text.utf8).write(to: url, options: .atomic)
        let file = try FileHandle(forWritingTo: url)
        try file.seekToEnd()
        open[name] = file
    }

    /// Writes the whole file at once (info.json, results, report).
    func write(_ name: String, _ text: String) throws {
        let url = try Self.prepare(name)
        try Data(text.utf8).write(to: url, options: .atomic)
    }

    /// Adds at the end of a file that is not open (index of the sessions); if it is not there it creates it with the header.
    func appendTo(_ name: String, _ text: String, header: String) throws {
        let url = try Self.prepare(name)
        if !FileManager.default.fileExists(atPath: url.path) {
            try Data(header.utf8).write(to: url, options: .atomic)
        }
        let file = try FileHandle(forWritingTo: url)
        defer { try? file.close() }
        try file.seekToEnd()
        try file.write(contentsOf: Data(text.utf8))
    }

    func append(_ name: String, _ text: String) throws {
        guard let file = open[name] else { throw Failure(tr("The file \(name) is not open", "Il file \(name) non è aperto")) }
        try file.write(contentsOf: Data(text.utf8))
    }

    func close(_ name: String) throws -> String {
        if let file = open.removeValue(forKey: name) {
            try file.synchronize()
            try file.close()
        }
        return Self.location
    }

    /// Closes everything (the page reloads or changes).
    func closeAll() {
        for file in open.values { try? file.close() }
        open.removeAll()
    }

    /// The CSV recordings, most recent first: [{name, bytes, date}].
    func list() throws -> [[String: Any]] {
        let keys: [URLResourceKey] = [.fileSizeKey, .contentModificationDateKey, .isRegularFileKey]
        let entries = try FileManager.default.contentsOfDirectory(
            at: Self.folder, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles]
        )
        let format = ISO8601DateFormatter()
        return entries
            .filter { $0.pathExtension.lowercased() == "csv" }
            .compactMap { url -> (Date, [String: Any])? in
                guard let v = try? url.resourceValues(forKeys: Set(keys)), v.isRegularFile == true else { return nil }
                let date = v.contentModificationDate ?? .distantPast
                return (date, ["name": url.lastPathComponent, "bytes": v.fileSize ?? 0, "date": format.string(from: date)])
            }
            .sorted { $0.0 > $1.0 }
            .map { $0.1 }
    }
}
