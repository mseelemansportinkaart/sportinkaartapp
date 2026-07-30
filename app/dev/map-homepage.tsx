import { CLUSTERING_CONFIG, DEFAULT_MAP_STYLE } from "@/lib/mapboxConfig";
import { isMapboxAvailable, Mapbox } from "@/lib/mapboxRuntime";
import { supabase } from "@/lib/supabase";
import {
  createClusterIndex,
  getClusters,
  getClusterExpansionZoom,
} from "@/utils/clusterUtils";
import { getZoomFromDelta } from "@/utils/mapUtils";
import { router } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

interface CityRegion {
  id: string;
  region_name: string;
  slug: string;
  is_active: boolean;
  is_concept: boolean;
  latitude: number | null;
  longitude: number | null;
}

const PIN_ACTIVE = require("@/assets/images/pin_groen_60.png");
const PIN_CONCEPT = require("@/assets/images/pin_grijs_60.png");
const PIN_SIZE = 28;

const ACTIVE_COLOR = "#04e1b2";
const CONCEPT_COLOR = "#888888";

const WORLD_BOUNDS: [[number, number], [number, number]] = [[-180, -85], [180, 85]];
const DEFAULT_ZOOM = 7;

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const normalized = value.trim().replace(",", ".");
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function hasValidCoordinates(
  region: CityRegion
): region is CityRegion & { latitude: number; longitude: number } {
  return (
    typeof region.latitude === "number" &&
    Number.isFinite(region.latitude) &&
    typeof region.longitude === "number" &&
    Number.isFinite(region.longitude)
  );
}

