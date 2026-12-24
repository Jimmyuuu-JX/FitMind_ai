import Foundation
import Testing
@testable import FitMind

private let now = Date(dayKey: "2026-12-24")!

private func past(_ daysAgo: Int, _ sets: [(Double, Int)], rpe: Double? = 8, warmup: Bool = false) -> PastSession {
    PastSession(
        date: now.addingDays(-daysAgo),
        sets: (warmup ? [PreviousSet(weightKg: 40, reps: 8, isWarmup: true, rpe: nil)] : [])
            + sets.map { PreviousSet(weightKg: $0.0, reps: $0.1, isWarmup: false, rpe: rpe) }
    )
}

struct OpeningLoadTests {
    private func open(_ history: [PastSession], step: Double = 2.5) -> LoadRule.Plan {
        LoadRule.opening(history: history, step: step, now: now)
    }

    @Test func oneGoodSessionIsNotEnoughToAddWeight() {
        let plan = open([past(3, [(80, 8), (80, 8)])])
        #expect(plan.sets.map(\.weightKg) == [80, 80])
        #expect(plan.note == nil)
    }

    @Test func twoFullSessionsAddOneStepAndLeaveTheWarmupAlone() {
        let session = past(3, [(80, 8), (80, 8)], warmup: true)
        let plan = open([session, past(7, [(80, 8), (80, 8)])])
        #expect(plan.sets.map(\.weightKg) == [40, 82.5, 82.5])
        #expect(plan.note == "连着两次做满，加 2.5 kg")
    }

    @Test func sayingEasyAddsRightAway() {
        #expect(open([past(3, [(80, 8), (80, 8)], rpe: 6)]).note == "上次很轻松，加 2.5 kg")
    }

    @Test func hardOrFadingSessionsHold() {
        #expect(open([past(3, [(80, 8), (80, 8)], rpe: 9), past(7, [(80, 8), (80, 8)])]).note == nil)
        #expect(open([past(3, [(80, 8), (80, 6)]), past(7, [(80, 8), (80, 6)])]).note == nil)
        #expect(open([past(3, [(80, 8)]), past(7, [(77.5, 8)])]).note == nil)
    }

    @Test func smallWeightsAndBodyweightGainARepInstead() {
        let light = open([past(3, [(8, 12)], rpe: 6)])
        #expect(light.sets.first?.weightKg == 8 && light.sets.first?.reps == 13)
        #expect(light.note == "上次很轻松，每组多做 1 次")
        #expect(open([past(3, [(0, 20)], rpe: 6)]).note == nil)
    }

    @Test func aLongBreakStartsLighter() {
        let plan = open([past(30, [(100, 5), (100, 5)], rpe: 6)])
        #expect(plan.sets.map(\.weightKg) == [90, 90])
        #expect(plan.note == "4 周没练，先轻一成")
        #expect(open([past(30, [(1, 5)])]).sets.first?.weightKg == 1)
    }
}

struct RatingTests {
    private func draft(step: Double = 2.5) -> SessionDraft {
        var draft = SessionDraft(startedAt: now)
        draft.exercises = [
            DraftExercise(
                id: "a", name: "卧推", allowsBlankWeight: false,
                sets: (0..<3).map { _ in DraftSet(weightKg: 80, reps: 8, goalReps: 8) }, step: step, note: "连着两次做满"
            ),
            DraftExercise(id: "b", name: "划船", allowsBlankWeight: false, sets: [DraftSet(weightKg: 60, reps: 10)]),
        ]
        return draft
    }

