import SwiftUI

/// 看一次练过的训练，点「修改」就在原地改。动作卡片和训练中是同一张。
struct WorkoutDetailView: View {
    private enum Target: Hashable { case minutes, set(SessionStore.Cell) }

    @State private var workout: WorkoutSummary
    /// 页面上现在的样子。
    @State private var page: WorkoutEdit?
    /// 动手改之前的样子；不在改就是空的。
    @State private var before: WorkoutEdit?
    @State private var target: Target?
    @State private var hasFailed = false
    @State private var isSaving = false
    @State private var saveFailed = false
    @State private var message: String?
    @State private var isConfirmingDiscard = false
    @State private var isPicking = false
    @State private var isConfirmingDelete = false
    @State private var isDeleting = false
    @State private var deleteFailed = false
    @State private var shown: Exercise?
    @State private var colorFailed = false
    @Environment(WorkoutLibrary.self) private var library
    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss

    init(workout: WorkoutSummary) {
        _workout = State(initialValue: workout)
    }

    private var isEditing: Bool { before != nil }
    private var isChanged: Bool { before != nil && page != before || saveFailed }

    var body: some View {
        ScrollViewReader { proxy in
            List {
                if isEditing { time } else { overview }
                if let page {
                    ForEach(page.groups) { section($0) }
                    if isEditing { editingExtras }
                } else if hasFailed {
                    RetryView(title: "没取到这次训练", detail: "记录还在，再试一次就好。") { await load() }
                        .listRowBackground(Color.clear)
                } else {
                    RoundedRectangle(cornerRadius: 20).fill(Palette.sunk).frame(height: 160)
                        .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                }
            }
            .cardList()
            .scrollDismissesKeyboard(.interactively)
            .disabled(isSaving)
            .animation(.snappy(duration: 0.3), value: page?.groups.flatMap { [$0.id] + $0.sets.map(\.id.uuidString) })
            .animation(.snappy(duration: 0.3), value: isEditing)
            .onChange(of: target) { reveal(proxy) }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in reveal(proxy) }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { bottomPanels }
        .formMessage(message)
        .navigationTitle(isEditing ? "修改训练" : workout.title).navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(isEditing || isDeleting)
        .toolbar(.hidden, for: .tabBar)
        .toolbar { toolbar }
        .task(id: workout.id) { await load() }
        .onChange(of: page) { message = nil }
        // 照这次开练以后，这一页就不用留着了。
        .onChange(of: session.startedTick) { dismiss() }
        .sheet(item: $shown) { ExerciseDetailSheet(exercise: $0) }
        .sheet(isPresented: $isPicking) {
            ExercisePicker(purpose: .add, present: Set(page?.groups.map(\.id) ?? [])) { ids in
                page?.add(ids.compactMap { library.exercises[$0] })
            }
        }
        .alert("颜色没存上", isPresented: $colorFailed) {
            Button("好") {}
        } message: {
            Text("已经变回原来的，稍后再试。")
        }
        .alert("没删掉，这次训练还在", isPresented: $deleteFailed) {
            Button("好") {}
        } message: {
            Text("检查一下网络，稍后再试。")
        }
    }

