// Transient state belongs to the tab. MI-Planner owns the feature preference.
export const DEFAULT_SETTINGS = {
  ribbonCollapsed: false, ribbonTab: 'home',
  showThumbnails: true, showNotes: false, sidePaneWidth: 260, shapeListHeight: 180,
  shapeListCollapsed: false, inspectorCollapsed: false, fitMode: 'page' as const,
};
