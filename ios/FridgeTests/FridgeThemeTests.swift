import Testing
import SwiftUI
import UIKit
@testable import Fridge

struct FridgeThemeTests {
    @Test
    func spacingUsesAnEightPointGrid() {
        #expect(FridgeMetrics.spacing(0) == 0)
        #expect(FridgeMetrics.spacing(1) == 8)
        #expect(FridgeMetrics.spacing(3) == 24)
    }

    @Test
    func radiiMatchTheProductContract() {
        #expect(FridgeMetrics.Radius.small == 8)
        #expect(FridgeMetrics.Radius.medium == 11)
        #expect(FridgeMetrics.Radius.large == 16)
        #expect(FridgeMetrics.Radius.extraLarge == 24)
    }

    @Test
    func interactionMetricsAreNativeAndAccessible() {
        #expect(FridgeMetrics.minimumHitTarget == 44)
        #expect(FridgeMetrics.pageInset == 20)
    }

    @Test
    func typographyExposesOnlySemanticDynamicTypeRoles() {
        #expect(
            FridgeTextRole.allCases == [
                .display,
                .title,
                .heading,
                .body,
                .label,
                .caption,
                .metadata
            ]
        )
    }

    @Test
    func motionDurationsStayResponsive() {
        #expect(FridgeMotion.Duration.pressFeedback == 0.14)
        #expect(FridgeMotion.Duration.interfaceTransition == 0.22)
        #expect(FridgeMotion.Duration.interfaceTransition < 0.3)
    }

    @Test
    func semanticPaletteAdaptsToAppearance() {
        assertColor(
            FridgePalette.background,
            equals: UIColor.systemBackground,
            style: .light
        )
        assertColor(
            FridgePalette.background,
            equals: UIColor.systemBackground,
            style: .dark
        )
        assertColor(
            FridgePalette.surface,
            equals: UIColor.secondarySystemBackground,
            style: .light
        )
        assertColor(
            FridgePalette.surface,
            equals: UIColor.secondarySystemBackground,
            style: .dark
        )
        assertColor(
            FridgePalette.foreground,
            equals: UIColor.label,
            style: .light
        )
        assertColor(
            FridgePalette.muted,
            equals: UIColor.secondaryLabel,
            style: .dark
        )
        assertColor(FridgePalette.danger, equals: UIColor.systemRed, style: .light)
        assertColor(FridgePalette.success, equals: UIColor.systemGreen, style: .dark)
    }

    private func assertColor(
        _ color: SwiftUI.Color,
        equals expected: UIColor,
        style: UIUserInterfaceStyle
    ) {
        let traits = UITraitCollection(userInterfaceStyle: style)
        let resolved = UIColor(color).resolvedColor(with: traits)
        let expectedResolved = expected.resolvedColor(with: traits)
        var red: CGFloat = 0
        var green: CGFloat = 0
        var blue: CGFloat = 0
        var alpha: CGFloat = 0
        var expectedRed: CGFloat = 0
        var expectedGreen: CGFloat = 0
        var expectedBlue: CGFloat = 0
        var expectedAlpha: CGFloat = 0

        #expect(resolved.getRed(&red, green: &green, blue: &blue, alpha: &alpha))
        #expect(
            expectedResolved.getRed(
                &expectedRed,
                green: &expectedGreen,
                blue: &expectedBlue,
                alpha: &expectedAlpha
            )
        )
        #expect(abs(red - expectedRed) < 0.001)
        #expect(abs(green - expectedGreen) < 0.001)
        #expect(abs(blue - expectedBlue) < 0.001)
        #expect(abs(alpha - expectedAlpha) < 0.001)
    }
}
