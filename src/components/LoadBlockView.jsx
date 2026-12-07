import React from 'react'
import { IconCheck, IconChevronLeft } from './Icons'
import { ECCENTRIC_ID } from '../logic/rehabLoad'
import { doseLabel, kgLabel, doneCount, openCount, anyDone, weightHint, EARLY_HINT } from '../logic/rehabLoadRun'

const sideWord = side => (side === 'left' ? 'links' : 'rechts')

/** Haken-Kreis, 48 px Tippfläche. Erledigt = Orange auf Daten (Spec 14), Offen = grauer Ring. */
export function CheckCircle({ done, label, onClick, children }) {
  return (
    <button
      type="button" role="checkbox" aria-checked={done} aria-label={label} onClick={onClick}
      className="w-[48px] h-[48px] rounded-full flex items-center justify-center flex-shrink-0 active:scale-95 transition-transform"
    >
      <span className={`w-[40px] h-[40px] rounded-full flex items-center justify-center text-sm font-medium num
        ${done ? 'bg-primary text-black' : 'border-2 border-ring text-muted'}`}>
        {done ? <IconCheck size={18} strokeWidth={3} /> : children}
      </span>
    </button>
  )
}

/** Gewichtsfeld der Exzentrischen Curls: große Zahl (orange = Datum), − / + in 1-kg-Schritten (je 48 px). */
export function WeightField({ kg, startKg = 5, onStep, suggestion, onAdopt, hint }) {
  const empty = !Number.isFinite(kg)
  const differs = suggestion?.suggestedKg != null && kg !== suggestion.suggestedKg
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-1.5 min-w-0" data-testid="reha-weight">
          {empty
            ? <span className="text-[28px] leading-none font-medium text-faint num">ca. {startKg} kg</span>
            : <><span className="text-[40px] leading-none font-semibold text-primary num">{String(kg).replace('.', ',')}</span><span className="text-base text-muted">kg</span></>}
        </div>
        <div className="flex gap-2 flex-shrink-0">
          <button type="button" aria-label="Gewicht 1 kg weniger" onClick={() => onStep(-1)}
            className="w-[48px] h-[48px] rounded-full border border-control text-white flex items-center justify-center active:scale-95 transition-transform"><span aria-hidden="true" className="text-2xl leading-none">−</span></button>
          <button type="button" aria-label="Gewicht 1 kg mehr" onClick={() => onStep(1)}
            className="w-[48px] h-[48px] rounded-full border border-control text-white flex items-center justify-center active:scale-95 transition-transform"><span aria-hidden="true" className="text-2xl leading-none">+</span></button>
        </div>
      </div>
      <p className="text-[13px] text-muted mt-1.5 leading-snug">{hint ?? weightHint(suggestion)}</p>
      {differs && onAdopt && (
        <button type="button" onClick={onAdopt} className="min-h-[48px] -ml-1 px-1 text-sm font-medium text-white underline underline-offset-4">
          Vorschlag übernehmen · {kgLabel(suggestion.suggestedKg)}
        </button>
      )}
    </div>
  )
}

