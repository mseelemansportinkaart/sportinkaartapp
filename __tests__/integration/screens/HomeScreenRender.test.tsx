import React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderWithProviders } from '../../setup/test-utils';
import HomeScreen from '@/app/(tabs)/index';
import { supabase } from '@/lib/supabase';
import { HOME_REGION_CLUSTERING } from '@/lib/mapboxConfig';
import { router } from 'expo-router';
import {
  PIN_ACTIVE_IMAGE_KEY,
  PIN_CONCEPT_IMAGE_KEY,
  REGION_PIN_STYLE,
  CLUSTER_PIN_STYLE,
  CLUSTER_BADGE_STYLE,
  CLUSTER_BADGE_COUNT_STYLE,
  REGION_LABEL_STYLE,
} from '@/utils/homeRegionLayers';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
}));

const activeRegions = [
  {
    id: '1',
    region_name: 'Almere',
    slug: 'almere',
    is_active: true,
    is_concept: false,
    latitude: 52.37,
    longitude: 5.22,
    created_at: '2024-01-01',
    updated_at: '2024-01-01',
  },
  {
    // No usable coordinates, so this city never reaches the map.
    id: '3',
    region_name: 'Zwolle',
    slug: 'zwolle',
    is_active: true,
    is_concept: false,
    latitude: null,
    longitude: null,
    created_at: '2024-01-01',
    updated_at: '2024-01-01',
  },
];

const conceptRegions = [
  {
    id: '2',
    region_name: 'Utrecht',
    slug: 'utrecht',
    is_active: false,
    is_concept: true,
    latitude: 52.09,
    longitude: 5.12,
    created_at: '2024-01-01',
    updated_at: '2024-01-01',
  },
];

const createSupabaseQuery = (data: unknown[]) => {
  const query: any = {};
  query.select = jest.fn(() => query);
  query.eq = jest.fn(() => query);
  query.order = jest.fn().mockResolvedValue({ data, error: null });

  return query;
};

const renderHomeScreen = async () => {
  const utils = renderWithProviders(<HomeScreen />);
  const shapeSource = await waitFor(() => utils.getByTestId('shape-source-home-regions'));
  await waitFor(() => {
    expect(shapeSource.props.shape.features).toHaveLength(2);
  });

  return { ...utils, shapeSource };
};

