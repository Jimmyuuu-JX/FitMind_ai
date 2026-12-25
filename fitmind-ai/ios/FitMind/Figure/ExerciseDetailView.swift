import SwiftUI

/// 一个动作的做法：动图、练哪里、要点、常见错误、上次做了多少。
struct ExerciseDetailView: View {
    let exercise: Exercise
    @Environment(WorkoutLibrary.self) private var library
    @State private var last: PastSession?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                GeometryReader { proxy in
                    ExerciseFigure(exercise: exercise, size: proxy.size.width, playback: .loop)
                }
                .aspectRatio(1, contentMode: .fit)
                .frame(maxWidth: 300).frame(maxWidth: .infinity)
                VStack(alignment: .leading, spacing: 4) {
                    Text(exercise.nameZh).font(.fmTitle).foregroundStyle(Palette.ink)
                    Text(muscles).font(.fmBody).foregroundStyle(Palette.ink2)
                }
                if let last, let summary = last.sets.summary(library.unit(of: exercise.id)) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("上次 · \(last.date.relativeDayLabel())").font(.fmCaption).foregroundStyle(Palette.ink3)
                        Text(summary).font(.fmHeading).monospacedDigit().foregroundStyle(Palette.ink)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).padding(16).card()
                }
                points("怎么做", exercise.techniqueCuesZh, icon: "checkmark", color: Palette.ok)
                points("容易做错", exercise.commonMistakesZh, icon: "xmark", color: Palette.danger)
                if let note = exercise.equipmentNotesZh, !note.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("器械").font(.fmHeading).foregroundStyle(Palette.ink)
                        Text(note).font(.fmRow).foregroundStyle(Palette.ink2)
                    }
                }
            }
            .padding(20)
        }
        .background(Palette.bg)
        .navigationBarTitleDisplayMode(.inline)
        .task { last = try? await library.lastSession(of: exercise) }
    }

    private var muscles: String {
        let primary = exercise.muscles.filter(\.isPrimary).compactMap(\.label)
        let others = exercise.muscles.filter { !$0.isPrimary }.compactMap(\.label)
        return ["主要练\(primary.joined(separator: "、"))"].filter { _ in !primary.isEmpty }.joined()
            + (others.isEmpty ? "" : "，也会练到\(others.joined(separator: "、"))")
    }

    @ViewBuilder private func points(_ title: String, _ items: [String]?, icon: String, color: Color) -> some View {
        if let items, !items.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Text(title).font(.fmHeading).foregroundStyle(Palette.ink)
                ForEach(items, id: \.self) { item in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Image(systemName: icon).font(.fmCaption.bold()).foregroundStyle(color).accessibilityHidden(true)
                        Text(item).font(.fmRow).foregroundStyle(Palette.ink)
                    }
                }
            }
        }
    }
}

/// 从练的时候或加动作时点开的动作详情。
struct ExerciseDetailSheet: View {
    let exercise: Exercise
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ExerciseDetailView(exercise: exercise)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } } }
        }
        .presentationDragIndicator(.visible)
    }
}
