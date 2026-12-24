import SwiftUI

extension TrainingType {
    var color: Color {
        switch self {
        case .push: Palette.pushDot
        case .pull: Palette.pullDot
        case .upper: Palette.upperDot
        case .leg: Palette.legDot
        case .other: Palette.otherDot
        }
    }
}

/// 一组训练，点开看详情。
struct WorkoutRows: View {
    let workouts: [WorkoutSummary]
    @Environment(WorkoutLibrary.self) private var library
    @Environment(Router.self) private var router

    var body: some View {
        VStack(spacing: 0) {
            ForEach(workouts) { workout in
                Button { router.detail = workout } label: { row(workout) }.buttonStyle(PressStyle(scale: 0.98))
                if workout.id != workouts.last?.id { Palette.line.frame(height: 1).padding(.leading, 36) }
            }
        }
        .card()
    }

    private func row(_ workout: WorkoutSummary) -> some View {
        HStack(spacing: 12) {
            Circle().fill(workout.type.color).frame(width: 8, height: 8).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(workout.title).font(.fmRow.weight(.semibold)).foregroundStyle(Palette.ink)
                Text(names(workout)).font(.fmCaption).foregroundStyle(Palette.ink2)
                Text(facts(workout)).font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3)
            }
            .lineLimit(1)
            Spacer(minLength: 0)
            Text(workout.performedAt.relativeDayLabel()).font(.fmCaption).foregroundStyle(Palette.ink3)
            Image(systemName: "chevron.right").font(.fmSmall.bold()).foregroundStyle(Palette.ink4)
        }
        .padding(16)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }

    private func names(_ workout: WorkoutSummary) -> String {
        let names = (workout.exerciseIds ?? []).compactMap { library.exercises[$0]?.nameZh }
        return names.count > 2 ? "\(names[0])等 \(names.count) 个动作" : names.joined(separator: "、")
    }

    private func facts(_ workout: WorkoutSummary) -> String {
        let volume = workout.totalVolume.flatMap { $0 > 0 ? tonnage($0) : nil }
        return ["\(workout.setsCount) 组", workout.durationText, volume].compactMap(\.self).joined(separator: " · ")
    }
}

struct DashedPlaceholder: View {
    var text: String

    var body: some View {
        Text(text)
            .font(.fmBody).foregroundStyle(Palette.ink3)
            .frame(maxWidth: .infinity, minHeight: 88)
            .overlay {
                RoundedRectangle(cornerRadius: 20)
                    .strokeBorder(Palette.lineStrong, style: .init(lineWidth: 1, dash: [6, 5]))
            }
    }
}

/// 整页没有内容时：吉祥物、一句话和下一步。
struct EmptyPage: View {
    var title: String
    var detail: String
    var button: String
    var action: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            Image("Mascot").resizable().frame(width: 88, height: 88).clipShape(.rect(cornerRadius: 24))
                .accessibilityHidden(true)
            Text(title).font(.fmConclusion).foregroundStyle(Palette.ink)
            Text(detail).font(.fmBody).foregroundStyle(Palette.ink2).multilineTextAlignment(.center)
            FilledButton(title: button, action: action).padding(.top, 8)
        }
        .padding(32)
        .frame(maxWidth: .infinity)
    }
}
