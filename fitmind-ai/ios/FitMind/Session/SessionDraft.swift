import Foundation

/// 进行中的训练。规则与网页版一致，见 `docs/UI_SPEC.md` 4.2.3 和 4.2.7。
struct SessionDraft: Codable, Equatable, Sendable {
    var startedAt: Date
    var exercises: [DraftExercise] = []
    var note = ""
    /// 这次训练叫什么。照着练的那次有名字，这次跟着叫。
    var name: String?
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
    /// 用哪个单位看和填，空就是公斤。
    var unit: LoadUnit?
    /// 左右分开记。
    var isSplit: Bool?

    /// 按「刚才那组怎么样」调过后面的组。留着调之前的数字，改口时能从头算。
    struct Adjustment: Codable, Equatable, Sendable {
        var setID: UUID
        var before: [UUID: PreviousSet]
        var note: String?
    }
}

struct DraftSet: Codable, Equatable, Identifiable, Sendable {
    var id = UUID()
    /// 左右分开记时是右边的。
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
    /// 只有左右分开记时才有。
    var leftKg: Double?
}

struct PreviousSet: Codable, Equatable, Sendable {
    var weightKg: Double
    var reps: Int
    var isWarmup: Bool
    var rpe: Double?
    /// 只有左右分开记的才有，这时 `weightKg` 是右边的。
    var leftKg: Double?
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

    /// 存着的强度读回来，分界和网页版一样。
    init?(rpe: Double?) {
        guard let rpe else { return nil }
        self = rpe <= 6 ? .easy : rpe >= 9 ? .hard : .normal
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

enum SetField: String, Sendable {
    /// `weight` 在左右分开记时是右边。
    case left, weight, reps

    static func all(isSplit: Bool) -> [SetField] { isSplit ? [.left, .weight, .reps] : [.weight, .reps] }

    func name(isSplit: Bool) -> String {
        switch self {
        case .left: "左边重量"
        case .weight: isSplit ? "右边重量" : "重量"
        case .reps: "次数"
        }
    }

    func next(isSplit: Bool) -> SetField {
        let all = Self.all(isSplit: isSplit)
        return all[((all.firstIndex(of: self) ?? 0) + 1) % all.count]
    }
}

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
    var unit = LoadUnit.kg
    var isSplit = false

    var loadText: String { self.set.loadText(unit) }

    var summary: String {
        let load = loadText
        return "\(exerciseName) \(label)" + (load.isEmpty ? "" : " · \(load)")
    }
}

// MARK: - 读

extension DraftExercise {
    /// 各组的数字按以前练的定好；没练过就给三组，次数先写 10，重量填了第一组后面跟着填。
    init(_ exercise: Exercise, history: [PastSession] = [], unit: LoadUnit = .kg, now: Date = .now) {
        let step = exercise.loadStep
        let plan = LoadRule.opening(history: history, step: Self.amount(step, in: unit), unit: unit, now: now)
        self.init(
            id: exercise.id, name: exercise.nameZh, allowsBlankWeight: exercise.allowsBlankWeight,
            sets: Self.sets(from: plan.sets), previous: history.first?.sets ?? [], step: step,
            restSeconds: exercise.defaultRestSeconds, note: plan.note, unit: unit
        )
        // 上次左右分开记的，这次也分开。
        if previous.contains(where: { $0.leftKg != nil }) { split(true) }
    }

    var loadUnit: LoadUnit { unit ?? .kg }
    var isSided: Bool { isSplit == true }
    /// 加减一次多少，按现在的单位。
    var stepAmount: Double { Self.amount(step ?? 2.5, in: loadUnit) }

    /// 磅的插片和杠铃片都是 5 磅起，插片器械一格 10 磅。
    private static func amount(_ step: Double, in unit: LoadUnit) -> Double {
        unit == .kg ? step : step >= 5 ? 10 : 5
    }

    /// 分开时两边先一样重；合回去留右边的。
    mutating func split(_ isOn: Bool) {
        isSplit = isOn
        for index in sets.indices { sets[index].leftKg = isOn ? sets[index].leftKg ?? sets[index].weightKg : nil }
    }

    static let firstTimeReps = 10

    static func sets(from planned: [PreviousSet]) -> [DraftSet] {
        planned.isEmpty
            ? (0..<3).map { _ in DraftSet(reps: firstTimeReps) }
            : planned.map {
                DraftSet(weightKg: $0.weightKg, reps: $0.reps, isWarmup: $0.isWarmup, goalReps: $0.reps, leftKg: $0.leftKg)
            }
    }

