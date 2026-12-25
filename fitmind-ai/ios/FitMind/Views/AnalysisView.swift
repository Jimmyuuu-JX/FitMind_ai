import Charts
import SwiftUI

struct AnalysisView: View {
    @Environment(WorkoutLibrary.self) private var library
    @Environment(Router.self) private var router

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    switch library.state {
                    case .loading:
                        RoundedRectangle(cornerRadius: 20).fill(Palette.sunk).frame(height: 320)
                    case .failed:
                        RetryView(title: "没加载出来", detail: "你的训练记录都还在，再试一次就好。") { await library.load() }
                    case .loaded where library.recent.isEmpty:
                        EmptyPage(
                            title: "还没有可看的进展",
                            detail: "同一个动作记下两次以后，这里会画出重量走势，也会告诉你练得均不均衡。", button: "去今天页开始"
                        ) { router.tab = .today }
                    case .loaded:
                        ExerciseCard()
                        BalanceCard()
                        WeeklyCard()
                    }
                }
                .padding(20)
            }
            .background(Palette.bg)
            .refreshable { await library.load() }
            .safeAreaInset(edge: .bottom, spacing: 0) { SessionShortcut() }
            .navigationTitle("进展")
        }
    }
}

/// 近 N 周：从本周一往前推 N − 1 周。
private func windowStart(weeks: Int) -> Date { Date.now.startOfWeek.addingDays(-7 * (weeks - 1)) }

/// 每张卡各自加载、各自失败。换条件时旧内容留着，新的到了再换。
private struct LoadingCard<Value: Equatable, Key: Equatable, Content: View>: View {
    var key: Key
    var height: CGFloat
    var load: () async throws -> Value
    @ViewBuilder var content: (Value) -> Content
    @State private var value: Value?
    @State private var hasFailed = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            if hasFailed {
                RetryView(title: "没加载出来", detail: "你的训练记录都还在，再试一次就好。") { await reload() }
                    .frame(maxWidth: .infinity)
            } else if let value {
                content(value)
            } else {
                RoundedRectangle(cornerRadius: 12).fill(Palette.sunk).frame(height: height)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .card()
        .animation(.smooth(duration: 0.25), value: value)
        .task(id: key) { await reload() }
    }

    private func reload() async {
        do {
            value = try await load()
            hasFailed = false
        } catch is CancellationError {
        } catch {
            hasFailed = true
        }
    }
}

// MARK: - 动作进展

private struct ExerciseCard: View {
    @Environment(WorkoutLibrary.self) private var library
    @Environment(CoachStore.self) private var coach
    @Environment(Router.self) private var router
    @State private var picked: String?
    @State private var isPicking = false

    private struct Key: Equatable { var id: String?; var revision: Int; var pounds: Set<String> }
    private struct Loaded: Equatable {
        /// 近 12 周组数最多的几个动作。
        var top: [String]
        var exerciseID: String?
        var progress: ExerciseProgress?
    }
    private struct Summary: Codable {
        struct Row: Codable { var exerciseId: String; var setCount: Int }
        var byExercise: [Row]
    }

    var body: some View {
        LoadingCard(key: Key(id: picked, revision: library.revision, pounds: library.poundExercises), height: 300, load: load) { loaded in
            chips(loaded)
            if let id = loaded.exerciseID, let progress = loaded.progress {
                Text(progress.conclusion).font(.fmConclusion).foregroundStyle(Palette.ink)
                if !progress.points.isEmpty { ExerciseChart(progress: progress) }
                if progress.status != .none { numbers(progress) }
                FilledButton(title: progress.buttonLabel, icon: "bubble.left", kind: .secondary) {
                    router.tab = .coach
                    if !coach.ask(CoachQuestion(message: progress.question, exerciseId: id)) { coach.input = progress.question }
                }
            } else {
                Text("近 12 周没有练过的动作，点「更多」挑一个").font(.fmConclusion).foregroundStyle(Palette.ink)
            }
        }
        .sheet(isPresented: $isPicking) {
            ExercisePicker(purpose: .view, present: []) { picked = $0.first }
        }
        .sensoryFeedback(.selection, trigger: picked)
    }

    private func load() async throws -> Loaded {
        let start = windowStart(weeks: 12)
        let summary: Summary = try await library.analysis("summary", from: start)
        let top = summary.byExercise.sorted { $0.setCount > $1.setCount }.prefix(5).map(\.exerciseId)
        guard let id = picked ?? top.first else { return Loaded(top: top) }
        let response: ExerciseProgressResponse = try await library.analysis(
            "exercise-progress", from: Date(timeIntervalSince1970: 946_728_000), extra: ["exercise_id": id]
        )
        let name = library.exercises[id]?.nameZh ?? "这个动作"
        return Loaded(
            top: top, exerciseID: id,
            progress: ExerciseProgress(
                name: name, response: response, loadUnit: library.unit(of: id), windowStart: start, now: .now
            )
        )
    }

