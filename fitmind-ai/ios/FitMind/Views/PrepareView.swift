import SwiftUI

/// 开始之前：先选练什么、看一眼重量，点「开始训练」才计时。
struct PrepareView: View {
    @Environment(SessionStore.self) private var session
    @Environment(WorkoutLibrary.self) private var library
    /// 照着哪次练；空就是自己选动作。
    @State private var sourceID: String?
    /// 还没开始的训练：改数字、加减组和训练中是同一套规则。
    @State private var plan = SessionDraft(startedAt: .now)
    /// 点开了哪个动作的各组。
    @State private var openID: String?
    @State private var editing: SessionStore.Cell?
    /// 左右本来一样重时，调左边右边跟着变。
    @State private var movesBothSides = false
    /// 用户改过的动作，历史晚到时不再换掉。
    @State private var changed = Set<String>()
    /// 点了「还按上次」的动作，原来建议的留着，能换回来。
    @State private var suggested: [String: DraftExercise] = [:]
    @State private var isPicking = false
    /// 今天只有这么多分钟；空就是不赶时间。
    @State private var minutes: Int?

    private let advice: CoachAnswer.Workout?
    private static let adviceID = "coach"

    init(preparation: SessionStore.Preparation) {
        advice = preparation.advice
        _sourceID = State(initialValue: preparation.advice == nil ? preparation.workoutID : Self.adviceID)
    }

