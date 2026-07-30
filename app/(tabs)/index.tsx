import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { SuggestionForm } from '@/components/SuggestionForm';
import { useLanguage } from '@/contexts/LanguageContext';
import { DEFAULT_MAP_STYLE, HOME_REGION_CLUSTERING } from '@/lib/mapboxConfig';
import { isMapboxAvailable, Mapbox } from '@/lib/mapboxRuntime';
import { supabase } from '@/lib/supabase';
import {
  buildRegionShape,
  CLUSTER_BADGE_COUNT_STYLE,
  CLUSTER_BADGE_STYLE,
  CLUSTER_FILTER,
  CLUSTER_PIN_STYLE,
  PIN_ACTIVE_IMAGE_KEY,
  PIN_CONCEPT_IMAGE_KEY,
  REGION_LABEL_STYLE,
  REGION_PIN_STYLE,
  SINGLE_REGION_FILTER,
  type RegionPointInput,
} from '@/utils/homeRegionLayers';
import { getZoomFromDelta } from '@/utils/mapUtils';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Type definitions
interface Region {
  id: string;
  region_name: string;
  slug: string;
  is_active: boolean;
  is_concept: boolean;
  latitude?: number | string | null;
  longitude?: number | string | null;
  created_at: string;
  updated_at: string;
}

type MapRegion = {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
};

// A region that survived coordinate parsing, so it can feed both the map
// camera maths and the GeoJSON builder.
type MapRegionPoint = Region & RegionPointInput;

const DEFAULT_MAP_REGION: MapRegion = {
  latitude: 52.1326,
  longitude: 5.2913,
  latitudeDelta: 5.5,
  longitudeDelta: 5.5,
};

const PIN_ACTIVE = require('@/assets/images/pin_groen_60.png');
const PIN_CONCEPT = require('@/assets/images/pin_grijs_60.png');
const HOME_FIT_BOUNDS_PADDING: [number, number, number, number] = [130, 40, 220, 40]; // [top, right, bottom, left]

// Logo for branding
const SPORTINKAART_LOGO = require('@/assets/images/icon.png');

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const normalized = value.trim().replace(',', '.');
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

// Supabase surfaces failures as PostgrestError — a plain object with a `message`
// field, not an `Error` instance — so `instanceof Error` never catches it. Read
// the message off whatever shape we get and only fall back when there's nothing.
function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === 'string' && err.trim() !== '') {
    return err;
  }
  if (err && typeof err === 'object') {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim() !== '') {
      return message;
    }
  }
  return fallback;
}

