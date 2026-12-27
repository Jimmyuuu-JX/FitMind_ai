import Foundation

enum BodyPart: String, CaseIterable, Sendable {
    case chest = "胸", back = "背", legs = "腿", shoulders = "肩", arms = "手臂", core = "核心", other = "其他"

    init(muscleCode: String) {
        switch muscleCode {
        case "chest", "upper_chest": self = .chest
        case "back", "lats", "upper_back": self = .back
        case "legs", "quads", "hamstrings", "glutes", "calves": self = .legs
        case "shoulders", "front_delts", "side_delts", "rear_delts": self = .shoulders
        case "biceps", "triceps": self = .arms
        case "core": self = .core
        default: self = .other
        }
    }
}

extension Exercise.Muscle {
    var label: String? {
        switch code {
        case "chest": "胸"
        case "upper_chest": "上胸"
        case "back": "背"
        case "lats": "背阔肌"
        case "upper_back": "上背"
        case "legs": "腿"
        case "quads": "股四头"
        case "hamstrings": "腘绳肌"
        case "glutes": "臀"
        case "calves": "小腿"
        case "shoulders": "肩"
        case "front_delts": "肩前束"
        case "side_delts": "肩中束"
        case "rear_delts": "肩后束"
        case "biceps": "二头"
        case "triceps": "三头"
        case "core": "核心"
        default: nil
        }
    }
}

extension Exercise {
    var bodyPart: BodyPart {
        let muscle = muscles.first(where: \.isPrimary) ?? muscles.first
        return muscle.map { BodyPart(muscleCode: $0.code) } ?? .other
    }

    var equipmentLabel: String? {
        switch equipment {
        case "barbell": "杠铃"
        case "bodyweight": "自重"
        case "cable": "绳索"
        case "dumbbell": "哑铃"
        case "kettlebell": "壶铃"
        case "machine": "器械"
        case "plate": "杠铃片"
        case "resistance_band": "弹力带"
        case "sled": "雪橇"
        default: nil
        }
    }

    /// 加减一次多少公斤：插片器械一片 5 公斤，其余 2.5。
    var loadStep: Double { ["machine", "cable"].contains(equipment) ? 5 : 2.5 }

    /// 重量可以留空（按 0 记）的动作：自重和计时类。
    var allowsBlankWeight: Bool {
        if equipment == "bodyweight" || code.hasSuffix("_bodyweight") { return true }
        return ["pull_up", "chin_up", "push_up", "dip", "crunch", "hanging_leg_raise", "russian_twist"]
            .contains { code.contains($0) }
    }

    func matches(_ query: String) -> Bool {
        let muscles = muscles.filter(\.isPrimary).compactMap(\.label)
        let text = ([nameZh, nameEn, equipmentLabel ?? "", bodyPart.rawValue] + muscles).joined(separator: " ").lowercased()
        return ExerciseSearch.terms(query).allSatisfy { $0.contains(where: text.contains) }
    }
}
