import React, { useState } from 'react'
import AnatomyFigure from './AnatomyFigure'
import MovementLoop from './MovementLoop'
import { MUSCLE_LABELS, youtubeSearchUrl } from '../data/exerciseGuides'
import { IconX, IconPlay } from './Icons'

function SectionLabel({ children }) {
  return <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-2">{children}</div>
}

/**
 * Bottom-Sheet mit dem Ausführungsplan einer Übung:
 * Anatomiefigur, Bewegungs-Loop, YouTube, Schritte, Haltungstipps, Video.
 */
export default function ExerciseGuide({ exercise, guide, onClose }) {
  const [videoLoaded, setVideoLoaded] = useState(false)
  const primary = guide?.primary ?? []
  const secondary = guide?.secondary ?? []
  const searchUrl = youtubeSearchUrl(guide, exercise.name)

  return (
    <div className="fixed inset-0 z-[60]">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="absolute bottom-0 left-0 right-0 max-w-lg mx-auto bg-surface-2 border-t border-x border-primary/30
                      rounded-t-3xl max-h-[88vh] overflow-y-auto safe-bottom shadow-2xl">
        {/* Kopf */}
        <div className="sticky top-0 bg-surface-2 px-4 pt-3 pb-2 z-10 border-b border-white/5">
          <div className="w-10 h-1 bg-surface-3 rounded-full mx-auto mb-2" />
          <div className="flex justify-between items-center">
            <h3 className="text-white font-bold text-lg">{exercise.name}</h3>
            <button onClick={onClose} className="p-2 text-slate-500 hover:text-white active:scale-90 transition-all">
              <IconX size={16} />
            </button>
          </div>
        </div>

        <div className="px-4 py-4 space-y-5">
          {/* Muskulatur */}
          {guide && (
            <div>
              <SectionLabel>Beanspruchte Muskulatur</SectionLabel>
              <div className="bg-surface-3/50 rounded-2xl py-3">
                <AnatomyFigure primary={primary} secondary={secondary} />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 justify-center mt-2 text-xs">
                {primary.length > 0 && (
                  <span className="flex items-center gap-1.5 text-slate-400">
                    <span className="w-2.5 h-2.5 rounded-sm bg-red-400 inline-block" />
                    {primary.map(m => MUSCLE_LABELS[m] ?? m).join(', ')}
                  </span>
                )}
                {secondary.length > 0 && (
                  <span className="flex items-center gap-1.5 text-slate-500">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-400 inline-block" />
                    {secondary.map(m => MUSCLE_LABELS[m] ?? m).join(', ')}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Bewegung */}
          {guide?.pattern && (
            <div>
              <SectionLabel>Bewegung</SectionLabel>
              <div className="bg-surface-3/50 rounded-2xl flex justify-center py-2">
                <MovementLoop pattern={guide.pattern} barFront={guide.barFront} dumbbell={exercise?.equipment === 'dumbbell'} />
              </div>
            </div>
          )}

          {/* YouTube-Suche (Kurzvideos unter 4 Minuten) */}
          <a
            href={searchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary w-full py-3 flex items-center justify-center gap-2 text-sm"
          >
            <IconPlay size={13} /> Auf YouTube ansehen
          </a>

          {/* Ausführung */}
          {guide?.steps && (
            <div>
              <SectionLabel>Ausführung</SectionLabel>
              <div className="space-y-2">
                {guide.steps.map((step, i) => (
                  <div key={i} className="flex gap-2.5 items-start text-sm text-slate-300">
                    <span className="w-5 h-5 rounded-full bg-primary/25 text-orange-300 text-[11px] font-semibold
                                     flex items-center justify-center flex-shrink-0 mt-0.5">
                      {i + 1}
                    </span>
                    {step}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Haltungstipps */}
          {guide?.tips && (
            <div className="bg-amber-900/15 border border-amber-700/25 rounded-2xl px-4 py-3">
              <SectionLabel>Wichtig für die Haltung</SectionLabel>
              <div className="space-y-1.5">
                {guide.tips.map((tip, i) => (
                  <div key={i} className="flex gap-2 text-sm text-amber-300/90">
                    <span className="flex-shrink-0">▸</span>{tip}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Video-Tutorial (Klick lädt YouTube-Inhalte) */}
          {guide?.videoId && (
            <div>
              <SectionLabel>Video-Tutorial</SectionLabel>
              {videoLoaded ? (
                <div className="rounded-2xl overflow-hidden bg-black" style={{ aspectRatio: '16 / 9' }}>
                  <iframe
                    src={`https://www.youtube-nocookie.com/embed/${guide.videoId}?rel=0`}
                    title={`Video-Tutorial: ${exercise.name}`}
                    className="w-full h-full"
                    allow="encrypted-media; picture-in-picture"
                    referrerPolicy="strict-origin-when-cross-origin"
                    loading="lazy"
                    allowFullScreen
                  />
                </div>
              ) : (
                <button
                  onClick={() => setVideoLoaded(true)}
                  className="w-full rounded-2xl bg-surface-3 border border-white/5 py-6 flex flex-col items-center gap-2
                             active:scale-[0.98] transition-transform"
                >
                  <span className="w-12 h-12 rounded-full bg-red-600 flex items-center justify-center text-white">
                    <IconPlay size={18} />
                  </span>
                  <span className="text-sm text-slate-300 font-medium">Video laden</span>
                  <span className="text-[10px] text-slate-600">Lädt Inhalte von YouTube (Internet nötig)</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
