import Foundation

/// 杠铃、哑铃和器械的重量用哪个单位看、用哪个单位填。存的一直是公斤。
enum LoadUnit: String, Codable, CaseIterable, Sendable {
    case kg, lbs

    private static let poundsPerKilogram = 2.204_622_621_85

    var spokenName: String { self == .kg ? "公斤" : "磅" }
    var limit: Double { self == .kg ? 500 : 1100 }
    /// 拨盘一格多少。
    var dialStep: Double { self == .kg ? 2.5 : 5 }

    /// 公斤换成这个单位的数。磅只留一位小数：公斤存到 0.01，再往后都是换算的零头。
    func value(_ kilograms: Double) -> Double {
        self == .kg ? (kilograms * 100).rounded() / 100 : (kilograms * Self.poundsPerKilogram * 10).rounded() / 10
    }

    /// 换回公斤，精度和服务端存的一样，存了再读回来还是同一个数。
    func kilograms(_ value: Double) -> Double {
        ((self == .kg ? value : value / Self.poundsPerKilogram) * 100).rounded() / 100
    }

    /// 在这个单位里加减，结果仍是公斤。
    func adding(_ amount: Double, to kilograms: Double) -> Double { self.kilograms(value(kilograms) + amount) }

    func number(_ kilograms: Double) -> String { value(kilograms).kg }
    func text(_ kilograms: Double) -> String { "\(number(kilograms)) \(rawValue)" }
}
