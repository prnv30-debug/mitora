import Link from 'next/link';
import type { CSSProperties } from 'react';
import { WHATSAPP_URL } from '@/lib/contact';
import LedgerReveal from './ledger-reveal';
import styles from './ledger-sections.module.css';

const stats = [
  { value: 12480, decimals: 0, suffix: '', display: '12,480', label: 'Sessions filed', fill: 82 },
  { value: 1.42, decimals: 2, suffix: 'M', display: '1.42M', label: 'Kilograms moved', fill: 94 },
  { value: 3912, decimals: 0, suffix: '', display: '3,912', label: 'PRs recorded', fill: 68 },
  { value: 98.2, decimals: 1, suffix: '%', display: '98.2%', label: 'Sessions finished', fill: 98 },
];

const rumorTags = ['Notes app', '2019 PDF', 'Mirror metrics'];
const protocolTags = ['The block', 'Set logs', 'RIR targets', 'Next load'];

const rules = [
  {
    k: 'Top range',
    t: 'Add a step',
    signal: 'Load +2.5 kg',
    d: 'Every set reaches the top of the rep range at the target RIR. Next exposure adds 2.5 kg — or whatever the block prescribes.',
  },
  {
    k: 'In range',
    t: 'Add reps',
    signal: 'Hold load',
    d: 'Sets land inside the range but short of the ceiling. Hold the load and earn the top before it moves.',
  },
  {
    k: 'Miss',
    t: 'Hold',
    signal: 'Two misses → −5%',
    d: 'Below the rep floor, or RIR runs hotter than written. The load stays. Two failed exposures in a row cut 5%.',
  },
  {
    k: 'Deload',
    t: 'Rebuild',
    signal: '−5% · RIR 3–4',
    d: 'The final week drops 5% and parks RIR at 3–4. Recover, then start the next block from the new baseline.',
  },
];

const receipts = [
  {
    result: '+22.5 kg',
    lift: 'Bench press · 14 weeks',
    start: '55.0',
    now: '77.5',
    gain: 78,
    quote:
      '“I stopped changing programs every three weeks. The block told me what to do, and the bar told me if it worked.”',
    person: 'Priya S. · 74 kg · 42 sessions',
  },
  {
    result: '+32.5 kg',
    lift: 'Back squat · 9 weeks',
    start: '120.0',
    now: '152.5',
    gain: 88,
    quote:
      '“Deload week is the only reason my knees still speak to me. Then the load went up again.”',
    person: 'Marcus T. · 92 kg · 27 sessions',
  },
  {
    result: '+12.5 kg',
    lift: 'Overhead press · 18 weeks',
    start: '30.0',
    now: '42.5',
    gain: 72,
    quote:
      '“First bodyweight pull-up in week six. By week eighteen I did five, and the press kept climbing.”',
    person: 'Ana R. · 61 kg · 54 sessions',
  },
];

const rows = [
  { athlete: 'Priya S.', lift: 'Barbell Bench Press', start: '55.0', now: '77.5', delta: '+22.5', weeks: '14' },
  { athlete: 'Marcus T.', lift: 'Barbell Back Squat', start: '120.0', now: '152.5', delta: '+32.5', weeks: '9' },
  { athlete: 'Ana R.', lift: 'Overhead Press', start: '30.0', now: '42.5', delta: '+12.5', weeks: '18' },
  { athlete: 'Dev K.', lift: 'Romanian Deadlift', start: '140.0', now: '175.0', delta: '+35.0', weeks: '12' },
];

