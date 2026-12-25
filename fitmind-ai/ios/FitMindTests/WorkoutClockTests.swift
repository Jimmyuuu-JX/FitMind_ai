import Foundation
import Testing
@testable import FitMind

struct WorkoutClockTests {
    private let start = Date(timeIntervalSince1970: 1_800_000_000)
    private func at(_ minutes: Double) -> Date { start.addingTimeInterval(minutes * 60) }

    private func draft(sets: Int = 3) -> SessionDraft {
        var draft = SessionDraft(startedAt: start)
        draft.exercises = [DraftExercise(
            id: "a", name: "深蹲", allowsBlankWeight: false,
            sets: (0..<sets).map { _ in DraftSet(weightKg: 100, reps: 5) }
        )]
        return draft
    }

    @Test func pausedTimeIsNotCounted() {
        var draft = draft()
        draft.pause(now: at(10))
        #expect(draft.elapsed(at: at(25)) == 600)
        draft.unpause(now: at(30))
        #expect(draft.elapsed(at: at(35)) == 900)
        #expect(draft.pausedSeconds == 1200)
        draft.pause(now: at(40))
        draft.pause(now: at(41))
        #expect(draft.pauses?.count == 2)
        #expect(draft.elapsed(at: at(90)) == 1200)
    }

    @Test func restStandsStillWhilePaused() {
        var draft = draft()
        draft.complete(draft.exercises[0].sets[0].id, now: at(5))
        let left = draft.rest!.remaining(at: at(5.5))
        draft.pause(now: at(5.5))
        draft.unpause(now: at(20))
        #expect(draft.rest!.remaining(at: at(20)) == left)
    }

    @Test func finishingASetResumes() {
        var draft = draft()
        draft.pause(now: at(5))
        draft.complete(draft.exercises[0].sets[0].id, now: at(15))
        #expect(!draft.isPaused)
        #expect(draft.elapsed(at: at(16)) == 360)
        #expect(draft.rest?.startedAt == at(15))
    }

    @Test func savedDurationLeavesPausesOut() throws {
        var draft = draft()
        draft.complete(draft.exercises[0].sets[0].id, now: at(5))
        draft.pause(now: at(10))
        draft.unpause(now: at(50))
        let request = try #require(draft.makeRequest(endedAt: draft.endedAt(at(60))))
        #expect(request.durationMinutes == 20)
        #expect(request.endedAt == at(60))
        // 停了四十分钟不等于忘了点完成。
        #expect(draft.idleSince(at(60)) == nil)
    }

    @Test func finishingWhilePausedEndsWhereItStopped() {
        var draft = draft()
        draft.complete(draft.exercises[0].sets[0].id, now: at(5))
        draft.pause(now: at(10))
        #expect(draft.endedAt(at(300)) == at(10))
    }

    @Test func movingTheStartChangesTheElapsedTime() {
        var draft = draft()
        draft.pause(now: at(10))
        draft.unpause(now: at(15))
        draft.moveStart(to: at(-20))
        #expect(draft.elapsed(at: at(20)) == 35 * 60)
        #expect(draft.formerStarts == nil)
        // 开始时间拨到停的那段中间，只扣后半段。
        draft.moveStart(to: at(12))
        #expect(draft.elapsed(at: at(20)) == 5 * 60)
    }

    /// 存过但没收到结果，再改开始时间：旧的那份要能找回来删掉。
    @Test func movingTheStartRemembersWhereACopyMayBe() {
        var draft = draft()
        draft.saveMayHaveLanded = true
        draft.moveStart(to: at(-20))
        draft.moveStart(to: at(-20))
        #expect(draft.formerStarts == [start])
    }

    @Test func restartingKeepsTheSets() {
        var draft = draft()
        draft.complete(draft.exercises[0].sets[0].id, now: at(5))
        draft.pause(now: at(10))
        draft.restartClock(now: at(40))
        #expect(draft.completedSets == 1)
        #expect(draft.elapsed(at: at(41)) == 60)
        // 之前做的那组不会让这次一上来就算「忘了点完成」。
        #expect(draft.endedAt(at(75)) == at(75))
    }

    @Test func lockScreenCanResume() {
        var draft = draft()
        draft.pause(now: at(5))
        draft.apply(.resume, now: at(9))
        #expect(!draft.isPaused && draft.completedSets == 0)
    }

    @Test(arguments: [(29.9, "0:29"), (600, "10:00"), (3723, "1:02:03")] as [(TimeInterval, String)])
    func stoppedClockReadsLikeTheRunningOne(_ seconds: TimeInterval, _ text: String) {
        #expect(seconds.clockText == text)
    }
}