export default function MapHomepageDevScreen() {
  const mapbox = Mapbox;
  const MapboxLib = mapbox as NonNullable<typeof Mapbox>;
  const [regions, setRegions] = useState<CityRegion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(DEFAULT_ZOOM);
  const cameraRef = useRef<any>(null);

  const fetchRegions = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [activeRegionsResponse, conceptRegionsResponse] = await Promise.all([
        supabase
          .from("regions")
          .select("id, region_name, slug, is_active, is_concept, latitude, longitude")
          .eq("is_active", true)
          .eq("is_concept", false)
          .order("region_name"),
        supabase
          .from("regions")
          .select("id, region_name, slug, is_active, is_concept, latitude, longitude")
          .eq("is_active", false)
          .eq("is_concept", true)
          .order("region_name"),
      ]);

      if (activeRegionsResponse.error) throw activeRegionsResponse.error;
      if (conceptRegionsResponse.error) throw conceptRegionsResponse.error;

      const combined = [
        ...(activeRegionsResponse.data || []),
        ...(conceptRegionsResponse.data || []),
      ].map((r) => ({
        ...r,
        latitude: toFiniteNumber(r.latitude),
        longitude: toFiniteNumber(r.longitude),
      }));

      setRegions(combined);
    } catch (err) {
      console.error("Error fetching regions:", err);
      setError(err instanceof Error ? err.message : "Fout bij laden");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRegions();
  }, [fetchRegions]);

  const validRegions = useMemo(
    () => regions.filter(hasValidCoordinates),
    [regions]
  );

  const calculatedRegion = useMemo(() => {
    if (validRegions.length === 0) {
      return { latitude: 52.1326, longitude: 5.2913, latitudeDelta: 2, longitudeDelta: 2 };
    }
    const lats = validRegions.map((r) => r.latitude!);
    const lngs = validRegions.map((r) => r.longitude!);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    return {
      latitude: (minLat + maxLat) / 2,
      longitude: (minLng + maxLng) / 2,
      latitudeDelta: Math.max((maxLat - minLat) * 1.5, 0.5),
      longitudeDelta: Math.max((maxLng - minLng) * 1.5, 0.5),
    };
  }, [validRegions]);

  const handleMarkerPress = useCallback((region: CityRegion) => {
    if (region.is_active && !region.is_concept) {
      router.push(`/region/${region.slug}` as any);
    }
  }, []);

  // Only re-cluster on integer zoom changes — panning never triggers a re-render
  const handleCameraChanged = useCallback((state: any) => {
    const newZoom = state?.properties?.zoom;
    if (typeof newZoom !== "number") return;
    const flooredZoom = Math.floor(newZoom);
    setZoom((prev) => (flooredZoom !== prev ? flooredZoom : prev));
  }, []);

  // Supercluster index — rebuilt only when region data changes
  const clusterIndex = useMemo(() => {
    const index = createClusterIndex(CLUSTERING_CONFIG.RADIUS, CLUSTERING_CONFIG.MAX_ZOOM);
    const points = validRegions.map((r) => ({
      type: "Feature" as const,
      properties: { ...r, id: r.id },
      geometry: {
        type: "Point" as const,
        coordinates: [r.longitude, r.latitude] as [number, number],
      },
    }));
    index.load(points);
    return index;
  }, [validRegions]);

  // Clusters — only recomputed when zoom changes, not on pan
  const clusters = useMemo(
    () => getClusters(clusterIndex, WORLD_BOUNDS, zoom),
    [clusterIndex, zoom]
  );

  const handleClusterPress = useCallback(
    (clusterId: number, longitude: number, latitude: number) => {
      const expansionZoom = getClusterExpansionZoom(clusterIndex, clusterId);
      cameraRef.current?.setCamera({
        centerCoordinate: [longitude, latitude],
        zoomLevel: Math.min(expansionZoom + 0.5, CLUSTERING_CONFIG.MAX_ZOOM),
        animationDuration: 350,
      });
    },
    [clusterIndex]
  );

  const markerElements = useMemo(() => {
    if (!mapbox) return [];

    return clusters
      .map((item) => {
        if (item.isCluster) {
          return (
            <MapboxLib.MarkerView
              key={`cluster-${item.id}`}
              id={`cluster-${item.id}`}
              coordinate={[item.longitude, item.latitude]}
              anchor={{ x: 0.5, y: 0.5 }}
            >
              <TouchableOpacity
                onPress={() =>
                  handleClusterPress(item.clusterId!, item.longitude, item.latitude)
                }
                activeOpacity={0.8}
              >
                <View collapsable={false} style={styles.clusterMarker}>
                  <Text style={styles.clusterText}>{item.pointCount}</Text>
                </View>
              </TouchableOpacity>
            </MapboxLib.MarkerView>
          );
        }

        const props = item.properties as CityRegion;
        if (!props || !hasValidCoordinates(props)) return null;
        const isConcept = props.is_concept && !props.is_active;
        const pinSource = isConcept ? PIN_CONCEPT : PIN_ACTIVE;

        return (
          <MapboxLib.MarkerView
            key={`region-${props.id}`}
            id={`region-${props.id}`}
            coordinate={[props.longitude, props.latitude]}
            anchor={{ x: 0.5, y: 1 }}
          >
            <TouchableOpacity
              style={styles.markerTouchTarget}
              activeOpacity={0.9}
              onPress={() => handleMarkerPress(props)}
            >
              <View collapsable={false}>
                <Image source={pinSource} style={styles.pinImage} />
              </View>
            </TouchableOpacity>
          </MapboxLib.MarkerView>
        );
      })
      .filter(Boolean) as React.ReactElement[];
  }, [clusters, mapbox, handleMarkerPress, handleClusterPress]);

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#04e1b2" />
        <Text style={styles.loadingText}>Kaart laden...</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorText}>Fout bij laden</Text>
        <Text style={styles.errorMessage}>{error}</Text>
      </View>
    );
  }

  if (!isMapboxAvailable || !mapbox) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorText}>Map unavailable in Expo Go</Text>
        <Text style={styles.errorMessage}>
          Use a development build to load Mapbox native code.
        </Text>
      </View>
    );
  }

  const initialZoomLevel = Math.max(3, Math.min(14, getZoomFromDelta(calculatedRegion.latitudeDelta)));

  return (
    <View style={styles.container}>
      <MapboxLib.MapView
        testID="map-dev-screen"
        style={styles.map}
        styleURL={DEFAULT_MAP_STYLE}
        pitchEnabled={false}
        rotateEnabled={false}
        scaleBarEnabled={false}
        compassEnabled={false}
        onCameraChanged={handleCameraChanged}
      >
        <MapboxLib.Camera
          ref={cameraRef}
          defaultSettings={{
            centerCoordinate: [calculatedRegion.longitude, calculatedRegion.latitude],
            zoomLevel: initialZoomLevel,
          }}
        />
        {markerElements}
      </MapboxLib.MapView>

      {/* Legend */}
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: ACTIVE_COLOR }]} />
          <Text style={styles.legendText}>Beschikbaar</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: CONCEPT_COLOR }]} />
          <Text style={styles.legendText}>Binnenkort</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#050f08",
  },
  map: {
    flex: 1,
  },
  pinImage: {
    width: PIN_SIZE,
    height: PIN_SIZE,
    resizeMode: "contain",
  },
  markerTouchTarget: {
    width: PIN_SIZE,
    height: PIN_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  clusterMarker: {
    minWidth: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: CLUSTERING_CONFIG.COLORS.BACKGROUND,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: CLUSTERING_CONFIG.COLORS.BORDER,
    paddingHorizontal: 8,
  },
  clusterText: {
    color: CLUSTERING_CONFIG.COLORS.TEXT,
    fontSize: 14,
    fontWeight: "700",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#050f08",
  },
  loadingText: {
    color: "#ffffff",
    fontSize: 16,
    marginTop: 15,
  },
  errorContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#050f08",
    padding: 20,
  },
  errorText: {
    color: "#ff6b6b",
    fontSize: 18,
    fontWeight: "bold",
    marginBottom: 8,
  },
  errorMessage: {
    color: "#ffffff",
    fontSize: 14,
    textAlign: "center",
  },
  legend: {
    position: "absolute",
    bottom: 40,
    left: 20,
    backgroundColor: "rgba(5, 15, 8, 0.9)",
    borderRadius: 12,
    padding: 12,
    flexDirection: "row",
    gap: 16,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  legendDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: "#ffffff",
  },
  legendText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "500",
  },
});
