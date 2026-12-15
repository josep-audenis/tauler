# @tauler/data

## 0.6.0

### Minor Changes

- fc8dd52: Filter, sort, limit, select and calculate transforms work on columns instead of row objects
  (on 100,000 rows: filter 24 → 3 ms, sort 135 → 47 ms, calculate 95 → 37 ms). Filters and limits
  now keep each field's type as it was rather than re-inferring it from the remaining rows. Tables
  past 100 rows render only the rows in view.

### Patch Changes

- @tauler/core@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [37c6b22]
  - @tauler/core@0.5.0

## 0.4.0

### Minor Changes

- 5169284: `routeProviders` sends each dataset to the provider chosen for its source (e.g. files in the
  browser, databases through a gateway). The editor's data drawer gets a step-by-step transform
  builder (JSON editing stays), and the active dataset lists its fields to drag onto field wells.

### Patch Changes

- @tauler/core@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [ef4b461]
  - @tauler/core@0.3.0

## 0.2.0

### Patch Changes

- @tauler/core@0.2.0
