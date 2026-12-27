import Foundation
import Observation

/// 动作库和最近的训练：各页都从这里读。
@MainActor @Observable
final class WorkoutLibrary {
    enum LoadState: Equatable { case loading, loaded, failed }

    private(set) var state: LoadState = .loading
    private(set) var exercises: [String: Exercise] = [:]
    private(set) var recent: [WorkoutSummary] = []
    /// 训练记录每变一次就加一；进展页据此重新取数。
    private(set) var revision = 0
    /// 更早的记录翻页用；空就是到头了。
    private var olderCursor: String?
    private var details: [String: WorkoutDetail] = [:]
    /// 用磅的动作。同一台器械上写的是什么单位不会变，所以跟着动作记，只存在这台手机上。
    private(set) var poundExercises = Set(UserDefaults.standard.stringArray(forKey: poundsKey) ?? [])
    private static let poundsKey = "poundExercises"
    private let api: APIClient
    private let onUnauthorized: () -> Void

    init(api: APIClient, onUnauthorized: @escaping () -> Void) {
        self.api = api
        self.onUnauthorized = onUnauthorized
    }

    func unit(of exerciseID: String) -> LoadUnit { poundExercises.contains(exerciseID) ? .lbs : .kg }

    func setUnit(_ unit: LoadUnit, of exerciseID: String) {
        if unit == .lbs { poundExercises.insert(exerciseID) } else { poundExercises.remove(exerciseID) }
        UserDefaults.standard.set(poundExercises.sorted(), forKey: Self.poundsKey)
    }

    func load() async {
        if state == .failed { state = .loading }
        do {
            async let dictionary: Items<Exercise> = api.get("/api/exercises", cached: true)
            async let workouts: Items<WorkoutSummary> = api.get("/api/workouts", query: ["limit": "100"], cached: true)
            let (exerciseItems, workoutItems) = try await (dictionary, workouts)
            exercises = Dictionary(exerciseItems.items.map { ($0.id, $0) }) { first, _ in first }
            // 第一页没变就保留已经翻出来的旧记录，免得记录页往回跳。
            if Array(recent.prefix(workoutItems.items.count)) != workoutItems.items {
                recent = workoutItems.items
                olderCursor = workoutItems.nextCursor
                revision += 1
            }
            state = .loaded
            // 提前取最近几次的明细，点开就有数字。
            for workout in recent.prefix(5) where details[workout.id] == nil {
                _ = try? await detail(workout.id)
            }
        } catch is CancellationError {
        } catch APIError.unauthorized {
            onUnauthorized()
        } catch {
            if state != .loaded { state = .failed }
        }
    }

    func detail(_ workoutID: String) async throws -> WorkoutDetail {
        struct Body: Decodable, Sendable { var workout: WorkoutDetail }
        if let known = details[workoutID] { return known }
        let body: Body = try await api.get("/api/workouts/\(workoutID)", cached: true)
        details[workoutID] = body.workout
        return body.workout
    }

    /// 把记录补到这一天为止。
    func loadOlder(until date: Date) async throws {
        while let cursor = olderCursor, let oldest = recent.last, oldest.performedAt >= date {
            let page: Items<WorkoutSummary> = try await api.get(
                "/api/workouts", query: ["limit": "100", "cursor": cursor], cached: true
            )
            guard cursor == olderCursor else { return }
            recent += page.items
            olderCursor = page.nextCursor
        }
    }

    func delete(_ workoutID: String) async throws {
        do {
            try await api.delete("/api/workouts/\(workoutID)")
        } catch APIError.notFound {
            // 已经不在了，结果一样。
        } catch APIError.unauthorized {
            onUnauthorized()
            throw APIError.unauthorized
        }
        recent.removeAll { $0.id == workoutID }
        details[workoutID] = nil
        revision += 1
    }

    /// 存下对一次旧训练的修改，返回存好后的样子；存上了但没读回来时为空。
    func save(_ edit: WorkoutEdit, isRetry: Bool) async throws -> WorkoutDetail? {
        do {
            try await WorkoutSaver(api: api).save(edit, isRetry: isRetry)
        } catch APIError.unauthorized {
            onUnauthorized()
            throw APIError.unauthorized
        }
        return try? await reload(edit.original.id)
    }

    /// 补记一次以前的训练。
    func create(_ request: CreateWorkoutRequest, after earlier: CreateWorkoutRequest?) async throws {
        let id: String
        do {
            id = try await WorkoutSaver(api: api).create(request, after: earlier)
        } catch APIError.unauthorized {
            onUnauthorized()
            throw APIError.unauthorized
        }
        _ = try? await reload(id)
    }

    /// 重新取一次训练，列表和统计跟着更新。
    func reload(_ workoutID: String) async throws -> WorkoutDetail {
        details[workoutID] = nil
        revision += 1
        await load()
        let detail = try await detail(workoutID)
        // 列表没换成新的，下次打开也会好，不算没存上。
        try? await refreshSummary(workoutID, at: detail.performedAt)
        return detail
    }

