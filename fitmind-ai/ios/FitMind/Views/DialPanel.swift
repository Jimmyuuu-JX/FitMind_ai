import SwiftUI

/// 调重量、次数和时长：滑动刻度快速拨，± 精确加减，点中间的数字直接输入。
struct DialPanel: View {
    enum Kind: Equatable {
        case weight(LoadUnit), reps, minutes

        init(_ field: SetField, unit: LoadUnit) { self = field == .reps ? .reps : .weight(unit) }

        var name: String { switch self { case .weight: "重量"; case .reps: "次数"; case .minutes: "时长" } }
        var unit: String { switch self { case .weight(let unit): unit.rawValue; case .reps: "次"; case .minutes: "分钟" } }
        var step: Double { switch self { case .weight(let unit): unit.dialStep; case .reps: 1; case .minutes: 5 } }
        var limit: Double {
            switch self {
            case .weight(let unit): unit.limit
            case .reps: 100
            case .minutes: Double(WorkoutEdit.longestMinutes)
            }
        }
        /// 还没填时刻度停在哪，免得从 0 拨起。
        var start: Double {
            switch self { case .weight(let unit): unit == .kg ? 20 : 45; case .reps: 10; case .minutes: 60 }
        }
        /// 隔几格写一个数。
        var majorEvery: Int { switch self { case .weight: 4; case .reps: 5; case .minutes: 6 } }
    }

    /// 重量怎么记：用什么单位，两边分不分开。改了对这个动作的每一组都算。
    struct LoadOptions {
        var isSplit: Bool
        var setUnit: (LoadUnit) -> Void
        var setSplit: (Bool) -> Void
    }

    let kind: Kind
    let title: String
    /// 换了一格就换一个。
    let id: AnyHashable
    /// 重量进出都是公斤。
    @Binding var value: Double?
    var rest: RestState?
    /// 切到这组的下一个数。
    var switchTo: String?
    var onSwitch: (() -> Void)?
    var load: LoadOptions?
    var onClose: () -> Void
    @Environment(SessionStore.self) private var session
    @State private var typed: String?
    @State private var stepTick = 0
    @FocusState private var isTyping: Bool

