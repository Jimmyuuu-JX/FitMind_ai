import Foundation

/// 把锁屏上的按钮接到训练上。app 开着时走页面同一份数据；
/// app 已被系统关掉、只为这个按钮在后台醒来时，直接改本机存档。
@MainActor
enum WorkoutRemote {
    static weak var store: SessionStore?

    static func connect() {
        WorkoutControl.perform = { action in
            if let store {
                await store.handle(action)
            } else if let userID = AuthStore.rememberedUserID {
                let file = DraftFile(userID: userID)
                guard var draft = file.read() else { return }
                draft.apply(action, now: .now)
                file.write(draft)
                let alerts = RestAlerts()
                alerts.sync(draft)
                await alerts.settle()
            }
        }
    }
}

extension SessionDraft {
    /// 锁屏上容易连按两下：刚开始休息的几秒内不再记下一组。
    private static let doubleTapSeconds: TimeInterval = 5

    mutating func apply(_ action: WorkoutControl.Action, now: Date) {
        switch action {
        case .completeSet:
            if let rest, now.timeIntervalSince(rest.startedAt) < Self.doubleTapSeconds { return }
            if let current { complete(current.setID, now: now) }
        case .resume: unpause(now: now)
        case .rate(let name):
            if let effort = Effort(rawValue: name), let set = ratable { rate(set.id, as: effort) }
        }
    }
}
