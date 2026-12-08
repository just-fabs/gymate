import React, { useRef, useState } from 'react'
import { IconRun } from './Icons'
import { CheckCircle, WeightField } from './LoadBlockView'
import { ECCENTRIC_ID } from '../logic/rehabLoad'
import { rehabDay } from '../logic/rehabDay'
import { saveRun } from '../logic/rehabStore'
import {
  initItems, toggleItem, stepWeight, buildLoadRun, once, doseLabel, kgLabel, lastEccentricKg, maintenancePlan,
} from '../logic/rehabLoadRun'

/**
 * Erhaltungsblock (§5.3) vor der ersten Übung von GK A/B, Muster `CardioWarmup`:
 * abhakbar, überspringbar, nach Erledigen/Überspringen nur noch eine schmale Zeile.
 * `def` kommt aus `maintenanceBlockFor` (nur Phase 3 / Reha-Erhalt, nur Tag A/B).
 * `initial`: 'open' | 'done' | 'skipped' (je Einheit gemerkt). `onFinish(kind)` meldet den Ausgang.
 */
export default function MaintenanceBlock({ rehab, def, logs = [], initial = 'open', onFinish }) {
  const plan = maintenancePlan(rehab, def)
  const startKg = plan.find(p => p.id === ECCENTRIC_ID)?.startKg ?? 5
  const [items, setItems] = useState(() => initItems(plan))
  const [weightKg, setWeightKg] = useState(() => lastEccentricKg(logs))
  const [outcome, setOutcome] = useState(initial)
  const [error, setError] = useState(null)
  const startedAtRef = useRef(null)
  const saveOnce = useRef(once(run => saveRun(run))).current // Doppeltipp-Schutz

  async function finish() {
    if (outcome !== 'open') return
    const run = buildLoadRun({
      items, weightKg, block: 'maintenance', date: rehabDay(), phase: 3, side: rehab?.side ?? 'right',
      startedAt: startedAtRef.current, now: Date.now(),
    })
    if (!run) return
    setError(null)
    try {
      await saveOnce(run)
      setOutcome('done')
      onFinish?.('done')
    } catch (err) {
      console.error('Erhaltungsblock speichern', err)
      setError('Konnte nicht gespeichert werden. Tippe noch einmal auf „Fertig“.')
    }
  }

  function skip() {
    if (outcome !== 'open') return
    setOutcome('skipped')
    onFinish?.('skipped')
  }

  if (!plan.length) return null

  if (outcome !== 'open') {
    return (
      <div className="card border-l-4 opacity-80 flex items-center gap-3" data-testid="reha-maint-done">
        <span className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center bg-raised text-muted"><IconRun size={16} /></span>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-white text-sm">Erhaltungsblock</div>
          <div className="text-xs text-muted">{outcome === 'done' ? 'Abgeschlossen' : 'Übersprungen'} · wird für diese Einheit nicht erneut angezeigt</div>
        </div>
        {outcome === 'done' && <span className="text-xs px-2 py-0.5 rounded-full font-semibold bg-raised text-positive">✓ erledigt</span>}
      </div>
    )
  }

  const done = items.filter(i => i.doneSets >= i.sets).length
  const any = items.some(i => i.doneSets > 0)
  const stateOf = id => items.find(i => i.id === id)
  return (
    <div className="card border-l-4" data-testid="reha-maint">
      <div className="flex items-start justify-between gap-2 mb-1">
        <div>
          <h3 className="font-semibold text-white text-base flex items-center gap-2"><IconRun size={17} /> Erhaltungsblock</h3>
          <span className="text-xs text-muted num">{plan.length} Übungen vor dem Training · {done} von {plan.length} erledigt</span>
        </div>
        <button type="button" onClick={skip} className="min-h-[48px] text-faint hover:text-muted text-xs px-3 rounded-lg bg-raised active:scale-95 transition-all">
          Überspringen
        </button>
      </div>

      <ul>
        {plan.map(it => (
          <li key={it.id} className="py-1 border-t first:border-t-0 border-rule">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1 py-1.5">
                <div className="text-base font-medium text-white leading-tight">{it.name}</div>
                <div className="text-xs text-faint mt-0.5">{doseLabel(it)}</div>
              </div>
              <CheckCircle
                done={stateOf(it.id).doneSets >= it.sets} label={`${it.name} erledigt`}
                onClick={() => { startedAtRef.current ??= Date.now(); setItems(list => toggleItem(list, it.id)) }}
              />
            </div>
            {it.weight && (
              <div className="pb-2">
                <WeightField
                  kg={weightKg} startKg={startKg} suggestion={null}
                  hint={lastEccentricKg(logs) != null ? `Letztes Mal ${kgLabel(lastEccentricKg(logs))}.` : `Erstes Mal. Start mit etwa ${startKg} kg.`}
                  onStep={dir => setWeightKg(w => stepWeight(w, dir, startKg))}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="text-[13px] text-negative mt-2" role="alert">{error}</p>}
      <button
        type="button" onClick={any ? finish : undefined} aria-disabled={!any} data-testid="reha-maint-finish"
        className={`mt-3 w-full h-[48px] rounded-full font-semibold active:scale-[.98] transition-all ${any ? 'bg-white text-black' : 'bg-raised text-faint'}`}
      >
        Fertig
      </button>
    </div>
  )
}
