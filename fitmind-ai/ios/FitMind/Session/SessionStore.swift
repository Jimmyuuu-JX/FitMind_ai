import Foundation
import Observation

@MainActor @Observable
final class SessionStore {
    struct Cell: Hashable {
        var setID: UUID
        var field: SetField
    }

    struct Notice: Equatable, Identifiable {
        let id = UUID()
        var text: String
        var undo: SessionDraft.Removed?
        /// 说错或听错时整个退回去。
        var before: SessionDraft?
        var isError = false
    }

    struct Summary: Equatable {
        var duration: TimeInterval
        /// 忘了点完成时，时长算到这里。
        var countedUntil: Date?
        var sets: Int
        var volumeKg: Double
        var skippedSets: Int
        /// 「比上次多 320 kg」；没有能比的就是空的。
        var comparison: String?
        var records: [NewRecord] = []
        /// 每个动作下次做多少。
        var next: [NextTime]
    }

    struct NextTime: Equatable, Identifiable {
        var id: String
        var name: String
        var load: String
        var note: String?
        /// 这次比上次好在哪。
        var gain: String?
    }

    struct Preparation: Equatable {
        /// 照着哪次练；空的话自己选动作。
        var workoutID: String?
        /// 照着教练的安排练。
        var advice: CoachAnswer.Workout?
    }

    enum SaveState: Equatable { case idle, saving }

    private(set) var draft: SessionDraft?
    private(set) var saveState = SaveState.idle
    private(set) var summary: Summary?
    private(set) var preparation: Preparation?
    private(set) var isRestFinished = false
    var notice: Notice?
    /// 正在用底部拨盘调的格子。
    var editing: Cell? { didSet { if editing != oldValue { movesBothSides = canMoveBothSides } } }
    /// 左右本来一样重时，调左边右边跟着变；单独调过右边以后就各调各的。
    private(set) var movesBothSides = false
    var isPresented = false

    // 触感反馈的触发器：数值一变就震一次。
    private(set) var startedTick = 0
    private(set) var completedTick = 0
    private(set) var ratedTick = 0
    private(set) var rejectedTick = 0

    private let file: DraftFile
    private let library: WorkoutLibrary
    private let saver: WorkoutSaver
    private let alerts: RestAlerts?
    private let onUnauthorized: () -> Void
    /// 大按钮上一次在手指底下换意思的时间：点了它，或者休息自己结束。
    private var mainActionSince = Date.distantPast
    private var pendingWrite: Task<Void, Never>?
    private var restEnd: Task<Void, Never>?

    init(
        file: DraftFile, library: WorkoutLibrary, saver: WorkoutSaver,
        alerts: RestAlerts?, onUnauthorized: @escaping () -> Void
    ) {
        self.file = file
        self.library = library
        self.saver = saver
        self.alerts = alerts
        self.onUnauthorized = onUnauthorized
        draft = file.read()
        // 训练中途 app 被关掉：回来直接接着练。
        isPresented = draft.map { $0.startedAt.timeIntervalSinceNow > -6 * 3600 } ?? false
        restDidChange()
        alerts?.sync(draft)
    }

    // MARK: - 开始与结束

    /// 打开准备页，先选好练什么。计时从点「开始训练」才算起。
    func prepare(from workout: WorkoutSummary? = nil) { prepare(Preparation(workoutID: workout?.id)) }

    func prepare(_ advice: CoachAnswer.Workout) { prepare(Preparation(advice: advice)) }

    private func prepare(_ preparation: Preparation) {
        guard draft == nil else { return resume() }
        summary = nil
        notice = nil
        self.preparation = preparation
        isPresented = true
    }

    func start(_ exercises: [DraftExercise], like source: WorkoutSummary? = nil) {
        guard draft == nil else { return resume() }
        var next = SessionDraft(startedAt: .now)
        next.exercises = exercises
        next.color = source?.color
        next.name = source.map(WorkoutName.carried)
        draft = next
        preparation = nil
        startedTick += 1
        didChange()
    }

    func resume() {
        isPresented = draft != nil
    }

    func discard() {
        if let draft, draft.saveMayHaveLanded {
            Task {
                for start in [draft.startedAt] + (draft.formerStarts ?? []) {
                    try? await saver.removeEarlierCopy(startedAt: start)
                }
                await library.load()
            }
        }
        close()
    }

    /// 账号注销后，本机不再留没存的训练。
    func forget() { close() }

    /// 页面收起之后调用：还在练的留着，准备页和总结页就此结束。
    func didDismiss() {
        summary = nil
        preparation = nil
    }

    private func close() {
        draft = nil
        editing = nil
        isPresented = summary != nil
        pendingWrite?.cancel()
        file.write(nil)
        restDidChange()
        alerts?.sync(nil)
    }

