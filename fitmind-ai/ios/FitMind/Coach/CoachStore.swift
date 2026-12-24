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
        /// 一个字还没写就被用户停下。
        var isStopped = false

        /// 没答完整，可以再问一次。
        var isIncomplete: Bool { failure != nil || isStopped }
    }

    private(set) var messages: [Message] = []
    private(set) var isAnswering = false
    /// 正在做什么，回答写出来之前给用户看。
    private(set) var doing = ""
    /// 换过几次对话；页面据此从新对话的末尾开始看。
    private(set) var openedCount = 0
    private(set) var isEditing = false
    var input = ""

    private let api: APIClient
    private let sessionKey: String
    private let recoveryDelay: Duration
    private let onUnauthorized: () -> Void
    private var lastQuestion: CoachQuestion?
    /// 正在重问的那一问一答。新回答存好之前，服务端还留着它。
    private var replaced: [Message] = []
    private var turn: Task<Void, Never>?
    private var turnCount = 0
    private var isStopping = false
    /// 服务端已经收下这个问题，断线了它也会写完。
    private var isAccepted = false
    /// 收到了还没显示的字。
    private var backlog = ""
    private var hasRestored = false

    init(
        api: APIClient, userID: String, recoveryDelay: Duration = .seconds(2),
        onUnauthorized: @escaping () -> Void
    ) {
        self.api = api
        self.recoveryDelay = recoveryDelay
        self.onUnauthorized = onUnauthorized
        sessionKey = "coach-session-\(userID)"
    }

    /// 接着上次的对话。读回之前用户已经问了新问题，就以新问题为准。
    func restore() async {
        guard !hasRestored else { return }
        hasRestored = true
        guard messages.isEmpty, let sessionID else { return }
        do {
            let history = try await history(of: sessionID)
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
        let history = try await reportingSignOut { try await history(of: session.id) }
        guard !isAnswering, !Task.isCancelled else { return }
        hasRestored = true
        cancelEditing()
        sessionID = session.id
        show(history)
        openedCount += 1
    }

    func delete(_ session: CoachSession) async throws {
        do {
            try await reportingSignOut { try await api.delete("/api/assistant/sessions/\(session.id)") }
        } catch APIError.notFound {
            // 已经不在了，正是用户要的结果。
        }
        if session.id == sessionID { startOver() }
    }

    func isCurrent(_ session: CoachSession) -> Bool { !messages.isEmpty && session.id == sessionID }

    private func history(of id: String) async throws -> CoachHistory {
        try await api.get("/api/assistant/sessions/\(id)/messages")
    }

    private func show(_ history: CoachHistory) {
        replaced = []
        messages = history.messages.map {
            Message(
                role: $0.role == "user" ? .user : .coach, text: $0.text, answer: $0.structuredOutput,
                failure: $0.structuredOutput?.ended == "failed" ? Self.unfinished : nil
            )
        }
        lastQuestion = messages.last { $0.role == .user }.map { CoachQuestion(message: $0.text) }
        // 上次离开时教练还在写，接着等。
        if let question = history.pendingQuestion {
            messages.append(Message(role: .user, text: question))
            lastQuestion = CoachQuestion(message: question)
            isAccepted = true
            run { try await self.recover(question, after: history.messages.count) }
        }
    }

    private func reportingSignOut<Value>(_ work: () async throws -> Value) async throws -> Value {
        do { return try await work() } catch APIError.unauthorized {
            onUnauthorized()
            throw APIError.unauthorized
        }
    }

    // MARK: - 提问

    /// - Returns: 正在回答上一个问题时不发，返回 `false`。
    @discardableResult
    func ask(_ question: CoachQuestion) -> Bool {
        guard !isAnswering, !question.message.isEmpty else { return false }
        cancelEditing()
        replaced = []
        messages.append(Message(role: .user, text: question.message))
        send(question)
        return true
    }

    func askTyped() {
        let text = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !isAnswering, !text.isEmpty else { return }
        input = ""
        if isEditing { askAgain(CoachQuestion(message: text)) } else { ask(CoachQuestion(message: text)) }
    }

    func choose(_ option: CoachAnswer.Option) {
        ask(CoachQuestion(
            message: option.text, exerciseId: option.exerciseId, startDate: option.startDate, endDate: option.endDate
        ))
    }

    /// 同一个问题再问一次，新回答替换掉现在这条。
    func retry() {
        if let lastQuestion { askAgain(lastQuestion) }
    }

    /// 把最后一个问题放回输入框改。
    func edit() {
        guard !isAnswering, let lastQuestion else { return }
        input = lastQuestion.message
        isEditing = true
    }

    func cancelEditing() {
        guard isEditing else { return }
        isEditing = false
        input = ""
    }

    private func askAgain(_ question: CoachQuestion) {
        guard !isAnswering, let index = messages.lastIndex(where: { $0.role == .user }) else { return }
        isEditing = false
        // 没存下来的回答没有编号；那时要换掉的还是更早存下的那条。
        if messages.last?.answer?.messageId != nil { replaced = Array(messages[index...]) }
        messages.removeSubrange((index + 1)...)
        messages[index].text = question.message
        send(question, replacing: replaced.last?.answer?.messageId)
    }

    func startOver() {
        guard !isAnswering else { return }
        cancelEditing()
        messages = []
        lastQuestion = nil
        sessionID = nil
    }

    /// 停下来，已经写出来的留着。
    func stop() {
        guard isAnswering, !isStopping else { return }
        isStopping = true
        guard isAccepted, let sessionID else {
            turn?.cancel()
            return
        }
        let stopped = turnCount
        Task {
            struct Nothing: Encodable {}
            struct Reply: Decodable { var stopped: Bool }
            let reply: Reply? = try? await api.post("/api/assistant/sessions/\(sessionID)/stop", body: Nothing())
            // 停下的回答会从原来的连接送到；没停成就只在手机上停。
            if reply?.stopped == true { try? await Task.sleep(for: .seconds(1)) }
            if isAnswering, turnCount == stopped { turn?.cancel() }
        }
    }

    // MARK: - 接收回答

    private static let unfinished = "话没说完就断了"

    private func send(_ question: CoachQuestion, replacing replaced: String? = nil) {
        lastQuestion = question
        var request = question
        request.sessionId = sessionID
        request.replaceMessageId = replaced
        let known = messages.count - 1
        isAccepted = false
        run {
            do {
                try await self.receive(request)
            } catch APIError.network where self.isAccepted && !Task.isCancelled {
                try await self.recover(question.message, after: known, replacing: replaced)
            }
        }
    }

    private func run(_ work: @escaping @MainActor () async throws -> Void) {
        isAnswering = true
        isStopping = false
        doing = "正在想"
        backlog = ""
        turnCount += 1
        messages.append(Message(role: .coach))
        turn = Task {
            let display = Task { await showBacklog() }
            var failure: String?
            do {
                try await work()
            } catch {
                failure = Self.message(for: error)
                if error as? APIError == .unauthorized { onUnauthorized() }
            }
            display.cancel()
            update { $0.text += backlog }
            backlog = ""
            finish(failure: failure)
        }
    }

    private func finish(failure: String?) {
        update { message in
            if message.answer?.ended == "failed" { message.failure = Self.unfinished }
            // 用户自己停的不算出错。
            else if isStopping { message.isStopped = message.text.isEmpty } else { message.failure = failure }
        }
        if messages.last?.answer?.messageId != nil { replaced = [] }
        if messages.last?.isStopped == true, !replaced.isEmpty { putBack() }
        isAnswering = false
        isStopping = false
    }

    /// 重问时一个字没写就停了：原来的问答放回来，改过的问题回到输入框。
    private func putBack() {
        let typed = lastQuestion?.message ?? ""
        messages.replaceSubrange((messages.count - 2)..., with: replaced)
        let original = replaced[0].text
        lastQuestion = CoachQuestion(message: original)
        replaced = []
        if typed != original, input.isEmpty {
            input = typed
            isEditing = true
        }
    }

    private func update(_ change: (inout Message) -> Void) { change(&messages[messages.count - 1]) }

    private func receive(_ question: CoachQuestion) async throws {
        var isDone = false
        for try await event: CoachEvent in api.events("/api/assistant/stream-turn", body: question) {
            switch event.type {
            case "session":
                sessionID = event.sessionId
                isAccepted = true
            case "tool_call_started": doing = Self.doing(event.toolName, event.subject)
            case "answer_delta": backlog += event.text ?? ""
            case "answer_reset":
                backlog = ""
                update { $0.text = "" }
            case "structured_output":
                await drain()
                update { $0.answer = event.output }
            case "done": isDone = true
            case "error": throw APIError.unreadable
            default: break
            }
        }
        if !isDone { throw APIError.network(offline: false) }
    }

    /// 字一批一批地到，匀着显示才不会一跳一跳。
    private func showBacklog() async {
        while !Task.isCancelled {
            if !backlog.isEmpty {
                let count = isStopping ? backlog.count : max(2, backlog.count / 5)
                let next = String(backlog.prefix(count))
                backlog.removeFirst(next.count)
                update { $0.text += next }
            }
            try? await Task.sleep(for: .milliseconds(40))
        }
    }

    private func drain() async {
        while !backlog.isEmpty, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(40)) }
    }

    /// 连接断了，但服务端会把回答写完存好：等它写完，读回来。
    /// - Parameters:
    ///   - count: 这次提问之前服务端已有几条消息，不算要被换掉的。
    ///   - replaced: 要被换掉的回答；它还在就说明新的没存好。
    private func recover(_ question: String, after count: Int, replacing replaced: String? = nil) async throws {
        guard let sessionID else { throw APIError.network(offline: false) }
        backlog = ""
        update { $0.text = "" }
        doing = "正在接着写"
        var lastError = APIError.network(offline: false)
        for _ in 0..<60 {
            do {
                let history = try await history(of: sessionID)
                if history.pendingQuestion == nil {
                    guard history.messages.count > count, let last = history.messages.last, last.role != "user",
                          replaced == nil || last.structuredOutput?.messageId != replaced
                    else { throw APIError.unreadable }
                    update { ($0.text, $0.answer) = (last.text, last.structuredOutput) }
                    // 重新打开 app 后等的回答要是没写成，回来的是原来那一问一答。
                    if let asked = history.messages.last(where: { $0.role == "user" })?.text {
                        messages[messages.count - 2].text = asked
                        if lastQuestion?.message != asked { lastQuestion = CoachQuestion(message: asked) }
                    }
                    return
                }
            } catch let error as APIError {
                guard case .network = error else { throw error }
                lastError = error
            }
            try await Task.sleep(for: recoveryDelay)
        }
        throw lastError
    }

    private static func doing(_ tool: String?, _ subject: String?) -> String {
        switch tool {
        case "find_exercises": "正在找\(subject.map { "「\($0)」" } ?? "动作")"
        case "get_exercise_progress": "正在看你的\(subject ?? "")记录"
        case "get_muscle_load": "正在看各部位练了多少"
        case "search_training_knowledge": "正在查资料"
        case "propose_workout": "正在排动作"
        default: "正在看你的训练记录"
        }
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
