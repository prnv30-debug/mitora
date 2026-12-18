import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main" className="err-page">
      <p className="eyebrow">404 · Plate not found</p>
      <h1 className="err-title">
        The rack is <span className="accent">empty.</span>
      </h1>
      <p className="err-sub">
        That page isn&apos;t in the ledger. It may have been retired with an old
        block, or the link picked up a typo somewhere.
      </p>
      <div className="lp-cta">
        <Link href="/" className="btn btn-primary btn-lg">Back to home</Link>
        <Link href="/today" className="btn btn-lg">Open Today</Link>
      </div>
    </main>
  );
}
