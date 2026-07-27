import CoreGraphics

enum FridgeMetrics {
    static let minimumHitTarget: CGFloat = 44
    static let pageInset: CGFloat = 20

    static func spacing(_ units: CGFloat) -> CGFloat {
        units * 8
    }

    enum Radius {
        static let small: CGFloat = 8
        static let medium: CGFloat = 11
        static let large: CGFloat = 16
        static let extraLarge: CGFloat = 24
    }
}
