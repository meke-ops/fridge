import XCTest

final class FridgeLaunchTests: XCTestCase {
    @MainActor
    func testApplicationLaunchesIntoMinimalOnboarding() {
        let app = XCUIApplication()
        app.launch()

        let root = app.descendants(matching: .any)["app.root"]
        let backButton = app.buttons["onboarding.back"]
        let skipButton = app.buttons["onboarding.skip"]
        let continueButton = app.buttons["onboarding.continue"]

        XCTAssertTrue(root.waitForExistence(timeout: 5))
        XCTAssertTrue(
            app.staticTexts[
                "You bookmark dozens of things every day. Most are never seen again."
            ].exists
        )
        XCTAssertTrue(skipButton.exists)
        XCTAssertTrue(continueButton.exists)
        XCTAssertFalse(backButton.exists)
        XCTAssertGreaterThanOrEqual(skipButton.frame.height.rounded(), 44)
        XCTAssertGreaterThanOrEqual(continueButton.frame.height.rounded(), 44)
        XCTAssertGreaterThanOrEqual(continueButton.frame.width.rounded(), 128)
        XCTAssertTrue(skipButton.isHittable)
        XCTAssertTrue(continueButton.isHittable)

        let firstSkipFrame = skipButton.frame
        let firstContinueFrame = continueButton.frame
        continueButton.tap()

        let solutionMessage = app.staticTexts[
            "Fridge keeps every save organized. Find what matters when you need it."
        ]
        XCTAssertTrue(solutionMessage.waitForExistence(timeout: 2))
        XCTAssertTrue(backButton.waitForExistence(timeout: 2))
        XCTAssertTrue(backButton.isHittable)
        assertOrigin(of: skipButton, matches: firstSkipFrame)
        assertOrigin(of: continueButton, matches: firstContinueFrame)

        backButton.tap()
        XCTAssertTrue(
            app.staticTexts[
                "You bookmark dozens of things every day. Most are never seen again."
            ].waitForExistence(timeout: 2)
        )
        XCTAssertFalse(backButton.exists)
        XCTAssertFalse(app.buttons["onboarding.permission.camera"].exists)
        XCTAssertFalse(app.buttons["onboarding.permission.photos"].exists)
        XCTAssertFalse(
            app.descendants(matching: .any)["onboarding.feature.save"].exists
        )
    }

    @MainActor
    func testSkipOpensMinimalProviderLogin() {
        let app = XCUIApplication()
        app.launch()

        let skipButton = app.buttons["onboarding.skip"]
        XCTAssertTrue(skipButton.waitForExistence(timeout: 5))
        skipButton.tap()

        let appleButton = app.buttons["login.apple"]
        let googleButton = app.buttons["login.google"]

        XCTAssertTrue(appleButton.waitForExistence(timeout: 2))
        XCTAssertTrue(
            app.staticTexts["Create or login to your account"].exists
        )
        XCTAssertTrue(googleButton.exists)
        XCTAssertTrue(appleButton.isHittable)
        XCTAssertTrue(googleButton.isHittable)
        XCTAssertGreaterThanOrEqual(appleButton.frame.height.rounded(), 52)
        XCTAssertGreaterThanOrEqual(googleButton.frame.height.rounded(), 52)
        XCTAssertGreaterThanOrEqual(appleButton.frame.width.rounded(), 300)
        XCTAssertGreaterThanOrEqual(googleButton.frame.width.rounded(), 300)
        XCTAssertFalse(app.buttons["Continue with email"].exists)
    }

    @MainActor
    func testSystemTabBarSwitchesTabsAndKeepsTheAddButtonInert() {
        let app = XCUIApplication()
        app.launch()

        let skipButton = app.buttons["onboarding.skip"]
        XCTAssertTrue(skipButton.waitForExistence(timeout: 5))
        skipButton.tap()

        let appleButton = app.buttons["login.apple"]
        XCTAssertTrue(appleButton.waitForExistence(timeout: 2))
        appleButton.tap()

        let homeTab = app.buttons["Home"]
        let tidyTab = app.buttons["Tidy"]
        let addTab = app.buttons["Add"]
        let homeSearch = app.buttons["home.search"]

        XCTAssertTrue(homeTab.waitForExistence(timeout: 2))
        XCTAssertTrue(app.buttons["Shelves"].exists)
        XCTAssertTrue(tidyTab.exists)
        XCTAssertTrue(addTab.exists)
        XCTAssertTrue(homeSearch.exists)

        tidyTab.tap()
        XCTAssertTrue(app.staticTexts["Tidy"].waitForExistence(timeout: 2))

        homeTab.tap()
        XCTAssertTrue(homeSearch.waitForExistence(timeout: 2))

        // The add flow is not built yet: the "+" must not navigate anywhere.
        addTab.tap()
        XCTAssertTrue(homeSearch.exists)
    }

    @MainActor
    private func assertOrigin(
        of element: XCUIElement,
        matches expectedFrame: CGRect
    ) {
        XCTAssertEqual(element.frame.origin.x, expectedFrame.origin.x, accuracy: 1)
        XCTAssertEqual(element.frame.origin.y, expectedFrame.origin.y, accuracy: 1)
    }
}
