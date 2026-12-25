import Foundation

/// 进行中的训练。规则与网页版一致，见 `docs/UI_SPEC.md` 4.2.3 和 4.2.7。
struct SessionDraft: Codable, Equatable, Sendable {
    var startedAt: Date
    var exercises: [DraftExercise] = []
    var note = ""
    /// 照着练的那次挑过颜色，这次跟着用。
    var color: String?
    var rest: RestState?
    /// 正在练的动作；空就从头找第一组没做的。
    var focusID: String?
    /// 用户动过任何东西；没动过的训练可以直接关掉，不用确认。
    var isTouched = false
    /// 发出过保存请求但没收到结果。服务端可能已经存下，再存之前要先查。
    var saveMayHaveLanded = false
    /// 发出过保存请求之后又改了开始时间：改之前的那些。
    var formerStarts: [Date]?
    var pauses: [Pause]?

    init(startedAt: Date) {
        self.startedAt = Self.wholeSecond(startedAt)
    }

    /// 保存时靠开始时间认出同一次训练。整秒在浮点数里是精确的，写成文字再读回来不会差一点。
    static func wholeSecond(_ date: Date) -> Date {
        Date(timeIntervalSince1970: date.timeIntervalSince1970.rounded(.down))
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
    /// 加减一次多少公斤。
    var step: Double?
    var restSeconds: TimeInterval?
    /// 这次的数字为什么和上次不一样。
    var note: String?
    var adjustment: Adjustment?

    /// 按「刚才那组怎么样」调过后面的组。留着调之前的数字，改口时能从头算。
    struct Adjustment: Codable, Equatable, Sendable {
        var setID: UUID
        var before: [UUID: PreviousSet]
        var note: String?
    }
}

struct DraftSet: Codable, Equatable, Identifiable, Sendable {
    var id = UUID()
    var weightKg: Double?
    var reps: Int?
    var isWarmup = false
    var effort = Effort.normal
    var isCompleted = false
    var completedAt: Date?
    /// 原定做几次；做少了才知道没做满。
    var goalReps: Int?
    /// 用户答过「刚才那组怎么样」。
    var isRated: Bool?
}

struct PreviousSet: Codable, Equatable, Sendable {
    var weightKg: Double
    var reps: Int
    var isWarmup: Bool
    var rpe: Double?
}

enum Effort: String, Codable, CaseIterable, Sendable {
    case easy, normal, hard

