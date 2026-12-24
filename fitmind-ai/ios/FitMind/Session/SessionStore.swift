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
        var isError = false
    }

    struct Summary: Equatable {
        var duration: TimeInterval
        var sets: Int
        var volumeKg: Double
        var skippedSets: Int
    }

    enum SaveState: Equatable { case idle, saving }

    private(set) var draft: SessionDraft?
    private(set) var saveState = SaveState.idle
    private(set) var summary: Summary?
    private(set) var isRestFinished = false
    var notice: Notice?
    /// 正在用底部拨盘调的格子。
    var editing: Cell?
    var isPresented = false

    // 触感反馈的触发器：数值一变就震一次。
    private(set) var completedTick = 0
    private(set) var rejectedTick = 0

    private let file: DraftFile
    private let library: WorkoutLibrary
    private let saver: WorkoutSaver
    private let alerts: RestAlerts?
    private let onUnauthorized: () -> Void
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

    func startBlank() {
        begin([])
    }

    /// 照某次练过的再来一遍：同样的动作，各自按最近一次的数字填好。
    func start(repeating workout: WorkoutSummary) async {
        guard let detail = try? await library.detail(workout.id) else {
            notice = Notice(text: "没取到这次训练的内容，再试一次", isError: true)
            return
        }
        let ids = (workout.exerciseIds ?? []).filter { library.exercises[$0] != nil }
        begin(ids.compactMap { id in
            library.exercises[id].map { makeExercise($0, previous: detail.previousSets(of: id)) }
        })
        // 这几个动作后来可能又练过，换成最近一次的数字。
        for id in ids { await fillHistory(of: id) }
    }

    func resume() {
        isPresented = draft != nil
    }

    func discard() {
        if let draft, draft.saveMayHaveLanded {
            Task {
                try? await saver.removeEarlierCopy(startedAt: draft.startedAt)
                await library.load()
            }
        }
        close()
    }

    func dismissSummary() {
        isPresented = false
        summary = nil
    }

    private func begin(_ exercises: [DraftExercise]) {
        guard draft == nil else { return resume() }
        var next = SessionDraft(startedAt: .now)
        next.exercises = exercises
        summary = nil
        notice = nil
        draft = next
        isPresented = true
        didChange()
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
        guard let request = draft.makeRequest(endedAt: now) else {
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
            try await saver.save(request, mayHaveLanded: mayHaveLanded)
            summary = Summary(
                duration: now.timeIntervalSince(draft.startedAt), sets: request.sets.count,
                volumeKg: draft.volumeKg, skippedSets: draft.totalSets - draft.completedSets
            )
            notice = nil
            close()
            await library.load()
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

    // MARK: - 组

    func toggle(_ setID: UUID) {
        guard let draft, let exercise = draft.exercise(owning: setID), let set = draft.set(setID) else { return }
        if set.isCompleted {
            change { draft in
                draft.updateSet(setID) { $0.isCompleted = false }
                if draft.rest?.sourceSetID == setID { draft.rest = nil }
            }
            return
        }
        guard exercise.isValid(set) else {
            // 缺哪个数就直接打开哪个。
            rejectedTick += 1
            editing = Cell(setID: setID, field: set.weightKg == nil && !exercise.allowsBlankWeight ? .weight : .reps)
            return
        }
        completedTick += 1
        editing = nil
        change { draft in
            draft.updateSet(setID) { $0.isCompleted = true }
            let now = Date.now
            draft.rest = draft.nextSet(after: nil) == nil ? nil : RestState(
                startedAt: now, endsAt: now.addingTimeInterval(RestState.defaultSeconds), sourceSetID: setID
            )
        }
    }

    func value(of cell: Cell) -> Double? {
        guard let set = draft?.set(cell.setID) else { return nil }
        return cell.field == .weight ? set.weightKg : set.reps.map(Double.init)
    }

    func setValue(_ value: Double?, of cell: Cell) {
        guard self.value(of: cell) != value else { return }
        change { $0.setValue(value, for: cell.field, of: cell.setID) }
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
            draft.exercises += added.map { makeExercise($0, previous: []) }
            draft.isTouched = true
        }
        for exercise in added { Task { await fillHistory(of: exercise.id) } }
    }

    func replace(_ exerciseID: String, with newID: String) {
        guard let exercise = library.exercises[newID], draft?.exercises.contains(where: { $0.id == newID }) == false
        else { return }
        change { draft in
            guard let index = draft.exercises.firstIndex(where: { $0.id == exerciseID }) else { return }
            draft.exercises[index] = makeExercise(exercise, previous: [])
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

    func undo(_ removed: SessionDraft.Removed) {
        notice = nil
        change { $0.restore(removed) }
    }

    func setNote(_ note: String) {
        change { draft in
            draft.note = note
            draft.isTouched = true
        }
    }

    private func remove(_ text: String, _ action: (inout SessionDraft) -> SessionDraft.Removed?) {
        var removed: SessionDraft.Removed?
        change { removed = action(&$0) }
        if let removed { notice = Notice(text: text, undo: removed) }
    }

    private func makeExercise(_ exercise: Exercise, previous: [PreviousSet]) -> DraftExercise {
        DraftExercise(
            id: exercise.id, name: exercise.nameZh, allowsBlankWeight: exercise.allowsBlankWeight,
            sets: Self.sets(from: previous), previous: previous
        )
    }

    private static func sets(from previous: [PreviousSet]) -> [DraftSet] {
        previous.isEmpty
            ? [DraftSet()]
            : previous.map { DraftSet(weightKg: $0.weightKg, reps: $0.reps, isWarmup: $0.isWarmup) }
    }

    /// 历史晚到时，只有用户还没动过这个动作的各组才替换；「上次」一栏总是更新。
    private func fillHistory(of exerciseID: String) async {
        guard let expected = draft?.exercises.first(where: { $0.id == exerciseID })?.sets,
              let previous = try? await library.previousSets(of: exerciseID), !previous.isEmpty,
              let index = draft?.exercises.firstIndex(where: { $0.id == exerciseID }),
              let current = draft?.exercises[index], current.previous != previous else { return }
        change { draft in
            draft.exercises[index].previous = previous
            if current.sets == expected && editing.map({ cell in !expected.contains { $0.id == cell.setID } }) ?? true {
                draft.exercises[index].sets = Self.sets(from: previous)
            }
        }
    }

    // MARK: - 休息

    func adjustRest(by seconds: TimeInterval) {
        change { $0.rest = $0.rest?.adjusted(by: seconds, now: .now) }
    }

    func endRest() { change { $0.rest = nil } }

    private func restDidChange() {
        restEnd?.cancel()
        guard let rest = draft?.rest else {
            isRestFinished = false
            return
        }
        let seconds = rest.remaining(at: .now)
        isRestFinished = seconds <= 0
        guard seconds > 0 else { return }
        restEnd = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled else { return }
            self?.isRestFinished = true
        }
    }

    // MARK: - 存档

    private func change(_ edit: (inout SessionDraft) -> Void) {
        guard var next = draft else { return }
        edit(&next)
        guard next != draft else { return }
        let restChanged = next.rest != draft?.rest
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
