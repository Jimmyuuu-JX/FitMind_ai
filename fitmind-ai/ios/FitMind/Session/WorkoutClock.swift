import SwiftUI

/// 训练计时：能暂停、能改开始时间、能从零重新算。
extension SessionDraft {
    struct Pause: Codable, Equatable, Sendable {
        var from: Date
        /// 空就是还停着。
        var to: Date?
    }

    /// 停在什么时候；在走就是空的。
    var pausedAt: Date? { pauses?.last.flatMap { $0.to == nil ? $0.from : nil } }
    var isPaused: Bool { pausedAt != nil }

    /// 这段时间里停了多久。
    private func stoppedSeconds(from start: Date, to end: Date) -> TimeInterval {
        (pauses ?? []).reduce(0) { sum, pause in
            sum + max(0, min(end, pause.to ?? end).timeIntervalSince(max(start, pause.from)))
        }
    }

    /// 这段时间里真正在练的部分。
    func activeSeconds(from start: Date, to end: Date) -> TimeInterval {
        max(0, end.timeIntervalSince(start) - stoppedSeconds(from: start, to: end))
    }

    func elapsed(at now: Date) -> TimeInterval { activeSeconds(from: startedAt, to: pausedAt ?? now) }

    /// 之前停过的时间加起来。计时从开始时间往后挪这么多，就能照常往上走。
    var pausedSeconds: TimeInterval { stoppedSeconds(from: startedAt, to: pausedAt ?? .distantFuture) }

    /// 现在点完成，这次算练到什么时候：忘了点的算到最后一组，停着的算到停下的时候。
    func endedAt(_ now: Date) -> Date { idleSince(now) ?? pausedAt ?? now }

    mutating func pause(now: Date) {
        guard !isPaused else { return }
        pauses = (pauses ?? []) + [Pause(from: now)]
        isTouched = true
    }

    /// 接着练：休息从停下的地方继续倒数。
    mutating func unpause(now: Date) {
        guard let pausedAt, let last = pauses?.indices.last else { return }
        pauses?[last].to = now
        let gap = now.timeIntervalSince(pausedAt)
        rest?.startedAt += gap
        rest?.endsAt += gap
    }

    mutating func moveStart(to date: Date) {
        let date = Self.wholeSecond(date)
        guard date != startedAt else { return }
        // 按原来的时间可能已经存下一份，再存时要一起清掉。
        if saveMayHaveLanded { formerStarts = (formerStarts ?? []) + [startedAt] }
        startedAt = date
        isTouched = true
    }

    /// 时间从零算起，记下的组都留着。
    mutating func restartClock(now: Date) {
        unpause(now: now)
        moveStart(to: now)
        pauses = nil
    }
}

/// 训练练了多久。停着的时候不走。
struct WorkoutClock: View {
    let draft: SessionDraft

    var body: some View {
        if draft.isPaused {
            Text(draft.elapsed(at: .now).clockText).monospacedDigit()
        } else {
            Text(draft.startedAt.addingTimeInterval(draft.pausedSeconds), style: .timer).monospacedDigit()
        }
    }
}
