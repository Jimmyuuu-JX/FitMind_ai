import SwiftUI

/// 训练时的主画面：只有下一组。休息时水涨上来，涨满变黄就该上了。
struct StageView: View {
    let draft: SessionDraft
    let next: NextSet
    var onShowAll: () -> Void
    var onReplace: () -> Void
    @Environment(SessionStore.self) private var session
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.openURL) private var openURL
    @State private var slosh = Slosh()
    @State private var listener = SetListener()

    enum Tone { case dry, wet, ready }

    private var isResting: Bool { draft.rest != nil && !session.isRestFinished }
    private var isReady: Bool { draft.rest != nil && session.isRestFinished }

    var body: some View {
        GeometryReader { proxy in
            let bottomInset = proxy.safeAreaInsets.bottom
            ZStack {
                content(isReady ? .ready : .dry)
                if let rest = draft.rest, isResting {
                    TimelineView(.animation(minimumInterval: 1.0 / 30, paused: draft.isPaused)) { timeline in
                        let water = water(rest, at: draft.pausedAt ?? timeline.date, bottomInset: bottomInset)
                        ZStack {
                            water.fill(Palette.primary)
                            // 同一份画面用反色再画一遍，只露出泡在水里的部分。
                            content(.wet).mask { water }
                        }
                    }
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                    .transition(.opacity)
                }
                controls
            }
        }
        .background((isReady ? Palette.sun : Palette.bg).ignoresSafeArea())
        // 主要的字本来就够大，说明文字不必跟到最大一档，免得挤掉按钮。
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .animation(.smooth(duration: 0.45), value: isReady)
        .animation(.smooth(duration: 0.3), value: isResting)
        .onAppear { if !reduceMotion { slosh.start() } }
        .onDisappear {
            slosh.stop()
            listener.stop()
        }
    }

    private func water(_ rest: RestState, at now: Date, bottomInset: CGFloat) -> WaterShape {
        let elapsed = now.timeIntervalSince(rest.startedAt)
        let level = min(1, max(0, elapsed / max(1, rest.endsAt.timeIntervalSince(rest.startedAt))))
        // 刚做完那一下溅得高，慢慢静下来。
        let splash = 20 * exp(-elapsed * 0.9)
        return WaterShape(
            level: reduceMotion ? level : level + 0.05 * exp(-elapsed * 1.6) * sin(elapsed * 6),
            phase: reduceMotion ? 0 : elapsed * 1.7, amplitude: reduceMotion ? 0 : 5 + splash,
            tilt: reduceMotion ? 0 : slosh.tilt(at: now), bottomInset: bottomInset
        )
    }

    // MARK: - 画面

    private struct Colors {
        var ink: Color
        var soft: Color
        var track: Color

        init(_ tone: Tone) {
            switch tone {
            case .dry: (ink, soft, track) = (Palette.ink, Palette.ink2, Palette.lineStrong)
            case .wet: (ink, soft, track) = (Palette.onPrimary, Palette.onPrimary.opacity(0.85), Palette.onPrimary.opacity(0.35))
            case .ready: (ink, soft, track) = (Palette.onSun, Palette.onSun.opacity(0.8), Palette.onSun.opacity(0.25))
            }
        }
    }

    private func content(_ tone: Tone) -> some View {
        let colors = Colors(tone)
        return VStack(spacing: 0) {
            Color.clear.frame(height: 64).overlay { clock(colors) }
            Spacer(minLength: 0)
            VStack(spacing: 6) {
                Text(next.exerciseName).font(.system(.title2, weight: .bold)).foregroundStyle(colors.ink)
                    .multilineTextAlignment(.center).lineLimit(2)
                Text([next.position, previous].compactMap(\.self).joined(separator: " · "))
                    .font(.fmRow).monospacedDigit().foregroundStyle(colors.soft).lineLimit(1).minimumScaleFactor(0.75)
            }
            if isBodyweight {
                number(reps, unit: "次", size: 128, colors).padding(.top, 12)
                Text("自重").font(.system(size: 34, weight: .bold, design: .rounded)).foregroundStyle(colors.ink)
                    .frame(height: 82)
            } else {
                weight(colors).padding(.top, 12)
                number(reps, unit: "次", size: 76, colors).padding(.top, -8)
            }
            Text(note ?? " ").font(.fmRow.weight(.semibold)).foregroundStyle(colors.ink)
                .contentTransition(.opacity).padding(.top, 10)
            dashes(colors).padding(.top, 20)
            Spacer(minLength: 0)
            // 给底部的按钮留出位置；调数字时按钮收起来了，不用留。
            Color.clear.frame(height: session.editing == nil ? 176 : 12)
        }
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .animation(.snappy(duration: 0.4), value: next)
    }

    /// 上次同一组做了多少，抬头就能比。
    private var previous: String? {
        guard let exercise = draft.exercises.first(where: { $0.id == next.exerciseID }),
              let index = exercise.sets.firstIndex(where: { $0.id == next.setID }) else { return nil }
        return exercise.previousSet(at: index).map { "上次 \($0.loadText(next.unit))" }
    }

    private var reps: String { next.set.reps.map(String.init) ?? "–" }

    /// 自重动作没加重时，重量不占大字。
    private var isBodyweight: Bool {
        next.set.totalKg == 0 && draft.exercises.first { $0.id == next.exerciseID }?.allowsBlankWeight == true
    }

    /// 两边不一样重，得分开看。
    private var isUneven: Bool { next.isSplit && next.set.leftKg != next.set.weightKg }

    private func text(_ kilograms: Double?) -> String { kilograms.map(next.unit.number) ?? "–" }

    @ViewBuilder private func weight(_ colors: Colors) -> some View {
        if next.set.weightKg == nil, next.set.leftKg == nil {
            Text("点这里填重量").font(.system(size: 34, weight: .bold, design: .rounded)).foregroundStyle(colors.ink)
                .padding(.horizontal, 24).frame(height: 88)
                .overlay { RoundedRectangle(cornerRadius: 24).strokeBorder(colors.track, style: .init(lineWidth: 2, dash: [7, 6])) }
                .frame(height: 153)
        } else if isUneven {
            let sides = [("左", text(next.set.leftKg)), ("右", text(next.set.weightKg))]
            // 两边用同一个字号，看位数多的那个能放多大。
            let size: CGFloat = switch sides.map(\.1.count).max() ?? 0 { case ...3: 72; case 4: 64; default: 54 }
            HStack(spacing: 0) {
                ForEach(sides, id: \.0) { side, value in
                    VStack(spacing: 0) {
                        Text(side).font(.system(size: 22, weight: .bold, design: .rounded)).foregroundStyle(colors.soft)
                        number(value, unit: next.unit.rawValue, size: size, colors)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .frame(height: 153)
        } else {
            number(text(next.set.weightKg), unit: next.unit.rawValue, note: next.isSplit ? "每边" : nil, size: 128, colors)
        }
    }

    @ViewBuilder private func clock(_ colors: Colors) -> some View {
        if draft.isPaused {
            Text("已暂停").font(.system(size: 34, weight: .bold, design: .rounded)).foregroundStyle(colors.ink)
        } else if let rest = draft.rest, isResting {
            Text(timerInterval: rest.startedAt...max(rest.startedAt, rest.endsAt), countsDown: true)
                .font(.system(size: 40, weight: .semibold, design: .rounded)).monospacedDigit().foregroundStyle(colors.ink)
        } else if isReady {
            Text("该上了").font(.system(size: 34, weight: .bold, design: .rounded)).foregroundStyle(colors.ink)
        }
    }

    private func number(_ value: String, unit: String, note: String? = nil, size: CGFloat, _ colors: Colors) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(value).font(.system(size: size, weight: .heavy, design: .rounded)).monospacedDigit()
                .contentTransition(.numericText())
            Text(unit).font(.system(size: size * 0.22, weight: .bold, design: .rounded))
                .overlay(alignment: .bottomLeading) {
                    // 叠在单位上面，不占宽度，大数字的位置不动。
                    if let note {
                        Text(note).font(.system(size: size * 0.18, weight: .bold, design: .rounded)).fixedSize()
                            .foregroundStyle(colors.soft).offset(y: -size * 0.27)
                    }
                }
        }
        .foregroundStyle(colors.ink).lineLimit(1).minimumScaleFactor(0.5)
    }

    /// 这个动作的每一组，做完的填满。
    private func dashes(_ colors: Colors) -> some View {
        let sets = draft.exercises.first { $0.id == next.exerciseID }?.sets ?? []
        return HStack(spacing: 6) {
            ForEach(sets) { set in
                Capsule().fill(set.isCompleted ? colors.ink : colors.track)
                    .frame(width: set.id == next.setID ? 28 : 14, height: 6)
            }
        }
    }

    /// 数字为什么是这个。刚答完感觉的优先。
    private var note: String? {
        // 回头改做完的那组时，说的是后面几组，不写。
        if next.set.isCompleted { return nil }
        let exercise = draft.exercises.first { $0.id == next.exerciseID }
        if let adjustment = exercise?.adjustment {
            // 又做完一组后，「刚才」说的就不是它了。
            return adjustment.setID == exercise?.sets.last(where: \.isCompleted)?.id ? adjustment.note : nil
        }
        return exercise?.note ?? (exercise?.previous.isEmpty == true ? "第一次练，先轻一点试" : nil)
    }

    // MARK: - 能点的

    private var controls: some View {
        GeometryReader { proxy in
            VStack(spacing: 12) {
                topRow.frame(height: 64)
                // 大数字直接点开就能改。
                VStack(spacing: 0) {
                    let weight = HStack(spacing: 0) {
                        if isUneven {
                            hitArea("左边重量", value: spoken(next.set.leftKg), .left)
                            hitArea("右边重量", value: spoken(next.set.weightKg), .weight)
                        } else {
                            hitArea(
                                next.isSplit ? "每边重量" : "重量", value: isBodyweight ? "自重" : spoken(next.set.weightKg),
                                next.isSplit ? .left : .weight
                            )
                        }
                    }
                    let reps = hitArea("次数", value: next.set.reps.map { "\($0) 次" }, .reps)
                    if isBodyweight { reps; weight } else { weight; reps }
                }
                .frame(height: max(0, proxy.size.height - 64 - 200))
                Spacer(minLength: 0)
            }
            VStack(spacing: 12) {
                Spacer(minLength: 0)
                if case .listening(let text) = listener.state {
                    heard(!text.isEmpty ? text : listener.isReady ? "说「八十公斤八个」，或者「做完了」" : "稍等")
                } else if case .failed(let text, let isPermission) = listener.state {
                    Button {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    } label: { heard(text) }
                    .buttonStyle(PressStyle()).disabled(!isPermission)
                } else if let done = draft.justDone {
                    JustDoneBar(set: done, draft: draft)
                }
                actions
            }
            .padding(.horizontal, 16).padding(.bottom, 12)
            .animation(.snappy(duration: 0.28), value: listener.state)
            .animation(.snappy(duration: 0.28), value: draft.justDone?.id)
        }
        .opacity(session.editing == nil ? 1 : 0)
        .animation(.snappy(duration: 0.2), value: session.editing == nil)
    }

    private var topRow: some View {
        HStack {
            if isResting && !draft.isPaused {
                small("−15", label: "少休息 15 秒") { session.adjustRest(by: -15) }
                Spacer()
                small("+15", label: "多休息 15 秒") { session.adjustRest(by: 15) }
            } else {
                Spacer()
            }
        }
        .padding(.horizontal, 16)
    }

    private func small(_ title: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.fmRow.weight(.semibold)).monospacedDigit().foregroundStyle(Palette.ink)
                .frame(minWidth: 60, minHeight: 44).background(Palette.card, in: .capsule)
                .overlay { Capsule().strokeBorder(Palette.line) }
        }
        .buttonStyle(PressStyle(scale: 0.92))
        .accessibilityLabel(label)
    }

    private func spoken(_ kilograms: Double?) -> String? {
        kilograms.map { "\(next.unit.number($0)) \(next.unit.spokenName)" }
    }

    private func hitArea(_ label: String, value: String?, _ field: SetField) -> some View {
        Button { session.editing = .init(setID: next.setID, field: field) } label: {
            Color.clear.contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityValue(value ?? "没填")
        .accessibilityHint("点一下修改")
    }

    private func heard(_ text: String) -> some View {
        Text(text).font(.fmHeading).foregroundStyle(Palette.ink)
            .frame(maxWidth: .infinity, minHeight: 60).padding(.horizontal, 16)
            .background(Palette.card, in: .rect(cornerRadius: 20))
            .transition(.move(edge: .bottom).combined(with: .opacity))
    }

    private var mainColors: (text: Color, fill: Color) {
        if isReady { return (Palette.sun, Palette.onSun) }
        if draft.isPaused { return (Palette.onSun, Palette.sun) }
        return isResting ? (Palette.ink, Palette.card) : (Palette.onPrimary, Palette.primary)
    }

    private var actions: some View {
        HStack(spacing: 12) {
            round("list.bullet", label: "全部动作", action: onShowAll)
                .contextMenu {
                    Button("换动作", systemImage: "arrow.left.arrow.right", action: onReplace)
                }
            Button {
                session.pressMain()
            } label: {
                Text(draft.isPaused ? "继续" : isResting ? "不歇了" : "做完了").font(.system(.title3, weight: .bold))
                    .foregroundStyle(mainColors.text)
                    .frame(maxWidth: .infinity, minHeight: 68)
                    .background(mainColors.fill, in: .capsule)
            }
            .buttonStyle(PressStyle())
            round("mic.fill", label: listener.isListening ? "说完了" : "说一声就记下") {
                if listener.isListening { listener.finish() } else { listener.start { session.hear($0) } }
            }
            .overlay {
                if listener.isListening {
                    VoiceBars(listener: listener, color: Palette.ink)
                        .frame(width: 66, height: 66).background(Palette.card, in: .circle)
                        .allowsHitTesting(false).transition(.opacity)
                }
            }
            .sensoryFeedback(trigger: listener.isReady) { _, isOn in isOn ? .impact(weight: .light) : nil }
        }
    }

    private func round(_ icon: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.title3.weight(.semibold)).foregroundStyle(Palette.ink)
                .contentTransition(.symbolEffect(.replace))
                .frame(width: 68, height: 68).background(Palette.card, in: .circle)
                .overlay { Circle().strokeBorder(Palette.line) }
        }
        .buttonStyle(PressStyle(scale: 0.92))
        .accessibilityLabel(label)
    }
}

