import Foundation

/// 同一个动作各家叫法不同，说的顺序也不同：把一句话拆成几个词，每个词换着叫法找。
enum ExerciseSearch {
    /// 用户可能的叫法 → 动作库里的叫法。原来的词也照样找。
    private static let aliases: [String: [String]] = [
        "推胸": ["卧推"], "胸推": ["卧推", "推胸"], "卧推": ["推胸"], "平板卧推": ["卧推"],
        "肩推": ["推肩", "推举"], "推举": ["推肩"], "推肩": ["推举"],
        "飞鸟": ["夹胸"], "扩胸": ["夹胸"], "脸拉": ["面拉"], "飞肩": ["侧平举"], "提拉": ["直立划船"],
        "倒蹬": ["腿举"], "蹬腿": ["腿举"], "腿推": ["腿举"],
        "弓步": ["箭步", "分腿"], "弓步蹲": ["箭步蹲", "分腿蹲"], "弓箭步": ["箭步蹲", "分腿蹲"],
        "腿伸展": ["腿屈伸"], "伸腿": ["腿屈伸"], "踢腿": ["腿屈伸"],
        "勾腿": ["腿弯举"], "屈腿": ["腿弯举"], "腿屈曲": ["腿弯举"],
        "臀桥": ["臀推"], "臀冲": ["臀推"], "顶髋": ["臀推"], "踮脚": ["提踵"],
        "rdl": ["罗马尼亚"], "直腿硬拉": ["罗马尼亚硬拉"],
        "法式": ["碎颅者", "臂屈伸"], "颈后臂屈伸": ["过头臂屈伸"],
        "山羊挺身": ["背屈伸"], "挺身": ["背屈伸"], "仰卧起坐": ["卷腹"],
        "龙门架": ["绳索"], "钢线": ["绳索"], "拉索": ["绳索"], "smith": ["史密斯"], "固定器械": ["器械"],
    ]

    /// 连着写时从这里断开：「哑铃上斜卧推」就是「上斜哑铃卧推」。
    private static let parts = [
        "史密斯", "哑铃", "杠铃", "壶铃", "绳索", "器械", "蝴蝶机", "弹力带", "自重", "二头", "三头",
        "上斜", "下斜", "坐姿", "站姿", "仰卧", "俯身", "单手", "单腿", "宽握", "窄握", "反手", "反向",
    ]

    private static let known = (Array(aliases.keys) + parts).sorted { ($0.count, $0) > ($1.count, $1) }

    /// 每个词要在动作里找到一种叫法才算。
    static func terms(_ query: String) -> [[String]] {
        query.lowercased().split(whereSeparator: \.isWhitespace).flatMap(cut).map { [$0] + (aliases[$0] ?? []) }
    }

    private static func cut(_ word: Substring) -> [String] {
        var (terms, plain, rest) = ([String](), "", word)
        while let first = rest.first {
            if let hit = known.first(where: rest.hasPrefix) {
                if !plain.isEmpty { terms.append(plain) }
                plain = ""
                terms.append(hit)
                rest = rest.dropFirst(hit.count)
            } else {
                plain.append(first)
                rest = rest.dropFirst()
            }
        }
        return plain.isEmpty ? terms : terms + [plain]
    }
}
