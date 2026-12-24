import SwiftUI
import UIKit

/// 颜色与 `client/src/theme/tokens.ts` 相同；`client/src/theme/ios-palette.test.ts` 逐个比对。
enum Palette {
    static let bg = Color(light: 0xFBF7EF, dark: 0x12191A)
    static let card = Color(light: 0xFFFFFF, dark: 0x1A2426)
    static let sunk = Color(light: 0xF3ECDF, dark: 0x243033)
    static let sunkStrong = Color(light: 0xEAE1D0, dark: 0x2C3A3D)
    static let line = Color(light: 0xEFE8DB, dark: 0x263336)
    static let lineStrong = Color(light: 0xDCD1BC, dark: 0x3A4D51)
    static let ink = Color(light: 0x15333A, dark: 0xF3EEE4)
    static let ink2 = Color(light: 0x4A6166, dark: 0xC5CFCD)
    static let ink3 = Color(light: 0x586C6F, dark: 0x9FB0AF)
    static let ink4 = Color(light: 0x7C8D8F, dark: 0x7F9092)
    static let primary = Color(light: 0x1D5C66, dark: 0x5FB3BA)
    static let onPrimary = Color(light: 0xFFFFFF, dark: 0x0E2226)
    static let primarySoft = Color(light: 0xE3EFEF, dark: 0x1B3336)
    static let sun = Color(light: 0xFFD54A, dark: 0xFFD54A)
    static let onSun = Color(light: 0x15333A, dark: 0x15333A)
    static let sunSoft = Color(light: 0xFFF3C4, dark: 0x3A3212)
    static let onSunSoft = Color(light: 0x5F4F16, dark: 0xF4DE8C)
    static let ok = Color(light: 0x2E7D50, dark: 0x6CC08B)
    static let onOk = Color(light: 0xFFFFFF, dark: 0x0E2226)
    static let okSoft = Color(light: 0xEAF4EC, dark: 0x1C3327)
    static let onOkSoft = Color(light: 0x246A42, dark: 0x8FD6A8)
    static let danger = Color(light: 0xB93A2B, dark: 0xF0897A)
    static let dangerSoft = Color(light: 0xFBE9E6, dark: 0x3A1F1B)
    static let float = Color(light: 0x15333A, dark: 0x2D3D40)
    static let onFloat = Color(light: 0xFFFFFF, dark: 0xF3EEE4)
    static let onFloat2 = Color(light: 0xB9C9C8, dark: 0xA9B8B7)
    static let pushDot = Color(light: 0xE8798F, dark: 0xF08BA0)
    static let pullDot = Color(light: 0x1D5C66, dark: 0x5FB3BA)
    static let upperDot = Color(light: 0xD9A400, dark: 0xE5B62A)
    static let legDot = Color(light: 0xB9783F, dark: 0xD9A06A)
    static let otherDot = Color(light: 0x7C8D8F, dark: 0x7F9092)
}

extension Color {
    init(light: UInt32, dark: UInt32) {
        self.init(uiColor: UIColor { traits in
            UIColor(rgb: traits.userInterfaceStyle == .dark ? dark : light)
        })
    }
}

private extension UIColor {
    convenience init(rgb: UInt32) {
        self.init(
            red: CGFloat((rgb >> 16) & 0xFF) / 255,
            green: CGFloat((rgb >> 8) & 0xFF) / 255,
            blue: CGFloat(rgb & 0xFF) / 255,
            alpha: 1
        )
    }
}