/// 刚做完的那组：改数字、说感觉，点错了就撤回。
private struct JustDoneBar: View {
    let set: DraftSet
    let draft: SessionDraft
    @Environment(SessionStore.self) private var session

    /// 刚做完的那组可能是上一个动作的。
    private var unit: LoadUnit { draft.exercise(owning: set.id)?.loadUnit ?? .kg }

    var body: some View {
        HStack(spacing: 6) {
            Button(action: session.takeBack) {
                HStack(spacing: 6) {
                    Image(systemName: "arrow.uturn.backward").font(.fmBody.weight(.semibold))
                    if set.isWarmup { Text("撤回").font(.fmRow.weight(.semibold)) }
                }
                .foregroundStyle(Palette.ink)
                .padding(.horizontal, set.isWarmup ? 14 : 0)
                .frame(minWidth: 44, minHeight: 44).background(Palette.sunk, in: .capsule)
            }
            .buttonStyle(PressStyle(scale: 0.92))
            .accessibilityLabel("撤回刚才那组")
            Button { session.editing = .init(setID: set.id, field: .reps) } label: {
                VStack(alignment: .leading, spacing: 0) {
                    Text(set.isWarmup ? "刚才 · 热身" : "刚才").font(.fmSmall).foregroundStyle(Palette.ink3)
                    HStack(spacing: 3) {
                        Text(set.shortLoadText(unit)).font(.fmBody.weight(.semibold)).monospacedDigit().foregroundStyle(Palette.ink)
                        Image(systemName: "pencil").font(.fmSmall).foregroundStyle(Palette.ink3)
                    }
                    .lineLimit(1).minimumScaleFactor(0.7)
                }
                .padding(.leading, 4)
                .frame(maxWidth: .infinity, alignment: .leading).frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel("刚才那组，\(set.loadText(unit))")
            .accessibilityHint("点一下修改")
            if !set.isWarmup {
                ForEach(Effort.allCases, id: \.self) { effort in
                    let isOn = set.isRated == true && set.effort == effort
                    Button { session.rate(as: effort) } label: {
                        Text(effort.label).font(.fmRow.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
                            .foregroundStyle(isOn ? Palette.onSun : Palette.ink)
                            .frame(width: 58).frame(minHeight: 44)
                            .background(isOn ? Palette.sun : Palette.sunk, in: .capsule)
                    }
                    .buttonStyle(PressStyle(scale: 0.93))
                    .accessibilityAddTraits(isOn ? .isSelected : [])
                }
            }
        }
        .padding(8)
        .background(Palette.card, in: .capsule)
        .transition(.move(edge: .bottom).combined(with: .opacity))
    }
}

/// 全部做完：只剩保存。
struct AllDoneView: View {
    let draft: SessionDraft
    var onAdd: () -> Void
    @Environment(SessionStore.self) private var session
    /// 「做完了」原来的位置现在是别的按钮，紧跟着的第二下不能点到它们。
    @State private var isSettled = false

    var body: some View {
        VStack(spacing: 8) {
            Spacer()
            Text("都做完了").font(.fmTitle)
            Text("\(draft.completedSets) 组 · \(tonnage(draft.volumeKg))").font(.fmRow).monospacedDigit().opacity(0.8)
            Spacer()
            // 最后一组也能改、能说感觉、能撤回。
            if let done = draft.justDone { JustDoneBar(set: done, draft: draft).padding(.bottom, 4) }
            Button { session.pressMain() } label: {
                Group {
                    if session.saveState == .saving { ProgressView().tint(Palette.sun) } else { Text("保存这次训练") }
                }
                .font(.system(.title3, weight: .bold)).foregroundStyle(Palette.sun)
                .frame(maxWidth: .infinity, minHeight: 68).background(Palette.onSun, in: .capsule)
            }
            .buttonStyle(PressStyle())
            .disabled(session.saveState == .saving)
            HStack(spacing: 0) {
                if draft.extraSetExercise != nil {
                    Button("再来一组", action: session.addExtraSet).frame(maxWidth: .infinity, minHeight: 52)
                }
                Button("加动作", action: onAdd).frame(maxWidth: .infinity, minHeight: 52)
            }
            .font(.fmHeading).foregroundStyle(Palette.onSun)
        }
        .foregroundStyle(Palette.onSun)
        .padding(20)
        .frame(maxWidth: .infinity)
        .background(Palette.sun.ignoresSafeArea())
        .allowsHitTesting(isSettled)
        .task {
            try? await Task.sleep(for: .seconds(max(0, session.mainActionWait())))
            isSettled = true
        }
    }
}