export default function HomeScreen() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const [regions, setRegions] = useState<Region[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showSuggestionForm, setShowSuggestionForm] = useState(false);
  const mapRef = useRef<any>(null);
  const cameraRef = useRef<any>(null);
  const shapeSourceRef = useRef<any>(null);
  const hasCenteredOnRegionsRef = useRef(false);

  // Fetch regions from Supabase (memoized)
  const fetchRegions = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      // Fetch active regions and concept regions separately, then combine them
      const [activeRegionsResponse, conceptRegionsResponse] = await Promise.all([
        supabase
          .from('regions')
          .select('*')
          .eq('is_active', true)
          .eq('is_concept', false)
          .order('region_name'),
        supabase
          .from('regions')
          .select('*')
          .eq('is_active', false)
          .eq('is_concept', true)
          .order('region_name')
      ]);

      if (activeRegionsResponse.error) throw activeRegionsResponse.error;
      if (conceptRegionsResponse.error) throw conceptRegionsResponse.error;

      // Sort each group alphabetically and combine active regions first, then concept regions
      const sortedActiveRegions = (activeRegionsResponse.data || []).sort((a, b) =>
        a.region_name.localeCompare(b.region_name, 'nl', { sensitivity: 'base' })
      );
      const sortedConceptRegions = (conceptRegionsResponse.data || []).sort((a, b) =>
        a.region_name.localeCompare(b.region_name, 'nl', { sensitivity: 'base' })
      );

      const combinedRegions = [
        ...sortedActiveRegions,
        ...sortedConceptRegions
      ];

      setRegions(combinedRegions);
    } catch (err) {
      console.error('Error fetching regions:', err);
      setError(extractErrorMessage(err, 'Er is een fout opgetreden bij het laden van de regios'));
    } finally {
      setLoading(false);
    }
  }, []);

  const handleRegionPress = useCallback((region: Region) => {
    // Don't navigate if region is a concept
    if (!region.is_active && region.is_concept) {
      return;
    }
    router.push('/region/' + region.slug as any);
  }, []);

  const handleContactPress = useCallback(() => {
    setShowSuggestionForm(true);
  }, []);

  // Fetch regions on mount
  useEffect(() => {
    fetchRegions();
  }, [fetchRegions]);

  const mapRegions = useMemo(() => (
    regions
      .map((region) => {
        const latitude = toFiniteNumber(region.latitude);
        const longitude = toFiniteNumber(region.longitude);
        if (latitude === null || longitude === null) {
          return null;
        }
        return {
          ...region,
          latitude,
          longitude,
        };
      })
      .filter(Boolean) as MapRegionPoint[]
  ), [regions]);

  const regionShape = useMemo(() => buildRegionShape(mapRegions), [mapRegions]);

  const computedMapRegion = useMemo(() => {
    if (mapRegions.length === 0) {
      return DEFAULT_MAP_REGION;
    }

    const latitudes = mapRegions.map((region) => region.latitude);
    const longitudes = mapRegions.map((region) => region.longitude);
    const minLat = Math.min(...latitudes);
    const maxLat = Math.max(...latitudes);
    const minLng = Math.min(...longitudes);
    const maxLng = Math.max(...longitudes);

    const latitude = (minLat + maxLat) / 2;
    const longitude = (minLng + maxLng) / 2;
    const latitudeDelta = Math.max(0.2, (maxLat - minLat) * 1.4);
    const longitudeDelta = Math.max(0.2, (maxLng - minLng) * 1.4);

    return {
      latitude,
      longitude,
      latitudeDelta,
      longitudeDelta,
    };
  }, [mapRegions]);

  const defaultZoomLevel = useMemo(
    () => clamp(getZoomFromDelta(computedMapRegion.latitudeDelta), 3, 15),
    [computedMapRegion.latitudeDelta]
  );

  useEffect(() => {
    if (hasCenteredOnRegionsRef.current) return;
    if (!cameraRef.current || mapRegions.length === 0) return;

    const latitudes = mapRegions.map((region) => region.latitude);
    const longitudes = mapRegions.map((region) => region.longitude);
    const northEast: [number, number] = [Math.max(...longitudes), Math.max(...latitudes)];
    const southWest: [number, number] = [Math.min(...longitudes), Math.min(...latitudes)];

    hasCenteredOnRegionsRef.current = true;
    cameraRef.current.fitBounds(
      northEast,
      southWest,
      HOME_FIT_BOUNDS_PADDING,
      800
    );
  }, [mapRegions]);

  // Single entry point for taps on the clustered source: a cluster zooms in far
  // enough to split apart, a single city opens its region page.
  const handleShapeSourcePress = useCallback(
    async (event: any) => {
      const feature = event?.features?.[0];
      const coordinates = feature?.geometry?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length < 2) return;

      const properties = feature.properties ?? {};

      if (properties.cluster) {
        let zoomLevel: number | null = null;
        try {
          const expansionZoom = await shapeSourceRef.current?.getClusterExpansionZoom(feature);
          if (Number.isFinite(expansionZoom)) {
            zoomLevel = Number(expansionZoom) + 0.4;
          } else {
            console.warn(
              'getClusterExpansionZoom returned a non-finite zoom for cluster press:',
              expansionZoom
            );
          }
        } catch (err) {
          console.warn('getClusterExpansionZoom failed for cluster press:', err);
        }
        // Recentre on the cluster either way; only include zoomLevel when we
        // resolved a real expansion zoom, so a lookup failure never snaps the
        // camera outward to a guessed zoom. The key must be absent (not
        // undefined) when there's no zoom, which the spread achieves.
        cameraRef.current?.setCamera({
          centerCoordinate: [coordinates[0], coordinates[1]],
          ...(zoomLevel !== null ? { zoomLevel } : {}),
          animationDuration: 700,
        });
        return;
      }

      // Only feature properties survive the native round-trip, so map the id
      // back to the region. handleRegionPress already no-ops for concepts.
      const region = mapRegions.find(
        (candidate) => String(candidate.id) === String(properties.id)
      );
      if (region) {
        handleRegionPress(region);
      }
    },
    [mapRegions, handleRegionPress]
  );

  const mapbox = Mapbox;
  const MapboxLib = mapbox as NonNullable<typeof Mapbox>;

  return (
    <View style={styles.container} testID="home-screen">
      <View style={styles.mapPreviewWrapper}>
        {isMapboxAvailable && mapbox ? (
          <MapboxLib.MapView
            testID="home-map"
            style={styles.mapPreview}
            styleURL={DEFAULT_MAP_STYLE}
            pitchEnabled={false}
            rotateEnabled={false}
            scaleBarEnabled={false}
            compassEnabled={false}
            ref={mapRef}
          >
            <MapboxLib.Camera
              ref={cameraRef}
              defaultSettings={{
                centerCoordinate: [computedMapRegion.longitude, computedMapRegion.latitude],
                zoomLevel: defaultZoomLevel,
              }}
            />
            <MapboxLib.Images
              images={{
                [PIN_ACTIVE_IMAGE_KEY]: PIN_ACTIVE,
                [PIN_CONCEPT_IMAGE_KEY]: PIN_CONCEPT,
              }}
            />

            <MapboxLib.ShapeSource
              id="home-regions"
              ref={shapeSourceRef}
              shape={regionShape}
              cluster
              clusterRadius={HOME_REGION_CLUSTERING.RADIUS}
              clusterMaxZoomLevel={HOME_REGION_CLUSTERING.MAX_ZOOM}
              // Accumulates how many cities in the cluster are active, so a
              // cluster gets the green pin as soon as it holds one. The
              // array-first form Mapbox expects here is a *complete* reduce
              // expression that must reference ['accumulated'] explicitly —
              // ['+'] alone has no operands and silently produces 0/absent
              // rather than throwing, which made every cluster render grey.
              clusterProperties={{
                activeCount: [['+', ['accumulated'], ['get', 'activeCount']], ['get', 'activeCount']],
              }}
              onPress={handleShapeSourcePress}
            >
              {/* Order matters: later layers draw on top. Labels come last so
                  they collide against every pin, including cluster pins. */}
              <MapboxLib.SymbolLayer
                id="home-region-pins"
                filter={SINGLE_REGION_FILTER as any}
                style={REGION_PIN_STYLE as any}
              />
              <MapboxLib.SymbolLayer
                id="home-cluster-pins"
                filter={CLUSTER_FILTER as any}
                style={CLUSTER_PIN_STYLE as any}
              />
              <MapboxLib.CircleLayer
                id="home-cluster-badges"
                filter={CLUSTER_FILTER as any}
                style={CLUSTER_BADGE_STYLE as any}
              />
              <MapboxLib.SymbolLayer
                id="home-cluster-badge-counts"
                filter={CLUSTER_FILTER as any}
                style={CLUSTER_BADGE_COUNT_STYLE as any}
              />
              <MapboxLib.SymbolLayer
                id="home-region-labels"
                filter={SINGLE_REGION_FILTER as any}
                style={REGION_LABEL_STYLE as any}
              />
            </MapboxLib.ShapeSource>
          </MapboxLib.MapView>
        ) : (
          <View style={styles.mapUnavailable}>
            <Text style={styles.mapUnavailableTitle}>Map unavailable in Expo Go</Text>
            <Text style={styles.mapUnavailableText}>Use a development build to load Mapbox native code.</Text>
          </View>
        )}
      </View>

      {/* Logo */}
      <Image source={SPORTINKAART_LOGO} style={styles.logo} />

      {loading && (
        <View style={[styles.loadingOverlay, { top: insets.top + 20 }]}>
          <ActivityIndicator size="large" color="#04e1b2" />
          <Text style={styles.loadingText}>{t('home.loading')}</Text>
        </View>
      )}
      {error && (
        <View style={[styles.errorOverlay, { top: insets.top + 20 }]}>
          <Text style={styles.errorText}>{t('home.error')}</Text>
          <Text style={styles.errorMessage}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={fetchRegions}>
            <Text style={styles.retryButtonText}>{t('home.retry')}</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.fixedButtonBar}>
        <TouchableOpacity
          testID="favorites-button"
          style={styles.favoritesButtonWrapper}
          onPress={() => router.push('/(tabs)/favorites')}
          activeOpacity={0.8}
        >
          <LinearGradient
            colors={['#1a3b30', '#04e1b2']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.favoritesGradient}
          >
            <Text style={styles.favoritesIcon}>♥</Text>
            <Text style={styles.favoritesText}>{t('home.favorites')}</Text>
          </LinearGradient>
        </TouchableOpacity>

        <TouchableOpacity
          testID="contact-button"
          style={styles.contactButtonWrapper}
          onPress={handleContactPress}
          activeOpacity={0.8}
        >
          <LinearGradient
            colors={['#04e1b2', '#1a3b30']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.contactGradient}
          >
            <Text style={styles.contactIcon}>✉️</Text>
            <Text style={styles.contactButtonText}>{t('home.contact')}</Text>
          </LinearGradient>
        </TouchableOpacity>

        <LanguageSwitcher inline={true} />
      </View>

      <SuggestionForm
        visible={showSuggestionForm}
        onClose={() => setShowSuggestionForm(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#050f08',
  },
  mapPreviewWrapper: {
    flex: 1,
    overflow: 'hidden',
  },
  mapPreview: {
    flex: 1,
  },
  mapUnavailable: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: '#06120b',
  },
  mapUnavailableTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  mapUnavailableText: {
    marginTop: 8,
    color: '#c8d6cf',
    fontSize: 14,
    textAlign: 'center',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 20,
    left: 20,
    right: 20,
    padding: 16,
    borderRadius: 12,
    backgroundColor: 'rgba(5, 15, 8, 0.85)',
    alignItems: 'center',
  },
  loadingText: {
    color: '#ffffff',
    fontSize: 16,
    marginTop: 15,
  },
  errorOverlay: {
    position: 'absolute',
    top: 20,
    left: 20,
    right: 20,
    padding: 16,
    alignItems: 'center',
    backgroundColor: 'rgba(255, 107, 107, 0.15)',
    borderRadius: 12,
  },
  errorText: {
    color: '#ff6b6b',
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
  },
  errorMessage: {
    color: '#ffffff',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 15,
  },
  retryButton: {
    backgroundColor: '#04e1b2',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
  },
  retryButtonText: {
    color: '#0b2419',
    fontSize: 14,
    fontWeight: 'bold',
  },
  fixedButtonBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 15,
    paddingBottom: 25,
    backgroundColor: '#050f08',
  },
  favoritesButtonWrapper: {
    borderRadius: 15,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  favoritesGradient: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  favoritesIcon: {
    fontSize: 16,
    color: '#ffffff',
  },
  favoritesText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ffffff',
  },
  contactButtonWrapper: {
    borderRadius: 15,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  contactGradient: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  contactIcon: {
    fontSize: 16,
    color: '#ffffff',
  },
  contactButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ffffff',
    textAlign: 'center',
  },
  logo: {
    position: 'absolute',
    left: 20,
    bottom: 105,
    width: 40,
    height: 40,
    borderRadius: 8,
  },
});
