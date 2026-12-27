import Foundation

/// 一次训练是推、拉、上肢、腿还是其他。规则同 `client/src/features/training/body-part.ts`。
enum TrainingType: String, CaseIterable, Sendable {
    case push = "推", pull = "拉", upper = "上肢", leg = "腿", other = "其他"

    init(muscleCode: String) {
        switch muscleCode {
        case "chest", "upper_chest", "front_delts", "shoulders", "side_delts", "triceps": self = .push
        case "back", "lats", "upper_back", "rear_delts", "biceps": self = .pull
        case "legs", "quads", "hamstrings", "glutes", "calves": self = .leg
        default: self = .other
        }
    }

    init(muscleCodes: [String], name: String?) {
        if let noted = Self.fromName(name ?? "") {
            self = noted
            return
        }
        if Self.isMostlyLegs(muscleCodes) {
            self = .leg
            return
        }
        let types = Set(muscleCodes.map { TrainingType(muscleCode: $0) })
        switch (types.contains(.push), types.contains(.pull)) {
        case (true, true): self = .upper
        case (true, false): self = .push
        case (false, true): self = .pull
        case (false, false): self = .other
        }
    }

    /// 名字里最先提到的部位说了算。
    private static func fromName(_ name: String) -> TrainingType? {
        let words: [(String, TrainingType)] = [
            ("胸", .push), ("背", .pull), ("腿", .leg), ("臀", .leg), ("肩", .push), ("二头", .pull),
            ("臂", .pull), ("三头", .push), ("核心", .other), ("腹", .other),
        ]
        return words
            .compactMap { word, type in name.range(of: word).map { (type, $0.lowerBound) } }
            .min { $0.1 < $1.1 }?.0
    }

    /// 腿和别的部位一样多时也算腿。
    private static func isMostlyLegs(_ codes: [String]) -> Bool {
        func part(_ code: String) -> String? {
            switch code {
            case "legs", "quads", "hamstrings", "glutes", "calves": "leg"
            case "back", "lats", "upper_back": "back"
            case "chest", "upper_chest": "chest"
            case "shoulders", "front_delts", "side_delts", "rear_delts": "shoulders"
            case "biceps", "triceps", "core": code
            default: nil
            }
        }
        let counts = Dictionary(grouping: codes.compactMap(part), by: \.self).mapValues(\.count)
        guard let legs = counts["leg"] else { return false }
        return counts.values.allSatisfy { $0 <= legs }
    }

    /// 上肢日同时算练了推和拉。
    var covered: [TrainingType] {
        switch self {
        case .upper: [.push, .pull]
        case .other: []
        default: [self]
        }
    }
}

/// 训练叫什么。以前没有名字这一栏，名字写在备注里：`name` 为空就是那时候的，空字符串是没起名字。
enum WorkoutName {
    static let longest = 60

    static func of(name: String?, notes: String?) -> String {
        (name ?? notes ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func trimmed(_ name: String) -> String {
        var name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        // 服务端按 UTF-16 数长度，一个表情不止算一个。
        while name.utf16.count > longest { name.removeLast() }
        return name
    }

    /// 照着练时跟着叫的名字。旧备注写了一大段的不是名字，不跟。
    static func carried(from workout: WorkoutSummary) -> String {
        let name = workout.ownName
        return name.contains(where: \.isNewline) || name.utf16.count > longest ? "" : name
    }
}

extension WorkoutSummary {
    var type: TrainingType { TrainingType(muscleCodes: muscleGroups, name: ownName) }

    /// 用户起的名字，没起就是空的。
    var ownName: String { WorkoutName.of(name: name, notes: notes) }

    /// 没起名字就写练的是哪类。
    var title: String { ownName.isEmpty ? type.rawValue : ownName }

    var durationText: String? { Self.durationText(minutes: durationMinutes) }

    static func durationText(minutes: Int?) -> String? {
        guard let minutes, minutes > 0 else { return nil }
        if minutes < 60 { return "\(minutes) 分钟" }
        return minutes % 60 == 0 ? "\(minutes / 60) 小时" : "\(minutes / 60) 小时 \(minutes % 60) 分"
    }
}

/// 总重量：满 1 吨写吨，不满写 kg。
func tonnage(_ kilograms: Double) -> String {
    kilograms >= 1000 ? String(format: "%.1f 吨", kilograms / 1000) : "\(Int(kilograms.rounded())) kg"
}