    func finish() async {
        guard let draft, saveState == .idle else { return }
        editing = nil
        let now = Date.now
        let idleSince = draft.idleSince(now)
        let end = draft.endedAt(now)
        guard let request = draft.makeRequest(endedAt: end) else {
            rejectedTick += 1
            notice = Notice(text: "还没有完成的组，打个勾再点完成")
            return
        }
        saveState = .saving
        defer { saveState = .idle }
        let mayHaveLanded = draft.saveMayHaveLanded
        // 先落盘再发请求：这之后就算 app 被关掉，下次也知道要先查一遍。
        self.draft?.saveMayHaveLanded = true
        persistNow()
        do {
            for start in draft.formerStarts ?? [] { try await saver.removeEarlierCopy(startedAt: start) }
            let workoutID = try await saver.save(request, mayHaveLanded: mayHaveLanded)
            summary = Summary(
                duration: draft.activeSeconds(from: draft.startedAt, to: end), countedUntil: idleSince,
                sets: request.sets.count,
                volumeKg: draft.volumeKg, skippedSets: draft.totalSets - draft.completedSets,
                comparison: draft.comparison, next: draft.nextTimes(now: now)
            )
            notice = nil
            close()
            // 纪录要问服务端，晚一点补上；没取到就不提。
            async let records = library.newRecords(in: draft.exercises, workoutID: workoutID)
            await library.load()
            let found = await records
            if !found.isEmpty { summary?.records = found }
        } catch {
            rejectedTick += 1
            notice = Notice(text: Self.message(for: error), isError: true)
            if error as? APIError == .unauthorized { onUnauthorized() }
        }
    }

    private static func message(for error: Error) -> String {
        switch error as? APIError {
        case .network(offline: true): "没有网络，这次没存上。记录都还在，联网后再点完成。"
        case .network: "网络不太稳，这次没存上。记录都还在，再点一次完成。"
        case .unauthorized: "登录已失效，重新登录后再存。记录都还在。"
        default: "这次没存上。记录都还在，再点一次完成。"
        }
    }

    // MARK: - 计时

    func pause() { change { $0.pause(now: .now) } }
    func unpause() { change { $0.unpause(now: .now) } }
    func moveStart(to date: Date) { change { $0.moveStart(to: date) } }

    func restartClock() {
        guard let before = draft else { return }
        change { $0.restartClock(now: .now) }
        notice = Notice(text: "重新计时了，记下的组都还在", before: before)
    }

    // MARK: - 组

    func toggle(_ setID: UUID) {
        guard let draft, let exercise = draft.exercise(owning: setID), let set = draft.set(setID) else { return }
        if set.isCompleted {
            change { $0.uncomplete(setID) }
            return
        }
        guard exercise.isValid(set) else {
            // 缺哪个数就直接打开哪个。
            rejectedTick += 1
            let field: SetField = if exercise.allowsBlankWeight || !exercise.isSided && set.weightKg != nil { .reps }
                else if exercise.isSided, set.leftKg == nil { .left }
                else { set.weightKg == nil ? .weight : .reps }
            editing = Cell(setID: setID, field: field)
            return
        }
        completedTick += 1
        editing = nil
        change { $0.complete(setID, now: .now) }
    }

    /// 做完当前这组。缺数字就打开那个数字。
    func completeCurrent() {
        if let current = draft?.current { toggle(current.setID) }
    }

    /// 主画面的大按钮同一个位置会换意思。
    enum MainAction { case resume, skipRest, complete, finish }

    static let mainActionDelay: TimeInterval = 1.2

    var mainAction: MainAction {
        guard let draft else { return .finish }
        if draft.isPaused { return .resume }
        if draft.rest != nil, !isRestFinished { return .skipRest }
        return draft.current == nil ? .finish : .complete
    }

    /// 还要等多久，点大按钮的位置才算数。
    func mainActionWait(now: Date = .now) -> TimeInterval { Self.mainActionDelay - now.timeIntervalSince(mainActionSince) }

    /// 刚换意思那一下，手指点的还是上一个意思，不算。
    func pressMain(now: Date = .now) {
        guard mainActionWait(now: now) <= 0 else { return }
        let action = mainAction
        defer { if mainAction != action { mainActionSince = .now } }
        switch action {
        case .resume: unpause()
        case .skipRest: endRest()
        case .complete: completeCurrent()
        case .finish: Task { await finish() }
        }
    }

    /// 撤回刚做完的那组。
    func takeBack() {
        guard let set = draft?.justDone else { return }
        ratedTick += 1
        change { $0.uncomplete(set.id) }
    }

    func addExtraSet() {
        guard let exercise = draft?.extraSetExercise else { return }
        change { $0.addExtraSet(to: exercise.id) }
    }

