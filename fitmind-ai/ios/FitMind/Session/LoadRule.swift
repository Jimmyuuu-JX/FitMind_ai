import Foundation

struct PastSession: Equatable, Sendable {
    var date: Date
    var sets: [PreviousSet]
}

/// 替用户定下一组做多少。只用固定规则，不联网；宁可不加，也不连着加。
/// 规则见 `docs/UI_SPEC.md` 10.2。
enum LoadRule {
    struct Plan: Equatable {
        var sets: [PreviousSet]
        /// 为什么和上次不一样；和上次一样时为空。
        var note: String?
    }

    static let longGapDays = 21
    static let warmupRest: TimeInterval = 60
    static let extraRestWhenHard: TimeInterval = 30

    /// 开练前：这次每组做多少。
    /// - Parameters:
    ///   - history: 新的在前。
    ///   - step: 加减一次多少，按 `unit` 算。
    static func opening(history: [PastSession], step: Double, unit: LoadUnit = .kg, now: Date) -> Plan {
        guard let last = history.first else { return Plan(sets: []) }
        let days = last.date.days(to: now)
        if days >= longGapDays, let top = topWeight(last), top > 0 {
            let sets = refilled(last.sets).map { set in
                set.changingWeight { reduced(unit.value($0), step: step, unit: unit) }
            }
            return Plan(sets: sets, note: "\(days / 7) 周没练，先轻一成")
        }
        let reason: String? = if wasEasy(last) {
            "上次很轻松"
        } else if history.count > 1, wasFull(last), wasFull(history[1]), isRepeat(last, of: history[1]) {
            "连着两次做满"
        } else {
            nil
        }
        guard let reason, let raised = raise(refilled(last.sets), step: step, unit: unit) else {
            return Plan(sets: refilled(last.sets))
        }
        return Plan(sets: raised.sets, note: "\(reason)，\(raised.change)")
    }

    /// 有几组没做满的，这次还按原来的次数来：同样重量前面做到过几次、或者多数组做了几次，就是几次。
    /// 少了一半以上的多半是有意安排，不动。
    static func refilled(_ sets: [PreviousSet]) -> [PreviousSet] {
        var best: [[Double?]: Int] = [:]
        for (load, same) in Dictionary(grouping: sets.filter { !$0.isWarmup }, by: { [$0.weightKg, $0.leftKg] }) {
            let counts = Dictionary(grouping: same, by: \.reps).mapValues(\.count).filter { $0.value > 1 }
            best[load] = counts.max { ($0.value, $0.key) < ($1.value, $1.key) }?.key
        }
        return sets.map { set in
            guard !set.isWarmup else { return set }
            var next = set
            let load = [set.weightKg, set.leftKg]
            if let reps = best[load], set.reps < reps, set.reps * 2 > reps { next.reps = reps }
            best[load] = max(best[load] ?? 0, next.reps)
            return next
        }
    }

    /// 只动正式组。一步超过一成的小重量改为多做一次，免得一下子跳太多。
    static func raise(_ sets: [PreviousSet], step: Double, unit: LoadUnit = .kg) -> (sets: [PreviousSet], change: String)? {
        guard let lightest = sets.filter({ !$0.isWarmup }).map({ unit.value($0.lighterKg) }).min() else { return nil }
        let addsWeight = lightest > 0 && step <= lightest * 0.1
        if !addsWeight, sets.contains(where: { !$0.isWarmup && $0.reps >= 20 }) { return nil }
        let raised = sets.map { set in
            guard !set.isWarmup else { return set }
            if addsWeight { return set.changingWeight { unit.adding(step, to: $0) } }
            var next = set
            next.reps += 1
            return next
        }
        return (raised, addsWeight ? "加 \(step.kg) \(unit.rawValue)" : "每组多做 1 次")
    }

    /// 减一成，往下取整到一档；本来就不到一档的不动。
    static func reduced(_ value: Double, by ratio: Double = 0.9, step: Double, unit: LoadUnit) -> Double {
        unit.kilograms(max(min(step, value), (value * ratio / step).rounded(.down) * step))
    }

