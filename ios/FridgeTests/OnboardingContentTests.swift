import Testing
import UIKit
@testable import Fridge

struct OnboardingContentTests {
    @Test
    func statesTheProblemInTwoShortSentences() {
        #expect(
            OnboardingPage.problem.message
                == "You bookmark dozens of things every day. Most are never seen again."
        )
    }

    @Test
    func presentsTheSolutionInTwoShortSentences() {
        #expect(
            OnboardingPage.organized.message
                == "Fridge keeps every save organized. Find what matters when you need it."
        )
    }

    @Test
    func bundlesBothOnboardingArtworks() {
        #expect(UIImage(named: OnboardingPage.problem.imageName) != nil)
        #expect(UIImage(named: OnboardingPage.organized.imageName) != nil)
    }

    @Test
    func pagesHaveSymmetricNavigation() {
        #expect(OnboardingPage.problem.next == .organized)
        #expect(OnboardingPage.organized.previous == .problem)
    }

    @Test
    func entranceMotionStaysSubtle() {
        #expect(OnboardingMotion.entranceDuration == 0.22)
    }

    @Test
    func contentCrossfadeStaysBrief() {
        #expect(OnboardingMotion.contentTransitionDuration == 0.28)
        #expect(OnboardingMotion.reducedContentTransitionDuration == 0.15)
    }
}
