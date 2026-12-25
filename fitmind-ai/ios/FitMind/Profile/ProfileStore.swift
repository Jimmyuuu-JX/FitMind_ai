import Foundation
import Observation

/// 「我的」里的训练档案和身体数据。健康数据只在内存里，不写进本机缓存。
@MainActor @Observable
final class ProfileStore {
    private(set) var athlete: AthleteState?
    private(set) var body: BodyState?
    private let api: APIClient
    private let onUnauthorized: () -> Void

    init(api: APIClient, onUnauthorized: @escaping () -> Void) {
        self.api = api
        self.onUnauthorized = onUnauthorized
    }

    // MARK: - 训练档案

    func loadAthlete() async throws {
        athlete = try await reportingSignOut { try await api.get("/api/athlete-profile") }
    }

    func save(_ profile: AthleteProfile, consents: Bool) async throws {
        let request = SaveAthleteRequest(profile, consent: consents ? HealthConsent() : nil)
        do {
            athlete = try await reportingSignOut { try await api.put("/api/athlete-profile", body: request) }
        } catch let error as APIError where error.isHealthConsentRejected {
            athlete?.healthConsentOnFile = false
            throw error
        }
    }

    /// 删掉存着的伤病信息，返回是否确实没有了。
    ///
    /// 请求失败时服务端可能已经删了，所以先读回来看，不凭猜测说「没改动」。
    func removeInjuries() async throws -> Bool {
        do {
            try await reportingSignOut { try await api.delete("/api/athlete-profile/injury-constraints") }
        } catch APIError.unauthorized {
            throw APIError.unauthorized
        } catch {}
        try await loadAthlete()
        return athlete?.profile?.injuryConstraints.isEmpty ?? true
    }

    // MARK: - 身体数据

    func loadBody() async throws {
        body = try await reportingSignOut { try await api.get("/api/body-measurements") }
    }

    func saveBody(_ values: [BodyField: Double], on day: Date, consents: Bool) async throws {
        struct Reply: Decodable, Sendable { var measurement: BodyMeasurement }
        let request = SaveBodyRequest(measuredOn: day.dayKey, values: values, consent: consents ? HealthConsent() : nil)
        let reply: Reply
        do {
            reply = try await reportingSignOut { try await api.put("/api/body-measurements", body: request) }
        } catch let error as APIError where error.isHealthConsentRejected {
            body?.healthConsentOnFile = false
            throw error
        }
        let others = body?.items.filter { $0.measuredOn != reply.measurement.measuredOn } ?? []
        body = BodyState(
            items: (others + [reply.measurement]).sorted { $0.measuredOn > $1.measuredOn }, healthConsentOnFile: true
        )
    }

    func delete(_ measurement: BodyMeasurement) async throws {
        do {
            try await reportingSignOut { try await api.delete("/api/body-measurements/\(measurement.id)") }
        } catch APIError.notFound {}
        body?.items.removeAll { $0.id == measurement.id }
        // 健康数据一条不剩时，服务端会连同意一起撤回。
        try? await loadBody()
    }

    func deleteAllBody() async throws {
        try await reportingSignOut { try await api.delete("/api/body-measurements") }
        body = BodyState(items: [], healthConsentOnFile: false)
        try? await loadBody()
    }

    private func reportingSignOut<Value: Sendable>(_ work: () async throws -> Value) async throws -> Value {
        do { return try await work() } catch APIError.unauthorized {
            onUnauthorized()
            throw APIError.unauthorized
        }
    }
}

extension APIError {
    /// 服务端没收到有效的健康数据同意。
    var isHealthConsentRejected: Bool { self == .server(status: 422, code: "CONSENT_REQUIRED") }
}
