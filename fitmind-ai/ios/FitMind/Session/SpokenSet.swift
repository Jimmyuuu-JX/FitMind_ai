import Foundation

/// 从一句话里听出这组做了多少：「八十公斤八个，有点吃力」「左边四十右边三十五」「做完了」「再加五公斤」。
struct SpokenSet: Equatable {
    /// 左右分开说时是右边的。
    var weightKg: Double?
    var leftKg: Double?
    /// 加减多少，按 `unit` 算。
    var weightDelta: Double?
    var unit: LoadUnit
    var reps: Int?
    var effort: Effort?
    var isDone = false
    var skipsRest = false

    /// - Parameter unit: 没说单位时按哪个算。
    init?(_ text: String, unit: LoadUnit = .kg) {
        self.unit = unit
        var text = Self.digits(in: text).replacingOccurrences(of: " ", with: "")
        for (pattern, unit) in [("(?i)kgs?|千克|公斤", "K"), ("斤", "J"), ("(?i)英?磅|lbs?", "L"), ("[x×乘*]", "乘")] {
            text = text.replacingOccurrences(of: pattern, with: unit, options: .regularExpression)
        }
        // 「62公斤半」
        text = text.replacing(/(\d+)([KJL])半/) { "\($0.1).5\($0.2)" }
        func kilograms(_ value: Double, _ mark: Substring?) -> Double {
            switch mark {
            case "K": LoadUnit.kg.kilograms(value)
            case "J": LoadUnit.kg.kilograms(value / 2)
            case "L": LoadUnit.lbs.kilograms(value)
            default: unit.kilograms(value)
            }
        }

        if text.contains(/跳过|不歇|不休息/) { skipsRest = true }
        if text.contains(/轻松|太轻|很轻|简单/) { effort = .easy }
        if text.contains(/吃力|费力|太重|很重|困难|好累/) { effort = .hard }
        if effort == nil, text.contains(/正好|刚好|合适|还行/) { effort = .normal }

        if let match = text.firstMatch(of: /([加减])(\d+(?:\.\d+)?)([KJL])/), let value = Double(match.2) {
            self.unit = match.3 == "L" ? .lbs : .kg
            weightDelta = (match.1 == "减" ? -1 : 1) * (match.3 == "J" ? value / 2 : value)
            text.removeSubrange(match.range)
        }
        if let match = text.firstMatch(of: /左[边手]?(\d+(?:\.\d+)?)([KJL])?[，,、]?右[边手]?(\d+(?:\.\d+)?)([KJL])?/),
           let left = Double(match.1), let right = Double(match.3) {
            // 单位常常只在最后说一次。
            leftKg = kilograms(left, match.2 ?? match.4)
            weightKg = kilograms(right, match.4 ?? match.2)
            text.replaceSubrange(match.range, with: "，")
        } else if let match = text.firstMatch(of: /(\d+(?:\.\d+)?)([KJL])/), let value = Double(match.1) {
            weightKg = kilograms(value, match.2)
            text.replaceSubrange(match.range, with: "，")
        } else if let match = text.firstMatch(of: /(\d+(?:\.\d+)?)乘(\d+)/), let value = Double(match.1) {
            weightKg = kilograms(value, nil)
            text.replaceSubrange(match.range, with: "\(match.2)个")
        }
        if let match = text.firstMatch(of: /(\d{1,3})(?:个|次|下)/) ?? text.firstMatch(of: /乘(\d{1,3})/) {
            reps = Int(match.1)
        } else if weightKg != nil, let match = text.firstMatch(of: /(?:^|\D)(\d{1,3})(?:\D|$)/) {
            reps = Int(match.1)
        }
        isDone = text.contains(/做完|完成|搞定|好了/) || reps != nil

        if [weightKg, leftKg].contains(where: { $0.map { !(0...500).contains($0) } ?? false }) { return nil }
        if let reps, !(1...100).contains(reps) { return nil }
        guard weightKg != nil || weightDelta != nil || reps != nil || effort != nil || isDone || skipsRest else { return nil }
    }

    /// 把「六十二点五」这类中文数字换成阿拉伯数字，识别结果里两种都会出现。
    static func digits(in text: String) -> String {
        let values: [Character: Int] = [
            "零": 0, "〇": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9,
        ]
        var result = "", total = 0, digit: Int?, isNumber = false, decimals: String?
        func flush() {
            guard isNumber else { return }
            result += String(total + (digit ?? 0)) + (decimals.map { ".\($0)" } ?? "")
            (total, digit, isNumber, decimals) = (0, nil, false, nil)
        }
        for character in text {
            if let value = values[character] {
                if decimals != nil { decimals?.append(String(value)) } else { digit = value }
                isNumber = true
            } else if character == "百", isNumber, decimals == nil {
                total += (digit ?? 1) * 100
                digit = nil
            } else if character == "十", decimals == nil {
                total += (digit ?? 1) * 10
                digit = nil
                isNumber = true
            } else if character == "点", isNumber, decimals == nil {
                decimals = ""
            } else {
                flush()
                result.append(character)
            }
        }
        flush()
        return result
    }
}
