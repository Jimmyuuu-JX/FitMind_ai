import SwiftUI

// 训练中和看记录用同一张动作卡片，这里是两边共用的几块。

/// 动作图、名字、一行小字，右边是这个动作能做的事。
struct ExerciseCardHeader<Actions: View>: View {
    let exercise: Exercise?
    let name: String
    let caption: String
    var isDone = false
    var onShow: () -> Void
    @ViewBuilder var actions: Actions

    var body: some View {
        HStack(spacing: 10) {
            if let exercise {
                Button(action: onShow) { ExerciseFigure(exercise: exercise, size: 44) }
                    .buttonStyle(PressStyle()).accessibilityLabel("看\(name)怎么做")
            }
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(name).font(.fmHeading).foregroundStyle(Palette.ink)
                    if isDone {
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(Palette.ok)
                            .transition(.scale.combined(with: .opacity))
                            .accessibilityLabel("已做完")
                    }
                }
                Text(caption).font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3).lineLimit(1)
            }
            Spacer(minLength: 0)
            actions
        }
        .padding(.bottom, 8)
        .animation(.snappy, value: isDone)
        .modifier(PlainRow(top: 8))
    }
}

struct MoreLabel: View {
    var body: some View {
        Image(systemName: "ellipsis").foregroundStyle(Palette.ink4).frame(width: 44, height: 44).contentShape(.rect)
    }
}

struct AddSetButton: View {
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Text("加一组").font(.fmBody.weight(.semibold)).foregroundStyle(Palette.primary)
                .frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(PressStyle())
        .modifier(PlainRow())
    }
}

/// 一组的重量或次数。能改的时候有底色，点开底下的拨盘。
struct ValueCell: View {
    let field: SetField
    let value: Double?
    var allowsBlankWeight = false
    /// 「深蹲 第 2 组」
    let owner: String
    var isEditable = true
    var isEditing = false
    var action: () -> Void

    private var isBodyweight: Bool { field == .weight && allowsBlankWeight && (value ?? 0) == 0 }
    private var unit: String { field == .weight ? "kg" : "次" }

    var body: some View {
        Button(action: action) {
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(isBodyweight ? "自重" : value?.kg ?? "–").font(.fmRow.weight(.semibold)).monospacedDigit()
                    .foregroundStyle(value == nil && !isBodyweight ? Palette.ink4 : Palette.ink)
                    .contentTransition(.numericText())
                if !isBodyweight { Text(unit).font(.fmSmall).foregroundStyle(Palette.ink3) }
            }
            .lineLimit(1).minimumScaleFactor(0.7)
            .frame(width: field == .weight ? 84 : 64, height: 44)
            .background((isEditing ? Palette.primarySoft : Palette.sunk).opacity(isEditable ? 1 : 0), in: .rect(cornerRadius: 12))
            .overlay {
                RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.primary, lineWidth: 2).opacity(isEditing ? 1 : 0)
            }
            .animation(.snappy(duration: 0.2), value: isEditing)
            .animation(.snappy(duration: 0.2), value: value)
        }
        .buttonStyle(PressStyle(scale: 0.94))
        .allowsHitTesting(isEditable)
        .accessibilityLabel("\(owner)\(field == .weight ? "重量" : "次数")")
        .accessibilityValue(isBodyweight ? "自重" : value.map { "\($0.kg) \(unit)" } ?? "没填")
        .accessibilityRemoveTraits(isEditable ? [] : .isButton)
    }
}

/// 组号，点开是这一组能做的事。
struct SetNumber: View {
    let label: String

    var body: some View {
        Text(label).font(.fmBody.weight(.semibold)).monospacedDigit()
            .foregroundStyle(Palette.ink2).frame(width: 32, height: 44).contentShape(.rect)
    }
}

struct PlainRow: ViewModifier {
    var top: CGFloat = 0

    func body(content: Content) -> some View {
        content
            .listRowInsets(EdgeInsets(top: top, leading: 12, bottom: 0, trailing: 6))
            .listRowSeparator(.hidden)
    }
}

extension View {
    /// 动作卡片一张张往下排的列表。
    func cardList() -> some View {
        listStyle(.insetGrouped)
            .listSectionSpacing(12)
            .contentMargins(.horizontal, 12, for: .scrollContent)
            .contentMargins(.top, 8, for: .scrollContent)
            .scrollContentBackground(.hidden)
            .background(Palette.bg)
            .environment(\.defaultMinListRowHeight, 0)
    }
}
