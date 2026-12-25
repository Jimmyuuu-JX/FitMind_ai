import Foundation
import Testing
@testable import FitMind

/// 左右分开记，和用磅看、用磅填。
struct SidesAndUnitsTests {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func draft(_ sets: [DraftSet], step: Double = 2.5, unit: LoadUnit = .kg, isSplit: Bool = false) -> SessionDraft {
        var draft = SessionDraft(startedAt: now)
        draft.exercises = [
            DraftExercise(id: "a", name: "划船", allowsBlankWeight: false, sets: sets, step: step, unit: unit, isSplit: isSplit),
        ]
        return draft
    }

    // MARK: - 单位

    @Test func everyDialStopComesBackAsTheSameNumberAfterBeingStored() {
        for unit in LoadUnit.allCases {
            for value in stride(from: 0, through: unit.limit, by: 0.5) {
                let stored = unit.kilograms(value)
                #expect(stored == (stored * 100).rounded() / 100)
                #expect(unit.value(stored) == value)
            }
        }
        #expect(LoadUnit.lbs.text(45.36) == "100 lbs")
        #expect(LoadUnit.lbs.kilograms(100) == 45.36)
    }

    @Test func addingInPoundsDoesNotDrift() {
        var weight = LoadUnit.lbs.kilograms(100)
        for _ in 0..<20 { weight = LoadUnit.lbs.adding(5, to: weight) }
        #expect(LoadUnit.lbs.value(weight) == 200)
    }

    @Test func rulesStepInTheUnitOnScreen() {
        let done = [PreviousSet(weightKg: 45.36, reps: 8, isWarmup: false, rpe: 6)]
        let plan = LoadRule.opening(history: [PastSession(date: now, sets: done)], step: 10, unit: .lbs, now: now)
        #expect(plan.sets.first.map { LoadUnit.lbs.value($0.weightKg) } == 110)
        #expect(plan.note == "上次很轻松，加 10 lbs")
        let rested = LoadRule.opening(history: [PastSession(date: now - 30 * 86400, sets: done)], step: 5, unit: .lbs, now: now)
        #expect(rested.sets.first.map { LoadUnit.lbs.value($0.weightKg) } == 90)
    }

    @Test func switchingUnitKeepsTheWeight() {
        var draft = draft([DraftSet(weightKg: 40, reps: 8)], step: 5)
        draft.setUnit(.lbs, of: "a")
        #expect(draft.exercises[0].sets[0].weightKg == 40)
        #expect(draft.exercises[0].stepAmount == 10)
        #expect(draft.current?.loadText == "88.2 lbs × 8")
    }

    // MARK: - 左右

    @Test func splittingStartsEvenAndJoiningKeepsTheRight() {
        var draft = draft([DraftSet(weightKg: 40, reps: 8), DraftSet()])
        draft.setSplit(true, of: "a")
        #expect(draft.exercises[0].sets.map(\.leftKg) == [40, nil])
        draft.setValue(45, for: .left, of: draft.exercises[0].sets[0].id)
        #expect(draft.current?.loadText == "左 45 右 40 kg × 8")
        draft.setSplit(false, of: "a")
        #expect(draft.exercises[0].sets[0].leftKg == nil)
        #expect(draft.exercises[0].sets[0].weightKg == 40)
    }

    @Test func bothSidesAreSentAndCounted() throws {
        var draft = draft(
            [DraftSet(weightKg: 40, reps: 10, isCompleted: true, leftKg: 45), DraftSet(weightKg: 40, reps: 10, leftKg: 40)], isSplit: true
        )
        #expect(draft.volumeKg == 850)
        let request = try #require(draft.makeRequest(endedAt: now + 600))
        #expect(request.sets.map(\.leftWeightKg) == [45])
        draft.exercises[0].sets[1].leftKg = nil
        #expect(!draft.exercises[0].isValid(draft.exercises[0].sets[1]))
    }

