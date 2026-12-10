/**
 * Monthly Bill & Balance Calendar Grid builder (6 rows x 7 cols, Sunday-Saturday).
 */

import type {
  CalendarDayCell,
  DailyProjectionPoint,
  IsoDate,
  MonthlyCalendarGrid,
  SimulationResult,
} from '../types/domain';
import { formatIsoUtc, roundCents } from './dates';

const MONTH_FULL_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const GRID_CELL_COUNT = 42;

/**
 * Builds a 42-cell Sunday-Saturday calendar grid for `(year, month)` where
 * `month` is 0-indexed (`0 = Jan .. 11 = Dec`), attaching matching projection
 * points and computing monthly inflows, outflows, and crunch day totals.
 */
export function buildMonthlyCalendarGrid(
  simulation: SimulationResult,
  year: number,
  month: number,
): MonthlyCalendarGrid {
  // Normalize year/month cleanly even if caller passes e.g. month = 12 or -1
  const normalizedFirst = new Date(Date.UTC(year, month, 1));
  const normYear = normalizedFirst.getUTCFullYear();
  const normMonth = normalizedFirst.getUTCMonth();

  const pointByDate = new Map<IsoDate, DailyProjectionPoint>();
  for (const point of simulation.points) {
    pointByDate.set(point.date, point);
  }

  const firstWeekday = normalizedFirst.getUTCDay(); // 0 = Sunday .. 6 = Saturday
  const cells: CalendarDayCell[] = [];

  let monthInflows = 0;
  let monthOutflows = 0;
  let crunchDaysInMonth = 0;

  for (let i = 0; i < GRID_CELL_COUNT; i++) {
    const dt = new Date(Date.UTC(normYear, normMonth, 1 - firstWeekday + i));
    const date = formatIsoUtc(dt);
    const inMonth =
      dt.getUTCFullYear() === normYear && dt.getUTCMonth() === normMonth;
    const dayOfMonth = dt.getUTCDate();
    const point = pointByDate.get(date) ?? null;

    if (inMonth && point) {
      monthInflows += point.scenarioInflows;
      monthOutflows += point.scenarioOutflows;
      if (point.isCrunch) {
        crunchDaysInMonth++;
      }
    }

    cells.push({
      date,
      dayOfMonth,
      inMonth,
      point,
    });
  }

  return {
    year: normYear,
    month: normMonth,
    label: `${MONTH_FULL_NAMES[normMonth]} ${normYear}`,
    cells,
    monthInflows: roundCents(monthInflows),
    monthOutflows: roundCents(monthOutflows),
    crunchDaysInMonth,
  };
}
