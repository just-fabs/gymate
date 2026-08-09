
import React from 'react'

const LIMB   = '#475569'
const BODY   = '#64748B'
const HEAD   = '#94A3B8'
const ACTIVE = '#F87171'
const WEIGHT = '#818CF8'
const GROUND = '#334155'
const DUR = '2.8s'

/**
 * Gelenk-Segment: rotiert per SMIL zwischen Start- und Endwinkel.
 * frozen: null = animiert, 0 = Startpose statisch, 1 = Endpose statisch (Debug).
 */
function Seg({ a, b, cx, cy, frozen = null, children }) {
  const angle = frozen === null ? a : (frozen === 0 ? a : b)
  return (
    <g transform={`rotate(${angle} ${cx} ${cy})`}>
      {frozen === null && (
        <animateTransform
          attributeName="transform" type="rotate"
          values={`${a} ${cx} ${cy}; ${b} ${cx} ${cy}; ${a} ${cx} ${cy}`}
          dur={DUR} repeatCount="indefinite"
          calcMode="spline" keySplines=".4 0 .6 1; .4 0 .6 1"
        />
      )}
      {children}
    </g>
  )
}

function Ground() {
  return <line x1="16" y1="186" x2="144" y2="186" stroke={GROUND} strokeWidth="3" />
}

function Feet() {
  return (
    <>
      <path d="M64 178 L74 178 L74 187 L70 187 Q61 187 64 178 Z" fill={LIMB} />
      <path d="M84 178 L94 178 Q97 187 88 187 L84 187 Z" fill={LIMB} />
    </>
  )
}

function Squat({ frozen, barFront }) {
  return (
    <>
      <Ground />
      <Feet />
      <Seg a={0} b={24} cx={78} cy={178} frozen={frozen}>
        <path d="M73 178 C70 178 69 167 70 154 C71 140 69 128 72 120 C74 117 82 117 84 120 C87 128 85 140 86 154 C87 167 86 178 83 178 Z" fill={LIMB} />
        <Seg a={0} b={-104} cx={78} cy={124} frozen={frozen}>
          <path d="M69 126 C66 110 66 90 71 76 C73 69 83 69 85 76 C90 90 90 110 87 126 C85 131 71 131 69 126 Z" fill={ACTIVE} />
          <circle cx="78" cy="124" r="7" fill={BODY} />
          <Seg a={0} b={112} cx={78} cy={70} frozen={frozen}>
            <circle cx="78" cy="70" r="7" fill={BODY} />
            <path d="M70 74 C67 58 67 38 70 24 C72 15 84 15 86 24 C89 38 89 58 86 74 C83 79 73 79 70 74 Z" fill={BODY} />
            <path d="M71 30 Q78 36 85 30" stroke="#1e293b" strokeWidth="2" fill="none" opacity="0.35" />
            <circle cx="78" cy="2" r="10" fill={HEAD} />
            {barFront ? (
              <>
                <circle cx="86" cy="21" r="6" fill={BODY} />
                <path d="M84 22 L100 26" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
                <circle cx="104" cy="24" r="8" fill={WEIGHT} />
              </>
            ) : (
              <>
                <circle cx="72" cy="21" r="6" fill={BODY} />
                <path d="M74 24 L66 15" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
                <circle cx="62" cy="13" r="8" fill={WEIGHT} />
              </>
            )}
          </Seg>
        </Seg>
      </Seg>
    </>
  )
}

function Hinge({ frozen }) {
  return (
    <>
      <Ground />
      <Feet />
      <Seg a={0} b={-12} cx={78} cy={182} frozen={frozen}>
        <path d="M72 182 C69 182 68 168 70 152 C72 136 69 122 74 113 C77 109 85 111 86 118 C89 132 87 148 88 164 C89 174 87 182 82 182 Z" fill={ACTIVE} />
        <Seg a={8} b={80} cx={78} cy={116} frozen={frozen}>
          <circle cx="78" cy="116" r="7" fill={BODY} />
          <path d="M71 118 C68 102 68 82 71 66 C73 58 83 58 85 66 C88 82 88 102 85 118 C82 123 74 123 71 118 Z" fill={ACTIVE} />
          <path d="M72 74 Q78 68 84 74" stroke="#1e293b" strokeWidth="2" fill="none" opacity="0.35" />
          <circle cx="78" cy="48" r="10" fill={HEAD} />
          <Seg a={-8} b={-68} cx={78} cy={66} frozen={frozen}>
            <circle cx="78" cy="66" r="6" fill={ACTIVE} />
            <path d="M78 68 L78 112" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
            <circle cx="78" cy="118" r="8" fill={WEIGHT} />
          </Seg>
        </Seg>
      </Seg>
    </>
  )
}

