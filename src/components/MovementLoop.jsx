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
/**
 * Bulgarian Split Squat: vorderes Bein trägt (Kette Knöchel -> Knie -> Hüfte),
 * das hintere Bein hängt als zweite Kette an der Hüfte und ist so gewinkelt,
 * dass der hintere Fuß in beiden Posen auf der Bank bleibt.
 */
function Splitsquat({ frozen }) {
  return (
    <>
      <Ground />
      <rect x="104" y="146" width="40" height="8" rx="3" fill={GROUND} />
      <rect x="110" y="154" width="7" height="32" fill={GROUND} />
      <rect x="133" y="154" width="7" height="32" fill={GROUND} />
      <path d="M42 178 L58 178 L58 187 L52 187 Q39 187 42 178 Z" fill={LIMB} />
      <Seg a={0} b={41} cx={52} cy={178} frozen={frozen}>
        <path d="M52 178 L52 124" stroke={LIMB} strokeWidth="11" strokeLinecap="round" fill="none" />
        <Seg a={0} b={-89} cx={52} cy={124} frozen={frozen}>
          <path d="M52 124 L52 76" stroke={ACTIVE} strokeWidth="13" strokeLinecap="round" fill="none" />
          <circle cx="52" cy="124" r="6" fill={BODY} />
          <Seg a={0} b={54} cx={52} cy={74} frozen={frozen}>
            <path d="M52 74 L81 122" stroke={LIMB} strokeWidth="11" strokeLinecap="round" fill="none" />
            <Seg a={0} b={-49} cx={81} cy={122} frozen={frozen}>
              <path d="M81 122 L116 145" stroke={LIMB} strokeWidth="10" strokeLinecap="round" fill="none" />
              <path d="M110 140 L124 140 Q128 147 120 148 L112 148 Z" fill={LIMB} />
              <circle cx="81" cy="122" r="5" fill={BODY} />
            </Seg>
          </Seg>
          <Seg a={0} b={58} cx={52} cy={74} frozen={frozen}>
            <circle cx="52" cy="74" r="7" fill={BODY} />
            <path d="M45 74 C42 58 42 38 45 26 C47 17 57 17 59 26 C62 38 62 58 59 74 C56 79 48 79 45 74 Z" fill={BODY} />
            <path d="M46 32 Q52 38 58 32" stroke="#1e293b" strokeWidth="2" fill="none" opacity="0.35" />
            <circle cx="52" cy="12" r="10" fill={HEAD} />
            <circle cx="45" cy="30" r="5" fill={BODY} />
            <path d="M44 32 L42 62" stroke={LIMB} strokeWidth="6" strokeLinecap="round" />
            <circle cx="41" cy="68" r="7" fill={WEIGHT} />
            <circle cx="59" cy="30" r="5" fill={BODY} />
            <path d="M60 32 L62 62" stroke={LIMB} strokeWidth="6" strokeLinecap="round" />
            <circle cx="63" cy="68" r="7" fill={WEIGHT} />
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
/** Schrägbankdrücken: Rückenlehne auf ca. 30°, Kurzhantel senkrecht über der Brust. */
function Inclinepress({ frozen }) {
  return (
    <>
      <Ground />
      <path d="M28 122 L74 148 L70 156 L24 130 Z" fill={GROUND} />
      <rect x="72" y="148" width="40" height="8" rx="3" fill={GROUND} />
      <rect x="30" y="132" width="8" height="54" fill={GROUND} />
      <rect x="98" y="156" width="8" height="30" fill={GROUND} />
      <path d="M83 140 L112 152 L116 184" stroke={LIMB} strokeWidth="10" strokeLinecap="round" fill="none" />
      <path d="M41 116 L83 140" stroke={ACTIVE} strokeWidth="24" strokeLinecap="round" />
      <path d="M46 118 Q56 128 66 130" stroke="#1e293b" strokeWidth="2" fill="none" opacity="0.3" />
      <circle cx="31" cy="105" r="10" fill={HEAD} />
      <Seg a={97} b={0} cx={47} cy={114} frozen={frozen}>
        <circle cx="47" cy="114" r="8" fill={ACTIVE} />
        <path d="M43 112 C41 104 41 96 43 88 C45 85 51 85 53 88 C55 96 55 104 53 112 C51 115 45 115 43 112 Z" fill={ACTIVE} />
        <Seg a={-96} b={0} cx={47} cy={88} frozen={frozen}>
          <path d="M44 90 C42 84 42 74 44 66 C45 63 49 63 50 66 C52 74 52 84 50 90 C49 92 45 92 44 90 Z" fill={LIMB} />
          <circle cx="47" cy="58" r="8" fill={WEIGHT} />
        </Seg>
      </Seg>
    </>
  )
}
/** upperArc/foreArc: Oberarm- bzw. Unterarm-Winkel — Overhead-Extension fixiert den Oberarm. */
function Press({ frozen, dumbbell = false, upperArc = [65, 0], foreArc = [-130, 0] }) {
  return (
    <>
      <Ground />
      <Feet />
      <path d="M72 182 C70 182 69 168 71 154 C72 142 70 130 73 121 C75 118 81 118 83 121 C86 130 84 142 85 154 C87 168 86 182 84 182 Z" fill={LIMB} />
      <path d="M70 124 C67 108 67 86 71 68 C73 60 83 60 85 68 C89 86 89 108 86 124 C83 129 73 129 70 124 Z" fill={BODY} />
      <path d="M71 78 Q78 84 85 78" stroke="#1e293b" strokeWidth="2" fill="none" opacity="0.3" />
      <circle cx="70" cy="46" r="10" fill={HEAD} />
      <Seg a={upperArc[0]} b={upperArc[1]} cx={78} cy={68} frozen={frozen}>
        <circle cx="78" cy="66" r="7" fill={ACTIVE} />
        <path d="M74 68 C72 60 72 50 74 42 C75 39 81 39 82 42 C84 50 84 60 82 68 C81 71 75 71 74 68 Z" fill={ACTIVE} />
        <Seg a={foreArc[0]} b={foreArc[1]} cx={78} cy={42} frozen={frozen}>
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
function Bentraise({ frozen, dumbbell = true, arc = -100 }) {
  return (
    <>
      <Ground />
      <Feet />
      <path d="M78 182 L72 148 L78 116" stroke={LIMB} strokeWidth="11" strokeLinecap="round" fill="none" />
      <g transform="rotate(52 78 116)">
        <path d="M71 118 C68 102 68 82 72 64 C74 57 82 57 84 64 C88 82 88 102 85 118 C82 123 74 123 71 118 Z" fill={BODY} />
        <path d="M70 70 C74 64 82 64 86 70 C88 74 88 80 85 83 C79 87 73 85 71 81 C69 77 68 73 70 70 Z" fill={ACTIVE} />
        <circle cx="78" cy="48" r="10" fill={HEAD} />
      </g>
      <Seg a={0} b={arc} cx={116} cy={82} frozen={frozen}>
        <circle cx="116" cy="82" r="6" fill={ACTIVE} />
        <path d="M112 84 C110 92 110 100 112 106 C113 109 119 109 120 106 C122 100 122 92 120 84 C119 81 113 81 112 84 Z" fill={LIMB} />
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
      <path d="M70 152 C67 132 67 108 71 88 C73 79 85 79 87 88 C91 108 91 132 88 152 C85 158 73 158 70 152 Z" fill={BODY} />
      <path d="M68 96 C65 112 65 130 68 148 C64 130 62 112 66 96 C68 90 73 89 76 92 C71 93 68 94 68 96 Z" fill={ACTIVE} />
      <path d="M90 96 C93 112 93 130 90 148 C94 130 96 112 92 96 C90 90 85 89 82 92 C87 93 90 94 90 96 Z" fill={ACTIVE} />
      <circle cx="78" cy="62" r="10" fill={HEAD} />
      <line x1="98" y1="4" x2="98" y2="26" stroke={GROUND} strokeWidth="3" />
      <circle cx="98" cy="28" r="4" fill={GROUND} />
      <Seg a={22} b={95} cx={78} cy={86} frozen={frozen}>
        <circle cx="78" cy="86" r="6" fill={ACTIVE} />
        <path d="M74 88 C71 96 71 106 74 114 C75 118 81 118 82 114 C85 106 85 96 82 88 C81 85 75 85 74 88 Z" fill={ACTIVE} />
        <path d="M76 114 L80 114 L79 132 L77 132 Z" fill={LIMB} />
        <line x1="62" y1="132" x2="94" y2="132" stroke={BODY} strokeWidth="4" />
        <circle cx="78" cy="134" r="7" fill={WEIGHT} />
      </Seg>
    </>
  )
}
/**
 * Klimmzug: Hände fix an der Stange, der Körper hängt an der Armkette und
 * zieht sich nach oben (kein Kabelturm). Beide Arme sind gespiegelte Ketten,
 * der Rumpf hängt in der rechten und wird per Gegenrotation aufrecht gehalten.
 */
function Pullup({ frozen }) {
  return (
    <>
      <line x1="26" y1="14" x2="134" y2="14" stroke={GROUND} strokeWidth="4" />
      <Seg a={0} b={62} cx={70} cy={16} frozen={frozen}>
        <path d="M66 18 C64 28 64 40 66 50 C67 53 73 53 74 50 C76 40 76 28 74 18 C73 15 67 15 66 18 Z" fill={ACTIVE} />
        <Seg a={0} b={-124} cx={70} cy={50} frozen={frozen}>
          <circle cx="70" cy="50" r="5" fill={ACTIVE} />
          <path d="M66 52 C64 62 64 74 66 84 C67 87 73 87 74 84 C76 74 76 62 74 52 C73 49 67 49 66 52 Z" fill={ACTIVE} />
        </Seg>
      </Seg>
      <Seg a={0} b={-62} cx={86} cy={16} frozen={frozen}>
        <path d="M82 18 C80 28 80 40 82 50 C83 53 89 53 90 50 C92 40 92 28 90 18 C89 15 83 15 82 18 Z" fill={ACTIVE} />
        <Seg a={0} b={124} cx={86} cy={50} frozen={frozen}>
          <circle cx="86" cy="50" r="5" fill={ACTIVE} />
          <path d="M82 52 C80 62 80 74 82 84 C83 87 89 87 90 84 C92 74 92 62 90 52 C89 49 83 49 82 52 Z" fill={ACTIVE} />
          <Seg a={0} b={-62} cx={86} cy={84} frozen={frozen}>
            <path d="M74 138 L71 160 L80 174" stroke={LIMB} strokeWidth="10" strokeLinecap="round" fill="none" />
            <path d="M84 138 L81 160 L90 174" stroke={LIMB} strokeWidth="10" strokeLinecap="round" fill="none" />
            <path d="M70 84 C67 100 67 118 70 138 C72 144 84 144 86 138 C89 118 89 100 86 84 C83 78 73 78 70 84 Z" fill={BODY} />
            <path d="M71 92 C69 106 69 122 72 136 C68 122 67 106 70 92 C71 87 74 86 76 88 C73 89 71 90 71 92 Z" fill={ACTIVE} />
            <path d="M85 92 C87 106 87 122 84 136 C88 122 89 106 86 92 C85 87 82 86 80 88 C83 89 85 90 85 92 Z" fill={ACTIVE} />
            <circle cx="78" cy="62" r="10" fill={HEAD} />
          </Seg>
        </Seg>
      </Seg>
      <circle cx="70" cy="16" r="4" fill={GROUND} />
      <circle cx="86" cy="16" r="4" fill={GROUND} />
    </>
  )
}
/** Dips am Barren: Hand fix am Holm, der Körper sinkt zwischen den Holmen ab. */
function Dip({ frozen }) {
  return (
    <>
      <Ground />
      <path d="M42 136 L42 186 M112 136 L112 186" stroke={GROUND} strokeWidth="4" />
      <line x1="34" y1="136" x2="120" y2="136" stroke={GROUND} strokeWidth="5" strokeLinecap="round" />
      <Seg a={0} b={34} cx={86} cy={136} frozen={frozen}>
        <path d="M82 104 C80 114 80 126 82 134 C83 137 89 137 90 134 C92 126 92 114 90 104 C89 101 83 101 82 104 Z" fill={ACTIVE} />
        <Seg a={0} b={-111} cx={86} cy={102} frozen={frozen}>
          <circle cx="86" cy="102" r="5" fill={ACTIVE} />
          <path d="M82 70 C80 80 80 92 82 100 C83 103 89 103 90 100 C92 92 92 80 90 70 C89 67 83 67 82 70 Z" fill={ACTIVE} />
          <Seg a={0} b={70} cx={86} cy={68} frozen={frozen}>
            <path d="M78 112 L66 128 L80 138" stroke={LIMB} strokeWidth="11" strokeLinecap="round" fill="none" />
            <path d="M72 114 C69 98 69 80 73 64 C75 56 85 56 87 64 C91 80 91 98 88 114 C85 119 75 119 72 114 Z" fill={BODY} />
            <path d="M70 66 C74 60 82 60 86 66 C88 70 88 76 85 79 C79 83 73 81 71 77 C69 73 68 69 70 66 Z" fill={ACTIVE} />
            <circle cx="70" cy="42" r="10" fill={HEAD} />
          </Seg>
        </Seg>
      </Seg>
      <circle cx="86" cy="136" r="5" fill={LIMB} />
    </>
  )
}
/** Wadenheben: Fußballen auf der Erhöhung, Ferse senkt sich und drückt hoch. */
function Calfraise({ frozen }) {
  return (
    <>
      <Ground />
      <rect x="74" y="166" width="46" height="12" rx="2" fill={GROUND} />
      <Seg a={-14} b={32} cx={92} cy={166} frozen={frozen}>
        <path d="M64 152 L86 152 Q98 156 98 165 L64 165 Q56 165 64 152 Z" fill={LIMB} />
        <Seg a={14} b={-32} cx={76} cy={160} frozen={frozen}>
          <path d="M78 108 L76 132" stroke={LIMB} strokeWidth="12" strokeLinecap="round" fill="none" />
          <path d="M76 132 L76 156" stroke={ACTIVE} strokeWidth="11" strokeLinecap="round" fill="none" />
          <path d="M70 108 C67 92 67 70 71 52 C73 44 83 44 85 52 C89 70 89 92 86 108 C83 113 73 113 70 108 Z" fill={BODY} />
          <path d="M84 56 L88 100" stroke={LIMB} strokeWidth="7" strokeLinecap="round" fill="none" />
          <circle cx="89" cy="106" r="8" fill={WEIGHT} />
          <circle cx="78" cy="28" r="10" fill={HEAD} />
        </Seg>
      </Seg>
    </>
  )
}
function Curl({ frozen }) {
  return (
    <>
      <Ground />
      <Feet />
      <path d="M72 182 C70 182 69 168 71 154 C72 142 70 130 73 121 C75 118 81 118 83 121 C86 130 84 142 85 154 C87 168 86 182 84 182 Z" fill={LIMB} />
      <path d="M70 124 C67 108 67 86 71 68 C73 60 83 60 85 68 C89 86 89 108 86 124 C83 129 73 129 70 124 Z" fill={BODY} />
      <circle cx="78" cy="44" r="10" fill={HEAD} />
      <circle cx="78" cy="96" r="6" fill={ACTIVE} />
      <path d="M72 74 C70 84 70 92 73 98 C75 102 81 102 83 98 C86 92 86 84 84 74 C82 70 74 70 72 74 Z" fill={ACTIVE} />
      <Seg a={5} b={140} cx={78} cy={96} frozen={frozen}>
        <path d="M74 98 C72 106 72 116 74 124 C75 127 81 127 82 124 C84 116 84 106 82 98 C81 95 75 95 74 98 Z" fill={LIMB} />
        <circle cx="78" cy="128" r="8" fill={WEIGHT} />
      </Seg>
    </>
  )
}
function Pushdown({ frozen }) {
  return (
    <>
      <Ground />
      <Feet />
      <path d="M72 182 C70 182 69 168 71 154 C72 142 70 130 73 121 C75 118 81 118 83 121 C86 130 84 142 85 154 C87 168 86 182 84 182 Z" fill={LIMB} />
      <path d="M70 124 C67 108 67 86 71 68 C73 60 83 60 85 68 C89 86 89 108 86 124 C83 129 73 129 70 124 Z" fill={BODY} />
      <circle cx="78" cy="44" r="10" fill={HEAD} />
      <line x1="106" y1="8" x2="106" y2="70" stroke={GROUND} strokeWidth="3" />
      <circle cx="78" cy="90" r="6" fill={ACTIVE} />
      <path d="M72 68 C70 78 70 86 73 92 C75 96 81 96 83 92 C86 86 86 78 84 68 C82 64 74 64 72 68 Z" fill={ACTIVE} />
      <Seg a={95} b={8} cx={78} cy={90} frozen={frozen}>
        <path d="M74 92 C72 100 72 110 74 118 C75 121 81 121 82 118 C84 110 84 100 82 92 C81 89 75 89 74 92 Z" fill={LIMB} />
        <circle cx="78" cy="122" r="8" fill={WEIGHT} />
      </Seg>
    </>
  )
}
function Raise({ frozen }) {
  return (
    <>
      <Ground />
      <path d="M60 178 L64 186 L73 186 L75 178 Z" fill={LIMB} />
      <path d="M85 178 L83 186 L92 186 L96 178 Z" fill={LIMB} />
      <circle cx="80" cy="24" r="11" fill={HEAD} />
      <path d="M65 40 C62 38 60 36 62 34 Q80 28 98 34 C100 36 98 38 95 40 L91 108 C88 112 72 112 69 108 Z" fill={BODY} />
      <path d="M69 108 C70 118 70 128 68 138 C66 146 66 160 68 176 C69 181 76 181 77 176 C78 160 77 146 78 136 C79 124 79 116 77 108 Z" fill={LIMB} />
      <path d="M87 108 C86 118 86 128 88 138 C90 146 90 160 88 176 C87 181 80 181 79 176 C78 160 79 146 78 136 C77 124 77 116 79 108 Z" fill={LIMB} />
      <Seg a={0} b={-82} cx={64} cy={44} frozen={frozen}>
        <path d="M58 38 C55 40 54 44 56 48 C58 52 63 52 65 48 C67 44 66 40 63 38 C61 36 60 36 58 38 Z" fill={ACTIVE} />
        <path d="M62 48 C60 58 60 72 62 84 C63 88 68 88 69 84 C71 72 71 58 69 48 C68 45 63 45 62 48 Z" fill={LIMB} />
        <circle cx="65" cy="90" r="7" fill={WEIGHT} />
      </Seg>
      <Seg a={0} b={82} cx={96} cy={44} frozen={frozen}>
        <path d="M102 38 C105 40 106 44 104 48 C102 52 97 52 95 48 C93 44 94 40 97 38 C99 36 100 36 102 38 Z" fill={ACTIVE} />
        <path d="M98 48 C100 58 100 72 98 84 C97 88 92 88 91 84 C89 72 89 58 91 48 C92 45 97 45 98 48 Z" fill={LIMB} />
        <circle cx="95" cy="90" r="7" fill={WEIGHT} />
      </Seg>
    </>
  )
}
function Facepull({ frozen }) {
  return (
    <>
      <Ground />
      <Feet />
      <path d="M72 182 C70 182 69 168 71 154 C72 142 70 130 73 121 C75 118 81 118 83 121 C86 130 84 142 85 154 C87 168 86 182 84 182 Z" fill={LIMB} />
      <path d="M69 124 C66 108 66 86 70 68 C72 60 84 60 86 68 C90 86 90 108 87 124 C84 129 72 129 69 124 Z" fill={BODY} />
      <path d="M70 70 C68 82 68 96 70 108 C67 96 65 82 68 70 C70 64 74 63 77 65 C73 66 71 68 70 70 Z" fill={ACTIVE} />
      <circle cx="74" cy="44" r="10" fill={HEAD} />
      <line x1="140" y1="26" x2="140" y2="70" stroke={GROUND} strokeWidth="3" />
      <circle cx="140" cy="24" r="4" fill={GROUND} />
      <Seg a={95} b={158} cx={78} cy={68} frozen={frozen}>
        <circle cx="78" cy="68" r="6" fill={ACTIVE} />
        <path d="M74 70 C71 78 71 86 74 92 C76 96 82 96 84 92 C87 86 87 78 84 70 C82 66 76 66 74 70 Z" fill={ACTIVE} />
        <Seg a={0} b={-118} cx={78} cy={92} frozen={frozen}>
          <path d="M75 94 C73 100 73 108 75 114 C76 117 80 117 81 114 C83 108 83 100 81 94 C80 91 76 91 75 94 Z" fill={LIMB} />
          <circle cx="78" cy="118" r="6" fill={WEIGHT} />
        </Seg>
      </Seg>
    </>
  )
}
function Crunch({ frozen }) {
  return (
    <>
      <Ground />
      <path d="M96 178 C99 178 100 172 98 166 C96 161 98 155 102 152 C105 150 109 153 108 157 C106 163 108 168 108 174 C108 180 100 184 96 182 Z" fill={LIMB} />
      <path d="M58 182 C55 182 53 175 55 168 C57 162 56 155 60 150 C63 147 68 150 67 155 C65 161 66 168 66 175 C66 181 62 184 58 182 Z" fill={LIMB} />
      <Seg a={10} b={66} cx={62} cy={144} frozen={frozen}>
        <path d="M55 146 C52 128 53 108 57 94 C59 87 71 87 73 94 C77 108 78 128 75 146 C72 152 58 152 55 146 Z" fill={ACTIVE} />
        <path d="M62 100 L62 140 M56 112 L68 112 M56 126 L68 126" stroke="#1e293b" strokeWidth="1.5" opacity="0.3" />
        <circle cx="62" cy="78" r="10" fill={HEAD} />
        <path d="M62 96 L78 84" stroke={BODY} strokeWidth="6" strokeLinecap="round" />
        <circle cx="82" cy="81" r="5" fill={WEIGHT} />
      </Seg>
      <line x1="118" y1="8" x2="92" y2="60" stroke={GROUND} strokeWidth="2.5" />
    </>
  )
}
function Legraise({ frozen }) {
  return (
    <>
      <line x1="26" y1="14" x2="134" y2="14" stroke={GROUND} strokeWidth="4" />
      <circle cx="70" cy="16" r="4" fill={GROUND} />
      <circle cx="86" cy="16" r="4" fill={GROUND} />
      <path d="M70 16 C66 26 64 38 68 50 C70 54 74 54 75 50 C77 40 74 30 76 20 C77 17 71 14 70 16 Z" fill={LIMB} />
      <path d="M86 16 C90 26 92 38 88 50 C86 54 82 54 81 50 C79 40 82 30 80 20 C79 17 85 14 86 16 Z" fill={LIMB} />
      <path d="M70 52 C67 68 67 86 70 106 C72 112 84 112 86 106 C89 86 89 68 86 52 C83 46 73 46 70 52 Z" fill={BODY} />
      <path d="M71 60 C69 74 69 90 72 104 C68 90 67 74 70 60 C71 55 74 54 76 56 C73 57 71 58 71 60 Z" fill={ACTIVE} />
      <circle cx="78" cy="42" r="10" fill={HEAD} />
      <Seg a={4} b={92} cx={78} cy={108} frozen={frozen}>
        <path d="M72 108 C70 122 70 138 73 152 C74 156 82 156 83 152 C86 138 86 122 84 108 C82 103 74 103 72 108 Z" fill={ACTIVE} />
        <circle cx="78" cy="154" r="6" fill={BODY} />
        <path d="M74 156 C72 162 74 168 80 168 L88 168 Q92 168 90 162 L84 158 Z" fill={LIMB} />
      </Seg>
    </>
  )
}
const PATTERNS = {
  squat:     (p) => <Squat {...p} />,
  split_squat: (p) => <Splitsquat {...p} />,
  hinge:     (p) => <Hinge {...p} />,
  bench:     (p) => <Bench {...p} />,
  incline_press: (p) => <Inclinepress {...p} />,
  press:     (p) => <Press {...p} />,
  row:       (p) => <Row {...p} />,
  bentraise: (p) => <Bentraise {...p} dumbbell />,
  pulldown:  (p) => <Pulldown {...p} />,
  pullup:    (p) => <Pullup {...p} />,
  dip:       (p) => <Dip {...p} />,
  curl:      (p) => <Curl {...p} />,
  pushdown:  (p) => <Pushdown {...p} />,
  ohext:     (p) => <Press {...p} upperArc={[0, 0]} foreArc={[150, 8]} />,
  raise:     (p) => <Raise {...p} />,
  calfraise: (p) => <Calfraise {...p} />,
  facepull:  (p) => <Facepull {...p} />,
  crunch:    (p) => <Crunch {...p} />,
  legraise:  (p) => <Legraise {...p} />,
}
export const PATTERN_NAMES = Object.keys(PATTERNS)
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
