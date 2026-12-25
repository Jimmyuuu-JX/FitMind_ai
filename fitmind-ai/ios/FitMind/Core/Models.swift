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
    var defaultRestSeconds: Double?
    var muscles: [Muscle]
    var techniqueCuesZh: [String]?
    var commonMistakesZh: [String]?
    var equipmentNotesZh: String?
}

struct WorkoutSummary: Codable, Identifiable, Hashable, Sendable {
    var id: String
    var performedAt: Date
    var durationMinutes: Int?
    var notes: String?
    var setsCount: Int
    var totalVolume: Double?
    var muscleGroups: [String]
    var exerciseIds: [String]?
    /// 用户挑的颜色，见 `WorkoutColor`；没挑过是空的。
    var color: String?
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
    var startedAt: Date?
    var endedAt: Date?
    var durationMinutes: Int?
    var notes: String?
    var sets: [WorkoutSet]
}

struct WorkoutSetInput: Codable, Equatable, Sendable {
    var exerciseId: String
    /// 同一动作内的序号，不是整次训练的序号。
    var setIndex: Int
    var reps: Int
    var weightKg: Double
    var rpe: Double?
    var isWarmup: Bool
}

struct CreateWorkoutRequest: Codable, Equatable, Sendable {
    var performedAt: Date
    var startedAt: Date
    var endedAt: Date
    var durationMinutes: Int?
    var notes: String?
    var color: String?
    var sets: [WorkoutSetInput]
}

struct Items<Element: Codable & Sendable>: Codable, Sendable {
    var items: [Element]
    var nextCursor: String?
}

extension WorkoutDetail {
    struct Group: Identifiable, Equatable {
        var id: String
        var sets: [WorkoutSet]
        var volume: Double { sets.reduce(0) { $0 + $1.weightKg * Double($1.reps) } }
    }

    /// 按动作分组。`order` 是列表接口给的动作顺序，不在里面的排最后。
    func groups(order: [String]) -> [Group] {
        var ids = order
        for set in sets where !ids.contains(set.exerciseId) { ids.append(set.exerciseId) }
        return ids.compactMap { id in
            let own = sets.filter { $0.exerciseId == id }.sorted { $0.setIndex < $1.setIndex }
            return own.isEmpty ? nil : Group(id: id, sets: own)
        }
    }
}