function Bench({ frozen, dumbbell = false }) {
  return (
    <>
      <Ground />
      <rect x="34" y="120" width="88" height="8" rx="3" fill={GROUND} />
      <rect x="44" y="128" width="8" height="58" fill={GROUND} />
      <rect x="102" y="128" width="8" height="58" fill={GROUND} />
      <path d="M52 118 C50 106 58 100 68 100 C86 100 100 100 108 102 C114 104 114 112 110 116 C100 120 60 120 52 118 Z" fill={ACTIVE} />
      <path d="M56 104 Q70 110 84 104" stroke="#1e293b" strokeWidth="2" fill="none" opacity="0.3" />
      <circle cx="42" cy="111" r="10" fill={HEAD} />
      <path d="M110 112 L128 140 L128 184" stroke={LIMB} strokeWidth="10" strokeLinecap="round" fill="none" />
      <Seg a={65} b={0} cx={68} cy={106} frozen={frozen}>
        <circle cx="68" cy="104" r="8" fill={ACTIVE} />
        <path d="M64 106 C61 98 61 90 64 82 C66 79 72 79 74 82 C77 90 77 98 74 106 C72 109 66 109 64 106 Z" fill={ACTIVE} />
        <Seg a={-65} b={0} cx={68} cy={80} frozen={frozen}>
          <path d="M65 82 C63 76 63 66 65 58 C66 55 70 55 71 58 C73 66 73 76 71 82 C70 84 66 84 65 82 Z" fill={LIMB} />
          {dumbbell
            ? <circle cx="68" cy="50" r="8" fill={WEIGHT} />
            : <><line x1="52" y1="52" x2="84" y2="52" stroke={BODY} strokeWidth="4" /><circle cx="68" cy="50" r="8" fill={WEIGHT} /></>}
        </Seg>
      </Seg>
    </>
  )
}

function Press({ frozen, dumbbell = false }) {
  return (
    <>
      <Ground />
      <Feet />
      <path d="M72 182 C70 182 69 168 71 154 C72 142 70 130 73 121 C75 118 81 118 83 121 C86 130 84 142 85 154 C87 168 86 182 84 182 Z" fill={LIMB} />
      <path d="M70 124 C67 108 67 86 71 68 C73 60 83 60 85 68 C89 86 89 108 86 124 C83 129 73 129 70 124 Z" fill={BODY} />
      <path d="M71 78 Q78 84 85 78" stroke="#1e293b" strokeWidth="2" fill="none" opacity="0.3" />
      <circle cx="70" cy="46" r="10" fill={HEAD} />
      <Seg a={65} b={0} cx={78} cy={68} frozen={frozen}>
        <circle cx="78" cy="66" r="7" fill={ACTIVE} />
        <path d="M74 68 C72 60 72 50 74 42 C75 39 81 39 82 42 C84 50 84 60 82 68 C81 71 75 71 74 68 Z" fill={ACTIVE} />
        <Seg a={-130} b={0} cx={78} cy={42} frozen={frozen}>
          <path d="M75 44 C73 37 73 24 75 16 C76 13 81 13 82 16 C84 24 84 37 82 44 C81 47 76 47 75 44 Z" fill={LIMB} />
          {dumbbell
            ? <circle cx="78" cy="12" r="8" fill={WEIGHT} />
            : <><line x1="62" y1="14" x2="94" y2="14" stroke={BODY} strokeWidth="4" /><circle cx="78" cy="12" r="8" fill={WEIGHT} /></>}
        </Seg>
      </Seg>
    </>
  )
}

