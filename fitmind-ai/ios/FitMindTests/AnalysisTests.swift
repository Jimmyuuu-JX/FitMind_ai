import Foundation
import Testing
@testable import FitMind

private let now = Date(dayKey: "2026-12-24")!.addingTimeInterval(18 * 3600)

private func progress(_ sessions: [(daysAgo: Int, kg: Double)]) -> ExerciseProgress {
    let items = sessions.enumerated().map { index, item in
        ExerciseProgressResponse.Session(
            workoutId: "\(index)", performedAt: now.addingDays(-item.daysAgo), maxWeightKg: item.kg, maxReps: 5
        )
    }
    return ExerciseProgress(
        name: "卧推", response: .init(totals: .init(workoutCount: items.count), sessions: items),
        windowStart: now.startOfWeek.addingDays(-77), now: now
    )
}

struct ExerciseProgressTests {
    @Test func needsTwoSessions() {
        #expect(progress([]).conclusion == "还没有记过这个动作")
        #expect(progress([(1, 60)]).conclusion == "再记一次就能画出走势")
    }

    @Test func rising() {
        let result = progress([(56, 70), (28, 75), (1, 80)])
        #expect(result.status == .rising)
        #expect(result.conclusion == "8 周涨了 10 kg")
        #expect(result.question == "卧推 8 周涨了 10 kg，下周怎么排？")
    }

    @Test func plateau() {
        let result = progress([(60, 70), (36, 77.5), (20, 75), (1, 77.5)])
        #expect(result.status == .plateau)
        #expect(result.conclusion == "5 周停在 77.5 kg")
        #expect(result.best?.id == "1")
    }

    @Test func aDropIsNotAPlateau() {
        let result = progress([(60, 75), (36, 72.5), (1, 40)])
        #expect(result.status == .dropped)
        #expect(result.conclusion == "最近一次 40 kg，之前到过 75 kg")
        #expect(result.plateau == nil)
        #expect(progress([(60, 100), (36, 100), (1, 92.5)]).status == .plateau)
    }

    @Test func gapComesBeforeEverythingElse() {
        let result = progress([(60, 70), (45, 77.5), (22, 77.5)])
        #expect(result.status == .gap)
        #expect(result.conclusion == "3 周没练了")
    }

    @Test func fallsBackToRepsWithoutWeight() {
        let result = progress([(8, 0), (1, 0)])
        #expect(result.unit == "次")
        #expect(result.conclusion == "最近一次 5 次")
    }
}

struct TrainingBalanceTests {
    private func conclude(_ volumes: [String: Double], workouts: Int = 3) -> String {
        TrainingBalance(weeks: 4, response: .init(
            totals: .init(workoutCount: workouts),
            byMuscleGroup: volumes.map {
                .init(muscleGroupId: $0.key, muscleGroupCode: $0.key, muscleGroupName: $0.key, setCount: 1, weightedVolume: $0.value)
            }
        )).conclusion
    }

    @Test func conclusions() {
        #expect(conclude([:], workouts: 0) == "这 4 周还没有训练")
        #expect(conclude(["chest": 0]) == "这 4 周的训练都没记重量")
        #expect(conclude(["chest": 50, "lats": 45, "quads": 5]) == "训练量全在上肢")
        #expect(conclude(["chest": 65, "lats": 20, "quads": 15]) == "这 4 周大多在练推")
        #expect(conclude(["chest": 40, "lats": 30, "quads": 30]) == "这 4 周比较均衡")
        #expect(conclude(["chest": 50, "rear_delts": 35, "quads": 15]) == "练推最多，练腿最少")
    }
}

struct WeeklyTrendTests {
    private func trend(_ volumes: [Double], first: String? = "2026-01-01") -> WeeklyTrend {
        let start = now.startOfWeek.addingDays(-7 * (volumes.count - 1))
        let weeks = volumes.enumerated().map { index, volume in
            WeeklyVolumeResponse.Week(
                startDate: start.addingDays(index * 7).dayKey, endDate: start.addingDays(index * 7 + 6).dayKey,
                workoutCount: volume > 0 ? 1 : 0, totalVolume: volume
            )
        }
        return WeeklyTrend(response: .init(firstWorkoutDate: first, weeks: weeks), now: now)
    }

    @Test func comparesFinishedWeeksOnly() {
        #expect(trend([10000, 10800, 100]).conclusion == "周均 10.4 吨，上周比前一周多 8%")
        #expect(trend([10000, 0, 100]).conclusion == "周均 5.0 吨，上周没练")
        #expect(trend([0, 0, 0]).conclusion == "近 3 周还没有训练")
    }

    @Test func ignoresWeeksBeforeTheFirstWorkout() {
        #expect(trend([0, 0, 500], first: now.dayKey).conclusion == "本周刚开始练，下周起算周均")
        let result = trend([0, 820, 100], first: now.startOfWeek.addingDays(-3).dayKey)
        #expect(result.conclusion == "周均 820 kg")
        #expect(result.averageNote == "虚线是周均，从你开始练的那周算，不算本周")
    }
}

