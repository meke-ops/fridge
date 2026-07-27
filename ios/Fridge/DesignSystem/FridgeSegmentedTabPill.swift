import SwiftUI

struct FridgeSegment: Identifiable, Equatable {
    let id: String
    let title: String
    let systemImage: String
    let accessibilityIdentifier: String
}

/// Interactive segmented pill with native `UISegmentedControl` behavior:
/// grabbing the selected segment lets the pill track the finger 1:1 with
/// rubber-banding at the ends, pressing another segment highlights it and
/// commits on release, and tint colors only crossfade once the gesture
/// settles.
struct FridgeSegmentedTabPill: View {
    let segments: [FridgeSegment]
    @Binding var selection: Int

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var dragMode: DragMode?
    @State private var livePillOffset: CGFloat?
    @State private var highlightedIndex: Int?
    @State private var tintedIndex: Int
    @State private var hapticTick = 0

    private enum DragMode: Equatable {
        case pill(grabOffset: CGFloat)
        case highlight
    }

    private static let tintDuration = 0.3
    private static let grabScale: CGFloat = 0.95
    private static let highlightDim = 0.5

    init(segments: [FridgeSegment], selection: Binding<Int>) {
        self.segments = segments
        self._selection = selection
        self._tintedIndex = State(initialValue: selection.wrappedValue)
    }

