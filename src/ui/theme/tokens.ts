export const PALETTE = {
  obsidian: '#0C0D0C',
  charcoal: '#1A1C19',
  insetWell: '#131512',
  neonGreen: '#5DD62C',
  limeBright: '#84F04E',
  forestGreen: '#337418',
  offWhite: '#F8F9F7',
  mutedGray: '#A8ADA6',
  warningAmber: '#F5B82E',
  amberBright: '#FFD166',
  dangerRed: '#FF6B6B',
  skyBlue: '#60A5FA',
  violetSoft: '#A78BFA',
  coralSoft: '#FB7185',
  emeraldSoft: '#34D399',
} as const;

export const SEMANTIC_TOKENS = {
  surface: {
    canvas: PALETTE.obsidian,
    elevated: PALETTE.charcoal,
    inset: PALETTE.insetWell,
    brandMuted: PALETTE.forestGreen,
  },
  text: {
    primary: PALETTE.offWhite,
    muted: PALETTE.mutedGray,
    onAccent: PALETTE.obsidian,
    onBrandMuted: PALETTE.offWhite,
  },
  accent: {
    primary: PALETTE.neonGreen,
    bright: PALETTE.limeBright,
  },
  border: {
    decorativeDivider: 'rgba(93, 214, 44, 0.22)',
    hairline: 'rgba(255, 255, 255, 0.08)',
    glowGreen: 'rgba(93, 214, 44, 0.30)',
    glowAmber: 'rgba(245, 184, 46, 0.36)',
    interactive: '#6F756D',
    focus: PALETTE.neonGreen,
  },
  glow: {
    greenSoft: 'rgba(93, 214, 44, 0.14)',
    greenMedium: 'rgba(93, 214, 44, 0.24)',
    amberSoft: 'rgba(245, 184, 46, 0.16)',
    dangerSoft: 'rgba(255, 107, 107, 0.15)',
    blueSoft: 'rgba(96, 165, 250, 0.15)',
    violetSoft: 'rgba(167, 139, 250, 0.15)',
    neutralSoft: 'rgba(255, 255, 255, 0.06)',
  },
  status: {
    warning: PALETTE.warningAmber,
    warningBright: PALETTE.amberBright,
    danger: PALETTE.dangerRed,
  },
} as const;

export const SHADOWS = {
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.38,
    shadowRadius: 18,
    elevation: 6,
  },
  cardGlowGreen: {
    shadowColor: PALETTE.neonGreen,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.20,
    shadowRadius: 18,
    elevation: 7,
  },
  accentGlow: {
    shadowColor: PALETTE.neonGreen,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.34,
    shadowRadius: 16,
    elevation: 7,
  },
  amberGlow: {
    shadowColor: PALETTE.warningAmber,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 5,
  },
} as const;

export interface ContrastAuditPair {
  name: string;
  foreground: string;
  background: string;
  minRatio: number;
}

export const WCAG_CONTRAST_AUDIT_PAIRS: ContrastAuditPair[] = [
  {
    name: 'text.primary on surface.canvas',
    foreground: SEMANTIC_TOKENS.text.primary,
    background: SEMANTIC_TOKENS.surface.canvas,
    minRatio: 4.5,
  },
  {
    name: 'text.primary on surface.elevated',
    foreground: SEMANTIC_TOKENS.text.primary,
    background: SEMANTIC_TOKENS.surface.elevated,
    minRatio: 4.5,
  },
  {
    name: 'text.muted on surface.canvas',
    foreground: SEMANTIC_TOKENS.text.muted,
    background: SEMANTIC_TOKENS.surface.canvas,
    minRatio: 4.5,
  },
  {
    name: 'text.muted on surface.elevated',
    foreground: SEMANTIC_TOKENS.text.muted,
    background: SEMANTIC_TOKENS.surface.elevated,
    minRatio: 4.5,
  },
  {
    name: 'accent.primary on surface.canvas',
    foreground: SEMANTIC_TOKENS.accent.primary,
    background: SEMANTIC_TOKENS.surface.canvas,
    minRatio: 4.5,
  },
  {
    name: 'accent.primary on surface.elevated',
    foreground: SEMANTIC_TOKENS.accent.primary,
    background: SEMANTIC_TOKENS.surface.elevated,
    minRatio: 4.5,
  },
  {
    name: 'text.onAccent on accent.primary',
    foreground: SEMANTIC_TOKENS.text.onAccent,
    background: SEMANTIC_TOKENS.accent.primary,
    minRatio: 4.5,
  },
  {
    name: 'text.onBrandMuted on surface.brandMuted',
    foreground: SEMANTIC_TOKENS.text.onBrandMuted,
    background: SEMANTIC_TOKENS.surface.brandMuted,
    minRatio: 4.5,
  },
  {
    name: 'status.warning on surface.canvas',
    foreground: SEMANTIC_TOKENS.status.warning,
    background: SEMANTIC_TOKENS.surface.canvas,
    minRatio: 4.5,
  },
  {
    name: 'status.warning on surface.elevated',
    foreground: SEMANTIC_TOKENS.status.warning,
    background: SEMANTIC_TOKENS.surface.elevated,
    minRatio: 4.5,
  },
  {
    name: 'status.danger on surface.canvas',
    foreground: SEMANTIC_TOKENS.status.danger,
    background: SEMANTIC_TOKENS.surface.canvas,
    minRatio: 4.5,
  },
  {
    name: 'status.danger on surface.elevated',
    foreground: SEMANTIC_TOKENS.status.danger,
    background: SEMANTIC_TOKENS.surface.elevated,
    minRatio: 4.5,
  },
  {
    name: 'border.interactive on surface.elevated (SC 1.4.11)',
    foreground: SEMANTIC_TOKENS.border.interactive,
    background: SEMANTIC_TOKENS.surface.elevated,
    minRatio: 3.0,
  },
  {
    name: 'border.focus on surface.elevated (SC 1.4.11)',
    foreground: SEMANTIC_TOKENS.border.focus,
    background: SEMANTIC_TOKENS.surface.elevated,
    minRatio: 3.0,
  },
];

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const RADII = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 24,
  pill: 999,
} as const;
