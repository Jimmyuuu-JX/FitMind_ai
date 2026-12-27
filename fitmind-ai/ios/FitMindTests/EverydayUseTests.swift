import Foundation
import Testing
@testable import FitMind

private let now = Date(timeIntervalSince1970: 1_800_000_000)

private func exercise(_ id: String, _ sets: [DraftSet], blankWeight: Bool = false) -> DraftExercise {
    DraftExercise(id: id, name: id, allowsBlankWeight: blankWeight, sets: sets, step: 2.5)
}

private func library(_ nameZh: String, _ equipment: String, muscle: String = "chest", code: String = "x") -> Exercise {
    Exercise(
        id: nameZh, code: code, nameEn: "", nameZh: nameZh, equipment: equipment,
        muscles: [.init(code: muscle, isPrimary: true)]
    )
}

/// 主画面的大按钮、撤回和再来一组。
@MainActor
struct MainButtonTests {
    private func store(_ exercises: [DraftExercise]) -> SessionStore {
        let api = APIClient(baseURL: URL(string: "http://localhost:9")!, session: .shared)
        let store = SessionStore(
            file: DraftFile(userID: UUID().uuidString, directory: .temporaryDirectory), library: WorkoutLibrary(api: api) {},
            saver: WorkoutSaver(api: api), alerts: nil, onUnauthorized: {}
        )
        store.start(exercises)
        return store
    }

    @Test func aSecondTapRightAfterFinishingASetIsIgnored() {
        let store = store([exercise("a", [DraftSet(weightKg: 100, reps: 5), DraftSet(weightKg: 100, reps: 5)])])
        store.pressMain()
        store.pressMain()
        #expect(store.draft?.completedSets == 1)
        #expect(store.draft?.rest != nil)
        // 过一会儿再点，就是不歇了；紧跟着的一下也不会把下一组记成做完。
        store.pressMain(now: .now + 2)
        #expect(store.draft?.rest == nil)
        store.pressMain()
        #expect(store.draft?.completedSets == 1)
        store.pressMain(now: .now + 2)
        #expect(store.draft?.completedSets == 2)
    }

    @Test func aSecondTapOnTheLastSetDoesNotSave() {
        let store = store([exercise("a", [DraftSet(weightKg: 100, reps: 5)])])
        store.pressMain(now: .now + 5)
        #expect(store.mainAction == .finish)
        store.pressMain()
        #expect(store.saveState == .idle && store.draft != nil)
    }

    @Test func takingBackTheWarmupMakesItNextAgain() {
        let store = store([exercise("a", [DraftSet(weightKg: 40, reps: 8, isWarmup: true), DraftSet(weightKg: 100, reps: 5)])])
        store.completeCurrent()
        #expect(store.draft?.ratable == nil && store.draft?.justDone != nil)
        store.takeBack()
        #expect(store.draft?.current?.label == "热身")
        #expect(store.draft?.rest == nil && store.draft?.completedSets == 0)
        // 撤回在别的位置，不用防连点：马上能再点做完。
        store.pressMain()
        #expect(store.draft?.completedSets == 1)
    }
}

