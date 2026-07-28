import SwiftUI

struct DesignSystemCatalogView: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: FridgeMetrics.spacing(4)) {
                header
                typeSample
                glassButtonSample
            }
            .padding(.horizontal, FridgeMetrics.pageInset)
            .padding(.vertical, FridgeMetrics.spacing(4))
        }
        .background(FridgePalette.background)
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: FridgeMetrics.spacing(1)) {
            Text("Fridge")
                .fridgeTextStyle(.display)
                .foregroundStyle(FridgePalette.foreground)

            Text("Native, quiet and content-first.")
                .fridgeTextStyle(.body)
                .foregroundStyle(FridgePalette.muted)
        }
        .accessibilityElement(children: .combine)
    }

    private var typeSample: some View {
        VStack(alignment: .leading, spacing: FridgeMetrics.spacing(1)) {
            Text("System foundations")
                .fridgeTextStyle(.title)
                .foregroundStyle(FridgePalette.foreground)

            Text(
                "Typography, color and controls follow iOS semantics "
                    + "and adapt automatically to appearance and accessibility settings."
            )
            .fridgeTextStyle(.body)
            .foregroundStyle(FridgePalette.muted)
        }
        .fridgeSurface()
    }

    private var glassButtonSample: some View {
        VStack(alignment: .leading, spacing: FridgeMetrics.spacing(2)) {
            VStack(alignment: .leading, spacing: FridgeMetrics.spacing(0.5)) {
                Text("Liquid Glass buttons")
                    .fridgeTextStyle(.heading)
                    .foregroundStyle(FridgePalette.foreground)

                Text("Native on iOS 26 and later, with a system fallback.")
                    .fridgeTextStyle(.metadata)
                    .foregroundStyle(FridgePalette.muted)
            }

            Button("Prominent action", action: previewAction)
                .fridgeGlassButtonStyle(.glassProminent)
                .accessibilityIdentifier("design-system.glass-prominent")

            Button("Glass action", action: previewAction)
                .fridgeGlassButtonStyle(.glass)
                .accessibilityIdentifier("design-system.glass")

            HStack(spacing: FridgeMetrics.spacing(1)) {
                Button("Delete", role: .destructive, action: previewAction)
                    .foregroundStyle(FridgePalette.danger)
                    .fridgeGlassButtonStyle(.glass, controlSize: .regular)
                    .accessibilityIdentifier("design-system.glass-destructive")

                Button("Disabled", action: previewAction)
                    .fridgeGlassButtonStyle(.glass, controlSize: .regular)
                    .disabled(true)
                    .accessibilityIdentifier("design-system.glass-disabled")
            }
        }
    }

    private func previewAction() {}
}

#Preview {
    DesignSystemCatalogView()
}
