import Foundation

/// 已经存下的一次训练，记录页照它显示，也在它上面改。
///
/// 保存是一连串请求，可能只成功一半。再点保存时先读回服务端现在的样子，只补没存上的。
struct WorkoutEdit: Equatable, Identifiable, Sendable {
    struct EditSet: Identifiable, Equatable, Sendable {
        var id = UUID()
        /// 服务端的组 id；新加的组还没有。
        var storedID: String?
        var weightKg: Double?
        var reps: Int?
        var isWarmup = false
        var rpe: Double?
        /// 只有左右分开记时才有，这时 `weightKg` 是右边的。
        var leftKg: Double?

        var totalKg: Double { (weightKg ?? 0) + (leftKg ?? 0) }
    }

    struct Group: Identifiable, Equatable, Sendable {
        var id: String
        var name: String
        var allowsBlankWeight: Bool
        var sets: [EditSet]
        /// 左右分开记。
        var isSplit = false

        func isValid(_ set: EditSet) -> Bool {
            (set.reps ?? 0) > 0 && (allowsBlankWeight || set.weightKg != nil && (!isSplit || set.leftKg != nil))
        }

        /// 分开时两边先一样重；合回去留右边的。
        mutating func split(_ isOn: Bool) {
            isSplit = isOn
            for index in sets.indices { sets[index].leftKg = isOn ? sets[index].leftKg ?? sets[index].weightKg : nil }
        }

        /// 正式组从 1 数起，热身不占号。
        func label(at index: Int) -> String {
            sets[index].isWarmup ? "热身" : "第 \(sets[...index].count { !$0.isWarmup }) 组"
        }

        /// 「3 组 · 1.3 吨」
        var summary: String {
            let volume = sets.reduce(0) { $0 + $1.totalKg * Double($1.reps ?? 0) }
            return "\(sets.count) 组" + (volume > 0 ? " · \(tonnage(volume))" : "")
        }
    }

    enum Write: Equatable, Sendable {
        case workout(WorkoutPatch)
        case delete(String)
        case update(String, WorkoutSetInput)
        case add(WorkoutSetInput)
    }

    static let longestMinutes = 24 * 60

    var startedAt: Date
    var minutes: Int?
    var note: String
    var groups: [Group]
    /// 打开时服务端的样子。只删这里面有过的组，别处新加的不碰。
    let original: WorkoutDetail
    var id: String { original.id }

    init(_ workout: WorkoutDetail, order: [String], exercises: [String: Exercise]) {
        original = workout
        startedAt = workout.start
        minutes = workout.durationMinutes
        note = workout.notes ?? ""
        groups = workout.groups(order: order).map { group in
            let exercise = exercises[group.id]
            var result = Group(
                id: group.id, name: exercise?.nameZh ?? "未知动作",
                // 存着 0 kg 的组本来就能留空。
                allowsBlankWeight: exercise?.allowsBlankWeight ?? true || group.sets.contains { $0.volumeKg == 0 },
                sets: group.sets.map {
                    EditSet(storedID: $0.id, weightKg: $0.weightKg, reps: $0.reps, isWarmup: $0.isWarmup, rpe: $0.rpe, leftKg: $0.leftWeightKg)
                }
            )
            if group.sets.contains(where: { $0.leftWeightKg != nil }) { result.split(true) }
            return result
        }
    }

    /// 为什么现在不能存；空就是可以。
    var problem: String? {
        if groups.allSatisfy(\.sets.isEmpty) { return "至少留一组。整次都不要的话，先取消修改，再删除这次训练" }
        if let group = groups.first(where: { group in group.sets.contains { !group.isValid($0) } }) {
            return "「\(group.name)」有一组没填完"
        }
        if original.durationMinutes != nil && minutes == nil { return "时长还没填" }
        if let minutes, !(1...Self.longestMinutes).contains(minutes) { return "时长要在 1 分钟到 24 小时之间" }
        return nil
    }

    mutating func addSet(to groupID: String) {
        guard let index = groups.firstIndex(where: { $0.id == groupID }) else { return }
        let last = groups[index].sets.last
        groups[index].sets.append(EditSet(weightKg: last?.weightKg, reps: last?.reps, isWarmup: last?.isWarmup ?? false, leftKg: last?.leftKg))
    }

    private func locate(_ setID: UUID) -> (group: Int, set: Int)? {
        for group in groups.indices {
            if let set = groups[group].sets.firstIndex(where: { $0.id == setID }) { return (group, set) }
        }
        return nil
    }

    /// 「深蹲 · 第 2 组」
    func title(of setID: UUID) -> String {
        locate(setID).map { "\(groups[$0.group].name) · \(groups[$0.group].label(at: $0.set))" } ?? ""
    }

    func value(_ field: SetField, of setID: UUID) -> Double? {
        guard let at = locate(setID) else { return nil }
        let set = groups[at.group].sets[at.set]
        return switch field {
        case .left: set.leftKg
        case .weight: set.weightKg
        case .reps: set.reps.map(Double.init)
        }
    }

    func group(owning setID: UUID) -> Group? { locate(setID).map { groups[$0.group] } }

    mutating func setSplit(_ isOn: Bool, of groupID: String) {
        guard let index = groups.firstIndex(where: { $0.id == groupID }), groups[index].isSplit != isOn else { return }
        groups[index].split(isOn)
    }

    /// 只改这一组：已经练完的，别的组不跟着变。
    mutating func setValue(_ value: Double?, for field: SetField, of setID: UUID, bothSides: Bool = false) {
        guard let at = locate(setID) else { return }
        switch field {
        case .left, .weight:
            if field == .left || bothSides { groups[at.group].sets[at.set].leftKg = value }
            if field == .weight || bothSides { groups[at.group].sets[at.set].weightKg = value }
        case .reps: groups[at.group].sets[at.set].reps = value.map { Int($0) }
        }
    }