describe('HomeScreen render', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    const mockFrom = supabase.from as jest.Mock;
    let regionCallCount = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === 'regions') {
        regionCallCount += 1;
        // fetchRegions queries active regions first, then concept regions.
        return createSupabaseQuery(regionCallCount === 1 ? activeRegions : conceptRegions);
      }
      return createSupabaseQuery([]);
    });
  });

  it('renders the home screen with regions', async () => {
    const { getByTestId, getByText } = await renderHomeScreen();

    expect(getByTestId('home-screen')).toBeTruthy();
    expect(getByTestId('home-map')).toBeTruthy();
    expect(getByText('Favorieten')).toBeTruthy();
  });

  it('renders a clustered shape source for the regions', async () => {
    const { shapeSource } = await renderHomeScreen();

    expect(shapeSource.props.cluster).toBe(true);
    // Wired to the config, not to literals: the radius is a tuning value that
    // trades city names for cluster counts, so it is expected to change.
    expect(shapeSource.props.clusterRadius).toBe(HOME_REGION_CLUSTERING.RADIUS);
    expect(shapeSource.props.clusterMaxZoomLevel).toBe(HOME_REGION_CLUSTERING.MAX_ZOOM);
    // Guards the reduce contract, not just a constant: the array-first form
    // Mapbox expects must be a complete reduce expression that references
    // ['accumulated'] and reads the per-feature 'activeCount' property.
    // Getting this wrong fails silently (clusters render grey) rather than
    // throwing, so the shape of the accumulator matters here.
    expect(shapeSource.props.clusterProperties).toEqual({
      activeCount: [['+', ['accumulated'], ['get', 'activeCount']], ['get', 'activeCount']],
    });
  });

  it('renders the pin, badge and label layers in draw order', async () => {
    const { getByTestId, shapeSource } = await renderHomeScreen();

    expect(getByTestId('symbol-layer-home-region-pins')).toBeTruthy();
    expect(getByTestId('symbol-layer-home-cluster-pins')).toBeTruthy();
    expect(getByTestId('circle-layer-home-cluster-badges')).toBeTruthy();
    expect(getByTestId('symbol-layer-home-cluster-badge-counts')).toBeTruthy();
    expect(getByTestId('symbol-layer-home-region-labels')).toBeTruthy();

    const layerIds = React.Children.toArray(shapeSource.props.children).map(
      (child: any) => child.props.id
    );
    expect(layerIds).toEqual([
      'home-region-pins',
      'home-cluster-pins',
      'home-cluster-badges',
      'home-cluster-badge-counts',
      'home-region-labels',
    ]);
  });

  it('filters cluster layers to clusters and single-city layers to singles', async () => {
    const { getByTestId } = await renderHomeScreen();

    const singleFilter = ['!', ['has', 'point_count']];
    const clusterFilter = ['has', 'point_count'];

    expect(getByTestId('symbol-layer-home-region-pins').props.filter).toEqual(singleFilter);
    expect(getByTestId('symbol-layer-home-region-labels').props.filter).toEqual(singleFilter);
    expect(getByTestId('symbol-layer-home-cluster-pins').props.filter).toEqual(clusterFilter);
    expect(getByTestId('circle-layer-home-cluster-badges').props.filter).toEqual(clusterFilter);
    expect(getByTestId('symbol-layer-home-cluster-badge-counts').props.filter).toEqual(
      clusterFilter
    );
  });

  it('gives each layer the style constant it must render with', async () => {
    const { getByTestId } = await renderHomeScreen();

    // Identity checks, not deep-equal: swapping REGION_PIN_STYLE and
    // CLUSTER_PIN_STYLE (or any of the others) would otherwise still pass
    // since the shapes are similar.
    expect(getByTestId('symbol-layer-home-region-pins').props.style).toBe(REGION_PIN_STYLE);
    expect(getByTestId('symbol-layer-home-cluster-pins').props.style).toBe(CLUSTER_PIN_STYLE);
    expect(getByTestId('circle-layer-home-cluster-badges').props.style).toBe(CLUSTER_BADGE_STYLE);
    expect(getByTestId('symbol-layer-home-cluster-badge-counts').props.style).toBe(
      CLUSTER_BADGE_COUNT_STYLE
    );
    expect(getByTestId('symbol-layer-home-region-labels').props.style).toBe(REGION_LABEL_STYLE);
  });

  it('feeds one feature per region with usable coordinates into the shape source', async () => {
    const { shapeSource } = await renderHomeScreen();

    const features = shapeSource.props.shape.features;
    expect(features).toHaveLength(2);
    expect(features.map((feature: any) => feature.properties.regionName)).toEqual([
      'Almere',
      'Utrecht',
    ]);

    const [almere, utrecht] = features;
    expect(almere.properties).toEqual(
      expect.objectContaining({ id: '1', slug: 'almere', regionName: 'Almere', activeCount: 1 })
    );
    expect(almere.geometry.coordinates).toEqual([5.22, 52.37]);
    expect(utrecht.properties).toEqual(
      expect.objectContaining({ id: '2', slug: 'utrecht', regionName: 'Utrecht', activeCount: 0 })
    );
  });

  it('registers both pin images as style images', async () => {
    const { getByTestId } = await renderHomeScreen();

    const images = getByTestId('mapbox-images');
    // Identity checks so a transposed require (active pin serving as the
    // concept pin, or vice versa) is caught instead of just truthiness. This
    // only works because jest.config.js maps pin_groen_60.png and
    // pin_grijs_60.png to distinct stub values (pinGroenMock.js /
    // pinGrijsMock.js) instead of the shared blanket image mock, which would
    // make both requires resolve to the same value and make this assertion
    // pass regardless of which pin goes where.
    expect(images.props.images[PIN_ACTIVE_IMAGE_KEY]).toBe(require('@/assets/images/pin_groen_60.png'));
    expect(images.props.images[PIN_CONCEPT_IMAGE_KEY]).toBe(require('@/assets/images/pin_grijs_60.png'));
  });

  it('zooms in when a cluster is pressed', async () => {
    const mapboxMock = jest.requireMock('@rnmapbox/maps');
    const { shapeSource } = await renderHomeScreen();

    fireEvent(shapeSource, 'press', {
      features: [
        {
          type: 'Feature',
          properties: { cluster: true, cluster_id: 7, point_count: 3, activeCount: 2 },
          geometry: { type: 'Point', coordinates: [5.2, 52.35] },
        },
      ],
    });

    await waitFor(() => {
      expect(mapboxMock.__mockGetClusterExpansionZoom).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(mapboxMock.__mockSetCamera).toHaveBeenCalledWith(
        expect.objectContaining({
          centerCoordinate: [5.2, 52.35],
          zoomLevel: 14.4,
        })
      );
    });
    expect(router.push).not.toHaveBeenCalled();
  });

  it('recentres without zooming when the cluster expansion zoom lookup fails', async () => {
    const mapboxMock = jest.requireMock('@rnmapbox/maps');
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mapboxMock.__mockGetClusterExpansionZoom.mockRejectedValueOnce(new Error('lookup failed'));
    const { shapeSource } = await renderHomeScreen();

    fireEvent(shapeSource, 'press', {
      features: [
        {
          type: 'Feature',
          properties: { cluster: true, cluster_id: 7, point_count: 3, activeCount: 2 },
          geometry: { type: 'Point', coordinates: [5.2, 52.35] },
        },
      ],
    });

    await waitFor(() => {
      expect(mapboxMock.__mockSetCamera).toHaveBeenCalled();
    });
    const call = mapboxMock.__mockSetCamera.mock.calls[0][0];
    expect(call).toEqual(expect.objectContaining({ centerCoordinate: [5.2, 52.35] }));
    // The zoomLevel key must be entirely absent (not undefined) so a failed
    // lookup never snaps the camera outward to a guessed zoom.
    expect('zoomLevel' in call).toBe(false);
    expect(warnSpy).toHaveBeenCalled();

    warnSpy.mockRestore();
  });

  it('navigates to the region page when an active city is pressed', async () => {
    const { shapeSource } = await renderHomeScreen();

    fireEvent(shapeSource, 'press', {
      features: [shapeSource.props.shape.features[0]],
    });

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/region/almere'));
  });

  it('does not navigate when a concept city is pressed', async () => {
    const mapboxMock = jest.requireMock('@rnmapbox/maps');
    const { shapeSource } = await renderHomeScreen();

    fireEvent(shapeSource, 'press', {
      features: [shapeSource.props.shape.features[1]],
    });

    await waitFor(() => expect(router.push).not.toHaveBeenCalled());
    // Guards against a concept single wrongly taking the cluster branch,
    // which would call setCamera instead of no-opping.
    expect(mapboxMock.__mockSetCamera).not.toHaveBeenCalled();
  });

  it('does not query per-city location count tables', async () => {
    await renderHomeScreen();

    const mockFrom = supabase.from as jest.Mock;
    const queriedTables = mockFrom.mock.calls.map((call) => call[0]);
    expect(queriedTables).toContain('regions');
    expect(queriedTables).not.toContain('almere');
    expect(queriedTables).not.toContain('utrecht');
    expect(new Set(queriedTables)).toEqual(new Set(['regions']));
  });
});
