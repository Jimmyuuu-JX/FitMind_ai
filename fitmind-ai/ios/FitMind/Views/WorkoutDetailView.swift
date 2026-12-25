import SwiftUI

struct WorkoutDetailView: View {
    @State private var workout: WorkoutSummary
    @State private var detail: WorkoutDetail?
    @State private var hasFailed = false
    @State private var isConfirmingDelete = false
    @State private var isDeleting = false
    @State private var deleteFailed = false
    @State private var edit: WorkoutEdit?
    @State private var shown: Exercise?
    @State private var colorFailed = false
    @Environment(WorkoutLibrary.self) private var library
    @Environment(SessionStore.self) private var session
    @Environment(Router.self) private var router
    @Environment(\.dismiss) private var dismiss

    init(workout: WorkoutSummary) {
        _workout = State(initialValue: workout)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if sameDay.count > 1 { dayPicker }
                    facts
                    colors
                    if let detail {
                        ForEach(detail.groups(order: workout.exerciseIds ?? [])) { group($0) }
                    } else if hasFailed {
                        RetryView(title: "没取到这次训练", detail: "记录还在，再试一次就好。") { await load() }
                    } else {
                        RoundedRectangle(cornerRadius: 20).fill(Palette.sunk).frame(height: 160)
                    }
                }
                .padding(20)
            }
            .background(Palette.bg)
            .navigationTitle(workout.title).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { moreMenu }
                ToolbarItem(placement: .topBarTrailing) { Button("好") { dismiss() }.fontWeight(.semibold) }
            }
            .safeAreaInset(edge: .bottom) {
                if session.draft == nil {
                    FilledButton(title: "照这次再练", icon: "arrow.clockwise") {
                        router.repeatAfterDetail = workout
                        dismiss()
                    }
                    .disabled(isDeleting)
                    .padding(.horizontal, 20).padding(.vertical, 8)
                }
            }
        }
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(28)
        .task(id: workout.id) { await load() }
        .sheet(item: $shown) { ExerciseDetailSheet(exercise: $0) }
        .alert("颜色没存上", isPresented: $colorFailed) {
            Button("好") {}
        } message: {
            Text("已经变回原来的，稍后再试。")
        }
        .sheet(item: $edit) { edit in
            WorkoutEditView(edit) { show($0) }
        }
        .alert("没删掉，这次训练还在", isPresented: $deleteFailed) {
            Button("好") {}
        } message: {
            Text("检查一下网络，稍后再试。")
        }
    }

    private var moreMenu: some View {
        Menu("更多", systemImage: "ellipsis") {
            Button("修改", systemImage: "pencil") {
                guard let detail else { return }
                edit = WorkoutEdit(detail, order: workout.exerciseIds ?? [], exercises: library.exercises)
            }
            .disabled(detail == nil)
            Button("删除这次训练", systemImage: "trash", role: .destructive) { isConfirmingDelete = true }
        }
        .disabled(isDeleting)
        .confirmationDialog("删除后找不回来", isPresented: $isConfirmingDelete, titleVisibility: .visible) {
            Button("删除这次训练", role: .destructive) {
                Task {
                    isDeleting = true
                    do {
                        try await library.delete(workout.id)
                        session.notice = .init(text: "已删除这次训练")
                        dismiss()
                    } catch {
                        deleteFailed = true
                    }
                    isDeleting = false
                }
            }
            Button("取消", role: .cancel) {}
        }
    }

    /// 同一天练了几次时，按先后切换。
    private var sameDay: [WorkoutSummary] {
        library.recent
            .filter { Calendar.training.isDate($0.performedAt, inSameDayAs: workout.performedAt) }
            .sorted { $0.performedAt < $1.performedAt }
    }

    private var dayPicker: some View {
        Picker("这一天的训练", selection: $workout) {
            ForEach(Array(sameDay.enumerated()), id: \.element.id) { index, item in
                Text("第 \(index + 1) 次 · \(item.performedAt.clockLabel)").tag(item)
            }
        }
        .pickerStyle(.segmented)
    }

    private var facts: some View {
        HStack(spacing: 0) {
            fact(workout.totalVolume.map(tonnage) ?? "—", "总重量")
            fact("\(workout.setsCount)", "组")
            fact(workout.durationText ?? "—", timeRange ?? "时长")
            fact(workout.performedAt.dayLabel(), weekday)
        }
        .padding(.vertical, 16)
        .card()
    }

    /// 日历和列表里用什么颜色。第一个是不挑，按练的部位来。
    private var colors: some View {
        HStack(spacing: 0) {
            swatch(nil)
            ForEach(WorkoutColor.allCases, id: \.self, content: swatch)
        }
        .padding(.horizontal, 8).padding(.vertical, 4)
        .card()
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

    private func group(_ group: WorkoutDetail.Group) -> some View {
        var number = 0
        let labels = group.sets.map { set -> String in
            if set.isWarmup { return "热" }
            number += 1
            return "\(number)"
        }
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                if let exercise = library.exercises[group.id] {
                    Button { shown = exercise } label: { ExerciseFigure(exercise: exercise, size: 48) }
                        .buttonStyle(PressStyle()).accessibilityLabel("看\(exercise.nameZh)怎么做")
                }
                Text(library.exercises[group.id]?.nameZh ?? "未知动作").font(.fmHeading).foregroundStyle(Palette.ink)
                Spacer()
                if group.volume > 0 {
                    Text(tonnage(group.volume)).font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3)
                }
            }
            ForEach(Array(zip(group.sets, labels)), id: \.0.id) { set, label in
                HStack(spacing: 12) {
                    Text(label).foregroundStyle(Palette.ink3).frame(width: 24, alignment: .leading)
                    Text(PreviousSet(weightKg: set.weightKg, reps: set.reps, isWarmup: set.isWarmup).loadText)
                        .foregroundStyle(set.isWarmup ? Palette.ink3 : Palette.ink)
                }
                .font(.fmRow).monospacedDigit()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .card()
    }

    /// 改完之后，顶上的数字和各组都换成新的。
    private func show(_ saved: WorkoutDetail?) {
        detail = saved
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
        if saved == nil { Task { await load() } }
    }

    private func load() async {
        hasFailed = false
        do {
            detail = try await library.detail(workout.id)
        } catch is CancellationError {
        } catch {
            hasFailed = true
        }
    }

    private var weekday: String {
        ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][Calendar.training.component(.weekday, from: workout.performedAt) - 1]
    }

    private var timeRange: String? {
        guard let detail, let start = detail.startedAt, let end = detail.endedAt else { return nil }
        return "\(start.clockLabel)–\(end.clockLabel)"
    }
}
