import SwiftUI

/// 字号档位对应 `docs/UI_SPEC.md` 1.2，跟随系统字体大小缩放。
extension Font {
    static let fmTitle = Font.system(.title, weight: .bold)
    static let fmNumber = Font.system(.title2, weight: .bold).monospacedDigit()
    static let fmConclusion = Font.system(.title3, weight: .bold)
    static let fmHeading = Font.system(.headline)
    static let fmRow = Font.system(.callout)
    static let fmBody = Font.system(.subheadline)
    static let fmCaption = Font.system(.footnote)
    static let fmSmall = Font.system(.caption)
}

/// 按下时立即缩一点，松手弹回。
struct PressStyle: ButtonStyle {
    var scale = 0.97

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? scale : 1)
            .opacity(configuration.isPressed ? 0.85 : 1)
            .animation(.snappy(duration: 0.18), value: configuration.isPressed)
    }
}

struct FilledButton: View {
    enum Kind { case primary, secondary }

    var title: String
    var icon: String?
    var kind = Kind.primary
    var isBusy = false
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if isBusy { ProgressView().tint(foreground) } else if let icon { Image(systemName: icon) }
                Text(title)
            }
            .font(.fmHeading)
            .foregroundStyle(foreground)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(kind == .primary ? Palette.primary : Palette.sunk, in: .rect(cornerRadius: 16))
        }
        .buttonStyle(PressStyle())
        .disabled(isBusy)
    }

    private var foreground: Color { kind == .primary ? Palette.onPrimary : Palette.ink }
}

/// 可选的胶囊。
struct Chip: View {
    var title: String
    var isOn: Bool
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title).font(.fmBody.weight(isOn ? .semibold : .regular))
                .foregroundStyle(isOn ? Palette.onPrimary : Palette.ink2)
                .padding(.horizontal, 16).frame(minHeight: 44)
                .background(isOn ? Palette.primary : Palette.sunk, in: .capsule)
        }
        .buttonStyle(PressStyle())
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

struct RetryView: View {
    var title: String
    var detail: String
    var action: () async -> Void
    @State private var isBusy = false

    var body: some View {
        VStack(spacing: 12) {
            Text(title).font(.fmConclusion).foregroundStyle(Palette.ink)
            Text(detail).font(.fmBody).foregroundStyle(Palette.ink2).multilineTextAlignment(.center)
            FilledButton(title: "再试一次", kind: .secondary, isBusy: isBusy) {
                Task {
                    isBusy = true
                    await action()
                    isBusy = false
                }
            }
            .padding(.top, 8)
        }
        .padding(24)
    }
}

extension View {
    func card() -> some View {
        background(Palette.card, in: .rect(cornerRadius: 20))
            .overlay { RoundedRectangle(cornerRadius: 20).strokeBorder(Palette.line) }
    }
}
