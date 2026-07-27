import SwiftUI

enum FridgeTextRole: CaseIterable {
    case display
    case title
    case heading
    case body
    case label
    case caption
    case metadata
}

enum FridgeTypography {
    static func font(for role: FridgeTextRole) -> Font {
        switch role {
        case .display:
            .system(.largeTitle, design: .default, weight: .bold)
        case .title:
            .system(.title2, design: .default, weight: .bold)
        case .heading:
            .system(.headline, design: .default, weight: .semibold)
        case .body:
            .system(.body, design: .default, weight: .regular)
        case .label:
            .system(.body, design: .default, weight: .medium)
        case .caption:
            .system(.caption2, design: .default, weight: .semibold)
        case .metadata:
            .system(.caption, design: .default, weight: .regular)
        }
    }
}

private struct FridgeTextStyleModifier: ViewModifier {
    let role: FridgeTextRole

    func body(content: Content) -> some View {
        content.font(FridgeTypography.font(for: role))
    }
}

extension View {
    func fridgeTextStyle(_ role: FridgeTextRole) -> some View {
        modifier(FridgeTextStyleModifier(role: role))
    }
}