    private func chips(_ loaded: Loaded) -> some View {
        let selected = loaded.exerciseID
        var ids = loaded.top
        if let selected, !ids.contains(selected) { ids.insert(selected, at: 0) }
        return ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(ids, id: \.self) { id in
                    Chip(title: library.exercises[id]?.nameZh ?? "动作", isOn: (picked ?? selected) == id) { picked = id }
                }
                Chip(title: "更多", isOn: false) { isPicking = true }
            }
        }
        .scrollIndicators(.hidden)
        .contentMargins(.horizontal, 16, for: .scrollContent)
        .padding(.horizontal, -16)
    }

    private func numbers(_ progress: ExerciseProgress) -> some View {
        HStack(spacing: 0) {
            number("最好成绩", progress.best, unit: progress.unit)
            number("最近一次", progress.latest, unit: progress.unit)
            NumberCell(label: "练过", value: "\(progress.workoutCount) 次", detail: " ")
        }
    }

    private func number(_ label: String, _ point: ExerciseProgress.Point?, unit: String) -> some View {
        NumberCell(label: label, value: point.map { "\($0.value.kg) \(unit)" } ?? "—", detail: point?.date.dayLabel() ?? " ")
    }
}

private struct NumberCell: View {
    var label: String
    var value: String
    var detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.fmSmall).foregroundStyle(Palette.ink3)
            Text(value).font(.fmHeading).monospacedDigit().foregroundStyle(Palette.ink)
            Text(detail).font(.fmSmall).foregroundStyle(Palette.ink3)
        }
        .lineLimit(1).minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

private struct ExerciseChart: View {
    let progress: ExerciseProgress

