import SwiftUI

/// 把一个动作的某一刻画出来。
struct FigureDrawing {
    struct Colors {
        var body: Color
        var far: Color
        var gear: Color
        var fixture: Color
        var muscle: Color
    }

    let motion: ExerciseMotion
    /// 主要练的肌群代码。
    let muscle: String
    let colors: Colors

    private static let upperArm: CGFloat = 14, forearm: CGFloat = 13, thigh: CGFloat = 20, shin: CGFloat = 20

    func draw(in context: inout GraphicsContext, size: CGSize, progress: Double) {
        let unit = min(size.width, size.height) / 100
        context.translateBy(x: (size.width - unit * 100) / 2, y: (size.height - unit * 100) / 2)
        context.scaleBy(x: unit, y: unit)
        // 以脚底中间为准缩放，站着的人不会飘起来。
        context.translateBy(x: 50, y: 92)
        context.scaleBy(x: motion.scale, y: motion.scale)
        context.translateBy(x: -50, y: -92)
        for line in motion.fixtures { stroke(line, colors.fixture, 4.5, &context) }
        let pose = motion.from.mixed(with: motion.to, progress)
        switch motion.view {
        case .side: drawSide(pose, &context)
        case .front: drawFront(pose, &context)
        }
    }

    // MARK: - 侧面

    private func drawSide(_ pose: FigurePose, _ context: inout GraphicsContext) {
        let shoulder = pose.hip.moved(pose.lean - 90, pose.torso)
        let head = pose.hip.moved(pose.lean - 90 + 3, pose.torso + 11.5)
        let arm = pose.arm.solved(from: shoulder, upper: Self.upperArm, lower: Self.forearm)
        let leg = pose.leg.solved(from: pose.hip, upper: Self.thigh, lower: Self.shin)

        if let other = pose.otherLeg?.solved(from: pose.hip, upper: Self.thigh, lower: Self.shin) {
            limb([pose.hip, other.joint, other.end], colors.far, 8, &context)
            foot(other.end, from: other.joint, toe: nil, colors.far, &context)
        }
        if let other = pose.otherArm?.solved(from: shoulder, upper: Self.upperArm, lower: Self.forearm) {
            limb([shoulder, other.joint, other.end], colors.far, 6, &context)
        }
        for gear in motion.gear { drawBehind(gear, arm: arm, leg: leg, pose: pose, shoulder: shoulder, &context) }

        limb([pose.hip, leg.joint, leg.end], colors.body, 8.5, &context)
        foot(leg.end, from: leg.joint, toe: pose.toe, colors.body, &context)
        stroke([pose.hip, shoulder], colors.body, 13, &context)
        circle(head, 6.5, colors.body, &context)
        drawSideMuscle(pose, shoulder: shoulder, arm: arm, leg: leg, &context)
        limb([shoulder, arm.joint, arm.end], colors.body, 6.5, &context, outlined: true)
        drawArmMuscle(shoulder: shoulder, arm: arm, &context)
        for gear in motion.gear { drawFront(gear, arm: arm, leg: leg, pose: pose, shoulder: shoulder, &context) }
    }

    private func drawSideMuscle(
        _ pose: FigurePose, shoulder: CGPoint, arm: (joint: CGPoint, end: CGPoint), leg: (joint: CGPoint, end: CGPoint),
        _ context: inout GraphicsContext
    ) {
        // 躯干上的一段：沿脊柱从哪到哪，偏向身前还是身后。
        func trunk(_ start: CGFloat, _ end: CGFloat, front: Bool, width: CGFloat = 5) {
            let side: CGFloat = front ? 3.4 : -3.4
            stroke([start, end].map {
                pose.hip.moved(pose.lean - 90, pose.torso * $0).moved(pose.lean, side)
            }, colors.muscle, width, &context)
        }
        // 大腿或小腿的一侧。
        func along(_ a: CGPoint, _ b: CGPoint, front: Bool) {
            let angle = atan2(b.y - a.y, b.x - a.x) * 180 / .pi
            let side = angle + (front ? -90 : 90)
            stroke([a.mixed(with: b, 0.2), a.mixed(with: b, 0.8)].map { $0.moved(side, 2) }, colors.muscle, 4.5, &context)
        }
        switch muscle {
        case "chest": trunk(0.62, 0.86, front: true, width: 6)
        case "upper_chest": trunk(0.75, 0.92, front: true, width: 6)
        case "lats": trunk(0.35, 0.8, front: false)
        case "upper_back", "back": trunk(0.45, 0.98, front: false, width: 6)
        case "core": trunk(0.12, 0.5, front: true)
        case "glutes": circle(pose.hip.moved(pose.lean + 160, 3.2), 5, colors.muscle, &context)
        case "quads", "legs": along(pose.hip, leg.joint, front: true)
        case "hamstrings": along(pose.hip, leg.joint, front: false)
        case "calves": along(leg.joint, leg.end, front: false)
        default: break
        }
    }