    var body: some View {
        VStack(spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 0) {
                    Text(title).font(.fmCaption).foregroundStyle(Palette.ink3).lineLimit(1)
                    if let rest {
                        HStack(spacing: 4) {
                            Text(session.isRestFinished ? "休息结束" : "休息")
                            if !session.isRestFinished {
                                Text(timerInterval: rest.startedAt...max(rest.startedAt, rest.endsAt), countsDown: true)
                                    .monospacedDigit()
                            }
                        }
                        .font(.fmCaption.weight(.semibold)).foregroundStyle(Palette.primary)
                    }
                }
                Spacer()
                if let onSwitch, let switchTo {
                    Button("调" + switchTo.replacingOccurrences(of: "边重量", with: "边"), action: onSwitch)
                        .font(.fmBody.weight(.semibold)).frame(minHeight: 44).padding(.horizontal, 8)
                }
                Button("好") { close() }
                    .font(.fmBody.weight(.semibold)).frame(minWidth: 44, minHeight: 44)
            }
            HStack(spacing: 12) {
                stepButton("minus", label: "减少") { nudge(-kind.step) }
                number.frame(maxWidth: .infinity)
                stepButton("plus", label: "增加") { nudge(kind.step) }
            }
            Ruler(value: shown ?? kind.start, step: kind.step, limit: kind.limit, majorEvery: kind.majorEvery) { set($0) }
                .id([id, AnyHashable(kind.unit)])
            if let load { options(load) }
        }
        .padding(.horizontal, 12).padding(.bottom, 12).padding(.top, 2)
        .background(Palette.card, in: .rect(cornerRadius: 20))
        .overlay { RoundedRectangle(cornerRadius: 20).strokeBorder(Palette.line) }
        .compositingGroup()
        .shadow(color: .black.opacity(0.18), radius: 15, y: 8)
        .sensoryFeedback(.selection, trigger: stepTick)
        .onChange(of: id) { finishTyping() }
    }

    /// 现在的数，按显示的单位。
    private var shown: Double? {
        if case .weight(let unit) = kind { value.map(unit.value) } else { value }
    }

    private func set(_ number: Double) {
        let number = min(kind.limit, max(0, number))
        if case .weight(let unit) = kind { value = unit.kilograms(number) } else { value = number }
    }

    private func options(_ load: LoadOptions) -> some View {
        HStack(spacing: 12) {
            HStack(spacing: 0) {
                ForEach(LoadUnit.allCases, id: \.self) { unit in
                    let isOn = kind == .weight(unit)
                    Button {
                        typed = nil
                        load.setUnit(unit)
                    } label: {
                        Text(unit.rawValue).font(.fmBody.weight(isOn ? .semibold : .regular))
                            .foregroundStyle(isOn ? Palette.ink : Palette.ink3)
                            .frame(width: 56, height: 36)
                            .background { if isOn { Capsule().fill(Palette.card).shadow(color: .black.opacity(0.08), radius: 2, y: 1) } }
                            .frame(height: 44).contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(unit.spokenName)
                    .accessibilityAddTraits(isOn ? .isSelected : [])
                }
            }
            .padding(.horizontal, 3).background { Capsule().fill(Palette.sunk).frame(height: 42) }
            Spacer(minLength: 0)
            Button {
                typed = nil
                load.setSplit(!load.isSplit)
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: load.isSplit ? "checkmark.circle.fill" : "circle")
                        .foregroundStyle(load.isSplit ? Palette.primary : Palette.ink4)
                        .contentTransition(.symbolEffect(.replace))
                    Text("左右分开记").foregroundStyle(Palette.ink)
                }
                .font(.fmBody.weight(.semibold)).padding(.horizontal, 8).frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(PressStyle())
            .accessibilityAddTraits(load.isSplit ? .isSelected : [])
        }
        .sensoryFeedback(.selection, trigger: kind)
        .sensoryFeedback(.selection, trigger: load.isSplit)
    }

    @ViewBuilder private var number: some View {
        if let typed {
            TextField("", text: Binding(get: { typed }, set: accept))
                .keyboardType(load != nil ? .decimalPad : .numberPad)
                .multilineTextAlignment(.center)
                .font(.system(.largeTitle, weight: .bold)).monospacedDigit().foregroundStyle(Palette.ink)
                .focused($isTyping)
                .onAppear { isTyping = true }
                .onChange(of: isTyping) { _, focused in if !focused { finishTyping() } }
                .accessibilityLabel("输入\(kind.name)")
        } else {
            Button { typed = "" } label: {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(shown?.kg ?? "–").font(.system(.largeTitle, weight: .bold)).monospacedDigit()
                        .foregroundStyle(Palette.ink)
                        .contentTransition(.numericText(value: shown ?? 0))
                        .animation(.snappy(duration: 0.18), value: shown)
                    Text(kind.unit).font(.fmBody).foregroundStyle(Palette.ink3)
                }
                .frame(maxWidth: .infinity, minHeight: 52).contentShape(.rect)
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel(kind.name)
            .accessibilityValue(shown.map { "\($0.kg) \(kind.unit)" } ?? "没填")
            .accessibilityHint("点一下用键盘输入")
        }
    }

    private func stepButton(_ icon: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.fmHeading).foregroundStyle(Palette.ink)
                .frame(width: 64, height: 52)
                .background(Palette.sunk, in: .rect(cornerRadius: 16))
        }
        .buttonStyle(PressStyle(scale: 0.92))
        .buttonRepeatBehavior(.enabled)
        .accessibilityLabel(label + kind.name)
    }

    private func nudge(_ delta: Double) {
        typed = nil
        stepTick += 1
        guard let shown else { return set(kind.start) }
        var next = shown + delta
        // 换算出来的零头先凑到整格，再一格一格走。
        if (next * 2).rounded() != next * 2 {
            let grid = shown / kind.step
            next = (delta > 0 ? grid.rounded(.up) : grid.rounded(.down)) * kind.step
        }
        set(next)
    }

    /// 输入途中删空不算清空，收起键盘时没输新数字就保持原样。
    private func accept(_ text: String) {
        let normalized = text.replacingOccurrences(of: ",", with: ".")
        let isNumber = switch kind {
        case .weight(.kg): normalized.wholeMatch(of: /\d{0,3}(?:\.\d{0,2})?/) != nil
        case .weight(.lbs): normalized.wholeMatch(of: /\d{0,4}(?:\.\d?)?/) != nil
        case .reps: normalized.wholeMatch(of: /\d{0,3}/) != nil
        case .minutes: normalized.wholeMatch(of: /\d{0,4}/) != nil
        }
        guard isNumber else { return }
        typed = normalized
        if let number = Double(normalized) { set(number) }
    }

    private func finishTyping() { typed = nil }

    private func close() {
        isTyping = false
        onClose()
    }
}