    private static func working(_ session: PastSession) -> [PreviousSet] { session.sets.filter { !$0.isWarmup } }
    private static func topWeight(_ session: PastSession) -> Double? { working(session).map(\.heavierKg).max() }

    private static func topSets(_ session: PastSession) -> [PreviousSet] {
        let top = topWeight(session)
        return working(session).filter { $0.heavierKg == top }
    }

    /// 最重的那几组都做到了目标次数，也没有一组喊吃力。
    private static func wasFull(_ session: PastSession) -> Bool {
        let top = topSets(session)
        guard let first = top.first else { return false }
        return top.allSatisfy { $0.reps >= first.reps } && refilled(top) == top && working(session).allSatisfy { ($0.rpe ?? 8) < 9 }
    }

    private static func wasEasy(_ session: PastSession) -> Bool {
        wasFull(session) && working(session).allSatisfy { ($0.rpe ?? 8) <= Effort.easy.rpe }
    }

    private static func isRepeat(_ session: PastSession, of earlier: PastSession) -> Bool {
        guard let now = topSets(session).first, let before = topSets(earlier).first else { return false }
        return now.heavierKg == before.heavierKg && now.reps >= before.reps && topSets(session).count >= topSets(earlier).count
    }
}

// MARK: - 照着教练的安排练

extension DraftExercise {
    /// 组数和次数听教练的，重量仍按自己的记录：次数多了减一点，次数少了不加。
    /// - Parameter isLight: 今天想轻一点，再减一成。
    func following(sets count: Int, reps: Int, isLight: Bool) -> DraftExercise {
        var result = self
        let warmups = sets.filter(\.isWarmup)
        guard let top = sets.filter({ !$0.isWarmup && $0.weightKg != nil && $0.reps != nil })
            .max(by: { $0.heavierKg < $1.heavierKg }), top.weightKg != nil, let usualReps = top.reps
        else {
            result.sets = (0..<count).map { _ in DraftSet(reps: reps, goalReps: reps) }
            return result
        }
        // Epley：同样的力气，多做几次就得轻一些。
        var ratio = reps > usualReps ? (1 + Double(usualReps) / 30) / (1 + Double(reps) / 30) : 1
        if isLight { ratio *= 0.9 }
        let usual = PreviousSet(weightKg: top.weightKg ?? 0, reps: reps, isWarmup: false, leftKg: top.leftKg)
        let load = ratio < 1 && usual.totalKg > 0
            ? usual.changingWeight { LoadRule.reduced(loadUnit.value($0), by: ratio, step: stepAmount, unit: loadUnit) } : usual
        result.sets = warmups + (0..<count).map { _ in
            DraftSet(weightKg: load.weightKg, reps: reps, goalReps: reps, leftKg: load.leftKg)
        }
        let before = previous.filter { !$0.isWarmup }.map(\.heavierKg).max() ?? 0
        result.note = if load.heavierKg < usual.heavierKg {
            (isLight ? "今天轻一点，用 " : "次数比上次多，用 ") + load.weightText(loadUnit)
        } else {
            // 次数已经换成教练的，只有重量也动了，原来的说明才还对。
            load.heavierKg == before ? nil : note
        }
        return result
    }
}

// MARK: - 时间不够时

extension [DraftExercise] {
    /// 做动作按每组 40 秒算，加上组间休息，换动作另加 1 分钟。
    var estimatedMinutes: Int {
        let seconds = reduce(0.0) { total, exercise in
            total + 60 + Double(exercise.sets.count) * (40 + (exercise.restSeconds ?? RestState.defaultSeconds))
        }
        return Int((seconds / 60).rounded())
    }

    /// 从最后面的动作减起：先每个动作减到 2 组，还不够再整个去掉。第一个动作留着。
    func trimmed(toMinutes limit: Int) -> [DraftExercise] {
        var result = self
        while result.estimatedMinutes > limit {
            if let index = result.lastIndex(where: { $0.sets.count { !$0.isWarmup } > 2 }),
               let last = result[index].sets.lastIndex(where: { !$0.isWarmup }) {
                result[index].sets.remove(at: last)
            } else if result.count > 1 {
                result.removeLast()
            } else {
                break
            }
        }
        return result
    }
}
