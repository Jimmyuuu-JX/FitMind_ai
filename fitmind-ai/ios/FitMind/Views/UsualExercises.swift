import SwiftUI

/// 从空白开始时直接列出常练的动作，点一下就加，不用先去搜。
struct UsualExercises: View {
    let present: Set<String>
    var onAdd: (String) -> Void
    @Environment(WorkoutLibrary.self) private var library

    private static let shownCount = 8

    var body: some View {
        let usual = library.usualExerciseIDs.filter { !present.contains($0) }.prefix(Self.shownCount)
            .compactMap { library.exercises[$0] }
        if !usual.isEmpty {
            Section("常练的") {
                ForEach(usual) { exercise in
                    Button { onAdd(exercise.id) } label: { UsualRow(exercise: exercise) }.buttonStyle(.plain)
                }
            }
            .listRowInsets(EdgeInsets(top: 6, leading: 12, bottom: 6, trailing: 16))
            .listRowBackground(Palette.card)
        }
    }
}

private struct UsualRow: View {
    let exercise: Exercise
    @Environment(WorkoutLibrary.self) private var library
    @State private var last: PastSession?

    var body: some View {
        HStack(spacing: 12) {
            ExerciseFigure(exercise: exercise, size: 52)
            VStack(alignment: .leading, spacing: 2) {
                Text(exercise.nameZh).font(.fmRow).foregroundStyle(Palette.ink)
                Text(lastText)
                    .font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3).lineLimit(1)
            }
            Spacer(minLength: 0)
            Image(systemName: "plus.circle").font(.system(size: 22)).foregroundStyle(Palette.primary)
        }
        .frame(minHeight: 52).contentShape(.rect)
        .accessibilityElement(children: .combine)
        .task { last = try? await library.lastSession(of: exercise) }
    }

    /// 各组不同时一行写不下，只写最重的那组。
    private var lastText: String {
        let unit = library.unit(of: exercise.id)
        guard let sets = last?.sets, let summary = sets.summary(unit) else { return " " }
        guard summary.contains(" · "),
              let top = sets.filter({ !$0.isWarmup }).max(by: { ($0.heavierKg, $0.reps) < ($1.heavierKg, $1.reps) })
        else { return "上次 \(summary)" }
        return (top.heavierKg > 0 ? "上次最重 " : "上次最多 ") + top.loadText(unit)
    }
}
