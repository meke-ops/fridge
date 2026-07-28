import SwiftUI

struct OnboardingView: View {
    let onSkip: () -> Void
    let onContinue: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var currentPage = OnboardingPage.problem
    @State private var hasAppeared = false

    var body: some View {
        GeometryReader { geometry in
            ScrollView {
                VStack(spacing: FridgeMetrics.spacing(3)) {
                    topBar
                    Spacer(minLength: FridgeMetrics.spacing(2))
                    pageContent(side: artworkSide(in: geometry.size))
                    Spacer(minLength: FridgeMetrics.spacing(2))
                    continueButton
                }
                .frame(minHeight: geometry.size.height)
                .padding(.horizontal, FridgeMetrics.pageInset)
                .padding(.vertical, FridgeMetrics.spacing(1))
            }
            .scrollIndicators(.hidden)
        }
        .background(FridgePalette.background)
        .task {
            hasAppeared = true
        }
    }

    private var topBar: some View {
        HStack {
            backButton
            Spacer()
            skipButton
        }
    }

    private var backButton: some View {
        Button(action: showPreviousPage) {
            FridgeIconView(icon: .back, size: 20)
                .frame(
                    width: FridgeMetrics.spacing(3),
                    height: FridgeMetrics.spacing(3)
                )
        }
        .fridgeGlassButtonStyle(
            .glass,
            controlSize: .regular,
            expands: false,
            borderShape: .circle
        )
        .offset(x: -FridgeMetrics.spacing(0.5))
        .opacity(currentPage.previous == nil ? 0 : 1)
        .disabled(currentPage.previous == nil)
        .accessibilityHidden(currentPage.previous == nil)
        .accessibilityLabel("Back")
        .accessibilityIdentifier("onboarding.back")
    }

    private var skipButton: some View {
        Button("Skip", action: onSkip)
            .fridgeGlassButtonStyle(
                .glass,
                controlSize: .regular,
                expands: false,
                borderShape: .roundedRectangle(
                    radius: FridgeMetrics.Radius.large
                )
            )
            .offset(x: FridgeMetrics.spacing(0.5))
            .accessibilityIdentifier("onboarding.skip")
    }

    private func pageContent(side: CGFloat) -> some View {
        ZStack {
            OnboardingPageContent(
                page: currentPage,
                artworkSide: side
            )
            .id(currentPage)
            .transition(.opacity)
        }
        .opacity(hasAppeared ? 1 : 0)
        .animation(
            OnboardingMotion.entrance(reduceMotion: reduceMotion),
            value: hasAppeared
        )
        .accessibilityElement(children: .contain)
        .accessibilityValue(
            "Step \(currentPage.rawValue + 1) of \(OnboardingPage.allCases.count)"
        )
    }

    private var continueButton: some View {
        Button(action: showNextPage) {
            Text("Continue")
                .padding(.horizontal, FridgeMetrics.spacing(1.5))
        }
        .fridgeGlassButtonStyle(
            .glass,
            controlSize: .large,
            expands: false,
            borderShape: .roundedRectangle(
                radius: FridgeMetrics.spacing(2.5)
            )
        )
        .padding(.bottom, FridgeMetrics.spacing(3))
        .accessibilityIdentifier("onboarding.continue")
    }

    private func showPreviousPage() {
        guard let previousPage = currentPage.previous else {
            return
        }

        withAnimation(OnboardingMotion.contentTransition(reduceMotion: reduceMotion)) {
            currentPage = previousPage
        }
    }

    private func showNextPage() {
        guard let nextPage = currentPage.next else {
            onContinue()
            return
        }

        withAnimation(OnboardingMotion.contentTransition(reduceMotion: reduceMotion)) {
            currentPage = nextPage
        }
    }

    private func artworkSide(in size: CGSize) -> CGFloat {
        min(size.width - (FridgeMetrics.pageInset * 2), size.height * 0.46)
    }
}

private struct OnboardingPageContent: View {
    let page: OnboardingPage
    let artworkSide: CGFloat

    var body: some View {
        VStack(spacing: FridgeMetrics.spacing(3)) {
            Text(page.message)
                .font(.title3.weight(.medium))
                .multilineTextAlignment(.center)
                .foregroundStyle(FridgePalette.foreground)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: 360)
                .accessibilityIdentifier("onboarding.message")

            Image(page.imageName)
                .resizable()
                .scaledToFill()
                .frame(width: artworkSide, height: artworkSide)
                .clipShape(.rect(cornerRadius: FridgeMetrics.Radius.extraLarge))
                .accessibilityHidden(true)
        }
    }
}

#Preview {
    OnboardingView(
        onSkip: {},
        onContinue: {}
    )
}
