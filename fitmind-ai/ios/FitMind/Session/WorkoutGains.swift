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
        (id, name, load) = (exercise.id, exercise.name, best.loadText(exercise.loadUnit))
    }
}

extension PreviousSet {
    /// Epley 公式，和服务端算法相同。
    var estimatedOneRepMax: Double { heavierKg * (1 + Double(reps) / 30) }
    var volumeKg: Double { totalKg * Double(reps) }
}

extension DraftExercise {
    /// 会存下来的组。
    var done: [PreviousSet] {
        sets.filter { $0.isCompleted && isValid($0) }.map {
            PreviousSet(weightKg: $0.weightKg ?? 0, reps: $0.reps ?? 0, isWarmup: $0.isWarmup, rpe: $0.effort.rpe, leftKg: $0.leftKg)
        }
    }

    /// 最重那组比上次好在哪；没更好就是空的。
    var gain: String? {
        func top(_ sets: [PreviousSet]) -> PreviousSet? {
            sets.filter { !$0.isWarmup }.max { ($0.heavierKg, $0.reps) < ($1.heavierKg, $1.reps) }
        }
        guard let now = top(done), let before = top(previous) else { return nil }
        let heavier = loadUnit.value(now.heavierKg) - loadUnit.value(before.heavierKg)
        if heavier > 0 { return "比上次重 \(heavier.kg) \(loadUnit.rawValue)" }
        if heavier == 0, now.reps > before.reps { return "比上次多 \(now.reps - before.reps) 次" }
        return nil
    }
}

extension SessionDraft {
    /// 只比两次都练了的动作：换了动作、多练了动作都不算进步。
    var comparison: String? {
        let shared = exercises.filter { !$0.done.isEmpty && !$0.previous.isEmpty }
        // 一次分了左右、一次没分，就都只算一边，免得凭空多出一倍。
        func volume(_ sets: KeyPath<DraftExercise, [PreviousSet]>) -> Double {
            shared.reduce(0) { total, exercise in
                let isAlike = exercise.done.contains { $0.leftKg != nil } == exercise.previous.contains { $0.leftKg != nil }
                return total + exercise[keyPath: sets].reduce(0) { $0 + (isAlike ? $1.volumeKg : $1.heavierKg * Double($1.reps)) }
            }
        }
        let before = volume(\.previous)
        guard before > 0 else { return nil }
        let delta = volume(\.done) - before
        let subject = shared.count == exercises.count { !$0.done.isEmpty } ? "" : "同样的动作，"
        if abs(delta) < 1 { return "\(subject)和上次一样多" }
        return "\(subject)比上次\(delta > 0 ? "多" : "少") \(tonnage(abs(delta)))"
    }
}