    var label: String {
        switch self {
        case .easy: "轻松"
        case .normal: "正好"
        case .hard: "吃力"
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
    var setID: UUID
    var exerciseID: String
    var exerciseName: String
    /// 「第 2 组」或「热身」。
    var label: String
    /// 「第 2 组，共 4 组」
    var position: String
    var set: DraftSet
    var isValid: Bool

    var summary: String {
        let load = set.loadText
        return "\(exerciseName) \(label)" + (load.isEmpty ? "" : " · \(load)")
    }
}

// MARK: - 读

extension DraftExercise {
    /// 各组的数字按以前练的定好；没练过就给三个空组，填了第一组后面跟着填。
    init(_ exercise: Exercise, history: [PastSession] = [], now: Date = .now) {
        let step = exercise.loadStep
        let plan = LoadRule.opening(history: history, step: step, now: now)
        self.init(
            id: exercise.id, name: exercise.nameZh, allowsBlankWeight: exercise.allowsBlankWeight,
            sets: Self.sets(from: plan.sets), previous: history.first?.sets ?? [], step: step,
            restSeconds: exercise.defaultRestSeconds, note: plan.note
        )
    }

    static func sets(from planned: [PreviousSet]) -> [DraftSet] {
        planned.isEmpty
            ? [DraftSet(), DraftSet(), DraftSet()]
            : planned.map {
                DraftSet(weightKg: $0.weightKg, reps: $0.reps, isWarmup: $0.isWarmup, goalReps: $0.reps)
            }
    }

    /// 不要这次的调整，照上次的来。
    mutating func repeatPrevious() {
        sets = Self.sets(from: previous)
        note = nil
    }

    /// 最重那组做多少，给今天页一眼看的。
    var topLoad: String? {
        let working = sets.filter { !$0.isWarmup && $0.reps != nil }
        return working.max { ($0.weightKg ?? 0) < ($1.weightKg ?? 0) }?.loadText
    }

    var plannedSummary: String? {
        // 次数定了、重量还没有的，别写成自重。
        if !allowsBlankWeight, sets.allSatisfy({ $0.weightKg == nil }), let reps = sets.first?.reps {
            return "\(sets.count) 组 × \(reps)，重量边练边定"
        }
        let planned = sets.compactMap { set in
            set.reps.map { PreviousSet(weightKg: set.weightKg ?? 0, reps: $0, isWarmup: set.isWarmup) }
        }
        return Self.summary(of: planned)
    }

    func isValid(_ set: DraftSet) -> Bool {
        guard let reps = set.reps, reps > 0 else { return false }
        return set.weightKg != nil || allowsBlankWeight
    }

    var isDone: Bool { !sets.isEmpty && sets.allSatisfy(\.isCompleted) }

    /// 正式组从 1 数起，热身不占号，和训练详情里一样。
    func number(at index: Int) -> Int? {
        sets[index].isWarmup ? nil : sets[...index].count { !$0.isWarmup }
    }

    func label(at index: Int) -> String { number(at: index).map { "第 \($0) 组" } ?? "热身" }

    func position(at index: Int) -> String {
        label(at: index) + (sets[index].isWarmup ? "" : "，共 \(sets.count { !$0.isWarmup }) 组")
    }

    /// 热身组和上次的热身组比，正式组和正式组比。
    func previousSet(at index: Int) -> PreviousSet? {
        let isWarmup = sets[index].isWarmup
        let ordinal = sets[..<index].count { $0.isWarmup == isWarmup }
        let candidates = previous.filter { $0.isWarmup == isWarmup }
        return candidates.indices.contains(ordinal) ? candidates[ordinal] : nil
    }

    /// 「上次 100 kg × 5 × 3」；各组不同就逐组列出。
    var previousSummary: String? { Self.summary(of: previous) }

    private static func summary(of sets: [PreviousSet]) -> String? { sets.summary }
}

extension [PreviousSet] {
    /// 「100 kg × 5 × 3」；各组不同就逐组列出。有正式组就不写热身。
    var summary: String? {
        let working = filter { !$0.isWarmup }
        let shown = working.isEmpty ? self : working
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

    /// 做完一组后这么久没动静，多半是练完忘了点完成。
    static let idleLimit: TimeInterval = 30 * 60

    var lastSetAt: Date? {
        // 重新计时之前做的不算。
        exercises.flatMap(\.sets).filter(\.isCompleted).compactMap(\.completedAt).filter { $0 >= startedAt }.max()
    }

    /// 练完忘了点完成：最后一组的时间。还在练就是空的；停着的时间不算。
    func idleSince(_ now: Date) -> Date? {
        lastSetAt.flatMap { activeSeconds(from: $0, to: now) > Self.idleLimit ? $0 : nil }
    }

    /// 接下来要做的一组：先把正在练的动作做完，再往后找，最后回头补前面漏的。
    var current: NextSet? {
        let start = exercises.firstIndex { $0.id == focusID } ?? 0
        for offset in exercises.indices {
            let exercise = exercises[(start + offset) % exercises.count]
            guard let index = exercise.sets.firstIndex(where: { !$0.isCompleted }) else { continue }
            let set = exercise.sets[index]
            return NextSet(
                setID: set.id, exerciseID: exercise.id, exerciseName: exercise.name, label: exercise.label(at: index),
                position: exercise.position(at: index), set: set, isValid: exercise.isValid(set)
            )
        }
        return nil
    }

    /// 练完就把下次定好：这次做的加上之前那次，按同一套规则算。
    func nextTimes(now: Date) -> [SessionStore.NextTime] {
        exercises.compactMap { exercise in
            let done = exercise.done
            guard done.contains(where: { !$0.isWarmup }) else { return nil }
            var history = [PastSession(date: now, sets: done)]
            if !exercise.previous.isEmpty { history.append(PastSession(date: now, sets: exercise.previous)) }
            let plan = LoadRule.opening(history: history, step: exercise.step ?? 2.5, now: now)
            guard let top = plan.sets.filter({ !$0.isWarmup }).max(by: { $0.weightKg < $1.weightKg }) else { return nil }
            return .init(id: exercise.id, name: exercise.name, load: top.loadText, note: plan.note, gain: exercise.gain)
        }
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
        let minutes = Int(activeSeconds(from: startedAt, to: endedAt) / 60)
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        return CreateWorkoutRequest(
            performedAt: startedAt, startedAt: startedAt,
            endedAt: max(endedAt, startedAt.addingTimeInterval(1)),
            durationMinutes: minutes > 0 ? minutes : nil,
            notes: trimmed.isEmpty ? nil : trimmed, color: color, sets: sets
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
        guard let at = locate(setID) else { return }
        let set = exercises[at.exercise].sets[at.set]
        exercises[at.exercise].note = nil
        // 做完了再改次数，是在报实际做了几个，不动后面的安排；答过感觉的按新次数重算。
        if value != nil, field == .reps, set.isCompleted {
            if set.isRated == true { rate(setID, as: set.effort) }
            return
        }
        // 用户自己定了数字，之前替他调的就不再提。
        exercises[at.exercise].adjustment = nil
        guard value != nil else { return }
        let isWarmup = exercises[at.exercise].sets[at.set].isWarmup
        for index in exercises[at.exercise].sets.indices.dropFirst(at.set + 1) {
            let set = exercises[at.exercise].sets[index]
            if !set.isCompleted && set.isWarmup == isWarmup { apply(&exercises[at.exercise].sets[index]) }
        }
    }

    /// 做完一组：打勾、记住在练哪个动作、开始休息。全部做完就不用歇了。停着的时候做完一组，就是接着练了。
    mutating func complete(_ setID: UUID, now: Date) {
        guard let at = locate(setID), exercises[at.exercise].isValid(exercises[at.exercise].sets[at.set]) else { return }
        unpause(now: now)
        updateSet(setID) { set in
            set.isCompleted = true
            set.completedAt = now
        }
        focusID = exercises[at.exercise].id
        let usual = exercises[at.exercise].restSeconds ?? RestState.defaultSeconds
        let seconds = exercises[at.exercise].sets[at.set].isWarmup ? min(usual, LoadRule.warmupRest) : usual
        rest = current == nil ? nil : RestState(
            startedAt: now, endsAt: now.addingTimeInterval(seconds), sourceSetID: setID
        )
    }

    /// 刚做完、还能问一句「怎么样」的那组。热身不问。
    var ratable: DraftSet? {
        rest.flatMap { set($0.sourceSetID) }.flatMap { $0.isCompleted && !$0.isWarmup ? $0 : nil }
    }

    /// 按感觉调同一动作后面的组：轻松就加一点，没做满就减一点，吃力但做满了就多歇会儿。
    mutating func rate(_ setID: UUID, as effort: Effort) {
        guard let at = locate(setID) else { return }
        var exercise = exercises[at.exercise]
        let wasHard = exercise.sets[at.set].isRated == true && exercise.sets[at.set].effort == .hard
        exercise.sets[at.set].effort = effort
        exercise.sets[at.set].isRated = true
        if rest?.sourceSetID == setID, wasHard != (effort == .hard) {
            rest?.endsAt += effort == .hard ? LoadRule.extraRestWhenHard : -LoadRule.extraRestWhenHard
        }

        let open = exercise.sets.indices.filter { index in
            index > at.set && !exercise.sets[index].isCompleted && !exercise.sets[index].isWarmup
        }
        var before = exercise.adjustment?.setID == setID ? exercise.adjustment?.before ?? [:] : [:]
        for index in open where before[exercise.sets[index].id] == nil {
            guard let reps = exercise.sets[index].reps else { continue }
            before[exercise.sets[index].id] = PreviousSet(weightKg: exercise.sets[index].weightKg ?? 0, reps: reps, isWarmup: false)
        }
        let targets = open.filter { before[exercise.sets[$0].id] != nil }
        let base = targets.compactMap { before[exercise.sets[$0].id] }
        let step = exercise.step ?? 2.5
        let done = exercise.sets[at.set]
        var next = base
        var note: String?
        switch effort {
        case .normal: break
        case .easy:
            if let lightest = base.map(\.weightKg).min(), lightest > (done.weightKg ?? 0) {
                note = "后面本来就会加重"
            } else if let raised = LoadRule.raise(base, step: step) { (next, note) = (raised.sets, "刚才轻松，\(raised.change)") }
        case .hard:
            let isShort = (done.reps ?? 0) < (done.goalReps ?? 0)
            if isShort, base.allSatisfy({ $0.weightKg > step }) {
                next = zip(targets, base).map { index, planned in
                    PreviousSet(
                        weightKg: planned.weightKg - step, reps: exercise.sets[index].goalReps ?? planned.reps, isWarmup: false
                    )
                }
                note = "刚才没做满，减 \(step.kg) kg"
            } else {
                note = "重量不变，多歇 \(Int(LoadRule.extraRestWhenHard)) 秒"
            }
        }
        for (index, value) in zip(targets, next) {
            // 自重动作原来没填重量的，继续空着。
            if exercise.sets[index].weightKg != nil { exercise.sets[index].weightKg = value.weightKg }
            exercise.sets[index].reps = value.reps
        }
        exercise.adjustment = .init(setID: setID, before: before, note: open.isEmpty ? nil : note)
        exercises[at.exercise] = exercise
    }

    /// 器械被人占着：先练后面一个动作，这个排到它后面。
    mutating func postpone(_ exerciseID: String) {
        guard let index = exercises.firstIndex(where: { $0.id == exerciseID }) else { return }
        guard let next = exercises.indices.first(where: { $0 > index && !exercises[$0].isDone })
            ?? exercises.indices.first(where: { $0 < index && !exercises[$0].isDone }) else { return }
        focusID = exercises[next].id
        if next > index { exercises.insert(exercises.remove(at: index), at: next) }
        isTouched = true
    }

    mutating func addSet(to exerciseID: String) {
        guard let index = exercises.firstIndex(where: { $0.id == exerciseID }) else { return }
        var set = exercises[index].sets.last ?? DraftSet()
        set.id = UUID()
        set.isCompleted = false
        set.isRated = nil
        exercises[index].sets.append(set)
        isTouched = true
    }

    mutating func duplicateSet(_ setID: UUID) {
        guard let at = locate(setID) else { return }
        var copy = exercises[at.exercise].sets[at.set]
        copy.id = UUID()
        copy.isCompleted = false
        copy.isRated = nil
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
