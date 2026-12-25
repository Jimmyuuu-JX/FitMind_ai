import Foundation
import Testing
@testable import FitMind

/// 假的服务端：只有一次训练，组可以增删改；能在某个请求之后装作断网。
final class FakeWorkoutServer: URLProtocol, @unchecked Sendable {
    struct State {
        var workout: [String: Any] = [:]
        var sets: [[String: Any]] = []
        var log: [String] = []
        /// 到这个请求时：先照做，再丢掉回复。
        var loseReplyAt: String?
    }
    nonisolated(unsafe) static var state = State()

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let path = request.url!.path(), line = "\(request.httpMethod!) \(path)"
        let body = request.httpBodyStream.map { try! JSONSerialization.jsonObject(with: Self.read($0)) as! [String: Any] } ?? [:]
        let setID = path.split(separator: "/").last.map(String.init)
        if request.httpMethod != "GET" { Self.state.log.append(line) }
        switch line {
        case "PATCH /api/workouts/w": Self.state.workout.merge(body) { $1 }
        case "POST /api/workouts/w/sets":
            Self.state.sets.append(body.merging(["id": "new\(Self.state.sets.count)"]) { $1 })
        case _ where line.hasPrefix("PATCH"):
            for index in Self.state.sets.indices where Self.state.sets[index]["id"] as? String == setID {
                Self.state.sets[index].merge(body) { $1 }
            }
        case _ where line.hasPrefix("DELETE"): Self.state.sets.removeAll { $0["id"] as? String == setID }
        default: break
        }
        if Self.state.loseReplyAt == line {
            Self.state.loseReplyAt = nil
            client?.urlProtocol(self, didFailWithError: URLError(.networkConnectionLost))
            return
        }
        let workout = Self.state.workout.merging(["sets": Self.state.sets]) { $1 }
        let http = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: http, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: try! JSONSerialization.data(withJSONObject: ["data": ["workout": workout]]))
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
struct WorkoutEditTests {
    private let saver: WorkoutSaver
    private let start = Date(timeIntervalSince1970: 1_800_000_000)

    init() {
        func set(_ id: String, _ index: Int, _ weight: Double) -> [String: Any] {
            ["id": id, "exercise_id": "a", "set_index": index, "reps": 5, "weight_kg": weight, "rpe": 8, "is_warmup": false]
        }
        let startText = start.formatted(APIClient.iso8601)
        FakeWorkoutServer.state = .init(
            workout: [
                "id": "w", "performed_at": startText, "started_at": startText, "duration_minutes": 1056,
                "ended_at": start.addingTimeInterval(1056 * 60).formatted(APIClient.iso8601),
            ],
            sets: [set("s1", 1, 100), set("s2", 2, 100), set("s3", 3, 90)]
        )
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [FakeWorkoutServer.self]
        saver = WorkoutSaver(api: APIClient(baseURL: URL(string: "http://test.local")!, session: URLSession(configuration: configuration)))
    }

    private func opened() async throws -> WorkoutEdit { WorkoutEdit(try await saver.fetch("w"), order: ["a"], exercises: [:]) }

    @Test func nothingChangedSendsNothing() async throws {
        let edit = try await opened()
        #expect(edit.writes(from: edit.original) == [])
    }

    @Test func aWrongDurationMovesTheEndAndLeavesTheSetsAlone() async throws {
        var edit = try await opened()
        edit.minutes = 50
        try await saver.save(edit, isRetry: false)
        let saved = try await saver.fetch("w")
        #expect(saved.durationMinutes == 50)
        #expect(saved.startedAt == start)
        #expect(saved.endedAt == start.addingTimeInterval(3000))
        #expect(FakeWorkoutServer.state.log == ["PATCH /api/workouts/w"])
    }

    @Test func movingTheStartKeepsTheDuration() async throws {
        var edit = try await opened()
        edit.minutes = 60
        edit.startedAt = start.addingTimeInterval(-7200)
        try await saver.save(edit, isRetry: false)
        let saved = try await saver.fetch("w")
        #expect(saved.performedAt == edit.startedAt)
        #expect(saved.endedAt == edit.startedAt.addingTimeInterval(3600))
    }