    func rate(as effort: Effort) {
        guard let set = draft?.ratable else { return }
        ratedTick += 1
        change { $0.rate(set.id, as: effort) }
    }

    func postpone(_ exerciseID: String) { change { $0.postpone(exerciseID) } }

    func focus(on exerciseID: String) { change { $0.focusID = exerciseID } }

    /// 用户说的一句话。记下了什么写在提示里，可以整个撤销。
    func hear(_ sentence: String) {
        guard let before = draft else { return }
        guard !sentence.isEmpty, let spoken = SpokenSet(sentence, unit: before.current?.unit ?? .kg) else {
            rejectedTick += 1
            notice = Notice(text: sentence.isEmpty ? "没听到声音，再说一次" : "没听懂「\(sentence)」，试试「八十公斤八个」")
            return
        }
        let wasResting = before.rest != nil && !isRestFinished
        var said: [String] = []
        // 休息时只说感觉，是在说刚才那组；连着数字或「做完了」一起说，是在说这一组。
        if spoken.skipsRest { endRest() }
        if let set = draft?.current, spoken.weightKg != nil || spoken.weightDelta != nil || spoken.reps != nil || spoken.isDone {
            if let left = spoken.leftKg, let right = spoken.weightKg {
                change { draft in
                    draft.setSplit(true, of: set.exerciseID)
                    draft.setValue(left, for: .left, of: set.setID)
                    draft.setValue(right, for: .weight, of: set.setID)
                }
            } else if let weight = spoken.weightKg {
                change { $0.setValue(weight, for: .weight, of: set.setID, bothSides: set.isSplit) }
            } else if let delta = spoken.weightDelta {
                func moved(_ kilograms: Double?) -> Double { max(0, spoken.unit.adding(delta, to: kilograms ?? 0)) }
                change { draft in
                    if set.isSplit { draft.setValue(moved(set.set.leftKg), for: .left, of: set.setID) }
                    draft.setValue(moved(set.set.weightKg), for: .weight, of: set.setID)
                }
            }
            if let reps = spoken.reps { change { $0.setValue(Double(reps), for: .reps, of: set.setID) } }
            if spoken.isDone { completeCurrent() }
            if let now = draft?.set(set.setID) { said.append((now.isCompleted ? "记下 " : "改成 ") + now.loadText(set.unit)) }
        }
        if let effort = spoken.effort, wasResting || spoken.isDone, draft?.ratable != nil {
            rate(as: effort)
            said.append(effort.label)
        }
        if !said.isEmpty { notice = Notice(text: said.joined(separator: " · "), before: before) }
    }

    /// 锁屏、灵动岛和 Siri 上的按钮。等锁屏卡片更新完再返回，免得系统先把 app 挂起。
    func handle(_ action: WorkoutControl.Action) async {
        change { $0.apply(action, now: .now) }
        persistNow()
        await alerts?.settle()
    }

    func value(of cell: Cell) -> Double? {
        guard let set = draft?.set(cell.setID) else { return nil }
        return switch cell.field {
        case .left: set.leftKg
        case .weight: set.weightKg
        case .reps: set.reps.map(Double.init)
        }
    }

    private var canMoveBothSides: Bool {
        guard let editing, let set = draft?.set(editing.setID), draft?.exercise(owning: editing.setID)?.isSided == true
        else { return false }
        return editing.field == .left && set.leftKg == set.weightKg || editing.field == .weight && set.leftKg == nil
    }

    func setValue(_ value: Double?, of cell: Cell) {
        guard self.value(of: cell) != value else { return }
        change { $0.setValue(value, for: cell.field, of: cell.setID, bothSides: movesBothSides && cell == editing) }
    }

    /// 换单位和分左右都跟着动作走，下次练它还是这样。
    func setUnit(_ unit: LoadUnit, of exerciseID: String) {
        library.setUnit(unit, of: exerciseID)
        change { $0.setUnit(unit, of: exerciseID) }
    }

    func setSplit(_ isOn: Bool, of exerciseID: String) {
        guard let before = draft, let exercise = before.exercises.first(where: { $0.id == exerciseID }) else { return }
        let loses = !isOn && exercise.sets.contains { $0.leftKg != $0.weightKg }
        change { $0.setSplit(isOn, of: exerciseID) }
        if let editing, editing.field != .reps { self.editing = Cell(setID: editing.setID, field: isOn ? .left : .weight) }
        movesBothSides = canMoveBothSides
        if loses { notice = Notice(text: "不分左右了，留下右边的重量", before: before) }
    }

    func update(_ setID: UUID, _ edit: (inout DraftSet) -> Void) { change { $0.updateSet(setID, edit) } }
    func addSet(to exerciseID: String) { change { $0.addSet(to: exerciseID) } }
    func duplicate(_ setID: UUID) { change { $0.duplicateSet(setID) } }

