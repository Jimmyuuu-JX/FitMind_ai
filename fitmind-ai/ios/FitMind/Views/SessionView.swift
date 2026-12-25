import SwiftUI

struct SessionView: View {
    @Environment(SessionStore.self) private var session

    var body: some View {
        ZStack {
            Palette.bg.ignoresSafeArea()
            if let summary = session.summary {
                SummaryView(summary: summary).transition(.opacity.combined(with: .scale(scale: 0.96)))
            } else if let draft = session.draft {
                ActiveSessionView(draft: draft).transition(.opacity)
            } else if let preparation = session.preparation {
                PrepareView(preparation: preparation).transition(.opacity)
            }
        }
        .animation(.smooth(duration: 0.35), value: session.summary)
        .animation(.smooth(duration: 0.35), value: session.draft == nil)
        .sensoryFeedback(.impact(weight: .heavy), trigger: session.startedTick)
        .sensoryFeedback(.impact(weight: .medium), trigger: session.completedTick)
        .sensoryFeedback(.selection, trigger: session.ratedTick)
        .sensoryFeedback(.warning, trigger: session.rejectedTick)
        .sensoryFeedback(trigger: session.draft?.isPaused) { old, new in old != nil && new != nil ? .impact(weight: .medium) : nil }
        .sensoryFeedback(trigger: session.isRestFinished) { _, finished in finished ? .success : nil }
    }
}

private struct ActiveSessionView: View {
    let draft: SessionDraft
    @Environment(SessionStore.self) private var session
    @Environment(WorkoutLibrary.self) private var library
    @State private var picker: PickerPurpose?
    @State private var shown: Exercise?
    @State private var isNoteOpen = false
    @State private var isStartOpen = false
    @State private var isConfirmingDiscard = false
    @State private var isConfirmingFinish = false
    /// 平时只看下一组；要改顺序、改前面的组时才翻开整张单子。
    @State private var showsAll = false

    var body: some View {
        NavigationStack {
            Group {
                if showsAll || draft.exercises.isEmpty {
                    list.transition(.move(edge: .bottom).combined(with: .opacity))
                } else if let next = draft.current {
                    StageView(draft: draft, next: next, onShowAll: { showsAll = true }) { picker = .replace(next.exerciseID) }
                        .transition(.opacity)
                } else {
                    AllDoneView(draft: draft, onAdd: { picker = .add }, onFinish: finish).transition(.opacity)
                }
            }
            .animation(.smooth(duration: 0.35), value: showsAll)
            .animation(.smooth(duration: 0.35), value: draft.current == nil)
            .safeAreaInset(edge: .bottom, spacing: 0) { bottomPanels }
            .toolbar { toolbar }
            .toolbarBackground(.hidden, for: .navigationBar)
            // 黄底在深色模式下也是黄的，按钮跟着用浅色样式。
            .toolbarColorScheme(isYellow ? .light : nil, for: .navigationBar)
            .navigationBarTitleDisplayMode(.inline)
        }
        .sheet(item: $picker) { purpose in
            ExercisePicker(purpose: purpose, present: Set(draft.exercises.map(\.id)), part: part(for: purpose)) { ids in
                switch purpose {
                case .add: session.add(ids)
                case .view: break
                case .replace(let old): if let id = ids.first { session.replace(old, with: id) }
                }
            }
        }
        .sheet(item: $shown) { ExerciseDetailSheet(exercise: $0) }
        .sheet(isPresented: $isNoteOpen) { NoteEditor(text: draft.note) }
        .sheet(isPresented: $isStartOpen) { StartTimeEditor(draft: draft) }
    }

    /// 换动作时先列同一部位的。
    private func part(for purpose: PickerPurpose) -> BodyPart? {
        if case .replace(let id) = purpose { library.exercises[id]?.bodyPart } else { nil }
    }

