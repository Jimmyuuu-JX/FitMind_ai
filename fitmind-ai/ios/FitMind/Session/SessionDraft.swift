import Foundation

/// 进行中的训练。规则与网页版一致，见 `docs/UI_SPEC.md` 4.2.3 和 4.2.7。
struct SessionDraft: Codable, Equatable, Sendable {
    var startedAt: Date
    var exercises: [DraftExercise] = []
    var note = ""
    var rest: RestState?
    /// 用户动过任何东西；没动过的训练可以直接关掉，不用确认。
    var isTouched = false
    /// 发出过保存请求但没收到结果。服务端可能已经存下，再存之前要先查。
    var saveMayHaveLanded = false

    init(startedAt: Date) {
        // 保存时靠开始时间认出同一次训练。整秒在浮点数里是精确的，写成文字再读回来不会差一点。
        self.startedAt = Date(timeIntervalSince1970: startedAt.timeIntervalSince1970.rounded(.down))
    }
}

struct DraftExercise: Codable, Equatable, Identifiable, Sendable {
    /// 同一个动作在一次训练里只出现一次，直接用动作 id。
    var id: String
    var name: String
    var allowsBlankWeight: Bool
    var sets: [DraftSet]
    /// 上一次练这个动作的各组。
    var previous: [PreviousSet] = []
}

struct DraftSet: Codable, Equatable, Identifiable, Sendable {
    var id = UUID()
    var weightKg: Double?
    var reps: Int?
    var isWarmup = false
    var effort = Effort.normal
    var isCompleted = false
}

struct PreviousSet: Codable, Equatable, Sendable {
    var weightKg: Double
    var reps: Int
    var isWarmup: Bool
}

enum Effort: String, Codable, CaseIterable, Sendable {
    case easy, normal, hard

    var label: String {
        switch self {
        case .easy: "简单"
        case .normal: "正常"
        case .hard: "困难"
        }
    }

    var rpe: Double {
        switch self {
        case .easy: 6
        case .normal: 8
        case .hard: 9
        }
    }
}

struct RestState: Codable, Equatable, Sendable {
    static let defaultSeconds: TimeInterval = 90

    var startedAt: Date
    var endsAt: Date
    var sourceSetID: UUID

    func remaining(at now: Date) -> TimeInterval { max(0, endsAt.timeIntervalSince(now)) }

    /// 加减剩余时间。已经结束的休息不再变化。
    func adjusted(by delta: TimeInterval, now: Date) -> RestState {
        guard remaining(at: now) > 0 else { return self }
        var next = self
        next.endsAt = max(now, endsAt.addingTimeInterval(delta))
        return next
    }
}

enum SetField: String, Sendable { case weight, reps }

struct NextSet: Equatable {
    var exerciseID: String
    var exerciseName: String
    var number: Int
    var set: DraftSet

    var summary: String {
        let load = set.loadText
        return "\(exerciseName) 第 \(number) 组" + (load.isEmpty ? "" : " · \(load)")
    }
}

// MARK: - 读

extension DraftExercise {
    /// 各组按上次的数字填好；没练过就给一个空组。
    init(_ exercise: Exercise, previous: [PreviousSet] = []) {
        self.init(
            id: exercise.id, name: exercise.nameZh, allowsBlankWeight: exercise.allowsBlankWeight,
            sets: Self.sets(from: previous), previous: previous
        )
    }

    static func sets(from previous: [PreviousSet]) -> [DraftSet] {
        previous.isEmpty
            ? [DraftSet()]
            : previous.map { DraftSet(weightKg: $0.weightKg, reps: $0.reps, isWarmup: $0.isWarmup) }
    }

    func isValid(_ set: DraftSet) -> Bool {
        guard let reps = set.reps, reps > 0 else { return false }
        return set.weightKg != nil || allowsBlankWeight
    }

    var isDone: Bool { !sets.isEmpty && sets.allSatisfy(\.isCompleted) }

