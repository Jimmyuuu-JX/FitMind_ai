import Foundation
import Testing
@testable import FitMind

struct SessionDraftTests {
    private func draft(_ sets: [DraftSet], blankWeight: Bool = false, previous: [PreviousSet] = []) -> SessionDraft {
        var draft = SessionDraft(startedAt: Date(timeIntervalSince1970: 1_800_000_000.1239))
        draft.exercises = [DraftExercise(id: "a", name: "深蹲", allowsBlankWeight: blankWeight, sets: sets, previous: previous)]
        return draft
    }

    @Test func startTimeSurvivesBeingWrittenAsText() throws {
        let startedAt = draft([]).startedAt
        #expect(try Date(startedAt.formatted(APIClient.iso8601), strategy: APIClient.iso8601) == startedAt)
    }

    @Test func laterOpenSetsOfTheSameKindFollowANewValue() {
        var draft = draft([
            DraftSet(weightKg: 40, reps: 8, isWarmup: true), DraftSet(weightKg: 100, reps: 5),
            DraftSet(weightKg: 100, reps: 5, isCompleted: true), DraftSet(weightKg: 100, reps: 5),
            DraftSet(weightKg: 40, reps: 8, isWarmup: true),
        ])
        draft.setValue(105, for: .weight, of: draft.exercises[0].sets[1].id)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [40, 105, 100, 105, 40])
    }

    @Test func clearingAValueUnticksTheSetAndDoesNotSpread() {
        var draft = draft([DraftSet(weightKg: 100, reps: 5, isCompleted: true), DraftSet(weightKg: 100, reps: 5)])
        draft.setValue(nil, for: .weight, of: draft.exercises[0].sets[0].id)
        #expect(draft.exercises[0].sets[0].isCompleted == false)
        #expect(draft.exercises[0].sets[1].weightKg == 100)
    }

    @Test func requestHoldsOnlyTickedSetsNumberedPerExercise() throws {
        var draft = draft([
            DraftSet(weightKg: 100, reps: 5, isCompleted: true), DraftSet(weightKg: 100, reps: 5),
            DraftSet(weightKg: 90, reps: 8, effort: .hard, isCompleted: true),
        ])
        draft.exercises.append(DraftExercise(
            id: "b", name: "俯卧撑", allowsBlankWeight: true, sets: [DraftSet(reps: 12, isCompleted: true)]
        ))
        draft.color = "purple"
        let request = try #require(draft.makeRequest(endedAt: draft.startedAt.addingTimeInterval(3000)))
        #expect(request.color == "purple")
        #expect(request.sets.map(\.setIndex) == [1, 2, 1])
        #expect(request.sets.map(\.weightKg) == [100, 90, 0])
        #expect(request.sets.map(\.rpe) == [8, 9, 8])
        #expect(request.durationMinutes == 50)
    }

    @Test func nothingTickedMeansNothingToSave() {
        #expect(draft([DraftSet(weightKg: 100, reps: 5)]).makeRequest(endedAt: .now) == nil)
    }

    @Test func removedSetReturnsToItsPlace() throws {
        var draft = draft([1, 2, 3].map { DraftSet(weightKg: $0, reps: 5) })
        let result = draft.removeSet(draft.exercises[0].sets[1].id)
        let removed = try #require(result)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [1, 3])
        draft.restore(removed)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [1, 2, 3])
    }

    @Test func previousSetsPairWarmupsWithWarmups() {
        let draft = draft(
            [DraftSet(isWarmup: true), DraftSet(), DraftSet(), DraftSet()],
            previous: [
                PreviousSet(weightKg: 60, reps: 8, isWarmup: true), PreviousSet(weightKg: 100, reps: 5, isWarmup: false),
                PreviousSet(weightKg: 105, reps: 3, isWarmup: false),
            ]
        )
        let exercise = draft.exercises[0]
        #expect((0..<4).map { exercise.previousSet(at: $0)?.weightKg } == [60, 100, 105, nil])
        #expect(exercise.previousSummary == "100 kg × 5 · 105 kg × 3")
    }

    @Test func nextSetSkipsTickedOnesAndMovesToTheNextExercise() {
        var draft = draft([DraftSet(weightKg: 1, reps: 1, isCompleted: true), DraftSet(weightKg: 1, reps: 1, isCompleted: true)])
        draft.exercises.append(DraftExercise(id: "b", name: "腿举", allowsBlankWeight: false, sets: [DraftSet(weightKg: 160, reps: 10)]))
        #expect(draft.current?.summary == "腿举 第 1 组 · 160 kg × 10")
        draft.complete(draft.exercises[1].sets[0].id, now: draft.startedAt)
        #expect(draft.current == nil && draft.rest == nil)
    }

    @Test func finishedRestStaysFinished() {
        let start = Date(timeIntervalSince1970: 0)
        let rest = RestState(startedAt: start, endsAt: start.addingTimeInterval(90), sourceSetID: UUID())
        #expect(rest.adjusted(by: 15, now: start).remaining(at: start) == 105)
        #expect(rest.adjusted(by: -200, now: start).remaining(at: start) == 0)
        let late = start.addingTimeInterval(91)
        #expect(rest.adjusted(by: 15, now: late) == rest)
    }

    @Test func draftSurvivesARoundTripToDisk() {
        let directory = URL.temporaryDirectory.appending(path: UUID().uuidString)
        let file = DraftFile(userID: "u", directory: directory)
        let original = draft([DraftSet(weightKg: 62.5, reps: 5, isCompleted: true)])
        file.write(original)
        #expect(file.read() == original)
        #expect(DraftFile(userID: "other", directory: directory).read() == nil)
        file.write(nil)
        #expect(file.read() == nil)
    }

    @Test func aForgottenWorkoutEndsAtItsLastSet() {
        var draft = draft([DraftSet(weightKg: 100, reps: 5), DraftSet(weightKg: 100, reps: 5)])
        let last = draft.startedAt.addingTimeInterval(1800)
        #expect(draft.idleSince(last) == nil)
        draft.complete(draft.exercises[0].sets[0].id, now: draft.startedAt.addingTimeInterval(600))
        draft.complete(draft.exercises[0].sets[1].id, now: last)
        #expect(draft.idleSince(last.addingTimeInterval(20 * 60)) == nil)
        #expect(draft.idleSince(last.addingTimeInterval(17 * 3600)) == last)
        // 最后一组取消打勾，就退到前一组。
        draft.updateSet(draft.exercises[0].sets[1].id) { $0.isCompleted = false }
        #expect(draft.idleSince(last.addingTimeInterval(17 * 3600)) == draft.startedAt.addingTimeInterval(600))
    }

    /// 更新 app 之前存下的训练没有这个时间，照样能读回来。
    @Test func draftsFromBeforeCompletionTimesStillOpen() throws {
        let text = #"{"startedAt":0,"exercises":[{"id":"a","name":"深蹲","allowsBlankWeight":false,"previous":[],"sets":[{"id":"6B29FC40-CA47-1067-B31D-00DD010662DA","weightKg":100,"reps":5,"isWarmup":false,"effort":"normal","isCompleted":true}]}],"note":"","isTouched":true,"saveMayHaveLanded":false}"#
        let draft = try JSONDecoder().decode(SessionDraft.self, from: Data(text.utf8))
        #expect(draft.completedSets == 1)
        #expect(draft.idleSince(.now) == nil)
    }
}