    @Test func easyRaisesTheRestAndCanBeTakenBack() {
        var draft = draft()
        let first = draft.exercises[0].sets[0].id
        draft.complete(first, now: now)
        draft.rate(first, as: .easy)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [80, 82.5, 82.5])
        #expect(draft.exercises[0].adjustment?.note == "刚才轻松，加 2.5 kg")
        draft.rate(first, as: .easy)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [80, 82.5, 82.5])
        draft.rate(first, as: .normal)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [80, 80, 80])
        #expect(draft.exercises[1].sets[0].weightKg == 60)
    }

    @Test func easyTwiceBuildsOnTheNewWeight() {
        var draft = draft()
        for index in 0..<2 {
            let id = draft.exercises[0].sets[index].id
            draft.complete(id, now: now)
            draft.rate(id, as: .easy)
        }
        #expect(draft.exercises[0].sets.map(\.weightKg) == [80, 82.5, 85])
    }

    @Test func hardButFullOnlyRestsLonger() {
        var draft = draft()
        let first = draft.exercises[0].sets[0].id
        draft.complete(first, now: now)
        draft.rate(first, as: .hard)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [80, 80, 80])
        #expect(draft.rest?.remaining(at: now) == 120)
        draft.rate(first, as: .hard)
        #expect(draft.rest?.remaining(at: now) == 120)
        draft.rate(first, as: .normal)
        #expect(draft.rest?.remaining(at: now) == 90)
    }

    @Test func hardAndShortDropsOneStep() {
        var draft = draft()
        let first = draft.exercises[0].sets[0].id
        draft.setValue(6, for: .reps, of: first)
        draft.complete(first, now: now)
        draft.rate(first, as: .hard)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [80, 77.5, 77.5])
        #expect(draft.exercises[0].sets.map(\.reps) == [6, 8, 8])
        #expect(draft.exercises[0].adjustment?.note == "刚才没做满，减 2.5 kg")
    }

    @Test func aPlannedJumpIsNotStacked() {
        var draft = draft()
        draft.setValue(85, for: .weight, of: draft.exercises[0].sets[1].id)
        let first = draft.exercises[0].sets[0].id
        draft.complete(first, now: now)
        draft.rate(first, as: .easy)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [80, 85, 85])
        #expect(draft.exercises[0].adjustment?.note == "后面本来就会加重")
    }

    @Test func correctingRepsAfterwardsKeepsThePlanAndRecalculates() {
        var draft = draft()
        let first = draft.exercises[0].sets[0].id
        draft.complete(first, now: now)
        draft.setValue(6, for: .reps, of: first)
        #expect(draft.exercises[0].sets.map(\.reps) == [6, 8, 8])
        draft.setValue(8, for: .reps, of: first)
        draft.rate(first, as: .hard)
        draft.setValue(6, for: .reps, of: first)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [80, 77.5, 77.5])
        draft.setValue(8, for: .reps, of: first)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [80, 80, 80])
    }

    @Test func warmupsRestLessAndTakeNoNumber() {
        var draft = draft()
        draft.exercises[0].sets[0].isWarmup = true
        #expect(draft.current?.position == "热身")
        draft.complete(draft.exercises[0].sets[0].id, now: now)
        #expect(draft.rest?.remaining(at: now) == 60)
        #expect(draft.ratable == nil)
        #expect(draft.current?.position == "第 1 组，共 2 组")
    }

    @Test func aHandTypedNumberWins() {
        var draft = draft()
        let first = draft.exercises[0].sets[0].id
        draft.complete(first, now: now)
        draft.rate(first, as: .easy)
        draft.setValue(70, for: .weight, of: draft.exercises[0].sets[1].id)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [80, 70, 70])
        #expect(draft.exercises[0].adjustment == nil && draft.exercises[0].note == nil)
    }

    @Test func postponingMovesOnAndComesBack() {
        var draft = draft()
        draft.postpone("a")
        #expect(draft.exercises.map(\.id) == ["b", "a"])
        #expect(draft.current?.exerciseID == "b")
        draft.complete(draft.exercises[0].sets[0].id, now: now)
        #expect(draft.current?.exerciseID == "a")
    }
}

struct TrimTests {
    @Test func trimsFromTheEndAndKeepsTheFirstExercise() {
        let exercises = ["a", "b", "c"].map { id in
            DraftExercise(id: id, name: id, allowsBlankWeight: false, sets: (0..<4).map { _ in DraftSet(weightKg: 50, reps: 8) })
        }
        #expect(exercises.estimatedMinutes == 29)
        #expect(exercises.trimmed(toMinutes: 60) == exercises)
        #expect(exercises.trimmed(toMinutes: 25).map(\.sets.count) == [4, 4, 2])
        #expect(exercises.trimmed(toMinutes: 12).map(\.id) == ["a", "b"])
        #expect(exercises.trimmed(toMinutes: 1).map(\.id) == ["a"])
    }
}

struct SpokenSetTests {
    @Test(arguments: [
        ("八十公斤八个", 80.0, 8), ("80公斤8个", 80, 8), ("一百零五公斤做了五次", 105, 5), ("六十二点五公斤十二个", 62.5, 12),
        ("62公斤半，10下", 62.5, 10), ("80乘8", 80, 8), ("100kg x 5", 100, 5), ("一百二十斤十个", 60, 10), ("两百公斤三个", 200, 3),
    ])
    func hearsWeightAndReps(_ text: String, _ weight: Double, _ reps: Int) {
        let spoken = SpokenSet(text)
        #expect(spoken?.weightKg == weight)
        #expect(spoken?.reps == reps)
        #expect(spoken?.isDone == true)
    }

    @Test func hearsTheRest() {
        #expect(SpokenSet("做完了，有点吃力")?.effort == .hard)
        #expect(SpokenSet("做完了，有点吃力")?.isDone == true)
        #expect(SpokenSet("很轻松")?.isDone == false)
        #expect(SpokenSet("再加五公斤")?.weightDelta == 5)
        #expect(SpokenSet("减十斤")?.weightDelta == -5)
        #expect(SpokenSet("十二个")?.reps == 12)
        #expect(SpokenSet("不歇了")?.skipsRest == true)
        #expect(SpokenSet("今天天气不错") == nil)
        #expect(SpokenSet("八百公斤八个") == nil)
    }
}
