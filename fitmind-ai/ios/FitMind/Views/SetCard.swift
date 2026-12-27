import SwiftUI

// 训练中和看记录用同一张动作卡片，这里是两边共用的几块。

/// 动作图、名字、一行小字，右边是这个动作能做的事。
struct ExerciseCardHeader<Actions: View>: View {
    let exercise: Exercise?
    let name: String
    let caption: String
    var isDone = false
    /// 正在练的就是它。
    var isCurrent = false
    var onShow: () -> Void
    /// 点名字做什么；空就不能点。
    var onTap: (() -> Void)?
    @ViewBuilder var actions: Actions

    var body: some View {
        HStack(spacing: 10) {
            if let exercise {
                Button(action: onShow) { ExerciseFigure(exercise: exercise, size: 44) }
                    .buttonStyle(PressStyle()).accessibilityLabel("看\(name)怎么做")
            }
            if let onTap {
                Button(action: onTap) { text.contentShape(.rect) }.buttonStyle(PressStyle(scale: 0.98))
                    .accessibilityHint("先练这个动作")
            } else {
                text
            }
            actions
        }
        .padding(.bottom, 8)
        .animation(.snappy, value: isDone)
        .modifier(PlainRow(top: 8))
    }

    private var text: some View {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(name).font(.fmHeading).foregroundStyle(Palette.ink)
                    if isCurrent {
                        Text("在练").font(.fmSmall.weight(.semibold)).foregroundStyle(Palette.primary)
                            .padding(.horizontal, 7).padding(.vertical, 2).background(Palette.primarySoft, in: .capsule)
                            .fixedSize()
                    }
                    if isDone {
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(Palette.ok)
                            .transition(.scale.combined(with: .opacity))
                            .accessibilityLabel("已做完")
                    }
                }
                Text(caption).font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3).lineLimit(2)
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct MoreLabel: View {
    var body: some View {
        Image(systemName: "ellipsis").foregroundStyle(Palette.ink4).frame(width: 44, height: 44).contentShape(.rect)
    }
}

struct AddExerciseLabel: View {
    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "plus")
            Text("加动作")
        }
        .font(.fmHeading).foregroundStyle(Palette.primary)
        .frame(maxWidth: .infinity, minHeight: 52).contentShape(.rect)
        .accessibilityElement(children: .ignore).accessibilityLabel("加动作")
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
    /// 重量是公斤。
    let value: Double?
    var loadUnit = LoadUnit.kg
    /// 左右分开记：格子里写明是哪边，几格平分这一行。
    var isSplit = false
    var allowsBlankWeight = false
    /// 「深蹲 第 2 组」
    let owner: String
    var isEditing = false
    /// 调左边时右边跟着变。
    var isFollowing = false
    var action: () -> Void

    private var isBodyweight: Bool { field != .reps && allowsBlankWeight && (value ?? 0) == 0 }
    private var unit: String { field == .reps ? "次" : loadUnit.rawValue }
    private var number: String? { value.map { field == .reps ? $0.kg : loadUnit.number($0) } }
    private var side: String? { !isSplit || field == .reps ? nil : field == .left ? "左" : "右" }
    private var width: CGFloat? { field == .reps ? (isSplit ? 56 : 64) : isSplit ? nil : 84 }

    var body: some View {
        Button(action: action) {
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                if let side { Text(side).font(.fmSmall).foregroundStyle(Palette.ink3).padding(.trailing, 2) }
                Text(isBodyweight ? "自重" : number ?? "–").font(.fmRow.weight(.semibold)).monospacedDigit()
                    .foregroundStyle(value == nil && !isBodyweight ? Palette.ink4 : Palette.ink)
                    .contentTransition(.numericText())
                if !isBodyweight { Text(unit).font(.fmSmall).foregroundStyle(Palette.ink3) }
            }
            .lineLimit(1).minimumScaleFactor(0.7)
            .padding(.horizontal, isSplit ? 4 : 0)
            .frame(maxWidth: width == nil ? .infinity : nil).frame(width: width, height: 44)
            .background(isEditing || isFollowing ? Palette.primarySoft : Palette.sunk, in: .rect(cornerRadius: 12))
            .overlay {
                RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.primary, lineWidth: 2).opacity(isEditing ? 1 : 0)
            }
            .animation(.snappy(duration: 0.2), value: isEditing)
            .animation(.snappy(duration: 0.2), value: value)
        }
        .buttonStyle(PressStyle(scale: 0.94))
        .accessibilityLabel(owner + field.name(isSplit: isSplit))
        .accessibilityValue(isBodyweight ? "自重" : number.map { "\($0) \(unit)" } ?? "没填")
    }
}

