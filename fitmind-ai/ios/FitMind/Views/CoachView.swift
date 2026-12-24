import SwiftUI

struct CoachView: View {
    @Environment(CoachStore.self) private var coach
    @FocusState private var isTyping: Bool
    /// 新内容出来时跟着滚。
    @State private var isFollowing = true
    @State private var isNearBottom = true
    @State private var isShowingPast = false

    var body: some View {
        NavigationStack {
            Group {
                if coach.messages.isEmpty { welcome } else { conversation.id(coach.openedCount) }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Palette.bg)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                VStack(spacing: 0) {
                    composer
                    if !isTyping { SessionShortcut() }
                }
                .background(Palette.bg)
            }
            .navigationTitle("教练")
            .navigationBarTitleDisplayMode(coach.messages.isEmpty ? .large : .inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("以前的对话", systemImage: "clock.arrow.circlepath") {
                        isTyping = false
                        isShowingPast = true
                    }
                    .disabled(coach.isAnswering)
                }
                if !coach.messages.isEmpty {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("新对话") { withAnimation(.smooth) { coach.startOver() } }.disabled(coach.isAnswering)
                    }
                }
            }
            .sheet(isPresented: $isShowingPast) { CoachSessionsView() }
        }
    }

    // MARK: - 还没开聊

    private var welcome: some View {
        VStack(spacing: 24) {
            Spacer()
            Image("Mascot").resizable().frame(width: 72, height: 72).clipShape(.rect(cornerRadius: 20))
                .accessibilityHidden(true)
            VStack(spacing: 4) {
                Text("想问什么都可以").font(.fmConclusion).foregroundStyle(Palette.ink)
                Text("训练、吃睡、随便聊都行").font(.fmBody).foregroundStyle(Palette.ink3)
            }
            Spacer()
            VStack(spacing: 0) {
                suggestion("我最近练得怎么样", mode: "training_overview")
                Palette.line.frame(height: 1).padding(.leading, 16)
                suggestion("今天练什么", mode: "next_training_focus")
                Palette.line.frame(height: 1).padding(.leading, 16)
                suggestion("我是不是偏科", mode: "training_imbalance")
            }
            .card()
        }
        .padding(.horizontal, 20).padding(.bottom, 8)
        .contentShape(.rect)
        .onTapGesture { isTyping = false }
    }

    private func suggestion(_ text: String, mode: String) -> some View {
        Button { coach.ask(CoachQuestion(mode: mode, message: text)) } label: {
            HStack {
                Text(text).font(.fmRow).foregroundStyle(Palette.ink)
                Spacer()
                Image(systemName: "arrow.up.right").font(.fmCaption).foregroundStyle(Palette.ink4)
            }
            .padding(.horizontal, 16).frame(minHeight: 52).contentShape(.rect)
        }
        .buttonStyle(PressStyle(scale: 0.98))
    }

    // MARK: - 对话

    private var conversation: some View {
        ScrollViewReader { proxy in
            messageList
                .onChange(of: coach.messages.count) {
                    isFollowing = true
                    withAnimation(.snappy(duration: 0.32)) { proxy.scrollTo(Self.bottomID, anchor: .bottom) }
                }
                .onChange(of: coach.messages.last) {
                    if isFollowing { proxy.scrollTo(Self.bottomID, anchor: .bottom) }
                }
        }
    }

    private static let bottomID = "bottom"

    private var messageList: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 20) {
                ForEach(coach.messages) { message in
                    let isLast = message.id == coach.messages.last?.id
                    if message.role == .user {
                        Text(message.text).font(.fmRow).foregroundStyle(Palette.onPrimary)
                            .padding(.horizontal, 16).padding(.vertical, 10)
                            .background(Palette.primary, in: .rect(
                                topLeadingRadius: 20, bottomLeadingRadius: 20, bottomTrailingRadius: 6, topTrailingRadius: 20
                            ))
                            .frame(maxWidth: .infinity, alignment: .trailing).padding(.leading, 48)
                    } else {
                        CoachReply(message: message, isLast: isLast, isStreaming: isLast && coach.isAnswering)
                    }
                }
            }
            .padding(20)
            Color.clear.frame(height: 1).id(Self.bottomID)
        }
        .defaultScrollAnchor(.bottom)
        .onScrollGeometryChange(for: Bool.self) { geometry in
            geometry.contentSize.height - geometry.visibleRect.maxY < 80
        } action: { _, isNear in
            isNearBottom = isNear
        }
        // 往回翻看时不拽人；自己翻回底部再接着跟。
        .onScrollPhaseChange { _, phase in
            if phase == .interacting { isFollowing = false } else if phase == .idle, isNearBottom { isFollowing = true }
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private var composer: some View {
        @Bindable var coach = coach
        let isEmpty = coach.input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return HStack(alignment: .bottom, spacing: 8) {
            TextField("问教练", text: $coach.input, axis: .vertical)
                .font(.fmRow).lineLimit(1...5).focused($isTyping)
                .padding(.leading, 16).padding(.vertical, 12)
            Button {
                if coach.isAnswering { coach.stop() } else {
                    coach.askTyped()
                    isTyping = false
                }
            } label: {
                Image(systemName: coach.isAnswering ? "stop.fill" : "arrow.up")
                    .font(.fmRow.bold())
                    .foregroundStyle(isEmpty && !coach.isAnswering ? Palette.ink4 : Palette.onPrimary)
                    .frame(width: 36, height: 36)
                    .background(isEmpty && !coach.isAnswering ? Palette.sunk : Palette.primary, in: .circle)
                    .contentTransition(.symbolEffect(.replace))
                    .frame(width: 44, height: 44).contentShape(.rect)
            }
            .buttonStyle(PressStyle(scale: 0.9))
            .disabled(isEmpty && !coach.isAnswering)
            .accessibilityLabel(coach.isAnswering ? "停止" : "发送")
        }
        .background(Palette.card, in: .rect(cornerRadius: 24))
        .overlay { RoundedRectangle(cornerRadius: 24).strokeBorder(Palette.lineStrong) }
        .padding(.horizontal, 12).padding(.vertical, 8)
    }
}

