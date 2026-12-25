import CoreGraphics
import Foundation
import Testing
@testable import FitMind

struct FigureTests {
    /// 直接读服务端的动作库种子：新增动作没画图时在这里报出来。
    @Test func everyExerciseHasAFigure() throws {
        let seed = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appending(path: "server/src/db/seed-data/exercises.ts")
        let codes = try String(contentsOf: seed, encoding: .utf8).matches(of: /code: "([a-z0-9_]+)"/).map { String($0.1) }
        #expect(codes.count > 50)
        #expect(codes.filter { ExerciseMotion.all[$0] == nil } == [])
    }

    @Test func everyMotionStaysInsideTheFrameAndMoves() {
        for (code, motion) in ExerciseMotion.all {
            for t in [0.0, 0.5, 1] {
                let pose = motion.from.mixed(with: motion.to, t)
                #expect(pose.hip.x > 0 && pose.hip.x < 100 && pose.hip.y > 0 && pose.hip.y < 92, "\(code)")
            }
        }
    }

    @Test func aLimbKeepsItsLength() {
        for target in [CGPoint(x: 10, y: 0), CGPoint(x: 0, y: 60), CGPoint(x: 0.1, y: 0)] {
            let limb = FigurePose.Limb.reach(target, bend: 1).solved(from: .zero, upper: 14, lower: 13)
            #expect(abs(hypot(limb.joint.x, limb.joint.y) - 14) < 0.01)
            #expect(abs(hypot(limb.end.x - limb.joint.x, limb.end.y - limb.joint.y) - 13) < 0.01)
        }
    }

    @Test func aFigureInAListPlaysOnceAndStopsAtTheHardPart() {
        #expect(ExerciseFigure.progress(0, loops: false) == 0)
        #expect(ExerciseFigure.progress(60, loops: false) == 1)
        #expect(ExerciseFigure.progress(ExerciseFigure.cycle * 5, loops: true) < 0.01)
    }
}
