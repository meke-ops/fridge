import SwiftUI

struct AppRootView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var route = AppRoute.onboarding

    var body: some View {
        ZStack {
            switch route {
            case .onboarding:
                OnboardingView(
                    onSkip: showLogin,
                    onContinue: showLogin
                )
                .transition(.opacity)
            case .login:
                LoginView(
                    onContinueWithApple: showApp,
                    onContinueWithGoogle: showApp
                )
                .transition(.opacity)
            case .app:
                AppShellView()
                    .transition(.opacity)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("app.root")
    }

    private func showLogin() {
        withAnimation(
            .easeInOut(duration: reduceMotion ? 0.12 : FridgeMotion.Duration.interfaceTransition)
        ) {
            route = .login
        }
    }

    private func showApp() {
        withAnimation(
            .easeInOut(duration: reduceMotion ? 0.12 : FridgeMotion.Duration.interfaceTransition)
        ) {
            route = .app
        }
    }
}

private enum AppRoute {
    case onboarding
    case login
    case app
}

#Preview {
    AppRootView()
}
