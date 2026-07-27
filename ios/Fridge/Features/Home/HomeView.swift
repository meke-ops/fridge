import SwiftUI

struct HomeView: View {
    let onSearch: () -> Void

    var body: some View {
        VStack(alignment: .trailing) {
            FridgeCircularGlassButton(
                systemImage: "magnifyingglass",
                accessibilityLabel: "Search",
                action: onSearch
            )
            .accessibilityIdentifier("home.search")

            Spacer()
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.horizontal, FridgeMetrics.pageInset)
        .padding(.top, FridgeMetrics.spacing(1))
        .background(FridgePalette.background)
    }
}

#Preview {
    HomeView(onSearch: {})
}
