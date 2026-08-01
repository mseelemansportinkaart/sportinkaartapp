import { HOME_REGION_CLUSTERING } from '@/lib/mapboxConfig';

/**
 * The home map's clustering rule: a region pin only stands alone when its city
 * name can actually be shown; otherwise it belongs in a cluster. A bare,
 * nameless pin (label dropped by collision while the pin stays put) is worse
 * than a count badge.
 *
 * The lever is the cluster radius. It once sat at 18px on the theory that
 * clustering as little as possible preserves names, but a name's label is far
 * wider than 18px, so neighbouring pins stayed un-clustered while their labels
 * collided and dropped — producing exactly the nameless pins the rule forbids.
 * The radius must be wide enough to absorb label-colliding neighbours. This
 * test pins the rule, not the exact tuning number: it may move, but it must
 * never collapse back toward the old "cluster as little as possible" value.
 */
describe('HOME_REGION_CLUSTERING', () => {
  it('clusters aggressively enough to absorb label-colliding pins', () => {
    // A city label is wide (tens of px); a radius on the order of a pin's own
    // width leaves neighbours un-clustered with colliding labels. Anything at or
    // below the old 18px regresses the nameless-pin bug, so guard well above it.
    expect(HOME_REGION_CLUSTERING.RADIUS).toBeGreaterThanOrEqual(40);
  });

  it('still lets individual named pins emerge as you zoom in', () => {
    // Pixel separation grows with zoom, so clustering must switch off at some
    // point and let every city render individually with its name.
    expect(HOME_REGION_CLUSTERING.MAX_ZOOM).toBeGreaterThan(0);
    expect(HOME_REGION_CLUSTERING.MAX_ZOOM).toBeLessThanOrEqual(24);
  });
});
