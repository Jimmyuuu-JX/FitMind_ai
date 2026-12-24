import SwiftUI

struct SummaryView: View {
    let summary: SessionStore.Summary
    @Environment(SessionStore.self) private var session
    @State private var hasLanded = false

    var body: some View {
        VStack(spacing: 24) {
            Spacer()
            Image("Mascot").resizable().frame(width: 96, height: 96).clipShape(.rect(cornerRadius: 27))
                .scaleEffect(hasLanded ? 1 : 0.6)
                .accessibilityHidden(true)
            VStack(spacing: 8) {
                Text("练完了").font(.fmTitle).foregroundStyle(Palette.ink)
                Text("这次的记录已经存好").font(.fmBody).foregroundStyle(Palette.ink2)
            }
            HStack(spacing: 12) {
                fact("\(max(1, Int(summary.duration / 60)))", "分钟")
                fact("\(summary.sets)", "组")
                fact(summary.volumeKg.rounded().kg, "kg 总重量")
            }
            if summary.skippedSets > 0 {
                Text("\(summary.skippedSets) 组没打勾，没有记入").font(.fmCaption).foregroundStyle(Palette.ink3)
            }
            Spacer()
            FilledButton(title: "好", action: { session.isPresented = false })
        }
        .padding(20)
        .sensoryFeedback(.success, trigger: hasLanded)
        .onAppear { withAnimation(.bouncy(duration: 0.5, extraBounce: 0.2)) { hasLanded = true } }
    }

    private func fact(_ value: String, _ unit: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.fmNumber).foregroundStyle(Palette.ink)
            Text(unit).font(.fmCaption).foregroundStyle(Palette.ink3)
        }
        .frame(maxWidth: .infinity, minHeight: 76)
        .background(Palette.sunk, in: .rect(cornerRadius: 12))
        .accessibilityElement(children: .combine)
    }
}