function Row({ frozen, dumbbell = false, arc = -45 }) {
  return (
    <>
      <Ground />
      <Feet />
      <path d="M78 182 L72 148 L78 116" stroke={LIMB} strokeWidth="11" strokeLinecap="round" fill="none" />
      <g transform="rotate(52 78 116)">
        <path d="M71 118 C68 102 68 82 72 64 C74 57 82 57 84 64 C88 82 88 102 85 118 C82 123 74 123 71 118 Z" fill={ACTIVE} />
        <path d="M73 72 Q78 66 83 72" stroke="#1e293b" strokeWidth="2" fill="none" opacity="0.3" />
        <circle cx="78" cy="48" r="10" fill={HEAD} />
      </g>
      <Seg a={0} b={arc} cx={116} cy={82} frozen={frozen}>
        <circle cx="116" cy="82" r="6" fill={ACTIVE} />
        <path d="M112 84 C110 92 110 100 112 106 C113 109 119 109 120 106 C122 100 122 92 120 84 C119 81 113 81 112 84 Z" fill={ACTIVE} />
        <path d="M114 106 L118 106 L117 122 L115 122 Z" fill={LIMB} />
        {dumbbell
          ? <circle cx="116" cy="128" r="7" fill={WEIGHT} />
          : <><line x1="104" y1="128" x2="128" y2="128" stroke={BODY} strokeWidth="4" /><circle cx="116" cy="128" r="8" fill={WEIGHT} /></>}
      </Seg>
    </>
  )
}

function Pulldown({ frozen }) {
  return (
    <>
      <Ground />
      <rect x="52" y="150" width="52" height="8" rx="3" fill={GROUND} />
      <path d="M84 154 L112 154 L112 184" stroke={LIMB} strokeWidth="11" strokeLinecap="round" fill="none" />
      <rect x="71" y="76" width="14" height="76" rx="7" fill={BODY} />
      <circle cx="78" cy="62" r="10" fill={HEAD} />
      <line x1="98" y1="4" x2="98" y2="26" stroke={GROUND} strokeWidth="3" />
      <Seg a={22} b={95} cx={78} cy={82} frozen={frozen}>
        <path d="M78 82 L78 126" stroke={ACTIVE} strokeWidth="7" strokeLinecap="round" />
        <line x1="62" y1="128" x2="94" y2="128" stroke={BODY} strokeWidth="4" />
        <circle cx="78" cy="128" r="7" fill={WEIGHT} />
      </Seg>
    </>
  )
}

function Curl({ frozen }) {
  return (
    <>
      <Ground />
      <rect x="66" y="178" width="30" height="8" rx="3" fill={LIMB} />
      <rect x="72" y="120" width="12" height="62" rx="6" fill={LIMB} />
      <rect x="71" y="60" width="14" height="64" rx="7" fill={BODY} />
      <circle cx="78" cy="44" r="10" fill={HEAD} />
      <rect x="73" y="64" width="10" height="34" rx="5" fill={ACTIVE} />
      <Seg a={5} b={135} cx={78} cy={96} frozen={frozen}>
        <path d="M78 96 L78 124" stroke={LIMB} strokeWidth="7" strokeLinecap="round" />
        <circle cx="78" cy="128" r="8" fill={WEIGHT} />
      </Seg>
    </>
  )
}

function Pushdown({ frozen }) {
  return (
    <>
      <Ground />
      <rect x="66" y="178" width="30" height="8" rx="3" fill={LIMB} />
      <rect x="72" y="120" width="12" height="62" rx="6" fill={LIMB} />
      <rect x="71" y="60" width="14" height="64" rx="7" fill={BODY} />
      <circle cx="78" cy="44" r="10" fill={HEAD} />
      <line x1="106" y1="8" x2="106" y2="88" stroke={GROUND} strokeWidth="3" />
      <rect x="73" y="64" width="10" height="34" rx="5" fill={ACTIVE} />
      <Seg a={90} b={5} cx={78} cy={96} frozen={frozen}>
        <path d="M78 96 L78 124" stroke={LIMB} strokeWidth="7" strokeLinecap="round" />
        <circle cx="78" cy="128" r="8" fill={WEIGHT} />
      </Seg>
    </>
  )
}

function Raise({ frozen }) {
  return (
    <>
      <Ground />
      <rect x="60" y="178" width="17" height="8" rx="3" fill={LIMB} />
      <rect x="85" y="178" width="17" height="8" rx="3" fill={LIMB} />
      <circle cx="80" cy="26" r="11" fill={HEAD} />
      <path d="M66 40 Q80 36 94 40 L90 106 H70 Z" fill={BODY} />
      <rect x="66" y="108" width="11" height="74" rx="5" fill={LIMB} />
      <rect x="83" y="108" width="11" height="74" rx="5" fill={LIMB} />
      <circle cx="64" cy="46" r="6" fill={ACTIVE} />
      <circle cx="96" cy="46" r="6" fill={ACTIVE} />
      <Seg a={0} b={-82} cx={64} cy={46} frozen={frozen}>
        <path d="M64 48 L64 88" stroke={LIMB} strokeWidth="7" strokeLinecap="round" />
        <circle cx="64" cy="94" r="7" fill={WEIGHT} />
      </Seg>
      <Seg a={0} b={82} cx={96} cy={46} frozen={frozen}>
        <path d="M96 48 L96 88" stroke={LIMB} strokeWidth="7" strokeLinecap="round" />
        <circle cx="96" cy="94" r="7" fill={WEIGHT} />
      </Seg>
    </>
  )
}

