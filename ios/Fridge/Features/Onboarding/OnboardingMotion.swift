import SwiftUI

enum OnboardingMotion {
    static let entranceDuration = 0.22
    static let contentTransitionDuration = 0.28
    static let reducedContentTransitionDuration = 0.15

    static func entrance(reduceMotion: Bool) -> Animation? {
        guard !reduceMotion else {
            return nil
        }

        return .easeOut(duration: entranceDuration)
    }

    static func contentTransition(reduceMotion: Bool) -> Animation {
        .easeInOut(
            duration: reduceMotion
                ? reducedContentTransitionDuration
                : contentTransitionDuration
        )
    }
}