    private func drawArmMuscle(shoulder: CGPoint, arm: (joint: CGPoint, end: CGPoint), _ context: inout GraphicsContext) {
        switch muscle {
        case "front_delts", "side_delts", "rear_delts", "shoulders": circle(shoulder, 4.2, colors.muscle, &context)
        case "biceps", "triceps":
            // 二头在弯起来的里侧，三头在外侧。
            let cross = (arm.joint.x - shoulder.x) * (arm.end.y - arm.joint.y) - (arm.joint.y - shoulder.y) * (arm.end.x - arm.joint.x)
            let angle = atan2(arm.joint.y - shoulder.y, arm.joint.x - shoulder.x) * 180 / .pi
            let inner: Double = cross >= 0 ? 90 : -90
            let side = angle + (muscle == "biceps" ? inner : -inner)
            stroke([shoulder.mixed(with: arm.joint, 0.2), shoulder.mixed(with: arm.joint, 0.85)].map { $0.moved(side, 1.4) }, colors.muscle, 4, &context)
        default: break
        }
    }

    // MARK: - 正面

    private func drawFront(_ pose: FigurePose, _ context: inout GraphicsContext) {
        let top = pose.hip.moved(pose.lean - 90, pose.torso)
        let head = pose.torso < 16 ? CGPoint(x: top.x, y: top.y + 7) : pose.hip.moved(pose.lean - 90, pose.torso + 11.5)
        let shoulders = [CGPoint(x: top.x + 9, y: top.y + 1), CGPoint(x: top.x - 9, y: top.y + 1)]
        let hips = [CGPoint(x: pose.hip.x + 4.5, y: pose.hip.y), CGPoint(x: pose.hip.x - 4.5, y: pose.hip.y)]
        let arms = [
            pose.arm.solved(from: shoulders[0], upper: Self.upperArm, lower: Self.forearm),
            (pose.otherArm ?? pose.arm.mirrored(around: pose.hip.x)).solved(from: shoulders[1], upper: Self.upperArm, lower: Self.forearm),
        ]
        let legs = [
            pose.leg.solved(from: hips[0], upper: Self.thigh, lower: Self.shin),
            (pose.otherLeg ?? pose.leg.mirrored(around: pose.hip.x)).solved(from: hips[1], upper: Self.thigh, lower: Self.shin),
        ]
        for gear in motion.gear {
            switch gear {
            case .cable(let anchor):
                for (index, arm) in arms.enumerated() where pose.otherArm == nil || index == 0 {
                    let from = index == 0 || anchor.x == 50 ? anchor : CGPoint(x: 100 - anchor.x, y: anchor.y)
                    stroke([from, arm.end], colors.gear, 1.4, &context)
                    circle(from, 2.6, colors.gear, &context)
                }
            case .cableBar(let anchor):
                stroke([anchor, CGPoint(x: pose.hip.x, y: arms[0].end.y - 1)], colors.gear, 1.4, &context)
            case .lever(let pivot, _):
                stroke([pivot, arms[0].end], colors.fixture, 4, &context)
                if pose.otherArm == nil { stroke([CGPoint(x: 100 - pivot.x, y: pivot.y), arms[1].end], colors.fixture, 4, &context) }
            default: break
            }
        }
        for (hip, leg) in zip(hips, legs) {
            limb([hip, leg.joint, leg.end], colors.body, 8.5, &context)
            stroke([leg.end, CGPoint(x: leg.end.x + (leg.end.x >= pose.hip.x ? 2.5 : -2.5), y: leg.end.y + 1)], colors.body, 5, &context)
        }
        var trunk = Path()
        trunk.addLines([shoulders[1], shoulders[0], hips[0], hips[1]])
        trunk.closeSubpath()
        context.fill(trunk, with: .color(colors.body))
        context.stroke(trunk, with: .color(colors.body), style: StrokeStyle(lineWidth: 7.5, lineCap: .round, lineJoin: .round))
        drawFrontTrunkMuscle(pose, top: top, hips: hips, legs: legs, &context)
        for (shoulder, arm) in zip(shoulders, arms) {
            limb([shoulder, arm.joint, arm.end], colors.body, 6.5, &context, outlined: true)
            drawArmMuscle(shoulder: shoulder, arm: arm, &context)
        }
        circle(head, 6.5, colors.body, &context, outlined: pose.torso < 16)
        for gear in motion.gear {
            switch gear {
            case .barbell, .smith:
                let y = arms[0].end.y
                stroke([CGPoint(x: 14, y: y), CGPoint(x: 86, y: y)], colors.gear, 2.4, &context)
                for x in [18.0, 82.0] { stroke([CGPoint(x: x, y: y - 6), CGPoint(x: x, y: y + 6)], colors.gear, 5, &context) }
            case .dumbbell:
                for (index, arm) in arms.enumerated() where pose.otherArm == nil || index == 0 { dumbbell(at: arm.end, &context) }
            case .cable, .lever:
                for (index, arm) in arms.enumerated() where pose.otherArm == nil || index == 0 { circle(arm.end, 3.4, colors.gear, &context) }
            case .cableBar:
                let half = abs(arms[0].end.x - pose.hip.x) + 4
                stroke([CGPoint(x: pose.hip.x - half, y: arms[0].end.y), CGPoint(x: pose.hip.x + half, y: arms[0].end.y)], colors.gear, 3, &context)
            case .kneePads(let outside):
                for leg in legs {
                    let sign: CGFloat = (leg.joint.x > pose.hip.x) == outside ? 1 : -1
                    stroke([-5, 5].map { CGPoint(x: leg.joint.x + sign * 7, y: leg.joint.y + $0) }, colors.gear, 5, &context)
                }
            case .platform, .roller: break
            }
        }
    }

