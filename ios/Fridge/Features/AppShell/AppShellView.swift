import SwiftUI

struct AppShellView: View {
    @State private var selection = AppTab.home

    var body: some View {
        TabView(selection: tabSelection) {
            Tab(value: AppTab.home) {
                HomeView(onSearch: previewAction)
            } label: {
                Label("Home", image: FridgeIcon.home.rawValue)
                    .labelStyle(.iconOnly)
            }

            Tab(value: AppTab.spaces) {
                ContentUnavailableView(
                    "Shelves",
                    image: FridgeIcon.spaces.rawValue,
                    description: Text("This screen is next in the build queue.")
                )
            } label: {
                Label("Shelves", image: FridgeIcon.spaces.rawValue)
                    .labelStyle(.iconOnly)
            }

            Tab(value: AppTab.tidy) {
                ContentUnavailableView(
                    "Tidy",
                    image: FridgeIcon.tidy.rawValue,
                    description: Text("This screen is next in the build queue.")
                )
            } label: {
                Label("Tidy", image: FridgeIcon.tidy.rawValue)
                    .labelStyle(.iconOnly)
            }

            // The search role is what draws the detached circle beside the bar.
            // It is inert until the add flow is built: it never opens a screen
            // of its own, so its content is never shown.
            Tab(value: AppTab.add, role: .search) {
                Color.clear
            } label: {
                Label("Add", image: FridgeIcon.add.rawValue)
                    .labelStyle(.iconOnly)
            }
        }
        .overlay {
            FridgeAddButtonShield()
        }
        .background(FridgePalette.background)
    }

    /// Touches are swallowed by the shield, so this setter only runs for
    /// VoiceOver and keyboard activation — where the "+" is likewise inert.
    private var tabSelection: Binding<AppTab> {
        Binding(
            get: { selection },
            set: { tab in
                guard tab != .add else { return }
                selection = tab
            }
        )
    }

    private func previewAction() {}
}

private enum AppTab: Hashable {
    case home
    case spaces
    case tidy
    case add
}

/// An invisible hit target over the system's "+" circle. Without it a touch
/// would select the search-role tab and show its empty content; with it the
/// button simply does nothing until the add flow lands.
///
/// The frame is measured off the rendered iOS 26 bar on iPhone 17 Pro: a 62pt
/// circle inset 21pt from the bottom and trailing edges.
private struct FridgeAddButtonShield: View {
    private static let controlSize: CGFloat = 62
    private static let inset: CGFloat = 21

    var body: some View {
        // Full-screen container so the insets are measured from the physical
        // screen edge. The spacers do not hit-test, so content stays tappable.
        VStack(spacing: 0) {
            Spacer(minLength: 0)

            HStack(spacing: 0) {
                Spacer(minLength: 0)

                Color.clear
                    .frame(width: Self.controlSize, height: Self.controlSize)
                    .contentShape(.circle)
                    .onTapGesture {}
                    .accessibilityHidden(true)
            }
            .padding(.trailing, Self.inset)
            .padding(.bottom, Self.inset)
        }
        .ignoresSafeArea()
    }
}

#Preview {
    AppShellView()
}
