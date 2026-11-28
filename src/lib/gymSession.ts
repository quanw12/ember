import { todayStr, type EmberDB, type Session, type SetEntry, type SetInput } from '../db'

export function openGymSessions(source: EmberDB): Promise<Session[]> {
  return source.sessions.filter(session => session.endedAt == null).toArray()
    .then(sessions => sessions.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime()))
}

export interface GymSessionActions {
  openSessions: Session[] | undefined
  onStart: (slugs: string[], name: string) => void
  onResume: (id: number) => void
}

export function findOrStartGymSession(source: EmberDB, slugs: string[], name: string): Promise<number> {
  return source.transaction('rw', source.sessions, async () => {
    const [open] = await openGymSessions(source)
    if (open?.id != null) return open.id
    return source.sessions.add({ date: todayStr(), startedAt: new Date(), name, slugs })
  })
}

export function readSetValues(input: SetInput) {
  const kg = Number(input.kg)
  const reps = Number(input.reps)
  const rpe = input.rpe.trim() ? Number(input.rpe) : undefined
  if (!Number.isFinite(kg) || kg < 0 || !Number.isSafeInteger(reps) || reps < 1) return null
  if (rpe != null && (!Number.isInteger(rpe) || rpe < 1 || rpe > 10)) return null
  return { kg, reps, rpe, technique: input.technique || undefined }
}

export function saveGymSet(
  source: EmberDB,
  sessionId: number,
  exerciseSlug: string,
  idx: number,
  input: SetInput,
  done: boolean
): Promise<void> {
  return source.transaction('rw', source.sessions, source.sets, async () => {
    const session = await source.sessions.get(sessionId)
    if (!session || session.endedAt || !session.slugs?.includes(exerciseSlug)) {
      throw new Error('Không thể ghi hiệp vào buổi tập này. Buổi tập hoặc bài tập đã thay đổi.')
    }
    const existing = await source.sets.where('sessionId').equals(sessionId)
      .and(set => set.exerciseSlug === exerciseSlug && set.idx === idx).first()
    const values = readSetValues(input)
    const row: SetEntry = {
      kg: 0, reps: 0,
      ...existing, ...values, sessionId, exerciseSlug, idx, done, input,
      ts: (done && !existing?.done) ? new Date() : existing?.ts ?? new Date()
    }
    await source.sets.put(row)
  })
}

export function finishGymSession(source: EmberDB, id: number) {
  return source.transaction('rw', source.sessions, source.sets, async () => {
    const session = await source.sessions.get(id)
    if (!session) throw new Error('Không tìm thấy buổi tập.')
    const completed = await source.sets.where('sessionId').equals(id).and(set => set.done).toArray()
    if (completed.some(set => set.input && !readSetValues(set.input))) {
      throw new Error('Kiểm tra lại kg, số lần và RPE của các hiệp đã đánh dấu hoàn thành.')
    }
    const endedAt = session.endedAt ?? new Date()
    if (!session.endedAt) await source.sessions.update(id, { endedAt })
    return {
      volume: Math.round(completed.reduce((total, set) => total + set.kg * set.reps, 0)),
      setsDone: completed.length,
      exercises: session.slugs?.length ?? 0,
      durationMin: Math.max(1, Math.round((endedAt.getTime() - session.startedAt.getTime()) / 60000))
    }
  })
}