function GuideText({ it }) {
  return (
    <div className="text-[13px] text-muted leading-snug mt-1.5 space-y-1.5">
      {(it.how || it.hint) && <p>{it.how ?? it.hint}</p>}
      {it.mistake && <p><span className="text-white">Typischer Fehler:</span> {it.mistake}</p>}
      {it.link && (
        <a href={it.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[48px] text-white underline underline-offset-4">
          Anleitung ansehen · {it.linkLabel ?? 'Quelle'}
        </a>
      )}
    </div>
  )
}

function subLine(it, side) {
  if (it.warmup) return `${it.note ?? `${it.sets} Sätze`} · ${sideWord(side)}`
  // „3 × 8–10 je Position · anfangs ohne Gewicht“: Notiz mit „je …“ hängt ohne Punkt an die Dosierung (UX Kann 9)
  const note = it.tempo ?? it.note
  return `${doseLabel(it)}${note ? `${/^je /.test(note) ? ' ' : ' · '}${note}` : ''}`
}

/**
 * Eine Übung als Zeile. Die Exzentrischen Curls (Gewichtsfeld) sind immer aufgeklappt, alle anderen
 * öffnen die Anleitung auf Tipp. Der Haken rechts nimmt die ganze Übung ab, die Satz-Kreise einzeln.
 */
export function LoadRow({ it, state, side, guideOpen, onGuide, onToggle, onToggleSet, weight }) {
  const done = state.doneSets >= state.sets
  const wide = it.id === ECCENTRIC_ID && weight
  const open = wide || guideOpen
  return (
    <li className={`px-4 py-2 border-t first:border-t-0 border-rule ${wide ? 'bg-raised' : ''}`} data-testid={`reha-load-item-${it.id}`}>
      <div className="flex items-center gap-2">
        <button type="button" onClick={onGuide} aria-expanded={open} className="min-w-0 flex-1 min-h-[56px] py-1.5 text-left">
          <span className="flex items-baseline justify-between gap-2">
            <span className={`block leading-tight text-white ${wide ? 'text-lg font-semibold' : 'text-base font-medium'}`}>{it.name}</span>
            {wide && <span className="text-sm text-muted flex-shrink-0">{sideWord(side)}</span>}
          </span>
          <span className="block text-xs text-faint mt-0.5">{subLine(it, side)}</span>
          {!wide && <span className="block text-xs text-muted underline underline-offset-2 mt-0.5">{open ? 'Anleitung schließen' : 'Anleitung'}</span>}
        </button>
        <CheckCircle done={done} label={`${it.name} erledigt`} onClick={onToggle} />
      </div>
      {wide && (
        <div className="pb-3">
          {weight}
          <div className="flex gap-1 mt-1" role="group" aria-label="Sätze">
            {Array.from({ length: state.sets }, (_, i) => (
              <CheckCircle key={i} done={state.doneSets > i} label={`Satz ${i + 1}`} onClick={() => onToggleSet(i + 1)}>{i + 1}</CheckCircle>
            ))}
          </div>
        </div>
      )}
      {open && <div className="pb-2"><GuideText it={it} /></div>}
    </li>
  )
}

/**
 * Screen 14 „Belastungsblock“ (reine Ansicht). Früh geöffnet (vor 48 h): nur der Hinweis oben, kein Dialog.
 */
export default function LoadBlockView({
  rehab, plan, items, header, early, guideId, weightKg, suggestion, startKg,
  onBack, onGuide, onToggle, onToggleSet, onStep, onAdopt, onFinish, saving = false,
}) {
  const done = doneCount(items)
  const open = openCount(items)
  const any = anyDone(items)
  const stateOf = id => items.find(i => i.id === id)
  const side = rehab?.side ?? 'right'
  return (
    <div className="screen">
      <div className="screen-content !pb-28">
        <button type="button" onClick={onBack} className="min-h-[48px] -ml-2 pl-1 pr-3 flex items-center gap-1 text-base text-white">
          <IconChevronLeft size={20} /> Zurück
        </button>
        <h1 className="text-white mt-1">Belastungsblock</h1>
        <p className="text-sm text-muted mt-0.5 num">{header}</p>
        <p className="text-sm text-muted mt-0.5 num" data-testid="reha-load-count"><span className="text-primary font-semibold">{done}</span> von {items.length} erledigt</p>

        {early && (
          <p role="note" data-testid="reha-load-early" className="mt-3 bg-raised rounded-2xl px-4 py-3 text-sm text-white leading-snug">{EARLY_HINT}</p>
        )}

        <ul className="bg-surface rounded-2xl mt-3 overflow-hidden">
          {plan.map(it => (
            <LoadRow
              key={it.id} it={it} state={stateOf(it.id)} side={side}
              guideOpen={guideId === it.id} onGuide={() => onGuide(it.id)}
              onToggle={() => onToggle(it.id)} onToggleSet={n => onToggleSet(it.id, n)}
              weight={it.weight ? <WeightField kg={weightKg} startKg={startKg} suggestion={suggestion} onStep={onStep} onAdopt={onAdopt} /> : null}
            />
          ))}
        </ul>

        <button
          type="button" onClick={any && !saving ? onFinish : undefined} aria-disabled={!any || saving} data-testid="reha-load-finish"
          className={`mt-4 w-full h-14 min-h-[56px] rounded-full text-base font-semibold active:scale-[.98] transition-transform
            ${!any ? 'bg-raised text-faint' : open === 0 ? 'bg-white text-black' : 'bg-raised text-white'}`}
        >
          Block abschließen{open > 0 ? ` · noch ${open} offen` : ''}
        </button>
        <p className="mt-2 text-center text-xs text-faint" data-testid="reha-load-finish-hint">Der Schmerzwert kommt am Ende.</p>
      </div>
    </div>
  )
}