struct TodaySuggestionTests {
    private func workout(_ daysAgo: Int, _ muscles: [String], note: String? = nil) -> WorkoutSummary {
        WorkoutSummary(
            id: "\(daysAgo)", performedAt: now.addingDays(-daysAgo), durationMinutes: nil, notes: note,
            setsCount: 3, muscleGroups: muscles, exerciseIds: nil
        )
    }

    @Test func picksTheTypeLeftLongest() {
        let result = TodaySuggestion(workouts: [
            workout(1, ["chest", "triceps"]), workout(3, ["quads", "glutes"]), workout(6, ["lats", "biceps"]),
        ], now: now)
        #expect(result?.title == "练拉")
        #expect(result?.reason == "上次练拉是 6 天前")
        #expect(result?.workout?.id == "6")
    }

    @Test func mentionsAnUpperBodyStreak() {
        let result = TodaySuggestion(workouts: [
            workout(1, ["chest"]), workout(2, ["lats"]), workout(3, ["chest", "lats"]), workout(9, ["quads"]),
        ], now: now)
        #expect(result?.reason == "上次练腿是 9 天前，上肢已经连练 3 次")
        #expect(TodaySuggestion(workouts: [], now: now) == nil)
    }

    @Test func noteDecidesTheType() {
        #expect(TrainingType(muscleCodes: ["quads"], note: "背和二头") == .pull)
        #expect(TrainingType(muscleCodes: ["chest", "lats"], note: nil) == .upper)
        #expect(TrainingType(muscleCodes: ["quads", "chest"], note: "") == .leg)
        #expect(TrainingType(muscleCodes: ["core"], note: nil) == .other)
    }
}

struct CoachAnswerTests {
    private func answer(_ json: String) throws -> CoachAnswer {
        try APIClient.decoder.decode(CoachAnswer.self, from: Data(json.utf8))
    }

    @Test func pillTellsRecordsFromAdvice() throws {
        let checked = try answer(#"{"answer":{"evidence":{"workout_ids":["a","b","a"]}},"faithfulness":{"status":"verified","checkedNumbers":3}}"#)
        #expect(checked.pill?.text == "数字已核对 · 依据 2 次训练")
        let advice = try answer(#"{"faithfulness":{"status":"verified","suggestedNumbers":["80"]}}"#)
        #expect(advice.pill?.text == "数字是教练的建议")
        let flagged = try answer(#"{"faithfulness":{"status":"flagged","unverifiedClaims":["92.5","3"]}}"#)
        #expect(flagged.pill?.text == "有 2 处数字待核")
        let chat = try answer(#"{"faithfulness":{"status":"verified","checkedNumbers":0}}"#)
        #expect(chat.pill == nil)
        let medical = try answer(#"{"safety":{"boundary":"medical_boundary"},"faithfulness":{"status":"verified","checkedNumbers":3}}"#)
        #expect(medical.isMedical && medical.pill == nil)
    }
}

struct CoachSessionTests {
    private let now = Date(dayKey: "2026-12-24")!.addingTimeInterval(20 * 3600)

    private func session(_ id: String, daysAgo: Int, title: String? = "问题") -> CoachSession {
        CoachSession(id: id, title: title, preview: "", lastMessageAt: now.addingDays(-daysAgo))
    }

    @Test func recentOnesAreGroupedFinerThanOldOnes() {
        let sections = CoachSession.sections(
            [("a", 0), ("b", 1), ("c", 7), ("d", 8), ("e", 30), ("f", 400)].map { session($0.0, daysAgo: $0.1) }, now: now
        )
        #expect(sections.map(\.id) == ["今天", "最近 7 天", "12月", "11月", "2025年11月"])
        #expect(sections.map { $0.sessions.map(\.id) } == [["a"], ["b", "c"], ["d"], ["e"], ["f"]])
    }

    @Test func rowsSayWhenAndWhat() {
        #expect(session("a", daysAgo: 0).timeLabel(now: now) == "20:00")
        #expect(session("a", daysAgo: 1).timeLabel(now: now) == "昨天")
        #expect(session("a", daysAgo: 0, title: "第一行\n第二行").shownTitle == "第一行 第二行")
        #expect(session("a", daysAgo: 0, title: nil).shownTitle == "没有标题的对话")
    }

    @Test func anUnknownOldAnswerStillShowsItsText() throws {
        let json = #"{"messages":[{"role":"assistant","text":"旧回答","structured_output":{"answer":"一段文字"}},{"role":"user","text":"问"}]}"#
        let history = try APIClient.decoder.decode(CoachHistory.self, from: Data(json.utf8))
        #expect(history.messages.map(\.text) == ["旧回答", "问"])
        #expect(history.messages[0].structuredOutput == nil)
    }
}
