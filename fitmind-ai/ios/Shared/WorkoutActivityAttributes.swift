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
    }

    var startedAt: Date
}
