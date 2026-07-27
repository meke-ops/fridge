import SwiftUI
import UIKit

/// Semantic colors only. Product screens should not depend on fixed light/dark RGB values.
enum FridgePalette {
    static let background = Color(uiColor: .systemBackground)
    static let surface = Color(uiColor: .secondarySystemBackground)
    static let surfaceMuted = Color(uiColor: .tertiarySystemBackground)

    static let foreground = Color(uiColor: .label)
    static let muted = Color(uiColor: .secondaryLabel)
    static let faint = Color(uiColor: .tertiaryLabel)

    static let border = Color(uiColor: .separator)
    static let fill = Color(uiColor: .tertiarySystemFill)

    static let accent = Color.accentColor
    static let success = Color(uiColor: .systemGreen)
    static let danger = Color(uiColor: .systemRed)
}
