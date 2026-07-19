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

function Squat({ frozen, barFront }) {
  return (
    <>
      <Ground />
      <rect x="66" y="178" width="30" height="8" rx="3" fill={LIMB} />
      <Seg a={0} b={24} cx={78} cy={178} frozen={frozen}>
        <rect x="72" y="120" width="12" height="60" rx="6" fill={LIMB} />
        <Seg a={0} b={-104} cx={78} cy={124} frozen={frozen}>
          <rect x="71" y="66" width="14" height="62" rx="7" fill={ACTIVE} />
          <circle cx="78" cy="124" r="7" fill={BODY} />
          <Seg a={0} b={112} cx={78} cy={70} frozen={frozen}>
            <circle cx="78" cy="70" r="7" fill={BODY} />
            <rect x="71" y="12" width="14" height="62" rx="7" fill={BODY} />
            <circle cx="78" cy="2" r="10" fill={HEAD} />
            {barFront ? (
              <>
                <path d="M78 22 L100 26" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
                <circle cx="104" cy="24" r="8" fill={WEIGHT} />
              </>
            ) : (
              <>
                <path d="M78 24 L66 15" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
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
      <rect x="66" y="178" width="30" height="8" rx="3" fill={LIMB} />
      <Seg a={0} b={-12} cx={78} cy={182} frozen={frozen}>
        <rect x="72" y="112" width="12" height="70" rx="6" fill={ACTIVE} />
        <Seg a={8} b={80} cx={78} cy={116} frozen={frozen}>
          <circle cx="78" cy="116" r="7" fill={BODY} />
          <rect x="71" y="58" width="14" height="60" rx="7" fill={BODY} />
          <circle cx="78" cy="48" r="10" fill={HEAD} />
          <Seg a={-8} b={-68} cx={78} cy={66} frozen={frozen}>
            <path d="M78 66 L78 112" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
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
      <rect x="52" y="104" width="60" height="15" rx="7" fill={BODY} />
      <circle cx="42" cy="111" r="10" fill={HEAD} />
      <path d="M110 112 L128 140 L128 184" stroke={LIMB} strokeWidth="10" strokeLinecap="round" fill="none" />
      <Seg a={65} b={0} cx={68} cy={106} frozen={frozen}>
        <rect x="63" y="78" width="10" height="30" rx="5" fill={ACTIVE} />
        <Seg a={-65} b={0} cx={68} cy={80} frozen={frozen}>
          <rect x="64" y="52" width="8" height="30" rx="4" fill={LIMB} />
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
      <rect x="66" y="178" width="30" height="8" rx="3" fill={LIMB} />
      <rect x="72" y="120" width="12" height="62" rx="6" fill={LIMB} />
      <rect x="71" y="62" width="14" height="62" rx="7" fill={BODY} />
      <circle cx="70" cy="46" r="10" fill={HEAD} />
      <Seg a={65} b={0} cx={78} cy={68} frozen={frozen}>
        <rect x="73" y="40" width="10" height="30" rx="5" fill={ACTIVE} />
        <Seg a={-130} b={0} cx={78} cy={42} frozen={frozen}>
          <rect x="74" y="14" width="8" height="30" rx="4" fill={LIMB} />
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
      <rect x="66" y="178" width="30" height="8" rx="3" fill={LIMB} />
      <path d="M78 182 L72 148 L78 116" stroke={LIMB} strokeWidth="11" strokeLinecap="round" fill="none" />
      <g transform="rotate(52 78 116)">
        <rect x="71" y="58" width="14" height="60" rx="7" fill={BODY} />
        <circle cx="78" cy="48" r="10" fill={HEAD} />
      </g>
      <Seg a={0} b={arc} cx={116} cy={82} frozen={frozen}>
        <path d="M116 82 L116 122" stroke={ACTIVE} strokeWidth="7" strokeLinecap="round" />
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
