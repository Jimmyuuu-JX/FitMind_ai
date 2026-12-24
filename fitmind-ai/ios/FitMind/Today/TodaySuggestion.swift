import Foundation

/// 今天练什么：推、拉、腿里隔得最久的那类。规则同 `client/src/features/training/today-model.ts`。
struct TodaySuggestion: Equatable {
    var title: String
    var reason: String?
    /// 照着练的那次训练；这类还没练过时为空。
    var workout: WorkoutSummary?

    /// - Parameter workouts: 新的在前。
    init?(workouts: [WorkoutSummary], now: Date) {
        guard !workouts.isEmpty else { return nil }
        var pick = TrainingType.leg
        var pickDays = -1
        for type in [TrainingType.leg, .push, .pull] {
            let last = workouts.first { $0.type.covered.contains(type) }
            let days = last.map { $0.performedAt.days(to: now) } ?? .max
            if days > pickDays { (pick, pickDays) = (type, days) }
        }
        title = "练\(pick.rawValue)"
        workout = workouts.first { $0.type.covered.contains(pick) }
        reason = switch pickDays {
        case .max: "最近的记录里还没练过\(pick.rawValue)"
        case 1...: "上次练\(pick.rawValue)是 \(pickDays) 天前"
        default: nil
        }
        let upperStreak = workouts.prefix { [.push, .pull, .upper].contains($0.type) }.count
        if pick == .leg, upperStreak >= 3 { reason = reason.map { "\($0)，上肢已经连练 \(upperStreak) 次" } }
    }
}
