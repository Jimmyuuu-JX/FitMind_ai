import ActivityKit
import Foundation

/// 锁屏和灵动岛上的「训练中」。
struct WorkoutActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        struct Rest: Codable, Hashable {
            var startedAt: Date
            var endsAt: Date
        }

        struct Next: Codable, Hashable {
            var exercise: String
            /// 「第 2 组，共 4 组」
            var position: String
            /// 「100 kg × 5」；还没填数字时为空。
            var load: String
            /// 数字填全了才能在锁屏上直接记。
            var canComplete: Bool
        }

        var completedSets: Int
        var totalSets: Int
        /// 全部做完了就是空。
        var next: Next?
        var rest: Rest?
        /// 问不问「刚才那组怎么样」；答过了是那个答案。
        var asksEffort: Bool
        var effort: String?
        /// 停在什么时候；在走就是空的。
        var pausedAt: Date?
        /// 之前停过的时间加起来。
        var pausedSeconds: TimeInterval?
    }

    var startedAt: Date
}

extension TimeInterval {
    /// 停住的计时，写法和系统的计时文字一样：「0:29」「1:02:03」。
    var clockText: String {
        Duration.seconds(rounded(.down)).formatted(.time(pattern: self >= 3600 ? .hourMinuteSecond : .minuteSecond))
    }
}