    private var exercises: [DraftExercise] { plan.exercises }

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
            List {
                Section {
                    ForEach(planned) { row($0) }
                        .onDelete { offsets in
                            let ids = offsets.map { planned[$0].id }
                            editing = nil
                            plan.exercises.removeAll { ids.contains($0.id) }
                        }
                        .onMove { plan.exercises.move(fromOffsets: $0, toOffset: $1) }
                    Button { isPicking = true } label: {
                        AddExerciseLabel()
                    }
                } header: {
                    if !exercises.isEmpty {
                        HStack {
                            Text("\(planned.count) 个动作 · \(planned.reduce(0) { $0 + $1.sets.count }) 组")
                            Spacer()
                            timeMenu
                        }
                    }
                } footer: {
                    Text(exercises.isEmpty
                        ? "也可以空着开始，边练边加。"
                        : planned.count < exercises.count || planned != exercises
                            ? "时间不够，从最后面减了几组。" : "点动作改重量和次数，练的时候也随时能改。按住拖动换顺序，左滑删掉。")
                }
                .listRowBackground(Palette.card)
                if sourceID == nil { UsualExercises(present: Set(exercises.map(\.id))) { add([$0]) } }
            }
            .listSectionSpacing(12)
            .contentMargins(.top, 8, for: .scrollContent)
            .scrollContentBackground(.hidden)
            .background(Palette.bg)
            .animation(.snappy(duration: 0.3), value: planned.flatMap { [$0.id] + $0.sets.map(\.id.uuidString) })
            .animation(.snappy(duration: 0.3), value: openID)
            .onChange(of: editing) {
                movesBothSides = canMoveBothSides
                // 等拨盘升起来，再把正在改的动作让到露出来的部分。
                guard editing != nil, let openID else { return }
                Task {
                    try? await Task.sleep(for: .milliseconds(80))
                    withAnimation(.snappy) { proxy.scrollTo(openID, anchor: .center) }
                }
            }
            }
            .navigationTitle("今天练什么").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { BackButton() }
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                if advice != nil || !sources.isEmpty { sourcePicker.background(Palette.bg) }
            }
            .safeAreaInset(edge: .bottom) {
                bottomPanel.animation(.snappy(duration: 0.32), value: editing == nil)
            }
        }
        .task(id: sourceID) { await load() }
        .sheet(isPresented: $isPicking) {
            ExercisePicker(purpose: .add, present: Set(exercises.map(\.id)), onPick: add)
        }
        .sensoryFeedback(.selection, trigger: sourceID)
    }

    private var sourcePicker: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                // 放最前面：记录再多也不用滑着找。
                source("从空白开始", detail: "自己加动作", id: nil)
                if let advice { source(advice.title, detail: "教练安排的", id: Self.adviceID) }
                ForEach(sources) { workout in
                    source(workout.title, detail: workout.performedAt.relativeDayLabel(), id: workout.id)
                }
            }
        }
        .scrollIndicators(.hidden)
        .contentMargins(.horizontal, 20, for: .scrollContent)
        .padding(.vertical, 8)
    }

    private func source(_ title: String, detail: String, id: String?) -> some View {
        let isOn = sourceID == id
        return Button { sourceID = id } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.fmHeading).lineLimit(1)
                Text(detail).font(.fmCaption).opacity(0.8)
            }
            .foregroundStyle(isOn ? Palette.onPrimary : Palette.ink)
            .padding(.horizontal, 16).frame(minWidth: 88, minHeight: 60, alignment: .leading)
            .background(isOn ? Palette.primary : Palette.sunk, in: .rect(cornerRadius: 16))
            .animation(.snappy(duration: 0.2), value: isOn)
        }
        .buttonStyle(PressStyle())
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    private func row(_ exercise: DraftExercise) -> some View {
        let isOpen = openID == exercise.id
        return VStack(spacing: 4) {
            HStack(spacing: 12) {
                Button { toggle(exercise) } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(exercise.name).font(.fmCaption).foregroundStyle(Palette.ink2)
                        Text(exercise.plannedSummary ?? "边练边定").font(.fmHeading).monospacedDigit()
                            .foregroundStyle(Palette.ink).lineLimit(3)
                            .contentTransition(.numericText())
                        if let note = suggested[exercise.id] == nil ? exercise.note : "和上次一样" {
                            Text(note).font(.fmCaption).foregroundStyle(Palette.primary)
                        }
                    }
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading).contentShape(.rect)
                }
                .buttonStyle(PressStyle(scale: 0.98))
                .accessibilityHint(isOpen ? "收起各组" : "改重量和次数")
                if exercise.note != nil || suggested[exercise.id] != nil {
                    Button(suggested[exercise.id] == nil ? "还按上次" : "用建议的") { swapSuggestion(exercise) }
                        .font(.fmCaption.weight(.semibold)).buttonStyle(.borderless).frame(minHeight: 44)
                }
                Image(systemName: "chevron.down").font(.fmSmall.bold()).foregroundStyle(Palette.ink4)
                    .rotationEffect(.degrees(isOpen ? 180 : 0)).accessibilityHidden(true)
            }
            if isOpen {
                ForEach(Array(exercise.sets.enumerated()), id: \.element.id) { index, set in
                    setRow(set, number: exercise.number(at: index), label: exercise.label(at: index), of: exercise)
                }
                AddSetButton { edit(exercise.id) { $0.addSet(to: exercise.id) } }
            }
        }
        .id(exercise.id)
    }

    private func setRow(_ set: DraftSet, number: Int?, label: String, of exercise: DraftExercise) -> some View {
        HStack(spacing: exercise.isSided ? 6 : 8) {
            SetNumber(label: number.map(String.init) ?? "热").accessibilityHidden(true)
            ForEach(SetField.all(isSplit: exercise.isSided), id: \.self) { field in
                let cell = SessionStore.Cell(setID: set.id, field: field)
                ValueCell(
                    field: field, value: value(of: cell), loadUnit: exercise.loadUnit, isSplit: exercise.isSided,
                    allowsBlankWeight: exercise.allowsBlankWeight, owner: "\(exercise.name) \(label)", isEditing: editing == cell,
                    isFollowing: field == .weight && movesBothSides && editing == .init(setID: set.id, field: .left)
                ) { editing = editing == cell ? nil : cell }
            }
            if !exercise.isSided { Spacer(minLength: 0) }
            Menu {
                Button(set.isWarmup ? "改成正式组" : "改成热身组", systemImage: "flame") {
                    edit(exercise.id) { $0.updateSet(set.id) { $0.isWarmup.toggle() } }
                }
                Button("复制这一组", systemImage: "plus.square.on.square") { edit(exercise.id) { $0.duplicateSet(set.id) } }
                if exercise.sets.count > 1 {
                    Button("删除", systemImage: "trash", role: .destructive) {
                        if editing?.setID == set.id { editing = nil }
                        edit(exercise.id) { _ = $0.removeSet(set.id) }
                    }
                }
            } label: { MoreLabel() }
                .accessibilityLabel("\(exercise.name) \(label)的更多操作")
        }
    }

    // MARK: - 改数字

    /// 点开就能改：直接打开第一组正式组的重量。
    private func toggle(_ exercise: DraftExercise) {
        if openID == exercise.id {
            openID = nil
            editing = nil
        } else {
            openID = exercise.id
            editing = firstCell(of: exercise)
        }
    }

    private func firstCell(of exercise: DraftExercise) -> SessionStore.Cell? {
        let first = exercise.sets.first { !$0.isWarmup } ?? exercise.sets.first
        return first.map { .init(setID: $0.id, field: exercise.isSided ? .left : .weight) }
    }

    private func edit(_ exerciseID: String, _ change: (inout SessionDraft) -> Void) {
        // 按时间减掉的组就此定下来，不然刚加的一组又会被减掉。
        if minutes != nil {
            plan.exercises = planned
            minutes = nil
        }
        change(&plan)
        changed.insert(exerciseID)
        suggested[exerciseID] = nil
        if let index = exercises.firstIndex(where: { $0.id == exerciseID }) { plan.exercises[index].note = nil }
    }

    private func swapSuggestion(_ exercise: DraftExercise) {
        guard let index = exercises.firstIndex(where: { $0.id == exercise.id }) else { return }
        editing = nil
        withAnimation(.snappy) {
            if let before = suggested.removeValue(forKey: exercise.id) {
                plan.exercises[index] = before
            } else {
                suggested[exercise.id] = plan.exercises[index]
                plan.exercises[index].repeatPrevious()
            }
        }
        changed.insert(exercise.id)
    }

    private func value(of cell: SessionStore.Cell) -> Double? {
        guard let set = plan.set(cell.setID) else { return nil }
        return switch cell.field {
        case .left: set.leftKg
        case .weight: set.weightKg
        case .reps: set.reps.map(Double.init)
        }
    }

    private var canMoveBothSides: Bool {
        guard let editing, let set = plan.set(editing.setID), plan.exercise(owning: editing.setID)?.isSided == true else { return false }
        return editing.field == .left && set.leftKg == set.weightKg || editing.field == .weight && set.leftKg == nil
    }

    @ViewBuilder private var bottomPanel: some View {
        if let cell = editing, let exercise = plan.exercise(owning: cell.setID),
           let index = exercise.sets.firstIndex(where: { $0.id == cell.setID }) {
            let next = cell.field.next(isSplit: exercise.isSided)
            DialPanel(
                kind: .init(cell.field, unit: exercise.loadUnit),
                title: "\(exercise.name) · \(exercise.label(at: index))"
                    + SideNote.text(cell.field, isSplit: exercise.isSided, movesBoth: movesBothSides),
                id: cell,
                value: Binding { value(of: cell) } set: { new in
                    guard value(of: cell) != new else { return }
                    edit(exercise.id) { $0.setValue(new, for: cell.field, of: cell.setID, bothSides: movesBothSides) }
                },
                switchTo: next.name(isSplit: exercise.isSided),
                onSwitch: { editing = .init(setID: cell.setID, field: next) },
                load: cell.field == .reps ? nil : .init(
                    isSplit: exercise.isSided,
                    setUnit: { unit in
                        library.setUnit(unit, of: exercise.id)
                        edit(exercise.id) { $0.setUnit(unit, of: exercise.id) }
                    },
                    setSplit: { isOn in
                        edit(exercise.id) { $0.setSplit(isOn, of: exercise.id) }
                        editing = .init(setID: cell.setID, field: isOn ? .left : .weight)
                        movesBothSides = canMoveBothSides
                    }
                )
            ) { editing = nil }
                .padding(.horizontal, 12).padding(.bottom, 8)
                .transition(.move(edge: .bottom).combined(with: .opacity))
        } else {
            FilledButton(title: "开始训练", icon: "play.fill") {
                session.start(planned, like: library.recent.first { $0.id == sourceID })
            }
            .padding(.horizontal, 20).padding(.vertical, 8).fadesContentBehind()
            .transition(.move(edge: .bottom).combined(with: .opacity))
        }
    }

    private var planned: [DraftExercise] { minutes.map { exercises.trimmed(toMinutes: $0) } ?? exercises }

    private var timeMenu: some View {
        Menu {
            Picker("今天有多少时间", selection: $minutes) {
                Text("不赶时间").tag(Int?.none)
                ForEach([60, 45, 30, 20], id: \.self) { Text("\($0) 分钟以内").tag(Int?.some($0)) }
            }
        } label: {
            HStack(spacing: 4) {
                Text("约 \(planned.estimatedMinutes) 分钟").monospacedDigit()
                Image(systemName: "chevron.up.chevron.down").font(.fmSmall)
            }
            .font(.fmBody.weight(.semibold)).foregroundStyle(Palette.primary).frame(minHeight: 44)
        }
    }

    /// 同名的只留最近一次；正在照着练的那次一定在里面。
    private var sources: [WorkoutSummary] {
        var titles = Set<String>()
        var picked = library.recent.filter { titles.insert($0.title).inserted }.prefix(6).map(\.self)
        if let sourceID, !picked.contains(where: { $0.id == sourceID }),
           let current = library.recent.first(where: { $0.id == sourceID }) {
            picked.removeAll { $0.title == current.title }
            picked.insert(current, at: 0)
        }
        return picked
    }

    private func load() async {
        (openID, editing, changed, suggested) = (nil, nil, [], [:])
        guard let sourceID else {
            plan.exercises = []
            return
        }
        let ids: [String]
        if sourceID == Self.adviceID {
            ids = advice?.exercises.map(\.id) ?? []
        } else if let known = library.recent.first(where: { $0.id == sourceID })?.exerciseIds {
            ids = known
        } else {
            ids = (try? await library.detail(sourceID))?.groups(order: []).map(\.id) ?? []
        }
        guard !Task.isCancelled else { return }
        plan.exercises = ids.compactMap { library.exercises[$0] }.map { following(advice, DraftExercise($0, unit: library.unit(of: $0.id))) }
        await fillHistory(ids)
    }

    /// 照着教练练时，组数和次数按他说的来。
    private func following(_ advice: CoachAnswer.Workout?, _ exercise: DraftExercise) -> DraftExercise {
        guard sourceID == Self.adviceID, let advice,
              let planned = advice.exercises.first(where: { $0.id == exercise.id }) else { return exercise }
        return exercise.following(sets: planned.sets, reps: planned.reps, isLight: advice.light)
    }

    private func add(_ ids: [String]) {
        plan.exercises += ids.compactMap { library.exercises[$0] }.map { DraftExercise($0, unit: library.unit(of: $0.id)) }
        Task { await fillHistory(ids) }
    }

    /// 每个动作都看它自己最近两次，不一定是照着的那次。
    private func fillHistory(_ ids: [String]) async {
        for id in ids {
            guard let exercise = library.exercises[id], let prepared = try? await library.prepared(exercise),
                  !Task.isCancelled, let index = exercises.firstIndex(where: { $0.id == id }) else { continue }
            if changed.contains(id) {
                plan.exercises[index].previous = prepared.previous
            } else {
                plan.exercises[index] = following(advice, prepared)
                if openID == id, editing != nil { editing = firstCell(of: plan.exercises[index]) }
            }
        }
    }
}
