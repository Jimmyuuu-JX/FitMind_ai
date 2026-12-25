import Foundation

extension Calendar {
    /// 一周从周一开始，和网页版、服务端口径一致。
    static var training: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.firstWeekday = 2
        calendar.locale = Locale(identifier: "zh_CN")
        return calendar
    }
}

extension Date {
    var startOfDay: Date { Calendar.training.startOfDay(for: self) }
    var startOfWeek: Date { Calendar.training.dateInterval(of: .weekOfYear, for: self)?.start ?? startOfDay }
    var startOfMonth: Date { Calendar.training.dateInterval(of: .month, for: self)?.start ?? startOfDay }

    func addingDays(_ count: Int) -> Date { Calendar.training.date(byAdding: .day, value: count, to: self) ?? self }
    func addingMonths(_ count: Int) -> Date { Calendar.training.date(byAdding: .month, value: count, to: self) ?? self }

    /// 按日历日数，不看几点。
    func days(to other: Date) -> Int {
        Calendar.training.dateComponents([.day], from: startOfDay, to: other.startOfDay).day ?? 0
    }

    /// 接口用的本地日期：`2026-12-24`。
    var dayKey: String {
        let parts = Calendar.training.dateComponents([.year, .month, .day], from: self)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    init?(dayKey: String) {
        let parts = dayKey.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3,
              let date = Calendar.training.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
        else { return nil }
        self = date
    }

    /// `12月24日`；不是今年的带上年份。
    func dayLabel(now: Date = .now) -> String {
        let parts = Calendar.training.dateComponents([.year, .month, .day], from: self)
        let label = "\(parts.month ?? 0)月\(parts.day ?? 0)日"
        let isThisYear = parts.year == Calendar.training.component(.year, from: now)
        return isThisYear ? label : "\(parts.year ?? 0)年\(label)"
    }

    /// `12月`；不是今年的带上年份。
    func monthLabel(now: Date = .now) -> String {
        let parts = Calendar.training.dateComponents([.year, .month], from: self)
        let isThisYear = parts.year == Calendar.training.component(.year, from: now)
        return (isThisYear ? "" : "\(parts.year ?? 0)年") + "\(parts.month ?? 0)月"
    }

    func relativeDayLabel(now: Date = .now) -> String {
        switch days(to: now) {
        case 0: "今天"
        case 1: "昨天"
        default: dayLabel(now: now)
        }
    }

    /// `21:32`
    var clockLabel: String {
        let parts = Calendar.training.dateComponents([.hour, .minute], from: self)
        return String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
    }

    /// `今天 21:32`、`昨天 21:32`
    func momentLabel(now: Date = .now) -> String { "\(relativeDayLabel(now: now)) \(clockLabel)" }

    /// 坐标轴用：`12/24`。
    var axisLabel: String {
        let parts = Calendar.training.dateComponents([.month, .day], from: self)
        return "\(parts.month ?? 0)/\(parts.day ?? 0)"
    }
}
