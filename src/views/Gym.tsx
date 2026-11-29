import { useEffect, useState } from 'react'
import Library from './gym/Library'
import ExerciseDetail from './gym/ExerciseDetail'
import SessionRunner from './gym/SessionRunner'
import PlansHome from './gym/PlansHome'
import PlanEditor from './gym/PlanEditor'
import WeeklyPlanner from './gym/WeeklyPlanner'
import type { GymSessionActions } from '../lib/gymSession'

export type GymView =
  | { kind: 'plans' }
  | { kind: 'weekly' }
  | { kind: 'library' }
  | { kind: 'detail'; slug: string }
  | { kind: 'plan'; id: number }
  | { kind: 'session'; id: number }

export default function Gym({ initial, gymSessions }: {
  initial?: GymView
  gymSessions: GymSessionActions
}) {
  const [view, setView] = useState<GymView>(initial ?? { kind: 'plans' })
  useEffect(() => { if (initial) setView(initial) }, [initial])

  const content = (() => {
    switch (view.kind) {
      case 'plans':
        return <PlansHome gymSessions={gymSessions} onEdit={id => setView({ kind: 'plan', id })} onOpenPlanner={() => setView({ kind: 'weekly' })} />
      case 'weekly':
        return <WeeklyPlanner onBack={() => setView({ kind: 'plans' })} />
      case 'library':
        return (
          <Library
            {...gymSessions}
            onOpen={slug => setView({ kind: 'detail', slug })}
          />
        )
      case 'detail':
        return <ExerciseDetail slug={view.slug} onBack={() => setView({ kind: 'library' })} />
      case 'plan':
        return <PlanEditor id={view.id} onBack={() => setView({ kind: 'plans' })} />
      case 'session':
        return <SessionRunner key={view.id} id={view.id} onDone={() => setView({ kind: 'plans' })} />
    }
  })()

  if (view.kind === 'session') return <>{content}</>

  return (
    <>
      <div className="seg" style={{ marginTop: 16 }}>
        <button type="button" className={view.kind === 'plans' || view.kind === 'plan' || view.kind === 'weekly' ? 'on' : ''} onClick={() => setView({ kind: 'plans' })}>Kế hoạch</button>
        <button type="button" className={view.kind === 'library' || view.kind === 'detail' ? 'on' : ''} onClick={() => setView({ kind: 'library' })}>Thư viện</button>
      </div>
      <div key={view.kind === 'detail' ? `detail:${view.slug}` : view.kind} className="anim-view anim-stagger">
        {content}
      </div>
    </>
  )
}
