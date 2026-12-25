import SwiftUI

/// 顶上的计时，点开能暂停、改开始时间、从零重新算。
struct ClockMenu: View {
    let draft: SessionDraft
    var ink: Color
    var onEditStart: () -> Void
    @Environment(SessionStore.self) private var session

    var body: some View {
        Menu {
            if draft.isPaused {
                Button("继续", systemImage: "play.fill", action: session.unpause)
            } else {
                Button("暂停", systemImage: "pause.fill", action: session.pause)
            }
            Button("改开始时间", systemImage: "clock", action: onEditStart)
            Button("重新计时", systemImage: "arrow.counterclockwise", action: session.restartClock)
        } label: {
            VStack(spacing: 0) {
                HStack(spacing: 4) {
                    if draft.isPaused { Image(systemName: "pause.fill").font(.fmSmall) }
                    WorkoutClock(draft: draft).font(.fmHeading).multilineTextAlignment(.center)
                    Image(systemName: "chevron.down").font(.fmSmall.bold()).opacity(0.5).accessibilityHidden(true)
                }
                Text("\(draft.completedSets)/\(draft.totalSets) 组")
                    .font(.fmCaption).monospacedDigit().opacity(0.75)
                    .contentTransition(.numericText(value: Double(draft.completedSets)))
                    .animation(.snappy, value: draft.completedSets)
            }
            .foregroundStyle(ink)
            .frame(minWidth: 96, minHeight: 44).contentShape(.rect)
        }
        .accessibilityLabel(draft.isPaused ? "训练已暂停" : "训练计时")
        .accessibilityHint("暂停、改开始时间或重新计时")
    }
}

/// 练了一会儿才想起来点开始：把开始时间往前拨。
struct StartTimeEditor: View {
    let draft: SessionDraft
    @State private var start: Date
    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss
    private let latest: Date

    init(draft: SessionDraft) {
        self.draft = draft
        latest = draft.pausedAt ?? .now
        _start = State(initialValue: draft.startedAt)
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 8) {
                DatePicker(
                    "开始时间", selection: $start, in: latest.addingTimeInterval(-86400)...latest,
                    displayedComponents: [.date, .hourAndMinute]
                )
                .datePickerStyle(.wheel).labelsHidden()
                .environment(\.locale, Locale(identifier: "zh_CN"))
                Text("练了 \(minutes) 分钟").font(.fmRow).monospacedDigit().foregroundStyle(Palette.ink2)
                    .contentTransition(.numericText(value: Double(minutes))).animation(.snappy, value: minutes)
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity).background(Palette.bg)
            .navigationTitle("改开始时间").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("好") {
                        session.moveStart(to: start)
                        dismiss()
                    }
                    .fontWeight(.semibold)
                }
            }
        }
        .presentationDetents([.height(360)])
    }

    private var minutes: Int { Int(draft.activeSeconds(from: start, to: latest) / 60) }
}

/// 翻开整张单子时停着：说清楚，点一下继续。
struct PausedBar: View {
    @Environment(SessionStore.self) private var session

    var body: some View {
        HStack {
            Label("已暂停", systemImage: "pause.fill").font(.fmHeading).foregroundStyle(Palette.onFloat)
            Spacer()
            Button(action: session.unpause) {
                Text("继续").font(.fmHeading).foregroundStyle(Palette.onSun)
                    .padding(.horizontal, 20).frame(minHeight: 44).background(Palette.sun, in: .capsule)
            }
            .buttonStyle(PressStyle())
        }
        .padding(.leading, 16).padding(.trailing, 12).padding(.vertical, 10)
        .background(Palette.float, in: .rect(cornerRadius: 20))
    }
}
