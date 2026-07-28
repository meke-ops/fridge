import Testing
@testable import Fridge

struct LoginContentTests {
    @Test
    func usesTheApprovedMinimalCopy() {
        #expect(LoginContent.title == "Create or login to your account")
        #expect(LoginContent.appleButtonTitle == "Continue with Apple")
        #expect(LoginContent.googleButtonTitle == "Continue with Google")
    }
}
