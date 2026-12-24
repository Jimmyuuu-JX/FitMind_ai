import CoreMotion
import SwiftUI

/// 休息时涨起来的水。水面的位置就是休息走了多少，跟着手机倾斜晃动。
struct WaterShape: Shape {
    /// 0 是空，1 是满。
    var level: Double
    var phase: Double
    var amplitude: Double
    /// 水面倾斜的角度，弧度。
    var tilt: Double
    /// 水要漫到底部安全区下面。
    var bottomInset: CGFloat

    func path(in rect: CGRect) -> Path {
        guard level > 0 else { return Path() }
        let bottom = rect.maxY + bottomInset
        let surface = bottom - (rect.height + bottomInset + CGFloat(amplitude) * 2) * level
        let slope = tan(max(-0.35, min(0.35, tilt)))
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: bottom))
        for x in stride(from: rect.minX, through: rect.maxX + 6, by: 6) {
            let along = Double(x / max(rect.width, 1))
            let wave = sin(along * 5.2 + phase) + 0.45 * sin(along * 9.7 - phase * 1.4)
            path.addLine(to: CGPoint(x: x, y: surface + amplitude * wave + (x - rect.midX) * slope))
        }
        path.addLine(to: CGPoint(x: rect.maxX, y: bottom))
        path.closeSubpath()
        return path
    }
}

/// 读手机的倾斜，算出水面跟着晃的角度：像弹簧一样追过去，会冲过头再荡回来。
@MainActor
final class Slosh {
    private let motion = CMMotionManager()
    private var angle = 0.0
    private var speed = 0.0
    private var last: Date?

    func start() {
        guard motion.isDeviceMotionAvailable, !motion.isDeviceMotionActive else { return }
        motion.deviceMotionUpdateInterval = 1.0 / 30
        motion.startDeviceMotionUpdates()
    }

    func stop() {
        motion.stopDeviceMotionUpdates()
        last = nil
    }

    func tilt(at now: Date) -> Double {
        let elapsed = min(0.05, last.map { now.timeIntervalSince($0) } ?? 0)
        last = now
        guard let gravity = motion.deviceMotion?.gravity else { return 0 }
        // 平放时左右方向没有意义，水面保持水平。
        let upright = min(1, (gravity.x * gravity.x + gravity.y * gravity.y).squareRoot() * 1.4)
        let target = -atan2(gravity.x, -gravity.y) * upright
        speed += ((target - angle) * 60 - speed * 5) * elapsed
        angle += speed * elapsed
        return angle
    }
}
