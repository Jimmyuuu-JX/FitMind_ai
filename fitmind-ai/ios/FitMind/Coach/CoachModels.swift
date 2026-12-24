import Foundation

/// 发给教练的一个问题。日期范围只在用户点了选项时才带，平时由服务端从话里判断。
struct CoachQuestion: Encodable, Equatable, Sendable {
    var mode = "auto"
    var message: String
    var exerciseId: String?
    var startDate: String?
    var endDate: String?
    var sessionId: String?
    var timezone = TimeZone.current.identifier
}

/// 一次回答的结构化部分（`structured_output`），只取 app 用到的字段。
struct CoachAnswer: Codable, Equatable, Sendable {
    struct Body: Codable, Equatable, Sendable {
        var evidence: Evidence?
        var limitations: [String]?
        var sources: [Source]?
    }
    struct Evidence: Codable, Equatable, Sendable { var workoutIds: [String]? }
    struct Source: Codable, Equatable, Sendable { var title: String? }
    struct Faithfulness: Codable, Equatable, Sendable {
        var status: String?
        var checkedNumbers: Int?
        var unverifiedClaims: [String]?
        var suggestedNumbers: [String]?
    }
    struct Safety: Codable, Equatable, Sendable { var boundary: String? }
    struct Clarification: Codable, Equatable, Sendable { var options: [Option]? }
    struct Option: Codable, Equatable, Hashable, Sendable {
        var exerciseId: String?
        var exerciseName: String?
        var label: String?
        var startDate: String?
        var endDate: String?

        var text: String { exerciseName ?? label ?? "" }
    }

    var answer: Body?
    var faithfulness: Faithfulness?
    var safety: Safety?
    var clarification: Clarification?
}

extension CoachAnswer {
    struct Pill: Equatable {
        enum Tone { case ok, warning, neutral }
        var text: String
        var tone: Tone
        var isExpandable: Bool
    }

    var isMedical: Bool { safety?.boundary == "medical_boundary" }
    var options: [Option] { (clarification?.options ?? []).filter { !$0.text.isEmpty } }
    var workoutIDs: [String] {
        var seen = Set<String>()
        return (answer?.evidence?.workoutIds ?? []).filter { seen.insert($0).inserted }
    }
    var sourceTitles: [String] { (answer?.sources ?? []).compactMap(\.title) }

    /// 回答里的数字对没对上记录。规则见 `docs/UI_SPEC.md` 4.6.2 的「依据行」。
    var pill: Pill? {
        guard let faithfulness, !isMedical else { return nil }
        if faithfulness.status == "flagged" {
            return Pill(text: "有 \(faithfulness.unverifiedClaims?.count ?? 0) 处数字待核", tone: .warning, isExpandable: true)
        }
        let basis = if !workoutIDs.isEmpty {
            "依据 \(workoutIDs.count) 次训练"
        } else if !sourceTitles.isEmpty {
            "参考 \(sourceTitles.count) 篇资料"
        } else {
            ""
        }
        if faithfulness.suggestedNumbers?.isEmpty == false {
            return basis.isEmpty
                ? Pill(text: "数字是教练的建议", tone: .neutral, isExpandable: false)
                : Pill(text: "\(basis) · 含教练建议", tone: .neutral, isExpandable: true)
        }
        if !basis.isEmpty { return Pill(text: "数字已核对 · \(basis)", tone: .ok, isExpandable: true) }
        return (faithfulness.checkedNumbers ?? 0) > 0 ? Pill(text: "数字已核对", tone: .ok, isExpandable: false) : nil
    }
}

/// 流式接口的一条事件。
struct CoachEvent: Decodable, Sendable {
    var type: String
    var state: String?
    var text: String?
    var sessionId: String?
    var output: CoachAnswer?
}

struct CoachHistory: Decodable, Sendable {
    struct Message: Decodable, Sendable {
        var role: String
        var text: String
        var structuredOutput: CoachAnswer?
    }

    var messages: [Message]
}
