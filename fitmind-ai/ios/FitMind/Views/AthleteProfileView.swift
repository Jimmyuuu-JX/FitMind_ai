import SwiftUI

/// 训练档案。读到存着的档案才显示表单，不然会拿默认值盖掉它。
struct AthleteProfileView: View {
    @Environment(ProfileStore.self) private var store
    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var draft = AthleteProfile()
    @State private var before = AthleteProfile()
    @State private var otherInjuries = ""
    @State private var state = LoadState.loading
    @State private var accepts = false
    @State private var isBusy = false
    @State private var message: String?
    @State private var isConfirmingRemoval = false

    private enum LoadState { case loading, ready, failed }

    var body: some View {
        NavigationStack {
            Group {
                switch state {
                case .loading: ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                case .failed:
                    RetryView(title: "没取到训练档案", detail: "存过的档案都还在，再试一次就好。") { await load() }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                case .ready: form
                }
            }
            .background(Palette.bg)
            .navigationTitle("训练档案").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() }.disabled(isBusy) }
                if state == .ready {
                    ToolbarItem(placement: .confirmationAction) {
                        Button { Task { await save() } } label: {
                            if isBusy { ProgressView() } else { Text("保存").fontWeight(.semibold) }
                        }
                        .disabled(isBusy || !canSave)
                    }
                }
            }
        }
        .interactiveDismissDisabled(isBusy || state == .ready && edited != before)
        .task { await load() }
    }

    private var form: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Text("教练按这些安排训练：没有的器械、会碰到伤的动作都会避开。").font(.fmBody).foregroundStyle(Palette.ink2)
                field("训练目标") {
                    chips(AthleteProfile.goals, isOn: { draft.goal == $0 }) { draft.goal = $0 }
                }
                field("每周练几天") {
                    HStack(spacing: 6) {
                        ForEach(1...7, id: \.self) { day in
                            Button { draft.weeklyDays = day } label: {
                                Text("\(day)").font(.fmRow.weight(.semibold)).monospacedDigit()
                                    .foregroundStyle(draft.weeklyDays == day ? Palette.onPrimary : Palette.ink2)
                                    .frame(maxWidth: .infinity, minHeight: 44)
                                    .background(draft.weeklyDays == day ? Palette.primary : Palette.sunk, in: .capsule)
                            }
                            .buttonStyle(PressStyle())
                            .accessibilityLabel("每周 \(day) 天")
                            .accessibilityAddTraits(draft.weeklyDays == day ? .isSelected : [])
                        }
                    }
                }
                field("有哪些器械", note: "一个都不选，就当什么都有") {
                    chips(AthleteProfile.equipment, isOn: draft.availableEquipment.contains) { item in
                        if let index = draft.availableEquipment.firstIndex(of: item) { draft.availableEquipment.remove(at: index) }
                        else { draft.availableEquipment.append(item) }
                    }
                }
                field("伤病（可以不填）", note: "膝盖、肩和腰会用来避开相关动作，别的部位先帮你记着") {
                    chips(AthleteProfile.knownInjuries.map { ($0, $0) }, isOn: draft.injuryConstraints.contains) { item in
                        if let index = draft.injuryConstraints.firstIndex(of: item) { draft.injuryConstraints.remove(at: index) }
                        else { draft.injuryConstraints.append(item) }
                    }
                    TextField("别的部位，用逗号分开", text: $otherInjuries)
                        .font(.fmRow).padding(.horizontal, 16).frame(minHeight: 48)
                        .background(Palette.card, in: .rect(cornerRadius: 12))
                        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.line) }
                }
                if needsConsent {
                    HealthConsentRow(
                        text: "伤病信息属于敏感个人信息。我同意本站存储并使用它，用于在训练计划中规避相关动作；用途仅此一项。不填写伤病约束不影响其他功能。",
                        isAccepted: $accepts
                    )
                    .padding(16).background(Palette.sunk, in: .rect(cornerRadius: 16))
                }
                if store.athlete?.profile?.injuryConstraints.isEmpty == false { removal }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(20)
            .disabled(isBusy)
            .animation(.snappy, value: needsConsent)
        }
        .scrollDismissesKeyboard(.interactively)
        .formMessage(message)
        .onChange(of: edited) { message = nil }
        .onChange(of: accepts) { if accepts { message = nil } }
    }

    private var removal: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("只删存着的伤病信息，训练记录、身体数据和档案其他内容不受影响。没有别的健康数据时，之前的同意也一并撤回。")
                .font(.fmCaption).foregroundStyle(Palette.ink2)
            Button("删除伤病信息") { isConfirmingRemoval = true }
                .font(.fmBody.weight(.semibold)).foregroundStyle(Palette.ink).frame(minHeight: 44)
                .confirmationDialog("删除存着的伤病信息？", isPresented: $isConfirmingRemoval, titleVisibility: .visible) {
                    Button("删除伤病信息", role: .destructive) { Task { await removeInjuries() } }
                    Button("取消", role: .cancel) {}
                }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16).background(Palette.sunk, in: .rect(cornerRadius: 16))
    }

    private func field(_ title: String, note: String? = nil, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.fmHeading).foregroundStyle(Palette.ink)
            content()
            if let note { Text(note).font(.fmCaption).foregroundStyle(Palette.ink3) }
        }
    }

    private func chips(
        _ items: [(String, String)], isOn: @escaping (String) -> Bool, tap: @escaping (String) -> Void
    ) -> some View {
        FlowLayout(spacing: 8) {
            ForEach(items, id: \.0) { item in Chip(title: item.1, isOn: isOn(item.0)) { tap(item.0) } }
        }
    }

    /// 选中的部位加上手写的，就是要存的伤病。
    private var edited: AthleteProfile {
        var profile = draft
        profile.injuryConstraints = AthleteProfile.injuryTags((draft.injuryConstraints + [otherInjuries]).joined(separator: ","))
        return profile
    }

    /// 还没存过档案时，默认值也能直接存。
    private var canSave: Bool { edited != before || store.athlete?.profile == nil }

    private var needsConsent: Bool {
        !edited.injuryConstraints.isEmpty && store.athlete?.healthConsentOnFile == false
    }

    private func load() async {
        state = .loading
        do {
            try await store.loadAthlete()
            show(store.athlete?.profile ?? AthleteProfile())
            state = .ready
        } catch is CancellationError {
        } catch {
            state = .failed
        }
    }

    private func show(_ profile: AthleteProfile) {
        draft = profile
        draft.injuryConstraints = profile.injuryConstraints.filter(AthleteProfile.knownInjuries.contains)
        otherInjuries = profile.injuryConstraints.filter { !AthleteProfile.knownInjuries.contains($0) }.joined(separator: "、")
        before = edited
    }

    private func save() async {
        if needsConsent && !accepts {
            message = "先勾选同意，或者把伤病清空再保存"
            return
        }
        isBusy = true
        message = nil
        defer { isBusy = false }
        let consents = needsConsent
        do {
            try await store.save(edited, consents: consents)
            session.notice = .init(text: "训练档案已保存")
            dismiss()
        } catch let error as APIError where error.isHealthConsentRejected {
            accepts = false
            message = consents ? "隐私政策更新了，先更新 app，或到网页版填写" : "存伤病信息前要你同意，勾选后再保存"
        } catch {
            message = "没存上，再试一次。填的都还在"
        }
    }

    private func removeInjuries() async {
        isBusy = true
        message = nil
        defer { isBusy = false }
        do {
            guard try await store.removeInjuries() else {
                message = "伤病信息还在，没删掉，再试一次"
                return
            }
            // 正在改的目标、天数和器械留着。
            draft.injuryConstraints = []
            otherInjuries = ""
            before.injuryConstraints = []
            accepts = false
        } catch {
            message = "还不能确认删没删掉，稍后重新打开看看"
        }
    }
}

/// 一行放不下就换行。
struct FlowLayout: Layout {
    var spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        let frames = place(subviews, in: width)
        return CGSize(width: proposal.width ?? frames.map(\.maxX).max() ?? 0, height: frames.map(\.maxY).max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (view, frame) in zip(subviews, place(subviews, in: bounds.width)) {
            view.place(at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY), proposal: .init(frame.size))
        }
    }

    private func place(_ subviews: Subviews, in width: CGFloat) -> [CGRect] {
        var point = CGPoint.zero, rowHeight: CGFloat = 0
        return subviews.map { view in
            let size = view.sizeThatFits(.unspecified)
            if point.x > 0, point.x + size.width > width {
                point = CGPoint(x: 0, y: point.y + rowHeight + spacing)
                rowHeight = 0
            }
            defer {
                point.x += size.width + spacing
                rowHeight = max(rowHeight, size.height)
            }
            return CGRect(origin: point, size: size)
        }
    }
}
