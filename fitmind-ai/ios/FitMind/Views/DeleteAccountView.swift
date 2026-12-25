import SwiftUI

/// 注销账号。说清删什么、备份怎么处理，不许诺「立即永久删除」。
struct DeleteAccountView: View {
    let user: User
    @Environment(AuthStore.self) private var auth
    @Environment(SessionStore.self) private var session
    @Environment(CoachStore.self) private var coach
    @State private var password = ""
    @State private var message: String?
    @State private var isConfirming = false
    @State private var isBusy = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("注销后找不回来").font(.fmConclusion).foregroundStyle(Palette.ink)
                Text("会从正在使用的数据库里删除 \(user.email) 的账号、全部训练记录和计划、训练档案、身体数据、经期记录、备忘录、教练对话、反馈和同意记录，并停止处理它们。网页版也一样登不上了。")
                Text("数据库备份里的副本会在保留期满后清除，期间不用于别的事。只退出登录不会删除任何数据。")
                SecureField("输入当前密码", text: $password)
                    .textContentType(.password).font(.fmRow)
                    .padding(.horizontal, 16).frame(minHeight: 52)
                    .background(Palette.card, in: .rect(cornerRadius: 12))
                    .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.line) }
                if let message { Text(message).foregroundStyle(Palette.danger) }
                Button { isConfirming = true } label: {
                    HStack(spacing: 8) {
                        if isBusy { ProgressView() }
                        Text(isBusy ? "注销中…" : "注销账号")
                    }
                    .font(.fmHeading).foregroundStyle(password.isEmpty ? Palette.ink3 : Palette.danger)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .background(password.isEmpty ? Palette.sunk : Palette.dangerSoft, in: .rect(cornerRadius: 16))
                }
                .buttonStyle(PressStyle())
                .disabled(password.isEmpty || isBusy)
                .confirmationDialog("注销这个账号？", isPresented: $isConfirming, titleVisibility: .visible) {
                    Button("注销账号，删除全部数据", role: .destructive) { Task { await delete() } }
                    Button("取消", role: .cancel) {}
                }
            }
            .font(.fmBody).foregroundStyle(Palette.ink2)
            .padding(20)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Palette.bg)
        .navigationTitle("注销账号").navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(isBusy)
        .onChange(of: password) { message = nil }
    }

    private func delete() async {
        isBusy = true
        message = nil
        defer { isBusy = false }
        do {
            try await auth.deleteAccount(password: password)
            session.forget()
            coach.startOver()
        } catch APIError.unauthorized {
            message = "密码不对，账号没有注销"
        } catch APIError.rateLimited {
            message = "试得太频繁了，过一会儿再来"
        } catch APIError.network {
            message = "没收到结果，账号可能还在。联网后再试一次"
        } catch {
            message = "这次没注销成，再试一次"
        }
    }
}
