import SwiftUI

struct AppShellView: View {
    @State private var selection = AppTab.home

    var body: some View {
        TabView(selection: $selection) {
            HomeView(onSearch: previewAction)
                .tag(AppTab.home)

            ContentUnavailableView(
                "Shelves",
                systemImage: "circle.fill",
                description: Text("This screen is next in the build queue.")
            )
            .tag(AppTab.spaces)

            ContentUnavailableView(
                "Tidy",
                systemImage: "photo.stack",
                description: Text("This screen is next in the build queue.")
            )
            .tag(AppTab.tidy)
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        .animation(FridgeMotion.interfaceTransition, value: selection)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            FridgeBottomBar(
                selection: $selection,
                onAddAction: handleAddAction
            )
            .padding(.horizontal, FridgeMetrics.spacing(1.5))
            .padding(.bottom, FridgeMetrics.spacing(1))
        }
        .background(FridgePalette.background)
    }

    private func previewAction() {}

    private func handleAddAction(_ action: AddAction) {
        switch action {
        case .note, .link, .photos, .camera:
            previewAction()
        }
    }
}

private enum AppTab: Hashable {
    case home
    case spaces
    case tidy
}

private enum AddAction: String, CaseIterable, Identifiable {
    case note
    case link
    case photos
    case camera

    var id: Self { self }

    var title: String {
        switch self {
        case .note:
            "Note"
        case .link:
            "Link"
        case .photos:
            "Photos"
        case .camera:
            "Camera"
        }
    }

    var systemImage: String {
        switch self {
        case .note:
            "square.and.pencil"
        case .link:
            "link"
        case .photos:
            "photo.on.rectangle"
        case .camera:
            "camera"
        }
    }
}

private struct FridgeBottomBar: View {
    @Binding var selection: AppTab
    let onAddAction: (AddAction) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isAddMenuExpanded = false

    var body: some View {
        if #available(iOS 26, *) {
            GlassEffectContainer(spacing: FridgeMetrics.spacing(1.5)) {
                barContent
            }
        } else {
            barContent
        }
    }

    private var barContent: some View {
        GeometryReader { proxy in
            let spacing = FridgeMetrics.spacing(1.5)
            let actionSize: CGFloat = 54
            let availablePillWidth = max(0, proxy.size.width - actionSize - spacing)
            let collapsedPillWidth = min(250, availablePillWidth)
            let pillWidth = isAddMenuExpanded ? availablePillWidth : collapsedPillWidth
            // Resting state centers the pill on the screen; expanding slides
            // it left so the action row can take the full width next to "+".
            let centeredOffset = min(
                (proxy.size.width - collapsedPillWidth) / 2,
                availablePillWidth - collapsedPillWidth
            )
            let pillOffset = isAddMenuExpanded ? 0 : max(0, centeredOffset)

            ZStack(alignment: .leading) {
                HStack {
                    Spacer(minLength: 0)

                    FridgeAddMenuButton(
                        isExpanded: isAddMenuExpanded,
                        action: toggleAddMenu
                    )
                }

                FridgeExpandableTabPill(
                    selection: $selection,
                    isAddMenuExpanded: isAddMenuExpanded,
                    onAddAction: selectAddAction
                )
                .frame(width: pillWidth)
                .offset(x: pillOffset)
            }
        }
        .frame(height: 54)
        .animation(menuAnimation, value: isAddMenuExpanded)
    }

    private var menuAnimation: Animation {
        reduceMotion
            ? .easeOut(duration: 0.16)
            : .spring(response: 0.34, dampingFraction: 0.86)
    }

    private func toggleAddMenu() {
        isAddMenuExpanded.toggle()
    }

    private func selectAddAction(_ action: AddAction) {
        isAddMenuExpanded = false
        onAddAction(action)
    }
}

private struct FridgeExpandableTabPill: View {
    @Binding var selection: AppTab
    let isAddMenuExpanded: Bool
    let onAddAction: (AddAction) -> Void

    var body: some View {
        ZStack {
            if isAddMenuExpanded {
                FridgeAddActionContent(onSelect: onAddAction)
                    .transition(.scale(scale: 0.86).combined(with: .opacity))
            } else {
                FridgeTabPillContent(selection: $selection)
                    .transition(.scale(scale: 0.86).combined(with: .opacity))
            }
        }
        .padding(2)
        .frame(height: 54)
        .modifier(FridgeTabPillGlassModifier())
        .accessibilityElement(children: .contain)
        .accessibilityLabel(isAddMenuExpanded ? "Add menu" : "Tab bar")
    }
}

private struct FridgeTabPillContent: View {
    @Binding var selection: AppTab

    private static let tabs: [AppTab] = [.home, .spaces, .tidy]

    private static let segments = [
        FridgeSegment(
            id: "home",
            title: "The Door",
            systemImage: "diamond.fill",
            accessibilityIdentifier: "tab.home"
        ),
        FridgeSegment(
            id: "spaces",
            title: "Shelves",
            systemImage: "circle.fill",
            accessibilityIdentifier: "tab.spaces"
        ),
        FridgeSegment(
            id: "tidy",
            title: "Tidy",
            systemImage: "photo.stack",
            accessibilityIdentifier: "tab.tidy"
        )
    ]

    var body: some View {
        FridgeSegmentedTabPill(
            segments: Self.segments,
            selection: Binding(
                get: { Self.tabs.firstIndex(of: selection) ?? 0 },
                set: { selection = Self.tabs[min(max($0, 0), Self.tabs.count - 1)] }
            )
        )
    }
}

private struct FridgeAddActionContent: View {
    let onSelect: (AddAction) -> Void

    var body: some View {
        HStack(spacing: 0) {
            ForEach(AddAction.allCases) { action in
                Button {
                    onSelect(action)
                } label: {
                    VStack(spacing: 1) {
                        Image(systemName: action.systemImage)
                            .font(.system(size: 17, weight: .semibold))

                        Text(action.title)
                            .font(.system(size: 9, weight: .semibold))
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                    .foregroundStyle(FridgePalette.foreground)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("add.\(action.rawValue)")
            }
        }
    }
}

private struct FridgeAddMenuButton: View {
    let isExpanded: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: "plus")
                .font(.system(size: 17, weight: .semibold))
                .rotationEffect(.degrees(isExpanded ? 45 : 0))
                .frame(width: 54, height: 54)
                .contentShape(.circle)
        }
        .buttonStyle(.plain)
        .modifier(FridgeAddMenuGlassModifier())
        .accessibilityLabel(isExpanded ? "Close add menu" : "Add")
        .accessibilityIdentifier("home.add")
    }
}

private struct FridgeAddMenuGlassModifier: ViewModifier {
    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOS 26, *) {
            content
                .foregroundStyle(.white)
                .glassEffect(
                    .regular.tint(.black.opacity(0.74)).interactive(),
                    in: .circle
                )
        } else {
            content
                .foregroundStyle(.white)
                .background(.black.opacity(0.82), in: .circle)
                .overlay {
                    Circle()
                        .stroke(.white.opacity(0.16), lineWidth: 0.5)
                }
        }
    }
}

private struct FridgeTabPillGlassModifier: ViewModifier {
    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOS 26, *) {
            content
                .glassEffect(
                    .regular.tint(FridgePalette.surface.opacity(0.32)),
                    in: .capsule
                )
        } else {
            content
                .background(.ultraThinMaterial, in: .capsule)
                .overlay {
                    Capsule()
                        .stroke(FridgePalette.border.opacity(0.28), lineWidth: 0.5)
                }
        }
    }
}

#Preview {
    AppShellView()
}
