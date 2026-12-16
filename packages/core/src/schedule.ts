/**
 * The weekly audit: by default Monday 09:00 local time, set by the
 * `audit_schedule` setting. A repo is due when its last audit is older than
 * the most recent slot, so a laptop that was asleep on Monday catches up the
 * next time Kodo runs, once.
 */
export interface AuditSchedule {
  /** 0 = Sunday ... 6 = Saturday, as Date.getDay(). */
  day: number;
  hour: number;
}

export const DEFAULT_AUDIT_SCHEDULE: AuditSchedule = { day: 1, hour: 9 };

/** The latest scheduled moment at or before now, in local time. */
export function lastSlot(now: Date, s: AuditSchedule): Date {
  const slot = new Date(now);
  slot.setHours(s.hour, 0, 0, 0);
  slot.setDate(slot.getDate() - ((now.getDay() - s.day + 7) % 7));
  if (slot > now) slot.setDate(slot.getDate() - 7);
  return slot;
}

export function auditDue(lastAuditAt: string | null, now: Date, s: AuditSchedule = DEFAULT_AUDIT_SCHEDULE): boolean {
  if (!lastAuditAt) return true;
  return new Date(lastAuditAt) < lastSlot(now, s);
}
