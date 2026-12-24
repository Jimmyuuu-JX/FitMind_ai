import ActivityKit
import SwiftUI
import WidgetKit

@main
struct FitMindWidgets: WidgetBundle {
    var body: some Widget { WorkoutLiveActivity() }
}

struct WorkoutLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WorkoutActivityAttributes.self) { context in
            LockScreenView(context: context)
                .activityBackgroundTint(Palette.float)
                .activitySystemActionForegroundColor(Palette.onFloat)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text(context.title).font(.headline)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Clock(context: context).font(.title2.bold()).foregroundStyle(Palette.sun)
                        .multilineTextAlignment(.trailing)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text(context.state.next ?? "都做完了").font(.subheadline).lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            } compactLeading: {
                Image(systemName: context.isResting ? "timer" : "dumbbell.fill").foregroundStyle(Palette.sun)
            } compactTrailing: {
                Clock(context: context).foregroundStyle(Palette.sun).frame(maxWidth: 52)
            } minimal: {
                Image(systemName: context.isResting ? "timer" : "dumbbell.fill").foregroundStyle(Palette.sun)
            }
        }
    }
}

private struct LockScreenView: View {
    let context: ActivityViewContext<WorkoutActivityAttributes>

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(context.title).font(.headline)
                Text("\(context.state.completedSets)/\(context.state.totalSets) 组")
                    .font(.footnote).monospacedDigit().foregroundStyle(Palette.onFloat2)
                Spacer()
                Clock(context: context).font(.title.bold()).multilineTextAlignment(.trailing)
                    .foregroundStyle(context.isResting ? Palette.sun : Palette.onFloat)
            }
            if context.isResting, let rest = context.state.rest {
                ProgressView(timerInterval: rest.startedAt...max(rest.startedAt, rest.endsAt), countsDown: true) {
                    EmptyView()
                } currentValueLabel: { EmptyView() }
                    .tint(Palette.sun)
            }
            Text(context.state.next.map { "下一组 \($0)" } ?? "都做完了，回来点完成").font(.subheadline).lineLimit(1)
        }
        .foregroundStyle(Palette.onFloat)
        .padding(16)
    }
}

/// 休息时倒计时，其余时间是训练时长。
private struct Clock: View {
    let context: ActivityViewContext<WorkoutActivityAttributes>

    var body: some View {
        Group {
            if context.isResting, let rest = context.state.rest {
                Text(timerInterval: rest.startedAt...max(rest.startedAt, rest.endsAt), countsDown: true)
            } else {
                Text(context.attributes.startedAt, style: .timer)
            }
        }
        .monospacedDigit()
    }
}

private extension ActivityViewContext where Attributes == WorkoutActivityAttributes {
    var isResting: Bool { state.rest != nil && !isStale }
    var title: String {
        if state.rest == nil { return "训练中" }
        return isStale ? "休息结束" : "休息"
    }
}
