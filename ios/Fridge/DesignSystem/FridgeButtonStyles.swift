import SwiftUI

enum FridgeButtonProminence {
    case glass
    case glassProminent
}

private struct FridgeGlassButtonModifier: ViewModifier {
    let prominence: FridgeButtonProminence
    let controlSize: ControlSize
    let expands: Bool
    let borderShape: ButtonBorderShape

    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOS 26, *) {
            nativeGlass(content)
        } else {
            materialFallback(content)
        }
    }

    @available(iOS 26, *)
    @ViewBuilder
    private func nativeGlass(_ content: Content) -> some View {
        switch prominence {
        case .glass:
            prepared(content)
                .buttonStyle(.glass)
                .accessibleButtonFrame(expands: expands)
        case .glassProminent:
            prepared(content)
                .buttonStyle(.glassProminent)
                .accessibleButtonFrame(expands: expands)
        }
    }

    @ViewBuilder
    private func materialFallback(_ content: Content) -> some View {
        switch prominence {
        case .glass:
            prepared(content)
                .buttonStyle(.bordered)
                .accessibleButtonFrame(expands: expands)
        case .glassProminent:
            prepared(content)
                .buttonStyle(.borderedProminent)
                .accessibleButtonFrame(expands: expands)
        }
    }

    private func prepared(_ content: Content) -> some View {
        content
            .font(FridgeTypography.font(for: .label))
            .controlSize(controlSize)
            .buttonBorderShape(borderShape)
    }
}

extension View {
    fileprivate func accessibleButtonFrame(expands: Bool) -> some View {
        frame(maxWidth: expands ? .infinity : nil)
            .frame(minHeight: FridgeMetrics.minimumHitTarget)
            .contentShape(.rect)
    }

    /// Uses native Liquid Glass on iOS 26+ and a system bordered style on older releases.
    func fridgeGlassButtonStyle(
        _ prominence: FridgeButtonProminence,
        controlSize: ControlSize = .large,
        expands: Bool = true,
        borderShape: ButtonBorderShape = .capsule
    ) -> some View {
        modifier(
            FridgeGlassButtonModifier(
                prominence: prominence,
                controlSize: controlSize,
                expands: expands,
                borderShape: borderShape
            )
        )
    }
}