struct TakeBackTests {
    @Test func takingBackPutsLaterSetsBackToo() {
        var draft = SessionDraft(startedAt: now)
        draft.exercises = [exercise("a", [DraftSet(weightKg: 100, reps: 5), DraftSet(weightKg: 100, reps: 5)])]
        let first = draft.exercises[0].sets[0].id
        draft.complete(first, now: now)
        draft.rate(first, as: .easy)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [100, 102.5])
        draft.uncomplete(first)
        #expect(draft.exercises[0].sets.map(\.weightKg) == [100, 100])
        #expect(draft.exercises[0].sets[0].effort == .normal && draft.exercises[0].sets[0].isRated == nil)
        #expect(draft.exercises[0].adjustment == nil && draft.current?.setID == first)
    }

    @Test func theLastSetCanStillBeRated() {
        var draft = SessionDraft(startedAt: now)
        draft.exercises = [exercise("a", [DraftSet(weightKg: 100, reps: 5)])]
        draft.complete(draft.exercises[0].sets[0].id, now: now)
        #expect(draft.rest == nil && draft.ratable?.id == draft.exercises[0].sets[0].id)
    }

    @Test func oneMoreSetGoesToTheExerciseJustFinished() {
        var draft = SessionDraft(startedAt: now)
        draft.exercises = [exercise("a", [DraftSet(weightKg: 100, reps: 5)]), exercise("b", [DraftSet(weightKg: 60, reps: 10)])]
        draft.complete(draft.exercises[0].sets[0].id, now: now)
        #expect(draft.current?.exerciseID == "b")
        #expect(draft.extraSetExercise?.id == "a")
        draft.addExtraSet(to: "a")
        #expect(draft.current?.exerciseID == "a" && draft.current?.position == "第 2 组，共 2 组")
        #expect(draft.exercises[0].sets[1].completedAt == nil && draft.rest != nil)
        // 只做了一半的动作，加给正在练的。
        #expect(draft.extraSetExercise?.id == "a")
    }

    @Test func editingAnEarlierSetShowsThatSet() {
        var draft = SessionDraft(startedAt: now)
        draft.exercises = [exercise("a", [DraftSet(weightKg: 100, reps: 5), DraftSet(weightKg: 105, reps: 3)])]
        let first = draft.exercises[0].sets[0].id
        draft.complete(first, now: now)
        #expect(draft.shown(editing: first)?.set.weightKg == 100)
        #expect(draft.shown(editing: nil)?.set.weightKg == 105)
    }
}

struct PlanTests {
    private func reps(_ sets: [(Double, Int)]) -> [Int] {
        LoadRule.refilled(sets.map { PreviousSet(weightKg: $0.0, reps: $0.1, isWarmup: false) }).map(\.reps)
    }

    @Test func aShortSetGoesBackToItsGoal() {
        #expect(reps([(100, 5), (100, 3)]) == [5, 5])
        #expect(reps([(80, 10), (80, 9), (80, 7)]) == [10, 10, 10])
        #expect(reps([(102.5, 4), (102.5, 5), (102.5, 5)]) == [5, 5, 5])
        #expect(reps([(80, 12), (80, 10), (80, 10)]) == [12, 12, 12])
    }

    @Test func plannedChangesInRepsAreLeftAlone() {
        #expect(reps([(160, 10), (170, 8), (160, 10)]) == [10, 8, 10])
        #expect(reps([(60, 20), (60, 8)]) == [20, 8])
        #expect(reps([(60, 8), (60, 10), (60, 12)]) == [8, 10, 12])
    }

    @Test func theNextPlanAsksForTheFullReps() {
        let last = PastSession(date: now - 3 * 86400, sets: [
            PreviousSet(weightKg: 40, reps: 8, isWarmup: true), PreviousSet(weightKg: 100, reps: 5, isWarmup: false),
            PreviousSet(weightKg: 100, reps: 3, isWarmup: false),
        ])
        let plan = LoadRule.opening(history: [last], step: 2.5, now: now)
        #expect(plan.sets.map(\.reps) == [8, 5, 5])
        #expect(plan.sets.map(\.weightKg) == [40, 100, 100])
    }

    @Test func aShortFirstSetIsNotAFullSession() {
        let short = [4, 5, 5].map { PreviousSet(weightKg: 102.5, reps: $0, isWarmup: false, rpe: 8) }
        let history = [3, 9].map { PastSession(date: now - Double($0) * 86400, sets: short) }
        let plan = LoadRule.opening(history: history, step: 2.5, now: now)
        #expect(plan.sets.map(\.weightKg) == [102.5, 102.5, 102.5] && plan.sets.map(\.reps) == [5, 5, 5])
        #expect(plan.note == nil)
    }