    @Test func aSetWithoutALeftSideSaysSo() throws {
        let input = WorkoutSetInput(exerciseId: "a", setIndex: 1, reps: 8, weightKg: 40, rpe: nil, isWarmup: false)
        let json = try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(input)) as? [String: Any])
        #expect(json["leftWeightKg"] is NSNull)
        #expect(json["rpe"] == nil)
    }

    @Test func rulesMoveBothSides() {
        let sets = [PreviousSet(weightKg: 40, reps: 8, isWarmup: false, rpe: 6, leftKg: 45)]
        let raised = LoadRule.raise(sets, step: 2.5)
        #expect(raised?.sets.first?.weightKg == 42.5)
        #expect(raised?.sets.first?.leftKg == 47.5)

        var draft = draft([
            DraftSet(weightKg: 40, reps: 6, isCompleted: true, goalReps: 8, leftKg: 45), DraftSet(weightKg: 40, reps: 8, goalReps: 8, leftKg: 45),
        ], isSplit: true)
        draft.rate(draft.exercises[0].sets[0].id, as: .hard)
        #expect(draft.exercises[0].sets[1].weightKg == 37.5)
        #expect(draft.exercises[0].sets[1].leftKg == 42.5)
        draft.rate(draft.exercises[0].sets[0].id, as: .normal)
        #expect(draft.exercises[0].sets[1].leftKg == 45)
    }

    @Test func aSessionLoggedWithoutSidesIsComparedOneSideOnly() {
        var draft = draft([DraftSet(weightKg: 40, reps: 10, isCompleted: true, leftKg: 40)], isSplit: true)
        draft.exercises[0].previous = [PreviousSet(weightKg: 40, reps: 10, isWarmup: false)]
        #expect(draft.comparison == "和上次一样多")
        draft.exercises[0].previous = [PreviousSet(weightKg: 35, reps: 10, isWarmup: false, leftKg: 35)]
        #expect(draft.comparison == "比上次多 100 kg")
    }

    @Test func summariesGroupSetsOfTheSameWeight() {
        func set(_ weight: Double, _ reps: Int, left: Double? = nil) -> PreviousSet {
            PreviousSet(weightKg: weight, reps: reps, isWarmup: false, leftKg: left)
        }
        #expect([set(40, 8), set(40, 8), set(40, 8)].summary(.kg) == "40 kg × 8 × 3")
        #expect([set(40, 8), set(40, 8), set(40, 7)].summary(.kg) == "40 kg × 8/8/7")
        #expect([set(40, 8, left: 40), set(35, 8, left: 40)].summary(.kg) == "每边 40 kg × 8 · 左 40 右 35 kg × 8")
        #expect([set(0, 12), set(0, 10)].summary(.lbs) == "自重 × 12/10")
    }

    @Test(arguments: [
        ("左边四十五右边四十公斤八个", 45, 40), ("左四十 右四十八个", 40, 48), ("左手45，右手40公斤", 45, 40),
    ])
    func hearsTwoSides(text: String, left: Double, right: Double) {
        let spoken = SpokenSet(text)
        #expect(spoken?.leftKg == left)
        #expect(spoken?.weightKg == right)
    }

    @Test func hearsPounds() {
        #expect(SpokenSet("一百磅八个")?.weightKg == 45.36)
        #expect(SpokenSet("一百磅八个")?.reps == 8)
        #expect(SpokenSet("100乘8", unit: .lbs)?.weightKg == 45.36)
        #expect(SpokenSet("四十公斤八个", unit: .lbs)?.weightKg == 40)
        #expect(SpokenSet("再加五磅")?.unit == .lbs)
        #expect(SpokenSet("再加五磅")?.weightDelta == 5)
    }

    /// 旧版本留在手机里的训练没有这些字段。
    @Test func draftsFromTheVersionBeforeStillOpen() throws {
        let old = #"{"id":"a","name":"划船","allowsBlankWeight":false,"previous":[{"weightKg":40,"reps":8,"isWarmup":false}],"sets":[{"id":"6F9619FF-8B86-D011-B42D-00C04FC964FF","weightKg":40,"reps":8,"isWarmup":false,"effort":"normal","isCompleted":true}]}"#
        let exercise = try JSONDecoder().decode(DraftExercise.self, from: Data(old.utf8))
        #expect(exercise.loadUnit == .kg)
        #expect(!exercise.isSided)
        #expect(exercise.previousSummary == "40 kg × 8")
    }
}

/// 拨盘调左边时右边跟不跟。
@MainActor
struct BothSidesTests {
    private func store(_ sets: [DraftSet]) -> SessionStore {
        let api = APIClient(baseURL: URL(string: "http://localhost:9")!, session: .shared)
        let store = SessionStore(
            file: DraftFile(userID: UUID().uuidString, directory: .temporaryDirectory), library: WorkoutLibrary(api: api) {},
            saver: WorkoutSaver(api: api), alerts: nil, onUnauthorized: {}
        )
        store.start([DraftExercise(id: "a", name: "划船", allowsBlankWeight: false, sets: sets, isSplit: true)])
        return store
    }

    private func sides(_ store: SessionStore) -> [Double?] {
        [store.draft?.exercises[0].sets[0].leftKg, store.draft?.exercises[0].sets[0].weightKg]
    }

    @Test func evenSidesMoveTogetherUntilTheRightIsChanged() {
        let store = store([DraftSet(weightKg: 40, reps: 8, leftKg: 40)])
        let id = store.draft!.exercises[0].sets[0].id
        store.editing = .init(setID: id, field: .left)
        for value in [42.5, 45] { store.setValue(value, of: store.editing!) }
        #expect(sides(store) == [45, 45])
        store.editing = .init(setID: id, field: .weight)
        store.setValue(50, of: store.editing!)
        #expect(sides(store) == [45, 50])
        // 左边滑过和右边一样的数，也不会突然带上右边。
        store.editing = .init(setID: id, field: .left)
        for value in [47.5, 50, 52.5] { store.setValue(value, of: store.editing!) }
        #expect(sides(store) == [52.5, 50])
    }

    @Test func theFirstNumberFillsBothSides() {
        let store = store([DraftSet(reps: 8)])
        let id = store.draft!.exercises[0].sets[0].id
        store.toggle(id)
        #expect(store.editing?.field == .left)
        for value in [2.5, 5] { store.setValue(value, of: store.editing!) }
        #expect(sides(store) == [5, 5])
    }

    @Test func joiningUnevenSidesCanBeUndone() {
        let store = store([DraftSet(weightKg: 40, reps: 8, leftKg: 45)])
        store.setSplit(false, of: "a")
        #expect(sides(store) == [nil, 40])
        store.undo(store.notice!)
        #expect(sides(store) == [45, 40])
    }
}
