import SwiftUI

/// 开始之前：先选练什么、看一眼重量，点「开始训练」才计时。
struct PrepareView: View {
    @Environment(SessionStore.self) private var session
    @Environment(WorkoutLibrary.self) private var library
    /// 照着哪次练；空就是自己选动作。
    @State private var sourceID: String?
    @State private var exercises: [DraftExercise] = []
    @State private var isPicking = false

    init(preparation: SessionStore.Preparation) {
        _sourceID = State(initialValue: preparation.workoutID)
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(exercises) { row($0) }
                        .onDelete { exercises.remove(atOffsets: $0) }
                        .onMove { exercises.move(fromOffsets: $0, toOffset: $1) }
                    Button { isPicking = true } label: {
                        Label("加动作", systemImage: "plus").font(.fmHeading).foregroundStyle(Palette.primary)
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                } header: {
                    if !exercises.isEmpty {
                        Text("\(exercises.count) 个动作 · \(exercises.reduce(0) { $0 + $1.sets.count }) 组")
                    }
                } footer: {
                    Text(exercises.isEmpty
                        ? "先选几个动作，也可以空着开始、边练边加。"
                        : "重量和次数按上次填好，练的时候随时能改。按住动作可以拖动换顺序，左滑删掉。")
                }
                .listRowBackground(Palette.card)
            }
            .listSectionSpacing(12)
            .contentMargins(.top, 8, for: .scrollContent)
            .scrollContentBackground(.hidden)
            .background(Palette.bg)
            .animation(.snappy(duration: 0.3), value: exercises.map(\.id))
            .navigationTitle("今天练什么").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { session.isPresented = false } }
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                if !sources.isEmpty { sourcePicker.background(Palette.bg) }
            }
            .safeAreaInset(edge: .bottom) {
                FilledButton(title: "开始训练", icon: "play.fill") { session.start(exercises) }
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
                ForEach(sources) { workout in
                    source(workout.title, detail: workout.performedAt.relativeDayLabel(), id: workout.id)
                }
                source("自己选", detail: "从空白开始", id: nil)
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
        VStack(alignment: .leading, spacing: 2) {
            Text(exercise.name).font(.fmRow.weight(.semibold)).foregroundStyle(Palette.ink)
            Text("\(exercise.sets.count) 组 · " + (exercise.previousSummary.map { "上次 \($0)" } ?? "第一次练"))
                .font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3).lineLimit(1)
        }
        .frame(minHeight: 44)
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
        if let known = library.recent.first(where: { $0.id == sourceID })?.exerciseIds {
            ids = known
        } else {
            ids = (try? await library.detail(sourceID))?.groups(order: []).map(\.id) ?? []
        }
        guard !Task.isCancelled else { return }
        exercises = ids.compactMap { library.exercises[$0] }.map { DraftExercise($0) }
        await fillHistory(ids)
    }

    private func add(_ ids: [String]) {
        exercises += ids.compactMap { library.exercises[$0] }.map { DraftExercise($0) }
        Task { await fillHistory(ids) }
    }

    /// 每个动作都用它最近一次的数字，不一定是照着的那次。
    private func fillHistory(_ ids: [String]) async {
        for id in ids {
            guard let previous = try? await library.previousSets(of: id), !previous.isEmpty, !Task.isCancelled,
                  let exercise = library.exercises[id], let index = exercises.firstIndex(where: { $0.id == id })
            else { continue }
            exercises[index] = DraftExercise(exercise, previous: previous)
        }
    }
}