    private func drawFrontTrunkMuscle(
        _ pose: FigurePose, top: CGPoint, hips: [CGPoint], legs: [(joint: CGPoint, end: CGPoint)], _ context: inout GraphicsContext
    ) {
        func pair(_ dx: CGFloat, _ from: CGFloat, _ to: CGFloat, _ width: CGFloat, tilt: CGFloat = 0) {
            for sign in [CGFloat(1), -1] {
                stroke([
                    CGPoint(x: top.x + sign * dx, y: top.y + from), CGPoint(x: top.x + sign * (dx + tilt), y: top.y + to),
                ], colors.muscle, width, &context)
            }
        }
        switch muscle {
        case "chest": pair(4.5, 6.5, 6.5, 7, tilt: 2.5)
        case "upper_chest": pair(4.5, 4, 4, 6, tilt: 2.5)
        case "lats": pair(8, 8, 17, 5, tilt: -2.5)
        case "upper_back", "back": pair(3, 4, 11, 6)
        case "core": stroke([CGPoint(x: top.x, y: top.y + 13), CGPoint(x: top.x, y: top.y + 21)], colors.muscle, 9, &context)
        case "glutes", "legs", "quads":
            for (hip, leg) in zip(hips, legs) {
                stroke([hip.mixed(with: leg.joint, 0.15), hip.mixed(with: leg.joint, 0.75)], colors.muscle, 5, &context)
            }
        default: break
        }
    }

    // MARK: - 器械

    private func anchor(
        _ at: ExerciseMotion.At, arm: (joint: CGPoint, end: CGPoint), pose: FigurePose, shoulder: CGPoint
    ) -> CGPoint {
        switch at {
        case .hand: arm.end
        case .elbow: arm.joint.mixed(with: arm.end, 0.2)
        case .shoulders: shoulder.moved(pose.lean + 200, 5)
        case .hip: pose.hip.moved(pose.lean, 8)
        case .back: shoulder.moved(pose.lean + 180, 9)
        }
    }

    /// 画在人后面的：绳索、滑轨、摆臂。
    private func drawBehind(
        _ gear: ExerciseMotion.Gear, arm: (joint: CGPoint, end: CGPoint), leg: (joint: CGPoint, end: CGPoint),
        pose: FigurePose, shoulder: CGPoint, _ context: inout GraphicsContext
    ) {
        switch gear {
        case .cable(let from), .cableBar(let from):
            stroke([from, arm.end], colors.gear, 1.4, &context)
            circle(from, 2.6, colors.gear, &context)
        case .lever(let pivot, let at):
            stroke([pivot, anchor(at, arm: arm, pose: pose, shoulder: shoulder)], colors.fixture, 4, &context)
        case .smith:
            let x = arm.end.x
            stroke([CGPoint(x: x, y: -4), CGPoint(x: x, y: 92)], colors.fixture, 2.4, &context)
        default: break
        }
    }

