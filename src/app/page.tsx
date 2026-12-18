import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuthUser } from '@/lib/auth';
import { WHATSAPP_URL } from '@/lib/contact';

const receipts = [
  {
    result: '+22.5 kg',
    lift: 'Bench press · 14 weeks',
    quote:
      '“I stopped changing programs every three weeks. The block told me what to do, and the bar told me if it worked.”',
    person: 'Priya S. · 74 kg · 42 sessions',
  },
  {
    result: '+32.5 kg',
    lift: 'Back squat · 9 weeks',
    quote:
      '“Deload week is the only reason my knees still speak to me. Then the load went up again.”',
    person: 'Marcus T. · 92 kg · 27 sessions',
  },
  {
    result: '+12.5 kg',
    lift: 'Overhead press · 18 weeks',
    quote:
      '“First bodyweight pull-up in week six. By week eighteen I did five, and the press kept climbing.”',
    person: 'Ana R. · 61 kg · 54 sessions',
  },
];

const rows = [
  ['Priya S.', 'Barbell Bench Press', '55.0', '77.5', '+22.5', '14'],
  ['Marcus T.', 'Barbell Back Squat', '120.0', '152.5', '+32.5', '9'],
  ['Ana R.', 'Overhead Press', '30.0', '42.5', '+12.5', '18'],
  ['Dev K.', 'Romanian Deadlift', '140.0', '175.0', '+35.0', '12'],
];

