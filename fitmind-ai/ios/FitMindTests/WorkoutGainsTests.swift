import Foundation
import Testing
@testable import FitMind

struct WorkoutGainsTests {
    private func exercise(_ sets: [(Double, Int)], previous: [(Double, Int)], id: String = "a") -> DraftExercise {
        DraftExercise(
            id: id, name: "卧推", allowsBlankWeight: false,
            sets: sets.map { DraftSet(weightKg: $0.0, reps: $0.1, isCompleted: true) },
            previous: previous.map { PreviousSet(weightKg: $0.0, reps: $0.1, isWarmup: false) }
        )
    }

    private func draft(_ exercises: [DraftExercise]) -> SessionDraft {
        var draft = SessionDraft(startedAt: .now)
        draft.exercises = exercises
        return draft
    }

    @Test func comparesOnlyExercisesDoneBothTimes() {
        let bench = exercise([(60, 10)], previous: [(50, 10)])
        #expect(draft([bench]).comparison == "比上次多 100 kg")
        #expect(draft([bench, exercise([(100, 10)], previous: [], id: "b")]).comparison == "同样的动作，比上次多 100 kg")
        #expect(draft([exercise([(50, 8)], previous: [(50, 10)])]).comparison == "比上次少 100 kg")
        #expect(draft([exercise([(50, 8)], previous: [])]).comparison == nil)
    }

    @Test func setsLeftOpenDoNotCount() {
        var open = exercise([(60, 10), (60, 10)], previous: [(60, 10)])
        open.sets[1].isCompleted = false
        #expect(draft([open]).comparison == "和上次一样多")
    }

    @Test func gainNamesWeightFirstThenReps() {
        #expect(exercise([(60, 6)], previous: [(57.5, 10)]).gain == "比上次重 2.5 kg")
        #expect(exercise([(60, 12)], previous: [(60, 10)]).gain == "比上次多 2 次")
        #expect(exercise([(55, 12)], previous: [(60, 10)]).gain == nil)
    }

    private func sessions(_ values: [(String, Double, Double)]) throws -> [ExerciseProgressResponse.Session] {
        // 走真正的解码，字段名对不上时在这里就会发现。
        let rows = values.map {
            #"{"workout_id":"\#($0.0)","performed_at":"2026-12-01T10:00:00.000Z","max_weight_kg":\#($0.1),"max_reps":8,"estimated_1rm_kg":\#($0.2)}"#
        }
        return try APIClient.decoder.decode([ExerciseProgressResponse.Session].self, from: Data("[\(rows.joined(separator: ","))]".utf8))
    }

    @Test func aRecordBeatsEveryEarlierWorkout() throws {
        let bench = exercise([(60, 10), (62.5, 5)], previous: [(57.5, 10)])
        func record(_ values: [(String, Double, Double)]) throws -> NewRecord? {
            NewRecord(exercise: bench, sessions: try sessions(values), workoutID: "now")
        }
        #expect(try record([("old", 57.5, 76.7), ("now", 62.5, 80)])?.load == "60 kg × 10")
        // 重量没破，估算 1RM 破了。
        #expect(try record([("old", 65, 76), ("now", 62.5, 80)]) != nil)
        #expect(try record([("old", 65, 90), ("now", 62.5, 80)]) == nil)
        #expect(try record([("old", 62.5, 80), ("now", 62.5, 80)]) == nil)
        // 第一次练不算纪录。
        #expect(try record([("now", 62.5, 80)]) == nil)
    }

    @Test func clearingAColorSendsNull() throws {
        #expect(String(decoding: try APIClient.encoder.encode(WorkoutColorPatch(color: nil)), as: UTF8.self) == #"{"color":null}"#)
        #expect(String(decoding: try APIClient.encoder.encode(WorkoutColorPatch(color: .purple)), as: UTF8.self) == #"{"color":"purple"}"#)
    }
}
