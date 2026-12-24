import Foundation

/// 进行中的训练在本机的存档，按用户分开。app 被系统关掉、手机重启后靠它恢复。
struct DraftFile: Sendable {
    var url: URL

    init(userID: String, directory: URL = .applicationSupportDirectory) {
        url = directory.appending(path: "draft-\(userID).json")
    }

    func read() -> SessionDraft? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(SessionDraft.self, from: data)
    }

    func write(_ draft: SessionDraft?) {
        guard let draft else {
            try? FileManager.default.removeItem(at: url)
            return
        }
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        guard let data = try? JSONEncoder().encode(draft) else { return }
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}