    /// 画在人前面的：杠铃片、哑铃、踏板。
    private func drawFront(
        _ gear: ExerciseMotion.Gear, arm: (joint: CGPoint, end: CGPoint), leg: (joint: CGPoint, end: CGPoint),
        pose: FigurePose, shoulder: CGPoint, _ context: inout GraphicsContext
    ) {
        switch gear {
        case .barbell(let at): plate(at: anchor(at, arm: arm, pose: pose, shoulder: shoulder), &context)
        case .smith: plate(at: arm.end, &context)
        case .dumbbell: dumbbell(at: arm.end, &context)
        case .cable, .cableBar: circle(arm.end, 3, colors.gear, &context)
        case .lever(_, let at):
            let point = anchor(at, arm: arm, pose: pose, shoulder: shoulder)
            if at == .hand { circle(point, 3.4, colors.gear, &context) } else {
                stroke([point.moved(pose.lean - 90, 4), point.moved(pose.lean + 90, 4)], colors.gear, 5, &context)
            }
        case .platform:
            let angle = atan2(leg.end.y - leg.joint.y, leg.end.x - leg.joint.x) * 180 / .pi
            let center = leg.end.moved(angle, 5)
            stroke([center.moved(angle - 90, 11), center.moved(angle + 90, 11)], colors.gear, 4, &context)
        case .roller(let front):
            let angle = atan2(leg.end.y - leg.joint.y, leg.end.x - leg.joint.x) * 180 / .pi
            circle(leg.joint.mixed(with: leg.end, 0.82).moved(angle + (front ? -90 : 90), 6.5), 3.8, colors.gear, &context)
        case .kneePads: break
        }
    }

    private func plate(at point: CGPoint, _ context: inout GraphicsContext) {
        circle(point, 9, colors.gear, &context)
        circle(point, 6.2, colors.fixture, &context)
        circle(point, 2.4, colors.gear, &context)
    }

    private func dumbbell(at point: CGPoint, _ context: inout GraphicsContext) {
        stroke([CGPoint(x: point.x - 5, y: point.y), CGPoint(x: point.x + 5, y: point.y)], colors.gear, 2.4, &context)
        for dx in [-5.0, 5.0] {
            stroke([CGPoint(x: point.x + dx, y: point.y - 2.4), CGPoint(x: point.x + dx, y: point.y + 2.4)], colors.gear, 3.6, &context)
        }
    }

    // MARK: - 笔画

    private func foot(_ ankle: CGPoint, from knee: CGPoint, toe: CGPoint?, _ color: Color, _ context: inout GraphicsContext) {
        let angle = atan2(ankle.y - knee.y, ankle.x - knee.x) * 180 / .pi
        // 站着时平放，腿抬起来时和小腿垂直。
        let end = toe ?? (ankle.y > 80 ? CGPoint(x: ankle.x + 7, y: max(ankle.y, 90)) : ankle.moved(angle - 80, 6.5))
        stroke([ankle, end], color, 5, &context)
    }

    private func limb(_ points: [CGPoint], _ color: Color, _ width: CGFloat, _ context: inout GraphicsContext, outlined: Bool = false) {
        if outlined {
            context.blendMode = .destinationOut
            stroke(points, .black, width + 2.6, &context)
            context.blendMode = .normal
        }
        stroke(points, color, width, &context)
    }

    private func stroke(_ points: [CGPoint], _ color: Color, _ width: CGFloat, _ context: inout GraphicsContext) {
        var path = Path()
        path.addLines(points)
        context.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round))
    }

    private func circle(_ center: CGPoint, _ radius: CGFloat, _ color: Color, _ context: inout GraphicsContext, outlined: Bool = false) {
        func disc(_ r: CGFloat) -> Path { Path(ellipseIn: CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2)) }
        if outlined {
            context.blendMode = .destinationOut
            context.fill(disc(radius + 1.4), with: .color(.black))
            context.blendMode = .normal
        }
        context.fill(disc(radius), with: .color(color))
    }
}

private extension FigurePose.Limb {
    /// 正面看时另一侧左右对称。
    func mirrored(around x: CGFloat) -> Self {
        func flip(_ point: CGPoint) -> CGPoint { CGPoint(x: 2 * x - point.x, y: point.y) }
        return switch self {
        case let .reach(point, bend): .reach(flip(point), bend: -bend)
        case let .rel(dx, dy, bend): .rel(-dx, dy, bend: -bend)
        case let .angles(a, b): .angles(180 - a, 180 - b)
        case let .joints(a, b): .joints(flip(a), flip(b))
        }
    }
}
