import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import LoadBlockView from './LoadBlockView'
import { PainView } from './RehabPlayerViews'
import { WarnSheet } from './RehabSheets'
import { IconAlert, IconCheck } from './Icons'
import { getProtocol, readTherapies, activeStates } from '../logic/rehab'
import { loadBlockPlan, loadBlockDef, loadBlockDue, logsOf, loadWeightSetup, ECCENTRIC_ID, HOUR_MS } from '../logic/rehabLoad'
import { shortDate, dateTimeLabel } from '../logic/rehabPhaseUi'
import { bodyNom } from '../logic/rehabTherapyUi'
import { rehabDay } from '../logic/rehabDay'
import { saveRun, setPain } from '../logic/rehabStore'
import {
  initItems, toggleItem, toggleSet, stepWeight, buildLoadRun, once, doneCount,
} from '../logic/rehabLoadRun'

const hhmm = ts => { const d = new Date(ts); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

/** Screen 14 (Container): Zustand der Haken-Liste, Speichern (genau einmal), Schmerzwert, Ergebnis. */
function LoadBlockScreen({ rehab, logs, onBack }) {
  const proto = getProtocol(rehab)
  const [openedAt] = useState(() => Date.now())
  // Alles aus dem Stand beim Öffnen — nach dem Speichern ändern sich die Logs, die Ansicht bleibt stehen
  const base = useMemo(() => {
    const plan = loadBlockPlan(rehab)
    const due = loadBlockDue(logs, openedAt)
    // Gewichtsfeld: die Übung mit `weight: true` (Bizepssehne: Exzentrische Curls; Infraspinatus: Seitlage-Außenrotation;
    // Tennisarm: Exzentrische Handgelenkstreckung). Start und Schritt kommen aus den Daten, der Vorschlag aus ihrer Historie.
    const w = loadWeightSetup(plan, logs, openedAt, proto?.painLimit ?? 3)
    return { plan, due, sug: w?.suggestion ?? { suggestedKg: null, lastKg: null, startKg: 5 }, startKg: w?.startKg ?? 5, stepKg: w?.stepKg ?? 1, weightId: w?.id ?? ECCENTRIC_ID }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const { plan, due, sug, startKg, stepKg, weightId } = base

  const [items, setItems] = useState(() => initItems(plan))
  const [weightKg, setWeightKg] = useState(() => sug.suggestedKg)
  const [guideId, setGuideId] = useState(null)
  const [stage, setStage] = useState('list') // list | pain | result
  const [error, setError] = useState(null)
  const [undoLeft, setUndoLeft] = useState(0)
  const [changing, setChanging] = useState(false)
  const [sheet, setSheet] = useState(null)
  const [savedLog, setSavedLog] = useState(null)
  const startedAtRef = useRef(null)
  const runRef = useRef(null)
  const logIdRef = useRef(null)
  const saveOnce = useRef(once(run => saveRun(run))).current // Doppeltipp-Schutz: ein Eintrag je Durchgang

  const lastAt = due.lastAt
  const header = `Phase ${rehab.phase ?? 2} · alle ${Math.round((proto?.loadBlock?.intervalHours ?? 48) / 24)} Tage · zuletzt ${lastAt ? shortDate(lastAt) : 'noch nie'}`

  function touch(fn) { startedAtRef.current ??= Date.now(); setItems(fn) }

  function finish() {
    if (stage !== 'list') return
    const run = buildLoadRun({
      items, weightKg, date: rehabDay(), phase: rehab.phase ?? 2, side: rehab.side ?? 'right', protocol: rehab.protocol,
      startedAt: startedAtRef.current, now: Date.now(), weightIds: [weightId],
    })
    if (!run) return
    runRef.current = run
    setStage('pain')
    saveOnce(run).then(id => { logIdRef.current = id }).catch(err => console.error('Belastungsblock speichern', err))
  }

  async function onPickPain(value) {
    setError(null)
    try {
      logIdRef.current = await saveOnce(runRef.current)
      await setPain(logIdRef.current, value)
      setSavedLog({ ...runRef.current, painDuring: value })
      setChanging(false)
      setUndoLeft(5)
      setStage('result')
    } catch (err) {
      console.error(err)
      setError('Konnte nicht gespeichert werden. Tippe die Zahl noch einmal.')
    }
  }

  useEffect(() => {
    if (undoLeft <= 0) return
    const id = setTimeout(() => setUndoLeft(n => n - 1), 1000)
    return () => clearTimeout(id)
  }, [undoLeft])

  if (stage === 'list') {
    return (
      <LoadBlockView
        rehab={rehab} plan={plan} items={items} header={header} early={!due.due} guideId={guideId}
        weightKg={weightKg} suggestion={sug} startKg={startKg} stepKg={stepKg}
        onBack={onBack}
        onGuide={id => setGuideId(g => (g === id ? null : id))}
        onToggle={id => touch(list => toggleItem(list, id))}
        onToggleSet={(id, n) => touch(list => toggleSet(list, id, n))}
        onStep={dir => { startedAtRef.current ??= Date.now(); setWeightKg(w => stepWeight(w, dir, startKg, stepKg)) }}
        onAdopt={() => setWeightKg(sug.suggestedKg)}
        onFinish={finish}
      />
    )
  }

  const total = items.length
  const summary = `${doneCount(items)} von ${total} Übungen`
  if (stage === 'pain') {
    return (
      <div className="screen">
        <PainView
          label="Belastungsblock" title={changing ? 'Schmerzwert ändern' : runRef.current?.status === 'done' ? 'Belastungsblock fertig' : 'Schmerz bis jetzt'} summary={summary}
          heading={changing ? 'Wie stark war der Schmerz?' : undefined} error={error}
          current={changing ? savedLog?.painDuring ?? null : null}
          onPick={onPickPain} onWarn={() => setSheet('warn')}
        />
        {sheet === 'warn' && <WarnSheet items={proto?.warnings ?? []} onClose={() => setSheet(null)} />}
      </div>
    )
  }

  const limit = proto?.painLimit ?? 3
  const pain = savedLog.painDuring
  const high = Number.isFinite(pain) && pain > limit
  const partial = savedLog.status !== 'done'
  const nextAt = savedLog.finishedAt + (proto?.loadBlock?.intervalHours ?? 48) * HOUR_MS
  return (
    <div className="screen">
      <div className="screen-content flex flex-col gap-3 !pb-28">
        <div className="flex items-center gap-3 pt-2">
          {partial
            ? <span className="w-9 h-9 rounded-full border-2 border-primary flex-shrink-0" />
            : <span className="w-9 h-9 rounded-full bg-primary text-black flex items-center justify-center flex-shrink-0"><IconCheck size={20} strokeWidth={3} /></span>}
          <div>
            <h1 className="text-white">{partial ? 'Teilweise gespeichert' : 'Belastungsblock erledigt'}</h1>
            <div className="text-sm text-muted num">{hhmm(savedLog.finishedAt)} · {summary}</div>
          </div>
        </div>

        <div className="bg-surface rounded-2xl px-4 py-3 flex items-center justify-between border border-edge">
          <div>
            <div className="text-xs text-faint">Schmerz beim Üben</div>
            <div className="mt-0.5"><span className="text-[40px] leading-none font-semibold text-primary num">{pain}</span>
              <span className="text-sm text-muted ml-2">von 10 · {high ? 'über' : 'unter'} der Grenze von {limit}</span></div>
          </div>
          {undoLeft > 0 && (
            <button type="button" onClick={() => { setChanging(true); setError(null); setStage('pain') }}
              className="min-h-[48px] px-4 rounded-ctl bg-raised text-sm font-semibold text-white">Ändern · {undoLeft} s</button>
          )}
        </div>

        {high && (
          <div className="bg-raised rounded-2xl px-4 py-3">
            <div className="text-sm font-semibold text-white flex items-center gap-2"><IconAlert size={16} /> Gut, dass du es notiert hast.</div>
            <p className="text-[13px] text-muted mt-1 leading-snug">
              Heute nicht weiter steigern und morgen ruhig angehen. Wenn {bodyNom(rehab.protocol)} nach dem Training schlechter ist,
              melde das bei der Morgenabfrage. Mehr dazu unter „Warnzeichen kennen“.
            </p>
          </div>
        )}

        <div className="bg-surface rounded-2xl px-4 py-3 border border-edge">
          <div className="text-xs text-faint">Nächster Belastungsblock</div>
          <div className="text-base text-white mt-0.5 num">fällig ab {dateTimeLabel(nextAt)}</div>
        </div>

        <button type="button" onClick={onBack} className="h-16 min-h-[64px] rounded-ctl btn-fill text-base font-semibold transition-colors">Fertig</button>
        <div className="flex justify-between">
          {/* R2-5: nur ein Bedienelement zum Ändern — erst die Pille „Ändern · n s“, danach der Textknopf */}
          {undoLeft > 0 ? <span /> : <button type="button" onClick={() => { setChanging(true); setError(null); setStage('pain') }} className="min-h-[48px] text-sm font-medium text-muted">Schmerzwert ändern</button>}
          <button type="button" onClick={() => setSheet('warn')} className="min-h-[48px] text-sm font-medium text-muted">Warnzeichen kennen</button>
        </div>
      </div>
      {sheet === 'warn' && <WarnSheet items={proto?.warnings ?? []} onClose={() => setSheet(null)} />}
    </div>
  )
}

export default function LoadBlock({ onBack, protocol = null }) {
  const data = useLiveQuery(async () => {
    const actives = activeStates(await readTherapies())
    // Zwei Therapien: der Block der angetippten Zeile, sonst der erste mit Belastungsblock
    const rehab = actives.find(r => r.protocol === protocol) ?? actives.find(r => loadBlockDef(r)) ?? actives[0] ?? null
    return { rehab, logs: await db.rehabLogs.toArray() }
  })
  if (!data) return <div className="screen"><div className="screen-content" aria-busy="true" /></div>
  const plan = data.rehab ? loadBlockPlan(data.rehab) : []
  if (!plan.length) {
    return (
      <div className="screen"><div className="screen-content">
        <button type="button" onClick={onBack} className="min-h-[48px] text-base text-white">‹ Zurück</button>
        <h1 className="text-white mt-1">Belastungsblock</h1>
        <p className="text-muted text-sm mt-2">Den Belastungsblock gibt es ab Phase 2, solange Reha läuft.</p>
      </div></div>
    )
  }
  return <LoadBlockScreen rehab={data.rehab} logs={logsOf(data.logs, data.rehab.protocol)} onBack={onBack} />
}
