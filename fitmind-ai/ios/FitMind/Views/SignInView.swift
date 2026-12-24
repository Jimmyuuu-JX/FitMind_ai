import SwiftUI

struct SignInView: View {
    @Environment(AuthStore.self) private var auth
    @State private var email = ""
    @State private var password = ""
    @State private var message: String?
    @State private var isBusy = false
    @FocusState private var focus: Field?

    private enum Field { case email, password }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Image("Mascot").resizable().frame(width: 72, height: 72).clipShape(.rect(cornerRadius: 20))
                    .accessibilityHidden(true)
                Text("登录 FitMind").font(.fmTitle).foregroundStyle(Palette.ink)
                Text("用网页版的账号，训练记录是同一份。").font(.fmBody).foregroundStyle(Palette.ink2)

                VStack(spacing: 12) {
                    TextField("邮箱", text: $email)
                        .textContentType(.username).keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                        .focused($focus, equals: .email).submitLabel(.next)
                        .onSubmit { focus = .password }
                        .modifier(FieldBox(isFocused: focus == .email))
                    SecureField("密码", text: $password)
                        .textContentType(.password)
                        .focused($focus, equals: .password).submitLabel(.go)
                        .onSubmit(signIn)
                        .modifier(FieldBox(isFocused: focus == .password))
                }
                .padding(.top, 8)

                if let message {
                    Text(message).font(.fmBody).foregroundStyle(Palette.danger)
                        .transition(.opacity.combined(with: .move(edge: .top)))
                }
                FilledButton(title: isBusy ? "登录中…" : "登录", isBusy: isBusy, action: signIn)
            }
            .padding(20)
            .padding(.top, 48)
        }
        .scrollDismissesKeyboard(.interactively)
        .animation(.smooth(duration: 0.25), value: message)
    }

    private func signIn() {
        guard !email.isEmpty, !password.isEmpty else {
            message = "先填好邮箱和密码"
            return
        }
        focus = nil
        message = nil
        isBusy = true
        Task {
            defer { isBusy = false }
            do {
                try await auth.signIn(email: email, password: password)
            } catch APIError.unauthorized {
                message = "邮箱或密码不对"
            } catch APIError.rateLimited {
                message = "试得太频繁了，过一分钟再来"
            } catch APIError.network {
                message = "连不上 FitMind，检查一下网络"
            } catch {
                message = "这次没登上，再试一次"
            }
        }
    }
}

private struct FieldBox: ViewModifier {
    var isFocused: Bool

    func body(content: Content) -> some View {
        content
            .font(.fmRow)
            .padding(.horizontal, 16)
            .frame(minHeight: 52)
            .background(Palette.card, in: .rect(cornerRadius: 12))
            .overlay {
                RoundedRectangle(cornerRadius: 12)
                    .strokeBorder(isFocused ? Palette.primary : Palette.line, lineWidth: isFocused ? 2 : 1)
            }
            .animation(.snappy(duration: 0.2), value: isFocused)
    }
}
