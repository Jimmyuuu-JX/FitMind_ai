import CoreGraphics

/// 动作图里的小人。画布 100×100，y 向下，地面在 92。角度 0 向右、90 向下。
struct FigurePose {
    /// 一条手臂或一条腿怎么定位。
    enum Limb {
        /// 手或脚到这个点，中间关节自己算；`bend` 正负决定往哪边弯。
        case reach(CGPoint, bend: Double)
        /// 相对肩或髋的位移，跟着身体走。
        case rel(CGFloat, CGFloat, bend: Double)
        /// 上下两段各朝哪个方向。
        case angles(Double, Double)
        /// 关节直接给定，用在正面看有透视的地方。
        case joints(CGPoint, CGPoint)
    }

    var hip: CGPoint
    /// 躯干朝哪边倒：0 直立，正数前倾，-90 仰卧（头在左）。
    var lean: Double
    var arm: Limb
    var leg: Limb
    /// 另一侧和这侧不同时才写。
    var otherArm: Limb?
    var otherLeg: Limb?
    /// 正面看时躯干画多长；俯身会变短。
    var torso: CGFloat = 26
    /// 脚尖固定在哪（提踵时脚跟离地）；空就是平放。
    var toe: CGPoint?

    func mixed(with other: FigurePose, _ t: Double) -> FigurePose {
        FigurePose(
            hip: hip.mixed(with: other.hip, t), lean: lean.mixed(with: other.lean, t),
            arm: arm.mixed(with: other.arm, t), leg: leg.mixed(with: other.leg, t),
            otherArm: otherArm.flatMap { mine in other.otherArm.map { mine.mixed(with: $0, t) } },
            otherLeg: otherLeg.flatMap { mine in other.otherLeg.map { mine.mixed(with: $0, t) } },
            torso: torso + (other.torso - torso) * t,
            toe: toe.flatMap { mine in other.toe.map { mine.mixed(with: $0, t) } }
        )
    }
}

extension FigurePose.Limb {
    func mixed(with other: Self, _ t: Double) -> Self {
        switch (self, other) {
        case let (.reach(a, bend), .reach(b, _)): .reach(a.mixed(with: b, t), bend: bend)
        case let (.rel(ax, ay, bend), .rel(bx, by, _)): .rel(ax + (bx - ax) * t, ay + (by - ay) * t, bend: bend)
        case let (.angles(a1, a2), .angles(b1, b2)): .angles(a1.mixed(with: b1, t), a2.mixed(with: b2, t))
        case let (.joints(a1, a2), .joints(b1, b2)): .joints(a1.mixed(with: b1, t), a2.mixed(with: b2, t))
        default: t < 0.5 ? self : other
        }
    }

    /// 从肩或髋出发，算出中间关节和末端。
    func solved(from root: CGPoint, upper: CGFloat, lower: CGFloat) -> (joint: CGPoint, end: CGPoint) {
        switch self {
        case let .joints(joint, end): return (joint, end)
        case let .angles(first, second):
            let joint = root.moved(first, upper)
            return (joint, joint.moved(second, lower))
        case let .rel(x, y, bend):
            return Self.reach(CGPoint(x: root.x + x, y: root.y + y), bend: bend).solved(from: root, upper: upper, lower: lower)
        case let .reach(target, bend):
            let dx = target.x - root.x, dy = target.y - root.y
            let distance = max(0.01, hypot(dx, dy))
            let reach = min(max(distance, abs(upper - lower) + 0.5), upper + lower - 0.2)
            let ux = dx / distance, uy = dy / distance
            let along = (upper * upper - lower * lower + reach * reach) / (2 * reach)
            let off = max(0, upper * upper - along * along).squareRoot() * bend
            return (
                CGPoint(x: root.x + ux * along - uy * off, y: root.y + uy * along + ux * off),
                CGPoint(x: root.x + ux * reach, y: root.y + uy * reach)
            )
        }
    }
}

extension CGPoint {
    func mixed(with other: CGPoint, _ t: Double) -> CGPoint { CGPoint(x: x + (other.x - x) * t, y: y + (other.y - y) * t) }

    func moved(_ degrees: Double, _ length: CGFloat) -> CGPoint {
        CGPoint(x: x + cos(degrees * .pi / 180) * length, y: y + sin(degrees * .pi / 180) * length)
    }
}

extension Double {
    func mixed(with other: Double, _ t: Double) -> Double { self + (other - self) * t }
}

/// 一个动作：从哪到哪、手里拿什么、周围有什么。
struct ExerciseMotion {
    enum View { case side, front }

    /// 重量或拉手，跟着身体的某一处动。
    enum Gear {
        case barbell(At = .hand)
        case dumbbell
        /// 绳索从这里拉过来。
        case cable(CGPoint)
        /// 正面看的横杆，中间连着绳索。
        case cableBar(CGPoint)
        /// 固定器械的摆臂，绕这个点转。
        case lever(CGPoint, At = .hand)
        /// 史密斯机：杠铃加竖直滑轨。
        case smith
        /// 脚踩的踏板。
        case platform
        /// 压在脚踝前或后的滚筒。
        case roller(front: Bool)
        /// 正面看，膝盖外侧或内侧的挡板。
        case kneePads(outside: Bool)
    }

    enum At { case hand, shoulders, hip, elbow, back }

    var view = View.side
    /// 动作的起点和终点，来回循环。
    var from: FigurePose
    var to: FigurePose
    var gear: [Gear] = []
    /// 凳子、靠背、杠子这些不动的东西，每条是一根粗线。
    var fixtures: [[CGPoint]] = []
    /// 举过头顶的动作缩小一点才放得下。
    var scale: CGFloat = 1
}
