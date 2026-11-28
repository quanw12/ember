import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDatabase, type EmberDB, type Session, type SetEntry, type SetInput } from '../../db'
import ExercisePicker from './ExercisePicker'
import { REST_BY_MUSCLE } from '../../data/exercises.seed'
import { finishGymSession, readSetValues, saveGymSet } from '../../lib/gymSession'

type Technique = NonNullable<SetEntry['technique']>

type PriorSet = Pick<SetEntry, 'kg' | 'reps' | 'rpe'>
type Row = { idx: number; input: SetInput; done: boolean; prev?: PriorSet }
type Rows = Record<string, Row[]>
type PendingRow = { slug: string; idx: number; row: Row }

const TECHNIQUES: { id: Technique; label: string }[] = [
  { id: 'warmup', label: 'Khởi động' },
  { id: 'drop', label: 'Drop set' },
  { id: 'superset', label: 'Superset' },
  { id: 'restpause', label: 'Rest-pause' },
  { id: 'amrap', label: 'AMRAP' }
]

async function prevSetsFor(source: EmberDB, slug: string, currentSessionId: number): Promise<PriorSet[]> {
  const all = await source.sets.where('exerciseSlug').equals(slug).toArray()
  const done = all.filter(s => s.done && s.sessionId !== currentSessionId)
  if (done.length === 0) return []
  const sessionIds = [...new Set(done.map(s => s.sessionId))]
  const sessions = (await source.sessions.bulkGet(sessionIds)).filter((s): s is Session => s?.endedAt != null)
  sessions.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
  const latest = sessions[0]
  if (!latest) return []
  return done.filter(s => s.sessionId === latest.id).sort((a, b) => a.idx - b.idx)
}

function priorSet(prior: PriorSet[], idx: number): PriorSet | undefined {
  return prior[idx] ?? prior[prior.length - 1]
}

function makeRow(idx: number, prev?: PriorSet, saved?: SetEntry): Row {
  const values = saved ?? prev
  return {
    idx,
    input: saved?.input ?? {
      kg: values ? String(values.kg) : '',
      reps: values ? String(values.reps) : '',
      rpe: saved?.rpe == null ? '' : String(saved.rpe),
      technique: saved?.technique ?? ''
    },
    done: saved?.done ?? false,
    prev
  }
}

function fmtDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60
  const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`
}

export default function SessionRunner({ id, onDone }: { id: number; onDone: () => void }) {
  const [source] = useState(getDatabase)
  const [slugs, setSlugs] = useState<string[]>([])
  const [rows, setRows] = useState<Rows>({})
  const rowsRef = useRef<Rows>({})
  const pending = useRef(new Map<string, PendingRow>())
  const actionInProgress = useRef(false)
  const [prevBySlug, setPrevBySlug] = useState<Record<string, PriorSet[]>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [picker, setPicker] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [restLeft, setRestLeft] = useState<number | null>(null)
  const [restSec, setRestSec] = useState(90)
  const [restTuned, setRestTuned] = useState(false)
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof finishGymSession>> | null>(null)

  const session = useLiveQuery(async () => (await source.sessions.get(id)) ?? null, [source, id])
  const exercises = useLiveQuery(() => source.exercises.toArray(), [source])
  const nameOf = useMemo(() => {
    const m = new Map((exercises ?? []).map(e => [e.slug, e]))
    return (slug: string) => {
      const e = m.get(slug)
      return e ? (e.nameEn || e.name) : slug
    }
  }, [exercises])

  useEffect(() => {
    if (summary || session?.endedAt) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [summary, session?.endedAt])

  useEffect(() => {
    if (restLeft == null || restLeft <= 0) return
    const t = setInterval(() => setRestLeft(v => (v != null && v > 0 ? v - 1 : null)), 1000)
    return () => clearInterval(t)
  }, [restLeft != null && restLeft > 0])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const s = await source.sessions.get(id)
      const order = s?.slugs ?? []
      const [existing, prior] = await Promise.all([
        source.sets.where('sessionId').equals(id).toArray(),
        Promise.all(order.map(slug => prevSetsFor(source, slug, id)))
      ])
      if (cancelled) return
      const prevs = Object.fromEntries(order.map((slug, index) => [slug, prior[index]]))
      const filled: Rows = {}
      for (const slug of order) {
        const saved = existing.filter(set => set.exerciseSlug === slug).sort((a, b) => a.idx - b.idx)
        filled[slug] = saved.length > 0
          ? saved.map(set => makeRow(set.idx, priorSet(prevs[slug], set.idx), set))
          : [makeRow(0, priorSet(prevs[slug], 0))]
      }
      rowsRef.current = filled
      setRows(filled)
      setSlugs(order)
      setPrevBySlug(prevs)
      setLoaded(true)
    }
    void load().catch(() => { if (!cancelled) setError('Chưa đọc được buổi tập. Hãy quay lại và thử mở lại.') })
    return () => { cancelled = true }
  }, [source, id])

  const writeRow = async (key: string, edit: PendingRow) => {
    await saveGymSet(source, id, edit.slug, edit.idx, edit.row.input, edit.row.done)
    if (pending.current.get(key) === edit) pending.current.delete(key)
  }

  const flushRows = () => Promise.all([...pending.current].map(([key, edit]) => writeRow(key, edit)))

  const runAction = async (action: () => Promise<void>) => {
    if (actionInProgress.current) return
    actionInProgress.current = true
    setBusy(true)
    setError('')
    try {
      await flushRows()
      await action()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Chưa lưu được buổi tập. Hãy thử lại.')
    } finally {
      actionInProgress.current = false
      setBusy(false)
    }
  }

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (pending.current.size === 0) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  const replaceExerciseRows = (slug: string, next: Row[]) => {
    rowsRef.current = { ...rowsRef.current, [slug]: next }
    setRows(rowsRef.current)
  }

  const persistChange = (slug: string, position: number, row: Row) => {
    if (actionInProgress.current) return
    const next = [...rowsRef.current[slug]]
    next[position] = row
    replaceExerciseRows(slug, next)
    const key = JSON.stringify([slug, row.idx])
    const edit = { slug, idx: row.idx, row }
    pending.current.set(key, edit)
    setError('')
    void writeRow(key, edit).catch(() => {
      if (pending.current.get(key) === edit) setError('Chưa lưu được hiệp. Thử lại bằng nút Lưu thay đổi.')
    })
  }

  const addExercise = (slug: string) => runAction(async () => {
    const prev = await prevSetsFor(source, slug, id)
    const order = await source.transaction('rw', source.sessions, async () => {
      const current = await source.sessions.get(id)
      if (!current || current.endedAt) throw new Error('Buổi tập đã kết thúc.')
      const order = [...new Set([...(current.slugs ?? []), slug])]
      await source.sessions.update(id, { slugs: order })
      return order
    })
    if (!rowsRef.current[slug]) replaceExerciseRows(slug, [makeRow(0, priorSet(prev, 0))])
    setSlugs(order.filter(item => rowsRef.current[item]))
    setPrevBySlug(previous => ({ ...previous, [slug]: prev }))
    setPicker(false)
  })

  const addSet = (slug: string) => {
    const exerciseRows = rowsRef.current[slug]
    const idx = (exerciseRows.at(-1)?.idx ?? -1) + 1
    persistChange(slug, exerciseRows.length, makeRow(idx, priorSet(prevBySlug[slug] ?? [], idx)))
  }

  const editInput = (slug: string, idx: number, patch: Partial<SetInput>) => {
    const row = rowsRef.current[slug][idx]
    persistChange(slug, idx, { ...row, input: { ...row.input, ...patch } })
  }

  const tick = (slug: string, idx: number) => {
    if (actionInProgress.current) return
    const row = rowsRef.current[slug]?.[idx]
    if (!row) return
    if (!row.done && !readSetValues(row.input)) {
      setError('Nhập số lần nguyên dương, kg từ 0 trở lên và RPE từ 1 đến 10 nếu có.')
      return
    }
    persistChange(slug, idx, { ...row, done: !row.done })
    if (!row.done) setRestLeft(restTuned ? restSec : restFor(slug))
  }

  const removeExercise = (slug: string) => runAction(async () => {
    await source.transaction('rw', source.sessions, source.sets, async () => {
      const current = await source.sessions.get(id)
      if (!current || current.endedAt) throw new Error('Buổi tập đã kết thúc.')
      await source.sets.where('sessionId').equals(id).and(set => set.exerciseSlug === slug).delete()
      await source.sessions.update(id, { slugs: (current.slugs ?? []).filter(item => item !== slug) })
    })
    const next = { ...rowsRef.current }
    delete next[slug]
    rowsRef.current = next
    setRows(next)
    setSlugs(previous => previous.filter(item => item !== slug))
  })

  const restFor = (slug: string): number => {
    const ex = exercises?.find(e => e.slug === slug)
    return REST_BY_MUSCLE[ex?.muscle ?? 'other'] ?? 90
  }

  const finish = () => {
    if (actionInProgress.current) return
    if (!window.confirm('Kết thúc buổi tập?')) return
    return runAction(async () => {
      const result = await finishGymSession(source, id)
      setRestLeft(null)
      setSummary(result)
    })
  }

  if (session === null || (!loaded && error)) {
    return <div className="card"><p role="alert">{error || 'Không tìm thấy buổi tập.'}</p><button className="btn" onClick={onDone}>Quay lại</button></div>
  }
  if (!loaded || !session) return <p role="status">Đang mở buổi tập…</p>

  if (summary) {
    return (
      <>
        <div style={{ paddingTop: 28, textAlign: 'center' }}>
          <div className="eyebrow">HOÀN THÀNH</div>
          <h1 className="h">Lửa hôm nay đã thổi rồi.</h1>
        </div>
        <div className="card">
          <div className="kv"><b>Thời lượng</b><span className="ringnum">~{summary.durationMin} phút</span></div>
          <div className="kv"><b>Bài tập</b><span className="ringnum">{summary.exercises}</span></div>
          <div className="kv"><b>Set hoàn thành</b><span className="ringnum">{summary.setsDone}</span></div>
          <div className="kv"><b>Tổng volume</b><span className="ringnum">{summary.volume} kg×lần</span></div>
        </div>
        <button className="btn" style={{ marginTop: 14 }} onClick={onDone}>Xong</button>
      </>
    )
  }

  if (session.endedAt && !busy) {
    return <div className="card"><p>Buổi tập đã kết thúc.</p><button className="btn" onClick={onDone}>Quay lại</button></div>
  }

  const started = session.startedAt.getTime()

  return (
    <>
      <div style={{ paddingTop: 18 }}>
        <button type="button" disabled={busy} onClick={() => runAction(async () => onDone())} style={{ background: 'none', border: 'none', color: 'var(--text-2)', cursor: 'pointer', fontSize: 13, padding: 0 }}>← Thoát (buổi vẫn được lưu)</button>
        <h1 className="h">{session.name}</h1>
        <div className="meta ringnum">{session.date} · đã tập {fmtDuration(now - started)}</div>
        {error && <p className="note" role="alert">{error}</p>}
        {error && pending.current.size > 0 && <button className="btn ghost" disabled={busy} onClick={() => runAction(async () => {})}>Lưu thay đổi</button>}
      </div>

      {slugs.map(slug => (
        <div className="card" key={slug} style={{ padding: 14 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="card-title" style={{ flex: 1 }}>{nameOf(slug)}</div>
            <button type="button" disabled={busy} onClick={() => removeExercise(slug)} style={{ background: 'none', border: 'none', color: 'var(--text-3)', cursor: 'pointer', fontSize: 16 }} aria-label={`Bỏ ${nameOf(slug)}`}>×</button>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8, fontSize: 13 }}>
            <thead>
              <tr style={{ color: 'var(--text-3)', fontSize: 11, letterSpacing: '.1em' }}>
                <th style={{ textAlign: 'left', padding: '4px 0', fontWeight: 600 }}>HIỆP</th>
                <th style={{ textAlign: 'left', padding: '4px 0', fontWeight: 600 }}>TRƯỚC</th>
                <th style={{ textAlign: 'left', padding: '4px 0', fontWeight: 600 }}>KG</th>
                <th style={{ textAlign: 'left', padding: '4px 0', fontWeight: 600 }}>LẶP</th>
                <th style={{ width: 40 }}></th>
              </tr>
            </thead>
            <tbody>
              {(rows[slug] ?? []).map((row, idx) => (
                <Fragment key={idx}>
                <tr style={{ borderTop: '1px solid var(--line)' }}>
                  <td style={{ padding: '8px 0', color: row.done ? 'var(--ok)' : 'var(--text-2)', fontWeight: 600 }}>{idx + 1}</td>
                  <td style={{ padding: '8px 0', color: 'var(--text-3)', fontSize: 12 }}>
                    {row.prev && `${row.prev.kg}×${row.prev.reps}${row.prev.rpe == null ? '' : ` @${row.prev.rpe}`}`}
                  </td>
                  <td style={{ padding: '4px 6px 4px 0' }}>
                    <input type="number" inputMode="decimal" step="0.25" placeholder="kg" disabled={busy} value={row.input.kg}
                      onChange={e => editInput(slug, idx, { kg: e.target.value })}
                      style={{ width: 72, padding: '8px 8px', fontSize: 14 }} aria-label={`Hiệp ${idx + 1} kg`} />
                  </td>
                  <td style={{ padding: '4px 0' }}>
                    <input type="number" inputMode="numeric" step="1" placeholder="reps" disabled={busy} value={row.input.reps}
                      onChange={e => editInput(slug, idx, { reps: e.target.value })}
                      style={{ width: 60, padding: '8px 8px', fontSize: 14 }} aria-label={`Hiệp ${idx + 1} lần`} />
                  </td>
                  <td>
                    <button type="button" disabled={busy} onClick={() => tick(slug, idx)} aria-pressed={row.done} aria-label={`Hoàn thành hiệp ${idx + 1}`}
                      style={{ width: 34, height: 34, borderRadius: '50%', border: row.done ? 'none' : '1px solid var(--line-2)', background: row.done ? 'var(--ok)' : 'transparent', color: row.done ? '#06281A' : 'var(--text-3)', cursor: 'pointer', fontSize: 15, fontWeight: 700 }}>
                      ✓
                    </button>
                  </td>
                </tr>
                <tr>
                  <td colSpan={5}>
                    <div className="set-meta">
                      <label>
                        RPE
                        <input type="number" inputMode="numeric" min={1} max={10} step={1} placeholder="1–10" disabled={busy} value={row.input.rpe}
                          aria-label={`Hiệp ${idx + 1} RPE`}
                          onChange={e => editInput(slug, idx, { rpe: e.target.value })} />
                      </label>
                      <label>
                        Kỹ thuật
                        <select aria-label={`Hiệp ${idx + 1} kỹ thuật`} disabled={busy} value={row.input.technique}
                          onChange={e => editInput(slug, idx, { technique: e.target.value as Technique | '' })}>
                          <option value="">Không gắn</option>
                          {TECHNIQUES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                        </select>
                      </label>
                    </div>
                  </td>
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
          <button className="btn ghost" disabled={busy} style={{ marginTop: 8, padding: 10, fontSize: 12 }} onClick={() => addSet(slug)}>+ Thêm hiệp</button>
        </div>
      ))}

      {slugs.length === 0 && (
        <div className="card">
          <h2 className="h" style={{ marginTop: 0 }}>Buổi đã bắt đầu.</h2>
          <div className="meta">Kết thúc khi xong. Thêm bài chỉ khi bạn muốn ghi set — không cần gắn bài vào kế hoạch trước.</div>
        </div>
      )}

      <button className="btn ghost" disabled={busy} style={{ marginTop: 14 }} onClick={() => setPicker(true)}>+ Thêm bài tập</button>
      <button className="btn" disabled={busy} style={{ marginTop: 10 }} onClick={finish}>KẾT THÚC BUỔI</button>

      {picker && (
        <ExercisePicker exercises={exercises ?? []} picked={slugs} onPick={addExercise} onClose={() => setPicker(false)} />
      )}

      {restLeft != null && restLeft > 0 && (
        <div className="restbar" role="timer" aria-live="polite">
          <div className="inner">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="time">{fmtDuration(restLeft * 1000)}</span>
              <div className="btns">
                {[60, 90, 120].map(sec => (
                  <button key={sec} type="button" className={`chip ${restSec === sec ? 'on' : ''}`} onClick={() => { setRestSec(sec); setRestLeft(sec); setRestTuned(true) }}>{sec}s</button>
                ))}
                <button type="button" className="chip" onClick={() => setRestLeft(v => (v ?? 0) + 15)}>+15s</button>
                <button type="button" className="chip" onClick={() => setRestLeft(null)}>Bỏ qua</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

