import SwiftUI

struct LoginView: View {
    let onContinueWithApple: () -> Void
    let onContinueWithGoogle: () -> Void

    var body: some View {
        GeometryReader { geometry in
            ScrollView {
                VStack(spacing: 0) {
                    Text(LoginContent.title)
                        .font(.title3.weight(.regular))
                        .multilineTextAlignment(.center)
                        .foregroundStyle(FridgePalette.foreground)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, FridgeMetrics.spacing(2))
                        .padding(.top, geometry.size.height * 0.07)
                        .accessibilityIdentifier("login.title")

                    Spacer(minLength: FridgeMetrics.spacing(8))

                    LoginProviderButtons(
                        onContinueWithApple: onContinueWithApple,
                        onContinueWithGoogle: onContinueWithGoogle
                    )
                    .padding(.horizontal, FridgeMetrics.spacing(2))
                    .padding(.bottom, FridgeMetrics.spacing(4))
                }
                .frame(minHeight: geometry.size.height)
                .padding(.horizontal, FridgeMetrics.spacing(3.5))
            }
            .scrollIndicators(.hidden)
        }
        .background(FridgePalette.background)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("login.root")
    }
}

private struct LoginProviderButtons: View {
    let onContinueWithApple: () -> Void
    let onContinueWithGoogle: () -> Void

    var body: some View {
        VStack(spacing: FridgeMetrics.spacing(1.5)) {
            Button(action: onContinueWithApple) {
                Label {
                    Text(LoginContent.appleButtonTitle)
                } icon: {
                    Image(systemName: "apple.logo")
                        .font(.title3.weight(.semibold))
                }
            }
            .buttonStyle(.loginProvider(.apple))
            .accessibilityIdentifier("login.apple")

            Button(action: onContinueWithGoogle) {
                Label {
                    Text(LoginContent.googleButtonTitle)
                } icon: {
                    Text("G")
                        .font(.title2.weight(.bold))
                        .accessibilityHidden(true)
                }
            }
            .buttonStyle(.loginProvider(.google))
            .accessibilityIdentifier("login.google")
        }
    }
}

private enum LoginProvider {
    case apple
    case google

    var fontWeight: Font.Weight {
        switch self {
        case .apple:
            .semibold
        case .google:
            .regular
        }
    }
}

private struct LoginProviderButtonStyle: ButtonStyle {
    let provider: LoginProvider

    @Environment(\.colorScheme) private var colorScheme

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.title3.weight(provider.fontWeight))
            .foregroundStyle(foregroundStyle)
            .frame(maxWidth: .infinity)
            .frame(minHeight: 52)
            .background(backgroundStyle)
            .clipShape(.capsule)
            .overlay {
                Capsule()
                    .stroke(FridgePalette.border.opacity(0.32), lineWidth: 0.5)
            }
            .contentShape(.capsule)
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .opacity(configuration.isPressed ? 0.88 : 1)
            .animation(FridgeMotion.press, value: configuration.isPressed)
    }

    private var foregroundStyle: Color {
        if provider == .apple {
            return colorScheme == .dark ? .black : .white
        }

        return colorScheme == .dark ? .white : .black
    }

    private var backgroundStyle: Color {
        if provider == .apple {
            return colorScheme == .dark ? .white : .black
        }

        return colorScheme == .dark ? FridgePalette.surface : .white
    }
}

private extension ButtonStyle where Self == LoginProviderButtonStyle {
    static func loginProvider(_ provider: LoginProvider) -> Self {
        LoginProviderButtonStyle(provider: provider)
    }
}

#Preview {
    LoginView(
        onContinueWithApple: {},
        onContinueWithGoogle: {}
    )
}
