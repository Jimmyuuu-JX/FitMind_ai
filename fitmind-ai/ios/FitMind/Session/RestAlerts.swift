import ActivityKit
import Foundation
import UserNotifications

/// 离开 app 时仍然可见的部分：休息结束和忘了点完成的通知，以及锁屏和灵动岛上的「训练中」。
@MainActor
final class RestAlerts {
    private static let requestID = "rest-finished"
    private static let idleID = "still-open"
    private var center: UNUserNotificationCenter { .current() }
    private var scheduling: Task<Void, Never>?
    private var idleReminder: Task<Void, Never>?
    private var activityUpdates: Task<Void, Never>?

    /// 让通知和锁屏卡片与当前草稿一致；`nil` 表示训练结束，全部收走。
    func sync(_ draft: SessionDraft?) {
        syncNotification(draft)
        syncIdleReminder(draft)
        syncActivity(draft)
    }

    private func syncNotification(_ draft: SessionDraft?) {
        scheduling?.cancel()
        center.removePendingNotificationRequests(withIdentifiers: [Self.requestID])
        center.removeDeliveredNotifications(withIdentifiers: [Self.requestID])
        guard let draft, !draft.isPaused, let rest = draft.rest, rest.remaining(at: .now) > 0 else { return }

        let content = UNMutableNotificationContent()
        content.title = "休息结束"
        content.body = draft.current?.summary ?? "可以继续了"
        content.sound = .default
        content.interruptionLevel = .timeSensitive

        scheduling = Task { [center] in
            // 第一次休息时才问，这时用户知道通知是干什么的。
            guard (try? await center.requestAuthorization(options: [.alert, .sound])) == true else { return }
            let seconds = rest.remaining(at: .now)
            guard !Task.isCancelled, seconds > 0 else { return }
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: Self.requestID, content: content, trigger: trigger))
        }
    }

    /// 最后一组过了半小时还没点完成，或者停了半小时，提醒一次。不为它单独要权限。
    private func syncIdleReminder(_ draft: SessionDraft?) {
        idleReminder?.cancel()
        center.removePendingNotificationRequests(withIdentifiers: [Self.idleID])
        guard let draft, let last = draft.pausedAt ?? draft.lastSetAt else { return center.removeDeliveredNotifications(withIdentifiers: [Self.idleID]) }

        let content = UNMutableNotificationContent()
        content.title = draft.isPaused ? "训练还停着" : "练完了吗"
        content.body = draft.isPaused
            ? "接着练就点继续；练完了就点完成，停着的时间不算。" : "这次训练还没存。点完成就行，时长会算到最后一组。"
        content.sound = .default
        idleReminder = Task { [center] in
            guard await center.notificationSettings().authorizationStatus == .authorized else { return }
            let now = Date.now
            let seconds = SessionDraft.idleLimit
                - (draft.isPaused ? now.timeIntervalSince(last) : draft.activeSeconds(from: last, to: now))
            guard !Task.isCancelled, seconds > 0 else { return }
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: Self.idleID, content: content, trigger: trigger))
        }
    }

    /// 等通知和锁屏卡片都更新完。
    func settle() async {
        await idleReminder?.value
        await scheduling?.value
        await activityUpdates?.value
    }

    private func syncActivity(_ draft: SessionDraft?) {
        guard let draft, draft.totalSets > 0 else { return enqueue { await Self.endActivities() } }
        let rest = draft.rest.flatMap { rest in
            rest.remaining(at: draft.pausedAt ?? .now) > 0
                ? WorkoutActivityAttributes.ContentState.Rest(startedAt: rest.startedAt, endsAt: rest.endsAt) : nil
        }
        let state = WorkoutActivityAttributes.ContentState(
            completedSets: draft.completedSets, totalSets: draft.totalSets,
            next: draft.current.map { next in
                .init(
                    exercise: next.exerciseName, position: next.position,
                    load: next.set.loadText, canComplete: next.isValid
                )
            },
            rest: rest, asksEffort: draft.ratable != nil,
            effort: draft.ratable.flatMap { $0.isRated == true ? $0.effort.rawValue : nil },
            pausedAt: draft.pausedAt, pausedSeconds: draft.pausedSeconds
        )
        let startedAt = draft.startedAt
        enqueue { await Self.show(state, startedAt: startedAt) }
    }

    /// 更新按发出的顺序执行，晚发的不会被早发的盖掉。
    private func enqueue(_ work: @escaping @Sendable () async -> Void) {
        let previous = activityUpdates
        activityUpdates = Task {
            await previous?.value
            await work()
        }
    }

    private nonisolated static func endActivities() async {
        for activity in Activity<WorkoutActivityAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }

    private nonisolated static func show(_ state: WorkoutActivityAttributes.ContentState, startedAt: Date) async {
        // 休息到点后系统把内容标成过期，锁屏卡片据此换成「休息结束」。
        let content = ActivityContent(state: state, staleDate: state.pausedAt == nil ? state.rest?.endsAt : nil)
        if let activity = Activity<WorkoutActivityAttributes>.activities.first(where: { $0.attributes.startedAt == startedAt }) {
            if activity.content.state != state { await activity.update(content) }
            return
        }
        await endActivities()
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        _ = try? Activity.request(attributes: WorkoutActivityAttributes(startedAt: startedAt), content: content)
    }
}
