import CoreGraphics
import Testing
@testable import Fridge

struct SegmentedPillMathTests {
    private let segmentWidth: CGFloat = 90
    private let trackWidth: CGFloat = 270
    private let count = 3

    // MARK: - Touch mapping

    @Test
    func touchMapsToItsSegmentSlot() {
        #expect(touchIndex(at: 0) == 0)
        #expect(touchIndex(at: 89.9) == 0)
        #expect(touchIndex(at: 90) == 1)
        #expect(touchIndex(at: 200) == 2)
    }

    @Test
    func touchOutsideTheTrackClampsToTheEdges() {
        #expect(touchIndex(at: -30) == 0)
        #expect(touchIndex(at: 500) == 2)
    }

    @Test
    func degenerateGeometryFallsBackToTheFirstSegment() {
        #expect(SegmentedPillMath.segmentIndex(forTouch: 50, segmentWidth: 0, count: 3) == 0)
        #expect(SegmentedPillMath.segmentIndex(forTouch: 50, segmentWidth: 90, count: 0) == 0)
        #expect(SegmentedPillMath.segmentIndex(forPillOffset: 50, segmentWidth: 0, count: 3) == 0)
    }

    // MARK: - Pill commit targeting

    @Test
    func pillSettlesOnTheNearestSegment() {
        #expect(pillIndex(at: 0) == 0)
        #expect(pillIndex(at: 44) == 0)
        #expect(pillIndex(at: 46) == 1)
        #expect(pillIndex(at: 130) == 1)
        #expect(pillIndex(at: 180) == 2)
    }

    @Test
    func projectedOffsetsBeyondTheTrackClamp() {
        #expect(pillIndex(at: -200) == 0)
        #expect(pillIndex(at: 900) == 2)
    }

    // MARK: - Pill clamping

    @Test
    func offsetsInsideTheTrackPassThroughUnchanged() {
        #expect(clamped(0) == 0)
        #expect(clamped(90) == 90)
        #expect(clamped(180) == 180)
    }

    @Test
    func overshootIsCompressedNotMirrored() {
        let overshoot = clamped(-40)
        #expect(overshoot < 0)
        #expect(overshoot > -40)

        let trailing = clamped(220)
        #expect(trailing > 180)
        #expect(trailing < 220)
    }

    @Test
    func rubberBandIsMonotonicAndBounded() {
        let small = SegmentedPillMath.rubberBand(overshoot: 10, dimension: segmentWidth)
        let large = SegmentedPillMath.rubberBand(overshoot: 60, dimension: segmentWidth)
        let huge = SegmentedPillMath.rubberBand(overshoot: 10_000, dimension: segmentWidth)

        #expect(small > 0)
        #expect(large > small)
        #expect(huge < segmentWidth)
    }

    @Test
    func rubberBandOfZeroDimensionIsZero() {
        #expect(SegmentedPillMath.rubberBand(overshoot: 25, dimension: 0) == 0)
    }

    // MARK: - Helpers

    private func touchIndex(at location: CGFloat) -> Int {
        SegmentedPillMath.segmentIndex(
            forTouch: location,
            segmentWidth: segmentWidth,
            count: count
        )
    }

    private func pillIndex(at offset: CGFloat) -> Int {
        SegmentedPillMath.segmentIndex(
            forPillOffset: offset,
            segmentWidth: segmentWidth,
            count: count
        )
    }

    private func clamped(_ proposed: CGFloat) -> CGFloat {
        SegmentedPillMath.pillOffset(
            proposed: proposed,
            trackWidth: trackWidth,
            segmentWidth: segmentWidth
        )
    }
}
