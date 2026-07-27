enum OnboardingPage: Int, CaseIterable {
    case problem
    case organized

    var message: String {
        switch self {
        case .problem:
            "You bookmark dozens of things every day. Most are never seen again."
        case .organized:
            "Fridge keeps every save organized. Find what matters when you need it."
        }
    }

    var imageName: String {
        switch self {
        case .problem:
            "onboarding-1"
        case .organized:
            "onboarding-2"
        }
    }

    var next: Self? {
        Self(rawValue: rawValue + 1)
    }

    var previous: Self? {
        Self(rawValue: rawValue - 1)
    }
}