    func removeSet(_ setID: UUID) {
        if editing?.setID == setID { editing = nil }
        remove("删了一组") { $0.removeSet(setID) }
    }

    // MARK: - 动作

    func add(_ exerciseIDs: [String]) {
        let present = Set(draft?.exercises.map(\.id) ?? [])
        let added = exerciseIDs.filter { !present.contains($0) }.compactMap { library.exercises[$0] }
        guard !added.isEmpty else { return }
        change { draft in
            draft.exercises += added.map { DraftExercise($0, unit: library.unit(of: $0.id)) }
            draft.isTouched = true
        }
        for exercise in added { Task { await fillHistory(of: exercise.id) } }
    }

    func replace(_ exerciseID: String, with newID: String) {
        guard let exercise = library.exercises[newID], draft?.exercises.contains(where: { $0.id == newID }) == false
        else { return }
        change { draft in
            guard let index = draft.exercises.firstIndex(where: { $0.id == exerciseID }) else { return }
            draft.exercises[index] = DraftExercise(exercise, unit: library.unit(of: newID))
            draft.isTouched = true
        }
        Task { await fillHistory(of: newID) }
    }

    func removeExercise(_ exerciseID: String) {
        editing = nil
        let name = draft?.exercises.first { $0.id == exerciseID }?.name ?? "动作"
        remove("删了「\(name)」") { $0.removeExercise(exerciseID) }
    }

    func move(_ exerciseID: String, by offset: Int) { change { $0.moveExercise(exerciseID, by: offset) } }

    func undo(_ notice: Notice) {
        self.notice = nil
        if let removed = notice.undo { change { $0.restore(removed) } }
        if let before = notice.before { change { $0 = before } }
    }

    func describe(name: String, note: String) {
        change { draft in
            guard draft.note != note || (draft.name ?? "") != name else { return }
            draft.name = name
            draft.note = note
            draft.isTouched = true
        }
    }

    private func remove(_ text: String, _ action: (inout SessionDraft) -> SessionDraft.Removed?) {
        var removed: SessionDraft.Removed?
        change { removed = action(&$0) }
        if let removed { notice = Notice(text: text, undo: removed) }
    }

    /// 历史晚到时，只有用户还没动过这个动作的各组才替换；「上次」一栏总是更新。
    private func fillHistory(of exerciseID: String) async {
        guard let expected = draft?.exercises.first(where: { $0.id == exerciseID })?.sets,
              let exercise = library.exercises[exerciseID],
              let prepared = try? await library.prepared(exercise), !prepared.previous.isEmpty,
              let index = draft?.exercises.firstIndex(where: { $0.id == exerciseID }),
              let current = draft?.exercises[index], current.previous != prepared.previous else { return }
        change { draft in
            if current.sets == expected && editing.map({ cell in !expected.contains { $0.id == cell.setID } }) ?? true {
                draft.exercises[index] = prepared
            } else {
                draft.exercises[index].previous = prepared.previous
            }
        }
    }

    // MARK: - 休息

    func adjustRest(by seconds: TimeInterval) {
        change { $0.rest = $0.rest?.adjusted(by: seconds, now: .now) }
    }

    /// 不歇了就是要接着练，停着的话一起继续。
    func endRest() {
        change { draft in
            draft.unpause(now: .now)
            draft.rest = nil
        }
    }

    private func restDidChange() {
        restEnd?.cancel()
        guard let rest = draft?.rest else {
            isRestFinished = false
            return
        }
        let seconds = rest.remaining(at: draft?.pausedAt ?? .now)
        isRestFinished = seconds <= 0
        guard seconds > 0, draft?.isPaused == false else { return }
        restEnd = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled else { return }
            self?.isRestFinished = true
            self?.mainActionSince = .now
        }
    }

    // MARK: - 存档

    private func change(_ edit: (inout SessionDraft) -> Void) {
        guard var next = draft else { return }
        edit(&next)
        guard next != draft else { return }
        let restChanged = next.rest != draft?.rest || next.isPaused != draft?.isPaused
        draft = next
        if restChanged { restDidChange() }
        didChange()
    }

    /// 拨盘转动时一秒会改很多次：稍等一下再写盘和更新锁屏。
    private func didChange() {
        pendingWrite?.cancel()
        pendingWrite = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled else { return }
            self?.persistNow()
        }
    }

    /// app 切到后台前调用，不等上面的延迟。
    func persistNow() {
        pendingWrite?.cancel()
        guard draft != nil else { return }
        file.write(draft)
        alerts?.sync(draft)
    }

    /// 回到前台：睡眠期间的计时器不可靠，按结束时间重新判断。
    func refreshRest() { restDidChange() }
}
