import SwiftUI

/// 教练的一条回答。
struct CoachReply: View {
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
            ForEach(Array(paragraphs.enumerated()), id: \.offset) { index, text in paragraph(text, isTitle: isTitle(at: index)) }
            if isStreaming && message.text.isEmpty {
                HStack(spacing: 8) {
                    Image(systemName: "ellipsis").symbolEffect(.variableColor.iterative).font(.fmConclusion)
                    Text(coach.doing).font(.fmCaption).contentTransition(.opacity)
                }
                .foregroundStyle(Palette.ink3)
                .animation(.smooth(duration: 0.2), value: coach.doing)
                .accessibilityElement(children: .combine)
            }
            if !isStreaming, let answer = message.answer {
                if isLast { ForEach(answer.options, id: \.self) { option in
                    FilledButton(title: option.text, kind: .secondary) { coach.choose(option) }
                } }
                if let workout = answer.workoutDraft { AdvisedWorkout(workout: workout) }
            }
            if !isStreaming, !message.text.isEmpty {
                HStack(spacing: 4) {
                    if let pill = message.answer?.pill { pillButton(pill) }
                    Spacer(minLength: 0)
                    CopyButton(text: message.text)
                    if isLast, !message.isIncomplete, message.answer?.isMedical != true {
                        tool("重新回答", "arrow.clockwise", action: coach.retry)
                    }
                }
                if isExpanded, let answer = message.answer { EvidenceDetail(answer: answer).transition(.opacity) }
            }
            if message.isIncomplete {
                HStack(spacing: 12) {
                    Text(message.failure ?? "停下了").foregroundStyle(message.failure == nil ? Palette.ink3 : Palette.danger)
                    if isLast { Button("再试一次", action: coach.retry).fontWeight(.semibold).frame(minHeight: 44) }
                }
                .font(.fmCaption)
            }
            if isLast, !isStreaming, let questions = message.answer?.followUps, !questions.isEmpty {
                VStack(alignment: .leading, spacing: 0) { ForEach(questions, id: \.self, content: followUp) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
        .animation(.smooth(duration: 0.25), value: isStreaming)
    }

    private var paragraphs: [String] {
        message.text.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    }

    /// 长回答里单独成行的短句是小标题：没有句尾标点，后面跟着一段长的。
    private func isTitle(at index: Int) -> Bool {
        let lines = paragraphs
        guard lines.indices.contains(index + 1), lines[index].count <= 16, lines[index + 1].count >= 24,
              let last = lines[index].last else { return false }
        return !"。！？，、；….!?,;".contains(last)
    }

    @ViewBuilder private func paragraph(_ text: String, isTitle: Bool) -> some View {
        if let bullet = ["- ", "• ", "* "].first(where: text.hasPrefix) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Circle().fill(Palette.ink3).frame(width: 5, height: 5).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 3 }
                styled(String(text.dropFirst(bullet.count)))
            }
        } else {
            styled(text).fontWeight(isTitle ? .semibold : nil).accessibilityAddTraits(isTitle ? .isHeader : [])
        }
    }

    /// 模型偶尔会加粗，按样式显示，不露出星号。
    private func styled(_ text: String) -> some View {
        Text((try? AttributedString(markdown: text)) ?? AttributedString(text))
            .font(.fmRow).lineSpacing(4).foregroundStyle(Palette.ink)
    }

    private func pillButton(_ pill: CoachAnswer.Pill) -> some View {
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
    }

    private func tool(_ label: String, _ icon: String, action: @escaping () -> Void) -> some View {
        Button(label, systemImage: icon, action: action).buttonStyle(QuietIconStyle())
    }

    private func followUp(_ question: String) -> some View {
        Button { coach.ask(CoachQuestion(message: question)) } label: {
            Text(question).font(.fmBody).foregroundStyle(Palette.ink)
                .padding(.horizontal, 14).frame(minHeight: 36)
                .overlay { Capsule().strokeBorder(Palette.lineStrong) }
                .frame(minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(PressStyle())
    }
}

/// 回答下面的小图标，不抢正文。
private struct QuietIconStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.labelStyle(.iconOnly).font(.fmBody).foregroundStyle(Palette.ink3)
            .frame(width: 44, height: 44).contentShape(.rect)
            .opacity(configuration.isPressed ? 0.5 : 1)
    }
}

private struct CopyButton: View {
    let text: String
    @State private var copiedCount = 0
    @State private var isCopied = false

    var body: some View {
        Button(isCopied ? "已复制" : "复制", systemImage: isCopied ? "checkmark" : "doc.on.doc") {
            UIPasteboard.general.string = text
            copiedCount += 1
        }
        .buttonStyle(QuietIconStyle())
        .contentTransition(.symbolEffect(.replace))
        .sensoryFeedback(.success, trigger: copiedCount)
        .task(id: copiedCount) {
            guard copiedCount > 0 else { return }
            isCopied = true
            try? await Task.sleep(for: .seconds(1.5))
            if !Task.isCancelled { isCopied = false }
        }
    }
}

/// 教练安排的一次训练，点一下带进准备页，在那里还能改。
private struct AdvisedWorkout: View {
    let workout: CoachAnswer.Workout
    @Environment(SessionStore.self) private var session

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 10) {
                Text(workout.title).font(.fmHeading).foregroundStyle(Palette.ink)
                ForEach(workout.exercises) { exercise in
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(exercise.exerciseName).foregroundStyle(Palette.ink)
                        Spacer(minLength: 0)
                        Text("\(exercise.sets) 组 × \(exercise.reps)").foregroundStyle(Palette.ink2).monospacedDigit().fixedSize()
                    }
                    .font(.fmBody)
                    .accessibilityElement(children: .combine)
                }
            }
            Text(workout.light ? "重量按你的记录填，再轻一成" : "重量按你的记录填，开始前都能改")
                .font(.fmCaption).foregroundStyle(Palette.ink3)
            if session.draft == nil {
                FilledButton(title: "照着练", icon: "arrow.right") { session.prepare(workout) }
            } else {
                FilledButton(title: "先回到正在练的", kind: .secondary, action: session.resume)
            }
        }
        .padding(16)
        .card()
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
