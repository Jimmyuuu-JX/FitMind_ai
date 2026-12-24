import Foundation

/// 服务端契约（`shared/src/training.ts`、`docs/api-contract.md`）里 app 用到的部分。
struct User: Codable, Equatable, Sendable {
    var id: String
    var email: String
    var displayName: String?

    var shownName: String {
        if let name = displayName?.trimmingCharacters(in: .whitespaces), !name.isEmpty { return name }
        return String(email.prefix { $0 != "@" })
    }
}

struct PendingConsent: Codable, Equatable, Sendable {
    var consentType: String
}

struct Exercise: Codable, Identifiable, Equatable, Sendable {
    struct Muscle: Codable, Equatable, Sendable {
        var code: String
        var isPrimary: Bool
    }

    var id: String
    var code: String
    var nameEn: String
    var nameZh: String
    var equipment: String?
    var muscles: [Muscle]
}

struct WorkoutSummary: Codable, Identifiable, Equatable, Sendable {
    var id: String
    var performedAt: Date
    var durationMinutes: Int?
    var notes: String?
    var setsCount: Int
    var muscleGroups: [String]
    var exerciseIds: [String]?
}

struct WorkoutSet: Codable, Equatable, Sendable {
    var id: String
    var exerciseId: String
    var setIndex: Int
    var reps: Int
    var weightKg: Double
    var rpe: Double?
    var isWarmup: Bool
}

struct WorkoutDetail: Codable, Identifiable, Equatable, Sendable {
    var id: String
    var performedAt: Date
    var sets: [WorkoutSet]
}

struct WorkoutSetInput: Codable, Equatable, Sendable {
    var exerciseId: String
    /// 同一动作内的序号，不是整次训练的序号。
    var setIndex: Int
    var reps: Int
    var weightKg: Double
    var rpe: Double
    var isWarmup: Bool
}

struct CreateWorkoutRequest: Codable, Equatable, Sendable {
    var performedAt: Date
    var startedAt: Date
    var endedAt: Date
    var durationMinutes: Int?
    var notes: String?
    var sets: [WorkoutSetInput]
}

struct Items<Element: Codable & Sendable>: Codable, Sendable {
    var items: [Element]
    var nextCursor: String?
}
