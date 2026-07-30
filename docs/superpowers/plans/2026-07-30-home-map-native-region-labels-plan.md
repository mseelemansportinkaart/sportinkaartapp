# Home map: native region pins, city-count cluster badges, city name labels

## Context

The home map (`app/(tabs)/index.tsx`) shows one pin per region (= city) from the
`regions` table, clustering nearby cities with JS Supercluster and rendering each
feature as a React Native `MarkerView`. Today the badge on a pin shows the number
of *sport locations* under it, and nothing on the map says which city a pin is.

This change:

1. Cluster badges show **how many cities** are grouped (`point_count`), not a
   summed location count. All cities count, active and concept alike.
2. Single city pins get **no badge at all**.
3. Every single city pin gets a **name label** below it, rendered as a native
   Mapbox `SymbolLayer` so Mapbox's collision engine thins labels as the city
   list grows.
4. Pins, badges and labels all move to native layers off one clustered
   `ShapeSource`, replacing the JS Supercluster + `MarkerView` machinery.

The per-region location counts are no longer displayed anywhere on this screen,
so the N-queries-on-mount that fetched them are removed.

### Why native

`MarkerView`s are React views Mapbox cannot see, so it cannot collide labels
against them. Going fully native also deletes the `WORLD_BBOX` / integer
`clusterZoom` workaround, which exists only to stop `MarkerView`s popping during
gestures — native clustering recomputes on the map thread instead. The region map
already uses this exact pattern (`app/region/[slug]/map.tsx:1049-1085`).

### Reference implementation in this repo

`app/region/[slug]/map.tsx` is the model to follow:

- `Mapbox.Images` / `Mapbox.Image` registration at lines 1032-1047
- clustered `ShapeSource` with filtered `CircleLayer`/`SymbolLayer` children at
  lines 1049-1085
- module-level `… as const` style objects at lines 112-151
- `handleShapeSourcePress` with async `getClusterExpansionZoom` + try/catch
  fallback at lines 577-612

### Out of scope — do not touch

- `app/map.tsx` and `app/dev/map-homepage.tsx`. They have their own JS
  Supercluster + `MapboxClusterMarker` rendering and are unaffected.
- `components/MapboxClusterMarker.tsx`, `utils/clusterUtils.ts`,
  `utils/regionClusterUtils.ts` — still used by the two screens above. Do not
  delete or modify them.
- `__tests__/setup/jest.setup.ts`. The Mapbox mock already provides
  `ShapeSource` (with `getClusterExpansionZoom`), `CircleLayer`, `SymbolLayer`,
  `Images` and `Image`. No mock changes are needed.
- The region map and its tests.
- Pin art. The existing 44×60 PNGs are reused as-is.

## Global Constraints

These are binding. Values are exact — use them verbatim.

### Feature properties

Every GeoJSON feature carries exactly these properties:

| property     | type            | value                                  |
|--------------|-----------------|----------------------------------------|
| `id`         | string          | `region.id`                            |
| `slug`       | string          | `region.slug`                          |
| `regionName` | string          | `region.region_name`                   |
| `activeCount`| number, `1`\|`0`| `1` if active and not concept, else `0` |

`activeCount` is a number, not a boolean, because it doubles as the cluster
accumulator. **All active/concept branching, for both single features and
clusters, uses `['>', ['get', 'activeCount'], 0]`.** Cluster features only carry
accumulated cluster properties, so a boolean `isActive` would be absent on them —
do not add one.

