import SwiftUI
import UserNotifications

@main
struct FitMindApp: App {
    @State private var auth: AuthStore
    private let api: APIClient
    private let foregroundNotifications = ForegroundNotifications()

    init() {
        let api = APIClient.live()
        self.api = api
        _auth = State(initialValue: AuthStore(api: api))
        UNUserNotificationCenter.current().delegate = foregroundNotifications
        WorkoutRemote.connect()
    }

    var body: some Scene {
        WindowGroup {
            RootView(api: api)
                .environment(auth)
                .tint(Palette.primary)
                .task { await auth.restore() }
        }
    }
}

/// app 开着时，休息结束由页面自己提示，不再弹系统通知。
private final class ForegroundNotifications: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions { [] }
}

private struct RootView: View {
    let api: APIClient
    @Environment(AuthStore.self) private var auth
    @AppStorage(Appearance.key) private var appearance = Appearance.system

    var body: some View {
        ZStack {
            Palette.bg.ignoresSafeArea()
            switch auth.state {
            case .restoring:
                ProgressView()
            case .restoreFailed:
                RetryView(title: "连不上 FitMind", detail: "网络恢复后再试一次，不会丢数据。") { await auth.refresh() }
            case .signedOut:
                SignInView()
            case .needsConsent:
                RetryView(
                    title: "还差一步确认", detail: "先到网页版 FitMind 看完并确认数据使用说明，再回来点一下。"
                ) { await auth.refresh() }
            case .signedIn(let user):
                SignedInView(user: user, api: api, auth: auth).id(user.id)
            }
        }
        .animation(.smooth(duration: 0.3), value: auth.state)
        .onChange(of: appearance, initial: true) { appearance.apply() }
    }
}

private struct SignedInView: View {
    let user: User
    @State private var library: WorkoutLibrary
    @State private var session: SessionStore
    @State private var coach: CoachStore
    @State private var profile: ProfileStore
    @Environment(\.scenePhase) private var scenePhase

    init(user: User, api: APIClient, auth: AuthStore) {
        self.user = user
        let library = WorkoutLibrary(api: api) { auth.sessionExpired() }
        _library = State(initialValue: library)
        _session = State(initialValue: SessionStore(
            file: DraftFile(userID: user.id), library: library, saver: WorkoutSaver(api: api),
            alerts: RestAlerts()
        ) { auth.sessionExpired() })
        _coach = State(initialValue: CoachStore(api: api, userID: user.id) { auth.sessionExpired() })
        _profile = State(initialValue: ProfileStore(api: api) { auth.sessionExpired() })
    }

    var body: some View {
        MainTabs(user: user)
            .environment(library)
            .environment(session)
            .environment(coach)
            .environment(profile)
            .onAppear { WorkoutRemote.store = session }
            .task { await library.load() }
            .task { await coach.restore() }
            .onChange(of: scenePhase) { _, phase in
                switch phase {
                case .active:
                    session.refreshRest()
                    // 上次没读回来的对话，回到前台时再试。
                    Task { await coach.restore() }
                default: session.persistNow()
                }
            }
    }
}
