import CoreGraphics

private func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x, y: y) }

/// 每个动作的画法，键是动作库的 `code`。新增动作时在这里补一条，`FigureTests` 会查漏。
extension ExerciseMotion {
    static let all: [String: ExerciseMotion] = squats.merging(hinges) { $1 }.merging(legs) { $1 }.merging(presses) { $1 }
        .merging(flies) { $1 }.merging(rows) { $1 }.merging(pulls) { $1 }.merging(shoulders) { $1 }
        .merging(biceps) { $1 }.merging(triceps) { $1 }.merging(core) { $1 }

    // MARK: - 蹲

    private static func squat(_ arm: FigurePose.Limb, _ gear: [Gear], lean: Double = 32, fixtures: [[CGPoint]] = []) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(49, 51), lean: 5, arm: arm, leg: .reach(p(50, 90), bend: -1)),
            to: FigurePose(hip: p(36, 69), lean: lean, arm: arm, leg: .reach(p(50, 90), bend: -1)),
            gear: gear, fixtures: fixtures, scale: 0.95
        )
    }

    /// 背靠着斜板或摆臂往下蹲，脚在身前。
    private static func machineSquat(_ gear: [Gear], fixtures: [[CGPoint]]) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(42, 53), lean: -20, arm: .rel(6, 3, bend: 1), leg: .reach(p(62, 85), bend: -1)),
            to: FigurePose(hip: p(47, 69), lean: -20, arm: .rel(6, 3, bend: 1), leg: .reach(p(62, 85), bend: -1)),
            gear: gear, fixtures: fixtures, scale: 0.95
        )
    }

    private static let squats: [String: ExerciseMotion] = [
        "barbell_back_squat": squat(.rel(-1, 3, bend: 1), [.barbell(.shoulders)]),
        "barbell_front_squat": squat(.angles(5, 195), [.barbell()], lean: 18),
        "zercher_squat": squat(.angles(75, -25), [.barbell(.elbow)], lean: 22),
        "machine_squat": squat(.rel(5, 1, bend: 1), [.lever(p(4, 40), .shoulders)], lean: 24),
        "hack_squat_machine": machineSquat([], fixtures: [[p(24, 22), p(42, 82)], [p(54, 92), p(76, 84)]]),
        "pendulum_squat": machineSquat([.lever(p(74, 6), .back)], fixtures: [[p(54, 92), p(76, 84)], [p(74, 6), p(92, 92)]]),
        "leg_press_machine": ExerciseMotion(
            from: FigurePose(hip: p(34, 74), lean: -50, arm: .rel(14, 20, bend: 1), leg: .reach(p(56, 54), bend: -1)),
            to: FigurePose(hip: p(34, 74), lean: -50, arm: .rel(14, 20, bend: 1), leg: .reach(p(68, 54), bend: -1)),
            gear: [.platform], fixtures: [[p(7, 60), p(29, 84)], [p(29, 84), p(42, 84)], [p(52, 88), p(92, 44)]]
        ),
        "bulgarian_split_squat": ExerciseMotion(
            from: FigurePose(hip: p(46, 53), lean: 6, arm: .angles(92, 88), leg: .reach(p(58, 90), bend: -1), otherLeg: .reach(p(18, 72), bend: -1)),
            to: FigurePose(hip: p(42, 68), lean: 16, arm: .angles(92, 88), leg: .reach(p(58, 90), bend: -1), otherLeg: .reach(p(18, 72), bend: -1)),
            gear: [.dumbbell], fixtures: [[p(6, 79), p(26, 79)], [p(10, 79), p(10, 92)], [p(22, 79), p(22, 92)]], scale: 0.95
        ),
        "lunge": ExerciseMotion(
            from: FigurePose(hip: p(46, 55), lean: 2, arm: .angles(92, 88), leg: .reach(p(62, 90), bend: -1), otherLeg: .reach(p(28, 88), bend: -1)),
            to: FigurePose(hip: p(46, 69), lean: 4, arm: .angles(92, 88), leg: .reach(p(62, 90), bend: -1), otherLeg: .reach(p(22, 87), bend: -1)),
            gear: [.dumbbell], scale: 0.95
        ),
    ]

    // MARK: - 髋

    private static let standing = FigurePose(hip: p(50, 51), lean: 0, arm: .angles(86, 84), leg: .reach(p(50, 90), bend: -1))

    private static func hinge(hip: CGPoint, lean: Double, hand: CGPoint, fixtures: [[CGPoint]] = []) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: hip, lean: lean, arm: .reach(hand, bend: 1), leg: .reach(p(50, 90), bend: -1)),
            to: FigurePose(hip: p(49, 51), lean: 0, arm: .reach(p(54, 51.5), bend: 1), leg: .reach(p(50, 90), bend: -1)),
            gear: [.barbell()], fixtures: fixtures, scale: 0.95
        )
    }

    private static func hipThrust(_ gear: [Gear]) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(49, 79), lean: -52, arm: .rel(18, 14, bend: 1), leg: .reach(p(70, 89), bend: -1)),
            to: FigurePose(hip: p(53, 64), lean: -88, arm: .rel(24, 0, bend: 1), leg: .reach(p(70, 89), bend: -1)),
            gear: gear, fixtures: [[p(14, 71), p(30, 71)], [p(18, 71), p(18, 92)], [p(27, 71), p(27, 92)]]
        )
    }

    private static let hinges: [String: ExerciseMotion] = [
        "deadlift_barbell": hinge(hip: p(34, 67), lean: 56, hand: p(55, 80)),
        "rack_pull": hinge(hip: p(37, 58), lean: 44, hand: p(55, 65), fixtures: [[p(46, 77), p(64, 77)], [p(64, 77), p(64, 92)], [p(46, 77), p(46, 92)]]),
        "romanian_deadlift_barbell": hinge(hip: p(35, 56), lean: 72, hand: p(55, 74)),
        "single_leg_rdl_dumbbell": ExerciseMotion(
            from: FigurePose(hip: p(46, 54), lean: 84, arm: .angles(92, 90), leg: .reach(p(50, 90), bend: -1), otherLeg: .angles(176, 180)),
            to: FigurePose(hip: p(49, 51), lean: 0, arm: .angles(88, 86), leg: .reach(p(50, 90), bend: -1), otherLeg: .angles(94, 110)),
            gear: [.dumbbell], scale: 0.95
        ),
        "hip_thrust_barbell": hipThrust([.barbell(.hip)]),
        "hip_thrust_machine": hipThrust([.lever(p(92, 86), .hip)]),
        "glute_kickback_machine": ExerciseMotion(
            from: FigurePose(hip: p(46, 52), lean: 40, arm: .reach(p(78, 46), bend: 1), leg: .angles(60, 120), otherLeg: .reach(p(48, 90), bend: -1)),
            to: FigurePose(hip: p(46, 52), lean: 40, arm: .reach(p(78, 46), bend: 1), leg: .angles(130, 150), otherLeg: .reach(p(48, 90), bend: -1)),
            gear: [.platform], fixtures: [[p(80, 40), p(80, 92)], [p(66, 54), p(80, 62)]], scale: 0.95
        ),
        "back_extension_machine": ExerciseMotion(
            from: FigurePose(hip: p(42, 66), lean: 48, arm: .rel(-2, 12, bend: 1), leg: .reach(p(68, 88), bend: -1)),
            to: FigurePose(hip: p(42, 66), lean: -18, arm: .rel(9, 10, bend: 1), leg: .reach(p(68, 88), bend: -1)),
            gear: [.lever(p(30, 74), .back)], fixtures: [[p(32, 75), p(54, 75)], [p(40, 75), p(40, 92)]]
        ),
    ]

    // MARK: - 腿的单关节

    private static func knees(from a: CGFloat, to b: CGFloat, outside: Bool) -> ExerciseMotion {
        func pose(_ x: CGFloat) -> FigurePose {
            FigurePose(hip: p(50, 58), lean: 0, arm: .joints(p(65, 46), p(62, 58)), leg: .joints(p(50 + x, 68), p(50 + x * 0.95, 88)))
        }
        return ExerciseMotion(view: .front, from: pose(a), to: pose(b), gear: [.kneePads(outside: outside)], fixtures: [[p(34, 66), p(66, 66)], [p(50, 66), p(50, 92)], [p(38, 26), p(38, 58)], [p(62, 26), p(62, 58)]])
    }

    private static let legs: [String: ExerciseMotion] = [
        "leg_extension_machine": ExerciseMotion(
            from: FigurePose(hip: p(36, 60), lean: -10, arm: .rel(6, 24, bend: 1), leg: .angles(2, 100)),
            to: FigurePose(hip: p(36, 60), lean: -10, arm: .rel(6, 24, bend: 1), leg: .angles(2, 8)),
            gear: [.roller(front: true)], fixtures: [[p(26, 69), p(54, 69)], [p(20, 36), p(26, 69)], [p(38, 69), p(38, 92)]]
        ),
        "leg_curl_machine": ExerciseMotion(
            from: FigurePose(hip: p(50, 58), lean: 88, arm: .rel(4, 16, bend: -1), leg: .angles(176, 178)),
            to: FigurePose(hip: p(50, 58), lean: 88, arm: .rel(4, 16, bend: -1), leg: .angles(176, 285)),
            gear: [.roller(front: false)], fixtures: [[p(30, 68), p(82, 68)], [p(38, 68), p(38, 92)], [p(74, 68), p(74, 92)]], scale: 0.95
        ),
        "standing_calf_raise_machine": ExerciseMotion(
            from: FigurePose(hip: p(48, 50), lean: 0, arm: .rel(6, 3, bend: 1), leg: .reach(p(48, 89), bend: -1), toe: p(56, 85)),
            to: FigurePose(hip: p(50, 41), lean: 0, arm: .rel(6, 3, bend: 1), leg: .reach(p(50, 79), bend: -1), toe: p(56, 85)),
            gear: [.lever(p(8, 30), .shoulders)], fixtures: [[p(54, 90), p(68, 90)]], scale: 0.92
        ),
        "hip_abduction_machine": knees(from: 6, to: 19, outside: true),
        "hip_adduction_machine": knees(from: 19, to: 6, outside: false),
    ]

    // MARK: - 推胸

    private static let flatBench = [[p(20, 69), p(66, 69)], [p(28, 69), p(28, 92)], [p(58, 69), p(58, 92)]]
    private static let inclineBench = [[p(23, 47), p(48, 76)], [p(48, 76), p(66, 76)], [p(34, 62), p(34, 92)], [p(60, 76), p(60, 92)]]

    private static func bench(_ gear: Gear) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(60, 61), lean: -90, arm: .reach(p(38, 52), bend: 1), leg: .reach(p(82, 90), bend: -1)),
            to: FigurePose(hip: p(60, 61), lean: -90, arm: .reach(p(35, 35), bend: 1), leg: .reach(p(82, 90), bend: -1)),
            gear: [gear], fixtures: flatBench
        )
    }

    private static func inclinePress(_ gear: Gear) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(56, 68), lean: -46, arm: .reach(p(46, 44), bend: 1), leg: .reach(p(80, 90), bend: -1)),
            to: FigurePose(hip: p(56, 68), lean: -46, arm: .reach(p(42, 24), bend: 1), leg: .reach(p(80, 90), bend: -1)),
            gear: [gear], fixtures: inclineBench
        )
    }

    private static let chair = [[p(30, 36), p(30, 74)], [p(30, 74), p(52, 74)], [p(40, 74), p(40, 92)]]

    /// 坐着往前或往上推的固定器械。
    private static func seatedPress(from a: CGPoint, to b: CGPoint, _ gear: [Gear], scale: CGFloat = 1) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(39, 65), lean: 0, arm: .reach(a, bend: 1), leg: .reach(p(62, 90), bend: -1)),
            to: FigurePose(hip: p(39, 65), lean: 0, arm: .reach(b, bend: 1), leg: .reach(p(62, 90), bend: -1)),
            gear: gear, fixtures: chair, scale: scale
        )
    }

    private static func pushUp(otherArm: FigurePose.Limb? = nil) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(48, 80), lean: 84, arm: .reach(p(74, 90), bend: 1), leg: .reach(p(9, 85), bend: -1), otherArm: otherArm, toe: p(9, 91)),
            to: FigurePose(hip: p(47, 71), lean: 69, arm: .reach(p(74, 90), bend: 1), leg: .reach(p(9, 85), bend: -1), otherArm: otherArm, toe: p(9, 91))
        )
    }

    private static let presses: [String: ExerciseMotion] = [
        "bench_press_barbell": bench(.barbell()),
        "bench_press_dumbbell": bench(.dumbbell),
        "close_grip_bench_press": bench(.barbell()),
        "smith_bench_press": bench(.smith),
        "incline_bench_press_barbell": inclinePress(.barbell()),
        "incline_bench_press_dumbbell": inclinePress(.dumbbell),
        "smith_incline_bench_press": inclinePress(.smith),
        "machine_chest_press": seatedPress(from: p(47, 46), to: p(65, 44), [.lever(p(76, 8))]),
        "incline_machine_chest_press": seatedPress(from: p(46, 40), to: p(60, 24), [.lever(p(80, 84))]),
        "decline_machine_chest_press": seatedPress(from: p(47, 47), to: p(62, 54), [.lever(p(72, 8))]),
        "push_up_bodyweight": pushUp(),
        "archer_push_up": pushUp(otherArm: .reach(p(97, 89), bend: 1)),
        "dip_bodyweight": ExerciseMotion(
            from: FigurePose(hip: p(43, 62), lean: 22, arm: .reach(p(54, 52), bend: 1), leg: .angles(70, 160)),
            to: FigurePose(hip: p(49, 51), lean: 6, arm: .reach(p(54, 52), bend: 1), leg: .angles(80, 160)),
            fixtures: [[p(50, 56), p(76, 56)], [p(72, 56), p(72, 92)]]
        ),
    ]

    // MARK: - 夹胸和反向飞鸟

    /// 正面坐着，两手从一处划到另一处。
    private static func seatedFly(from a: CGPoint, to b: CGPoint, _ gear: [Gear]) -> ExerciseMotion {
        func pose(_ hand: CGPoint) -> FigurePose {
            // 往身前伸的手臂在正面看会变短，肘放在肩和手之间。
            let elbow = p((59 + hand.x) / 2 + 3, (33 + hand.y) / 2 + 1)
            return FigurePose(hip: p(50, 58), lean: 0, arm: .joints(elbow, hand), leg: .joints(p(61, 68), p(60, 88)))
        }
        return ExerciseMotion(view: .front, from: pose(a), to: pose(b), gear: gear, fixtures: [[p(36, 66), p(64, 66)], [p(50, 66), p(50, 92)]])
    }

    /// 俯身，正面看：躯干变短，手从身下往两侧抬。
    private static func bentFly(_ gear: [Gear]) -> ExerciseMotion {
        func pose(_ elbow: CGPoint, _ hand: CGPoint) -> FigurePose {
            FigurePose(hip: p(50, 44), lean: 0, arm: .joints(elbow, hand), leg: .joints(p(57, 66), p(57, 88)), torso: 6)
        }
        return ExerciseMotion(view: .front, from: pose(p(60, 53), p(55, 66)), to: pose(p(73, 40), p(86, 38)), gear: gear)
    }

    private static let flies: [String: ExerciseMotion] = [
        "cable_fly": ExerciseMotion(
            view: .front,
            from: FigurePose(hip: p(50, 52), lean: 0, arm: .joints(p(72, 30), p(85, 24)), leg: .reach(p(58, 89), bend: -0.2)),
            to: FigurePose(hip: p(50, 52), lean: 0, arm: .joints(p(65, 40), p(53, 47)), leg: .reach(p(58, 89), bend: -0.2)),
            gear: [.cable(p(96, 8))], scale: 0.95
        ),
        "chest_fly_machine": seatedFly(from: p(85, 34), to: p(53, 38), [.lever(p(68, 4))]),
        "rear_delt_fly_machine": seatedFly(from: p(54, 38), to: p(85, 34), [.lever(p(68, 4))]),
        "dumbbell_rear_delt_fly": bentFly([.dumbbell]),
        "cable_rear_delt_fly": bentFly([.cable(p(8, 88))]),
        "face_pull_cable": ExerciseMotion(
            from: FigurePose(hip: p(42, 52), lean: -4, arm: .reach(p(66, 27), bend: -1), leg: .reach(p(44, 90), bend: -1), otherLeg: .reach(p(34, 89), bend: -1)),
            to: FigurePose(hip: p(41, 52), lean: -8, arm: .joints(p(26, 24), p(41, 17)), leg: .reach(p(44, 90), bend: -1), otherLeg: .reach(p(34, 89), bend: -1)),
            gear: [.cable(p(94, 22))], scale: 0.95
        ),
    ]

    // MARK: - 划船

    private static func bentRow(_ gear: Gear, otherArm: FigurePose.Limb? = nil, fixtures: [[CGPoint]] = []) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(35, 55), lean: 62, arm: .reach(p(60, 69), bend: 1), leg: .reach(p(44, 90), bend: -1), otherArm: otherArm),
            to: FigurePose(hip: p(35, 55), lean: 62, arm: .reach(p(48, 55), bend: 1), leg: .reach(p(44, 90), bend: -1), otherArm: otherArm),
            gear: [gear], fixtures: fixtures, scale: 0.98
        )
    }

    private static func cableRow(otherArm: FigurePose.Limb? = nil, anchor: CGPoint = p(94, 62)) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(34, 73), lean: 14, arm: .reach(p(64, 58), bend: 1), leg: .reach(p(68, 74), bend: -1), otherArm: otherArm),
            to: FigurePose(hip: p(34, 73), lean: -6, arm: .reach(p(41, 61), bend: 1), leg: .reach(p(68, 74), bend: -1), otherArm: otherArm),
            gear: [.cable(anchor)], fixtures: [[p(18, 82), p(50, 82)], [p(74, 64), p(78, 86)], [p(26, 82), p(26, 92)]]
        )
    }

    /// 坐着、胸口顶住垫子往回拉。
    private static func machineRow(from a: CGPoint, to b: CGPoint, pivot: CGPoint) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(36, 66), lean: 6, arm: .reach(a, bend: 1), leg: .reach(p(58, 90), bend: -1)),
            to: FigurePose(hip: p(36, 66), lean: 6, arm: .reach(b, bend: 1), leg: .reach(p(58, 90), bend: -1)),
            gear: [.lever(pivot)], fixtures: [[p(26, 75), p(48, 75)], [p(36, 75), p(36, 92)], [p(51, 46), p(51, 62)]]
        )
    }

    private static let rows: [String: ExerciseMotion] = [
        "barbell_row": bentRow(.barbell()),
        "dumbbell_row": bentRow(.dumbbell, otherArm: .reach(p(68, 72), bend: 1), fixtures: [[p(60, 77), p(92, 77)], [p(66, 77), p(66, 92)], [p(86, 77), p(86, 92)]]),
        "t_bar_row": bentRow(.lever(p(6, 90)), fixtures: []),
        "chest_supported_row": ExerciseMotion(
            from: FigurePose(hip: p(34, 60), lean: 48, arm: .reach(p(62, 67), bend: 1), leg: .reach(p(30, 89), bend: -1)),
            to: FigurePose(hip: p(34, 60), lean: 48, arm: .reach(p(48, 57), bend: 1), leg: .reach(p(30, 89), bend: -1)),
            gear: [.lever(p(86, 88))], fixtures: [[p(42, 68), p(60, 52)], [p(48, 64), p(48, 92)]]
        ),
        "seal_row": ExerciseMotion(
            from: FigurePose(hip: p(46, 48), lean: 90, arm: .reach(p(72, 74), bend: 1), leg: .angles(178, 180)),
            to: FigurePose(hip: p(46, 48), lean: 90, arm: .reach(p(66, 60), bend: 1), leg: .angles(178, 180)),
            gear: [.barbell()], fixtures: [[p(24, 57), p(80, 57)], [p(32, 57), p(32, 92)], [p(56, 57), p(56, 92)]], scale: 0.95
        ),
        "seated_cable_row": cableRow(),
        "wide_grip_seated_row": cableRow(anchor: p(94, 52)),
        "single_arm_seated_row": cableRow(otherArm: .rel(10, 22, bend: 1)),
        "machine_row": machineRow(from: p(64, 48), to: p(43, 51), pivot: p(78, 88)),
        "machine_high_row": machineRow(from: p(60, 24), to: p(43, 45), pivot: p(88, 6)),
    ]

    // MARK: - 下拉和引体

    private static func pullUp(_ grip: CGFloat) -> ExerciseMotion {
        func pose(_ y: CGFloat, bend: Double) -> FigurePose {
            FigurePose(hip: p(50, y + 26), lean: 0, arm: .reach(p(50 + grip, 10), bend: bend), leg: .joints(p(56, y + 45), p(54, y + 58)))
        }
        return ExerciseMotion(view: .front, from: pose(35, bend: 1), to: pose(20, bend: 1), fixtures: [[p(18, 7), p(82, 7)]])
    }

    private static func pulldown(_ grip: CGFloat, _ gear: Gear = .cableBar(p(50, 0)), otherArm: Bool = false) -> ExerciseMotion {
        func pose(_ arm: FigurePose.Limb) -> FigurePose {
            FigurePose(
                hip: p(50, 62), lean: 0, arm: arm, leg: .joints(p(61, 71), p(60, 89)),
                otherArm: otherArm ? .joints(p(34, 50), p(36, 62)) : nil
            )
        }
        // 窄握时肘往下收到身侧，宽握时往两边打开。
        let (start, end): (FigurePose.Limb, FigurePose.Limb) = grip > 14
            ? (.reach(p(50 + grip, 12), bend: 1), .reach(p(50 + grip * 0.95, 35), bend: 1))
            : (.joints(p(59 + grip * 0.35, 24), p(50 + grip, 12)), .joints(p(66, 50), p(50 + grip, 38)))
        return ExerciseMotion(
            view: .front, from: pose(start), to: pose(end), gear: [gear],
            fixtures: [[p(36, 70), p(64, 70)], [p(50, 70), p(50, 92)]]
        )
    }

    private static let pulls: [String: ExerciseMotion] = [
        "pull_up_bodyweight": pullUp(22),
        "chin_up_bodyweight": pullUp(9),
        "lat_pulldown_cable": pulldown(22),
        "close_grip_lat_pulldown": pulldown(5),
        "reverse_grip_lat_pulldown": pulldown(10),
        "single_arm_lat_pulldown": pulldown(12, .cable(p(62, 0)), otherArm: true),
        "machine_pulldown": pulldown(18, .lever(p(94, 4))),
        "straight_arm_pulldown_cable": ExerciseMotion(
            from: FigurePose(hip: p(38, 54), lean: 26, arm: .angles(-22, -14), leg: .reach(p(44, 90), bend: -1)),
            to: FigurePose(hip: p(39, 53), lean: 18, arm: .angles(82, 76), leg: .reach(p(44, 90), bend: -1)),
            gear: [.cable(p(94, 4))], scale: 0.95
        ),
        "dumbbell_pullover": ExerciseMotion(
            from: FigurePose(hip: p(62, 61), lean: -90, arm: .angles(212, 206), leg: .reach(p(84, 90), bend: -1)),
            to: FigurePose(hip: p(62, 61), lean: -90, arm: .angles(276, 268), leg: .reach(p(84, 90), bend: -1)),
            gear: [.dumbbell], fixtures: [[p(22, 69), p(68, 69)], [p(30, 69), p(30, 92)], [p(60, 69), p(60, 92)]]
        ),
    ]

    // MARK: - 肩

    /// 正面看，站着，两手从一处到另一处。
    private static func frontal(
        _ a: FigurePose.Limb, _ b: FigurePose.Limb, _ gear: [Gear], otherArm: FigurePose.Limb? = nil, scale: CGFloat = 0.92
    ) -> ExerciseMotion {
        func pose(_ arm: FigurePose.Limb) -> FigurePose {
            FigurePose(hip: p(50, 52), lean: 0, arm: arm, leg: .reach(p(57, 89), bend: -0.2), otherArm: otherArm)
        }
        return ExerciseMotion(view: .front, from: pose(a), to: pose(b), gear: gear, scale: scale)
    }

    private static func frontalSeated(_ a: FigurePose.Limb, _ b: FigurePose.Limb, _ gear: [Gear]) -> ExerciseMotion {
        func pose(_ arm: FigurePose.Limb) -> FigurePose {
            FigurePose(hip: p(50, 60), lean: 0, arm: arm, leg: .joints(p(61, 70), p(60, 89)))
        }
        return ExerciseMotion(view: .front, from: pose(a), to: pose(b), gear: gear, fixtures: [[p(36, 69), p(64, 69)], [p(50, 69), p(50, 92)]])
    }

    /// 正面推举：手在肩边，推到头顶。
    private static func racked(_ dx: CGFloat, top: CGFloat) -> (FigurePose.Limb, FigurePose.Limb) {
        (.rel(dx, -7, bend: 1), .rel(top, -26, bend: 1))
    }

    private static let shoulders: [String: ExerciseMotion] = [
        "shoulder_press_barbell": frontal(racked(8, top: 5).0, racked(8, top: 5).1, [.barbell()], scale: 0.86),
        "shoulder_press_dumbbell": frontal(racked(9, top: 1).0, racked(9, top: 1).1, [.dumbbell], scale: 0.86),
        "arnold_press": frontal(.joints(p(62, 40), p(56, 29)), .rel(1, -26, bend: 1), [.dumbbell], scale: 0.86),
        "seated_dumbbell_shoulder_press": frontalSeated(racked(9, top: 1).0, racked(9, top: 1).1, [.dumbbell]),
        "machine_shoulder_press": seatedPress(from: p(47, 34), to: p(43, 14), [.lever(p(84, 30))]),
        "smith_shoulder_press": seatedPress(from: p(46, 34), to: p(45, 14), [.smith]),
        "lateral_raise_dumbbell": frontal(.angles(76, 80), .angles(2, 4), [.dumbbell]),
        "cable_lateral_raise": frontal(.angles(100, 104), .angles(2, 4), [.cable(p(8, 88))], otherArm: .joints(p(30, 38), p(40, 50))),
        "machine_lateral_raise": frontalSeated(.angles(76, 10), .angles(4, -4), [.lever(p(60, 8))]),
        "dumbbell_around_the_world": frontal(.angles(84, 80), .angles(-68, -76), [.dumbbell], scale: 0.86),
        "barbell_upright_row": frontal(.joints(p(63, 40), p(55, 53)), .joints(p(73, 21), p(56, 29)), [.barbell()]),
        "dumbbell_upright_row": frontal(.joints(p(63, 40), p(57, 53)), .joints(p(73, 21), p(58, 29)), [.dumbbell]),
        "front_raise_dumbbell": ExerciseMotion(
            from: standing, to: FigurePose(hip: p(50, 51), lean: -2, arm: .angles(-2, -4), leg: .reach(p(50, 90), bend: -1)),
            gear: [.dumbbell], scale: 0.95
        ),
    ]

    // MARK: - 二头

    private static func curl(_ gear: Gear) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(47, 51), lean: 0, arm: .angles(94, 80), leg: .reach(p(48, 90), bend: -1)),
            to: FigurePose(hip: p(47, 51), lean: 0, arm: .angles(86, -48), leg: .reach(p(48, 90), bend: -1)),
            gear: [gear], scale: 0.95
        )
    }

    private static func preacher(_ gear: Gear) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(34, 66), lean: 14, arm: .angles(42, 30), leg: .reach(p(56, 90), bend: -1)),
            to: FigurePose(hip: p(34, 66), lean: 14, arm: .angles(42, -92), leg: .reach(p(56, 90), bend: -1)),
            gear: [gear], fixtures: [[p(24, 75), p(46, 75)], [p(34, 75), p(34, 92)], [p(46, 50), p(62, 64)], [p(58, 62), p(58, 92)]]
        )
    }

    private static let biceps: [String: ExerciseMotion] = [
        "barbell_curl": curl(.barbell()),
        "ez_bar_curl": curl(.barbell()),
        "dumbbell_curl": curl(.dumbbell),
        "hammer_curl_dumbbell": curl(.dumbbell),
        "cable_curl": curl(.cable(p(84, 90))),
        "preacher_curl": preacher(.barbell()),
        "machine_curl": preacher(.lever(p(56, 57))),
        "incline_dumbbell_curl": ExerciseMotion(
            from: FigurePose(hip: p(52, 69), lean: -36, arm: .angles(94, 84), leg: .reach(p(76, 90), bend: -1)),
            to: FigurePose(hip: p(52, 69), lean: -36, arm: .angles(88, -40), leg: .reach(p(76, 90), bend: -1)),
            gear: [.dumbbell], fixtures: [[p(27, 42), p(44, 77)], [p(44, 77), p(62, 77)], [p(34, 60), p(34, 92)], [p(56, 77), p(56, 92)]]
        ),
        "concentration_curl": ExerciseMotion(
            from: FigurePose(hip: p(32, 66), lean: 42, arm: .angles(84, 84), leg: .reach(p(56, 90), bend: -1)),
            to: FigurePose(hip: p(32, 66), lean: 42, arm: .angles(84, -46), leg: .reach(p(56, 90), bend: -1)),
            gear: [.dumbbell], fixtures: [[p(18, 75), p(42, 75)], [p(28, 75), p(28, 92)]]
        ),
    ]

    // MARK: - 三头

    private static func pushdown(otherArm: FigurePose.Limb? = nil) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(42, 52), lean: 10, arm: .angles(88, -34), leg: .reach(p(44, 90), bend: -1), otherArm: otherArm),
            to: FigurePose(hip: p(42, 52), lean: 10, arm: .angles(88, 82), leg: .reach(p(44, 90), bend: -1), otherArm: otherArm),
            gear: [.cable(p(68, 2))], scale: 0.95
        )
    }

    private static func overhead(_ gear: Gear) -> ExerciseMotion {
        ExerciseMotion(
            from: FigurePose(hip: p(50, 52), lean: 2, arm: .angles(-78, -205), leg: .reach(p(50, 90), bend: -1), otherLeg: .reach(p(40, 89), bend: -1)),
            to: FigurePose(hip: p(50, 52), lean: 2, arm: .angles(-78, -84), leg: .reach(p(50, 90), bend: -1), otherLeg: .reach(p(40, 89), bend: -1)),
            gear: [gear], scale: 0.84
        )
    }

    private static let triceps: [String: ExerciseMotion] = [
        "triceps_pushdown_cable": pushdown(),
        "single_arm_triceps_pushdown": pushdown(otherArm: .rel(4, 22, bend: 1)),
        "dumbbell_overhead_triceps_extension": overhead(.dumbbell),
        "cable_overhead_triceps_extension": overhead(.cable(p(6, 88))),
        "skull_crusher": ExerciseMotion(
            from: FigurePose(hip: p(62, 61), lean: -90, arm: .angles(-94, -196), leg: .reach(p(84, 90), bend: -1)),
            to: FigurePose(hip: p(62, 61), lean: -90, arm: .angles(-94, -90), leg: .reach(p(84, 90), bend: -1)),
            gear: [.barbell()], fixtures: [[p(22, 69), p(68, 69)], [p(30, 69), p(30, 92)], [p(60, 69), p(60, 92)]]
        ),
        "machine_triceps_extension": ExerciseMotion(
            from: FigurePose(hip: p(34, 66), lean: 6, arm: .angles(40, -70), leg: .reach(p(56, 90), bend: -1)),
            to: FigurePose(hip: p(34, 66), lean: 6, arm: .angles(40, 36), leg: .reach(p(56, 90), bend: -1)),
            gear: [.lever(p(48, 56))], fixtures: [[p(24, 75), p(46, 75)], [p(34, 75), p(34, 92)], [p(44, 52), p(58, 64)], [p(56, 63), p(56, 92)]]
        ),
    ]

    // MARK: - 核心

    private static func twist(_ x: CGFloat) -> FigurePose {
        FigurePose(
            hip: p(50, 76), lean: 0, arm: .joints(p(50 + x * 0.6 + 8, 62), p(50 + x, 66)), leg: .joints(p(62, 70), p(57, 87)),
            otherArm: .joints(p(50 + x * 0.6 - 8, 62), p(50 + x, 66))
        )
    }

    private static let core: [String: ExerciseMotion] = [
        "plank_bodyweight": ExerciseMotion(
            from: FigurePose(hip: p(46, 79), lean: 83, arm: .joints(p(71, 89), p(84, 90)), leg: .reach(p(8, 86), bend: -1), toe: p(8, 91)),
            to: FigurePose(hip: p(46, 77.5), lean: 82, arm: .joints(p(71, 89), p(84, 90)), leg: .reach(p(8, 86), bend: -1), toe: p(8, 91))
        ),
        "crunch": ExerciseMotion(
            from: FigurePose(hip: p(54, 85), lean: -90, arm: .rel(-9, -5, bend: -1), leg: .reach(p(78, 89), bend: -1)),
            to: FigurePose(hip: p(54, 85), lean: -58, arm: .rel(-4, -11, bend: -1), leg: .reach(p(78, 89), bend: -1))
        ),
        "machine_crunch": ExerciseMotion(
            from: FigurePose(hip: p(38, 65), lean: -6, arm: .rel(8, -7, bend: 1), leg: .reach(p(60, 90), bend: -1)),
            to: FigurePose(hip: p(38, 65), lean: 40, arm: .rel(10, 2, bend: 1), leg: .reach(p(60, 90), bend: -1)),
            gear: [.lever(p(24, 44))], fixtures: [[p(27, 42), p(29, 74)], [p(29, 74), p(50, 74)], [p(39, 74), p(39, 92)]]
        ),
        "cable_crunch": ExerciseMotion(
            from: FigurePose(hip: p(40, 68), lean: 14, arm: .rel(9, -7, bend: 1), leg: .joints(p(44, 88), p(26, 89))),
            to: FigurePose(hip: p(38, 68), lean: 84, arm: .rel(13, 5, bend: 1), leg: .joints(p(44, 88), p(26, 89))),
            gear: [.cable(p(78, 4))]
        ),
        "hanging_leg_raise": ExerciseMotion(
            from: FigurePose(hip: p(48, 58), lean: 0, arm: .reach(p(50, 6), bend: 1), leg: .angles(88, 92)),
            to: FigurePose(hip: p(46, 58), lean: -6, arm: .reach(p(50, 6), bend: 1), leg: .angles(-4, 4)),
            fixtures: [[p(36, 3), p(64, 3)]], scale: 0.9
        ),
        "lying_leg_raise": ExerciseMotion(
            from: FigurePose(hip: p(50, 85), lean: -90, arm: .angles(8, 4), leg: .angles(-4, -2)),
            to: FigurePose(hip: p(50, 85), lean: -90, arm: .angles(8, 4), leg: .angles(-82, -84))
        ),
        "russian_twist": ExerciseMotion(view: .front, from: twist(-20), to: twist(20)),
    ]
}
