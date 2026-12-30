/** While the beta runs there is one plan, free, with everything in it. Limits
 * match DEFAULT_PLAN_LIMITS in backend/app/services/entitlement_service.py. */
export const BETA_PLAN = {
  name: 'Free beta',
  tagline: 'Everything in ArchiAI, free while it is in beta',
  features: [
    '50 projects',
    '2D plan editor and 3D view',
    'Automatic walls, doors and windows',
    'Room, daylight and layout checks',
    '500 generated plans a month',
    'Version history and share links',
    'Team workspaces',
    'Exports for AutoCAD, Revit and 3D tools, PDF and PNG',
  ],
} as const
