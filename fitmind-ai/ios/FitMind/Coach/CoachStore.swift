import Foundation
import Observation

@MainActor @Observable
final class CoachStore {
    struct Message: Identifiable, Equatable {
        enum Role { case user, coach }

        let id = UUID()
        var role: Role
        var text = ""
        var answer: CoachAnswer?
        var failure: String?
    }

    private(set) var messages: [Message] = []
    private(set) var isAnswering = false
    private(set) var isReadingRecords = false
    /// 换过几次对话；页面据此从新对话的末尾开始看。
    private(set) var openedCount = 0
    var input = ""

    private let api: APIClient
    private let sessionKey: String
    private let onUnauthorized: () -> Void
    private var lastQuestion: CoachQuestion?
    private var turn: Task<Void, Never>?
    private var hasRestored = false

    init(api: APIClient, userID: String, onUnauthorized: @escaping () -> Void) {
        self.api = api
        self.onUnauthorized = onUnauthorized
        sessionKey = "coach-session-\(userID)"
    }

    /// 接着上次的对话。读回之前用户已经问了新问题，就以新问题为准。
    func restore() async {
        guard !hasRestored else { return }
        hasRestored = true
        guard messages.isEmpty, let sessionID else { return }
        do {
            let history: CoachHistory = try await api.get("/api/assistant/sessions/\(sessionID)/messages")
            guard messages.isEmpty else { return }
            show(history)
        } catch APIError.notFound {
            self.sessionID = nil
        } catch {
            hasRestored = false
        }
    }

    // MARK: - 以前的对话

    func sessions(after cursor: String?) async throws -> CoachSessionPage {
        try await reportingSignOut {
            try await api.get("/api/assistant/sessions", query: cursor.map { ["cursor": $0] } ?? [:])
        }
    }

    /// 读到内容才换过去，读不到就留在原来的对话里。
    func open(_ session: CoachSession) async throws {
        guard !isAnswering, session.id != sessionID || messages.isEmpty else { return }
        let history: CoachHistory = try await reportingSignOut {
            try await api.get("/api/assistant/sessions/\(session.id)/messages")
        }
        guard !isAnswering, !Task.isCancelled else { return }
        hasRestored = true
        lastQuestion = nil
        sessionID = session.id
        show(history)
        openedCount += 1
    }

    func isCurrent(_ session: CoachSession) -> Bool { !messages.isEmpty && session.id == sessionID }

    private func show(_ history: CoachHistory) {
        messages = history.messages.map {
            Message(role: $0.role == "user" ? .user : .coach, text: $0.text, answer: $0.structuredOutput)
        }
    }

    private func reportingSignOut<Value>(_ work: () async throws -> Value) async throws -> Value {
        do { return try await work() } catch APIError.unauthorized {
            onUnauthorized()
            throw APIError.unauthorized
        }
    }

    /// - Returns: 正在回答上一个问题时不发，返回 `false`。
    @discardableResult
    func ask(_ question: CoachQuestion) -> Bool {
        guard !isAnswering, !question.message.isEmpty else { return false }
        messages.append(Message(role: .user, text: question.message))
        send(question)
        return true
    }

    func askTyped() {
        if ask(CoachQuestion(message: input.trimmingCharacters(in: .whitespacesAndNewlines))) { input = "" }
    }

    func choose(_ option: CoachAnswer.Option) {
        ask(CoachQuestion(
            message: option.text, exerciseId: option.exerciseId, startDate: option.startDate, endDate: option.endDate
        ))
    }

    /// 同一个问题重发，新回答替换掉没答完的那条。
    func retry() {
        guard !isAnswering, let lastQuestion, messages.last?.failure != nil else { return }
        messages.removeLast()
        send(lastQuestion)
    }

    func stop() { turn?.cancel() }

    func startOver() {
        guard !isAnswering else { return }
        messages = []
        lastQuestion = nil
        sessionID = nil
    }

    private func send(_ question: CoachQuestion) {
        lastQuestion = question
        var question = question
        question.sessionId = sessionID
        isAnswering = true
        isReadingRecords = false
        messages.append(Message(role: .coach))
        turn = Task {
            var failure: String?
            do {
                try await receive(question)
            } catch {
                failure = Self.message(for: error)
                if error as? APIError == .unauthorized { onUnauthorized() }
            }
            messages[messages.count - 1].failure = failure
            isAnswering = false
        }
    }

    private func receive(_ question: CoachQuestion) async throws {
        var isDone = false
        for try await event: CoachEvent in api.events("/api/assistant/stream-turn", body: question) {
            switch event.type {
            case "session": sessionID = event.sessionId
            case "state": isReadingRecords = event.state == "tool_calling" || event.state == "retrieving"
            case "answer_delta": messages[messages.count - 1].text += event.text ?? ""
            case "structured_output": messages[messages.count - 1].answer = event.output
            case "done": isDone = true
            case "error": throw APIError.unreadable
            default: break
            }
        }
        // 流断在半路或被用户停下，都算没答完。
        if !isDone { throw APIError.network(offline: false) }
    }

    private static func message(for error: Error) -> String {
        switch error as? APIError {
        case .network(offline: true): "没有网络，联网后再试"
        case .rateLimited: "问得有点多，稍后再试"
        case .consentRequired: "先到网页版确认数据使用说明，才能问教练"
        default: "这次没答完"
        }
    }

    private var sessionID: String? {
        get { UserDefaults.standard.string(forKey: sessionKey) }
        set { UserDefaults.standard.set(newValue, forKey: sessionKey) }
    }
}
