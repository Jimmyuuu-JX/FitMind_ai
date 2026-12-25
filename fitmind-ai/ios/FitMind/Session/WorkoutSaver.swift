import Foundation

/// 把练完的训练存到服务端，并保证同一次训练只有一条。
///
/// 请求发出后断网时，app 不知道服务端有没有存下。再存之前先按开始时间查
/// 一次：内容相同就当作已保存；内容不同（失败后又改过）就删掉旧的重存。
struct WorkoutSaver: Sendable {
    let api: APIClient

    /// 返回存好的那次训练的 id。
    @discardableResult
    func save(_ request: CreateWorkoutRequest, mayHaveLanded: Bool) async throws -> String {
        if mayHaveLanded, let earlier = try await findEarlierCopy(startedAt: request.startedAt) {
            if earlier.holds(request.sets) { return earlier.id }
            try await delete(earlier)
        }
        let body: Body = try await api.post("/api/workouts", body: request)
        return body.workout.id
    }

    /// 放弃训练时用：把可能已经存下的那一条也删掉。
    func removeEarlierCopy(startedAt: Date) async throws {
        if let earlier = try await findEarlierCopy(startedAt: startedAt) { try await delete(earlier) }
    }

    private func delete(_ workout: WorkoutDetail) async throws {
        do { try await api.delete("/api/workouts/\(workout.id)") } catch APIError.notFound {}
    }

    private struct Body: Decodable, Sendable { var workout: WorkoutDetail }

    private func findEarlierCopy(startedAt: Date) async throws -> WorkoutDetail? {
        let instant = startedAt.formatted(APIClient.iso8601)
        let found: Items<WorkoutSummary> = try await api.get(
            "/api/workouts", query: ["from": instant, "to": instant, "limit": "1"]
        )
        guard let summary = found.items.first else { return nil }
        return try await fetch(summary.id)
    }

    func fetch(_ workoutID: String) async throws -> WorkoutDetail {
        let body: Body = try await api.get("/api/workouts/\(workoutID)")
        return body.workout
    }
}

extension WorkoutDetail {
    func holds(_ inputs: [WorkoutSetInput]) -> Bool {
        let stored = sets.map {
            WorkoutSetInput(
                exerciseId: $0.exerciseId, setIndex: $0.setIndex, reps: $0.reps,
                weightKg: $0.weightKg, rpe: $0.rpe, isWarmup: $0.isWarmup, leftWeightKg: $0.leftWeightKg
            )
        }
        return stored.count == inputs.count && inputs.allSatisfy(stored.contains)
    }
}
