'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import styles from './scroll-stage.module.css';

const CARD_RADIUS = 360;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const ledgerCards = [
  { day: 'Push A', lift: 'Barbell Bench Press', load: '65.0', scheme: '4 × 6–10 · RIR 1', verdict: 'Top range', delta: '+2.5 kg' },
  { day: 'Pull A', lift: 'Deadlift', load: '150.0', scheme: '3 × 4–6 · RIR 1', verdict: 'Add a step', delta: '+5.0 kg' },
  { day: 'Legs A', lift: 'Back Squat', load: '120.0', scheme: '4 × 5–8 · RIR 2', verdict: 'In range', delta: 'Hold' },
  { day: 'Push B', lift: 'Overhead Press', load: '42.5', scheme: '4 × 6–10 · RIR 2', verdict: 'In range', delta: 'Hold' },
  { day: 'Pull B', lift: 'Weighted Pull-Up', load: '+12.5', scheme: '4 × 5–8 · RIR 1', verdict: 'Top range', delta: '+1.25 kg' },
  { day: 'Legs B', lift: 'Romanian Deadlift', load: '110.0', scheme: '4 × 8–10 · RIR 2', verdict: 'Add reps', delta: 'Hold' },
  { day: 'Push A', lift: 'Incline DB Press', load: '30.0', scheme: '4 × 8–12 · RIR 1', verdict: 'Top range', delta: '+2.0 kg' },
  { day: 'Pull A', lift: 'Barbell Row', load: '82.5', scheme: '4 × 6–10 · RIR 2', verdict: 'In range', delta: 'Hold' },
  { day: 'Legs A', lift: 'Front Squat', load: '95.0', scheme: '4 × 4–6 · RIR 1', verdict: 'Add a step', delta: '+5.0 kg' },
  { day: 'Push B', lift: 'Chest Dip', load: '+20.0', scheme: '3 × 6–10 · RIR 1', verdict: 'Top range', delta: '+2.5 kg' },
  { day: 'Pull B', lift: 'Lat Pulldown', load: '67.5', scheme: '4 × 8–12 · RIR 2', verdict: 'In range', delta: 'Hold' },
  { day: 'Legs B', lift: 'Leg Press', load: '210.0', scheme: '4 × 10–15 · RIR 2', verdict: 'Top range', delta: '+10 kg' },
  { day: 'Push A', lift: 'Cable Fly', load: '17.5', scheme: '3 × 12–15 · RIR 1', verdict: 'Top range', delta: '+2.5 kg' },
  { day: 'Pull A', lift: 'Face Pull', load: '25.0', scheme: '3 × 12–15 · RIR 2', verdict: 'In range', delta: 'Hold' },
  { day: 'Legs A', lift: 'Hip Thrust', load: '140.0', scheme: '4 × 8–12 · RIR 1', verdict: 'Add a step', delta: '+5.0 kg' },
  { day: 'Push B', lift: 'Close-Grip Bench', load: '55.0', scheme: '4 × 6–10 · RIR 1', verdict: 'Miss', delta: 'Hold' },
  { day: 'Pull B', lift: 'EZ-Bar Curl', load: '32.5', scheme: '4 × 8–12 · RIR 1', verdict: 'Top range', delta: '+2.5 kg' },
  { day: 'Legs B', lift: 'Split Squat', load: '24.0', scheme: '3 × 8–12 · RIR 2', verdict: 'In range', delta: 'Hold' },
  { day: 'Push A', lift: 'Lateral Raise', load: '12.0', scheme: '3 × 12–20 · RIR 1', verdict: 'Add reps', delta: 'Hold' },
  { day: 'Legs A', lift: 'Calf Raise', load: '80.0', scheme: '4 × 8–12 · RIR 1', verdict: 'Top range', delta: '+5.0 kg' },
];

