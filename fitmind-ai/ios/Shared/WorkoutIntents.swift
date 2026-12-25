import AppIntents

/// 锁屏、灵动岛和 Siri 能对进行中的训练做的事。执行在 app 进程里，由 app 启动时接上。
@MainActor
enum WorkoutControl {
    enum Action: Equatable, Sendable { case completeSet, resume, rate(String) }

    static var perform: @MainActor @Sendable (Action) async -> Void = { _ in }
}

struct CompleteSetIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "做完一组"
    static let description = IntentDescription("把正在练的这一组记为做完，开始休息。")

    func perform() async throws -> some IntentResult {
        await WorkoutControl.perform(.completeSet)
        return .result()
    }
}

struct ResumeWorkoutIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "继续训练"
    static let isDiscoverable = false

    func perform() async throws -> some IntentResult {
        await WorkoutControl.perform(.resume)
        return .result()
    }
}

struct RateSetIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "刚才那组怎么样"
    static let isDiscoverable = false

    @Parameter(title: "感觉") var effort: String

    init() {}
    init(effort: String) { self.effort = effort }

    func perform() async throws -> some IntentResult {
        await WorkoutControl.perform(.rate(effort))
        return .result()
    }
}