export default function LedgerSections() {
  return (
    <LedgerReveal>
      <section className={styles.strip} aria-label="Platform numbers">
        <div className={styles.stripTop}>
          <span>
            <i className={styles.liveDot} aria-hidden="true" />
            Ledger preview — sample data
          </span>
          <span>Illustrative entries / kg moved</span>
        </div>
        <div className={styles.stats}>
          {stats.map((stat, index) => (
            <div key={stat.label} className={styles.stat} data-reveal="up">
              <span className={styles.statIndex} aria-hidden="true">0{index + 1}</span>
              <strong className={styles.statValue}>
                <span
                  data-count={stat.value}
                  data-decimals={stat.decimals}
                  data-suffix={stat.suffix}
                >
                  {stat.display}
                </span>
              </strong>
              <span className={styles.statLabel}>{stat.label}</span>
              <span className={styles.statBar} aria-hidden="true">
                <i style={{ '--fill': `${stat.fill}%` } as CSSProperties} />
              </span>
            </div>
          ))}
        </div>
      </section>

      <section
        id="protocol"
        className={`${styles.section} ${styles.protocol}`}
        aria-labelledby="protocol-title"
      >
        <div className={styles.sectionTopline}>
          <span>01 / Protocol</span>
          <span>Written before the work · applied after</span>
        </div>
        <span className={styles.chapterMark} aria-hidden="true">01</span>

        <div className={styles.story}>
          <article className={styles.storyCol} data-reveal="left">
            <span className={styles.storyGhost} aria-hidden="true">Rumor</span>
            <p className={styles.eyebrow}>01 — The problem</p>
            <h2 className={styles.h2}>Most training is a rumor.</h2>
            <p className={styles.storyBody}>
              A notes app full of numbers nobody reads. A program PDF from 2019.
              Loads chosen by feel, progress judged by the mirror. One missed
              week and the story collapses — so the next program starts from
              zero.
            </p>
            <ul className={styles.tagList} aria-label="Rumor inputs">
              {rumorTags.map((tag) => (
                <li key={tag}>{tag}</li>
              ))}
            </ul>
          </article>

          <article className={styles.storyCol} data-tone="volt" data-reveal="right">
            <span className={styles.storyGhost} aria-hidden="true">Record</span>
            <p className={styles.eyebrow}>02 — The protocol</p>
            <h2 id="protocol-title" className={styles.h2}>One decision per exposure.</h2>
            <p className={styles.storyBody}>
              Mitora keeps the block, the set logs and the next load in one
              place. Finish a session and a deterministic protocol reads the
              work: hit the top at target RIR and the bar moves; land in range
              and reps come first; miss and it holds. The final week deloads.
            </p>
            <ul className={styles.tagList} aria-label="Ledger inputs">
              {protocolTags.map((tag) => (
                <li key={tag}>{tag}</li>
              ))}
            </ul>
          </article>

          <span className={styles.storyTransition} aria-hidden="true">→</span>
        </div>
      </section>

      <section
        className={`${styles.section} ${styles.rulesSection}`}
        aria-labelledby="rules-title"
      >
        <header className={styles.sectionHead} data-reveal="up">
          <div>
            <p className={styles.eyebrow}>02 / Decision engine</p>
            <h2 id="rules-title" className={styles.h2}>How the load moves</h2>
          </div>
          <div className={styles.headSide}>
            <span className={styles.metaPill}>Deterministic</span>
            <span className={styles.metaPill}>No guesswork</span>
          </div>
        </header>

        <div className={styles.ruleGrid}>
          {rules.map((rule, index) => (
            <article
              key={rule.k}
              className={styles.rule}
              data-featured={index === 0 ? 'true' : undefined}
              data-step={index + 1}
              data-reveal="up"
            >
              <div className={styles.ruleTop}>
                <span className={styles.ruleIndex}>0{index + 1}</span>
                <span className={styles.ruleSignal}>{rule.signal}</span>
              </div>
              <span className={styles.ruleK}>{rule.k}</span>
              <h3 className={styles.ruleT}>{rule.t}</h3>
              <p className={styles.ruleD}>{rule.d}</p>
              <div className={styles.ruleTrace} aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </div>
            </article>
          ))}
        </div>
      </section>

      <section
        id="receipts"
        className={`${styles.section} ${styles.receiptsSection}`}
        aria-labelledby="receipts-title"
      >
        <header className={styles.sectionHead} data-reveal="up">
          <div>
            <p className={styles.eyebrow}>03 / Receipts</p>
            <h2 id="receipts-title" className={styles.h2}>Results, not resolutions.</h2>
          </div>
          <p className={styles.headBody}>
            An illustrative sample: three lifters, three written blocks, one
            protocol. Deltas are estimated 1RM from the first exposure to the
            most recent.
          </p>
        </header>

        <div className={styles.receiptGrid}>
          {receipts.map((receipt, index) => (
            <article
              key={receipt.person}
              className={`${styles.receipt} ${index === 1 ? styles.receiptFeatured : ''}`}
              data-reveal="up"
            >
              <div className={styles.receiptTop}>
                <span>Sample ledger entry</span>
                <span>№ 0{index + 1}</span>
              </div>
              <div className={styles.receiptResult}>{receipt.result}</div>
              <div className={styles.receiptLift}>{receipt.lift}</div>
              <div className={styles.receiptMeter}>
                <div className={styles.receiptScale}>
                  <span>Start <strong>{receipt.start} kg</strong></span>
                  <span>Now <strong>{receipt.now} kg</strong></span>
                </div>
                <div className={styles.receiptTrack} aria-hidden="true">
                  <i style={{ '--gain': `${receipt.gain}%` } as CSSProperties} />
                </div>
              </div>
              <p className={styles.receiptQuote}>{receipt.quote}</p>
              <div className={styles.receiptPerson}>{receipt.person}</div>
            </article>
          ))}
        </div>
      </section>

      <section
        id="ledger"
        className={styles.section}
        aria-labelledby="ledger-title"
      >
        <header className={styles.sectionHead} data-reveal="up">
          <div>
            <p className={styles.eyebrow}>04 — The ledger</p>
            <h2 id="ledger-title" className={styles.h2}>It does not flatter you.</h2>
          </div>
          <p className={styles.headBody}>
            Estimated 1RM, start of block to now. Every number below is backed
            by logged sets — no peaking, no straps, no cropping.
          </p>
        </header>

        <div className={styles.ledgerPanel} data-reveal="scale">
          <div className={styles.ledgerTopline}>
            <span>e1RM ledger / sample entries</span>
            <span>e1RM · kilograms</span>
          </div>
          <div
            className={styles.tableScroll}
            role="region"
            aria-label="Estimated one-rep max sample ledger"
            tabIndex={0}
          >
            <table className={styles.table}>
              <caption className="sr-only">
                Estimated one-rep max changes for four sample athletes
              </caption>
              <thead>
                <tr>
                  <th scope="col">Entry</th>
                  <th scope="col">Athlete</th>
                  <th scope="col">Lift</th>
                  <th scope="col" className={styles.num}>Start</th>
                  <th scope="col" className={styles.num}>Now</th>
                  <th scope="col" className={styles.num}>Δ</th>
                  <th scope="col" className={styles.num}>Weeks</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.athlete}-${row.lift}`}>
                    <td className={styles.rowIndex}>0{index + 1}</td>
                    <td className={styles.athlete}>{row.athlete}</td>
                    <td>{row.lift}</td>
                    <td className={styles.num}>{row.start}</td>
                    <td className={styles.num}>{row.now}</td>
                    <td className={styles.num}>
                      <span className={styles.deltaChip}>{row.delta}</span>
                    </td>
                    <td className={styles.num}>{row.weeks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className={styles.mobileLedger} aria-label="Sample estimated one-rep max ledger">
            {rows.map((row, index) => (
              <li key={`${row.athlete}-${row.lift}-mobile`} className={styles.mobileRow}>
                <span className={styles.mobileIndex}>0{index + 1}</span>
                <span className={styles.mobileAthlete}>{row.athlete}</span>
                <span className={`${styles.deltaChip} ${styles.mobileDelta}`}>{row.delta}</span>
                <span className={styles.mobileLift}>{row.lift}</span>
                <dl className={styles.mobileStats}>
                  <div>
                    <dt>Start</dt>
                    <dd>{row.start}</dd>
                  </div>
                  <div>
                    <dt>Now</dt>
                    <dd>{row.now}</dd>
                  </div>
                  <div>
                    <dt>Weeks</dt>
                    <dd>{row.weeks}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        </div>
        <p className={styles.ledgerNote}>
          e1RM = Epley estimate from completed sets. Kilograms.
        </p>
      </section>

      <section className={styles.final} aria-labelledby="final-title">
        <div className={styles.finalBackdrop} aria-hidden="true">
          <div className={styles.finalGrid} />
          <div className={styles.finalHalo} />
          <div className={styles.finalWatermark}>Next block</div>
        </div>

        <div className={styles.finalInner}>
          <div className={styles.finalTopline} data-reveal="up">
            <span>Final entry / 05</span>
            <span>Open ledger · Est. 2026</span>
          </div>

          <div className={styles.finalCopy}>
            <p className={styles.finalEyebrow} data-reveal="up">Start now</p>
            <h2 id="final-title" className={styles.finalTitle} data-reveal="up">
              Log the work.<br />
              <span>See it add up.</span>
            </h2>
            <p className={styles.finalBody} data-reveal="up">
              New accounts open with a clean ledger. Pick any exercises from the
              full library and log your first workout — no sample history, no
              plan required.
            </p>
            <div className={styles.finalCtas} data-reveal="up">
              <Link href="/register" className="btn btn-primary btn-lg">Start free</Link>
              <Link href="/login" className={`btn btn-lg ${styles.finalGhost}`}>Sign in</Link>
            </div>
            <p className={styles.finalDev} data-reveal="up">
              Questions before you start?{' '}
              <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                Message Pranav on WhatsApp ↗
              </a>
            </p>
          </div>
        </div>
      </section>
    </LedgerReveal>
  );
}
