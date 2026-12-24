import Foundation

struct WeeklyVolumeResponse: Codable, Sendable {
    struct Week: Codable, Sendable {
        var startDate: String
        var endDate: String
        var workoutCount: Int
        var totalVolume: Double
    }

    var firstWorkoutDate: String?
    var weeks: [Week]
}

/// 每周练了多少。规则同 `client/src/features/training/weekly-trend-model.ts`，见 `docs/UI_SPEC.md` 4.5.3。
struct WeeklyTrend: Equatable {
    struct Week: Equatable, Identifiable {
        var id: String
        var workoutCount: Int
        var volume: Double
        var isCurrent: Bool
        var isBeforeFirstWorkout: Bool
        var axisLabel: String?
    }

    var conclusion: String
    var weeks: [Week]
    /// 画虚线用；没有或为 0 时不画。
    var average: Double?
    var averageNote: String?

    init(response: WeeklyVolumeResponse, now: Date) {
        let today = now.dayKey
        let count = response.weeks.count
        weeks = response.weeks.enumerated().map { index, week in
            let isCurrent = week.startDate <= today && today <= week.endDate
            let isLabelled = (count - 1 - index) % 3 == 0
            return Week(
                id: week.startDate, workoutCount: week.workoutCount, volume: week.totalVolume, isCurrent: isCurrent,
                isBeforeFirstWorkout: response.firstWorkoutDate.map { week.endDate < $0 } ?? true,
                axisLabel: isCurrent ? "本周" : isLabelled ? Date(dayKey: week.startDate)?.axisLabel : nil
            )
        }
        // 只算已经过完、且开始训练之后的周。
        let counted = weeks.filter { !$0.isCurrent && !$0.isBeforeFirstWorkout }
        let mean = counted.isEmpty ? nil : counted.reduce(0) { $0 + $1.volume } / Double(counted.count)
        conclusion = Self.conclude(weeks: weeks, counted: counted, mean: mean)
        if let mean, mean > 0 {
            average = mean
            averageNote = weeks.contains { !$0.isCurrent && $0.isBeforeFirstWorkout }
                ? "虚线是周均，从你开始练的那周算，不算本周" : "虚线是周均，不算本周"
        }
    }

    private static func conclude(weeks: [Week], counted: [Week], mean: Double?) -> String {
        if weeks.allSatisfy({ $0.workoutCount == 0 }) { return "近 \(weeks.count) 周还没有训练" }
        guard let mean else { return "本周刚开始练，下周起算周均" }
        let text = "周均 \(tonnage(mean))"
        guard counted.count >= 2 else { return text }
        let (previous, latest) = (counted[counted.count - 2], counted[counted.count - 1])
        if latest.workoutCount == 0 { return "\(text)，上周没练" }
        if previous.workoutCount == 0 { return "\(text)，前一周没练" }
        guard previous.volume > 0 else { return text }
        let percent = Int(((latest.volume - previous.volume) / previous.volume * 100).rounded())
        return percent == 0 ? "\(text)，和前一周差不多" : "\(text)，上周比前一周\(percent > 0 ? "多" : "少") \(abs(percent))%"
    }
}
