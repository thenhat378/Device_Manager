import { IncidentReport } from '../types';

export interface AcceptanceInfo {
  timestamp?: string;
  source: 'accepted' | 'assigned' | 'reported';
}

export function formatDateTimeVN(iso?: string, withSeconds = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {})
  });
}

export function getIncidentAcceptanceInfo(inc: IncidentReport): AcceptanceInfo {
  if (inc.acceptedAt) {
    const t = new Date(inc.acceptedAt).getTime();
    if (!Number.isNaN(t)) {
      const assignedEvt = Array.isArray(inc.repairHistory)
        ? inc.repairHistory.find((e) => e.action === 'assigned' && e.timestamp === inc.acceptedAt)
        : undefined;
      return {
        timestamp: inc.acceptedAt,
        source: assignedEvt ? 'assigned' : 'accepted'
      };
    }
  }

  if (Array.isArray(inc.repairHistory) && inc.repairHistory.length > 0) {
    const sorted = [...inc.repairHistory].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    const acceptEvt = sorted.find(
      (e) =>
        (e.action === 'accepted' || e.action === 'assigned') &&
        Boolean(e.timestamp) &&
        !Number.isNaN(new Date(e.timestamp).getTime())
    );
    if (acceptEvt) {
      return {
        timestamp: acceptEvt.timestamp,
        source: acceptEvt.action === 'assigned' ? 'assigned' : 'accepted'
      };
    }
  }

  return {
    timestamp: inc.reportedAt,
    source: 'reported'
  };
}

export function getDurationMs(startIso?: string, endIso?: string): number | null {
  if (!startIso || !endIso) return null;
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return end - start;
}

export function formatDurationFromMs(diffMs: number | null | undefined): string {
  if (diffMs === null || diffMs === undefined || !Number.isFinite(diffMs) || diffMs < 0) {
    return '—';
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds} giây`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  const remSeconds = totalSeconds % 60;
  if (totalMinutes < 5 && remSeconds > 0) {
    return `${totalMinutes} phút ${remSeconds} giây`;
  }
  if (totalMinutes < 60) {
    return `${Math.round(diffMs / 60000)} phút`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return remMinutes > 0 ? `${totalHours} giờ ${remMinutes} phút` : `${totalHours} giờ`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (remHours > 0 && remMinutes > 0) {
    return `${days} ngày ${remHours} giờ ${remMinutes} phút`;
  }
  if (remHours > 0) {
    return `${days} ngày ${remHours} giờ`;
  }
  return `${days} ngày`;
}

export function formatDurationDetailed(startIso?: string, endIso?: string): string {
  return formatDurationFromMs(getDurationMs(startIso, endIso));
}
