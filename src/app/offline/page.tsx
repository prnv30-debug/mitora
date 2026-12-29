import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Offline",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main id="main" className="offline-page">
      <span className="brand-mark" aria-hidden="true">M</span>
      <p className="eyebrow">No connection</p>
      <h1 className="page-title">
        You are <span className="accent">offline.</span>
      </h1>
      <p className="page-sub">
        Mitora needs a connection to load your live ledger. Reconnect and try
        again. Your saved sessions stay safe on the server.
      </p>
      <a className="btn btn-primary" href="/today">Try again</a>
      <p className="hint">
        Mitora only caches this screen and static app files. It never stores
        your training data on the device for offline use.
      </p>
    </main>
  );
}
