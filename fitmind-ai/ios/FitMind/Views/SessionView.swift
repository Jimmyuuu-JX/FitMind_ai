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
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(28)
        .sensoryFeedback(.impact(weight: .heavy), trigger: session.startedTick)
        .sensoryFeedback(.impact(weight: .medium), trigger: session.completedTick)
        .sensoryFeedback(.warning, trigger: session.rejectedTick)
        .sensoryFeedback(trigger: session.isRestFinished) { _, finished in finished ? .success : nil }
    }
}

private struct ActiveSessionView: View {
    let draft: SessionDraft
    @Environment(SessionStore.self) private var session
    @State private var picker: PickerPurpose?
    @State private var isNoteOpen = false
    @State private var isConfirmingDiscard = false
    @State private var isConfirmingFinish = false

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                List {
                    ForEach(draft.exercises) { exercise in
                        ExerciseSection(exercise: exercise, draft: draft) { picker = .replace(exercise.id) }
                    }
                    Section {
                        Button { picker = .add } label: {
                            Label("加动作", systemImage: "plus")
                                .font(.fmHeading).foregroundStyle(Palette.primary)
                                .frame(maxWidth: .infinity, minHeight: 52)
                        }
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Palette.card)
                    } footer: {
                        if draft.exercises.isEmpty {
                            Text("先加一个动作。练过的会按上次的重量和次数填好。")
                                .font(.fmCaption).foregroundStyle(Palette.ink3)
                        }
                    }
                }
                .listStyle(.insetGrouped)
                .listSectionSpacing(12)
                .contentMargins(.horizontal, 12, for: .scrollContent)
                .contentMargins(.top, 8, for: .scrollContent)
                .scrollContentBackground(.hidden)
                .background(Palette.bg)
                .environment(\.defaultMinListRowHeight, 0)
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
            .safeAreaInset(edge: .bottom, spacing: 0) { bottomPanels }
            .toolbar { toolbar }
            .navigationBarTitleDisplayMode(.inline)
        }
        .sheet(item: $picker) { purpose in
            ExercisePicker(purpose: purpose, present: Set(draft.exercises.map(\.id))) { ids in
                switch purpose {
                case .add: session.add(ids)
                case .view: break
                case .replace(let old): if let id = ids.first { session.replace(old, with: id) }
                }
            }
        }
        .sheet(isPresented: $isNoteOpen) { NoteEditor(text: draft.note) }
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
            if let rest = draft.rest, session.editing == nil {
                RestBar(rest: rest, next: draft.nextSet(after: rest.sourceSetID))
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
            if let cell = session.editing, let exercise = draft.exercise(owning: cell.setID) {
                DialPanel(cell: cell, exercise: exercise, rest: draft.rest)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
        .animation(.snappy(duration: 0.32), value: session.editing == nil)
        .animation(.snappy(duration: 0.32), value: draft.rest == nil)
        .animation(.snappy(duration: 0.32), value: session.notice)
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            Menu("本次训练", systemImage: "ellipsis") {
                Button("写备注", systemImage: "square.and.pencil") { isNoteOpen = true }
                Button("先收起来", systemImage: "chevron.down") { session.isPresented = false }
                Button("放弃这次训练", systemImage: "trash", role: .destructive) {
                    if draft.isTouched { isConfirmingDiscard = true } else { session.discard() }
                }
            }
            .confirmationDialog("放弃后这次记的数据不会保存", isPresented: $isConfirmingDiscard, titleVisibility: .visible) {
                Button("放弃", role: .destructive, action: session.discard)
                Button("再练一会儿", role: .cancel) {}
            }
        }
        ToolbarItem(placement: .principal) {
            VStack(spacing: 0) {
                Text(draft.startedAt, style: .timer).font(.fmHeading).monospacedDigit()
                    .multilineTextAlignment(.center)
                Text("\(draft.completedSets)/\(draft.totalSets) 组")
                    .font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3)
                    .contentTransition(.numericText(value: Double(draft.completedSets)))
                    .animation(.snappy, value: draft.completedSets)
            }
            .foregroundStyle(Palette.ink)
        }
        ToolbarItem(placement: .topBarTrailing) {
            Button {
                let left = draft.totalSets - draft.completedSets
                if draft.completedSets > 0 && left > 0 { isConfirmingFinish = true } else { finish() }
            } label: {
                if session.saveState == .saving { ProgressView() } else { Text("完成").fontWeight(.semibold) }
            }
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

    private func finish() { Task { await session.finish() } }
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
    var onReplace: () -> Void
    @Environment(SessionStore.self) private var session

    var body: some View {
        Section {
            header.id(exercise.id)
            ForEach(Array(exercise.sets.enumerated()), id: \.element.id) { index, set in
                SetRow(
                    set: set, label: set.isWarmup ? "热" : "\(index + 1)",
                    previous: exercise.previousSet(at: index), exerciseName: exercise.name
                )
                .id(set.id)
                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                    Button("删除", role: .destructive) { session.removeSet(set.id) }.tint(Palette.danger)
                }
            }
            Button { session.addSet(to: exercise.id) } label: {
                Text("加一组").font(.fmBody.weight(.semibold)).foregroundStyle(Palette.primary)
                    .frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(PressStyle())
            .modifier(PlainRow())
        }
        .listRowBackground(Palette.card)
    }

    private var header: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(exercise.name).font(.fmHeading).foregroundStyle(Palette.ink)
                    if exercise.isDone {
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(Palette.ok)
                            .transition(.scale.combined(with: .opacity))
                            .accessibilityLabel("已做完")
                    }
                }
                Text(exercise.previousSummary.map { "上次 \($0)" } ?? "第一次练这个动作")
                    .font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3).lineLimit(1)
            }
            Spacer(minLength: 0)
            Menu {
                Button("换动作", systemImage: "arrow.left.arrow.right", action: onReplace)
                if exercise.id != draft.exercises.first?.id {
                    Button("上移", systemImage: "arrow.up") { session.move(exercise.id, by: -1) }
                }
                if exercise.id != draft.exercises.last?.id {
                    Button("下移", systemImage: "arrow.down") { session.move(exercise.id, by: 1) }
                }
                Button("删掉这个动作", systemImage: "trash", role: .destructive) { session.removeExercise(exercise.id) }
            } label: {
                Image(systemName: "ellipsis").foregroundStyle(Palette.ink4).frame(width: 44, height: 44)
                    .contentShape(.rect)
            }
            .accessibilityLabel("\(exercise.name) 的更多操作")
        }
        .animation(.snappy, value: exercise.isDone)
        .modifier(PlainRow(top: 8))
    }
}