private struct CoachReply: View {
    let message: CoachStore.Message
    let isLast: Bool
    let isStreaming: Bool
    @Environment(CoachStore.self) private var coach
    @State private var isExpanded = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if message.answer?.isMedical == true {
                Text("这类情况先看医生").font(.fmBody.weight(.semibold)).foregroundStyle(Palette.danger)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                    .background(Palette.dangerSoft, in: .rect(cornerRadius: 12))
            }
            ForEach(Array(paragraphs.enumerated()), id: \.offset) { _, text in paragraph(text) }
            if isStreaming && message.text.isEmpty {
                HStack(spacing: 8) {
                    Image(systemName: "ellipsis").symbolEffect(.variableColor.iterative).font(.fmConclusion)
                    Text(coach.isReadingRecords ? "正在看你的训练记录" : "正在整理回答").font(.fmCaption)
                }
                .foregroundStyle(Palette.ink3)
            }
            if !isStreaming, let answer = message.answer {
                if isLast { ForEach(answer.options, id: \.self) { option in
                    FilledButton(title: option.text, kind: .secondary) { coach.choose(option) }
                } }
                if let pill = answer.pill { evidence(answer, pill) }
            }
            if let failure = message.failure {
                HStack(spacing: 12) {
                    Text(failure).foregroundStyle(Palette.danger)
                    if isLast { Button("再试一次", action: coach.retry).fontWeight(.semibold).frame(minHeight: 44) }
                }
                .font(.fmCaption)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
        .animation(.smooth(duration: 0.25), value: isStreaming)
    }

    private var paragraphs: [String] {
        message.text.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    }

    @ViewBuilder private func paragraph(_ text: String) -> some View {
        if let bullet = ["- ", "• ", "* "].first(where: text.hasPrefix) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Circle().fill(Palette.ink3).frame(width: 5, height: 5).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 3 }
                styled(String(text.dropFirst(bullet.count)))
            }
        } else {
            styled(text)
        }
    }

    /// 模型偶尔会加粗，按样式显示，不露出星号。
    private func styled(_ text: String) -> some View {
        Text((try? AttributedString(markdown: text)) ?? AttributedString(text))
            .font(.fmRow).lineSpacing(4).foregroundStyle(Palette.ink)
    }

    private func evidence(_ answer: CoachAnswer, _ pill: CoachAnswer.Pill) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Button { withAnimation(.snappy(duration: 0.28)) { isExpanded.toggle() } } label: {
                HStack(spacing: 6) {
                    Text(pill.text)
                    if pill.isExpandable {
                        Image(systemName: "chevron.down").font(.fmSmall.bold()).rotationEffect(.degrees(isExpanded ? 180 : 0))
                    }
                }
                .font(.fmCaption.weight(.semibold))
                .foregroundStyle(pill.tone == .ok ? Palette.onOkSoft : pill.tone == .warning ? Palette.onSunSoft : Palette.ink2)
                .padding(.horizontal, 12).frame(minHeight: 32)
                .background(pill.tone == .ok ? Palette.okSoft : pill.tone == .warning ? Palette.sunSoft : Palette.sunk, in: .capsule)
                .frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(PressStyle())
            .disabled(!pill.isExpandable)
            if isExpanded { EvidenceDetail(answer: answer).transition(.opacity) }
        }
    }
}

private struct EvidenceDetail: View {
    let answer: CoachAnswer
    @Environment(WorkoutLibrary.self) private var library

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let claims = answer.faithfulness?.unverifiedClaims, !claims.isEmpty {
                Text("这几个数字没在你的记录里对上：\(claims.joined(separator: "、"))").foregroundStyle(Palette.ink)
            }
            if let numbers = answer.faithfulness?.suggestedNumbers, !numbers.isEmpty {
                Text("这些数字是教练的建议，不是你的记录：\(numbers.joined(separator: "、"))").foregroundStyle(Palette.ink)
            }
            ForEach(workouts) { workout in
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(workout.performedAt.dayLabel()).foregroundStyle(Palette.ink3).frame(width: 64, alignment: .leading)
                    Text("\(names(workout)) · \(workout.setsCount) 组")
                }
            }
            if workouts.count < answer.workoutIDs.count {
                Text("另有 \(answer.workoutIDs.count - workouts.count) 次较早或已删除的训练").foregroundStyle(Palette.ink3)
            }
            ForEach(answer.sourceTitles, id: \.self) { Text("参考：〈\($0)〉") }
            ForEach(answer.answer?.limitations ?? [], id: \.self) { Text($0).foregroundStyle(Palette.ink3) }
        }
        .font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink2)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(Palette.sunk, in: .rect(cornerRadius: 12))
    }

    private var workouts: [WorkoutSummary] {
        let ids = Set(answer.workoutIDs)
        return library.recent.filter { ids.contains($0.id) }
    }

    private func names(_ workout: WorkoutSummary) -> String {
        let names = (workout.exerciseIds ?? []).compactMap { library.exercises[$0]?.nameZh }
        guard !names.isEmpty else { return workout.title }
        return names.prefix(2).joined(separator: "、") + (names.count > 2 ? "等 \(names.count) 个动作" : "")
    }
}