    private var list: some View {
            ScrollViewReader { proxy in
                List {
                    ForEach(draft.exercises) { exercise in
                        ExerciseSection(exercise: exercise, draft: draft, onShow: { shown = library.exercises[exercise.id] }) {
                            picker = .replace(exercise.id)
                        }
                    }
                    Section {
                        Button { picker = .add } label: {
                            AddExerciseLabel()
                        }
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Palette.card)
                    } footer: {
                        if draft.exercises.isEmpty {
                            Text("先加一个动作。练过的会按上次的重量和次数填好。")
                                .font(.fmCaption).foregroundStyle(Palette.ink3)
                        }
                    }
                    if draft.exercises.isEmpty { UsualExercises(present: []) { session.add([$0]) } }
                }
                .cardList()
                .animation(.snappy(duration: 0.3), value: structure)
                .onChange(of: session.editing) { revealEditedRow(proxy) }
                .onChange(of: draft.exercises.map(\.id)) { old, new in
                    guard let added = new.first(where: { !old.contains($0) }) else { return }
                    withAnimation(.snappy) { proxy.scrollTo(added, anchor: .top) }
                }
                .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in
                    revealEditedRow(proxy)
                }
            }
            .safeAreaInset(edge: .top, spacing: 0) { ProgressLine(done: draft.completedSets, total: draft.totalSets) }
    }

    /// 等拨盘或键盘升起来，再把正在改的那行让到露出来的部分中间。
    private func revealEditedRow(_ proxy: ScrollViewProxy) {
        guard let cell = session.editing else { return }
        Task {
            try? await Task.sleep(for: .milliseconds(80))
            withAnimation(.snappy) { proxy.scrollTo(cell.setID, anchor: .center) }
        }
    }

    /// 只有增删和换位才动画布局；改数字不触发。
    private var structure: [String] { draft.exercises.flatMap { [$0.id] + $0.sets.map(\.id.uuidString) } }

    private var bottomPanels: some View {
        VStack(spacing: 8) {
            NoticeBar()
            // 调数字时倒计时并进拨盘里，给列表多留地方。
            if draft.isPaused, showsAll, session.editing == nil {
                PausedBar().transition(.move(edge: .bottom).combined(with: .opacity))
            } else if let rest = draft.rest, session.editing == nil, showsAll, !session.isRestFinished {
                RestBar(rest: rest, next: draft.current)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
            if showsAll, session.editing == nil, draft.current != nil {
                FilledButton(title: "回到下一组", icon: "chevron.down") { showsAll = false }
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
            if let cell = session.editing, let exercise = draft.exercise(owning: cell.setID) {
                DialPanel(
                    kind: .init(cell.field, unit: exercise.loadUnit), title: title(of: cell, in: exercise), id: cell,
                    value: Binding { session.value(of: cell) } set: { session.setValue($0, of: cell) },
                    rest: draft.isPaused ? nil : draft.rest,
                    switchTo: cell.field.next(isSplit: exercise.isSided).name(isSplit: exercise.isSided),
                    onSwitch: { session.editing = .init(setID: cell.setID, field: cell.field.next(isSplit: exercise.isSided)) },
                    load: cell.field == .reps ? nil : .init(
                        isSplit: exercise.isSided, setUnit: { session.setUnit($0, of: exercise.id) },
                        setSplit: { session.setSplit($0, of: exercise.id) }
                    )
                ) { session.editing = nil }
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
        .background { if showsAll, session.editing == nil { Color.clear.fadesContentBehind() } }
        .animation(.snappy(duration: 0.32), value: session.editing == nil)
        .animation(.snappy(duration: 0.32), value: draft.rest == nil)
        .animation(.snappy(duration: 0.32), value: draft.isPaused)
        .animation(.snappy(duration: 0.32), value: session.notice)
    }

    private func title(of cell: SessionStore.Cell, in exercise: DraftExercise) -> String {
        let set = exercise.sets.firstIndex { $0.id == cell.setID }.map { "\(exercise.name) · \(exercise.label(at: $0))" } ?? exercise.name
        return set + SideNote.text(cell.field, isSplit: exercise.isSided, movesBoth: session.movesBothSides)
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            BackButton().tint(isYellow ? Palette.onSun : Palette.primary)
        }
        ToolbarItem(placement: .topBarTrailing) {
            Menu("本次训练", systemImage: "ellipsis") {
                if !showsAll, let next = draft.current {
                    Button("看动作怎么做", systemImage: "figure.strengthtraining.traditional") {
                        shown = library.exercises[next.exerciseID]
                    }
                    Button("器械被占，先练别的", systemImage: "arrow.uturn.right") { session.postpone(next.exerciseID) }
                        .disabled(draft.exercises.count { !$0.isDone } < 2)
                    Button("换个动作", systemImage: "arrow.left.arrow.right") { picker = .replace(next.exerciseID) }
                    Button("加动作", systemImage: "plus") { picker = .add }
                    Divider()
                }
                Button("写备注", systemImage: "square.and.pencil") { isNoteOpen = true }
                Button("放弃这次训练", systemImage: "trash", role: .destructive) {
                    if draft.isTouched { isConfirmingDiscard = true } else { session.discard() }
                }
            }
            .tint(isYellow ? Palette.onSun : Palette.primary)
            .confirmationDialog("放弃后这次记的数据不会保存", isPresented: $isConfirmingDiscard, titleVisibility: .visible) {
                Button("放弃", role: .destructive, action: session.discard)
                Button("再练一会儿", role: .cancel) {}
            }
        }
        ToolbarItem(placement: .principal) {
            ClockMenu(draft: draft, ink: isYellow ? Palette.onSun : Palette.ink) { isStartOpen = true }
        }
        ToolbarItem(placement: .topBarTrailing) {
            Button {
                let left = draft.totalSets - draft.completedSets
                if draft.completedSets > 0 && left > 0 { isConfirmingFinish = true } else { finish() }
            } label: {
                if session.saveState == .saving { ProgressView() } else { Text("完成").fontWeight(.semibold) }
            }
            .tint(isYellow ? Palette.onSun : Palette.primary)
            .disabled(session.saveState == .saving)
            .confirmationDialog(
                "还有 \(draft.totalSets - draft.completedSets) 组没打勾，不会记入",
                isPresented: $isConfirmingFinish, titleVisibility: .visible
            ) {
                Button("保存这次训练", action: finish)
                Button("再练一会儿", role: .cancel) {}
            }
        }
    }

    /// 该上了，或者都做完了：整屏是黄的，标题要用深色。
    private var isYellow: Bool {
        !showsAll && !draft.exercises.isEmpty && (draft.current == nil || draft.rest != nil && session.isRestFinished)
    }

    private func finish() { Task { await session.finish() } }
}

/// 退回标签页；进行中的训练不受影响。
struct BackButton: View {
    @Environment(SessionStore.self) private var session

    var body: some View {
        Button("返回", systemImage: "chevron.backward") { session.isPresented = false }.labelStyle(.iconOnly)
    }
}

private struct ProgressLine: View {
    var done: Int
    var total: Int

    var body: some View {
        Palette.line
            .overlay(alignment: .leading) {
                GeometryReader { proxy in
                    Palette.primary
                        .frame(width: proxy.size.width * (total == 0 ? 0 : Double(done) / Double(total)))
                }
            }
            .frame(height: 3)
            .animation(.smooth(duration: 0.35), value: done)
            .animation(.smooth(duration: 0.35), value: total)
            .accessibilityHidden(true)
    }
}

private struct ExerciseSection: View {
    let exercise: DraftExercise
    let draft: SessionDraft
    var onShow: () -> Void
    var onReplace: () -> Void
    @Environment(SessionStore.self) private var session
    @Environment(WorkoutLibrary.self) private var library

    var body: some View {
        Section {
            header.id(exercise.id)
            ForEach(Array(exercise.sets.enumerated()), id: \.element.id) { index, set in
                SetRow(
                    set: set, label: exercise.number(at: index).map(String.init) ?? "热",
                    previous: exercise.previousSet(at: index), exercise: exercise
                )
                .id(set.id)
                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                    Button("删除", role: .destructive) { session.removeSet(set.id) }.tint(Palette.danger)
                }
            }
            AddSetButton { session.addSet(to: exercise.id) }
        }
        .listRowBackground(Palette.card)
    }

    private var header: some View {
        ExerciseCardHeader(
            exercise: library.exercises[exercise.id], name: exercise.name,
            caption: exercise.previousSummary.map { "上次 \($0)" } ?? "第一次练这个动作",
            isDone: exercise.isDone, onShow: onShow
        ) {
            Menu {
                if !exercise.isDone { Button("现在练这个", systemImage: "scope") { session.focus(on: exercise.id) } }
                Button("换动作", systemImage: "arrow.left.arrow.right", action: onReplace)
                if exercise.id != draft.exercises.first?.id {
                    Button("上移", systemImage: "arrow.up") { session.move(exercise.id, by: -1) }
                }
                if exercise.id != draft.exercises.last?.id {
                    Button("下移", systemImage: "arrow.down") { session.move(exercise.id, by: 1) }
                }
                Button("删掉这个动作", systemImage: "trash", role: .destructive) { session.removeExercise(exercise.id) }
            } label: {
                MoreLabel()
            }
            .accessibilityLabel("\(exercise.name) 的更多操作")
        }
    }
}

private struct SetRow: View {
    let set: DraftSet
    let label: String
    let previous: PreviousSet?
    let exercise: DraftExercise
    @Environment(SessionStore.self) private var session

    private var unit: LoadUnit { exercise.loadUnit }

    var body: some View {
        HStack(spacing: exercise.isSided ? 6 : 8) {
            menu
            ForEach(SetField.all(isSplit: exercise.isSided), id: \.self, content: cell)
            if !exercise.isSided {
                Text(change ?? "")
                    .font(.fmCaption.weight(.semibold)).monospacedDigit().foregroundStyle(Palette.primary)
                    .lineLimit(1).minimumScaleFactor(0.75)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            check
        }
        .padding(.vertical, 4)
        .modifier(PlainRow())
        .listRowBackground(
            Palette.card.overlay(Palette.okSoft.opacity(set.isCompleted ? 1 : 0))
                .animation(.smooth(duration: 0.25), value: set.isCompleted)
        )
    }

    private var menu: some View {
        Menu {
            Button(set.isWarmup ? "改成正式组" : "改成热身组", systemImage: "flame") {
                session.update(set.id) { $0.isWarmup.toggle() }
            }
            Picker("强度", selection: Binding(get: { set.effort }, set: { value in session.update(set.id) { $0.effort = value } })) {
                ForEach(Effort.allCases, id: \.self) { Text($0.label) }
            }
            .pickerStyle(.menu)
            Button("复制这一组", systemImage: "plus.square.on.square") { session.duplicate(set.id) }
            Button("删除", systemImage: "trash", role: .destructive) { session.removeSet(set.id) }
        } label: {
            SetNumber(label: label, change: exercise.isSided ? change : nil)
        }
        .accessibilityLabel("第 \(label) 组的更多操作")
    }

    private func cell(_ field: SetField) -> some View {
        let target = SessionStore.Cell(setID: set.id, field: field)
        let isEditing = session.editing == target
        return ValueCell(
            field: field, value: session.value(of: target), loadUnit: unit, isSplit: exercise.isSided,
            allowsBlankWeight: exercise.allowsBlankWeight, owner: "\(exercise.name) 第 \(label) 组", isEditing: isEditing,
            isFollowing: field == .weight && session.movesBothSides && session.editing?.setID == set.id
        ) { session.editing = isEditing ? nil : target }
    }

    private var check: some View {
        Button { session.toggle(set.id) } label: {
            Image(systemName: set.isCompleted ? "checkmark.circle.fill" : "circle")
                .font(.system(size: 28, weight: .medium))
                .foregroundStyle(set.isCompleted ? Palette.ok : Palette.ink4)
                .contentTransition(.symbolEffect(.replace.downUp))
                .symbolEffect(.bounce, value: set.isCompleted)
                .frame(width: 44, height: 44).contentShape(.rect)
        }
        .buttonStyle(PressStyle(scale: 0.85))
        .accessibilityLabel("\(exercise.name) 第 \(label) 组")
        .accessibilityValue(set.isCompleted ? "已完成" : "未完成")
    }

    /// 比上次多了或少了多少；一样就不写，上次的数字在动作名下面。
    private var change: String? {
        guard let previous else { return nil }
        func signed(_ delta: Double, _ unit: String) -> String { "\(delta > 0 ? "+" : "−")\(abs(delta).kg) \(unit)" }
        if set.weightKg != nil, set.heavierKg != previous.heavierKg {
            return signed(unit.value(set.heavierKg) - unit.value(previous.heavierKg), unit.rawValue)
        }
        guard let reps = set.reps, reps != previous.reps else { return nil }
        return signed(Double(reps - previous.reps), "次")
    }
}

struct NoticeBar: View {
    @Environment(SessionStore.self) private var session

    var body: some View {
        if let notice = session.notice {
            HStack(spacing: 12) {
                Text(notice.text).font(.fmBody).foregroundStyle(Palette.onFloat)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if notice.undo != nil || notice.before != nil {
                    Button("撤销") { session.undo(notice) }
                        .font(.fmBody.weight(.semibold)).foregroundStyle(Palette.sun)
                        .frame(minWidth: 44, minHeight: 44)
                } else {
                    Button("知道了", systemImage: "xmark") { session.notice = nil }
                        .labelStyle(.iconOnly).foregroundStyle(Palette.onFloat2)
                        .frame(minWidth: 44, minHeight: 44)
                }
            }
            .padding(.leading, 16).padding(.trailing, 8).padding(.vertical, 4)
            .background(Palette.float, in: .rect(cornerRadius: 20))
            .padding(.horizontal, session.isPresented ? 0 : 12)
            .transition(.move(edge: .bottom).combined(with: .opacity))
            .task(id: notice.id) {
                try? await Task.sleep(for: .seconds(notice.isError ? 8 : 5))
                if !Task.isCancelled && session.notice?.id == notice.id { session.notice = nil }
            }
        }
    }
}

private struct NoteEditor: View {
    @State var text: String
    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss
    @FocusState private var isFocused: Bool

    var body: some View {
        NavigationStack {
            TextEditor(text: $text)
                .font(.fmRow).scrollContentBackground(.hidden).padding(16)
                .background(Palette.bg)
                .focused($isFocused)
                .navigationTitle("训练备注").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("好") { dismiss() }
                    }
                }
        }
        .presentationDetents([.medium, .large])
        .onAppear { isFocused = true }
        .onDisappear { session.setNote(String(text.prefix(2000))) }
    }
}
