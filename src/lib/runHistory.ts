import type { IndexableType } from 'dexie'
import { RUN_SUMMARY_INDEX, type EmberDB, type Run } from '../db'

type SummaryKey = [date: string, startedAt: Date, distanceKm: number, durationSec: number]
type RunSummary = Pick<Run, 'date' | 'startedAt' | 'distanceKm' | 'durationSec'> & { id: number }

export async function runDates(source: EmberDB): Promise<string[]> {
  // WebKit can reject a "nextunique" cursor even on a valid date index.
  const dates = await source.runs.orderBy('date').keys() as string[]
  return [...new Set(dates)]
}

export async function runWeek(source: EmberDB, from: string, through: string) {
  // Extending the ISO date string puts the exclusive end after all keys for that date.
  const keys: IndexableType[] = await source.runs.where(RUN_SUMMARY_INDEX)
    .between([from], [through + '\u0000'], true, false).keys()
  return { count: keys.length, distanceKm: keys.reduce<number>((total, key) => total + (key as SummaryKey)[2], 0) }
}

export async function runHistory(source: EmberDB): Promise<RunSummary[]> {
  const rows: RunSummary[] = []
  await source.runs.orderBy(RUN_SUMMARY_INDEX).eachKey((key, cursor) => {
    const [date, startedAt, distanceKm, durationSec] = key as SummaryKey
    rows.push({ id: cursor.primaryKey, date, startedAt, distanceKm, durationSec })
  })
  // Keep ordering by actual start time even if saved local dates span different time zones.
  return rows.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime() || a.id - b.id)
}
