import SwiftUI

struct FridgeCircularGlassButton: View {
    let systemImage: String
    let accessibilityLabel: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 17, weight: .semibold))
                .frame(width: 54, height: 54)
                .contentShape(.circle)
        }
        .buttonStyle(.plain)
        .modifier(FridgeCircularGlassModifier())
        .accessibilityLabel(accessibilityLabel)
    }
}

private struct FridgeCircularGlassModifier: ViewModifier {
    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOS 26, *) {
            content
                .glassEffect(.regular.interactive(), in: .circle)
        } else {
            content
                .background(.ultraThinMaterial, in: .circle)
                .overlay {
                    Circle()
                        .stroke(FridgePalette.border.opacity(0.28), lineWidth: 0.5)
                }
        }
    }
}
