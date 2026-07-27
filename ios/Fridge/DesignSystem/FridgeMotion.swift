import SwiftUI

enum FridgeMotion {
    enum Duration {
        static let pressFeedback = 0.14
        static let interfaceTransition = 0.22
    }

    static let press = Animation.snappy(
        duration: Duration.pressFeedback,
        extraBounce: 0
    )

    static let interfaceTransition = Animation.snappy(
        duration: Duration.interfaceTransition,
        extraBounce: 0
    )
}
