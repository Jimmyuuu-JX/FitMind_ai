import SwiftUI

struct HistoryView: View {
    @Environment(WorkoutLibrary.self) private var library
    @Environment(Router.self) private var router
    @State private var month = Date.now.startOfMonth
    @State private var movesForward = false
    @State private var hasFailed = false
    @State private var isLoadingMonth = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    switch library.state {
                    case .loading:
                        RoundedRectangle(cornerRadius: 20).fill(Palette.sunk).frame(height: 380)
                    case .failed:
                        RetryView(title: "没取到训练记录", detail: "你的记录都还在，再试一次就好。") { await library.load() }
                    case .loaded where library.recent.isEmpty:
                        EmptyPage(title: "还没有训练记录", detail: "练完一次，日历上就会亮起来。", button: "去今天页开始") {
                            router.tab = .today
                        }
                    case .loaded:
                        calendar
                        list
                    }
                }
                .padding(20)
            }
            .background(Palette.bg)
            .refreshable { await library.load() }
            .safeAreaInset(edge: .bottom, spacing: 0) { SessionShortcut() }
            .navigationTitle("记录")
        }
        .task(id: month) { await loadMonth() }
    }

    private var workouts: [WorkoutSummary] {
        library.recent.filter { $0.performedAt >= month && $0.performedAt < month.addingMonths(1) }
    }

    private var isCurrentMonth: Bool { month == Date.now.startOfMonth }

    private func loadMonth() async {
        isLoadingMonth = true
        do {
            try await library.loadOlder(until: month)
            hasFailed = false
        } catch is CancellationError {
            return
        } catch {
            hasFailed = true
        }
        isLoadingMonth = false
    }

    private func turn(_ offset: Int) {
        guard offset < 0 || !isCurrentMonth else { return }
        movesForward = offset > 0
        withAnimation(.snappy(duration: 0.32)) { month = month.addingMonths(offset) }
    }

    // MARK: - 月历

    private var calendar: some View {
        VStack(spacing: 12) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.fmConclusion).foregroundStyle(Palette.ink)
                    Text(summary).font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3)
                }
                Spacer()
                arrow("chevron.left", "上个月") { turn(-1) }
                arrow("chevron.right", "下个月") { turn(1) }.disabled(isCurrentMonth).opacity(isCurrentMonth ? 0.35 : 1)
            }
            HStack(spacing: 0) {
                ForEach(["一", "二", "三", "四", "五", "六", "日"], id: \.self) {
                    Text($0).font(.fmSmall).foregroundStyle(Palette.ink3).frame(maxWidth: .infinity)
                }
            }
            .accessibilityHidden(true)
            grid
                .id(month)
                .transition(.asymmetric(
                    insertion: .move(edge: movesForward ? .trailing : .leading).combined(with: .opacity),
                    removal: .move(edge: movesForward ? .leading : .trailing).combined(with: .opacity)
                ))
            if !workouts.isEmpty { legend }
        }
        .padding(16)
        .clipShape(.rect(cornerRadius: 20))
        .card()
        .contentShape(.rect)
        .simultaneousGesture(DragGesture(minimumDistance: 24).onEnded { value in
            guard abs(value.translation.width) > abs(value.translation.height) * 1.5 else { return }
            turn(value.translation.width < 0 ? 1 : -1)
        })
    }

    private func arrow(_ icon: String, _ label: String, action: @escaping () -> Void) -> some View {
        Button(label, systemImage: icon, action: action)
            .labelStyle(.iconOnly).font(.fmHeading).foregroundStyle(Palette.primary).frame(width: 44, height: 44)
    }

    private var grid: some View {
        let byDay = Dictionary(grouping: workouts) { $0.performedAt.startOfDay }
        let first = month.startOfWeek
        let rows = Int((Double(first.days(to: month.addingMonths(1))) / 7).rounded(.up))
        return Grid(horizontalSpacing: 0, verticalSpacing: 0) {
            ForEach(0..<rows, id: \.self) { row in
                GridRow {
                    ForEach(0..<7, id: \.self) { column in
                        let day = first.addingDays(row * 7 + column)
                        if day.startOfMonth == month { cell(day, byDay[day] ?? []) } else { Color.clear.frame(height: 44) }
                    }
                }
            }
        }
    }

    private func cell(_ day: Date, _ workouts: [WorkoutSummary]) -> some View {
        let isToday = day == Date.now.startOfDay
        return Button { router.detail = workouts.last } label: {
            VStack(spacing: 4) {
                Text("\(Calendar.training.component(.day, from: day))")
                    .font(.fmBody.weight(workouts.isEmpty ? .regular : .semibold)).monospacedDigit()
                    .foregroundStyle(day > .now ? Palette.ink4 : workouts.isEmpty ? Palette.ink2 : Palette.ink)
                HStack(spacing: 3) {
                    ForEach(workouts.suffix(3)) { Circle().fill($0.type.color).frame(width: 6, height: 6) }
                }
                .frame(height: 6)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
            .overlay { if isToday { Circle().strokeBorder(Palette.primary, lineWidth: 1.5).frame(width: 42, height: 42) } }
            .contentShape(.rect)
        }
        .buttonStyle(PressStyle(scale: 0.9))
        .disabled(workouts.isEmpty)
        .accessibilityLabel(day.dayLabel() + (isToday ? "，今天" : ""))
        .accessibilityValue(workouts.isEmpty ? "" : "练过 " + workouts.map(\.type.rawValue).joined(separator: "、"))
    }

    private var legend: some View {
        HStack(spacing: 16) {
            ForEach(TrainingType.allCases.filter { type in workouts.contains { $0.type == type } }, id: \.self) { type in
                HStack(spacing: 6) {
                    Circle().fill(type.color).frame(width: 8, height: 8)
                    Text(type.rawValue).font(.fmCaption).foregroundStyle(Palette.ink2)
                }
            }
            Spacer(minLength: 0)
        }
    }

    private var title: String {
        let parts = Calendar.training.dateComponents([.year, .month], from: month)
        let isThisYear = parts.year == Calendar.training.component(.year, from: .now)
        return (isThisYear ? "" : "\(parts.year ?? 0)年") + "\(parts.month ?? 0)月"
    }

    private var summary: String {
        if workouts.isEmpty { return isLoadingMonth ? "正在取这个月的记录" : hasFailed ? "这个月的记录没取到" : "本月还没有训练" }
        return "本月 \(workouts.count) 次 · \(tonnage(workouts.reduce(0) { $0 + ($1.totalVolume ?? 0) }))"
    }

    // MARK: - 当月列表

    @ViewBuilder private var list: some View {
        if hasFailed {
            RetryView(title: "这个月的记录没取到", detail: "记录都还在，再试一次就好。") { await loadMonth() }
        } else if !workouts.isEmpty {
            WorkoutRows(workouts: workouts)
        } else if !isLoadingMonth {
            DashedPlaceholder(text: "练过的日子会在日历上点亮")
        }
    }
}