    // MARK: - 顶上和底下

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        if isEditing {
            ToolbarItem(placement: .topBarLeading) {
                Button("取消") { if isChanged { isConfirmingDiscard = true } else { leave() } }
                    .disabled(isSaving)
                    .confirmationDialog("改过的还没保存", isPresented: $isConfirmingDiscard, titleVisibility: .visible) {
                        Button("不保存", role: .destructive, action: leave)
                        Button("接着改", role: .cancel) {}
                    }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button { Task { await save() } } label: {
                    if isSaving { ProgressView() } else { Text("保存").fontWeight(.semibold) }
                }
                .disabled(isSaving || !isChanged)
            }
        } else {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("更多", systemImage: "ellipsis") {
                    Button("删除这次训练", systemImage: "trash", role: .destructive) { isConfirmingDelete = true }
                }
                .disabled(isDeleting)
                .confirmationDialog("删除后找不回来", isPresented: $isConfirmingDelete, titleVisibility: .visible) {
                    Button("删除这次训练", role: .destructive) { Task { await delete() } }
                    Button("取消", role: .cancel) {}
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button("修改") { before = page }.fontWeight(.semibold)
                    .disabled(isDeleting || page?.id != workout.id)
            }
        }
    }

    private var bottomPanels: some View {
        VStack(spacing: 8) {
            if isEditing {
                if let target { dial(target).transition(.move(edge: .bottom).combined(with: .opacity)) }
            } else if session.draft != nil {
                SessionShortcut().padding(.horizontal, -12).padding(.bottom, -8)
            } else {
                FilledButton(title: "照这次再练", icon: "arrow.clockwise") { session.prepare(from: workout) }
                    .disabled(isDeleting)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .padding(.horizontal, 12).padding(.bottom, 8)
        .animation(.snappy(duration: 0.32), value: target == nil)
        .animation(.snappy(duration: 0.32), value: isEditing)
    }

    @ViewBuilder private func dial(_ target: Target) -> some View {
        switch target {
        case .minutes:
            DialPanel(
                kind: .minutes, title: "这次训练", id: target,
                value: Binding { page?.minutes.map(Double.init) } set: { page?.minutes = $0.map { Int($0) } }
            ) { self.target = nil }
        case .set(let cell):
            DialPanel(
                kind: .init(cell.field), title: page?.title(of: cell.setID) ?? "", id: target,
                value: Binding { page?.value(cell.field, of: cell.setID) } set: { page?.setValue($0, for: cell.field, of: cell.setID) },
                onSwitch: { self.target = .set(.init(setID: cell.setID, field: cell.field == .weight ? .reps : .weight)) }
            ) { self.target = nil }
        }
    }

    /// 等拨盘或键盘升起来，再把正在改的那行让出来。
    private func reveal(_ proxy: ScrollViewProxy) {
        guard case .set(let cell) = target else { return }
        Task {
            try? await Task.sleep(for: .milliseconds(80))
            withAnimation(.snappy) { proxy.scrollTo(cell.setID, anchor: .center) }
        }
    }

    // MARK: - 时间、数字和颜色

    /// 同一天练了几次时，按先后切换。
    private var sameDay: [WorkoutSummary] {
        library.recent
            .filter { Calendar.training.isDate($0.performedAt, inSameDayAs: workout.performedAt) }
            .sorted { $0.performedAt < $1.performedAt }
    }

    @ViewBuilder private var overview: some View {
        if sameDay.count > 1 {
            Picker("这一天的训练", selection: $workout) {
                ForEach(Array(sameDay.enumerated()), id: \.element.id) { index, item in
                    // 三次以上一行放不下，只写几点。
                    Text((sameDay.count > 2 ? "" : "第 \(index + 1) 次 · ") + item.performedAt.clockLabel).tag(item)
                }
            }
            .pickerStyle(.segmented)
            .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
        }
        Section {
            HStack(spacing: 8) {
                fact(workout.totalVolume.map(tonnage) ?? "—", "总重量")
                fact("\(workout.setsCount)", "组")
                fact(workout.durationText ?? "—", timeRange ?? "时长")
                fact(workout.performedAt.dayLabel(), weekday)
            }
            .padding(.vertical, 16).padding(.horizontal, 8)
            colors
        }
        .listRowInsets(EdgeInsets()).listRowBackground(Palette.card).listRowSeparatorTint(Palette.line)
    }

    private var time: some View {
        Section {
            DatePicker("开始", selection: started, in: ...max(.now, before?.startedAt ?? .now))
                .environment(\.locale, Locale(identifier: "zh_CN"))
            HStack {
                Text("时长")
                Spacer()
                Button { target = target == .minutes ? nil : .minutes } label: {
                    Text(page?.minutes.map { "\($0) 分钟" } ?? "没填").font(.fmRow.weight(.semibold)).monospacedDigit()
                        .padding(.horizontal, 14).frame(minHeight: 44)
                        .background(target == .minutes ? Palette.primarySoft : Palette.sunk, in: .rect(cornerRadius: 12))
                        .overlay {
                            RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.primary, lineWidth: 2)
                                .opacity(target == .minutes ? 1 : 0)
                        }
                }
                .buttonStyle(PressStyle(scale: 0.94))
                .accessibilityLabel("时长").accessibilityValue(page?.minutes.map { "\($0) 分钟" } ?? "没填")
            }
        }
        .font(.fmRow).foregroundStyle(Palette.ink)
        .listRowBackground(Palette.card)
    }

    private var started: Binding<Date> {
        Binding { page?.startedAt ?? workout.performedAt } set: { page?.startedAt = $0 }
    }

    /// 日历和列表里用什么颜色。第一个是不挑，按练的部位来。
    private var colors: some View {
        HStack(spacing: 0) {
            swatch(nil)
            ForEach(WorkoutColor.allCases, id: \.self, content: swatch)
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 8).padding(.vertical, 4)
        .sensoryFeedback(.selection, trigger: workout.color)
    }

    private func swatch(_ color: WorkoutColor?) -> some View {
        let isOn = workout.color == color?.rawValue
        return Button { paint(color) } label: {
            Circle().fill(color?.color ?? workout.type.color).frame(width: 26, height: 26)
                .overlay {
                    if color == nil { Text("默认").font(.system(size: 10, weight: .bold)).foregroundStyle(Palette.card) }
                }
                .padding(4)
                .overlay { Circle().strokeBorder(Palette.ink, lineWidth: 2).opacity(isOn ? 1 : 0) }
                .frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(PressStyle(scale: 0.88))
        .accessibilityLabel(color?.label ?? "默认颜色")
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    private func paint(_ color: WorkoutColor?) {
        let before = workout.color
        guard color?.rawValue != before else { return }
        workout.color = color?.rawValue
        let id = workout.id
        Task {
            do { try await library.setColor(color, of: id) } catch {
                if workout.id == id { workout.color = before }
                colorFailed = true
            }
        }
    }

    private func fact(_ value: String, _ label: String) -> some View {
        VStack(spacing: 4) {
            Text(value).font(.fmHeading).monospacedDigit().foregroundStyle(Palette.ink)
            Text(label).font(.fmSmall).monospacedDigit().foregroundStyle(Palette.ink3)
        }
        .lineLimit(1).minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }

    // MARK: - 动作

    private func section(_ group: WorkoutEdit.Group) -> some View {
        Section {
            ExerciseCardHeader(
                exercise: library.exercises[group.id], name: group.name, caption: group.summary,
                onShow: { shown = library.exercises[group.id] }
            ) {
                if isEditing {
                    Menu {
                        Button("删掉这个动作", systemImage: "trash", role: .destructive) {
                            target = nil
                            page?.removeExercise(group.id)
                        }
                    } label: { MoreLabel() }
                        .accessibilityLabel("\(group.name) 的更多操作")
                }
            }
            ForEach(Array(group.sets.enumerated()), id: \.element.id) { index, set in
                row(set, label: group.label(at: index), in: group).id(set.id)
                    .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                        if isEditing { Button("删除", role: .destructive) { remove(set.id) }.tint(Palette.danger) }
                    }
            }
            if isEditing { AddSetButton { page?.addSet(to: group.id) } }
        }
        .listRowBackground(Palette.card)
    }

    private func row(_ set: WorkoutEdit.EditSet, label: String, in group: WorkoutEdit.Group) -> some View {
        HStack(spacing: 8) {
            let number = SetNumber(label: set.isWarmup ? "热" : label.filter(\.isNumber))
            if isEditing {
                Menu {
                    Button(set.isWarmup ? "改成正式组" : "改成热身组", systemImage: "flame") { page?.toggleWarmup(set.id) }
                    Button("复制这一组", systemImage: "plus.square.on.square") { page?.duplicateSet(set.id) }
                    Button("删除", systemImage: "trash", role: .destructive) { remove(set.id) }
                } label: { number }
                    .accessibilityLabel("\(label)的更多操作")
            } else {
                number.accessibilityLabel(label)
            }
            Spacer(minLength: 0)
            ForEach([SetField.weight, .reps], id: \.self) { field in
                let cell = Target.set(.init(setID: set.id, field: field))
                ValueCell(
                    field: field, value: field == .weight ? set.weightKg : set.reps.map(Double.init),
                    allowsBlankWeight: group.allowsBlankWeight, owner: "\(group.name) \(label)",
                    isEditable: isEditing, isEditing: target == cell
                ) { target = target == cell ? nil : cell }
            }
        }
        .padding(.vertical, isEditing ? 4 : 0).padding(.trailing, 6)
        .modifier(PlainRow())
    }

    private func remove(_ setID: UUID) {
        if case .set(let cell) = target, cell.setID == setID { target = nil }
        page?.removeSet(setID)
    }

    @ViewBuilder private var editingExtras: some View {
        Section {
            Button { isPicking = true } label: {
                Label("加动作", systemImage: "plus").font(.fmHeading).foregroundStyle(Palette.primary)
                    .frame(maxWidth: .infinity, minHeight: 52)
            }
            .listRowInsets(EdgeInsets())
        }
        .listRowBackground(Palette.card)
        Section("备注") {
            TextField("没有备注", text: Binding { page?.note ?? "" } set: { page?.note = $0 }, axis: .vertical)
                .font(.fmRow).lineLimit(1...6).frame(minHeight: 44)
        }
        .listRowBackground(Palette.card)
    }

    // MARK: - 存取

    private func load() async {
        hasFailed = false
        let id = workout.id
        do {
            let detail = try await library.detail(id)
            if workout.id == id { show(detail) }
        } catch is CancellationError {
        } catch {
            hasFailed = page?.id != id
        }
    }

    private func show(_ detail: WorkoutDetail) {
        page = WorkoutEdit(detail, order: workout.exerciseIds ?? [], exercises: library.exercises)
    }

    private func save() async {
        guard let page else { return }
        target = nil
        if let problem = page.problem {
            message = problem
            return
        }
        isSaving = true
        defer { isSaving = false }
        do {
            await finish(with: try await library.save(page, isRetry: saveFailed))
        } catch {
            saveFailed = true
            message = if case .network? = error as? APIError { "网络不太稳，没存完。改的都还在，再点一次保存" }
                else { "没存完。改的都还在，再点一次保存" }
        }
    }

    /// 不要这次的修改。存到一半的，已经存上的部分以服务端为准，要看到真实的样子。
    private func leave() {
        target = nil
        if saveFailed, let id = page?.id {
            Task { await finish(with: try? await library.reload(id)) }
        } else {
            page = before
            before = nil
        }
    }

    /// 改完之后，顶上的数字和各组都换成新的。
    private func finish(with saved: WorkoutDetail?) async {
        if let fresh = library.recent.first(where: { $0.id == workout.id }) {
            workout = fresh
        } else if let saved {
            workout.performedAt = saved.performedAt
            workout.durationMinutes = saved.durationMinutes
            workout.notes = saved.notes
            workout.setsCount = saved.sets.count
            workout.totalVolume = saved.sets.reduce(0) { $0 + $1.weightKg * Double($1.reps) }
            workout.exerciseIds = saved.groups(order: workout.exerciseIds ?? []).map(\.id)
        }
        saveFailed = false
        before = nil
        if let saved {
            show(saved)
        } else {
            page = nil
            await load()
        }
    }

    private func delete() async {
        isDeleting = true
        defer { isDeleting = false }
        do {
            try await library.delete(workout.id)
            session.notice = .init(text: "已删除这次训练")
            dismiss()
        } catch {
            deleteFailed = true
        }
    }

    private var weekday: String {
        ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][Calendar.training.component(.weekday, from: workout.performedAt) - 1]
    }

    private var timeRange: String? {
        guard let detail = page?.original, let start = detail.startedAt, let end = detail.endedAt else { return nil }
        return "\(start.clockLabel)–\(end.clockLabel)"
    }
}
