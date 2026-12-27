import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db'
import { MUSCLES, EQUIPMENT } from '../../data/exercises.seed'
import { exNames } from '../../lib/gym'
import type { GymSessionActions } from '../../lib/gymSession'

const eqLabel = (id: string): string => EQUIPMENT.find(e => e.id === id)?.label ?? id
const PAGE_SIZE = 40

export default function Library({ onOpen, onStart, onResume, openSessions }: GymSessionActions & {
  onOpen: (slug: string) => void
}) {
  const [q, setQ] = useState('')
  const [muscle, setMuscle] = useState<string | null>(null)
  const [equip, setEquip] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const resultsHeading = useRef<HTMLHeadingElement>(null)
  const list = useLiveQuery(() => db.exercises.toArray())
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (list ?? [])
      .filter(e => (muscle ? e.muscle === muscle : true))
      .filter(e => (equip ? e.equipment === equip : true))
      .filter(e => (term ? e.name.toLowerCase().includes(term) || e.nameEn.toLowerCase().includes(term) || e.keywords.some(k => k.includes(term)) : true))
      .sort((a, b) => a.nameEn.localeCompare(b.nameEn, 'en'))
  }, [list, q, muscle, equip])

  const pageCount = Math.ceil(filtered.length / PAGE_SIZE)
  const visiblePage = Math.max(0, Math.min(page, pageCount - 1))
  const start = visiblePage * PAGE_SIZE
  const results = filtered.slice(start, start + PAGE_SIZE)
  const navigate = (next: number) => {
    setPage(next)
    resultsHeading.current?.focus()
  }

  return (
    <>
      <div className="page-heading">
        <div className="eyebrow">GYM</div>
        <h1 className="h">Thư viện bài tập.</h1>
        {openSessions?.map(session => (
          <div className="card row" key={session.id} style={{ marginTop: 12, borderColor: 'var(--red-deep)' }}>
            <div style={{ flex: 1 }}>
              <div className="card-title">Buổi tập đang dở</div>
              <div className="meta">{session.name} · {session.startedAt.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</div>
            </div>
            <button className="btn" style={{ width: 'auto', padding: '10px 16px' }} onClick={() => onResume(session.id!)}>Tiếp tục</button>
          </div>
        ))}
        {openSessions?.length === 0 && (
          <button className="btn" style={{ marginTop: 12 }} onClick={() => onStart([], 'Buổi tập tự do')}>BẮT ĐẦU BUỔI TẬP MỚI</button>
        )}
      </div>

      <div className="card library-filters">
        <div className="search-field"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" strokeLinecap="round" /></svg>
        <input type="search" placeholder="Tìm bài tập…" value={q} onChange={e => { setQ(e.target.value); setPage(0) }} aria-label="Tìm bài tập" /></div>
        <div className="filter-label">Nhóm cơ</div>
        <div className="seg filter-chips" role="group" aria-label="Lọc nhóm cơ">
          <button type="button" className={muscle === null ? 'on' : ''} aria-pressed={muscle === null} onClick={() => { setMuscle(null); setPage(0) }}>Tất cả</button>
          {MUSCLES.map(m => (
            <button key={m.id} type="button" className={muscle === m.id ? 'on' : ''} aria-pressed={muscle === m.id} onClick={() => { setMuscle(m.id); setPage(0) }}>{m.label}</button>
          ))}
        </div>
        <div className="filter-label">Dụng cụ</div>
        <div className="seg filter-chips" role="group" aria-label="Lọc dụng cụ">
          <button type="button" className={equip === null ? 'on' : ''} aria-pressed={equip === null} onClick={() => { setEquip(null); setPage(0) }}>Mọi dụng cụ</button>
          {EQUIPMENT.map(e => (
            <button key={e.id} type="button" className={equip === e.id ? 'on' : ''} aria-pressed={equip === e.id} onClick={() => { setEquip(e.id); setPage(0) }}>{e.label}</button>
          ))}
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <h2 ref={resultsHeading} tabIndex={-1} className="card-title" style={{ padding: '12px 16px', margin: 0 }}>
          <span role="status">{!list ? 'Đang tải thư viện…' : results.length > 0
            ? `Bài ${start + 1}–${start + results.length} / ${filtered.length}`
            : 'Không có bài nào khớp bộ lọc.'}</span>
        </h2>
        {results.map(ex => {
          const names = exNames(ex)
          return (
            <button key={ex.slug} type="button" className="kv exercise-row"
              onClick={() => onOpen(ex.slug)}>
              <div className="exercise-copy"><b>{names.en}{ex.custom ? ' · của bạn' : ''}</b>
                <span>{names.vi !== names.en ? `${names.vi} · ` : ''}{MUSCLES.find(m => m.id === ex.muscle)?.label ?? ex.muscle} · {eqLabel(ex.equipment)}</span></div>
              <span className="exercise-arrow" aria-hidden="true">›</span>
            </button>
          )
        })}
        {pageCount > 1 && (
          <nav className="row library-pagination" aria-label="Phân trang bài tập" style={{ padding: 12, justifyContent: 'space-between' }}>
            <button type="button" className="chip" disabled={visiblePage === 0} onClick={() => navigate(visiblePage - 1)}>Trang trước</button>
            <span className="meta">Trang {visiblePage + 1}/{pageCount}</span>
            <button type="button" className="chip" disabled={visiblePage === pageCount - 1} onClick={() => navigate(visiblePage + 1)}>Trang sau</button>
          </nav>
        )}
      </div>
    </>
  )
}
