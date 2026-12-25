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
                    if let comparison = summary.comparison {
                        Text(comparison).font(.fmHeading).monospacedDigit().padding(.top, 8)
                    }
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
                if !summary.records.isEmpty { records.transition(.scale(scale: 0.9).combined(with: .opacity)) }
                if !summary.next.isEmpty { nextTime }
            }
            .padding(20)
            .animation(.bouncy(duration: 0.45), value: summary.records)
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

    private var records: some View {
        VStack(spacing: 8) {
            ForEach(summary.records) { record in
                HStack(spacing: 10) {
                    Image(systemName: "trophy.fill").foregroundStyle(Palette.sun).accessibilityHidden(true)
                    Text(record.name).font(.fmRow.weight(.semibold))
                    Spacer(minLength: 8)
                    Text(record.load).font(.fmHeading).monospacedDigit()
                    Text("新纪录").font(.fmCaption).foregroundStyle(Palette.sun)
                }
                .lineLimit(1).minimumScaleFactor(0.75)
                .foregroundStyle(.white)
                .padding(.horizontal, 16).frame(minHeight: 52)
                .background(Palette.onSun, in: .rect(cornerRadius: 16))
                .accessibilityElement(children: .combine)
            }
        }
    }

    private var nextTime: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("下次").font(.fmHeading).foregroundStyle(Palette.ink).padding(.bottom, 8)
            ForEach(summary.next) { item in
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.name).font(.fmRow).foregroundStyle(Palette.ink)
                        if let gain = item.gain { Text("这次\(gain)").font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ok) }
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
