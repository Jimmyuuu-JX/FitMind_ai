import SwiftUI

/// 用户给一次训练挑的颜色。名字和服务端 `workouts.color` 一致，深浅由这里定。
enum WorkoutColor: String, CaseIterable, Sendable {
    case pink, red, orange, yellow, green, teal, blue, purple

    var color: Color {
        switch self {
        case .pink: Palette.pushDot
        case .red: Color(light: 0xCF4B3C, dark: 0xF0897A)
        case .orange: Color(light: 0xD97B29, dark: 0xF0A25C)
        case .yellow: Palette.upperDot
        case .green: Color(light: 0x5B9A3C, dark: 0x9ACB74)
        case .teal: Color(light: 0x23918F, dark: 0x5FC4BE)
        case .blue: Color(light: 0x3B78C2, dark: 0x7DB0EE)
        case .purple: Color(light: 0x8463C4, dark: 0xB79CEC)
        }
    }

    var label: String {
        switch self {
        case .pink: "粉色"
        case .red: "红色"
        case .orange: "橙色"
        case .yellow: "黄色"
        case .green: "绿色"
        case .teal: "青色"
        case .blue: "蓝色"
        case .purple: "紫色"
        }
    }
}

extension WorkoutSummary {
    /// 自己挑过就用挑的，没有就按练的是哪类。
    var tint: Color { color.flatMap(WorkoutColor.init(rawValue:))?.color ?? type.color }
}

/// 只改颜色。空要写成 null 发出去，意思是去掉。
struct WorkoutColorPatch: Encodable, Sendable {
    var color: WorkoutColor?

    private enum CodingKeys: CodingKey { case color }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(color?.rawValue, forKey: .color)
    }
}
