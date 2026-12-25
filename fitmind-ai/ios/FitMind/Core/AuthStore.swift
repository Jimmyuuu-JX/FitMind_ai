import Foundation
import Observation

@MainActor @Observable
final class AuthStore {
    enum State: Equatable {
        case restoring
        case restoreFailed
        case signedOut
        /// 登录了，但还有没签的同意项；补签目前只在网页版。
        case needsConsent
        case signedIn(User)
    }

    private(set) var state: State = .restoring
    private let api: APIClient
    private static let userKey = "signed-in-user"

    init(api: APIClient) {
        self.api = api
    }

    func restore() async {
        guard api.hasSessionCookie else {
            state = .signedOut
            return
        }
        // 先用上次的用户进来，不让人等网络；会话失效时 `/me` 会把状态改掉。
        if let user = rememberedUser { state = .signedIn(user) }
        await refresh()
    }

    func refresh() async {
        struct Me: Decodable {
            var user: User
            var pendingConsents: [PendingConsent]
        }
        do {
            let me: Me = try await api.get("/api/auth/me")
            enter(me.user, pending: me.pendingConsents)
        } catch APIError.unauthorized {
            sessionExpired()
        } catch {
            if state == .restoring || state == .restoreFailed { state = .restoreFailed }
        }
    }

    func signIn(email: String, password: String) async throws {
        struct Credentials: Encodable { var email: String; var password: String }
        struct Session: Decodable { var user: User }
        let session: Session = try await api.post(
            "/api/auth/login",
            body: Credentials(email: email.trimmingCharacters(in: .whitespacesAndNewlines), password: password)
        )
        enter(session.user, pending: [])
        await refresh()
    }

    func signOut() async {
        struct Empty: Codable {}
        let _: Empty? = try? await api.post("/api/auth/logout", body: Empty())
        api.forgetSession()
        rememberedUser = nil
        state = .signedOut
    }

    /// 注销账号。密码由服务端再核对一次，不对就抛 `unauthorized`，账号不动。
    func deleteAccount(password: String) async throws {
        struct Body: Encodable { var password: String }
        do {
            try await api.delete("/api/auth/account", body: Body(password: password))
        } catch {
            // 401 可能是密码不对，也可能是登录过期；断网时可能已经删成了。问一次账号还在不在。
            await refresh()
            guard case APIError.network = error, state == .signedOut else { throw error }
        }
        api.forgetSession()
        sessionExpired()
    }

    /// 会话过期：回登录页。训练草稿按用户存在本机，重新登录后还在。
    func sessionExpired() {
        rememberedUser = nil
        state = .signedOut
    }

    private func enter(_ user: User, pending: [PendingConsent]) {
        guard pending.isEmpty else {
            state = .needsConsent
            return
        }
        rememberedUser = user
        if state != .signedIn(user) { state = .signedIn(user) }
    }

    /// 只为锁屏按钮在后台醒来时用，不联网。
    static var rememberedUserID: String? {
        UserDefaults.standard.data(forKey: userKey).flatMap { try? JSONDecoder().decode(User.self, from: $0) }?.id
    }

    private var rememberedUser: User? {
        get {
            UserDefaults.standard.data(forKey: Self.userKey).flatMap { try? JSONDecoder().decode(User.self, from: $0) }
        }
        set {
            UserDefaults.standard.set(newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: Self.userKey)
        }
    }
}
