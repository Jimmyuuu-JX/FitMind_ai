import SwiftUI

/// 动作示意图：小人把动作从头做到尾，发力的部位标成粉色。
struct ExerciseFigure: View {
    enum Playback: Equatable {
        /// 一直做，动作详情里用。
        case loop
        /// 出现时做一遍就停，数字一变再做一遍；列表里用，不会满屏都在动。
        case once(Int)
    }

    let exercise: Exercise
    var size: CGFloat = 56
    var playback = Playback.once(0)
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var startedAt = Date.now

    nonisolated static let cycle = 2.6

    var body: some View {
        Group {
            if let motion = ExerciseMotion.all[exercise.code] {
                TimelineView(FigureSchedule(start: startedAt, playback: playback, isStill: reduceMotion)) { timeline in
                    let progress = reduceMotion ? 1 : Self.progress(timeline.date.timeIntervalSince(startedAt), loops: playback == .loop)
                    Canvas { context, canvas in
                        drawing(motion).draw(in: &context, size: canvas, progress: progress)
                    }
                }
            } else {
                // 动作库新加了、app 还没更新到的动作。
                Image(systemName: "dumbbell.fill").font(.system(size: size * 0.36)).foregroundStyle(Palette.ink4)
            }
        }
        .frame(width: size, height: size)
        .background(Palette.sunk, in: .rect(cornerRadius: size * 0.22))
        .clipShape(.rect(cornerRadius: size * 0.22))
        .onChange(of: playback) { startedAt = .now }
        .onAppear { startedAt = .now }
        .accessibilityHidden(true)
    }

    private func drawing(_ motion: ExerciseMotion) -> FigureDrawing {
        FigureDrawing(
            motion: motion, muscle: (exercise.muscles.first(where: \.isPrimary) ?? exercise.muscles.first)?.code ?? "",
            colors: .init(
                body: Palette.primary, far: Palette.primary.opacity(0.4), gear: Palette.ink,
                fixture: Palette.lineStrong, muscle: Color(light: 0xF08BA0, dark: 0xF08BA0)
            )
        )
    }

    /// 发力快一点，放下慢一点，两头各停一下。做一遍的停在发力那头，图上一眼看得出是什么动作。
    static func progress(_ elapsed: Double, loops: Bool) -> Double {
        let time = loops ? elapsed.truncatingRemainder(dividingBy: cycle) : min(elapsed, cycle + 1.05)
        func ease(_ x: Double) -> Double { x * x * (3 - 2 * x) }
        switch max(0, time) {
        case ..<0.15: return 0
        case ..<1.05: return ease((time - 0.15) / 0.9)
        case ..<1.3: return 1
        case ..<2.5: return 1 - ease((time - 1.3) / 1.2)
        case ..<cycle: return 0
        default: return ease(min(1, (time - cycle) / 0.9))
        }
    }
}

/// 只在真的动的时候逐帧刷新，停下来就不再耗电。
private struct FigureSchedule: TimelineSchedule {
    var start: Date
    var playback: ExerciseFigure.Playback
    var isStill: Bool

    func entries(from startDate: Date, mode: Mode) -> AnyIterator<Date> {
        var next: Date? = startDate
        let end = playback == .loop ? Date.distantFuture : start.addingTimeInterval(ExerciseFigure.cycle + 1.05)
        return AnyIterator {
            guard let current = next else { return nil }
            next = isStill || current >= end ? nil : min(end, current.addingTimeInterval(1.0 / 30))
            return current
        }
    }
}
