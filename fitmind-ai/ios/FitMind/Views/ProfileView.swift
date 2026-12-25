import SafariServices
import SwiftUI

/// 我的：身体、其他、退出登录。
struct ProfileView: View {
    let user: User
    @Environment(AuthStore.self) private var auth
    @Environment(SessionStore.self) private var session
    @Environment(ProfileStore.self) private var profile
    @AppStorage(Appearance.key) private var appearance = Appearance.system
    @AppStorage(BodyDataView.unitKey) private var unit = WeightUnit.kg
    @State private var isEditingAthlete = false
    @State private var page: LegalPage?
    @State private var isSigningOut = false

    var body: some View {
        List {
            header
            Section("身体") {
                Button { isEditingAthlete = true } label: { row("训练档案", value: profile.athlete?.profile?.summary) }
                NavigationLink { BodyDataView() } label: { label("身体数据", value: latestBody) }
            }
            .listRowBackground(Palette.card)
            Section("其他") {
                Picker("外观", selection: $appearance) {
                    ForEach(Appearance.allCases, id: \.self) { Text($0.label).tag($0) }
                }
                .tint(Palette.ink3)
                Button { page = .privacy } label: { row("隐私政策") }
                Button { page = .terms } label: { row("用户协议") }
                NavigationLink { DeleteAccountView(user: user) } label: { label("注销账号") }
            }
            .listRowBackground(Palette.card)
            Section {
                FilledButton(title: isSigningOut ? "退出中…" : "退出登录", kind: .secondary, isBusy: isSigningOut) {
                    session.persistNow()
                    isSigningOut = true
                    Task { await auth.signOut() }
                }
            }
            .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
        }
        .font(.fmRow).foregroundStyle(Palette.ink)
        .scrollContentBackground(.hidden)
        .background(Palette.bg)
        .navigationTitle("我的").navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $isEditingAthlete) { AthleteProfileView() }
        .sheet(item: $page) { SafariPage(url: $0.url).ignoresSafeArea() }
        // 读不到就不写，不打扰。
        .task { try? await profile.loadAthlete() }
        .task { try? await profile.loadBody() }
    }

    private var header: some View {
        Section {
            HStack(spacing: 16) {
                Text(user.shownName.prefix(1).uppercased())
                    .font(.fmConclusion).foregroundStyle(Palette.primary)
                    .frame(width: 56, height: 56).background(Palette.card, in: .circle)
                    .overlay { Circle().strokeBorder(Palette.lineStrong) }
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(user.shownName).font(.fmConclusion).foregroundStyle(Palette.ink)
                    Text(user.email).font(.fmCaption).foregroundStyle(Palette.ink3)
                }
                .lineLimit(1)
            }
            .accessibilityElement(children: .combine)
        }
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 0))
    }

    private var latestBody: String? {
        profile.body?.items.first.map { item in
            item.values[.weightKg].map(unit.text) ?? item.date.dayLabel()
        }
    }

    private func label(_ title: String, value: String? = nil) -> some View {
        HStack {
            Text(title)
            Spacer()
            if let value { Text(value).foregroundStyle(Palette.ink3).monospacedDigit() }
        }
        .frame(minHeight: 28)
    }

    private func row(_ title: String, value: String? = nil) -> some View {
        HStack(spacing: 8) {
            label(title, value: value)
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
        }
        .contentShape(.rect)
    }
}

/// 协议在网站上只有一份，app 里直接打开它。
enum LegalPage: String, Identifiable {
    case privacy, terms

    var id: Self { self }
    var url: URL { APIClient.serverURL.appending(path: "legal/\(rawValue).html") }
}

struct SafariPage: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }
    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}

/// 存健康数据前单独问的那一次。
struct HealthConsentRow: View {
    let text: String
    @Binding var isAccepted: Bool
    @State private var page: LegalPage?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Button { isAccepted.toggle() } label: {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Image(systemName: isAccepted ? "checkmark.square.fill" : "square")
                        .font(.fmHeading).foregroundStyle(isAccepted ? Palette.primary : Palette.ink3)
                    Text(text).font(.fmCaption).foregroundStyle(Palette.ink2).multilineTextAlignment(.leading)
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(isAccepted ? .isSelected : [])
            Button("看隐私政策（版本 \(HealthConsent.policyVersion)）") { page = .privacy }
                .buttonStyle(.plain).font(.fmCaption.weight(.semibold)).foregroundStyle(Palette.primary)
                .frame(minHeight: 44).padding(.leading, 32)
        }
        .sheet(item: $page) { SafariPage(url: $0.url).ignoresSafeArea() }
    }
}
