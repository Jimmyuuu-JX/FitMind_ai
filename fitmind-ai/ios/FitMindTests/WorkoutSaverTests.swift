import Foundation
import Testing
@testable import FitMind

/// 假的服务端：记下收到的请求，按需要「存下了但回复丢了」。
final class FakeServer: URLProtocol, @unchecked Sendable {
    struct State {
        var stored: [(id: String, body: [String: Any])] = []
        var log: [String] = []
        var dropNextCreateReply = false
    }
    nonisolated(unsafe) static var state = State()

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let method = request.httpMethod ?? "", path = request.url!.path()
        Self.state.log.append("\(method) \(path)")
        switch (method, path) {
        case ("POST", "/api/workouts"):
            let id = "w\(Self.state.log.count)"
            let body = try! JSONSerialization.jsonObject(with: Self.read(request.httpBodyStream!)) as! [String: Any]
            Self.state.stored.append((id, body))
            if Self.state.dropNextCreateReply {
                Self.state.dropNextCreateReply = false
                client?.urlProtocol(self, didFailWithError: URLError(.networkConnectionLost))
                return
            }
            reply(["workout": Self.detail(id, body)])
        case ("GET", "/api/workouts"):
            let from = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "from" }?.value
            let items = Self.state.stored.filter { $0.body["performed_at"] as? String == from }.map {
                ["id": $0.id, "performed_at": $0.body["performed_at"]!, "sets_count": 1, "muscle_groups": [String]()]
            }
            reply(["items": items])
        case ("DELETE", _):
            Self.state.stored.removeAll { path.hasSuffix($0.id) }
            reply(["deleted": true])
        default:
            let found = Self.state.stored.first { path.hasSuffix($0.id) }!
            reply(["workout": Self.detail(found.id, found.body)])
        }
    }

    private static func detail(_ id: String, _ body: [String: Any]) -> [String: Any] {
        let sets = (body["sets"] as! [[String: Any]]).enumerated().map { $1.merging(["id": "s\($0)"]) { a, _ in a } }
        return ["id": id, "performed_at": body["performed_at"]!, "sets": sets]
    }

    private func reply(_ data: [String: Any]) {
        let http = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: http, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: try! JSONSerialization.data(withJSONObject: ["ok": true, "data": data]))
        client?.urlProtocolDidFinishLoading(self)
    }

    private static func read(_ stream: InputStream) -> Data {
        stream.open()
        defer { stream.close() }
        var data = Data(), buffer = [UInt8](repeating: 0, count: 4096)
        while case let count = stream.read(&buffer, maxLength: buffer.count), count > 0 { data.append(buffer, count: count) }
        return data
    }
}

@Suite(.serialized)
struct WorkoutSaverTests {
    private let saver: WorkoutSaver
    private let draft: SessionDraft

    init() {
        FakeServer.state = .init()
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [FakeServer.self]
        saver = WorkoutSaver(api: APIClient(baseURL: URL(string: "http://test.local")!, session: URLSession(configuration: configuration)))
        var draft = SessionDraft(startedAt: Date(timeIntervalSince1970: 1_800_000_000.123))
        draft.exercises = [DraftExercise(
            id: "a", name: "深蹲", allowsBlankWeight: false, sets: [DraftSet(weightKg: 102.5, reps: 5, isCompleted: true)]
        )]
        self.draft = draft
    }

    @Test func aLostReplyDoesNotCreateASecondWorkout() async throws {
        let request = try #require(draft.makeRequest(endedAt: draft.startedAt.addingTimeInterval(600)))
        FakeServer.state.dropNextCreateReply = true
        await #expect(throws: APIError.network(offline: false)) { try await saver.save(request, mayHaveLanded: false) }
        // 重试时结束时间变了，仍要认出是同一次训练。
        let retry = try #require(draft.makeRequest(endedAt: draft.startedAt.addingTimeInterval(700)))
        try await saver.save(retry, mayHaveLanded: true)
        #expect(FakeServer.state.stored.count == 1)
        #expect(FakeServer.state.log.filter { $0.hasPrefix("POST") }.count == 1)
    }

    @Test func editsMadeAfterALostReplyReplaceTheEarlierCopy() async throws {
        let request = try #require(draft.makeRequest(endedAt: draft.startedAt.addingTimeInterval(600)))
        FakeServer.state.dropNextCreateReply = true
        try? await saver.save(request, mayHaveLanded: false)
        var edited = draft
        edited.setValue(6, for: .reps, of: edited.exercises[0].sets[0].id)
        try await saver.save(try #require(edited.makeRequest(endedAt: .now)), mayHaveLanded: true)
        #expect(FakeServer.state.stored.count == 1)
        let sets = FakeServer.state.stored[0].body["sets"] as? [[String: Any]]
        #expect(sets?.first?["reps"] as? Int == 6)
    }

    @Test func aFailureThatNeverReachedTheServerSavesOnRetry() async throws {
        let request = try #require(draft.makeRequest(endedAt: draft.startedAt.addingTimeInterval(600)))
        try await saver.save(request, mayHaveLanded: true)
        #expect(FakeServer.state.stored.count == 1)
    }

    @Test func discardingAlsoRemovesACopyThatLandedUnseen() async throws {
        let request = try #require(draft.makeRequest(endedAt: draft.startedAt.addingTimeInterval(600)))
        FakeServer.state.dropNextCreateReply = true
        try? await saver.save(request, mayHaveLanded: false)
        #expect(FakeServer.state.stored.count == 1)
        try await saver.removeEarlierCopy(startedAt: draft.startedAt)
        #expect(FakeServer.state.stored.isEmpty)
    }

    // MARK: - 补记

    private func missed(_ weight: Double) -> CreateWorkoutRequest {
        var edit = WorkoutEdit(missedAt: Date(timeIntervalSince1970: 1_790_000_000))
        edit.groups = [.init(id: "a", name: "深蹲", allowsBlankWeight: false, sets: [.init(weightKg: weight, reps: 5)])]
        return edit.newWorkout
    }

    @Test func fillingInAMissedDayTwiceKeepsOne() async throws {
        FakeServer.state.dropNextCreateReply = true
        let request = missed(100)
        await #expect(throws: (any Error).self) { try await saver.create(request, after: nil) }
        _ = try await saver.create(request, after: request)
        #expect(FakeServer.state.stored.count == 1)
    }

    @Test func aMissedDayChangedAfterAFailureReplacesTheFirstCopy() async throws {
        FakeServer.state.dropNextCreateReply = true
        await #expect(throws: (any Error).self) { try await saver.create(missed(100), after: nil) }
        _ = try await saver.create(missed(105), after: missed(100))
        #expect(FakeServer.state.stored.count == 1)
        #expect((FakeServer.state.stored[0].body["sets"] as? [[String: Any]])?.first?["weight_kg"] as? Double == 105)
    }

    /// 时间正好一样、内容不同的是别的训练，不能删。
    @Test func fillingInNeverDeletesAnotherWorkout() async throws {
        _ = try await saver.create(missed(60), after: nil)
        _ = try await saver.create(missed(105), after: missed(100))
        #expect(FakeServer.state.stored.count == 2)
    }
}