function Facepull({ frozen }) {
  return (
    <>
      <Ground />
      <rect x="66" y="178" width="30" height="8" rx="3" fill={LIMB} />
      <rect x="72" y="120" width="12" height="62" rx="6" fill={LIMB} />
      <rect x="71" y="60" width="14" height="64" rx="7" fill={BODY} />
      <circle cx="74" cy="44" r="10" fill={HEAD} />
      <line x1="140" y1="30" x2="140" y2="70" stroke={GROUND} strokeWidth="3" />
      <Seg a={90} b={155} cx={78} cy={66} frozen={frozen}>
        <rect x="74" y="66" width="8" height="24" rx="4" fill={ACTIVE} />
        <Seg a={0} b={-120} cx={78} cy={90} frozen={frozen}>
          <path d="M78 90 L78 112" stroke={LIMB} strokeWidth="6" strokeLinecap="round" />
          <circle cx="78" cy="116" r="6" fill={WEIGHT} />
        </Seg>
      </Seg>
    </>
  )
}

function Crunch({ frozen }) {
  return (
    <>
      <Ground />
      <rect x="52" y="176" width="46" height="9" rx="4" fill={LIMB} />
      <rect x="56" y="140" width="12" height="42" rx="6" fill={LIMB} />
      <Seg a={12} b={68} cx={62} cy={142} frozen={frozen}>
        <rect x="55" y="88" width="14" height="58" rx="7" fill={ACTIVE} />
        <circle cx="62" cy="78" r="10" fill={HEAD} />
        <path d="M62 96 L76 84" stroke={BODY} strokeWidth="6" strokeLinecap="round" />
        <circle cx="80" cy="81" r="5" fill={WEIGHT} />
      </Seg>
      <line x1="118" y1="8" x2="92" y2="60" stroke={GROUND} strokeWidth="2.5" />
    </>
  )
}

function Legraise({ frozen }) {
  return (
    <>
      <line x1="26" y1="14" x2="134" y2="14" stroke={GROUND} strokeWidth="4" />
      <path d="M70 14 L76 52 M86 14 L80 52" stroke={LIMB} strokeWidth="7" strokeLinecap="round" />
      <rect x="71" y="50" width="14" height="62" rx="7" fill={BODY} />
      <circle cx="78" cy="42" r="10" fill={HEAD} />
      <Seg a={4} b={90} cx={78} cy={110} frozen={frozen}>
        <rect x="72" y="108" width="12" height="66" rx="6" fill={ACTIVE} />
      </Seg>
    </>
  )
}

const PATTERNS = {
  squat:     (p) => <Squat {...p} />,
  hinge:     (p) => <Hinge {...p} />,
  bench:     (p) => <Bench {...p} />,
  press:     (p) => <Press {...p} />,
  row:       (p) => <Row {...p} />,
  bentraise: (p) => <Row {...p} dumbbell arc={-70} />,
  pulldown:  (p) => <Pulldown {...p} />,
  curl:      (p) => <Curl {...p} />,
  pushdown:  (p) => <Pushdown {...p} />,
  raise:     (p) => <Raise {...p} />,
  facepull:  (p) => <Facepull {...p} />,
  crunch:    (p) => <Crunch {...p} />,
  legraise:  (p) => <Legraise {...p} />,
}

/** Animierter Bewegungs-Loop einer Übung (stilisierte Seiten-/Frontansicht). */
export default function MovementLoop({ pattern, barFront = false, dumbbell = false, frozen = null, width = 190 }) {
  const render = PATTERNS[pattern]
  if (!render) return null
  return (
    <svg viewBox="0 0 160 200" style={{ width }} role="img" aria-label="Animierte Bewegungsausführung">
      {render({ frozen, barFront, dumbbell })}
    </svg>
  )
}