const sparkPaths = [
  'M2 25 L18 21 L34 23 L50 15 L66 17 L82 10 L98 5',
  'M2 27 L18 25 L34 18 L50 20 L66 12 L82 13 L98 6',
  'M2 22 L18 24 L34 19 L50 11 L66 14 L82 8 L98 4',
  'M2 26 L18 20 L34 21 L50 18 L66 9 L82 11 L98 3',
  'M2 28 L18 23 L34 25 L50 17 L66 19 L82 12 L98 7',
  'M2 24 L18 26 L34 20 L50 22 L66 13 L82 15 L98 8',
];

const cards = ledgerCards.map((card, i) => {
  const n = ledgerCards.length;
  const y = 1 - (i / (n - 1)) * 2;
  const ring = Math.sqrt(1 - y * y);
  const theta = i * GOLDEN_ANGLE;
  const x = Math.cos(theta) * ring;
  const z = Math.sin(theta) * ring;
  const ry = (Math.atan2(x, z) * 180) / Math.PI;
  const rx = (-Math.asin(y) * 180) / Math.PI;
  const tone = i % 5 === 0 ? 'volt' : i % 7 === 2 ? 'moss' : i % 7 === 4 ? 'steel' : 'base';
  return {
    ...card,
    id: String(i + 1).padStart(2, '0'),
    tone,
    spark: sparkPaths[i % sparkPaths.length],
    transform: `translate3d(${(x * CARD_RADIUS).toFixed(2)}px, ${(y * CARD_RADIUS).toFixed(2)}px, ${(z * CARD_RADIUS).toFixed(2)}px) rotateY(${ry.toFixed(2)}deg) rotateX(${rx.toFixed(2)}deg)`,
  };
});

const featureSets = [
  { n: '01', reps: '10', rir: '1' },
  { n: '02', reps: '10', rir: '1' },
  { n: '03', reps: '10', rir: '1' },
  { n: '04', reps: '10', rir: '0' },
];

const wordStyle = (wx: number, wy: number, wr: number) =>
  ({ '--wx': wx, '--wy': wy, '--wr': wr }) as CSSProperties;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

const STAGE_VARS = [
  '--hero-o',
  '--hero-y',
  '--hero-s',
  '--hero-blur',
  '--hero-vis',
  '--spread',
  '--spread-rot',
  '--orb-scale',
  '--orb-o',
  '--iris-open',
  '--feat-o',
  '--feat-s',
  '--feat-y',
  '--cue-start',
  '--cue-end',
  '--prog',
];