    var body: some View {
        let values = progress.points.map(\.value)
        let low = values.min() ?? 0
        let high = values.max() ?? 0
        let pad = max((high - low) * 0.25, high * 0.02, 1)
        Chart {
            if let plateau = progress.plateau {
                RuleMark(
                    xStart: .value("从", plateau.lowerBound), xEnd: .value("到", plateau.upperBound), y: .value("数值", high)
                )
                .lineStyle(.init(lineWidth: 18, lineCap: .round)).foregroundStyle(Palette.sunSoft)
            }
            ForEach(progress.points) { point in
                LineMark(x: .value("日期", point.date), y: .value("数值", point.value), series: .value("线", "记录"))
                    .foregroundStyle(Palette.primary).lineStyle(.init(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
            }
            if progress.status == .gap, let latest = progress.latest {
                ForEach([latest.date, .now], id: \.self) { date in
                    LineMark(x: .value("日期", date), y: .value("数值", latest.value), series: .value("线", "没练"))
                        .foregroundStyle(Palette.ink4).lineStyle(.init(lineWidth: 2, dash: [4, 5]))
                }
            }
            ForEach(progress.points) { point in
                let isLast = point.id == progress.points.last?.id
                PointMark(x: .value("日期", point.date), y: .value("数值", point.value))
                    .symbol {
                        Circle().fill(isLast ? Palette.primary : Palette.card)
                            .stroke(Palette.primary, lineWidth: 2).frame(width: isLast ? 11 : 8, height: isLast ? 11 : 8)
                    }
            }
        }
        .chartXScale(range: .plotDimension(padding: 10))
        .chartYScale(domain: (low - pad)...(high + pad))
        .chartYAxis {
            AxisMarks(position: .leading, values: low == high ? [high] : [low, high]) { mark in
                AxisGridLine().foregroundStyle(Palette.line)
                AxisValueLabel {
                    if let value = mark.as(Double.self) { Text("\(value.kg) \(progress.unit)").foregroundStyle(Palette.ink3) }
                }
            }
        }
        .chartXAxis {
            let first = progress.points.first?.date ?? .now
            let last = progress.status == .gap ? Date.now : progress.points.last?.date ?? .now
            AxisMarks(values: [first, last]) { mark in
                AxisValueLabel(anchor: mark.index == 0 ? .topLeading : .topTrailing) {
                    if let date = mark.as(Date.self) { Text(date.axisLabel).foregroundStyle(Palette.ink3) }
                }
            }
        }
        .frame(height: 170)
        .overlay(alignment: .topTrailing) {
            if let note = progress.gapNote { Text(note).font(.fmSmall).foregroundStyle(Palette.ink3) }
        }
        .accessibilityElement()
        .accessibilityLabel(progress.conclusion)
    }
}

// MARK: - 均衡

private struct BalanceCard: View {
    @Environment(WorkoutLibrary.self) private var library
    @State private var weeks = 4
    @State private var opened: TrainingType?

    private struct Key: Equatable { var weeks: Int; var revision: Int }

    var body: some View {
        LoadingCard(key: Key(weeks: weeks, revision: library.revision), height: 200, load: load) { balance in
            Text(balance.conclusion).font(.fmConclusion).foregroundStyle(Palette.ink)
            Picker("范围", selection: $weeks) {
                Text("近 4 周").tag(4)
                Text("近 12 周").tag(12)
            }
            .pickerStyle(.segmented)
            VStack(spacing: 4) { ForEach(balance.shares) { share($0) } }
        }
    }

    private func load() async throws -> TrainingBalance {
        let response: MuscleLoadResponse = try await library.analysis("muscle-load", from: windowStart(weeks: weeks))
        return TrainingBalance(weeks: weeks, response: response)
    }

    private func share(_ share: TrainingBalance.Share) -> some View {
        let isOpen = opened == share.type
        return VStack(spacing: 8) {
            Button { withAnimation(.snappy(duration: 0.28)) { opened = isOpen ? nil : share.type } } label: {
                HStack(spacing: 12) {
                    Text(share.type.rawValue).font(.fmBody.weight(.semibold)).foregroundStyle(Palette.ink)
                        .frame(width: 36, alignment: .leading)
                    GeometryReader { proxy in
                        Capsule().fill(share.type.color).frame(width: max(6, proxy.size.width * share.ratio))
                            .frame(maxHeight: .infinity, alignment: .center)
                    }
                    .frame(height: 12)
                    Text(TrainingBalance.percent(share.ratio)).font(.fmBody).monospacedDigit()
                        .foregroundStyle(Palette.ink2).frame(width: 44, alignment: .trailing)
                    Image(systemName: "chevron.down").font(.fmSmall.bold()).foregroundStyle(Palette.ink4)
                        .rotationEffect(.degrees(isOpen ? 180 : 0))
                }
                .frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(PressStyle(scale: 0.99))
            .accessibilityValue(isOpen ? "已展开" : "已收起")
            if isOpen {
                ForEach(share.muscles) { muscle in
                    HStack {
                        Text(muscle.name).foregroundStyle(Palette.ink2)
                        Spacer()
                        Text("\(TrainingBalance.percent(muscle.ratio)) · \(muscle.setCount) 组")
                            .monospacedDigit().foregroundStyle(Palette.ink3)
                    }
                    .font(.fmCaption).padding(.leading, 48).padding(.trailing, 20)
                }
                .transition(.opacity)
            }
        }
    }
}

// MARK: - 每周训练

private struct WeeklyCard: View {
    @Environment(WorkoutLibrary.self) private var library

    var body: some View {
        LoadingCard(key: library.revision, height: 200, load: load) { trend in
            Text(trend.conclusion).font(.fmConclusion).foregroundStyle(Palette.ink)
            if trend.weeks.contains(where: { $0.workoutCount > 0 }) {
                chart(trend)
                if let note = trend.averageNote { Text(note).font(.fmCaption).foregroundStyle(Palette.ink3) }
            }
        }
    }

    private func load() async throws -> WeeklyTrend {
        let response: WeeklyVolumeResponse = try await library.analysis("weekly-volume", from: windowStart(weeks: 12))
        return WeeklyTrend(response: response, now: .now)
    }

    private func chart(_ trend: WeeklyTrend) -> some View {
        Chart {
            ForEach(trend.weeks) { week in
                BarMark(x: .value("周", week.id), y: .value("总重量", week.volume), width: .ratio(0.6))
                    .foregroundStyle(week.isCurrent ? Palette.primary : Palette.lineStrong)
                    .cornerRadius(4)
                    .accessibilityLabel(week.isCurrent ? "本周" : week.id)
                    .accessibilityValue(tonnage(week.volume))
            }
            if let average = trend.average {
                RuleMark(y: .value("周均", average)).foregroundStyle(Palette.ink4)
                    .lineStyle(.init(lineWidth: 1.5, dash: [4, 4]))
            }
        }
        .chartYAxis(.hidden)
        .chartXAxis {
            AxisMarks(values: trend.weeks.filter { $0.axisLabel != nil }.map(\.id)) { mark in
                AxisValueLabel {
                    if let id = mark.as(String.self), let week = trend.weeks.first(where: { $0.id == id }) {
                        Text(week.axisLabel ?? "").foregroundStyle(week.isCurrent ? Palette.ink : Palette.ink3).fixedSize()
                    }
                }
            }
        }
        .frame(height: 150)
    }
}