    @Test func aFirstTimeExerciseStartsAtTenReps() {
        let new = DraftExercise(library("哑铃卧推", "dumbbell"))
        #expect(new.sets.map(\.reps) == [10, 10, 10])
        #expect(new.sets.allSatisfy { $0.weightKg == nil && !new.isValid($0) })
        #expect(new.plannedSummary == "3 组 × 10，重量边练边定")
    }
}

struct SearchTests {
    @Test(arguments: [
        ("哑铃推胸", "哑铃卧推", "dumbbell"), ("推胸", "杠铃卧推", "barbell"), ("哑铃上斜卧推", "上斜哑铃卧推", "dumbbell"),
        ("倒蹬", "腿举", "machine"), ("飞鸟", "蝴蝶机夹胸", "machine"), ("飞鸟", "俯身哑铃飞鸟", "dumbbell"),
        ("肩推", "器械推肩", "machine"), ("肩推", "史密斯机推举", "machine"), ("龙门架夹胸", "绳索夹胸", "cable"),
        ("臀桥", "杠铃臀推", "barbell"), ("RDL", "杠铃罗马尼亚硬拉", "barbell"), ("哑铃 卧", "哑铃卧推", "dumbbell"),
        ("卧推", "杠铃卧推", "barbell"), ("平板支撑", "平板支撑", "bodyweight"), ("引体", "引体向上", "bodyweight"),
    ])
    func findsItByTheNameThePersonUses(query: String, name: String, equipment: String) {
        #expect(library(name, equipment).matches(query))
    }

    @Test func doesNotFindUnrelatedOnes() {
        #expect(!library("杠铃卧推", "barbell").matches("哑铃推胸"))
        #expect(!library("腿举", "machine", muscle: "quads").matches("推胸"))
        #expect(!library("俯身哑铃飞鸟", "dumbbell", muscle: "rear_delts").matches("夹胸"))
    }
}

struct WorkoutNameTests {
    private func workout(name: String?, notes: String?, muscles: [String] = ["quads"]) -> WorkoutSummary {
        WorkoutSummary(id: "w", performedAt: now, name: name, notes: notes, setsCount: 1, muscleGroups: muscles)
    }

    @Test func oldNamesKeptInTheNoteStillShow() {
        #expect(workout(name: nil, notes: "胸肩训练 1").title == "胸肩训练 1")
        #expect(workout(name: "", notes: "背有点酸").title == "腿")
        #expect(workout(name: "腿日", notes: "背有点酸").title == "腿日")
    }

    @Test func aNewSessionSendsItsNoteAsANote() throws {
        var draft = SessionDraft(startedAt: now)
        draft.exercises = [exercise("a", [DraftSet(weightKg: 100, reps: 5, isCompleted: true)])]
        draft.note = "膝盖有点紧"
        let request = try #require(draft.makeRequest(endedAt: now + 600))
        #expect(request.name == "" && request.notes == "膝盖有点紧")
    }

    @Test func namesFitWhatTheServerAccepts() {
        #expect(WorkoutName.trimmed(String(repeating: "💪", count: 50)).utf16.count == 60)
        #expect(WorkoutName.carried(from: workout(name: nil, notes: "第一行\n第二行")) == "")
    }

    @Test func editingAnOldOneMovesTheNameOutOfTheNote() {
        let set = WorkoutSet(id: "s", exerciseId: "a", setIndex: 1, reps: 5, weightKg: 100, isWarmup: false)
        let old = WorkoutDetail(id: "w", performedAt: now, notes: "腿日", sets: [set])
        var edit = WorkoutEdit(old, order: ["a"], exercises: [:])
        #expect(edit.name == "腿日" && edit.note == "" && edit.writes(from: old).isEmpty)
        edit.note = "膝盖有点紧"
        #expect(edit.writes(from: old) == [.workout(WorkoutPatch(name: "腿日", notes: "膝盖有点紧"))])
    }
}
