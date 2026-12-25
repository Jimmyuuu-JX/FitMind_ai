import SwiftUI

struct HomeView: View {
    let user: User
    @Environment(WorkoutLibrary.self) private var library
    @Environment(SessionStore.self) private var session
    @Environment(Router.self) private var router
    @State private var opened: WorkoutSummary?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    mainCard
                    if library.state == .loaded { WeekCard(workouts: library.recent) }
                    recentSection.padding(.top, 8)
                }
                .padding(20)
            }
            .background(Palette.bg)
            .refreshable { await library.load() }
            .navigationTitle("\(greeting)，\(user.shownName)")
            .navigationDestination(item: $opened) { WorkoutDetailView(workout: $0) }
            .toolbar {
                NavigationLink { ExerciseLibraryView() } label: { Image(systemName: "figure.strengthtraining.traditional") }
                    .accessibilityLabel("动作库")
                NavigationLink { ProfileView(user: user) } label: { Image(systemName: "person.crop.circle") }
                    .accessibilityLabel("我的")
            }
        }
    }

    // MARK: - 主卡

    private var mainCard: some View {
        VStack(alignment: .leading, spacing: 16) {
            if let draft = session.draft {
                heading(draft.isPaused ? "训练暂停了" : "训练还在进行") {
                    HStack(spacing: 4) {
                        if let last = draft.idleSince(.now) {
                            Text("最后一组 \(last.momentLabel())")
                        } else {
                            WorkoutClock(draft: draft)
                        }
                        Text("· \(draft.completedSets)/\(draft.totalSets) 组")
                    }
                    .monospacedDigit()
                }
                FilledButton(title: "继续训练", action: session.resume)
            } else if let done = library.recent.first, Calendar.current.isDateInToday(done.performedAt) {
                heading("今天练完了") {
                    Text([done.title, "\(done.setsCount) 组", done.durationText].compactMap(\.self).joined(separator: " · "))
                }
                HStack(spacing: 12) {
                    FilledButton(title: "看这次训练", kind: .secondary) { opened = done }
                    FilledButton(title: "再练一次", kind: .secondary) { session.prepare() }
                }
            } else if let suggestion = TodaySuggestion(workouts: library.recent, now: .now) {
                heading(suggestion.title, caption: "今天") {
                    if let reason = suggestion.reason { Text(reason) }
                }
                if let workout = suggestion.workout { PlanPreview(workout: workout) }
                FilledButton(title: "准备训练") { session.prepare(from: suggestion.workout) }
            } else {
                heading("从这里开始") { Text("练完一次，下次的重量就会自动填好") }
                FilledButton(title: "准备训练") { session.prepare() }
            }
        }
        .padding(20)
        .card()
        .compositingGroup()
        .shadow(color: .black.opacity(0.06), radius: 15, y: 10)
        .animation(.smooth, value: session.draft == nil)
    }

    private func heading(_ title: String, caption: String? = nil, @ViewBuilder detail: () -> some View) -> some View {
        HStack(spacing: 16) {
            Image("Mascot").resizable().frame(width: 72, height: 72).clipShape(.rect(cornerRadius: 20))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                if let caption { Text(caption).font(.fmCaption).foregroundStyle(Palette.ink3) }
                Text(title).font(.fmTitle).foregroundStyle(Palette.ink)
                detail().font(.fmBody).foregroundStyle(Palette.ink2)
            }
        }
    }

    // MARK: - 最近训练

    @ViewBuilder private var recentSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("最近训练").font(.fmHeading).foregroundStyle(Palette.ink)
                Spacer()
                if !library.recent.isEmpty {
                    Button("全部") { router.tab = .history }.font(.fmBody.weight(.semibold))
                        .frame(minWidth: 44, minHeight: 44, alignment: .trailing)
                }
            }
            switch library.state {
            case .loading:
                ForEach(0..<3, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: 20).fill(Palette.sunk).frame(height: 68)
                }
            case .failed:
                RetryView(title: "没取到训练记录", detail: "检查一下网络。现在也可以直接开始训练。") { await library.load() }
                    .frame(maxWidth: .infinity).card()
            case .loaded where library.recent.isEmpty:
                DashedPlaceholder(text: "练完的每一次都会出现在这里")
            case .loaded:
                WorkoutRows(workouts: Array(library.recent.prefix(3))) { opened = $0 }
            }
        }
    }

    private var greeting: String {
        switch Calendar.current.component(.hour, from: .now) {
        case 5..<11: "早上好"
        case 11..<13: "中午好"
        case 13..<18: "下午好"
        default: "晚上好"
        }
    }
}

/// 今天每个动作做多重，不用点进去就知道。
private struct PlanPreview: View {
    let workout: WorkoutSummary
    @Environment(WorkoutLibrary.self) private var library
    @State private var planned: [String: DraftExercise] = [:]

    private static let shownCount = 5

    var body: some View {
        let exercises = (workout.exerciseIds ?? []).compactMap { library.exercises[$0] }
        VStack(alignment: .leading, spacing: 12) {
            ForEach(exercises.prefix(Self.shownCount)) { exercise in
                let plan = planned[exercise.id]
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(exercise.nameZh).font(.fmBody).foregroundStyle(Palette.ink)
                        Spacer(minLength: 12)
                        Text(plan?.topLoad ?? " ").font(.fmBody.weight(.semibold)).monospacedDigit()
                            .foregroundStyle(Palette.ink)
                    }
                    .lineLimit(1)
                    if let note = plan?.note { Text(note).font(.fmCaption).foregroundStyle(Palette.primary) }
                }
                .accessibilityElement(children: .combine)
            }
            if exercises.count > Self.shownCount {
                Text("还有 \(exercises.count - Self.shownCount) 个动作").font(.fmCaption).foregroundStyle(Palette.ink3)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(Palette.sunk, in: .rect(cornerRadius: 16))
        .animation(.smooth(duration: 0.25), value: planned)
        .task(id: [workout.id, "\(library.revision)"] + library.poundExercises.sorted()) {
            var result: [String: DraftExercise] = [:]
            for exercise in exercises.prefix(Self.shownCount) {
                result[exercise.id] = try? await library.prepared(exercise)
            }
            if !Task.isCancelled { planned = result }
        }
    }
}

private struct WeekCard: View {
    let workouts: [WorkoutSummary]

    var body: some View {
        let monday = Date.now.startOfWeek
        let trained = Set(workouts.prefix(60).map(\.performedAt.startOfDay))
        let days = (0..<7).map { monday.addingDays($0) }
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("本周").font(.fmHeading).foregroundStyle(Palette.ink)
                Spacer()
                Text("已练 \(days.count(where: trained.contains)) 天").font(.fmBody).foregroundStyle(Palette.ink2)
            }
            HStack {
                ForEach(Array(zip(days, ["一", "二", "三", "四", "五", "六", "日"])), id: \.0) { day, label in
                    let isTrained = trained.contains(day)
                    VStack(spacing: 6) {
                        Text(label).font(.fmSmall).foregroundStyle(Palette.ink3)
                        Circle().fill(isTrained ? Palette.sun : Palette.sunk).frame(width: 32, height: 32)
                            .overlay { if isTrained { Image(systemName: "checkmark").font(.fmCaption.bold()).foregroundStyle(Palette.onSun) } }
                            .overlay { if day == Date.now.startOfDay { Circle().strokeBorder(Palette.primary, lineWidth: 2) } }
                    }
                    .frame(maxWidth: .infinity)
                    .accessibilityElement()
                    .accessibilityLabel("周\(label)，\(isTrained ? "练过" : "没练")")
                }
            }
        }
        .padding(16)
        .card()
    }
}
