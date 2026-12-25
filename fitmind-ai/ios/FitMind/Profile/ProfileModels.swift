import Foundation

/// 训练档案。目标和器械的取值与 `client/src/features/profile/athlete-profile-api.ts` 相同。
struct AthleteProfile: Codable, Equatable, Sendable {
    var goal = "hypertrophy"
    var weeklyDays = 3
    var availableEquipment: [String] = []
    var injuryConstraints: [String] = []

    static let goals = [("strength", "力量"), ("hypertrophy", "增肌"), ("endurance", "耐力"), ("general_fitness", "综合健身")]
    static let equipment = [
        ("barbell", "杠铃"), ("dumbbell", "哑铃"), ("machine", "器械"), ("cable", "绳索"), ("bodyweight", "自重"),
        ("kettlebell", "壶铃"),
    ]
    /// 服务端认得、会据此避开动作的部位。
    static let knownInjuries = ["膝盖", "肩", "腰"]

    var summary: String? {
        Self.goals.first { $0.0 == goal }.map { "\($0.1) · 每周 \(weeklyDays) 练" }
    }

    /// 用逗号、顿号或空格分开；去重，最多 10 个、每个 40 字，和服务端一致。
    static func injuryTags(_ text: String) -> [String] {
        var seen = Set<String>()
        return text.lowercased().split { ",，、".contains($0) || $0.isWhitespace }
            .map { String($0.prefix(40)) }.filter { seen.insert($0).inserted }.prefix(10).map(\.self)
    }
}

struct AthleteState: Decodable, Equatable, Sendable {
    var profile: AthleteProfile?
    /// 当前政策版本下已经同意过存健康数据。
    var healthConsentOnFile: Bool
}

/// 存健康数据前的单独同意。
struct HealthConsent: Encodable, Equatable, Sendable {
    /// 与 `shared/src/consent.ts` 相同，`client/src/features/profile/ios-policy-version.test.ts` 比对。
    static let policyVersion = "2026-08-09"

    var accepted = true
    var policyVersion = Self.policyVersion

    private enum CodingKeys: String, CodingKey { case accepted, policyVersion = "policy_version" }
}

struct SaveAthleteRequest: Encodable, Sendable {
    var goal: String
    var weeklyDays: Int
    var availableEquipment: [String]
    var injuryConstraints: [String]
    var sensitiveHealthConsent: HealthConsent?

    init(_ profile: AthleteProfile, consent: HealthConsent?) {
        goal = profile.goal
        weeklyDays = profile.weeklyDays
        availableEquipment = profile.availableEquipment
        injuryConstraints = profile.injuryConstraints
        sensitiveHealthConsent = consent
    }
}

// MARK: - 身体数据

enum BodyField: String, CaseIterable, CodingKey, Sendable {
    case weightKg, bodyFatPercent, targetWeightKg
    case neckCm, shoulderCm, chestCm, waistCm, hipCm
    case leftUpperArmCm, rightUpperArmCm, leftThighCm, rightThighCm, leftCalfCm, rightCalfCm

    static let main: [BodyField] = [.weightKg, .bodyFatPercent, .targetWeightKg]
    static let girths = allCases.filter { !main.contains($0) }

    var label: String {
        switch self {
        case .weightKg: "体重"
        case .bodyFatPercent: "体脂率"
        case .targetWeightKg: "目标体重"
        case .neckCm: "颈围"
        case .shoulderCm: "肩宽"
        case .chestCm: "胸围"
        case .waistCm: "腰围"
        case .hipCm: "臀围"
        case .leftUpperArmCm: "左臂围"
        case .rightUpperArmCm: "右臂围"
        case .leftThighCm: "左腿围"
        case .rightThighCm: "右腿围"
        case .leftCalfCm: "左小腿"
        case .rightCalfCm: "右小腿"
        }
    }

    var isWeight: Bool { self == .weightKg || self == .targetWeightKg }

    /// 能存的范围，体重按公斤。比服务端收得紧：少按一位（72 按成 7）要当场拦住。
    var range: ClosedRange<Double> { self == .bodyFatPercent ? 1...80 : isWeight ? 20...400 : 10...300 }
}

/// 一天的身体数据，一天只有一条。
struct BodyMeasurement: Decodable, Identifiable, Equatable, Sendable {
    var id: String
    /// 本地日期：`2026-12-25`。
    var measuredOn: String
    var values: [BodyField: Double]

    var date: Date { Date(dayKey: measuredOn) ?? .distantPast }

    private enum CodingKeys: String, CodingKey { case id, measuredOn }

    init(id: String, measuredOn: String, values: [BodyField: Double]) {
        self.id = id
        self.measuredOn = measuredOn
        self.values = values
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        measuredOn = try container.decode(String.self, forKey: .measuredOn)
        let numbers = try decoder.container(keyedBy: BodyField.self)
        values = [:]
        for field in BodyField.allCases { values[field] = try numbers.decodeIfPresent(Double.self, forKey: field) }
    }
}

struct BodyState: Decodable, Equatable, Sendable {
    /// 新的在前。
    var items: [BodyMeasurement]
    var healthConsentOnFile: Bool
}

struct SaveBodyRequest: Encodable, Sendable {
    var measuredOn: String
    var values: [BodyField: Double]
    var consent: HealthConsent?

    private enum CodingKeys: String, CodingKey { case measuredOn, sensitiveHealthConsent }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(measuredOn, forKey: .measuredOn)
        try container.encodeIfPresent(consent, forKey: .sensitiveHealthConsent)
        // 没填的也写上空，同一天再存时才会清掉原来的数。
        var numbers = encoder.container(keyedBy: BodyField.self)
        for field in BodyField.allCases { try numbers.encode(values[field], forKey: field) }
    }
}

/// 体重用公斤还是斤，只影响显示和输入，存的都是公斤。
enum WeightUnit: String, CaseIterable, Sendable {
    case kg, jin

    var label: String { self == .kg ? "公斤" : "斤" }
    var perKilogram: Double { self == .kg ? 1 : 2 }

    func text(_ kilograms: Double) -> String {
        "\((kilograms * perKilogram).formatted(.number.grouping(.never).precision(.fractionLength(0...1)))) \(label)"
    }
}