    /// 不要这次的调整，照上次的来。
    mutating func repeatPrevious() {
        sets = Self.sets(from: LoadRule.refilled(previous))
        note = nil
        if isSided { split(true) }
    }

    /// 最重那组做多少，给今天页一眼看的。
    var topLoad: String? {
        let working = sets.filter { !$0.isWarmup && $0.reps != nil }
        return working.max { $0.heavierKg < $1.heavierKg }?.loadText(loadUnit)
    }

    var plannedSummary: String? {
        // 次数定了、重量还没有的，别写成自重。
        if !allowsBlankWeight, sets.allSatisfy({ $0.weightKg == nil }), let reps = sets.first?.reps {
            return "\(sets.count) 组 × \(reps)，重量边练边定"
        }
        let planned = sets.compactMap { set in
            set.reps.map { PreviousSet(weightKg: set.weightKg ?? 0, reps: $0, isWarmup: set.isWarmup, leftKg: set.leftKg) }
        }
        return planned.summary(loadUnit)
    }

    func isValid(_ set: DraftSet) -> Bool {
        guard let reps = set.reps, reps > 0 else { return false }
        return allowsBlankWeight || set.weightKg != nil && (!isSided || set.leftKg != nil)
    }

    var isDone: Bool { !sets.isEmpty && sets.allSatisfy(\.isCompleted) }

    /// 正式组从 1 数起，热身不占号，和训练详情里一样。
    func number(at index: Int) -> Int? {
        sets[index].isWarmup ? nil : sets[...index].count { !$0.isWarmup }
    }

    fileprivate func page(at index: Int) -> NextSet {
        NextSet(
            setID: sets[index].id, exerciseID: id, exerciseName: name, label: label(at: index),
            position: position(at: index), set: sets[index], isValid: isValid(sets[index]), unit: loadUnit, isSplit: isSided
        )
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

    /// 「100 kg × 5 × 3」
    var previousSummary: String? { previous.summary(loadUnit) }
}

extension [PreviousSet] {
    /// 「100 kg × 5 × 3」；次数不同写「100 kg × 5/5/4」，换了重量另起一段。有正式组就不写热身。
    func summary(_ unit: LoadUnit) -> String? {
        let working = filter { !$0.isWarmup }
        var runs: [[PreviousSet]] = []
        for set in working.isEmpty ? self : working {
            if let last = runs.last?.last, last.weightKg == set.weightKg, last.leftKg == set.leftKg {
                runs[runs.count - 1].append(set)
            } else {
                runs.append([set])
            }
        }
        guard !runs.isEmpty else { return nil }
        return runs.map { run in
            if run.count > 1, run.allSatisfy({ $0.reps == run[0].reps }) { return "\(run[0].loadText(unit)) × \(run.count)" }
            return ([run[0].loadText(unit)] + run.dropFirst().map { "\($0.reps)" }).joined(separator: "/")
        }.joined(separator: " · ")
    }
}

extension DraftSet {
    /// 照这组的数字再来一组，还没做。
    var again: DraftSet { DraftSet(weightKg: weightKg, reps: reps, isWarmup: isWarmup, goalReps: reps, leftKg: leftKg) }

    var heavierKg: Double { max(weightKg ?? 0, leftKg ?? 0) }
    var totalKg: Double { (weightKg ?? 0) + (leftKg ?? 0) }

    /// 地方窄的时候用，两边不一样重就写「45/40 × 8」。
    func shortLoadText(_ unit: LoadUnit) -> String {
        guard let leftKg, let weightKg, let reps, leftKg != weightKg else { return loadText(unit) }
        return "\(unit.number(leftKg))/\(unit.number(weightKg)) × \(reps)"
    }

    func loadText(_ unit: LoadUnit) -> String {
        switch (weightKg, reps) {
        case (nil, nil): ""
        case (nil, let reps?): "× \(reps)"
        case (let weight?, nil): PreviousSet(weightKg: weight, reps: 0, isWarmup: isWarmup, leftKg: leftKg).weightText(unit)
        case (let weight?, let reps?):
            PreviousSet(weightKg: weight, reps: reps, isWarmup: isWarmup, leftKg: leftKg).loadText(unit)
        }
    }
}

extension PreviousSet {
    /// 两边不一样时按重的那边算。
    var heavierKg: Double { max(weightKg, leftKg ?? 0) }
    var lighterKg: Double { min(weightKg, leftKg ?? weightKg) }
    var totalKg: Double { weightKg + (leftKg ?? 0) }

