import SwiftUI

struct RestBar: View {
    let rest: RestState
    let next: NextSet?
    @Environment(SessionStore.self) private var session

    private var isFinished: Bool { session.isRestFinished }

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 0) {
                    Text(caption).font(.fmSmall).foregroundStyle(isFinished ? Palette.onSun : Palette.onFloat2)
                        .lineLimit(1).minimumScaleFactor(0.8)
                    if isFinished {
                        Text("休息结束").font(.fmConclusion).foregroundStyle(Palette.onSun)
                    } else {
                        Text(timerInterval: rest.startedAt...max(rest.startedAt, rest.endsAt), countsDown: true)
                            .font(.fmNumber).foregroundStyle(Palette.onFloat)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if isFinished {
                    button("好", label: "收起休息提示", action: session.endRest)
                } else {
                    button("−15", label: "少休息 15 秒") { session.adjustRest(by: -15) }
                    button("+15", label: "多休息 15 秒") { session.adjustRest(by: 15) }
                    button("跳过", label: "跳过休息", action: session.endRest)
                }
            }
            if !isFinished {
                ProgressView(timerInterval: rest.startedAt...max(rest.startedAt, rest.endsAt), countsDown: true) {
                    EmptyView()
                } currentValueLabel: {
                    EmptyView()
                }
                .tint(Palette.sun)
                .accessibilityHidden(true)
            }
        }
        .padding(.leading, 16).padding(.trailing, 12).padding(.vertical, 10)
        .background(isFinished ? Palette.sun : Palette.float, in: .rect(cornerRadius: 20))
        .compositingGroup()
        .shadow(color: .black.opacity(0.2), radius: 15, y: 8)
        .animation(.smooth(duration: 0.3), value: isFinished)
    }

    private var caption: String {
        if isFinished { return next?.summary ?? "可以继续了" }
        guard let load = next?.set.loadText, !load.isEmpty else { return "休息" }
        return "休息 · 下一组 \(load)"
    }

    private func button(_ title: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.fmBody.weight(.semibold)).monospacedDigit()
                .foregroundStyle(isFinished ? Palette.onSun : Palette.onFloat)
                .padding(.horizontal, 10).frame(minWidth: 48, minHeight: 44)
                .background((isFinished ? Palette.onSun : .white).opacity(0.12), in: .rect(cornerRadius: 12))
        }
        .buttonStyle(PressStyle(scale: 0.92))
        .accessibilityLabel(label)
    }
}