export default function ScrollStage() {
  const trackRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const orbRef = useRef<HTMLDivElement>(null);
  const scheduleRef = useRef<() => void>(() => {});
  const featureActiveRef = useRef(false);
  const reducedRef = useRef(false);
  const dragRef = useRef({
    active: false,
    id: -1,
    startX: 0,
    startY: 0,
    baseX: 0,
    baseY: 0,
    x: 0,
    y: 0,
  });
  const [featureActive, setFeatureActive] = useState(false);

  useEffect(() => {
    const track = trackRef.current;
    const stage = stageRef.current;
    const orb = orbRef.current;
    if (!track || !stage || !orb) return;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedRef.current = mq.matches;
    let raf = 0;
    let lastKey = '';

    const clearStage = () => {
      lastKey = '';
      for (const name of STAGE_VARS) stage.style.removeProperty(name);
      orb.style.removeProperty('transform');
      if (featureActiveRef.current) {
        featureActiveRef.current = false;
        setFeatureActive(false);
      }
    };

    const apply = () => {
      if (reducedRef.current) return;
      const rect = track.getBoundingClientRect();
      const total = track.offsetHeight - window.innerHeight;
      const p = total > 0 ? clamp(-rect.top / total, 0, 1) : 0;
      // Skip style writes when neither scroll progress nor drag moved.
      const key = `${p.toFixed(5)}|${dragRef.current.x.toFixed(2)}|${dragRef.current.y.toFixed(2)}`;
      if (key === lastKey) return;
      lastKey = key;

      const heroOut = smooth(0.06, 0.27, p);
      const heroIn = smooth(0.94, 0.992, p);
      const heroOpacity = clamp(1 - heroOut + heroIn, 0, 1);
      const spread = Math.sin(Math.PI * heroOut) * 68;

      const orbGrow = smooth(0, 0.28, p);
      const dive = smooth(0.26, 0.58, p);
      const orbScale = mix(0.88, 1.02, orbGrow) + 2.6 * dive;
      const orbOpacity = 1 - smooth(0.42, 0.575, p);

      const irisOpen = smooth(0.585, 0.675, p) * (1 - smooth(0.872, 0.945, p));
      const featIn = smooth(0.615, 0.705, p);
      const featOut = smooth(0.872, 0.908, p);
      const featOpacity = featIn * (1 - featOut);
      const featScale = mix(1.06, 0.985, smooth(0.61, 0.8, p)) + 0.035 * featOut;
      const featY = (1 - featIn) * 28 - featOut * 24;

      const cueStart = (1 - smooth(0.012, 0.09, p)) * (1 - irisOpen);
      const cueEnd = smooth(0.952, 0.99, p);

      stage.style.setProperty('--hero-o', heroOpacity.toFixed(3));
      stage.style.setProperty('--hero-y', `${(-26 * heroOut * (1 - heroIn)).toFixed(2)}px`);
      stage.style.setProperty('--hero-s', mix(1, 1.06, heroOut).toFixed(3));
      stage.style.setProperty('--hero-blur', `${(heroOut * (1 - heroIn) * 7).toFixed(2)}px`);
      stage.style.setProperty('--hero-vis', p < 0.31 || p > 0.93 ? 'visible' : 'hidden');
      stage.style.setProperty('--spread', `${spread.toFixed(2)}px`);
      stage.style.setProperty('--spread-rot', `${(Math.sin(Math.PI * heroOut) * 7).toFixed(2)}deg`);
      stage.style.setProperty('--orb-scale', orbScale.toFixed(3));
      stage.style.setProperty('--orb-o', orbOpacity.toFixed(3));
      stage.style.setProperty('--iris-open', irisOpen.toFixed(4));
      stage.style.setProperty('--feat-o', featOpacity.toFixed(3));
      stage.style.setProperty('--feat-s', featScale.toFixed(4));
      stage.style.setProperty('--feat-y', `${featY.toFixed(2)}px`);
      stage.style.setProperty('--cue-start', cueStart.toFixed(3));
      stage.style.setProperty('--cue-end', cueEnd.toFixed(3));
      stage.style.setProperty('--prog', p.toFixed(4));

      const spin = p * 220 + dragRef.current.x * 0.32;
      const tilt = -9 + dragRef.current.y * 0.12 + p * 7;
      orb.style.transform = `rotateX(${tilt.toFixed(2)}deg) rotateY(${spin.toFixed(2)}deg)`;

      const active = p >= 0.655 && p <= 0.92;
      if (active !== featureActiveRef.current) {
        featureActiveRef.current = active;
        setFeatureActive(active);
      }
    };

    const schedule = () => {
      if (reducedRef.current || raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        apply();
      });
    };
    scheduleRef.current = schedule;

    const onMotionChange = () => {
      reducedRef.current = mq.matches;
      if (mq.matches) {
        if (raf) window.cancelAnimationFrame(raf);
        raf = 0;
        clearStage();
      } else {
        schedule();
      }
    };

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    mq.addEventListener('change', onMotionChange);
    if (!reducedRef.current) schedule();

    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      mq.removeEventListener('change', onMotionChange);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (featureActiveRef.current || reducedRef.current || event.button !== 0) return;
    if ((event.target as HTMLElement).closest('a, button')) return;
    const stage = stageRef.current;
    if (!stage) return;
    dragRef.current.active = true;
    dragRef.current.id = event.pointerId;
    dragRef.current.startX = event.clientX;
    dragRef.current.startY = event.clientY;
    dragRef.current.baseX = dragRef.current.x;
    dragRef.current.baseY = dragRef.current.y;
    try {
      stage.setPointerCapture(event.pointerId);
    } catch {}
    stage.classList.add(styles.dragging!);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.id !== event.pointerId) return;
    drag.x = drag.baseX + (event.clientX - drag.startX);
    drag.y = clamp(drag.baseY + (event.clientY - drag.startY), -140, 140);
    scheduleRef.current();
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    dragRef.current.id = -1;
    if (stage) {
      stage.classList.remove(styles.dragging!);
      try {
        stage.releasePointerCapture(event.pointerId);
      } catch {}
    }
    scheduleRef.current();
  };

  return (
    <section ref={trackRef} className={styles.track} aria-labelledby="hero-title">
      <div className={styles.sticky}>
        <div
          ref={stageRef}
          className={styles.stage}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <div className={styles.atmosphere} aria-hidden="true">
            <div className={styles.grid} />
            <div className={styles.spotA} />
            <div className={styles.spotB} />
          </div>

          <div className={`${styles.corner} ${styles.cornerTL}`} aria-hidden="true">
            Mitora / Training ledger
          </div>
          <div className={`${styles.corner} ${styles.cornerTR}`} aria-hidden="true">
            Volume · RIR · Double progression
          </div>

          <div className={styles.orbScene} aria-hidden="true">
            <div className={styles.orbFrame}>
              <div ref={orbRef} className={styles.orb}>
                {cards.map((card) => (
                  <div key={card.id} className={styles.cardPos} style={{ transform: card.transform }}>
                    <div className={styles.card} data-tone={card.tone}>
                      <div className={styles.cardTop}>
                        <span>{card.day}</span>
                        <span>{card.id} / 20</span>
                      </div>
                      <div className={styles.cardLoad}>
                        {card.load}
                        <small>kg</small>
                      </div>
                      <div className={styles.cardLift}>{card.lift}</div>
                      <div className={styles.cardScheme}>{card.scheme}</div>
                      <svg className={styles.spark} viewBox="0 0 100 30" preserveAspectRatio="none">
                        <path
                          d={card.spark}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.4"
                          vectorEffect="non-scaling-stroke"
                        />
                      </svg>
                      <div className={styles.cardFoot}>
                        <span>{card.verdict}</span>
                        <strong>{card.delta}</strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className={styles.copy}>
            <p className={styles.kicker}>
              <span className={styles.kickerLine} aria-hidden="true" />
              Volume · RIR · Double progression
            </p>
            <h1 id="hero-title" className={styles.title}>
              <span className={styles.line}>
                <span className={styles.word} style={wordStyle(-1.2, -0.2, -4)}>The</span>{' '}
                <span className={styles.word} style={wordStyle(1.2, -0.2, 4)}>bar</span>
              </span>{' '}
              <span className={styles.line}>
                <span className={styles.word} style={wordStyle(-1.25, 0.2, -3)}>does</span>{' '}
                <span className={styles.word} style={wordStyle(-0.4, 0.35, -1)}>not</span>{' '}
                <span className={styles.word} style={wordStyle(0.55, 0.2, 3)}>move</span>
              </span>{' '}
              <span className={styles.line}>
                <span className={styles.word} style={wordStyle(-0.85, 0.95, -3)}>on</span>{' '}
                <span className={`${styles.word} ${styles.accent}`} style={wordStyle(0.9, 0.95, 4)}>
                  vibes.
                </span>
              </span>
            </h1>
            <p className={styles.lede}>
              Mitora writes the block down — weeks, days, sets, rep ranges, RIR
              targets — then reads your logged sets and decides the next load.
              No program hopping. No streak guilt. Just the next honest exposure.
            </p>
            <div className={styles.ctas}>
              <Link href="/register" className={`btn btn-primary btn-lg ${styles.heroCta}`}>
                Start your ledger
              </Link>
              <Link href="/login" className={`btn btn-lg ${styles.heroSecondary}`}>
                Sign in
              </Link>
            </div>
          </div>

          <div className={`${styles.cue} ${styles.cueStart}`} aria-hidden="true">
            <span className={styles.mouse}>
              <span className={styles.mouseWheel} />
            </span>
            <span>Drag to rotate · Scroll to explore</span>
          </div>
          <div className={`${styles.cue} ${styles.cueEnd}`} aria-hidden="true">
            <span>Continue to the protocol</span>
            <svg viewBox="0 0 12 18" width="12" height="18" aria-hidden="true">
              <path d="M6 1v15M1 11l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </div>

          <div className={styles.rail} aria-hidden="true">
            <span>00</span>
            <div className={styles.railTrack}>
              <span className={styles.railFill} />
              <span className={styles.railDot} />
            </div>
            <span>01</span>
          </div>

          <div
            className={styles.iris}
            data-active={featureActive ? 'true' : 'false'}
            data-open={featureActive ? 'true' : 'false'}
            inert={!featureActive}
            aria-hidden={!featureActive}
          >
            <div className={styles.feature}>
              <div className={styles.featBackdrop} aria-hidden="true">
                <div className={styles.featGrid} />
                <div className={styles.featHalo} />
                <div className={styles.featWatermark}>67.5</div>
              </div>

              <div className={styles.featInner}>
                <div className={styles.featTopline}>
                  <span>Feature log — 01 / 04</span>
                  <span>Week 03 / 05 · Push A</span>
                </div>

                <div className={styles.featMain}>
                  <div className={styles.featCopy}>
                    <p className={styles.featKicker}>
                      <span className={styles.kickerLine} aria-hidden="true" />
                      The protocol, in public
                    </p>
                    <h2 id="feature-title" className={styles.featTitle}>
                      Top range.
                      <br />
                      <span>Add a step.</span>
                    </h2>
                    <p className={styles.featBody}>
                      Four sets hit the ceiling of the rep range at RIR ≤ 1.
                      Mitora reads the log, applies the rule, and writes the next
                      load before you leave the rack.
                    </p>
                    <div className={styles.featActions}>
                      <Link href="/register" className={`btn btn-primary ${styles.featBtn}`}>
                        Start free
                      </Link>
                      <a href="#protocol" className={`btn ${styles.featBtn} ${styles.featBtnGhost}`}>
                        The four rules ↓
                      </a>
                    </div>
                  </div>

                  <div className={styles.decision} role="group" aria-label="Sample progression decision">
                    <div className={styles.decisionTop}>
                      <span>Sample ledger</span>
                      <span>Bench press · 4 × 6–10</span>
                    </div>

                    <div className={styles.loadCompare}>
                      <div>
                        <span>Today</span>
                        <strong>
                          62.5<small>kg</small>
                        </strong>
                      </div>
                      <svg viewBox="0 0 56 16" width="56" height="16" aria-hidden="true">
                        <path d="M1 8h50M44 2l7 6-7 6" fill="none" stroke="currentColor" strokeWidth="1.3" />
                      </svg>
                      <div className={styles.loadNext}>
                        <span>Next exposure</span>
                        <strong>
                          67.5<small>kg</small>
                        </strong>
                      </div>
                    </div>

                    <div className={styles.sets} aria-label="Logged sets">
                      <div className={styles.setHead}>
                        <span>Set</span>
                        <span>Load</span>
                        <span>Reps</span>
                        <span>RIR</span>
                        <span />
                      </div>
                      {featureSets.map((set) => (
                        <div key={set.n} className={styles.setRow}>
                          <span>{set.n}</span>
                          <span>62.5 kg</span>
                          <span>{set.reps}</span>
                          <span>{set.rir}</span>
                          <i aria-hidden="true">✓</i>
                        </div>
                      ))}
                    </div>

                    <div className={styles.verdict}>
                      <div className={styles.verdictTop}>
                        <span>Protocol verdict</span>
                        <span className={styles.verdictTag}>Rule applied</span>
                      </div>
                      <strong>Top range → add a step</strong>
                      <p>
                        Every set reached 10 reps at RIR ≤ 1. Next exposure writes
                        +2.5 kg and keeps the reps honest.
                      </p>
                    </div>
                  </div>
                </div>

                <div className={styles.featFoot}>
                  <span>Rule 01 — Top range, add a step</span>
                  <span>The bar does not move on vibes.</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