    /// 「40 kg」「每边 40 kg」「左 45 右 40 kg」
    func weightText(_ unit: LoadUnit) -> String {
        guard let leftKg else { return unit.text(weightKg) }
        return leftKg == weightKg ? "每边 \(unit.text(weightKg))" : "左 \(unit.number(leftKg)) 右 \(unit.text(weightKg))"
    }

    func loadText(_ unit: LoadUnit) -> String { "\(totalKg == 0 ? "自重" : weightText(unit)) × \(reps)" }

    /// 分开记的，两边一起变。
    func changingWeight(_ change: (Double) -> Double) -> PreviousSet {
        var next = self
        next.weightKg = change(weightKg)
        next.leftKg = leftKg.map(change)
        return next
    }
}

extension Double {
    /// 去掉多余的 0：`100`、`62.5`。
    var kg: String { formatted(.number.grouping(.never).precision(.fractionLength(0...2))) }
}

extension SessionDraft {
    var totalSets: Int { exercises.reduce(0) { $0 + $1.sets.count } }
    var completedSets: Int { exercises.reduce(0) { $0 + $1.sets.count(where: \.isCompleted) } }
    var volumeKg: Double {
        exercises.flatMap(\.sets).filter(\.isCompleted).reduce(0) { $0 + $1.totalKg * Double($1.reps ?? 0) }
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
            return exercise.page(at: index)
        }
        return nil
    }

    /// 主画面显示哪一组：正在改哪组就是哪组，平时是接下来要做的。
    func shown(editing setID: UUID?) -> NextSet? {
        if let setID, let at = locate(setID) { return exercises[at.exercise].page(at: at.set) }
        return current
    }

    /// 刚做完的那组：能改、能撤回。歇完了就不再提；最后一组做完不用歇，一直留着。
    var justDone: DraftSet? {
        if let rest { return set(rest.sourceSetID).flatMap { $0.isCompleted ? $0 : nil } }
        guard current == nil else { return nil }
        return exercises.flatMap(\.sets).filter(\.isCompleted).max { ($0.completedAt ?? .distantPast) < ($1.completedAt ?? .distantPast) }
    }

    /// 「再来一组」加给谁：刚做完一整个动作时是它，不然就是正在练的。
    var extraSetExercise: DraftExercise? {
        if let done = justDone.flatMap({ exercise(owning: $0.id) }), done.isDone { return done }
        return current.flatMap { next in exercises.first { $0.id == next.exerciseID } }
    }