    /// 热身组和上次的热身组比，正式组和正式组比。
    func previousSet(at index: Int) -> PreviousSet? {
        let isWarmup = sets[index].isWarmup
        let ordinal = sets[..<index].count { $0.isWarmup == isWarmup }
        let candidates = previous.filter { $0.isWarmup == isWarmup }
        return candidates.indices.contains(ordinal) ? candidates[ordinal] : nil
    }

    /// 「上次 100 kg × 5 × 3」；各组不同就逐组列出。
    var previousSummary: String? {
        let working = previous.filter { !$0.isWarmup }
        let shown = working.isEmpty ? previous : working
        guard let first = shown.first else { return nil }
        if shown.allSatisfy({ $0.weightKg == first.weightKg && $0.reps == first.reps }) {
            return shown.count > 1 ? "\(first.loadText) × \(shown.count)" : first.loadText
        }
        return shown.map(\.loadText).joined(separator: " · ")
    }
}

extension DraftSet {
    var loadText: String {
        switch (weightKg, reps) {
        case (nil, nil): ""
        case (nil, let reps?): "× \(reps)"
        case (let weight?, nil): "\(weight.kg) kg"
        case (let weight?, let reps?): PreviousSet(weightKg: weight, reps: reps, isWarmup: isWarmup).loadText
        }
    }
}

extension PreviousSet {
    var loadText: String { weightKg == 0 ? "自重 × \(reps)" : "\(weightKg.kg) kg × \(reps)" }
}

extension Double {
    /// 去掉多余的 0：`100`、`62.5`。
    var kg: String { formatted(.number.grouping(.never).precision(.fractionLength(0...2))) }
}

extension SessionDraft {
    var totalSets: Int { exercises.reduce(0) { $0 + $1.sets.count } }
    var completedSets: Int { exercises.reduce(0) { $0 + $1.sets.count(where: \.isCompleted) } }
    var volumeKg: Double {
        exercises.flatMap(\.sets).filter(\.isCompleted).reduce(0) { $0 + ($1.weightKg ?? 0) * Double($1.reps ?? 0) }
    }

    /// 某一组之后要做的：先看同一动作里后面的组，再看后面的动作。
    func nextSet(after setID: UUID?) -> NextSet? {
        let source = exercises.firstIndex { $0.sets.contains { $0.id == setID } }
        for index in (source ?? 0)..<max(source ?? 0, exercises.count) {
            let exercise = exercises[index]
            let start = index == source ? (exercise.sets.firstIndex { $0.id == setID } ?? -1) + 1 : 0
            if let position = exercise.sets.indices.first(where: { $0 >= start && !exercise.sets[$0].isCompleted }) {
                return NextSet(
                    exerciseID: exercise.id, exerciseName: exercise.name,
                    number: position + 1, set: exercise.sets[position]
                )
            }
        }
        return nil
    }

    func makeRequest(endedAt: Date) -> CreateWorkoutRequest? {
        let sets = exercises.flatMap { exercise in
            exercise.sets
                .filter { $0.isCompleted && exercise.isValid($0) }
                .enumerated()
                .map { index, set in
                    WorkoutSetInput(
                        exerciseId: exercise.id, setIndex: index + 1, reps: set.reps ?? 0,
                        weightKg: set.weightKg ?? 0, rpe: set.effort.rpe, isWarmup: set.isWarmup
                    )
                }
        }
        guard !sets.isEmpty else { return nil }
        let minutes = Int(endedAt.timeIntervalSince(startedAt) / 60)
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        return CreateWorkoutRequest(
            performedAt: startedAt, startedAt: startedAt,
            endedAt: max(endedAt, startedAt.addingTimeInterval(1)),
            durationMinutes: minutes > 0 ? minutes : nil,
            notes: trimmed.isEmpty ? nil : trimmed, sets: sets
        )
    }
}

