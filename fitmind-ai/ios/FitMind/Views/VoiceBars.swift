import SwiftUI

/// 跟着声音起落的几根竖条，让人看见手机真的听到了。没出声时轻轻起伏。
struct VoiceBars: View {
    let listener: SetListener
    var color = Palette.primary
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var meter = Meter()

    var body: some View {
        let level = listener.level
        TimelineView(.animation(paused: reduceMotion)) { context in
            let time = context.date.timeIntervalSinceReferenceDate
            let shown = reduceMotion ? level : meter.follow(level, at: time)
            HStack(spacing: 3) {
                ForEach(0..<5, id: \.self) { index in
                    Capsule().fill(color).frame(width: 4, height: height(index, level: shown, time: reduceMotion ? 0 : time))
                }
            }
        }
        .frame(width: 32, height: 32)
        .accessibilityHidden(true)
    }

    private func height(_ index: Int, level: Double, time: Double) -> Double {
        // 中间高两边低，几根错开着动。
        let shape = [0.5, 0.8, 1, 0.7, 0.45][index]
        let wave = 0.5 + 0.5 * sin(time * 7 + Double(index) * 1.3)
        return 5 + 3 * wave * (1 - level) + 27 * level * shape * (0.6 + 0.4 * wave)
    }

    /// 麦克风一秒只报十来次，中间补平：起得快，落得慢。
    private final class Meter {
        private var value = 0.0
        private var last: Double?

        func follow(_ target: Double, at time: Double) -> Double {
            let step = min(0.1, max(0, time - (last ?? time)))
            last = time
            value += (target - value) * (1 - exp(-step * (target > value ? 28 : 9)))
            return value
        }
    }
}
