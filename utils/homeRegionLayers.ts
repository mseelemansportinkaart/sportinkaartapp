/**
 * Home Map Region Layer Utilities
 *
 * Builds the GeoJSON that feeds the home map's clustered ShapeSource of city
 * pins, and holds every layer style constant. Pure so the expression math and
 * feature mapping are unit-testable without a map.
 */

export const PIN_ACTIVE_IMAGE_KEY = 'home-region-pin-active';
export const PIN_CONCEPT_IMAGE_KEY = 'home-region-pin-concept';

export type RegionPointInput = {
  id: string;
  slug: string;
  region_name: string;
  is_active: boolean;
  is_concept: boolean;
  latitude: number;
  longitude: number;
};

export type RegionFeature = {
  type: 'Feature';
  id: string;
  properties: {
    id: string;
    slug: string;
    regionName: string;
    activeCount: number;
  };
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
};

export type RegionFeatureCollection = {
  type: 'FeatureCollection';
  features: RegionFeature[];
};

/**
 * Converts regions (= cities) to the FeatureCollection rendered by the home
 * map's clustered ShapeSource. Only feature properties survive the native
 * round-trip, so everything the layers and press handler need is flattened
 * in here. Regions with a non-finite latitude/longitude are skipped, same
 * rule as today's `mapRegions` memo.
 */
export function buildRegionShape(regions: RegionPointInput[]): RegionFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: regions
      .filter(
        (region) => Number.isFinite(region.latitude) && Number.isFinite(region.longitude)
      )
      .map((region) => ({
        type: 'Feature' as const,
        id: region.id,
        properties: {
          id: region.id,
          slug: region.slug,
          regionName: region.region_name,
          // Doubles as the cluster accumulator, hence a number rather than a
          // boolean. Both true (active) and true (concept) yields inactive.
          activeCount: region.is_active && !region.is_concept ? 1 : 0,
        },
        geometry: {
          type: 'Point' as const,
          coordinates: [region.longitude, region.latitude] as [number, number],
        },
      })),
  };
}

// Filters matching the region map's convention (app/region/[slug]/map.tsx).
export const CLUSTER_FILTER = ['has', 'point_count'] as const;
export const SINGLE_REGION_FILTER = ['!', ['has', 'point_count']] as const;

// Single-city pins. iconSize reproduces today's
// `clamp(48 * clamp((zoom - 4) / 7, 0.65, 2.2), 36, 110)` pin-size curve,
// converted to a size-of-60px-art ratio (pinSize / 60); it's flat outside the
// stop range because Mapbox clamps interpolation there, matching the old
// explicit clamps.
export const REGION_PIN_STYLE = {
  iconImage: [
    'case',
    ['>', ['get', 'activeCount'], 0],
    PIN_ACTIVE_IMAGE_KEY,
    PIN_CONCEPT_IMAGE_KEY,
  ],
  iconSize: ['interpolate', ['linear'], ['zoom'], 9.25, 0.6, 19.4, 1.76],
  iconAnchor: 'bottom',
  // Pins must never be hidden...
  iconAllowOverlap: true,
  // ...but they still block labels, which is what makes label/pin collision work.
  iconIgnorePlacement: false,
} as const;

// Cluster pins. iconSize reproduces today's
// `clamp(round(pinSize * 1.15), 36, 110)` cluster pin size.
export const CLUSTER_PIN_STYLE = {
  // Identical expression to REGION_PIN_STYLE: the accumulated activeCount
  // makes a cluster green when it contains at least one active city.
  iconImage: [
    'case',
    ['>', ['get', 'activeCount'], 0],
    PIN_ACTIVE_IMAGE_KEY,
    PIN_CONCEPT_IMAGE_KEY,
  ],
  iconSize: ['interpolate', ['linear'], ['zoom'], 9.25, 0.683, 17.95, 1.833],
  iconAnchor: 'bottom',
  iconAllowOverlap: true,
  iconIgnorePlacement: false,
} as const;

// Zoom-interpolated pixel offset from the coordinate to the badge/count
// centre, derived from today's absolutely-positioned badge wrapper
// (top: -badgeSize/2, right: -badgeSize/2 inside a clusterPinSize box).
// Shared by CLUSTER_BADGE_STYLE.circleTranslate and
// CLUSTER_BADGE_COUNT_STYLE.textTranslate so they can never drift apart.
const CLUSTER_BADGE_TRANSLATE = [
  'interpolate',
  ['linear'],
  ['zoom'],
  9.25,
  ['literal', [20.5, -41]],
  17.95,
  ['literal', [55, -110]],
] as const;

// Cluster badge circle. circleRadius is a constant 0.30 x clusterPinSize
// (0.60 diameter) for every count: today's factor varies with digit count
// (up to 3 digits of location count), but city counts are 1-2 digits, so a
// single factor covers them all. Deliberate simplification, not an oversight.
export const CLUSTER_BADGE_STYLE = {
  circleColor: '#04e1b2',
  circleStrokeColor: '#0b2419',
  circleStrokeWidth: 1.2,
  circleRadius: ['interpolate', ['linear'], ['zoom'], 9.25, 12.3, 17.95, 33],
  circleTranslate: CLUSTER_BADGE_TRANSLATE,
} as const;

// Cluster badge count label. point_count is the number of cities grouped,
// not a summed location count.
export const CLUSTER_BADGE_COUNT_STYLE = {
  textField: ['to-string', ['get', 'point_count']],
  textSize: ['interpolate', ['linear'], ['zoom'], 9.25, 14, 10.71, 18],
  textColor: '#0b2419',
  textTranslate: CLUSTER_BADGE_TRANSLATE,
  // The count lives inside its own badge: it must never be dropped and must
  // never push a city label away.
  textAllowOverlap: true,
  textIgnorePlacement: true,
} as const;

// City name label, singles only. Colours and halo width are taken from the
// place-city / place-village layers already designed in
// mapbox-homepage-region-style.json.
export const REGION_LABEL_STYLE = {
  textField: ['get', 'regionName'],
  // 'top' anchor with a positive y offset puts the label below the
  // coordinate, clear of the bottom-anchored pin above it.
  textAnchor: 'top',
  textOffset: [0, 0.5],
  textSize: ['interpolate', ['linear'], ['zoom'], 5, 11, 12, 14],
  textColor: ['case', ['>', ['get', 'activeCount'], 0], '#e7f8f4', '#90b9ab'],
  textHaloColor: '#050f08',
  textHaloWidth: 1.5,
  textPadding: 4,
  // Labels yield to pins and each other, rather than overlapping them. This
  // is the whole point of moving labels to a native SymbolLayer.
  textAllowOverlap: false,
  textIgnorePlacement: false,
  // Active cities' labels win the collision fight first, so a concept city's
  // label is what drops when space runs out.
  symbolSortKey: ['case', ['>', ['get', 'activeCount'], 0], 0, 1],
} as const;