private struct PlainRow: ViewModifier {
    var top: CGFloat = 0

    func body(content: Content) -> some View {
        content
            .listRowInsets(EdgeInsets(top: top, leading: 12, bottom: 0, trailing: 6))
            .listRowSeparator(.hidden)
    }
}

private struct SetRow: View {
    let set: DraftSet
    let label: String
    let previous: PreviousSet?
    let exerciseName: String
    @Environment(SessionStore.self) private var session

    var body: some View {
        HStack(spacing: 8) {
            menu
            Text(comparison.text)
                .font(.fmCaption.weight(comparison.isChange ? .semibold : .regular)).monospacedDigit()
                .foregroundStyle(comparison.isChange ? Palette.primary : Palette.ink3)
                .lineLimit(1).minimumScaleFactor(0.75)
                .frame(maxWidth: .infinity, alignment: .leading)
            cell(.weight, text: set.weightKg?.kg, unit: "kg")
            cell(.reps, text: set.reps.map(String.init), unit: "次")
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
            Text(label).font(.fmBody.weight(.semibold)).monospacedDigit()
                .foregroundStyle(Palette.ink2).frame(width: 32, height: 44).contentShape(.rect)
        }
        .accessibilityLabel("第 \(label) 组的更多操作")
    }

    private func cell(_ field: SetField, text: String?, unit: String) -> some View {
        let target = SessionStore.Cell(setID: set.id, field: field)
        let isEditing = session.editing == target
        return Button { session.editing = isEditing ? nil : target } label: {
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(text ?? "–").font(.fmRow.weight(.semibold)).monospacedDigit()
                    .foregroundStyle(text == nil ? Palette.ink4 : Palette.ink)
                    .contentTransition(.numericText())
                Text(unit).font(.fmSmall).foregroundStyle(Palette.ink3)
            }
            .lineLimit(1).minimumScaleFactor(0.7)
            .frame(width: field == .weight ? 84 : 64, height: 44)
            .background(isEditing ? Palette.primarySoft : Palette.sunk, in: .rect(cornerRadius: 12))
            .overlay {
                RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.primary, lineWidth: 2).opacity(isEditing ? 1 : 0)
            }
            .animation(.snappy(duration: 0.2), value: isEditing)
            .animation(.snappy(duration: 0.2), value: text)
        }
        .buttonStyle(PressStyle(scale: 0.94))
        .accessibilityLabel("\(exerciseName) 第 \(label) 组\(field == .weight ? "重量" : "次数")")
        .accessibilityValue(text.map { "\($0) \(unit)" } ?? "没填")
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
        .accessibilityLabel("\(exerciseName) 第 \(label) 组")
        .accessibilityValue(set.isCompleted ? "已完成" : "未完成")
    }

    /// 和上次一样时写上次的数字，变了就写差多少。
    private var comparison: (text: String, isChange: Bool) {
        guard let previous else { return ("", false) }
        if let weight = set.weightKg, weight != previous.weightKg {
            let delta = weight - previous.weightKg
            return ("\(delta > 0 ? "+" : "−")\(abs(delta).kg) kg", true)
        }
        if let reps = set.reps, reps != previous.reps {
            let delta = reps - previous.reps
            return ("\(delta > 0 ? "+" : "−")\(abs(delta)) 次", true)
        }
        return (previous.weightKg == 0 ? "自重×\(previous.reps)" : "\(previous.weightKg.kg)×\(previous.reps)", false)
    }
}

struct NoticeBar: View {
    @Environment(SessionStore.self) private var session

    var body: some View {
        if let notice = session.notice {
            HStack(spacing: 12) {
                Text(notice.text).font(.fmBody).foregroundStyle(Palette.onFloat)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if let undo = notice.undo {
                    Button("撤销") { session.undo(undo) }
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
