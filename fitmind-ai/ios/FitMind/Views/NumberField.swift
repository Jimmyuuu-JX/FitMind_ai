import SwiftUI

/// 只收数字的输入框。删空就是没填；边输边生效，不用等收起键盘。
struct NumberField: View {
    var label: String
    @Binding var value: Double?
    var decimals = 0
    @State private var text = ""

    var body: some View {
        TextField("—", text: $text)
            .keyboardType(decimals > 0 ? .decimalPad : .numberPad)
            .multilineTextAlignment(.trailing)
            .font(.fmRow.weight(.semibold)).monospacedDigit()
            .foregroundStyle(Palette.ink)
            .accessibilityLabel(label)
            .onAppear { text = Self.text(value, decimals) }
            .onChange(of: text) { old, new in
                // 外接键盘在中文输入法下，小数点打出来是句号。
                let dotted = new.replacing(/[,，。]/, with: ".")
                if dotted != new { return text = dotted }
                // 显示时舍掉了几位小数，不算用户改过。
                if new == Self.text(value, decimals) { return }
                guard let parsed = Self.parse(new, decimals) else { return text = old }
                if parsed != value { value = parsed }
            }
            .onChange(of: value) { _, new in
                if Self.parse(text, decimals) != .some(new), text != Self.text(new, decimals) { text = Self.text(new, decimals) }
            }
    }

    /// 外层空：不是数字，不收。内层空：没填。
    nonisolated static func parse(_ text: String, _ decimals: Int) -> Double?? {
        if text.isEmpty { return .some(nil) }
        let parts = text.split(separator: ".", omittingEmptySubsequences: false)
        guard text.allSatisfy({ $0.isASCII && $0.isNumber || $0 == "." }), parts.count <= (decimals > 0 ? 2 : 1),
              parts[0].count <= 4, parts.count < 2 || parts[1].count <= decimals else { return nil }
        return .some(Double(text))
    }

    private nonisolated static func text(_ value: Double?, _ decimals: Int) -> String {
        value?.formatted(.number.grouping(.never).precision(.fractionLength(0...decimals))) ?? ""
    }
}

extension View {
    /// 表单没存上的原因，固定在底部：放在内容末尾会落到屏幕外，点了保存像没反应。
    func formMessage(_ message: String?) -> some View {
        safeAreaInset(edge: .bottom) {
            if let message {
                Text(message).font(.fmBody).foregroundStyle(Palette.danger)
                    .frame(maxWidth: .infinity).padding(12)
                    .background(Palette.dangerSoft, in: .rect(cornerRadius: 12))
                    .padding(.horizontal, 20).padding(.bottom, 8)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.snappy, value: message)
        .sensoryFeedback(.warning, trigger: message) { $1 != nil }
    }

    /// 填数字的表单：点进去就全选，直接输入就是换掉，不会接在旧数字前后；数字键盘没有收起键，补一个。
    func numberEntry() -> some View {
        toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("完成") {
                    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                }
                .fontWeight(.semibold)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: UITextField.textDidBeginEditingNotification)) { note in
            guard let field = note.object as? UITextField, [.numberPad, .decimalPad].contains(field.keyboardType) else { return }
            // 等点击把光标放好以后再选，不然会被它盖掉。
            Task { field.selectAll(nil) }
        }
    }
}
