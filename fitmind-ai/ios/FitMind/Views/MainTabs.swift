import SwiftUI

enum MainTab: Hashable { case today, history, analysis, coach }

/// 跨标签页的跳转：谁在前面、打开了哪次训练的详情。
@MainActor @Observable
final class Router {
    var tab = MainTab.today
    var detail: WorkoutSummary?
    /// 详情收起之后再打开准备页；两张页不能同时出现。
    var repeatAfterDetail: WorkoutSummary?
}

struct MainTabs: View {
    let user: User
    @Environment(SessionStore.self) private var session
    @State private var router = Router()

    var body: some View {
        @Bindable var session = session
        TabView(selection: $router.tab) {
            Tab("今天", systemImage: "dumbbell", value: MainTab.today) { HomeView(user: user) }
            Tab("记录", systemImage: "calendar", value: MainTab.history) { HistoryView() }
            Tab("进展", systemImage: "chart.line.uptrend.xyaxis", value: MainTab.analysis) { AnalysisView() }
            Tab("教练", systemImage: "bubble.left", value: MainTab.coach) { CoachView() }
        }
        .environment(router)
        .overlay(alignment: .top) {
            if !session.isPresented { NoticeBar().padding(.top, 8).animation(.snappy, value: session.notice) }
        }
        .sheet(isPresented: $session.isPresented, onDismiss: session.didDismiss) { SessionView() }
        .sheet(item: $router.detail, onDismiss: {
            guard let workout = router.repeatAfterDetail else { return }
            router.repeatAfterDetail = nil
            session.prepare(from: workout)
        }) { workout in
            WorkoutDetailView(workout: workout).environment(router)
        }
        .sensoryFeedback(.selection, trigger: router.tab)
    }
}

/// 训练收起来之后，在别的标签页底部留一条，点一下就回去。
/// 要挂在 `NavigationStack` 里面的内容上，外面的让位传不进去。
struct SessionShortcut: View {
    @Environment(SessionStore.self) private var session

    var body: some View {
        if let draft = session.draft {
            Button(action: session.resume) {
                HStack(spacing: 8) {
                    Image(systemName: "dumbbell.fill").foregroundStyle(Palette.sun)
                    Text("训练中").fontWeight(.semibold)
                    Text(draft.startedAt, style: .timer).monospacedDigit()
                    Spacer()
                    Text("\(draft.completedSets)/\(draft.totalSets) 组").monospacedDigit()
                        .foregroundStyle(Palette.onFloat2)
                    Image(systemName: "chevron.up").foregroundStyle(Palette.onFloat2)
                }
                .font(.fmBody).foregroundStyle(Palette.onFloat)
                .padding(.horizontal, 16).frame(minHeight: 52)
                .background(Palette.float, in: .rect(cornerRadius: 20))
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel("回到训练")
            .padding(.horizontal, 12).padding(.bottom, 8)
        }
    }
}