// MARK: - 改

extension SessionDraft {
    private func locate(_ setID: UUID) -> (exercise: Int, set: Int)? {
        for (index, exercise) in exercises.enumerated() {
            if let position = exercise.sets.firstIndex(where: { $0.id == setID }) { return (index, position) }
        }
        return nil
    }

    func set(_ setID: UUID) -> DraftSet? {
        locate(setID).map { exercises[$0.exercise].sets[$0.set] }
    }

    func exercise(owning setID: UUID) -> DraftExercise? {
        locate(setID).map { exercises[$0.exercise] }
    }

    mutating func updateSet(_ setID: UUID, _ change: (inout DraftSet) -> Void) {
        guard let at = locate(setID) else { return }
        change(&exercises[at.exercise].sets[at.set])
        let exercise = exercises[at.exercise]
        if !exercise.isValid(exercise.sets[at.set]) { exercises[at.exercise].sets[at.set].isCompleted = false }
        isTouched = true
    }

    /// 改一组的数字，同一动作里后面没打勾、同为热身或同为正式的组跟着变。清空不算新数值。
    mutating func setValue(_ value: Double?, for field: SetField, of setID: UUID) {
        func apply(_ set: inout DraftSet) {
            switch field {
            case .weight: set.weightKg = value
            case .reps: set.reps = value.map { Int($0) }
            }
        }
        updateSet(setID, apply)
        guard value != nil, let at = locate(setID) else { return }
        let isWarmup = exercises[at.exercise].sets[at.set].isWarmup
        for index in exercises[at.exercise].sets.indices.dropFirst(at.set + 1) {
            let set = exercises[at.exercise].sets[index]
            if !set.isCompleted && set.isWarmup == isWarmup { apply(&exercises[at.exercise].sets[index]) }
        }
    }

    mutating func addSet(to exerciseID: String) {
        guard let index = exercises.firstIndex(where: { $0.id == exerciseID }) else { return }
        var set = exercises[index].sets.last ?? DraftSet()
        set.id = UUID()
        set.isCompleted = false
        exercises[index].sets.append(set)
        isTouched = true
    }

    mutating func duplicateSet(_ setID: UUID) {
        guard let at = locate(setID) else { return }
        var copy = exercises[at.exercise].sets[at.set]
        copy.id = UUID()
        copy.isCompleted = false
        exercises[at.exercise].sets.insert(copy, at: at.set + 1)
        isTouched = true
    }

    mutating func removeSet(_ setID: UUID) -> Removed? {
        guard let at = locate(setID) else { return nil }
        isTouched = true
        let set = exercises[at.exercise].sets.remove(at: at.set)
        return .set(set, exerciseID: exercises[at.exercise].id, index: at.set)
    }

    mutating func removeExercise(_ exerciseID: String) -> Removed? {
        guard let index = exercises.firstIndex(where: { $0.id == exerciseID }) else { return nil }
        isTouched = true
        return .exercise(exercises.remove(at: index), index: index)
    }

    enum Removed: Equatable {
        case set(DraftSet, exerciseID: String, index: Int)
        case exercise(DraftExercise, index: Int)
    }

    mutating func restore(_ removed: Removed) {
        switch removed {
        case let .set(set, exerciseID, index):
            guard let at = exercises.firstIndex(where: { $0.id == exerciseID }) else { return }
            exercises[at].sets.insert(set, at: min(index, exercises[at].sets.count))
        case let .exercise(exercise, index):
            guard !exercises.contains(where: { $0.id == exercise.id }) else { return }
            exercises.insert(exercise, at: min(index, exercises.count))
        }
    }

    mutating func moveExercise(_ exerciseID: String, by offset: Int) {
        guard let index = exercises.firstIndex(where: { $0.id == exerciseID }),
              exercises.indices.contains(index + offset) else { return }
        exercises.swapAt(index, index + offset)
        isTouched = true
    }
}
