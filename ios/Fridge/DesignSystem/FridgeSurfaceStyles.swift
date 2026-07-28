import SwiftUI

private struct FridgeSurfaceModifier: ViewModifier {
    let padding: CGFloat

    func body(content: Content) -> some View {
        content
            .padding(padding)
            .background(
                FridgePalette.surface,
                in: .rect(cornerRadius: FridgeMetrics.Radius.large)
            )
    }
}

extension View {
    func fridgeSurface(
        padding: CGFloat = FridgeMetrics.spacing(2)
    ) -> some View {
        modifier(FridgeSurfaceModifier(padding: padding))
    }
}
