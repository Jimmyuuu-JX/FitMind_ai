import Foundation

/// 新纪录：这次的估算 1RM 或最重一组高过以前每一次。规则同 `client/src/features/training/finish-summary-model.ts`。
struct NewRecord: Equatable, Identifiable, Sendable {
    static let limit = 3

    var id: String
    var name: String
    var load: String

    init?(exercise: DraftExercise, sessions: [ExerciseProgressResponse.Session], workoutID: String) {
        guard let current = sessions.first(where: { $0.workoutId == workoutID }) else { return nil }
        let others = sessions.filter { $0.workoutId != workoutID }
        func beats(_ value: KeyPath<ExerciseProgressResponse.Session, Double?>) -> Bool {
            guard let mine = current[keyPath: value], let best = others.compactMap({ $0[keyPath: value] }).max() else { return false }
            return mine > best
        }
        guard beats(\.estimatedOneRepMaxKg) || beats(\.maxWeightKg) else { return nil }
        let best = exercise.done.max { $0.estimatedOneRepMax < $1.estimatedOneRepMax }
        guard let best else { return nil }
        (id, name, load) = (exercise.id, exercise.name, best.loadText)
    }
}

extension PreviousSet {
    /// Epley 公式，和服务端算法相同。
    var estimatedOneRepMax: Double { weightKg * (1 + Double(reps) / 30) }
    var volumeKg: Double { weightKg * Double(reps) }
}

extension DraftExercise {
    /// 会存下来的组。
    var done: [PreviousSet] {
        sets.filter { $0.isCompleted && isValid($0) }.map {
            PreviousSet(weightKg: $0.weightKg ?? 0, reps: $0.reps ?? 0, isWarmup: $0.isWarmup, rpe: $0.effort.rpe)
        }
    }

    /// 最重那组比上次好在哪；没更好就是空的。
    var gain: String? {
        func top(_ sets: [PreviousSet]) -> PreviousSet? {
            sets.filter { !$0.isWarmup }.max { ($0.weightKg, $0.reps) < ($1.weightKg, $1.reps) }
        }
        guard let now = top(done), let before = top(previous) else { return nil }
        if now.weightKg > before.weightKg { return "比上次重 \((now.weightKg - before.weightKg).kg) kg" }
        if now.weightKg == before.weightKg, now.reps > before.reps { return "比上次多 \(now.reps - before.reps) 次" }
        return nil
    }
}

extension SessionDraft {
    /// 只比两次都练了的动作：换了动作、多练了动作都不算进步。
    var comparison: String? {
        let shared = exercises.filter { !$0.done.isEmpty && !$0.previous.isEmpty }
        let before = shared.flatMap(\.previous).reduce(0) { $0 + $1.volumeKg }
        guard before > 0 else { return nil }
        let delta = shared.flatMap(\.done).reduce(0) { $0 + $1.volumeKg } - before
        let subject = shared.count == exercises.count { !$0.done.isEmpty } ? "" : "同样的动作，"
        if abs(delta) < 1 { return "\(subject)和上次一样多" }
        return "\(subject)比上次\(delta > 0 ? "多" : "少") \(tonnage(abs(delta)))"
    }
}
