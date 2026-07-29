import {
  buildRegionShape,
  CLUSTER_BADGE_COUNT_STYLE,
  CLUSTER_BADGE_STYLE,
  CLUSTER_PIN_STYLE,
  REGION_LABEL_STYLE,
  REGION_PIN_STYLE,
  type RegionPointInput,
} from '@/utils/homeRegionLayers';

function region(overrides: Partial<RegionPointInput> = {}): RegionPointInput {
  return {
    id: 'region-1',
    slug: 'almere',
    region_name: 'Almere',
    is_active: true,
    is_concept: false,
    latitude: 52.37,
    longitude: 5.22,
    ...overrides,
  };
}

describe('buildRegionShape', () => {
  it('maps an active region to activeCount: 1 and a concept region to activeCount: 0', () => {
    const shape = buildRegionShape([
      region({ id: 'active', is_active: true, is_concept: false }),
      region({ id: 'concept', is_active: false, is_concept: true }),
    ]);

    expect(shape.features[0].properties.activeCount).toBe(1);
    expect(shape.features[1].properties.activeCount).toBe(0);
  });

  it('gives a region that is both active and concept an activeCount of 0', () => {
    const shape = buildRegionShape([
      region({ id: 'both', is_active: true, is_concept: true }),
    ]);

    expect(shape.features[0].properties.activeCount).toBe(0);
  });

  it('emits coordinates as [longitude, latitude], not [latitude, longitude]', () => {
    const shape = buildRegionShape([region({ latitude: 52.37, longitude: 5.22 })]);

    expect(shape.features[0].geometry.coordinates).toEqual([5.22, 52.37]);
  });

  it('drops regions with non-finite coordinates and keeps valid ones in input order', () => {
    const shape = buildRegionShape([
      region({ id: 'nan', latitude: NaN, longitude: 5.22 }),
      region({ id: 'valid-1', latitude: 52.37, longitude: 5.22 }),
      region({ id: 'infinity', latitude: 52.37, longitude: Infinity }),
      region({ id: 'null', latitude: null as unknown as number, longitude: 5.22 }),
      region({ id: 'undefined', latitude: undefined as unknown as number, longitude: 5.22 }),
      region({ id: 'valid-2', latitude: 52.4, longitude: 5.3 }),
    ]);

    expect(shape.features.map((f) => f.properties.id)).toEqual(['valid-1', 'valid-2']);
  });

  it('returns an empty feature collection for an empty input array', () => {
    const shape = buildRegionShape([]);

    expect(shape).toEqual({ type: 'FeatureCollection', features: [] });
  });

  it('copies id, slug and region_name -> regionName onto properties, and sets the feature-level id', () => {
    const shape = buildRegionShape([
      region({ id: 'region-42', slug: 'zwolle', region_name: 'Zwolle' }),
    ]);
    const feature = shape.features[0];

    expect(feature.id).toBe('region-42');
    expect(feature.properties).toEqual({
      id: 'region-42',
      slug: 'zwolle',
      regionName: 'Zwolle',
      activeCount: 1,
    });
  });

  it('keeps a longitude or latitude of exactly 0 (guard against a falsy check)', () => {
    const shape = buildRegionShape([region({ latitude: 0, longitude: 0 })]);

    expect(shape.features).toHaveLength(1);
    expect(shape.features[0].geometry.coordinates).toEqual([0, 0]);
  });
});

describe('layer style constants', () => {
  it('REGION_PIN_STYLE and CLUSTER_PIN_STYLE never hide pins but let them block labels', () => {
    expect(REGION_PIN_STYLE.iconAllowOverlap).toBe(true);
    expect(REGION_PIN_STYLE.iconIgnorePlacement).toBe(false);
    expect(CLUSTER_PIN_STYLE.iconAllowOverlap).toBe(true);
    expect(CLUSTER_PIN_STYLE.iconIgnorePlacement).toBe(false);
  });

  it('both pin styles anchor the icon at the bottom', () => {
    expect(REGION_PIN_STYLE.iconAnchor).toBe('bottom');
    expect(CLUSTER_PIN_STYLE.iconAnchor).toBe('bottom');
  });

  it('REGION_LABEL_STYLE lets labels yield to pins and each other', () => {
    expect(REGION_LABEL_STYLE.textAllowOverlap).toBe(false);
    expect(REGION_LABEL_STYLE.textIgnorePlacement).toBe(false);
  });

  it('CLUSTER_BADGE_COUNT_STYLE never drops its count and reads point_count', () => {
    expect(CLUSTER_BADGE_COUNT_STYLE.textAllowOverlap).toBe(true);
    expect(CLUSTER_BADGE_COUNT_STYLE.textIgnorePlacement).toBe(true);
    expect(CLUSTER_BADGE_COUNT_STYLE.textField).toEqual(['to-string', ['get', 'point_count']]);
  });

  it('keeps the badge circle and its count translated identically, so they cannot drift apart', () => {
    expect(CLUSTER_BADGE_STYLE.circleTranslate).toEqual(CLUSTER_BADGE_COUNT_STYLE.textTranslate);
  });

  it('sorts active city labels (0) ahead of concept city labels (1)', () => {
    expect(REGION_LABEL_STYLE.symbolSortKey).toEqual([
      'case',
      ['>', ['get', 'activeCount'], 0],
      0,
      1,
    ]);
  });
});
