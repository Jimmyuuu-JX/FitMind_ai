import Foundation
import Testing
@testable import FitMind

/// 假的教练服务端：按剧本推事件，可以推到一半断线。
final class FakeCoach: URLProtocol, @unchecked Sendable {
    struct State {
        /// 每次提问推哪些事件；最后写 `drop` 就是断线，`hang` 是一直不结束。
        var turns: [[String]] = []
        /// 每次读对话返回什么，最后一份反复用。
        var histories: [String] = []
        var asked: [[String: Any]] = []
        var log: [String] = []
        var hanging: FakeCoach?
        var stopsWithoutText = false
    }
    nonisolated(unsafe) static var state = State()

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let path = request.url!.path()
        Self.state.log.append("\(request.httpMethod!) \(path)")
        if path.hasSuffix("/stream-turn") {
            Self.state.asked.append(try! JSONSerialization.jsonObject(with: Self.read(request.httpBodyStream!)) as! [String: Any])
            respond(type: "text/event-stream")
            push(Self.state.turns.removeFirst())
        } else if path.hasSuffix("/stop") {
            reply(#"{"stopped":true}"#)
            Self.state.hanging?.push(Self.state.stopsWithoutText ? [Coach.done] : [Coach.answer("说到一半", id: "a1", more: #","ended":"stopped""#), Coach.done])
        } else if path.hasSuffix("/messages") {
            let histories = Self.state.histories
            if histories.count > 1 { Self.state.histories.removeFirst() }
            reply(histories[0])
        } else {
            reply("{}")
        }
    }

    private func push(_ events: [String]) {
        for event in events {
            if event == "drop" {
                // 真断线时前面的字早就到了；紧接着报错，系统会把没读走的一起丢掉。
                Thread.sleep(forTimeInterval: 0.05)
                client?.urlProtocol(self, didFailWithError: URLError(.networkConnectionLost))
                return
            }
            if event == "hang" {
                Self.state.hanging = self
                return
            }
            client?.urlProtocol(self, didLoad: Data("event: x\ndata: \(event)\n\n".utf8))
        }
        client?.urlProtocolDidFinishLoading(self)
    }

    private func reply(_ data: String) {
        respond(type: "application/json")
        client?.urlProtocol(self, didLoad: Data(#"{"ok":true,"data":\#(data)}"#.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    private func respond(type: String) {
        let response = HTTPURLResponse(
            url: request.url!, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": type]
        )!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    }

    private static func read(_ stream: InputStream) -> Data {
        stream.open()
        defer { stream.close() }
        var data = Data(), buffer = [UInt8](repeating: 0, count: 4096)
        while case let count = stream.read(&buffer, maxLength: buffer.count), count > 0 { data.append(buffer, count: count) }
        return data
    }
}

private enum Coach {
    static let session = #"{"type":"session","session_id":"s1"}"#
    static let reset = #"{"type":"answer_reset"}"#
    static let done = #"{"type":"done","session_id":"s1"}"#

    static func delta(_ text: String) -> String { #"{"type":"answer_delta","text":"\#(text)"}"# }
    static func answer(_ text: String, id: String, more: String = "") -> String {
        #"{"type":"structured_output","output":{"message_id":"\#(id)","answer":{"text":"\#(text)"}\#(more)}}"#
    }
    static func history(_ turns: [(String, String, String)], pending: String? = nil) -> String {
        let messages = turns.map { question, text, id in
            #"{"role":"user","text":"\#(question)"},{"role":"assistant","text":"\#(text)","structured_output":{"message_id":"\#(id)"}}"#
        }
        return #"{"messages":[\#(messages.joined(separator: ","))],"pending_question":\#(pending.map { "\"\($0)\"" } ?? "null")}"#
    }
}

@MainActor @Suite(.serialized)
struct CoachStoreTests {
    private let userID = UUID().uuidString

    private func store() -> CoachStore {
        FakeCoach.state = .init()
        return reopened()
    }

    /// 同一个用户重新打开 app。
    private func reopened() -> CoachStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [FakeCoach.self]
        let api = APIClient(baseURL: URL(string: "https://coach.test")!, session: URLSession(configuration: configuration))
        return CoachStore(api: api, userID: userID, recoveryDelay: .milliseconds(10)) {}
    }

    private func wait(_ isTrue: () -> Bool) async throws {
        for _ in 0..<400 where !isTrue() { try await Task.sleep(for: .milliseconds(10)) }
        #expect(isTrue())
    }

    @Test func showsTheAnswerAsItIsWrittenAndStartsOverWhenTold() async throws {
        let coach = store()
        FakeCoach.state.turns = [[
            Coach.session, Coach.delta("我先看看"), Coach.reset, Coach.delta("卧推"), Coach.delta("没掉"),
            Coach.answer("卧推没掉", id: "a1", more: #","follow_ups":["那划船呢"]"#), Coach.done,
        ]]
        coach.ask(CoachQuestion(message: "怎么样"))
        try await wait { !coach.isAnswering }

        #expect(coach.messages.map(\.text) == ["怎么样", "卧推没掉"])
        #expect(coach.messages[1].answer?.followUps == ["那划船呢"])
        #expect(!coach.messages[1].isIncomplete)
        #expect(FakeCoach.state.asked[0]["client_features"] as? [String] == ["workout_draft", "follow_ups"])
    }

    @Test func stoppingKeepsWhatWasWritten() async throws {
        let coach = store()
        FakeCoach.state.turns = [[Coach.session, Coach.delta("说到一半"), "hang"]]
        coach.ask(CoachQuestion(message: "怎么样"))
        try await wait { coach.messages.last?.text == "说到一半" }
        coach.stop()
        try await wait { !coach.isAnswering }

        #expect(FakeCoach.state.log.last == "POST /api/assistant/sessions/s1/stop")
        #expect(coach.messages.last?.text == "说到一半")
        #expect(coach.messages.last?.answer?.ended == "stopped")
        #expect(coach.messages.last?.failure == nil)
    }

    @Test func aDroppedConnectionPicksTheAnswerUpAgain() async throws {
        let coach = store()
        FakeCoach.state.turns = [[Coach.session, Coach.delta("卧推"), "drop"]]
        FakeCoach.state.histories = [
            Coach.history([], pending: "怎么样"), Coach.history([], pending: "怎么样"),
            Coach.history([("怎么样", "卧推没掉", "a1")]),
        ]
        coach.ask(CoachQuestion(message: "怎么样"))
        try await wait { !coach.isAnswering }

        #expect(coach.messages.map(\.text) == ["怎么样", "卧推没掉"])
        #expect(coach.messages.last?.failure == nil)
        // 只问一次，不重复发问。
        #expect(FakeCoach.state.asked.count == 1)
    }

    @Test func anAnswerThatNeverGotStoredCanBeAskedAgain() async throws {
        let coach = store()
        FakeCoach.state.turns = [[Coach.session, "drop"], [Coach.session, Coach.answer("好", id: "a1"), Coach.done]]
        FakeCoach.state.histories = [Coach.history([])]
        coach.ask(CoachQuestion(message: "怎么样"))
        try await wait { !coach.isAnswering }
        #expect(coach.messages.last?.failure != nil)

        coach.retry()
        try await wait { !coach.isAnswering }
        #expect(coach.messages.count == 2 && coach.messages.last?.failure == nil)
        #expect(FakeCoach.state.asked[1]["replace_message_id"] == nil)
    }

    @Test func leavingAndComingBackWaitsForTheAnswer() async throws {
        let coach = store()
        FakeCoach.state.turns = [[Coach.session, "hang"]]
        coach.ask(CoachQuestion(message: "怎么样"))
        try await wait { !FakeCoach.state.asked.isEmpty && FakeCoach.state.hanging != nil }
        try await Task.sleep(for: .milliseconds(50))

        FakeCoach.state.histories = [
            Coach.history([("你好", "在", "a0")], pending: "怎么样"),
            Coach.history([("你好", "在", "a0")], pending: "怎么样"),
            Coach.history([("你好", "在", "a0"), ("怎么样", "没掉", "a1")]),
        ]
        let later = reopened()
        await later.restore()
        #expect(later.isAnswering && later.messages.count == 4)
        try await wait { !later.isAnswering }
        #expect(later.messages.map(\.text) == ["你好", "在", "怎么样", "没掉"])
    }

    @Test func comingBackToAReplacementThatFailedShowsTheOldTurn() async throws {
        let first = store()
        FakeCoach.state.turns = [[Coach.session, Coach.answer("旧的", id: "a1"), Coach.done]]
        first.ask(CoachQuestion(message: "怎么样"))
        try await wait { !first.isAnswering }

        // 重答的时候，服务端不给出要被换掉的那一对；没答成它才回来。
        FakeCoach.state.histories = [
            Coach.history([], pending: "划船怎么样"), Coach.history([("怎么样", "旧的", "a1")]),
        ]
        let later = reopened()
        await later.restore()
        try await wait { !later.isAnswering }
        #expect(later.messages.map(\.text) == ["怎么样", "旧的"])
        later.edit()
        #expect(later.input == "怎么样")
    }

    @Test func askingAgainReplacesTheLastTurn() async throws {
        let coach = store()
        FakeCoach.state.turns = [
            [Coach.session, Coach.answer("旧的", id: "a1"), Coach.done],
            [Coach.session, Coach.delta("新的"), Coach.answer("新的", id: "a2"), Coach.done],
            // 重问时断线：读回来还是旧的，就不能拿旧的当新的。
            [Coach.session, "drop"],
        ]
        coach.ask(CoachQuestion(message: "怎么样"))
        try await wait { !coach.isAnswering }

        coach.edit()
        #expect(coach.input == "怎么样" && coach.isEditing)
        coach.input = "划船怎么样"
        coach.askTyped()
        try await wait { !coach.isAnswering }
        #expect(coach.messages.map(\.text) == ["划船怎么样", "新的"])
        #expect(!coach.isEditing && coach.input.isEmpty)
        #expect(FakeCoach.state.asked[1]["replace_message_id"] as? String == "a1")

        FakeCoach.state.histories = [Coach.history([("划船怎么样", "新的", "a2")])]
        coach.retry()
        try await wait { !coach.isAnswering }
        #expect(coach.messages.last?.failure != nil)
        #expect(FakeCoach.state.asked[2]["replace_message_id"] as? String == "a2")
    }

    @Test func stoppingBeforeAWordPutsTheOldAnswerBack() async throws {
        let coach = store()
        FakeCoach.state.turns = [
            [Coach.session, Coach.delta("旧的"), Coach.answer("旧的", id: "a1"), Coach.done],
            [Coach.session, "hang"], [Coach.session, "drop"],
            [Coach.session, Coach.delta("新的"), Coach.answer("新的", id: "a2"), Coach.done],
        ]
        coach.ask(CoachQuestion(message: "怎么样"))
        try await wait { !coach.isAnswering }

        coach.edit()
        coach.input = "划船怎么样"
        coach.askTyped()
        try await Task.sleep(for: .milliseconds(100))
        FakeCoach.state.stopsWithoutText = true
        coach.stop()
        try await wait { !coach.isAnswering }
        #expect(coach.messages.map(\.text) == ["怎么样", "旧的"])
        #expect(coach.isEditing && coach.input == "划船怎么样")

        // 断线没存成，再试一次换掉的仍是存着的那条，不会多出一份提问。
        FakeCoach.state.histories = [Coach.history([("怎么样", "旧的", "a1")])]
        coach.askTyped()
        try await wait { !coach.isAnswering }
        #expect(coach.messages.last?.failure != nil)
        coach.retry()
        try await wait { !coach.isAnswering }
        #expect(coach.messages.map(\.text) == ["划船怎么样", "新的"])
        #expect(FakeCoach.state.asked[3]["replace_message_id"] as? String == "a1")
    }

    @Test func deletingTheOpenConversationClearsThePage() async throws {
        let coach = store()
        FakeCoach.state.turns = [[Coach.session, Coach.answer("好", id: "a1"), Coach.done]]
        coach.ask(CoachQuestion(message: "怎么样"))
        try await wait { !coach.isAnswering }

        try await coach.delete(CoachSession(id: "other", title: nil, preview: "", lastMessageAt: .now))
        #expect(coach.messages.count == 2)
        try await coach.delete(CoachSession(id: "s1", title: nil, preview: "", lastMessageAt: .now))
        #expect(coach.messages.isEmpty)
        #expect(FakeCoach.state.log.last == "DELETE /api/assistant/sessions/s1")
    }
}

struct AdvisedWorkoutTests {
    private func exercise(_ sets: [PreviousSet], step: Double = 2.5) -> DraftExercise {
        DraftExercise(
            id: "bench", name: "杠铃卧推", allowsBlankWeight: false,
            sets: DraftExercise.sets(from: sets), previous: sets, step: step
        )
    }

    private func set(_ weight: Double, _ reps: Int, warmup: Bool = false) -> PreviousSet {
        PreviousSet(weightKg: weight, reps: reps, isWarmup: warmup)
    }

    @Test func moreRepsMeanLessWeightAndFewerNeverMeanMore() {
        let usual = exercise([set(40, 10, warmup: true), set(77.5, 5), set(77.5, 5)])
        let longer = usual.following(sets: 3, reps: 10, isLight: false)
        #expect(longer.sets.map(\.weightKg) == [40, 67.5, 67.5, 67.5])
        #expect(longer.sets.map(\.reps) == [10, 10, 10, 10])
        #expect(longer.note == "次数比上次多，用 67.5 kg")

        let shorter = usual.following(sets: 4, reps: 3, isLight: false)
        #expect(shorter.sets.filter { !$0.isWarmup }.map(\.weightKg) == [77.5, 77.5, 77.5, 77.5])
        #expect(shorter.note == nil)
    }

    @Test func aLightDayTakesATenthOff() {
        let light = exercise([set(100, 5)]).following(sets: 3, reps: 5, isLight: true)
        #expect(light.sets.map(\.weightKg) == [90, 90, 90])
        #expect(light.note == "今天轻一点，用 90 kg")
        // 本来就很轻的，不减到零。
        #expect(exercise([set(2, 10)]).following(sets: 1, reps: 10, isLight: true).sets[0].weightKg == 2)
        // 自重动作没有重量可减。
        #expect(exercise([set(0, 8)]).following(sets: 1, reps: 12, isLight: true).sets[0].weightKg == 0)
    }

    @Test func aNewExerciseLeavesTheWeightOpen() {
        let new = exercise([]).following(sets: 4, reps: 8, isLight: true)
        #expect(new.sets.count == 4)
        #expect(new.sets.allSatisfy { $0.weightKg == nil && $0.reps == 8 })
        #expect(new.plannedSummary == "4 组 × 8，重量边练边定")
    }

    @Test func theReasonOnlyStaysWhenItIsStillTrue() {
        var raisedReps = exercise([set(40, 8)])
        raisedReps.sets = DraftExercise.sets(from: [set(40, 9)])
        raisedReps.note = "连着两次做满，每组多做 1 次"
        #expect(raisedReps.following(sets: 3, reps: 8, isLight: false).note == nil)

        var raisedWeight = exercise([set(80, 8)])
        raisedWeight.sets = DraftExercise.sets(from: [set(82.5, 8)])
        raisedWeight.note = "上次很轻松，加 2.5 kg"
        #expect(raisedWeight.following(sets: 3, reps: 8, isLight: false).note == "上次很轻松，加 2.5 kg")
    }
}
