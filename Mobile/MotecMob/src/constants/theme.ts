export const COLORS = {
  bgPrimary: '#0a0e17',
  bgSurface: '#111726',
  bgSurfaceElevated: '#162035',
  bgGlass: 'rgba(17, 23, 38, 0.85)',
  borderSubtle: 'rgba(255, 255, 255, 0.08)',
  borderGlow: 'rgba(0, 240, 255, 0.35)',

  cyanGlow: '#00f0ff',
  cyanDim: 'rgba(0, 240, 255, 0.15)',
  greenOk: '#00e676',
  greenGlow: 'rgba(0, 230, 118, 0.2)',
  amberWarn: '#ffb300',
  amberGlow: 'rgba(255, 179, 0, 0.2)',
  redCrit: '#ff2a55',
  redGlow: 'rgba(255, 42, 85, 0.25)',
  purpleEcu: '#8b5cf6',
  purpleGlow: 'rgba(139, 92, 246, 0.2)',

  textMain: '#f1f5f9',
  textMuted: '#94a3b8',
  textDim: '#64748b',
  white: '#ffffff',
} as const;

export function getScoreColor(score: number): string {
  if (score >= 90) return COLORS.greenOk;
  if (score >= 75) return COLORS.cyanGlow;
  if (score >= 55) return COLORS.amberWarn;
  return COLORS.redCrit;
}

export type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | string;

export function getBadgeColors(badge: BadgeVariant): {
  bg: string;
  text: string;
  border: string;
} {
  switch (badge) {
    case 'success':
      return {
        bg: COLORS.greenGlow,
        text: COLORS.greenOk,
        border: 'rgba(0, 230, 118, 0.35)',
      };
    case 'warning':
      return {
        bg: COLORS.amberGlow,
        text: COLORS.amberWarn,
        border: 'rgba(255, 179, 0, 0.35)',
      };
    case 'danger':
    case 'crit':
      return {
        bg: COLORS.redGlow,
        text: COLORS.redCrit,
        border: 'rgba(255, 42, 85, 0.35)',
      };
    default:
      return {
        bg: COLORS.cyanDim,
        text: COLORS.cyanGlow,
        border: 'rgba(0, 240, 255, 0.35)',
      };
  }
}

export function formatIDR(amount: number): string {
  try {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(amount || 0);
  } catch {
    return `Rp ${Math.round(amount || 0).toLocaleString()}`;
  }
}
