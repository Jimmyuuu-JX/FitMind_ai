import SwiftUI

struct HomeView: View {
    let user: User
    @Environment(AuthStore.self) private var auth
    @Environment(WorkoutLibrary.self) private var library
    @Environment(SessionStore.self) private var session
    @State private var openingID: String?

    var body: some View {
        @Bindable var session = session
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    mainCard
                    recentSection
                }
                .padding(20)
            }
            .background(Palette.bg)
            .refreshable { await library.load() }
            .navigationTitle("\(greeting)，\(user.shownName)")
            .toolbar {
                Menu {
                    Text(user.email)
                    Button("退出登录", systemImage: "rectangle.portrait.and.arrow.right") {
                        session.persistNow()
                        Task { await auth.signOut() }
                    }
                } label: {
                    Image(systemName: "person.crop.circle")
                }
                .accessibilityLabel("我的")
            }
        }
        .overlay(alignment: .bottom) {
            if !session.isPresented { NoticeBar().padding(.bottom, 12) }
        }
        .sheet(isPresented: $session.isPresented, onDismiss: { if session.draft == nil { session.dismissSummary() } }) {
            SessionView()
        }
    }

    private var mainCard: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 16) {
                Image("Mascot").resizable().frame(width: 72, height: 72).clipShape(.rect(cornerRadius: 20))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    if let draft = session.draft {
                        Text("训练还在进行").font(.fmTitle).foregroundStyle(Palette.ink)
                        HStack(spacing: 4) {
                            Text(draft.startedAt, style: .timer)
                            Text("· \(draft.completedSets)/\(draft.totalSets) 组")
                        }
                        .font(.fmBody).monospacedDigit().foregroundStyle(Palette.ink2)
                    } else {
                        Text("开始今天的训练").font(.fmTitle).foregroundStyle(Palette.ink)
                        Text("练过的动作会按上次的重量填好").font(.fmBody).foregroundStyle(Palette.ink2)
                    }
                }
            }
            if session.draft == nil {
                FilledButton(title: "开始训练", action: session.startBlank)
            } else {
                FilledButton(title: "继续训练", action: session.resume)
            }
        }
        .padding(20)
        .card()
        .compositingGroup()
        .shadow(color: .black.opacity(0.06), radius: 15, y: 10)
        .animation(.smooth, value: session.draft == nil)
    }

    @ViewBuilder private var recentSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("照着练过的再来一次").font(.fmHeading).foregroundStyle(Palette.ink)
            switch library.state {
            case .loading:
                ForEach(0..<3, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: 20).fill(Palette.sunk).frame(height: 76)
                }
            case .failed:
                RetryView(title: "没取到训练记录", detail: "检查一下网络。现在也可以直接开始训练。") { await library.load() }
                    .frame(maxWidth: .infinity).card()
            case .loaded where library.recent.isEmpty:
                Text("练完的每一次都会出现在这里")
                    .font(.fmBody).foregroundStyle(Palette.ink3)
                    .frame(maxWidth: .infinity, minHeight: 88)
                    .overlay {
                        RoundedRectangle(cornerRadius: 20)
                            .strokeBorder(Palette.lineStrong, style: .init(lineWidth: 1, dash: [6, 5]))
                    }
            case .loaded:
                ForEach(library.recent.prefix(6)) { workout in
                    Button { open(workout) } label: { WorkoutRow(workout: workout, isOpening: openingID == workout.id) }
                        .buttonStyle(PressStyle())
                        .disabled(session.draft != nil || openingID != nil)
                }
                if session.draft != nil {
                    Text("先练完手上这次，再从这里开始").font(.fmCaption).foregroundStyle(Palette.ink3)
                }
            }
        }
    }

    private func open(_ workout: WorkoutSummary) {
        openingID = workout.id
        Task {
            await session.start(repeating: workout)
            openingID = nil
        }
    }

    private var greeting: String {
        switch Calendar.current.component(.hour, from: .now) {
        case 5..<11: "早上好"
        case 11..<13: "中午好"
        case 13..<18: "下午好"
        default: "晚上好"
        }
    }
}

private struct WorkoutRow: View {
    let workout: WorkoutSummary
    let isOpening: Bool
    @Environment(WorkoutLibrary.self) private var library

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.fmHeading).foregroundStyle(Palette.ink).lineLimit(1)
                Text(names).font(.fmBody).foregroundStyle(Palette.ink2).lineLimit(1)
                Text(facts).font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3)
            }
            Spacer(minLength: 0)
            if isOpening {
                ProgressView()
            } else {
                Image(systemName: "arrow.clockwise").foregroundStyle(Palette.primary).accessibilityHidden(true)
            }
        }
        .padding(16)
        .contentShape(.rect)
        .card()
    }

    private var title: String {
        if let note = workout.notes?.trimmingCharacters(in: .whitespacesAndNewlines), !note.isEmpty { return note }
        let parts = workout.muscleGroups.map { BodyPart(muscleCode: $0) }
        return BodyPart.allCases.max { a, b in parts.count { $0 == a } < parts.count { $0 == b } }?.rawValue ?? "训练"
    }

    private var names: String {
        let names = (workout.exerciseIds ?? []).compactMap { library.exercises[$0]?.nameZh }
        return names.joined(separator: " · ")
    }

    private var facts: String {
        let day = if Calendar.current.isDateInToday(workout.performedAt) {
            "今天"
        } else if Calendar.current.isDateInYesterday(workout.performedAt) {
            "昨天"
        } else {
            workout.performedAt.formatted(.dateTime.month().day().locale(Locale(identifier: "zh_CN")))
        }
        let minutes = workout.durationMinutes.map { " · \($0) 分钟" } ?? ""
        return "\(day) · \(workout.setsCount) 组\(minutes)"
    }
}
