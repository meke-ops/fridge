import CoreGraphics

/// Pure geometry for the Cupertino segmented pill: touch → segment mapping,
/// pill clamping with rubber-band overshoot, and commit targeting.
enum SegmentedPillMath {
    /// Apple's rubber-band curve: resistance grows the further the value is
    /// pushed past the boundary, and the result never exceeds
    /// `dimension * constant`.
    static func rubberBand(
        overshoot: CGFloat,
        dimension: CGFloat,
        constant: CGFloat = 0.55
    ) -> CGFloat {
        guard dimension > 0 else { return 0 }
        return (overshoot * dimension * constant)
            / (dimension + constant * abs(overshoot))
    }

    /// Clamps a proposed pill origin into the track, letting it creep past
    /// the ends with rubber-band resistance instead of stopping hard.
    static func pillOffset(
        proposed: CGFloat,
        trackWidth: CGFloat,
        segmentWidth: CGFloat
    ) -> CGFloat {
        let maxOffset = max(0, trackWidth - segmentWidth)

        if proposed < 0 {
            return rubberBand(overshoot: proposed, dimension: segmentWidth)
        }
        if proposed > maxOffset {
            let overshoot = proposed - maxOffset
            return maxOffset + rubberBand(overshoot: overshoot, dimension: segmentWidth)
        }
        return proposed
    }

    /// Segment whose slot contains the touch point.
    static func segmentIndex(
        forTouch touchX: CGFloat,
        segmentWidth: CGFloat,
        count: Int
    ) -> Int {
        guard count > 0, segmentWidth > 0 else { return 0 }
        let index = Int((touchX / segmentWidth).rounded(.down))
        return min(max(index, 0), count - 1)
    }

    /// Segment the pill should settle on for a given (possibly projected)
    /// pill origin.
    static func segmentIndex(
        forPillOffset offset: CGFloat,
        segmentWidth: CGFloat,
        count: Int
    ) -> Int {
        guard count > 0, segmentWidth > 0 else { return 0 }
        let index = Int((offset / segmentWidth).rounded())
        return min(max(index, 0), count - 1)
    }
}
