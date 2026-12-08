/**
 * RFC-5545 `.ics` Calendar Export generator for upcoming bills & cash-crunch alerts.
 */

import type {
  CalendarIcsOptions,
  IsoDate,
  SimulationResult,
} from '../types/domain';
import { addDays } from './dates';

const CRLF = '\r\n';

function toIcsDate(iso: IsoDate): string {
  return iso.replace(/-/g, '');
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatMoney(amount: number): string {
  const abs = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-$${abs}` : `$${abs}`;
}

function sanitizeUidPart(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, '-');
}

/**
 * Generates a standards-compliant RFC-5545 `VCALENDAR` (`.ics`) string with CRLF line endings
 * containing all-day `VEVENT` entries for upcoming outflows/bills (with `-P2D` `VALARM` reminders)
 * and distinct alert `VEVENT` entries on each cash-crunch or overdraft onset day.
 */
export function generateCalendarIcs(
  simulation: SimulationResult,
  options: CalendarIcsOptions = {},
): string {
  const includeBills = options.includeBills ?? true;
  const includeCrunchAlerts = options.includeCrunchAlerts ?? true;
  const calendarName = options.calendarName ?? 'TideLine Cash-Flow Forecast';
  const maxDays = Math.max(0, Math.round(options.maxDays ?? simulation.summary.horizonDays));

  const dtStamp = `${toIcsDate(simulation.summary.startDate)}T000000Z`;
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TideLine//Cash-Flow Simulator//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  const filteredPoints = simulation.points.filter((p) => p.dayIndex <= maxDays);

  // 1. Bill / Outflow VEVENTs with -P2D VALARM reminders
  if (includeBills) {
    for (const point of filteredPoints) {
      for (const evt of point.events) {
        if (evt.amount >= 0) continue;

        const dtStart = toIcsDate(point.date);
        const dtEnd = toIcsDate(addDays(point.date, 1));
        const amtText = formatMoney(Math.abs(evt.amount));
        const summary = `${evt.title} (${amtText})`;
        const descriptionLines = [
          `Scheduled outflow: ${evt.title} (${amtText})`,
          evt.category ? `Category: ${evt.category}` : null,
          `Projected end-of-day balance: ${formatMoney(point.scenarioBalance)}`,
          evt.isWhatIf ? 'Source: TideLine What-If Scenario' : 'Source: TideLine Recurring Bill',
        ].filter((l): l is string => l !== null);

        lines.push(
          'BEGIN:VEVENT',
          `UID:tideline-bill-${sanitizeUidPart(evt.id)}@tideline.local`,
          `DTSTAMP:${dtStamp}`,
          `DTSTART;VALUE=DATE:${dtStart}`,
          `DTEND;VALUE=DATE:${dtEnd}`,
          `SUMMARY:${escapeIcsText(summary)}`,
          `DESCRIPTION:${escapeIcsText(descriptionLines.join('\n'))}`,
          'TRANSP:TRANSPARENT',
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          'TRIGGER:-P2D',
          `DESCRIPTION:${escapeIcsText(`Upcoming bill in 2 days: ${summary}`)}`,
          'END:VALARM',
          'END:VEVENT',
        );
      }
    }
  }

  // 2. Cash-Crunch & Overdraft onset alert VEVENTs
  if (includeCrunchAlerts) {
    const bufferText = formatMoney(simulation.summary.safetyBuffer);
    let inCrunchStreak = false;
    let inOverdraftStreak = false;

    for (let i = 0; i < filteredPoints.length; i++) {
      const point = filteredPoints[i];

      if (!point.isCrunch) {
        inCrunchStreak = false;
      }
      if (!point.isOverdraft) {
        inOverdraftStreak = false;
      }

      if (point.isOverdraft && !inOverdraftStreak) {
        // Compute trough balance over contiguous overdraft streak
        let trough = point.scenarioBalance;
        let streakDays = 1;
        for (let j = i + 1; j < filteredPoints.length && filteredPoints[j].isOverdraft; j++) {
          streakDays++;
          if (filteredPoints[j].scenarioBalance < trough) {
            trough = filteredPoints[j].scenarioBalance;
          }
        }

        const dtStart = toIcsDate(point.date);
        const dtEnd = toIcsDate(addDays(point.date, 1));
        const summary = `⚠️ TideLine Overdraft Alert — Projected low ${formatMoney(trough)}`;
        const description = [
          `Your simulated checking balance drops below $0.00 starting ${point.date}.`,
          `Projected low during window: ${formatMoney(trough)} (${streakDays} day${streakDays === 1 ? '' : 's'} below $0).`,
          `Safety buffer target: ${bufferText}.`,
        ].join('\n');

        lines.push(
          'BEGIN:VEVENT',
          `UID:tideline-overdraft-${dtStart}@tideline.local`,
          `DTSTAMP:${dtStamp}`,
          `DTSTART;VALUE=DATE:${dtStart}`,
          `DTEND;VALUE=DATE:${dtEnd}`,
          `SUMMARY:${escapeIcsText(summary)}`,
          `DESCRIPTION:${escapeIcsText(description)}`,
          'TRANSP:TRANSPARENT',
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          'TRIGGER:-P3D',
          `DESCRIPTION:${escapeIcsText(summary)}`,
          'END:VALARM',
          'END:VEVENT',
        );

        inOverdraftStreak = true;
        inCrunchStreak = true;
      } else if (point.isCrunch && !inCrunchStreak) {
        // Compute trough balance over contiguous crunch streak
        let trough = point.scenarioBalance;
        let streakDays = 1;
        for (let j = i + 1; j < filteredPoints.length && filteredPoints[j].isCrunch; j++) {
          streakDays++;
          if (filteredPoints[j].scenarioBalance < trough) {
            trough = filteredPoints[j].scenarioBalance;
          }
        }

        const dtStart = toIcsDate(point.date);
        const dtEnd = toIcsDate(addDays(point.date, 1));
        const summary = `⚠️ TideLine Cash Crunch — Projected low ${formatMoney(trough)}`;
        const description = [
          `Your simulated balance dips below your ${bufferText} safety buffer starting ${point.date}.`,
          `Projected low during window: ${formatMoney(trough)} (${streakDays} day${streakDays === 1 ? '' : 's'} below buffer).`,
        ].join('\n');

        lines.push(
          'BEGIN:VEVENT',
          `UID:tideline-crunch-${dtStart}@tideline.local`,
          `DTSTAMP:${dtStamp}`,
          `DTSTART;VALUE=DATE:${dtStart}`,
          `DTEND;VALUE=DATE:${dtEnd}`,
          `SUMMARY:${escapeIcsText(summary)}`,
          `DESCRIPTION:${escapeIcsText(description)}`,
          'TRANSP:TRANSPARENT',
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          'TRIGGER:-P3D',
          `DESCRIPTION:${escapeIcsText(summary)}`,
          'END:VALARM',
          'END:VEVENT',
        );

        inCrunchStreak = true;
      }
    }
  }

  lines.push('END:VCALENDAR');
  return `${lines.join(CRLF)}${CRLF}`;
}
