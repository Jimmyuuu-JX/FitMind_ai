import Foundation

struct ExerciseProgressResponse: Codable, Sendable {
    struct Session: Codable, Sendable {
        var workoutId: String
        var performedAt: Date
        var maxWeightKg: Double?
        var maxReps: Int?
        var estimatedOneRepMaxKg: Double?

        private enum CodingKeys: String, CodingKey {
            case workoutId, performedAt, maxWeightKg, maxReps
            // 解码器把 estimated_1rm_kg 转成了这个样子。
            case estimatedOneRepMaxKg = "estimated1RmKg"
        }
    }
    struct Totals: Codable, Sendable { var workoutCount: Int }

    var totals: Totals
    var sessions: [Session]
}

/// 一个动作的走势和结论。规则同 `client/src/features/training/exercise-progress-model.ts`，见 `docs/UI_SPEC.md` 4.5.1。
struct ExerciseProgress: Equatable {
    struct Point: Equatable, Identifiable {
        var id: String
        var date: Date
        var value: Double
    }

    enum Status: Equatable { case none, single, gap, dropped, plateau, rising, steady }

    static let longGapDays = 14
    static let plateauMinSessions = 3
    static let plateauMinDays = 21
    /// 最近一次不到最好的九成，就是掉下来了，不算停住。
    static let droppedRatio = 0.9

    var unit: String
    var status: Status
    var conclusion: String
    var buttonLabel = "下周怎么排"
    var question: String
    /// 图上的点；不够两个时为空。
    var points: [Point] = []
    /// 停住不涨的那一段。
    var plateau: ClosedRange<Date>?
    var gapNote: String?
    var best: Point?
    var latest: Point?
    var workoutCount: Int

    init(name: String, response: ExerciseProgressResponse, loadUnit: LoadUnit = .kg, windowStart: Date, now: Date) {
        let usesWeight = response.sessions.contains { ($0.maxWeightKg ?? 0) > 0 }
        let all = response.sessions
            .map { session in
                Point(
                    id: session.workoutId, date: session.performedAt,
                    value: usesWeight ? loadUnit.value(session.maxWeightKg ?? 0) : Double(session.maxReps ?? 0)
                )
            }
            .sorted { ($0.date, $0.id) < ($1.date, $1.id) }
        unit = usesWeight ? loadUnit.rawValue : "次"
        workoutCount = response.totals.workoutCount
        question = "\(name)下周怎么排？"
        latest = all.last
        best = all.reduce(nil) { best, point in best.map { point.value > $0.value ? point : $0 } ?? point }

        guard let latest = all.last, all.count > 1 else {
            status = all.isEmpty ? .none : .single
            conclusion = all.isEmpty ? "还没有记过这个动作" : "再记一次就能画出走势"
            return
        }

        let inWindow = all.filter { $0.date >= windowStart }
        points = inWindow.count >= 2 ? inWindow : Array(all.suffix(6))
        let first = points[0]
        let sinceLatest = latest.date.days(to: now)
        let peak = points.max { $0.value < $1.value }?.value ?? latest.value
        let peakIndex = points.firstIndex { $0.value == peak } ?? 0
        let plateauDays = points[peakIndex].date.days(to: latest.date)

        if sinceLatest >= Self.longGapDays {
            status = .gap
            conclusion = "\(max(2, sinceLatest / 7)) 周没练了"
            gapNote = "\(latest.date.dayLabel(now: now))之后没有记录"
            buttonLabel = "怎么补回来"
            question = "\(name) \(conclusion)，怎么补回来？"
        } else if latest.value < peak, latest.value <= peak * Self.droppedRatio {
            status = .dropped
            conclusion = "最近一次 \(latest.value.kg) \(unit)，之前到过 \(peak.kg) \(unit)"
            buttonLabel = "怎么练回来"
            question = "\(name) \(conclusion)，怎么练回来？"
        } else if points.count - peakIndex >= Self.plateauMinSessions, plateauDays >= Self.plateauMinDays {
            status = .plateau
            conclusion = "\(Self.weeks(plateauDays)) 周停在 \(peak.kg) \(unit)"
            plateau = points[peakIndex].date...latest.date
            buttonLabel = "怎么突破"
            question = "\(name) \(conclusion)，怎么突破？"
        } else if latest.value > first.value {
            status = .rising
            let weeks = max(1, Self.weeks(first.date.days(to: latest.date)))
            conclusion = "\(weeks) 周涨了 \((latest.value - first.value).kg) \(unit)"
            question = "\(name) \(conclusion)，下周怎么排？"
        } else {
            status = .steady
            conclusion = "最近一次 \(latest.value.kg) \(unit)"
        }
    }

    private static func weeks(_ days: Int) -> Int { Int((Double(days) / 7).rounded()) }
}