    @Test func sidesAreStoredAndCanBePutBackTogether() async throws {
        var edit = try await opened()
        edit.setSplit(true, of: "a")
        edit.setValue(105, for: .left, of: edit.groups[0].sets[0].id)
        try await saver.save(edit, isRetry: false)
        edit = try await opened()
        #expect(edit.groups[0].isSplit)
        #expect(edit.original.sets.map(\.leftWeightKg) == [105, 100, 90])
        #expect(edit.writes(from: edit.original) == [])
        edit.setSplit(false, of: "a")
        try await saver.save(edit, isRetry: false)
        #expect(try await saver.fetch("w").sets.map(\.leftWeightKg) == [nil, nil, nil])
    }

    @Test func removingASetRenumbersTheOnesAfterIt() async throws {
        var edit = try await opened()
        edit.groups[0].sets.remove(at: 0)
        edit.groups[0].sets[0].weightKg = 102.5
        try await saver.save(edit, isRetry: false)
        let saved = try await saver.fetch("w").sets
        #expect(saved.map(\.id) == ["s2", "s3"])
        #expect(saved.map(\.setIndex) == [1, 2])
        #expect(saved.map(\.weightKg) == [102.5, 90])
    }

    @Test func retryingAfterALostReplyDoesNotAddTheSetTwice() async throws {
        var edit = try await opened()
        edit.addSet(to: "a")
        edit.addSet(to: "a")
        FakeWorkoutServer.state.loseReplyAt = "POST /api/workouts/w/sets"
        await #expect(throws: APIError.network(offline: false)) { try await saver.save(edit, isRetry: false) }
        try await saver.save(edit, isRetry: true)
        #expect(try await saver.fetch("w").sets.map(\.setIndex) == [1, 2, 3, 4, 5])
    }

    @Test func changingOneSetLeavesTheOthers() async throws {
        var edit = try await opened()
        let id = edit.groups[0].sets[0].id
        edit.setValue(120, for: .weight, of: id)
        edit.setValue(3, for: .reps, of: id)
        #expect(edit.groups[0].sets.map(\.weightKg) == [120, 100, 90])
        #expect(edit.groups[0].sets.map(\.reps) == [3, 5, 5])
    }

    @Test func aCopiedSetIsNewAndARemovedExerciseIsDeleted() async throws {
        var edit = try await opened()
        edit.duplicateSet(edit.groups[0].sets[2].id)
        try await saver.save(edit, isRetry: false)
        #expect(try await saver.fetch("w").sets.map(\.weightKg) == [100, 100, 90, 90])
        edit = try await opened()
        for set in edit.groups[0].sets { edit.removeSet(set.id) }
        #expect(edit.groups.isEmpty && edit.problem != nil)
    }

    @Test func setsAddedElsewhereSurvive() async throws {
        var edit = try await opened()
        edit.minutes = 50
        FakeWorkoutServer.state.loseReplyAt = "PATCH /api/workouts/w"
        try? await saver.save(edit, isRetry: false)
        FakeWorkoutServer.state.sets.append([
            "id": "web", "exercise_id": "b", "set_index": 1, "reps": 9, "weight_kg": 20, "is_warmup": false,
        ])
        try await saver.save(edit, isRetry: true)
        #expect(try await saver.fetch("w").sets.contains { $0.id == "web" })
    }

    @Test func whatCannotBeSavedIsExplained() async throws {
        var edit = try await opened()
        #expect(edit.problem == nil)
        edit.groups[0].sets[1].reps = nil
        #expect(edit.problem != nil)
        edit.groups[0].sets = []
        #expect(edit.problem?.contains("至少留一组") == true)
        edit = try await opened()
        edit.minutes = 0
        #expect(edit.problem != nil)
    }
}

struct NumberFieldTests {
    @Test(arguments: [("", nil), ("52", 52), ("62.5", 62.5), ("62.", 62)] as [(String, Double?)])
    func acceptsNumbersWhileTyping(_ text: String, _ value: Double?) {
        #expect(NumberField.parse(text, 2) == .some(value))
    }

    @Test(arguments: ["abc", "62。5", "1.234", "1.2.3", "12345", "-1"]) func rejectsTheRest(_ text: String) {
        #expect(NumberField.parse(text, 2) == nil)
    }
}