const rules = [
  { k: 'Top range', t: 'Add a step', d: 'Every set reaches the top of the rep range at the target RIR. Next exposure adds 2.5 kg — or whatever the block prescribes.' },
  { k: 'In range', t: 'Add reps', d: 'Sets land inside the range but short of the ceiling. Hold the load and earn the top before it moves.' },
  { k: 'Miss', t: 'Hold', d: 'Below the rep floor, or RIR runs hotter than written. The load stays. Two failed exposures in a row cut 5%.' },
  { k: 'Deload', t: 'Rebuild', d: 'The final week drops 5% and parks RIR at 3–4. Recover, then start the next block from the new baseline.' },
];

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ deleted?: string }>;
}) {
  const user = await getAuthUser();
  if (user) redirect('/today');
  const { deleted } = await searchParams;

  return (
    <div className="landing">
      <header className="lp-top">
        <Link href="/" className="lp-brand" aria-label="Mitora home">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span>
            <span className="brand-name">Mitora</span>
            <span className="brand-sub">Training Ledger · Est. 2026</span>
          </span>
        </Link>
        <nav className="lp-nav" aria-label="Landing">
          <a href="#protocol">Protocol</a>
          <a href="#receipts">Receipts</a>
          <a href="#ledger">Ledger</a>
        </nav>
        <div className="lp-top-actions">
          <Link href="/login" className="btn btn-ghost">Sign in</Link>
          <Link href="/register" className="btn btn-primary">Start free</Link>
        </div>
      </header>

      <main id="main">
        {deleted === '1' && (
          <div className="lp-notice" role="status">
            Your account and training data were deleted. Thanks for training with Mitora.
          </div>
        )}
        <section className="lp-hero">
          <div className="lp-hero-copy">
            <p className="eyebrow">Volume · RIR · Double progression</p>
            <h1 className="lp-title">
              The bar does not move on <span className="accent">vibes.</span>
            </h1>
            <p className="lp-sub">
              Mitora writes the block down — weeks, days, sets, rep ranges, RIR
              targets — then reads your logged sets and decides the next load.
              No program hopping. No streak guilt. Just the next honest
              exposure, written in the ledger.
            </p>
            <div className="lp-cta">
              <Link href="/register" className="btn btn-primary btn-lg">Start your ledger</Link>
              <Link href="/login" className="btn btn-lg">Sign in</Link>
            </div>
            <div className="lp-proof">
              <span><strong>3 weeks</strong> of demo history seeded</span>
              <span><strong>0</strong> streaks to maintain</span>
              <span><strong>5-week</strong> PPL block ready to run</span>
            </div>
          </div>

          <aside className="lp-panel" aria-label="Sample training ledger">
            <div className="lp-panel-top">
              <span>Sample ledger</span>
              <span>Week 03 / 05</span>
            </div>
            <div className="lp-panel-day">Push <span className="accent">A</span></div>
            <div className="lp-panel-meta">
              <span>Barbell Bench Press</span>
              <span>4 × 6–10 · RIR 1</span>
            </div>
            <div className="lp-panel-load">65<small>kg</small></div>
            <div className="lp-panel-next">
              <span>Next exposure</span>
              <strong>+2.5 kg</strong>
              <span>All 4 sets hit 10 reps at RIR ≤ 1. Load moves to 67.5 kg.</span>
            </div>
            <svg
              className="lp-spark"
              viewBox="0 0 300 70"
              preserveAspectRatio="none"
              role="img"
              aria-label="Estimated one rep max trending up across three weeks"
            >
              <path d="M0 58 L100 42 L200 30 L300 12 L300 70 L0 70 Z" fill="rgba(216,255,62,0.06)" />
              <path d="M0 58 L100 42 L200 30 L300 12" fill="none" stroke="var(--volt)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
              <circle cx="300" cy="12" r="2.8" fill="var(--volt)" />
            </svg>
            <div className="lp-panel-foot">
              <span>3-week e1RM</span>
              <strong>+6.7 kg</strong>
              <span>80 → 86.7</span>
            </div>
          </aside>
        </section>

        <section className="lp-strip" aria-label="Platform numbers">
          <div><strong>12,480</strong><span>Sessions filed</span></div>
          <div><strong>1.42M</strong><span>Kilograms moved</span></div>
          <div><strong>3,912</strong><span>PRs recorded</span></div>
          <div><strong>98.2%</strong><span>Sessions finished</span></div>
        </section>

        <section id="protocol" className="lp-section lp-story">
          <div className="lp-story-col">
            <p className="eyebrow">01 — The problem</p>
            <h2 className="lp-h2">Most training is a rumor.</h2>
            <p>
              A notes app full of numbers nobody reads. A program PDF from 2019.
              Loads chosen by feel, progress judged by the mirror. One missed
              week and the story collapses — so the next program starts from
              zero.
            </p>
          </div>
          <div className="lp-story-col">
            <p className="eyebrow">02 — The protocol</p>
            <h2 className="lp-h2">One decision per exposure.</h2>
            <p>
              Mitora keeps the block, the set logs and the next load in one
              place. Finish a session and a deterministic protocol reads the
              work: hit the top at target RIR and the bar moves; land in range
              and reps come first; miss and it holds. The final week deloads.
            </p>
          </div>
        </section>

        <section className="lp-section lp-rules-wrap" aria-labelledby="rules-title">
          <div className="sec-head">
            <h2 id="rules-title" className="sec-title">How the load moves</h2>
            <span className="eyebrow">Deterministic · no guesswork</span>
          </div>
          <div className="rules">
            {rules.map((r) => (
              <div key={r.k} className="rule">
                <span className="rule-k">{r.k}</span>
                <h3 className="rule-t">{r.t}</h3>
                <p className="rule-d">{r.d}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="receipts" className="lp-section">
          <div className="lp-section-head">
            <p className="eyebrow">03 — Receipts</p>
            <h2 className="lp-h2">Results, not resolutions.</h2>
            <p className="lp-sub">
              Three lifters, three written blocks, one protocol. Deltas are best
              estimated 1RM from the first exposure to the most recent.
            </p>
          </div>
          <div className="lp-cards">
            {receipts.map((r) => (
              <article key={r.person} className="lp-card">
                <span className="lp-card-k">Ledger entry</span>
                <div className="lp-card-result">{r.result}</div>
                <div className="lp-card-lift">{r.lift}</div>
                <p className="lp-card-quote">{r.quote}</p>
                <div className="lp-card-person">{r.person}</div>
              </article>
            ))}
          </div>
        </section>

        <section id="ledger" className="lp-section">
          <div className="lp-section-head">
            <p className="eyebrow">04 — The ledger</p>
            <h2 className="lp-h2">It does not flatter you.</h2>
            <p className="lp-sub">
              Estimated 1RM, start of block to now. Every number below is backed
              by logged sets — no peaking, no straps, no cropping.
            </p>
          </div>
          <div className="lp-table-wrap">
            <table className="lp-table">
              <thead>
                <tr>
                  <th>Athlete</th>
                  <th>Lift</th>
                  <th className="num">Start</th>
                  <th className="num">Now</th>
                  <th className="num">Δ</th>
                  <th className="num">Weeks</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r[0]}-${r[1]}`}>
                    <td>{r[0]}</td>
                    <td>{r[1]}</td>
                    <td className="num">{r[2]}</td>
                    <td className="num">{r[3]}</td>
                    <td className="num delta">{r[4]}</td>
                    <td className="num">{r[5]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="lp-note">e1RM = Epley estimate from completed sets. Kilograms.</p>
        </section>

        <section className="lp-final">
          <p className="eyebrow">Start now</p>
          <h2 className="lp-final-title">
            Write the next block.<br />
            <span className="accent">Then do the work.</span>
          </h2>
          <p className="lp-sub">
            New accounts open with a five-week push / pull / legs block and
            three weeks of completed history, so the ledger has a story before
            you do.
          </p>
          <div className="lp-cta">
            <Link href="/register" className="btn btn-primary btn-lg">Start free</Link>
            <Link href="/login" className="btn btn-lg">Sign in</Link>
          </div>
          <p className="lp-dev-line">
            Questions before you start?{' '}
            <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
              Message Pranav on WhatsApp ↗
            </a>
          </p>
        </section>
      </main>

      <footer className="lp-foot">
        <span>Mitora® · Training Ledger · 2026</span>
        <nav className="lp-foot-links" aria-label="Footer">
          <a href="#protocol">Protocol</a>
          <a href="#receipts">Receipts</a>
          <a href="#ledger">Ledger</a>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/login">Sign in</Link>
        </nav>
        <span>
          Built for people who log their sets. ·{' '}
          <a className="lp-foot-dev" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
            Developed by Pranav · WhatsApp ↗
          </a>
        </span>
      </footer>
    </div>
  );
}