    mutating func toggleWarmup(_ setID: UUID) {
        guard let at = locate(setID) else { return }
        groups[at.group].sets[at.set].isWarmup.toggle()
    }

    mutating func duplicateSet(_ setID: UUID) {
        guard let at = locate(setID) else { return }
        var copy = groups[at.group].sets[at.set]
        copy.id = UUID()
        copy.storedID = nil
        groups[at.group].sets.insert(copy, at: at.set + 1)
    }

    mutating func removeSet(_ setID: UUID) {
        guard let at = locate(setID) else { return }
        groups[at.group].sets.remove(at: at.set)
        if groups[at.group].sets.isEmpty { groups.remove(at: at.group) }
    }

    mutating func removeExercise(_ id: String) { groups.removeAll { $0.id == id } }

    mutating func add(_ exercises: [Exercise]) {
        groups += exercises.map {
            Group(id: $0.id, name: $0.nameZh, allowsBlankWeight: $0.allowsBlankWeight, sets: [EditSet()])
        }
    }

    // MARK: - 要发的请求

    /// 把 `base` 变成现在这样要发的请求。
    func writes(from base: WorkoutDetail) -> [Write] {
        let stored = Dictionary(base.sets.map { ($0.id, $0) }) { first, _ in first }
        var updates: [Write] = [], adds: [Write] = []
        for (set, input) in inputs {
            if let id = set.storedID, let old = stored[id] {
                if !old.matches(input) { updates.append(.update(id, input)) }
            } else {
                adds.append(.add(input))
            }
        }
        let kept = Set(groups.flatMap(\.sets).compactMap(\.storedID))
        let deletes = original.sets.map(\.id).filter { !kept.contains($0) && stored[$0] != nil }
        return [patch(from: base).map(Write.workout)].compactMap(\.self) + deletes.map(Write.delete) + updates + adds
    }

    /// 上次存到一半：已经加上的组认回来，不再加一遍。
    mutating func adopt(_ base: WorkoutDetail) {
        var known = Set(original.sets.map(\.id)).union(groups.flatMap(\.sets).compactMap(\.storedID))
        for (set, input) in inputs where set.storedID == nil {
            guard let match = base.sets.first(where: { !known.contains($0.id) && $0.matches(input) }) else { continue }
            known.insert(match.id)
            for group in groups.indices {
                if let at = groups[group].sets.firstIndex(where: { $0.id == set.id }) { groups[group].sets[at].storedID = match.id }
            }
        }
    }

    private var inputs: [(EditSet, WorkoutSetInput)] {
        groups.flatMap { group in
            group.sets.enumerated().map { index, set in
                (set, WorkoutSetInput(
                    exerciseId: group.id, setIndex: index + 1, reps: set.reps ?? 0,
                    weightKg: set.weightKg ?? 0, rpe: set.rpe, isWarmup: set.isWarmup,
                    leftWeightKg: group.isSplit && set.totalKg > 0 ? set.leftKg ?? 0 : nil
                ))
            }
        }
    }

    private func patch(from base: WorkoutDetail) -> WorkoutPatch? {
        var patch = WorkoutPatch()
        let movesStart = startedAt != base.start
        if movesStart {
            patch.performedAt = startedAt
            patch.startedAt = startedAt
        }
        if let minutes, minutes != base.durationMinutes { patch.durationMinutes = minutes }
        // 只记了日期的旧训练没有起止时刻，改时长时不替它编一个。
        if let minutes, movesStart || patch.durationMinutes != nil && base.startedAt != nil {
            patch.startedAt = startedAt
            patch.endedAt = startedAt.addingTimeInterval(Double(minutes) * 60)
        }
        let note = note.trimmingCharacters(in: .whitespacesAndNewlines)
        if note != (base.notes ?? "").trimmingCharacters(in: .whitespacesAndNewlines) { patch.notes = note }
        return patch == WorkoutPatch() ? nil : patch
    }
}

/// 没写的字段服务端不动。
struct WorkoutPatch: Codable, Equatable, Sendable {
    var performedAt: Date?
    var startedAt: Date?
    var endedAt: Date?
    var durationMinutes: Int?
    var notes: String?
}

extension WorkoutDetail {
    var start: Date { startedAt ?? performedAt }
}

private extension WorkoutSet {
    func matches(_ input: WorkoutSetInput) -> Bool {
        exerciseId == input.exerciseId && setIndex == input.setIndex && reps == input.reps
            && weightKg == input.weightKg && rpe == input.rpe && isWarmup == input.isWarmup && leftWeightKg == input.leftWeightKg
    }
}

extension WorkoutSaver {
    /// - Parameter isRetry: 上一次没存完。
    func save(_ edit: WorkoutEdit, isRetry: Bool) async throws {
        var edit = edit
        var base = edit.original
        if isRetry {
            base = try await fetch(edit.original.id)
            edit.adopt(base)
        }
        struct Reply: Decodable, Sendable {}
        for write in edit.writes(from: base) {
            switch write {
            case .workout(let patch): try await api.patch("/api/workouts/\(base.id)", body: patch)
            case .delete(let id): do { try await api.delete("/api/sets/\(id)") } catch APIError.notFound {}
            case .update(let id, let input): try await api.patch("/api/sets/\(id)", body: input)
            case .add(let input): let _: Reply = try await api.post("/api/workouts/\(base.id)/sets", body: input)
            }
        }
    }
}