Regions whose latitude or longitude is not a finite number are skipped entirely
(same rule as today's `mapRegions` memo, which uses `toFiniteNumber`).

### ShapeSource

- `id="home-regions"`
- `cluster`
- `clusterRadius={HOME_REGION_CLUSTERING.RADIUS}` — 35
- `clusterMaxZoomLevel={HOME_REGION_CLUSTERING.MAX_ZOOM}` — 16
- `clusterProperties={{ activeCount: [['+', ['accumulated'], ['get', 'activeCount']], ['get', 'activeCount']] }}`
  — the array-first form must be a complete reduce expression referencing
  `['accumulated']`; an operand-less shorthand like `[['+'], ['get', 'activeCount']]`
  is parsed the same way but silently accumulates nothing.
- `onPress` — the tap handler
- Do not set `hitbox`; the rnmapbox default (44×44) is the wanted tap target.

### Layer order

Children of the `ShapeSource`, in this order (later draws on top):

1. `home-region-pins` — `SymbolLayer`, singles only
2. `home-cluster-pins` — `SymbolLayer`, clusters only
3. `home-cluster-badges` — `CircleLayer`, clusters only
4. `home-cluster-badge-counts` — `SymbolLayer`, clusters only
5. `home-region-labels` — `SymbolLayer`, singles only

Filters, matching the region map's convention:

- clusters only: `['has', 'point_count']`
- singles only: `['!', ['has', 'point_count']]`

### Icon sizing — derived from today's behaviour, must match

Today: `pinSize = clamp(48 * clamp((zoom - 4) / 7, 0.65, 2.2), 36, 110)`, and the
PNG is rendered `resizeMode: 'contain'` in a `pinSize`-square box, so the 44×60
art displays at height `pinSize`. Therefore `iconSize = pinSize / 60`. That curve
is flat at 36 px up to zoom 9.25, then linear to 105.6 px at zoom 19.4, so two
interpolation stops reproduce it exactly (Mapbox clamps outside the stop range,
which supplies the original clamps).

Single pins:

```
iconSize: ['interpolate', ['linear'], ['zoom'], 9.25, 0.6, 19.4, 1.76]
```

Cluster pins — today `clamp(round(pinSize * 1.15), 36, 110)`, which is 41 px at
zoom ≤ 9.25 and hits the 110 px ceiling at zoom 17.95:

```
iconSize: ['interpolate', ['linear'], ['zoom'], 9.25, 0.683, 17.95, 1.833]
```

Both pin layers:

- `iconAnchor: 'bottom'` — the pin tip sits on the coordinate, as today
- `iconAllowOverlap: true` — **pins must never be hidden**
- `iconIgnorePlacement: false` — but they still block labels, which is what makes
  label/pin collision work

`iconImage`:

- `home-region-pins`: `['case', ['>', ['get', 'activeCount'], 0], PIN_ACTIVE_IMAGE_KEY, PIN_CONCEPT_IMAGE_KEY]`
- `home-cluster-pins`: identical expression (the accumulated `activeCount` makes a
  cluster green when it contains at least one active city, matching today)

Image keys: `PIN_ACTIVE_IMAGE_KEY = 'home-region-pin-active'`,
`PIN_CONCEPT_IMAGE_KEY = 'home-region-pin-concept'`, registered via
`<Mapbox.Images images={{ [key]: require(...) }} />` using the existing
`assets/images/pin_groen_60.png` and `assets/images/pin_grijs_60.png`.

### Cluster badge geometry — derived from today's layout, must match

Today's badge is absolutely positioned inside a `clusterPinSize`-square wrapper
whose bottom edge is on the coordinate, at `top: -badgeSize/2, right: -badgeSize/2`.
That puts the badge centre at `(clusterPinSize/2, -clusterPinSize)` px from the
coordinate, in screen space with y positive downward.

`home-cluster-badges` (`CircleLayer`):

```
circleColor: '#04e1b2'
circleStrokeColor: '#0b2419'
circleStrokeWidth: 1.2
circleRadius: ['interpolate', ['linear'], ['zoom'], 9.25, 12.3, 17.95, 33]
circleTranslate: ['interpolate', ['linear'], ['zoom'], 9.25, ['literal', [20.5, -41]], 17.95, ['literal', [55, -110]]]
```

`circle-translate` and `text-translate` are zoom-interpolatable but not
feature-driven, which is why the badge layers are cluster-only and the offsets are
pure zoom expressions. If the native style parser rejects either interpolated
translate expression at runtime, stop and report BLOCKED with the exact error —
do not silently substitute a constant offset, because that would detach the badge
from the pin at some zooms.

The radius is a constant `0.30 × clusterPinSize`. Today's radius factor varies
with digit count (0.52 for 1 digit, 0.60 for 2) purely so a 3-digit location
count would fit; city counts are 1–2 digits, so a single factor of 0.60 diameter
is used for all counts. This is a deliberate simplification, not an oversight.

`home-cluster-badge-counts` (`SymbolLayer`):

```
textField: ['to-string', ['get', 'point_count']]
textSize: ['interpolate', ['linear'], ['zoom'], 9.25, 14, 10.71, 18]
textColor: '#0b2419'
textTranslate: <same expression as circleTranslate above>
textAllowOverlap: true
textIgnorePlacement: true
```

`textAllowOverlap`/`textIgnorePlacement` are both `true`: the count lives inside
its own badge, so it must never be dropped and must never push a city label away.

### City name label

`home-region-labels` (`SymbolLayer`, singles only):

```
textField: ['get', 'regionName']
textAnchor: 'top'
textOffset: [0, 0.5]
textSize: ['interpolate', ['linear'], ['zoom'], 5, 11, 12, 14]
textColor: ['case', ['>', ['get', 'activeCount'], 0], '#e7f8f4', '#90b9ab']
textHaloColor: '#050f08'
textHaloWidth: 1.5
textPadding: 4
textAllowOverlap: false
textIgnorePlacement: false
symbolSortKey: ['case', ['>', ['get', 'activeCount'], 0], 0, 1]
```

- `textAnchor: 'top'` with a positive `textOffset` y puts the label *below* the
  coordinate, clear of the pin (which is anchored bottom, so it occupies space
  above the coordinate).
- `textAllowOverlap: false` / `textIgnorePlacement: false` is the whole point of
  this change: labels drop out rather than overlap pins or each other.
- `symbolSortKey` places active cities' labels first, so when space runs out a
  concept city's label is dropped rather than an active city's.
- Do **not** set `textFont`. The region map's `CLUSTER_COUNT_STYLE` omits it too;
  naming a font risks a missing glyph set in the hosted style.
- Clusters get no label. A number means "cities grouped here"; a name means "this
  city".

Colours `#e7f8f4` / `#90b9ab` / `#050f08` and the 1.5 halo are taken from the
`place-city` and `place-village` layers already designed in
`mapbox-homepage-region-style.json`.

### Tap behaviour — unchanged from today

Via `ShapeSource` `onPress`, mirroring `handleShapeSourcePress`
(`app/region/[slug]/map.tsx:577-612`):

- Cluster (`properties.cluster` truthy): `await shapeSourceRef.current.getClusterExpansionZoom(feature)`
  inside try/catch, then `cameraRef.current.setCamera({ centerCoordinate, zoomLevel: expansionZoom + 0.4, animationDuration: 700 })`.
  On a thrown or non-finite zoom, fall back to a fixed zoom rather than crashing.
- Single active city: `router.push('/region/' + slug)`.
- Single concept city: do nothing (today's early return at index.tsx:230-232).

### Removals

All of this becomes dead and must go from `app/(tabs)/index.tsx`:

- the `Supercluster` import, `clusterIndex` memo, `markerData` memo, `WORLD_BBOX`
- `clusterZoom` and `currentZoom` state, `zoomRef`, `handleCameraChanged`, and the
  `onCameraChanged` prop on `MapView`
- `getPinSize`, the `pinSize` memo, `PIN_BASE_SIZE`, `PIN_MIN_SIZE`, `PIN_MAX_SIZE`
- the `RegionPinMarker` component and the `pinWrapper`, `pinTouchTarget`,
  `pinImage`, `pinCountBadge`, `pinCountText` styles
- `regionLocationCounts` state, `fetchRegionCounts`, and its `useEffect`
- `handleClusterPress` (replaced by the `onPress` handler)

Keep: `fetchRegions`, `mapRegions`, `computedMapRegion`, `defaultZoomLevel`,
`clamp`, `toFiniteNumber`, `extractErrorMessage`, `getZoomFromDelta`, the
`fitBounds` centring effect and `HOME_FIT_BOUNDS_PADDING`, `handleRegionPress`,
the logo, loading/error overlays, button bar and `SuggestionForm`.

Do not remove the `supercluster` package from `package.json` — `app/map.tsx` and
`app/dev/map-homepage.tsx` still import it.

### Process constraints

- TDD: write the failing test first, watch it fail, then implement.
- Run `npm run typecheck` and the tests covering your change before reporting.
- The baseline before this work is 22 suites / 227 tests / 12 snapshots green.
- Match the surrounding code's style: module-level `const … as const` style
  objects with comments explaining non-obvious choices, as in the region map.

## Task 1: Extract home-map region layer styles and shape builder

Create `utils/homeRegionLayers.ts` — a pure module holding the GeoJSON builder and
every layer style constant for the home map. Pure so the expression math and the
feature mapping are unit-testable without a map.

Also add a `HOME_REGION_CLUSTERING` export to `lib/mapboxConfig.ts`:

```ts
// Native (ShapeSource) clustering for the home map's region pins. Seeded from
// the JS Supercluster values this replaced, so grouping behaviour is unchanged.
export const HOME_REGION_CLUSTERING = {
  // Cluster radius in pixels
  RADIUS: 35,

  // Cities stay clustered up to and including this zoom.
  MAX_ZOOM: 16,
};
```

Leave the existing `CLUSTERING_CONFIG` untouched — `app/map.tsx` and
`app/dev/map-homepage.tsx` still read it.

### Exports

```ts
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

export function buildRegionShape(regions: RegionPointInput[]): {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    id: string;
    properties: { id: string; slug: string; regionName: string; activeCount: number };
    geometry: { type: 'Point'; coordinates: [number, number] };
  }[];
};

export const CLUSTER_FILTER;              // ['has', 'point_count']
export const SINGLE_REGION_FILTER;        // ['!', ['has', 'point_count']]
export const REGION_PIN_STYLE;
export const CLUSTER_PIN_STYLE;
export const CLUSTER_BADGE_STYLE;
export const CLUSTER_BADGE_COUNT_STYLE;
export const REGION_LABEL_STYLE;
```

All style objects are `as const`. Use the exact expressions and values from the
Global Constraints section above — icon sizing, badge geometry, and label style
are all specified there verbatim.

`buildRegionShape` requirements:

- One feature per input region, in input order.
- Skips any region whose `latitude` or `longitude` is not a finite number
  (`Number.isFinite`).
- `coordinates` is `[longitude, latitude]` — that order.
- `activeCount` is `1` when `is_active === true && is_concept === false`, else `0`.
  A region that is both `is_active: true` and `is_concept: true` gets `0`.
- Sets the feature's top-level `id` to the region id, so
  `getClusterExpansionZoom` and press handling have a stable identity.

### Tests

New `__tests__/unit/utils/homeRegionLayers.test.ts`, following the style of the
existing `__tests__/unit/utils/regionClusterUtils.test.ts`:

`buildRegionShape`:
- maps an active region to `activeCount: 1` and a concept region to `activeCount: 0`
- a region with `is_active: true, is_concept: true` gets `activeCount: 0`
- emits coordinates as `[longitude, latitude]`, not `[latitude, longitude]`
- drops regions with `NaN`, `Infinity`, `null` or `undefined` coordinates, and
  keeps the valid ones in input order
- returns an empty feature collection for an empty input array
- copies `id`, `slug` and `region_name` → `regionName` onto properties, and sets
  the feature-level `id`
- a longitude or latitude of exactly `0` is kept (guard against a falsy check)

Style constants — assert the contract that matters rather than snapshotting
everything:
- `REGION_PIN_STYLE` and `CLUSTER_PIN_STYLE` both have `iconAllowOverlap: true`
  and `iconIgnorePlacement: false` (pins never hidden, but they block labels)
- `REGION_LABEL_STYLE` has `textAllowOverlap: false` and
  `textIgnorePlacement: false` (labels yield to pins and each other)
- `CLUSTER_BADGE_COUNT_STYLE` has `textAllowOverlap: true` and
  `textIgnorePlacement: true`, and its `textField` reads `point_count`
- `CLUSTER_BADGE_STYLE.circleTranslate` and
  `CLUSTER_BADGE_COUNT_STYLE.textTranslate` are deeply equal, so badge and count
  can never drift apart
- `REGION_LABEL_STYLE.symbolSortKey` sorts active (`0`) ahead of concept (`1`)
- both pin styles' `iconAnchor` is `'bottom'`

Run `npx jest __tests__/unit/utils/homeRegionLayers.test.ts` and
`npm run typecheck`.

## Task 2: Render the home map from a clustered ShapeSource

Rewire `app/(tabs)/index.tsx` to render the pins, cluster badges and city labels
as native layers using the module from Task 1, and delete the JS
Supercluster / `MarkerView` machinery listed under Removals in the Global
Constraints.

### Structure

Inside `MapboxLib.MapView`, after `MapboxLib.Camera`:

```tsx
<MapboxLib.Images images={{ [PIN_ACTIVE_IMAGE_KEY]: PIN_ACTIVE, [PIN_CONCEPT_IMAGE_KEY]: PIN_CONCEPT }} />

<MapboxLib.ShapeSource
  id="home-regions"
  ref={shapeSourceRef}
  shape={regionShape}
  cluster
  clusterRadius={HOME_REGION_CLUSTERING.RADIUS}
  clusterMaxZoomLevel={HOME_REGION_CLUSTERING.MAX_ZOOM}
  clusterProperties={{ activeCount: [['+', ['accumulated'], ['get', 'activeCount']], ['get', 'activeCount']] }}
  onPress={handleShapeSourcePress}
>
  {/* five layers, in the order given in Global Constraints */}
</MapboxLib.ShapeSource>
```

`regionShape` is a `useMemo` over `buildRegionShape(mapRegions)`.

`handleShapeSourcePress` follows the Global Constraints "Tap behaviour" section.
Resolve a pressed single feature back to a region by matching
`String(properties.id)` against `mapRegions`, then reuse the existing
`handleRegionPress`, which already no-ops for concept regions — do not duplicate
that check.

Keep the `isMapboxAvailable` guard and the "Map unavailable in Expo Go" fallback
exactly as they are.

### Tests

Write these first and watch them fail.

`__tests__/integration/screens/HomeScreenRender.test.tsx` currently asserts
`getByTestId('marker-region-1')` at line 80. That `MarkerView` no longer exists.
Update it to assert the new render tree, and extend the file to cover:

- the clustered `ShapeSource` renders (`shape-source-home-regions`)
- all five layers render, by testID: `symbol-layer-home-region-pins`,
  `symbol-layer-home-cluster-pins`, `circle-layer-home-cluster-badges`,
  `symbol-layer-home-cluster-badge-counts`, `symbol-layer-home-region-labels`
  (the mock derives testIDs as `<prefix>-<id>`; see
  `__tests__/setup/jest.setup.ts:309-317`)
- the `shape` prop passed to the `ShapeSource` contains one feature per region
  with valid coordinates, carrying `regionName` and `activeCount`
- both pin images are registered via `Images`
- pressing a cluster feature calls `getClusterExpansionZoom` and then
  `setCamera` with `expansionZoom + 0.4` (the mock resolves 14, so expect 14.4)
- pressing an active single feature calls `router.push('/region/<slug>')`
- pressing a concept single feature does not call `router.push`
- the screen no longer queries per-city location count tables: `supabase.from`
  is called with `'regions'` and never with a city table name such as `'almere'`

The last one is the regression guard for the removed N-queries-on-mount. Check
how the existing tests in that file mock `supabase` and follow the same approach;
the mock helpers are in `__tests__/setup/`.

Then run `npx jest __tests__/integration/screens/HomeScreenRender.test.tsx
__tests__/integration/screens/HomeScreen.test.tsx` plus `npm run typecheck`, and
finally the whole suite (`npx jest --ci`) to confirm 22 suites still pass and no
snapshot outside this screen moved.

## Notes for later (not this change)

- The pins are 44×60 PNGs scaled up to ~105 px at high zoom, so they are soft at
  close range. `assets/images/pin_groen_160.png` / `pin_grijs_160.png` (117×160)
  exist and would be crisp; switching means dividing the `iconSize` stops by 160
  instead of 60. Left out here to keep this change visually identical to today.
- `mapbox-homepage-region-style.json` is referenced by no code. Adding its
  `place-city` / `place-town` layers to the hosted Studio style would give
  background city names for geographic orientation, complementing the pin labels.
