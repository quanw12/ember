import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { fmtPace, fmtClock } from '../lib/geo'
import { weekStart } from '../lib/gym'
import { C25K, C25K_TOTAL } from '../data/c25k'
import RunTracker from './run/RunTracker'
import RunDetail from './run/RunDetail'
import { isRunDraft, RUN_DRAFT_KEY, type RunDraft } from '../lib/runDraft'
import { RouteIcon } from '../components/icons'
import { runHistory } from '../lib/runHistory'

type RunView = { kind: 'home' } | { kind: 'track'; draft?: RunDraft } | { kind: 'detail'; id: number }

export default function Run({ onTrackingChange }: { onTrackingChange: (active: boolean) => void }) {
  const [view, setView] = useState<RunView>({ kind: 'home' })
  const isHome = view.kind === 'home'
  const draftRow = useLiveQuery(async () => isHome ? (await db.settings.get(RUN_DRAFT_KEY)) ?? null : null, [isHome])
  const draft = isRunDraft(draftRow?.value) ? draftRow.value : undefined
  useEffect(() => {
    onTrackingChange(view.kind === 'track')
    return () => onTrackingChange(false)
  }, [view.kind, onTrackingChange])
  const runs = useLiveQuery(() => isHome ? runHistory(db) : [], [isHome])
  const c25kRow = useLiveQuery(() => db.settings.get('c25kDone'))
  const c25kDone = (c25kRow?.value as number | undefined) ?? 0

  const completeDay = async () => {
    await db.settings.put({ key: 'c25kDone', value: Math.min(C25K_TOTAL, c25kDone + 1) })
  }
  const resetPlan = async () => {
    if (!window.confirm('Đặt lại kế hoạch C25K về ngày đầu?')) return
    await db.settings.put({ key: 'c25kDone', value: 0 })
  }

  if (view.kind === 'track') {
    return <RunTracker initialDraft={view.draft} onSaved={() => setView({ kind: 'home' })} />
  }
  if (view.kind === 'detail') {
    return <RunDetail id={view.id} onBack={() => setView({ kind: 'home' })} />
  }

  const list = runs ?? []
  const ws = weekStart(new Date())
  const thisWeek = list.filter(r => r.startedAt >= ws)
  const weekKm = thisWeek.reduce((a, r) => a + r.distanceKm, 0)
  const last7 = list.filter(r => r.startedAt.getTime() >= Date.now() - 7 * 86400_000)
  const km7 = last7.reduce((a, r) => a + r.distanceKm, 0)

  return (
    <>
      <div className="card run-hero">
        <svg className="run-hero-art" viewBox="0 0 240 160" aria-hidden="true">
          <path d="M-10 130C35 130 25 22 80 28S120 136 165 94 190 16 250 38" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="5 7" />
          <path d="M-10 142C40 142 33 35 81 41S122 150 170 107 197 27 250 52" fill="none" stroke="currentColor" strokeWidth="22" opacity=".16" />
          <circle cx="81" cy="41" r="6" fill="currentColor" /><circle cx="170" cy="107" r="6" fill="currentColor" />
        </svg>
        <div className="eyebrow">CHẠY BỘ · GPS</div>
        <h1 className="h">Lửa chạy<br />chờ sẵn.</h1>
        <p className="meta">Mỗi bước chân, một nhịp tiến.</p>
        {draft ? <div className="card">
          <div className="eyebrow">BUỔI CHẠY CHƯA LƯU</div>
          <h2 className="h">Hành trình của bạn vẫn còn.</h2>
          <p className="meta">{draft.distanceKm.toFixed(2)} km · {fmtClock(draft.elapsedSec)}. Khôi phục ở trạng thái tạm dừng; thời gian đóng app không được cộng.</p>
          <button className="btn" style={{ marginTop: 12 }} onClick={() => setView({ kind: 'track', draft })}>Khôi phục buổi chạy</button>
          <button className="btn ghost" onClick={async () => { if (window.confirm('Bỏ bản nháp buổi chạy này?')) await db.settings.delete(RUN_DRAFT_KEY) }}>Bỏ bản nháp</button>
        </div> : <button className="btn" style={{ marginTop: 12 }} disabled={draftRow === undefined} onClick={() => setView({ kind: 'track' })}><span className="button-content"><RouteIcon /> BẮT ĐẦU CHẠY</span></button>}
      </div>

      {c25kDone < C25K_TOTAL ? (() => {
        const week = C25K[Math.floor(c25kDone / 3)]
        const dayIdx = c25kDone % 3
        return (
          <div className="card c25k-card">
            <div className="eyebrow">KẾ HOẠCH NHS C25K · {week.label.toUpperCase()} · BUỔI {dayIdx + 1}/3</div>
            <h2 className="h" style={{ marginTop: 4 }}>Bài hôm nay</h2>
            <div style={{ fontSize: 14, lineHeight: 1.6, marginTop: 4 }}>{week.days[dayIdx]}</div>
            <div className="plan-progress">
              <div className="row"><span className="meta">Ngày {c25kDone + 1}/{C25K_TOTAL} · mỗi tuần 3 buổi xen ngày nghỉ</span><b>{Math.round(c25kDone / C25K_TOTAL * 100)}%</b></div>
              <div className="progress-track" role="progressbar" aria-label="Tiến độ kế hoạch C25K" aria-valuemin={0} aria-valuemax={C25K_TOTAL} aria-valuenow={c25kDone}><span style={{ width: `${c25kDone / C25K_TOTAL * 100}%` }} /></div>
            </div>
            <button className="btn" style={{ marginTop: 12 }} onClick={completeDay}>HOÀN THÀNH NGÀY NÀY</button>
            <button className="btn ghost" onClick={resetPlan}>Đặt lại kế hoạch</button>
          </div>
        )
      })() : (
        <div className="card">
          <div className="eyebrow">KẾ HOẠCH NHS C25K</div>
          <h2 className="h" style={{ marginTop: 4 }}>Hoàn thành toàn bộ 9 tuần!</h2>
          <div className="meta">5K đã thuộc về bạn. Giữ 3 buổi/tuần hoặc chuyển sang kế hoạch 10K.</div>
          <button className="btn ghost" onClick={resetPlan}>Chạy lại từ đầu</button>
        </div>
      )}

      <div className="card run-stats">
        <div className="eyebrow">TUẦN NÀY</div>
        <div className="grid2">
          <div><span className="metric-value">{weekKm.toFixed(1)}<small> km</small></span><p className="meta">Quãng đường · {thisWeek.length} buổi</p></div>
          <div><span className="metric-value">{km7.toFixed(1)}<small> km</small></span><p className="meta">7 ngày gần nhất</p></div>
        </div>
      </div>

      <div className="card" style={{ padding: list.length ? 14 : 16 }}>
        <div className="eyebrow">LỊCH SỬ</div>
        {list.length === 0 && <div className="meta" style={{ marginTop: 6 }}>Chưa có buổi nào — buổi đầu tiên sẽ hiện ở đây cùng bản đồ lộ trình.</div>}
        {list.map(r => (
          <button key={r.id} type="button" className="kv history-row" style={{ width: '100%', background: 'none', border: 'none', borderBottom: '1px solid var(--line)', cursor: 'pointer', textAlign: 'left' }}
            onClick={() => setView({ kind: 'detail', id: r.id })}>
            <b>
              {r.startedAt.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}
              <span style={{ display: 'block', fontWeight: 400, color: 'var(--text-2)', fontSize: 12 }}>
                {fmtClock(r.durationSec)}
              </span>
            </b>
            <span className="ringnum">{r.distanceKm.toFixed(2)} km · {fmtPace(r.durationSec / Math.max(r.distanceKm, 0.01))}/km</span>
          </button>
        ))}
      </div>
    </>
  )
}