/// 拨盘标题里补一句：现在调的是哪边。
enum SideNote {
    static func text(_ field: SetField, isSplit: Bool, movesBoth: Bool) -> String {
        guard isSplit, field != .reps else { return "" }
        return movesBoth ? " · 两边一起" : field == .left ? " · 左边" : " · 右边"
    }
}

/// 可以甩动的刻度尺，每过一格轻震一下。
private struct Ruler: View {
    let value: Double
    let step: Double
    let limit: Double
    let majorEvery: Int
    let onChange: (Double) -> Void
    @State private var position: Int?
    @State private var isDragging = false

    private static let spacing: CGFloat = 14
    private var nearest: Int { Int((value / step).rounded()) }

    var body: some View {
        GeometryReader { proxy in
            ScrollView(.horizontal) {
                LazyHStack(alignment: .top, spacing: 0) {
                    ForEach(0...Int(limit / step), id: \.self) { index in tick(index) }
                }
                .scrollTargetLayout()
            }
            .scrollIndicators(.hidden)
            .contentMargins(.horizontal, (proxy.size.width - Self.spacing) / 2, for: .scrollContent)
            .scrollTargetBehavior(.viewAligned(limitBehavior: .never))
            .scrollPosition(id: $position, anchor: .center)
            .onScrollPhaseChange { _, phase in
                switch phase {
                case .tracking, .interacting, .decelerating: isDragging = true
                default: isDragging = false
                }
            }
        }
        .frame(height: 48)
        .overlay(alignment: .top) {
            Capsule().fill(Palette.primary).frame(width: 3, height: 28).allowsHitTesting(false)
        }
        .mask {
            LinearGradient(
                stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.18),
                        .init(color: .black, location: 0.82), .init(color: .clear, location: 1)],
                startPoint: .leading, endPoint: .trailing
            )
        }
        .sensoryFeedback(trigger: position) { _, _ in isDragging ? .selection : nil }
        .onAppear { position = nearest }
        .onChange(of: position) { _, index in
            if isDragging, let index { onChange(Double(index) * step) }
        }
        .onChange(of: nearest) { _, index in
            if !isDragging { withAnimation(.snappy(duration: 0.25)) { position = index } }
        }
        // 旁边的 ± 和数字已经能完成同样的事。
        .accessibilityHidden(true)
    }

    private func tick(_ index: Int) -> some View {
        let isMajor = index.isMultiple(of: majorEvery)
        return Capsule().fill(isMajor ? Palette.ink4 : Palette.lineStrong)
            .frame(width: 2, height: isMajor ? 22 : 13)
            .frame(width: Self.spacing, height: 48, alignment: .top)
            .overlay(alignment: .bottom) {
                if isMajor {
                    Text((Double(index) * step).kg).font(.fmSmall).monospacedDigit()
                        .foregroundStyle(Palette.ink3).fixedSize()
                }
            }
    }
}