    var body: some View {
        GeometryReader { proxy in
            let trackWidth = proxy.size.width
            let segmentWidth = trackWidth / CGFloat(max(segments.count, 1))

            ZStack(alignment: .leading) {
                selectionPill(segmentWidth: segmentWidth)
                labels(segmentWidth: segmentWidth)
            }
            .contentShape(.capsule)
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { value in
                        handleDragChanged(
                            value,
                            trackWidth: trackWidth,
                            segmentWidth: segmentWidth
                        )
                    }
                    .onEnded { value in
                        handleDragEnded(value, segmentWidth: segmentWidth)
                    }
            )
        }
        .onChange(of: selection) { _, newValue in
            guard dragMode == nil else { return }
            withAnimation(.easeInOut(duration: Self.tintDuration)) {
                tintedIndex = newValue
            }
        }
        .sensoryFeedback(.selection, trigger: hapticTick)
        .accessibilityElement(children: .contain)
    }

    private func selectionPill(segmentWidth: CGFloat) -> some View {
        Capsule()
            .fill(FridgePalette.fill)
            .frame(width: segmentWidth)
            .scaleEffect(isPillGrabbed ? Self.grabScale : 1)
            .offset(x: livePillOffset ?? restingPillOffset(segmentWidth: segmentWidth))
            .animation(commitAnimation, value: selection)
            .animation(FridgeMotion.press, value: isPillGrabbed)
    }

    private func labels(segmentWidth: CGFloat) -> some View {
        HStack(spacing: 0) {
            ForEach(Array(segments.enumerated()), id: \.element.id) { index, segment in
                segmentLabel(segment, index: index)
                    .frame(width: segmentWidth)
                    .frame(maxHeight: .infinity)
            }
        }
    }

    private func segmentLabel(_ segment: FridgeSegment, index: Int) -> some View {
        VStack(spacing: 1) {
            Image(systemName: segment.systemImage)
                .font(.system(size: 18, weight: .semibold))

            Text(segment.title)
                .font(.system(size: 10, weight: .semibold))
                .lineLimit(1)
        }
        .foregroundStyle(
            index == tintedIndex ? FridgePalette.accent : FridgePalette.foreground
        )
        .opacity(highlightedIndex == index ? Self.highlightDim : 1)
        .animation(FridgeMotion.press, value: highlightedIndex)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(segment.title)
        .accessibilityAddTraits(.isButton)
        .accessibilityAddTraits(index == selection ? .isSelected : [])
        .accessibilityIdentifier(segment.accessibilityIdentifier)
        .accessibilityAction {
            commit(to: index)
        }
    }

    // MARK: - Gesture

    private func handleDragChanged(
        _ value: DragGesture.Value,
        trackWidth: CGFloat,
        segmentWidth: CGFloat
    ) {
        if dragMode == nil {
            let startIndex = SegmentedPillMath.segmentIndex(
                forTouch: value.startLocation.x,
                segmentWidth: segmentWidth,
                count: segments.count
            )

            if startIndex == selection {
                let grabOffset = value.startLocation.x - CGFloat(startIndex) * segmentWidth
                dragMode = .pill(grabOffset: grabOffset)
            } else {
                dragMode = .highlight
            }
        }

        switch dragMode {
        case .pill(let grabOffset):
            let proposed = value.location.x - grabOffset
            let clamped = SegmentedPillMath.pillOffset(
                proposed: proposed,
                trackWidth: trackWidth,
                segmentWidth: segmentWidth
            )
            let previousHover = SegmentedPillMath.segmentIndex(
                forPillOffset: livePillOffset ?? restingPillOffset(segmentWidth: segmentWidth),
                segmentWidth: segmentWidth,
                count: segments.count
            )
            livePillOffset = clamped

            let hover = SegmentedPillMath.segmentIndex(
                forPillOffset: clamped,
                segmentWidth: segmentWidth,
                count: segments.count
            )
            if hover != previousHover {
                hapticTick += 1
            }
        case .highlight:
            highlightedIndex = SegmentedPillMath.segmentIndex(
                forTouch: value.location.x,
                segmentWidth: segmentWidth,
                count: segments.count
            )
        case nil:
            break
        }
    }

    private func handleDragEnded(_ value: DragGesture.Value, segmentWidth: CGFloat) {
        switch dragMode {
        case .pill(let grabOffset):
            // Land where the momentum is headed, not where the finger stopped.
            let projected = value.predictedEndLocation.x - grabOffset
            let target = SegmentedPillMath.segmentIndex(
                forPillOffset: projected,
                segmentWidth: segmentWidth,
                count: segments.count
            )
            commit(to: target)
        case .highlight:
            let target = SegmentedPillMath.segmentIndex(
                forTouch: value.location.x,
                segmentWidth: segmentWidth,
                count: segments.count
            )
            commit(to: target)
        case nil:
            break
        }
    }

    private func commit(to index: Int) {
        dragMode = nil
        highlightedIndex = nil

        if index != selection {
            hapticTick += 1
        }

        withAnimation(commitAnimation) {
            livePillOffset = nil
            selection = index
        }
        withAnimation(.easeInOut(duration: Self.tintDuration)) {
            tintedIndex = index
        }
    }

    // MARK: - Helpers

    private var isPillGrabbed: Bool {
        if case .pill = dragMode {
            return true
        }
        return false
    }

    private func restingPillOffset(segmentWidth: CGFloat) -> CGFloat {
        CGFloat(min(max(selection, 0), max(segments.count - 1, 0))) * segmentWidth
    }

    private var commitAnimation: Animation {
        reduceMotion
            ? .easeOut(duration: 0.16)
            : .spring(response: 0.35, dampingFraction: 0.85)
    }
}

#Preview {
    @Previewable @State var selection = 0

    FridgeSegmentedTabPill(
        segments: [
            FridgeSegment(
                id: "home",
                title: "The Door",
                systemImage: "diamond.fill",
                accessibilityIdentifier: "tab.home"
            ),
            FridgeSegment(
                id: "spaces",
                title: "Shelves",
                systemImage: "circle.fill",
                accessibilityIdentifier: "tab.spaces"
            ),
            FridgeSegment(
                id: "tidy",
                title: "Tidy",
                systemImage: "photo.stack",
                accessibilityIdentifier: "tab.tidy"
            )
        ],
        selection: $selection
    )
    .padding(2)
    .frame(width: 270, height: 54)
    .background(.ultraThinMaterial, in: .capsule)
    .padding()
}