    /// 很早以前的训练不在第一页里，单独把它那一行换成新的。
    private func refreshSummary(_ workoutID: String, at date: Date) async throws {
        // 导入的时间带着零头，前后放宽一秒。
        let (from, to) = (date - 1, date + 1)
        let found: Items<WorkoutSummary> = try await api.get("/api/workouts", query: [
            "from": from.formatted(APIClient.iso8601), "to": to.formatted(APIClient.iso8601), "limit": "10",
        ])
        guard let summary = found.items.first(where: { $0.id == workoutID }) else { return }
        // 比已经翻出来的都早，等翻到那个月自然会有。
        if olderCursor != nil, let oldest = recent.last, date < oldest.performedAt {
            recent.removeAll { $0.id == workoutID }
            return
        }
        guard recent.first(where: { $0.id == workoutID }) != summary else { return }
        recent.removeAll { $0.id == workoutID }
        recent.insert(summary, at: recent.firstIndex { $0.performedAt < date } ?? recent.endIndex)
        revision += 1
    }

    /// 进展页的几份统计。
    func analysis<Value: Decodable & Sendable>(
        _ name: String, from start: Date, extra: [String: String] = [:]
    ) async throws -> Value {
        let range = ["start_date": start.dayKey, "end_date": Date.now.dayKey]
        do {
            return try await api.get("/api/training/\(name)", query: range.merging(extra) { $1 }, cached: true)
        } catch APIError.unauthorized {
            onUnauthorized()
            throw APIError.unauthorized
        }
    }

    /// 改颜色先在手机上变，没存上再变回去。
    func setColor(_ color: WorkoutColor?, of workoutID: String) async throws {
        guard let index = recent.firstIndex(where: { $0.id == workoutID }) else { return }
        let before = recent[index].color
        recent[index].color = color?.rawValue
        do {
            try await api.patch("/api/workouts/\(workoutID)", body: WorkoutColorPatch(color: color))
        } catch {
            if let index = recent.firstIndex(where: { $0.id == workoutID }) { recent[index].color = before }
            if error as? APIError == .unauthorized { onUnauthorized() }
            throw error
        }
    }

    /// 这次破了哪些纪录，按训练里的顺序，最多三个。
    func newRecords(in exercises: [DraftExercise], workoutID: String) async -> [NewRecord] {
        var records: [NewRecord] = []
        for exercise in exercises where !exercise.done.isEmpty && !exercise.previous.isEmpty {
            guard records.count < NewRecord.limit else { break }
            let response: ExerciseProgressResponse? = try? await analysis(
                "exercise-progress", from: Date(timeIntervalSince1970: 946_728_000), extra: ["exercise_id": exercise.id]
            )
            guard let response, let record = NewRecord(exercise: exercise, sessions: response.sessions, workoutID: workoutID)
            else { continue }
            records.append(record)
        }
        return records
    }

    /// 按最近两次练它的情况，定好这次每组做多少。
    func prepared(_ exercise: Exercise) async throws -> DraftExercise {
        DraftExercise(exercise, history: try await history(of: exercise, limit: 2), unit: unit(of: exercise.id))
    }

    func lastSession(of exercise: Exercise) async throws -> PastSession? {
        try await history(of: exercise, limit: 1).first
    }

    private func history(of exercise: Exercise, limit: Int) async throws -> [PastSession] {
        var ids = recent.filter { $0.exerciseIds?.contains(exercise.id) == true }.prefix(limit).map(\.id)
        if ids.isEmpty, let older = try await latestWorkout(with: exercise.id) { ids = [older] }
        var history: [PastSession] = []
        for id in ids {
            let detail = try await detail(id)
            history.append(PastSession(date: detail.performedAt, sets: detail.previousSets(of: exercise.id)))
        }
        return history
    }

    /// 常练的动作，练得多的在前，一样多的看谁更近。
    var usualExerciseIDs: [String] {
        let recency = recentExerciseIDs
        let counts = Dictionary(recent.prefix(60).flatMap { $0.exerciseIds ?? [] }.map { ($0, 1) }, uniquingKeysWith: +)
        return recency.enumerated()
            .sorted { (-(counts[$0.element] ?? 0), $0.offset) < (-(counts[$1.element] ?? 0), $1.offset) }
            .map(\.element)
    }

    /// 最近练过的动作，新的在前。
    var recentExerciseIDs: [String] {
        var seen = Set<String>()
        return recent.flatMap { $0.exerciseIds ?? [] }.filter { exercises[$0] != nil && seen.insert($0).inserted }
    }

    private func latestWorkout(with exerciseID: String) async throws -> String? {
        if let workout = recent.first(where: { $0.exerciseIds?.contains(exerciseID) == true }) { return workout.id }
        guard olderCursor != nil else { return nil }

        struct Progress: Decodable, Sendable {
            struct Session: Decodable, Sendable { var workoutId: String; var performedAt: Date }
            var sessions: [Session]
        }
        let progress: Progress = try await api.get("/api/training/exercise-progress", query: [
            "exercise_id": exerciseID,
            "start_date": "2000-01-01",
            "end_date": Date.now.addingTimeInterval(86400).formatted(.iso8601.year().month().day()),
        ], cached: true)
        return progress.sessions.max { $0.performedAt < $1.performedAt }?.workoutId
    }
}

extension WorkoutDetail {
    func previousSets(of exerciseID: String) -> [PreviousSet] {
        sets.filter { $0.exerciseId == exerciseID }
            .sorted { $0.setIndex < $1.setIndex }
            .map { PreviousSet(weightKg: $0.weightKg, reps: $0.reps, isWarmup: $0.isWarmup, rpe: $0.rpe, leftKg: $0.leftWeightKg) }
    }
}
