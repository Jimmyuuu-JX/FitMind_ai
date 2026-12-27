import SwiftUI

struct HistoryView: View {
    @Environment(WorkoutLibrary.self) private var library
    @Environment(Router.self) private var router
    @State private var opened: WorkoutSummary?
    /// 要补记的那天。
    @State private var missed: Date?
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
                        EmptyPage(title: "还没有训练记录", detail: "练完一次，日历上就会写着练了什么。", button: "去今天页开始") {
                            router.tab = .today
                        }
                    case .loaded:
                        calendar
                        list
                    }
                }
                .padding(.horizontal, 12).padding(.vertical, 20)
            }
            .background(Palette.bg)
            .refreshable { await library.load() }
            .safeAreaInset(edge: .bottom, spacing: 0) { SessionShortcut() }
            .navigationTitle("记录")
            .navigationDestination(item: $opened) { WorkoutDetailView(workout: $0) }
            .navigationDestination(item: $missed) { WorkoutDetailView(missedAt: $0) }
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
            .padding(.horizontal, 16)
            HStack(spacing: 0) {
                ForEach(["一", "二", "三", "四", "五", "六", "日"], id: \.self) {
                    Text($0).font(.fmSmall).foregroundStyle(Palette.ink3).frame(maxWidth: .infinity)
                }
            }
            .padding(.horizontal, 6)
            .accessibilityHidden(true)
            grid
                .padding(.horizontal, 6)
                .id(month)
                .transition(.asymmetric(
                    insertion: .move(edge: movesForward ? .trailing : .leading).combined(with: .opacity),
                    removal: .move(edge: movesForward ? .leading : .trailing).combined(with: .opacity)
                ))
            Text("点空白的日子，可以补记漏掉的训练").font(.fmCaption).foregroundStyle(Palette.ink3)
        }
        .padding(.vertical, 16)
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
        return Grid(alignment: .top, horizontalSpacing: 0, verticalSpacing: 0) {
            ForEach(0..<rows, id: \.self) { row in
                GridRow {
                    ForEach(0..<7, id: \.self) { column in
                        let day = first.addingDays(row * 7 + column)
                        if day.startOfMonth == month { cell(day, byDay[day] ?? []) } else { Color.clear.frame(height: 1) }
                    }
                }
            }
        }
    }

    private func cell(_ day: Date, _ workouts: [WorkoutSummary]) -> some View {
        let isToday = day == Date.now.startOfDay
        return Button {
            if let last = workouts.last { opened = last } else { missed = usualStart(on: day) }
        } label: {
            VStack(spacing: 3) {
                Text("\(Calendar.training.component(.day, from: day))")
                    .font(.fmBody.weight(workouts.isEmpty && !isToday ? .regular : .semibold)).monospacedDigit()
                    .foregroundStyle(
                        isToday ? Palette.onPrimary : day > .now ? Palette.ink4 : workouts.isEmpty ? Palette.ink2 : Palette.ink
                    )
                    .frame(width: 26, height: 26)
                    .background { if isToday { Circle().fill(Palette.primary) } }
                ForEach(workouts.suffix(2)) { tag($0) }
                if workouts.count > 2 { Text("共 \(workouts.count) 次").font(.system(size: 10)).foregroundStyle(Palette.ink3) }
            }
            .frame(maxWidth: .infinity, minHeight: 60, alignment: .top)
            .padding(.vertical, 3)
            .contentShape(.rect)
        }
        .buttonStyle(PressStyle(scale: 0.94))
        .disabled(workouts.isEmpty && day > .now)
        .accessibilityLabel(day.dayLabel() + (isToday ? "，今天" : ""))
        .accessibilityValue(workouts.isEmpty ? "" : "练过 " + workouts.map(\.title).joined(separator: "、"))
        .accessibilityHint(workouts.isEmpty && day <= .now ? "补记这天的训练" : "")
    }

    /// 补记先按平时开练的钟点填，不会晚于现在。
    private func usualStart(on day: Date) -> Date {
        let times = library.recent.prefix(20).map { $0.performedAt.timeIntervalSince($0.performedAt.startOfDay) }.sorted()
        let usual = times.isEmpty ? 18 * 3600 : (times[times.count / 2] / 300).rounded(.down) * 300
        return min(day.addingTimeInterval(usual), SessionDraft.wholeSecond(.now))
    }

    /// 这天练的叫什么。格子窄，字号固定，最多三行。
    private func tag(_ workout: WorkoutSummary) -> some View {
        Text(workout.title)
            .font(.system(size: 10.5, weight: .medium)).foregroundStyle(Palette.ink)
            .lineLimit(3).multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.leading, 6).padding(.trailing, 2).padding(.vertical, 3)
            .background {
                // 每天一块，圆角要一样大，不跟着卡片边缘变。
                let shape = RoundedRectangle(cornerRadius: 4, style: .circular)
                shape.fill(workout.tint.opacity(0.24))
                    .overlay(alignment: .leading) { Rectangle().fill(workout.tint).frame(width: 3) }
                    .mask(shape)
            }
            .padding(.horizontal, 1.5)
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
            WorkoutRows(workouts: workouts) { opened = $0 }
        } else if !isLoadingMonth {
            DashedPlaceholder(text: "练过的日子会写在日历上")
        }
    }
}
