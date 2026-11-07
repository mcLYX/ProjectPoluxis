// EASING_TYPES / SCALAR_EASING_TYPES are the single source of truth in
// src/shared/chartSchema.ts (shared with the Lite build). Re-export so
// existing importers keep working.
export { EASING_TYPES, SCALAR_EASING_TYPES } from '../shared/chartSchema';

// EASING_FNS (scalar time transitions) / EASING_XY_FNS + easingXY (independent
// x/y slide-trajectory curves) are the single source of truth in
// src/shared/easing.ts (inlined into the Lite build).
export { EASING_FNS, EASING_XY_FNS, easingXY } from '../shared/easing';
