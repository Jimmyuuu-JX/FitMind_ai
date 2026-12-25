import SwiftUI

/// 开始之前：先选练什么、看一眼重量，点「开始训练」才计时。
struct PrepareView: View {
    @Environment(SessionStore.self) private var session
    @Environment(WorkoutLibrary.self) private var library
    /// 照着哪次练；空就是自己选动作。
    @State private var sourceID: String?
    @State private var exercises: [DraftExercise] = []
    @State private var isPicking = false
    /// 今天只有这么多分钟；空就是不赶时间。
    @State private var minutes: Int?

    private let advice: CoachAnswer.Workout?
    private static let adviceID = "coach"

    init(preparation: SessionStore.Preparation) {
        advice = preparation.advice
        _sourceID = State(initialValue: preparation.advice == nil ? preparation.workoutID : Self.adviceID)
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(planned) { row($0) }
                        .onDelete { offsets in
                            let ids = offsets.map { planned[$0].id }
                            exercises.removeAll { ids.contains($0.id) }
                        }
                        .onMove { exercises.move(fromOffsets: $0, toOffset: $1) }
                    Button { isPicking = true } label: {
                        Label("加动作", systemImage: "plus").font(.fmHeading).foregroundStyle(Palette.primary)
                            .frame(maxWidth: .infinity, minHeight: 44)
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
                            ? "时间不够，从最后面减了几组。" : "练的时候随时能改。按住动作可以拖动换顺序，左滑删掉。")
                }
                .listRowBackground(Palette.card)
                if sourceID == nil { UsualExercises(present: Set(exercises.map(\.id))) { add([$0]) } }
            }
            .listSectionSpacing(12)
            .contentMargins(.top, 8, for: .scrollContent)
            .scrollContentBackground(.hidden)
            .background(Palette.bg)
            .animation(.snappy(duration: 0.3), value: planned.map(\.id))
            .navigationTitle("今天练什么").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { BackButton() }
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                if advice != nil || !sources.isEmpty { sourcePicker.background(Palette.bg) }
            }
            .safeAreaInset(edge: .bottom) {
                FilledButton(title: "开始训练", icon: "play.fill") { session.start(planned, color: library.recent.first { $0.id == sourceID }?.color) }
                    .padding(.horizontal, 20).padding(.vertical, 8)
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
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(exercise.name).font(.fmCaption).foregroundStyle(Palette.ink2)
                Text(exercise.plannedSummary ?? "第一次练，边练边定").font(.fmHeading).monospacedDigit()
                    .foregroundStyle(Palette.ink).lineLimit(1).minimumScaleFactor(0.7)
                    .contentTransition(.numericText())
                if let note = exercise.note {
                    Text(note).font(.fmCaption).foregroundStyle(Palette.primary)
                }
            }
            Spacer(minLength: 0)
            if exercise.note != nil {
                Button("还按上次") {
                    guard let index = exercises.firstIndex(where: { $0.id == exercise.id }) else { return }
                    withAnimation(.snappy) { exercises[index].repeatPrevious() }
                }
                .font(.fmCaption.weight(.semibold)).buttonStyle(.borderless).frame(minHeight: 44)
            }
        }
        .frame(minHeight: 48)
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
        guard let sourceID else {
            exercises = []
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
        exercises = ids.compactMap { library.exercises[$0] }.map { following(advice, DraftExercise($0)) }
        await fillHistory(ids)
    }

    /// 照着教练练时，组数和次数按他说的来。
    private func following(_ advice: CoachAnswer.Workout?, _ exercise: DraftExercise) -> DraftExercise {
        guard sourceID == Self.adviceID, let advice,
              let planned = advice.exercises.first(where: { $0.id == exercise.id }) else { return exercise }
        return exercise.following(sets: planned.sets, reps: planned.reps, isLight: advice.light)
    }

    private func add(_ ids: [String]) {
        exercises += ids.compactMap { library.exercises[$0] }.map { DraftExercise($0) }
        Task { await fillHistory(ids) }
    }

    /// 每个动作都看它自己最近两次，不一定是照着的那次。
    private func fillHistory(_ ids: [String]) async {
        for id in ids {
            guard let exercise = library.exercises[id], let prepared = try? await library.prepared(exercise),
                  !Task.isCancelled, let index = exercises.firstIndex(where: { $0.id == id }) else { continue }
            exercises[index] = following(advice, prepared)
        }
    }
}
