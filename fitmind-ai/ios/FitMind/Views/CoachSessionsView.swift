import SwiftUI

/// 以前和教练的对话，点开接着聊。
struct CoachSessionsView: View {
    @Environment(CoachStore.self) private var coach
    @Environment(\.dismiss) private var dismiss
    @State private var sessions: [CoachSession] = []
    @State private var nextCursor: String?
    @State private var state = LoadState.loading
    @State private var opening: String?
    @State private var failure: Failure?
    @State private var deleting: CoachSession?

    private struct Failure { var title: String; var detail: String }

    private enum LoadState { case loading, loaded, failed }

    var body: some View {
        NavigationStack {
            Group {
                switch state {
                case .loading: ProgressView()
                case .failed:
                    RetryView(title: "没取到以前的对话", detail: "检查一下网络再试。") { await load() }
                case .loaded where sessions.isEmpty:
                    EmptyPage(title: "还没有聊过", detail: "和教练聊过的都会留在这里。", button: "去问一句") { dismiss() }
                case .loaded: list
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Palette.bg)
            .navigationTitle("以前的对话")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button("关闭") { dismiss() } } }
        }
        .presentationDragIndicator(.visible)
        .task { await load() }
        .alert(failure?.title ?? "", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("好") {}
        } message: {
            Text(failure?.detail ?? "")
        }
        .confirmationDialog(
            "删掉「\(deleting?.shownTitle ?? "")」？",
            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
            titleVisibility: .visible, presenting: deleting
        ) { session in
            Button("删掉", role: .destructive) { delete(session) }
        } message: { _ in
            Text("删掉就找不回来了。训练记录不受影响。")
        }
    }

    private var list: some View {
        List {
            ForEach(CoachSession.sections(sessions)) { section in
                Section(section.id) {
                    ForEach(section.sessions) { session in
                        row(session).swipeActions {
                            // 先问一句，所以不用会让这一行立刻消失的 destructive。
                            Button("删掉") { deleting = session }.tint(Palette.danger)
                        }
                    }
                }
            }
            .listRowBackground(Palette.card)
            if nextCursor != nil {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
                    .task(id: nextCursor) { await loadMore() }
            }
        }
        .scrollContentBackground(.hidden)
    }

    private func row(_ session: CoachSession) -> some View {
        Button { open(session) } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(session.shownTitle).font(.fmRow.weight(.semibold)).foregroundStyle(Palette.ink)
                        Spacer(minLength: 0)
                        Text(session.timeLabel()).font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3)
                            .fixedSize()
                    }
                    .lineLimit(1)
                    if !session.preview.isEmpty {
                        Text(session.preview).font(.fmCaption).foregroundStyle(Palette.ink2).lineLimit(2)
                            .multilineTextAlignment(.leading)
                    }
                }
                if opening == session.id {
                    ProgressView()
                } else if coach.isCurrent(session) {
                    Image(systemName: "checkmark").font(.fmBody.bold()).foregroundStyle(Palette.primary)
                }
            }
            .frame(minHeight: 48).contentShape(.rect)
        }
        .disabled(opening != nil)
        .accessibilityAddTraits(coach.isCurrent(session) ? .isSelected : [])
    }

    private func load() async {
        do {
            let page = try await coach.sessions(after: nil)
            (sessions, nextCursor, state) = (page.items, page.nextCursor, .loaded)
        } catch is CancellationError {
        } catch {
            state = .failed
        }
    }

    private func loadMore() async {
        guard let cursor = nextCursor else { return }
        do {
            let page = try await coach.sessions(after: cursor)
            // 翻页途中排在前面的对话可能有了新消息，已经列出的不再列一遍。
            let known = Set(sessions.map(\.id))
            sessions += page.items.filter { !known.contains($0.id) }
            nextCursor = page.nextCursor
        } catch is CancellationError {
        } catch {
            // 断网时停一会儿再试，不弹窗打断翻看。
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { await loadMore() }
        }
    }

    private func open(_ session: CoachSession) {
        opening = session.id
        Task {
            defer { opening = nil }
            do {
                try await coach.open(session)
                dismiss()
            } catch APIError.notFound {
                sessions.removeAll { $0.id == session.id }
                failure = Failure(title: "打不开这次对话", detail: "它已经不在了。")
            } catch {
                failure = Failure(title: "打不开这次对话", detail: "检查一下网络再试。")
            }
        }
    }

    private func delete(_ session: CoachSession) {
        Task {
            do {
                try await coach.delete(session)
                withAnimation(.snappy) { sessions.removeAll { $0.id == session.id } }
            } catch {
                failure = Failure(title: "没删掉", detail: "检查一下网络再试。")
            }
        }
    }
}
