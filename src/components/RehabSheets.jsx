import React, { useRef, useEffect, useState } from 'react'
import { Sheet } from './RehabSwitch'
import { IconAlert } from './Icons'

/** Bottom-Sheets des Reha-Players: Beenden-Rückfrage (B11), Anleitung (B12), Warnzeichen (§8). */

export function EndSheet({ doneCount, total, onContinue, onLater, onFinish, onSkipExercise, canSkipExercise }) {
  const ref = useRef(null)
  useEffect(() => { ref.current?.focus() }, [])
  return (
    <Sheet label="Block beenden" onClose={onContinue}>
      <h2 className="text-xl font-semibold text-white">Block beenden?</h2>
      <p className="text-sm text-muted mt-1 mb-4">Du hast {doneCount} von {total} Übungen geschafft.</p>
      <button ref={ref} type="button" className="btn-primary !h-14" onClick={onContinue}>Weiter üben</button>
      <button type="button" className="w-full min-h-[56px] mt-2 rounded-2xl bg-raised px-4 text-left" onClick={onLater}>
        <span className="block text-sm font-semibold text-white">Später fortsetzen</span>
        <span className="block text-xs text-faint">Stand merken</span>
      </button>
      <button type="button" className="w-full min-h-[56px] mt-2 rounded-2xl bg-raised px-4 text-left" onClick={onFinish}>
        <span className="block text-sm font-semibold text-white">Jetzt beenden</span>
        <span className="block text-xs text-faint">als teilweise speichern</span>
      </button>
      {canSkipExercise && (
        <button type="button" className="w-full min-h-[48px] mt-1 text-sm font-medium text-muted" onClick={onSkipExercise}>Nur diese Übung auslassen</button>
      )}
      <p className="text-xs text-faint text-center mt-2">Beim Beenden fragt die App noch kurz nach dem Schmerz.</p>
    </Sheet>
  )
}

export function GuideSheet({ info, onClose }) {
  const [offline, setOffline] = useState(false)
  const ref = useRef(null)
  useEffect(() => { ref.current?.focus() }, [])
  function openLink(e) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      e.preventDefault()
      setOffline(true)
    }
  }
  return (
    <Sheet label={`Anleitung ${info.name}`} onClose={onClose}>
      <h2 className="text-xl font-semibold text-white">{info.name}</h2>
      <p className="text-xs text-faint mt-1 mb-4">Timer ist angehalten, solange das hier offen ist.</p>
      <div className="space-y-3">
        <div className="bg-surface rounded-2xl px-4 py-3 border border-edge">
          <div className="text-sm font-semibold text-white mb-1">So geht’s</div>
          <p className="text-[14px] text-muted leading-snug">{info.how ?? info.hint}</p>
        </div>
        {info.mistake && (
          <div className="bg-surface rounded-2xl px-4 py-3 border border-edge">
            <div className="text-sm font-semibold text-white mb-1">Typischer Fehler</div>
            <p className="text-[14px] text-muted leading-snug">{info.mistake}</p>
          </div>
        )}
        {info.attention && (
          <div className="bg-surface rounded-2xl px-4 py-3 border border-edge">
            <div className="text-sm font-semibold text-white mb-1">Achtung</div>
            <p className="text-[14px] text-muted leading-snug">{info.attention}</p>
          </div>
        )}
      </div>
      {info.link && info.link !== '#' && (
        <a href={info.link} target="_blank" rel="noopener noreferrer" onClick={openLink}
          className="btn-secondary !h-12 mt-4 w-full flex items-center justify-center !text-sm">Anleitung im Browser öffnen</a>
      )}
      {offline && <p className="text-[13px] text-muted mt-2 text-center" role="status">Keine Verbindung. Der Text zur Übung steht oben.</p>}
      <button ref={ref} type="button" className="btn-primary mt-3" onClick={onClose}>Weiter</button>
    </Sheet>
  )
}

export function WarnSheet({ items = [], sections = null, onClose }) {
  const ref = useRef(null)
  useEffect(() => { ref.current?.focus() }, [])
  return (
    <Sheet label="Warnzeichen" onClose={onClose}>
      <h2 className="text-xl font-semibold text-white flex items-center gap-2"><IconAlert size={20} /> Warnzeichen kennen</h2>
      <p className="text-sm text-muted mt-1 mb-4">Das sind keine Diagnose. Bei diesen Zeichen nicht weiter üben, sondern ärztlich klären lassen.</p>
      {(sections ?? [{ title: null, items }]).map(sec => (
        <section key={sec.title ?? 'all'} className="mt-3" aria-label={sec.title ?? undefined}>
          {sec.title && <h3 className="text-sm font-semibold text-white mb-2">{sec.title}</h3>}
          <ul className="space-y-3">
            {sec.items.map(t => <li key={t} className="bg-surface rounded-2xl px-4 py-3 text-[14px] text-white leading-snug border border-edge">{t}</li>)}
          </ul>
        </section>
      ))}
      <button ref={ref} type="button" className="btn-primary mt-5" onClick={onClose}>Verstanden</button>
    </Sheet>
  )
}
