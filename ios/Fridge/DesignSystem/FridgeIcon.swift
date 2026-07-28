import SwiftUI

/// Semantic icon tokens. Screens name the meaning, never the glyph, so the icon
/// family or a single mapping changes in one place.
///
/// The glyphs are Phosphor (MIT) bold-weight SVGs vendored into
/// `Assets.xcassets/Icons`; regular weight reads too fine at control sizes.
/// The full package ships ~9,000 icons in six weights and adds 85 MB to the
/// app, so only the icons in use are carried here — add the matching
/// `<name>-bold.svg` imageset when a new token is introduced.
enum FridgeIcon: String {
    case home = "house-bold"
    case spaces = "stack-bold"
    case tidy = "cards-three-bold"
    case add = "plus-bold"
    case note = "note-pencil-bold"
    case link = "link-bold"
    case photos = "images-bold"
    case camera = "camera-bold"
    case search = "magnifying-glass-bold"
    case back = "caret-left-bold"
}

struct FridgeIconView: View {
    let icon: FridgeIcon
    var size: CGFloat = FridgeIconView.controlSize

    /// Bar and button chrome is laid out against this size; Phosphor glyphs
    /// carry less optical padding than SF Symbols, so they need a larger frame
    /// to read at the same visual weight.
    static let controlSize: CGFloat = 24

    var body: some View {
        Image(icon.rawValue)
            .renderingMode(.template)
            .interpolation(.high)
            .resizable()
            .aspectRatio(contentMode: .fit)
            .frame(width: size, height: size)
    }
}

#Preview {
    HStack(spacing: FridgeMetrics.spacing(2)) {
        FridgeIconView(icon: .home)
        FridgeIconView(icon: .spaces)
        FridgeIconView(icon: .tidy)
        FridgeIconView(icon: .add)
        FridgeIconView(icon: .search)
    }
    .foregroundStyle(FridgePalette.foreground)
    .padding()
}
