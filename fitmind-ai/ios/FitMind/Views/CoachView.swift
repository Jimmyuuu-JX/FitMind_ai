import SwiftUI

struct CoachView: View {
    @Environment(CoachStore.self) private var coach
    @FocusState private var isTyping: Bool
    /// 新内容出来时跟着滚。
    @State private var isFollowing = true
    @State private var isNearBottom = true
    @State private var isShowingPast = false
    @State private var listener = SetListener()
    @State private var answeredAt = Date.distantPast
    @State private var replyHeight: CGFloat = 0
    @State private var questionHeight: CGFloat = 0
    @State private var visibleHeight: CGFloat = 0
    @Environment(\.openURL) private var openURL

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
            .navigationBarTitleDisplayMode(.inline)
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
            .onDisappear { listener.stop() }
            .onChange(of: coach.isAnswering) { if !coach.isAnswering { answeredAt = .now } }
            .sensoryFeedback(trigger: listener.isReady) { _, isOn in isOn ? .impact(weight: .light) : nil }
            .sensoryFeedback(trigger: coach.isAnswering) { _, isAnswering in isAnswering ? nil : .impact(weight: .light) }
        }
    }

    // MARK: - 还没开聊

    /// 键盘升起来或字号很大时放不下，要能滚，不然会把输入框挤到键盘后面。
    private var welcome: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(spacing: 24) {
                    Spacer(minLength: 0)
                    Image("Mascot").resizable().frame(width: 72, height: 72).clipShape(.rect(cornerRadius: 20))
                        .accessibilityHidden(true)
                    VStack(spacing: 4) {
                        Text("想问什么都可以").font(.fmConclusion).foregroundStyle(Palette.ink)
                        Text("训练、吃睡、随便聊都行").font(.fmBody).foregroundStyle(Palette.ink3)
                    }
                    Spacer(minLength: 0)
                    VStack(spacing: 0) {
                        suggestion("今天练什么")
                        Palette.line.frame(height: 1).padding(.leading, 16)
                        suggestion("我最近练得怎么样")
                        Palette.line.frame(height: 1).padding(.leading, 16)
                        suggestion("我是不是偏科")
                    }
                    .card()
                }
                .padding(.horizontal, 20).padding(.bottom, 8)
                .frame(minHeight: proxy.size.height)
            }
            .defaultScrollAnchor(.bottom)
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
        }
        .contentShape(.rect)
        .onTapGesture { isTyping = false }
    }

    private func suggestion(_ text: String) -> some View {
        Button { coach.ask(CoachQuestion(message: text)) } label: {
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
                .onChange(of: replyHeight) { follow(proxy) }
                .overlay(alignment: .bottom) {
                    if !isNearBottom, !isFollowing {
                        Button {
                            isFollowing = true
                            withAnimation(.snappy(duration: 0.32)) { proxy.scrollTo(Self.bottomID, anchor: .bottom) }
                        } label: {
                            Image(systemName: "arrow.down").font(.fmBody.bold()).foregroundStyle(Palette.ink)
                                .frame(width: 36, height: 36).background(Palette.card, in: .circle)
                                .overlay { Circle().strokeBorder(Palette.lineStrong) }
                                .frame(width: 44, height: 44).contentShape(.rect)
                        }
                        .buttonStyle(PressStyle(scale: 0.9))
                        .accessibilityLabel("回到最新")
                        .padding(.bottom, 8)
                        .transition(.opacity.combined(with: .scale(scale: 0.9)))
                    }
                }
                .animation(.snappy(duration: 0.2), value: isNearBottom || isFollowing)
        }
    }

    /// 一屏放得下就跟着写到底；放不下就把问题停在顶上，让人从头读。
    private func follow(_ proxy: ScrollViewProxy) {
        // 断线接回来的回答是一下子全到的，那时已经算答完了。
        guard isFollowing, coach.isAnswering || answeredAt.timeIntervalSinceNow > -1 else { return }
        guard replyHeight + questionHeight > visibleHeight, let question = lastQuestionID else {
            return proxy.scrollTo(Self.bottomID, anchor: .bottom)
        }
        isFollowing = false
        withAnimation(.snappy(duration: 0.32)) { proxy.scrollTo(question, anchor: UnitPoint(x: 0.5, y: 0.02)) }
    }

    private var lastQuestionID: UUID? { coach.messages.last { $0.role == .user }?.id }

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
                            .contentShape(.contextMenuPreview, .rect(cornerRadius: 20))
                            .contextMenu {
                                Button("复制", systemImage: "doc.on.doc") { UIPasteboard.general.string = message.text }
                                if message.id == lastQuestionID, !coach.isAnswering {
                                    Button("改一改再问", systemImage: "pencil", action: edit)
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: .trailing).padding(.leading, 48)
                            .onGeometryChange(for: CGFloat.self, of: \.size.height) {
                                // 加上上下的留白。
                                if message.id == lastQuestionID { questionHeight = $0 + 48 }
                            }
                    } else {
                        CoachReply(message: message, isLast: isLast, isStreaming: isLast && coach.isAnswering)
                            .onGeometryChange(for: CGFloat.self, of: \.size.height) { if isLast { replyHeight = $0 } }
                    }
                }
            }
            .padding(20)
            Color.clear.frame(height: 1).id(Self.bottomID)
        }
        .defaultScrollAnchor(.bottom)
        .onScrollGeometryChange(for: CGFloat.self) { geometry in
            geometry.containerSize.height - geometry.contentInsets.top - geometry.contentInsets.bottom
        } action: { _, height in
            visibleHeight = height
        }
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

    private func edit() {
        coach.edit()
        isTyping = true
    }

    private func listen() {
        isTyping = false
        // 先放进输入框，听错了还能改。
        listener.start(pause: 1.8) { text in
            guard !text.isEmpty else { return listener.fail("没听到声音，再说一次", isPermission: false) }
            coach.input = text
            isTyping = true
        }
    }

    private enum Action { case send, stop, listen, endListening }

    private var action: Action {
        if coach.isAnswering { return .stop }
        if listener.isListening { return .endListening }
        return coach.input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? .listen : .send
    }

    private var composer: some View {
        VStack(spacing: 0) {
            if coach.isEditing {
                HStack {
                    Text("改好发出去，会换掉刚才的回答").foregroundStyle(Palette.ink2)
                    Spacer()
                    Button("不改了") {
                        coach.cancelEditing()
                        isTyping = false
                    }
                    .fontWeight(.semibold).foregroundStyle(Palette.primary).frame(minHeight: 44)
                }
                .font(.fmCaption).padding(.horizontal, 24)
            }
            if case .failed(let text, let isPermission) = listener.state {
                Button(text) { if isPermission { openURL(URL(string: UIApplication.openSettingsURLString)!) } }
                    .font(.fmCaption).foregroundStyle(Palette.danger).frame(minHeight: 44).disabled(!isPermission)
            }
            inputRow
        }
        .animation(.snappy(duration: 0.24), value: coach.isEditing)
        .animation(.snappy(duration: 0.24), value: listener.state)
    }

    private var inputRow: some View {
        @Bindable var coach = coach
        return HStack(alignment: .bottom, spacing: 8) {
            if case .listening(let heard) = listener.state {
                VoiceBars(listener: listener).frame(height: 44).padding(.leading, 16)
                Text(!heard.isEmpty ? heard : listener.isReady ? "在听，说吧" : "稍等")
                    .font(.fmRow).foregroundStyle(heard.isEmpty ? Palette.ink3 : Palette.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 12)
            } else {
                TextField("问教练", text: $coach.input, axis: .vertical)
                    .font(.fmRow).lineLimit(1...5).focused($isTyping)
                    .padding(.leading, 16).padding(.vertical, 12)
            }
            Button(action: act) {
                Image(systemName: icon)
                    .font(.fmRow.bold())
                    .foregroundStyle(action == .listen ? Palette.ink2 : Palette.onPrimary)
                    .frame(width: 36, height: 36)
                    .background(action == .listen ? Palette.sunk : Palette.primary, in: .circle)
                    .contentTransition(.symbolEffect(.replace))
                    .frame(width: 44, height: 44).contentShape(.rect)
            }
            .buttonStyle(PressStyle(scale: 0.9))
            .accessibilityLabel(actionLabel)
        }
        .background(Palette.card, in: .rect(cornerRadius: 24))
        .overlay { RoundedRectangle(cornerRadius: 24).strokeBorder(listener.isListening ? Palette.primary : Palette.lineStrong) }
        .padding(.horizontal, 12).padding(.vertical, 8)
    }

    private func act() {
        switch action {
        case .stop: coach.stop()
        case .send:
            coach.askTyped()
            isTyping = false
        // 刚写完时「停止」变成了「说话」，手快点到的不算。
        case .listen: if answeredAt.timeIntervalSinceNow < -0.8 { listen() }
        case .endListening: listener.finish()
        }
    }

    private var icon: String {
        switch action {
        case .stop: "stop.fill"
        case .send: "arrow.up"
        case .listen: "mic.fill"
        case .endListening: "checkmark"
        }
    }

    private var actionLabel: String {
        switch action {
        case .stop: "停止"
        case .send: "发送"
        case .listen: "说话提问"
        case .endListening: "说完了"
        }
    }
}
