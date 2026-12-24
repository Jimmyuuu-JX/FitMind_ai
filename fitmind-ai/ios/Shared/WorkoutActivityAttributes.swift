import ActivityKit
import Foundation

/// 锁屏和灵动岛上的「训练中」。
struct WorkoutActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        struct Rest: Codable, Hashable {
            var startedAt: Date
            var endsAt: Date
        }

        var completedSets: Int
        var totalSets: Int
        /// 「杠铃深蹲 第 3 组 · 100 kg × 5」；后面没有组了就是 nil。
        var next: String?
        var rest: Rest?
    }

    var startedAt: Date
}
