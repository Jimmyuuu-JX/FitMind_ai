import Foundation

/// 发给教练的一个问题。日期范围只在用户点了选项时才带，平时由服务端从话里判断。
struct CoachQuestion: Encodable, Equatable, Sendable {
    var mode = "auto"
    var message: String
    var exerciseId: String?
    var startDate: String?
    var endDate: String?
    var sessionId: String?
    /// 重新回答时，要被换掉的那条回答。
    var replaceMessageId: String?
    var timezone = TimeZone.current.identifier
    /// 除了文字，app 还能显示什么。
    var clientFeatures = ["workout_draft", "follow_ups"]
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

    /// 教练安排的一次训练，只有动作、组数和次数；重量由手机按记录定。
    struct Workout: Codable, Equatable, Sendable {
        struct Exercise: Codable, Equatable, Identifiable, Sendable {
            var exerciseId: String
            var exerciseName: String
            var sets: Int
            var reps: Int

            var id: String { exerciseId }
        }
        var title: String
        var light: Bool
        var exercises: [Exercise]
    }

    var messageId: String?
    var answer: Body?
    var workoutDraft: Workout?
    var followUps: [String]?
    /// 没答完整的原因：`stopped` 用户停的，`failed` 中途断了。
    var ended: String?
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
    var toolName: String?
    /// 正在查的动作名。
    var subject: String?
    var output: CoachAnswer?
}

struct CoachHistory: Decodable, Sendable {
    struct Message: Decodable, Sendable {
        var role: String
        var text: String
        var structuredOutput: CoachAnswer?

        private enum Keys: String, CodingKey { case role, text, structuredOutput }

        /// 早先存下的结构可能和现在不同；读不懂就只显示文字，别让整段对话打不开。
        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: Keys.self)
            role = try container.decode(String.self, forKey: .role)
            text = try container.decode(String.self, forKey: .text)
            structuredOutput = try? container.decodeIfPresent(CoachAnswer.self, forKey: .structuredOutput)
        }
    }

    var messages: [Message]
    /// 还在写回答的问题。
    var pendingQuestion: String?
}

/// 以前的一次对话，标题是当时问的第一句。
struct CoachSession: Decodable, Identifiable, Equatable, Sendable {
    var id: String
    var title: String?
    var preview: String
    var lastMessageAt: Date

    var shownTitle: String {
        let title = (title ?? "").split(whereSeparator: \.isNewline).joined(separator: " ")
        return title.isEmpty ? "没有标题的对话" : title
    }

    /// 今天的写几点，更早的写哪天。
    func timeLabel(now: Date = .now) -> String {
        lastMessageAt.days(to: now) <= 0
            ? lastMessageAt.formatted(.dateTime.hour(.twoDigits(amPM: .omitted)).minute(.twoDigits).locale(Locale(identifier: "zh_CN")))
            : lastMessageAt.relativeDayLabel(now: now)
    }

    struct Section: Identifiable, Equatable {
        var id: String
        var sessions: [CoachSession]
    }

    /// 近的分得细，远的按月；顺序不变。
    static func sections(_ sessions: [CoachSession], now: Date = .now) -> [Section] {
        var result: [Section] = []
        for session in sessions {
            let title = switch session.lastMessageAt.days(to: now) {
            case ...0: "今天"
            case ...7: "最近 7 天"
            default: session.lastMessageAt.monthLabel(now: now)
            }
            if result.last?.id == title { result[result.count - 1].sessions.append(session) } else {
                result.append(Section(id: title, sessions: [session]))
            }
        }
        return result
    }
}

struct CoachSessionPage: Decodable, Sendable {
    var items: [CoachSession]
    var nextCursor: String?
}
