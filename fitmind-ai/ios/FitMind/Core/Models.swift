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
    /// 见 `WorkoutName`。
    var name: String?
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
    /// 左右分开记时是右边的。
    var weightKg: Double
    var rpe: Double?
    var isWarmup: Bool
    /// 只有左右分开记的组才有。
    var leftWeightKg: Double?

    var volumeKg: Double { (weightKg + (leftWeightKg ?? 0)) * Double(reps) }
}

struct WorkoutDetail: Codable, Identifiable, Equatable, Sendable {
    var id: String
    var performedAt: Date
    var startedAt: Date?
    var endedAt: Date?
    var durationMinutes: Int?
    var name: String?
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
    var leftWeightKg: Double?

    /// 左边空着也写出来：改旧训练时，这样才能把左右合回去。
    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(exerciseId, forKey: .exerciseId)
        try container.encode(setIndex, forKey: .setIndex)
        try container.encode(reps, forKey: .reps)
        try container.encode(weightKg, forKey: .weightKg)
        try container.encodeIfPresent(rpe, forKey: .rpe)
        try container.encode(isWarmup, forKey: .isWarmup)
        try container.encode(leftWeightKg, forKey: .leftWeightKg)
    }
}

struct CreateWorkoutRequest: Codable, Equatable, Sendable {
    var performedAt: Date
    var startedAt: Date
    /// 补记时可能不记得练了多久。
    var endedAt: Date?
    var durationMinutes: Int?
    var name: String?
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
        var volume: Double { sets.reduce(0) { $0 + $1.volumeKg } }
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