    /// 练完就把下次定好：这次做的加上之前那次，按同一套规则算。
    func nextTimes(now: Date) -> [SessionStore.NextTime] {
        exercises.compactMap { exercise in
            let done = exercise.done
            guard done.contains(where: { !$0.isWarmup }) else { return nil }
            var history = [PastSession(date: now, sets: done)]
            if !exercise.previous.isEmpty { history.append(PastSession(date: now, sets: exercise.previous)) }
            let plan = LoadRule.opening(history: history, step: exercise.stepAmount, unit: exercise.loadUnit, now: now)
            guard let top = plan.sets.filter({ !$0.isWarmup }).max(by: { $0.heavierKg < $1.heavierKg }) else { return nil }
            return .init(id: exercise.id, name: exercise.name, load: top.loadText(exercise.loadUnit), note: plan.note, gain: exercise.gain)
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
                        weightKg: set.weightKg ?? 0, rpe: set.effort.rpe, isWarmup: set.isWarmup,
                        leftWeightKg: exercise.isSided && set.totalKg > 0 ? set.leftKg ?? 0 : nil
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
            name: WorkoutName.trimmed(name ?? ""), notes: trimmed.isEmpty ? nil : trimmed, color: color, sets: sets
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
    /// - Parameter bothSides: 左右分开记时，另一边也改成一样的。
    mutating func setValue(_ value: Double?, for field: SetField, of setID: UUID, bothSides: Bool = false) {
        func apply(_ set: inout DraftSet) {
            switch field {
            case .left, .weight:
                if field == .left || bothSides { set.leftKg = value }
                if field == .weight || bothSides { set.weightKg = value }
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
    var ratable: DraftSet? { justDone.flatMap { $0.isWarmup ? nil : $0 } }

    /// 当作没做过：不歇了，按那组的感觉替后面调过的数字也退回去。
    mutating func uncomplete(_ setID: UUID) {
        guard let at = locate(setID) else { return }
        updateSet(setID) { set in
            set.isCompleted = false
            set.completedAt = nil
            if set.isRated == true { set.effort = .normal }
            set.isRated = nil
        }
        if rest?.sourceSetID == setID { rest = nil }
        guard let adjustment = exercises[at.exercise].adjustment, adjustment.setID == setID else { return }
        for index in exercises[at.exercise].sets.indices {
            let set = exercises[at.exercise].sets[index]
            guard !set.isCompleted, let before = adjustment.before[set.id] else { continue }
            if set.weightKg != nil { exercises[at.exercise].sets[index].weightKg = before.weightKg }
            if set.leftKg != nil { exercises[at.exercise].sets[index].leftKg = before.leftKg }
            exercises[at.exercise].sets[index].reps = before.reps
        }
        exercises[at.exercise].adjustment = nil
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
            before[exercise.sets[index].id] = PreviousSet(
                weightKg: exercise.sets[index].weightKg ?? 0, reps: reps, isWarmup: false, leftKg: exercise.sets[index].leftKg
            )
        }
        let targets = open.filter { before[exercise.sets[$0].id] != nil }
        let base = targets.compactMap { before[exercise.sets[$0].id] }
        let (step, unit) = (exercise.stepAmount, exercise.loadUnit)
        let done = exercise.sets[at.set]
        var next = base
        var note: String?
        switch effort {
        case .normal: break
        case .easy:
            if let lightest = base.map(\.heavierKg).min(), lightest > done.heavierKg {
                note = "后面本来就会加重"
            } else if let raised = LoadRule.raise(base, step: step, unit: unit) { (next, note) = (raised.sets, "刚才轻松，\(raised.change)") }
        case .hard:
            let isShort = (done.reps ?? 0) < (done.goalReps ?? 0)
            if isShort, base.allSatisfy({ unit.value($0.lighterKg) > step }) {
                next = zip(targets, base).map { index, planned in
                    var lighter = planned.changingWeight { unit.adding(-step, to: $0) }
                    lighter.reps = exercise.sets[index].goalReps ?? planned.reps
                    return lighter
                }
                note = "刚才没做满，减 \(step.kg) \(unit.rawValue)"
            } else {
                note = "重量不变，多歇 \(Int(LoadRule.extraRestWhenHard)) 秒"
            }
        }
        for (index, value) in zip(targets, next) {
            // 自重动作原来没填重量的，继续空着。
            if exercise.sets[index].weightKg != nil { exercise.sets[index].weightKg = value.weightKg }
            if exercise.sets[index].leftKg != nil { exercise.sets[index].leftKg = value.leftKg }
            exercise.sets[index].reps = value.reps
        }
        exercise.adjustment = .init(setID: setID, before: before, note: open.isEmpty ? nil : note)
        exercises[at.exercise] = exercise
    }

    /// 只是换个单位看，重量本身不变。写着旧单位的说明就不留了。
    mutating func setUnit(_ unit: LoadUnit, of exerciseID: String) {
        guard let index = exercises.firstIndex(where: { $0.id == exerciseID }), exercises[index].loadUnit != unit else { return }
        exercises[index].unit = unit
        exercises[index].note = nil
        exercises[index].adjustment?.note = nil
    }

    mutating func setSplit(_ isOn: Bool, of exerciseID: String) {
        guard let index = exercises.firstIndex(where: { $0.id == exerciseID }), exercises[index].isSided != isOn else { return }
        exercises[index].split(isOn)
        // 调之前的数字里没有左边，改口时不能再从那里算。
        exercises[index].adjustment = nil
        isTouched = true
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
        let last = exercises[index].sets.last ?? DraftSet(reps: DraftExercise.firstTimeReps)
        exercises[index].sets.append(last.again)
        isTouched = true
    }

    /// 做完了还想多做一组：加在最后，接着就练它。
    mutating func addExtraSet(to exerciseID: String) {
        addSet(to: exerciseID)
        focusID = exerciseID
    }

    mutating func duplicateSet(_ setID: UUID) {
        guard let at = locate(setID) else { return }
        exercises[at.exercise].sets.insert(exercises[at.exercise].sets[at.set].again, at: at.set + 1)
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