/// 组号，和上面的动作图对齐成一列，后面的数字就跟动作名对齐。
struct SetNumber: View {
    static let width: CGFloat = 44
    let label: String
    /// 一行放不下时，和上次差多少写在组号下面。
    var change: String?
    var height: CGFloat = 44

    var body: some View {
        VStack(spacing: 0) {
            Text(label).font(.fmBody.weight(.semibold)).foregroundStyle(Palette.ink2)
            if let change {
                Text(change).font(.system(.caption2, weight: .semibold)).foregroundStyle(Palette.primary)
                    .lineLimit(1).minimumScaleFactor(0.8)
            }
        }
        .monospacedDigit().frame(width: Self.width, height: height).contentShape(.rect)
    }
}

/// 看记录时的一组：「1　40 kg × 8」，数字紧跟组号。
struct SetLine: View {
    let number: String
    let load: PreviousSet
    let effort: Effort?
    let unit: LoadUnit

    var body: some View {
        HStack(spacing: 10) {
            SetNumber(label: number, height: 36)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                weight
                Text("×").font(.fmBody).foregroundStyle(Palette.ink3).padding(.horizontal, 3)
                big("\(load.reps)")
            }
            .lineLimit(1).minimumScaleFactor(0.7)
            Spacer(minLength: 0)
            // 正好的不写，只留值得回头看的。
            if let effort, effort != .normal, !load.isWarmup {
                Text(effort.label).font(.fmCaption).foregroundStyle(effort == .hard ? Palette.danger : Palette.ok)
                    .padding(.trailing, 14)
            }
        }
        .opacity(load.isWarmup ? 0.6 : 1)
    }

    @ViewBuilder private var weight: some View {
        if load.totalKg == 0 {
            big("自重")
        } else if let left = load.leftKg, left != load.weightKg {
            small("左")
            big(unit.number(left))
            small("右").padding(.leading, 4)
            big(unit.number(load.weightKg))
            small(unit.rawValue)
        } else {
            if load.leftKg != nil { small("每边") }
            big(unit.number(load.weightKg))
            small(unit.rawValue)
        }
    }

    private func big(_ text: String) -> some View {
        Text(text).font(.fmRow.weight(.semibold)).monospacedDigit().foregroundStyle(Palette.ink)
    }

    private func small(_ text: String) -> some View {
        Text(text).font(.fmSmall).foregroundStyle(Palette.ink3)
    }
}

extension PreviousSet {
    init(_ set: WorkoutEdit.EditSet) {
        self.init(weightKg: set.weightKg ?? 0, reps: set.reps ?? 0, isWarmup: set.isWarmup, rpe: set.rpe, leftKg: set.leftKg)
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
    /// 底部按钮后面的内容渐渐隐去，不露半截字。
    func fadesContentBehind() -> some View {
        background(alignment: .bottom) {
            LinearGradient(
                stops: [.init(color: Palette.bg.opacity(0), location: 0), .init(color: Palette.bg, location: 0.45)],
                startPoint: .top, endPoint: .bottom
            )
            .padding(.top, -16).ignoresSafeArea().allowsHitTesting(false)
        }
    }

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
