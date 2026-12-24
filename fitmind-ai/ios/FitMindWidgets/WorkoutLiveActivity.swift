import ActivityKit
import AppIntents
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
                    Text(context.state.next?.exercise ?? "都做完了").font(.headline).lineLimit(1)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Clock(context: context).font(.headline).foregroundStyle(Palette.sun)
                        .multilineTextAlignment(.trailing)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 8) {
                        NextRow(state: context.state)
                        EffortRow(state: context.state)
                    }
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
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(context.state.next?.exercise ?? "都做完了").font(.headline).lineLimit(1)
                Spacer(minLength: 0)
                if context.isResting { Text("休息").font(.footnote).foregroundStyle(Palette.onFloat2) }
                Clock(context: context).font(.headline).multilineTextAlignment(.trailing).frame(maxWidth: 64)
                    .foregroundStyle(context.isResting ? Palette.sun : Palette.onFloat)
            }
            if context.state.next == nil {
                Text("回到 app 点一下保存").font(.subheadline).foregroundStyle(Palette.onFloat2)
            }
            NextRow(state: context.state)
            EffortRow(state: context.state)
        }
        .foregroundStyle(Palette.onFloat)
        .padding(.horizontal, 16).padding(.vertical, 12)
    }
}

/// 下一组做多少，和「做完了」。
private struct NextRow: View {
    let state: WorkoutActivityAttributes.ContentState

    var body: some View {
        if let next = state.next {
            HStack {
                VStack(alignment: .leading, spacing: 0) {
                    Text(next.load.isEmpty ? "进 app 填一下重量" : next.load)
                        .font(next.load.isEmpty ? .body : .system(.title, design: .rounded, weight: .bold))
                        .contentTransition(.numericText())
                    Text(next.position).font(.footnote).foregroundStyle(Palette.onFloat2)
                }
                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                Spacer(minLength: 8)
                if next.canComplete {
                    Button(intent: CompleteSetIntent()) {
                        Text("做完了").font(.headline).foregroundStyle(Palette.onSun)
                            .padding(.horizontal, 20).frame(minHeight: 44)
                            .background(Palette.sun, in: .capsule)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }
}

private struct EffortRow: View {
    let state: WorkoutActivityAttributes.ContentState

    var body: some View {
        if state.asksEffort {
            HStack(spacing: 8) {
                Text("刚才那组").font(.footnote).foregroundStyle(Palette.onFloat2)
                ForEach([("easy", "轻松"), ("normal", "正好"), ("hard", "吃力")], id: \.0) { value, label in
                    let isOn = state.effort == value
                    Button(intent: RateSetIntent(effort: value)) {
                        Text(label).font(.subheadline.weight(.semibold))
                            .foregroundStyle(isOn ? Palette.onSun : Palette.onFloat)
                            .frame(maxWidth: .infinity, minHeight: 36)
                            .background(isOn ? Palette.sun : .white.opacity(0.14), in: .capsule)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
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
}
