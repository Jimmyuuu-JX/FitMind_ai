import SwiftUI

/// 练完：这次做了多少，下次做多少。
struct SummaryView: View {
    let summary: SessionStore.Summary
    @Environment(SessionStore.self) private var session
    @State private var shownVolume = 0.0
    @State private var hasLanded = false

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                VStack(spacing: 4) {
                    Text("练完了").font(.fmHeading).opacity(0.8)
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(volume.value).font(.system(size: 104, weight: .heavy, design: .rounded)).monospacedDigit()
                            .contentTransition(.numericText(value: shownVolume))
                        Text(volume.unit).font(.system(.title2, design: .rounded, weight: .bold))
                    }
                    .lineLimit(1).minimumScaleFactor(0.5)
                    Text("\(max(1, Int(summary.duration / 60))) 分钟 · \(summary.sets) 组").font(.fmRow).monospacedDigit()
                    if let end = summary.countedUntil {
                        Text("时长算到最后一组：\(end.momentLabel())").font(.fmCaption).opacity(0.8)
                    }
                    if summary.skippedSets > 0 {
                        Text("\(summary.skippedSets) 组没做，没有记入").font(.fmCaption).opacity(0.8)
                    }
                }
                .foregroundStyle(Palette.onSun)
                .accessibilityElement(children: .combine)
                .padding(.top, 72)
                if !summary.next.isEmpty { nextTime }
            }
            .padding(20)
        }
        .scrollBounceBehavior(.basedOnSize)
        .safeAreaInset(edge: .bottom) {
            Button { session.isPresented = false } label: {
                Text("好").font(.system(.title3, weight: .bold)).foregroundStyle(Palette.sun)
                    .frame(maxWidth: .infinity, minHeight: 68).background(Palette.onSun, in: .capsule)
            }
            .buttonStyle(PressStyle()).padding(.horizontal, 20).padding(.bottom, 8)
        }
        .background(Palette.sun.ignoresSafeArea())
        .sensoryFeedback(.success, trigger: hasLanded)
        .onAppear {
            hasLanded = true
            withAnimation(.smooth(duration: 1.1)) { shownVolume = summary.volumeKg }
        }
    }

    private var volume: (value: String, unit: String) {
        summary.volumeKg >= 1000
            ? (String(format: "%.1f", shownVolume / 1000), "吨") : ("\(Int(shownVolume.rounded()))", "kg")
    }

    private var nextTime: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("下次").font(.fmHeading).foregroundStyle(Palette.ink).padding(.bottom, 8)
            ForEach(summary.next) { item in
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.name).font(.fmRow).foregroundStyle(Palette.ink)
                        if let note = item.note { Text(note).font(.fmCaption).foregroundStyle(Palette.primary) }
                    }
                    Spacer()
                    Text(item.load).font(.fmHeading).monospacedDigit().foregroundStyle(Palette.ink)
                }
                .padding(.vertical, 10)
                .overlay(alignment: .top) { Palette.line.frame(height: 1) }
            }
        }
        .padding(16)
        .background(Palette.card, in: .rect(cornerRadius: 20))
    }
}
