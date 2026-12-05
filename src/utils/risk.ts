import type { CrisisCategory, SeverityLabel } from '../types';

export function getSeverityStyle(score: number): {
  label: SeverityLabel;
  hex: string;
  textClass: string;
  barClass: string;
  mapFillDark: string;
  mapFillLight: string;
} {
  if (score >= 80) {
    return {
      label: 'Critical',
      hex: '#DC2626',
      textClass: 'text-red-600 dark:text-red-400',
      barClass: 'bg-red-600 dark:bg-red-500',
      mapFillDark: 'rgba(220, 38, 38, 0.42)',
      mapFillLight: 'rgba(220, 38, 38, 0.34)',
    };
  }
  if (score >= 60) {
    return {
      label: 'Severe',
      hex: '#D97706',
      textClass: 'text-amber-600 dark:text-amber-400',
      barClass: 'bg-amber-600 dark:bg-amber-500',
      mapFillDark: 'rgba(217, 119, 6, 0.38)',
      mapFillLight: 'rgba(217, 119, 6, 0.30)',
    };
  }
  if (score >= 40) {
    return {
      label: 'Elevated',
      hex: '#2563EB',
      textClass: 'text-blue-600 dark:text-blue-400',
      barClass: 'bg-blue-600 dark:bg-blue-500',
      mapFillDark: 'rgba(37, 99, 235, 0.36)',
      mapFillLight: 'rgba(37, 99, 235, 0.26)',
    };
  }
  return {
    label: 'Guarded',
    hex: '#16A34A',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    barClass: 'bg-emerald-600 dark:bg-emerald-500',
    mapFillDark: 'rgba(22, 163, 74, 0.32)',
    mapFillLight: 'rgba(22, 163, 74, 0.24)',
  };
}

export function formatCategoryLabel(category: CrisisCategory): string {
  switch (category) {
    case 'conflict':
      return 'Armed Conflict';
    case 'disaster':
      return 'Natural Disaster';
    case 'cyber':
      return 'Cyber & Hacks';
    case 'existential':
      return 'Existential & Systemic';
  }
}

export function formatRelativeTime(isoString: string): string {
  const ts = Date.parse(isoString);
  if (Number.isNaN(ts)) return 'Just now';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.round(diffHr / 24);
  return `${diffDays}d ago`;
}

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
