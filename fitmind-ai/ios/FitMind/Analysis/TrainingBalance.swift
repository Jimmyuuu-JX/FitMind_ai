import Foundation

struct MuscleLoadResponse: Codable, Sendable {
    struct Totals: Codable, Sendable { var workoutCount: Int }
    struct Group: Codable, Sendable {
        var muscleGroupId: String
        var muscleGroupCode: String
        var muscleGroupName: String
        var setCount: Int
        var weightedVolume: Double
    }

    var totals: Totals
    var byMuscleGroup: [Group]
}

/// 推、拉、腿各占多少。规则同 `client/src/features/training/balance-model.ts`，见 `docs/UI_SPEC.md` 4.5.2。
struct TrainingBalance: Equatable {
    struct Muscle: Equatable, Identifiable {
        var id: String
        var name: String
        var ratio: Double
        var setCount: Int
    }

    struct Share: Equatable, Identifiable {
        var type: TrainingType
        var ratio: Double
        var muscles: [Muscle]
        var id: TrainingType { type }
    }

    var conclusion: String
    /// 从多到少，不含占比为 0 的。
    var shares: [Share]

    init(weeks: Int, response: MuscleLoadResponse) {
        let groups = response.byMuscleGroup.filter { $0.weightedVolume > 0 }
        let total = groups.reduce(0) { $0 + $1.weightedVolume }
        shares = Dictionary(grouping: groups) { TrainingType(muscleCode: $0.muscleGroupCode) }
            .map { type, groups in
                Share(
                    type: type, ratio: groups.reduce(0) { $0 + $1.weightedVolume } / total,
                    muscles: groups.sorted { $0.weightedVolume > $1.weightedVolume }.map {
                        Muscle(
                            id: $0.muscleGroupId, name: $0.muscleGroupName,
                            ratio: $0.weightedVolume / total, setCount: $0.setCount
                        )
                    }
                )
            }
            .sorted { $0.ratio > $1.ratio }
        conclusion = Self.conclude(span: "这 \(weeks) 周", hasWorkouts: response.totals.workoutCount > 0, shares: shares)
    }

    private static func conclude(span: String, hasWorkouts: Bool, shares: [Share]) -> String {
        guard hasWorkouts else { return "\(span)还没有训练" }
        guard let top = shares.first else { return "\(span)的训练都没记重量" }
        func ratio(_ type: TrainingType) -> Double { shares.first { $0.type == type }?.ratio ?? 0 }
        func label(_ type: TrainingType) -> String { type == .other ? "其他部位" : type.rawValue }

        if ratio(.leg) < 0.1, ratio(.push) + ratio(.pull) >= 0.85 { return "训练量全在上肢" }
        if top.ratio >= 0.6 { return "\(span)大多在练\(label(top.type))" }
        if top.ratio < 0.45 { return "\(span)比较均衡" }
        let least = [TrainingType.leg, .pull, .push].filter { $0 != top.type }.min { ratio($0) < ratio($1) } ?? .leg
        return "练\(label(top.type))最多，练\(label(least))最少"
    }

    static func percent(_ ratio: Double) -> String {
        let value = Int((ratio * 100).rounded())
        return value == 0 && ratio > 0 ? "<1%" : "\(value)%"
    }
}
