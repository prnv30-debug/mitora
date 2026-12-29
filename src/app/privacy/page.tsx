import type { Metadata } from "next";
import { LegalLayout } from "@/components/legal-layout";
import { WHATSAPP_URL } from "@/lib/contact";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What Mitora stores, why, and how to delete it.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalLayout
      kicker="Legal · Last updated 20 December 2026"
      title="Privacy"
      accent="policy."
      lede="Mitora is a training ledger, not an ad network. This page says plainly what we store, why we store it, and how to get rid of it."
    >
      <h2>What we collect</h2>
      <ul>
        <li><strong>Account details</strong> — your name, email address, and a password hash (bcrypt; we never store your password).</li>
        <li><strong>Email verification and reset tokens</strong> — random single-use tokens stored only as SHA-256 hashes with an expiry timestamp; deleted when used or expired.</li>
        <li><strong>Training data</strong> — workspaces, blocks, prescriptions, sessions, set logs, notes, and invite codes you create.</li>
        <li><strong>Session cookie</strong> — one essential <code>mitora_session</code> cookie that keeps you signed in for 30 days.</li>
        <li><strong>Server logs</strong> — standard request logs kept by our hosting provider for security and debugging.</li>
      </ul>
      <p>
        We do not run advertising trackers, and we do not sell or rent personal
        data. Vercel Speed Insights records cookie-less, first-party page
        performance metrics (load and interaction timings) so we can keep the
        app fast; it does not build a profile of you.
      </p>

      <h2>Why we store it</h2>
      <p>
        Account details authenticate you. Training data exists to show your
        ledger, compute progression, and share blocks with coaches or athletes
        you invite. That is the whole purpose.
      </p>

      <h2>Where it lives</h2>
      <p>
        Data is stored in a managed PostgreSQL database (Neon) and served by
        Vercel. These providers process data on our behalf. When email
        verification or password reset is enabled, your email address and the
        message content are also sent to our email delivery provider (Resend or
        Brevo) solely to deliver that email. Connections to the app are
        encrypted with HTTPS.
      </p>

      <h2>Who can see it</h2>
      <p>
        You can see your own workspaces. If workspace invites are enabled,
        people you invite with an invite code can see the roster, assignments,
        and adherence stats inside that workspace. Anyone with your account
        password can sign in, so use a unique one. Do not put sensitive health
        information in session notes that you would not want a training partner
        to read.
      </p>

      <h2>How to delete it</h2>
      <p>
        Open <strong>Settings</strong> inside the app and use the delete-account
        control. It removes your account, sessions, and any workspaces you own
        (including their blocks and logs) immediately. If you are a member of
        someone else&apos;s workspace, your membership and sessions are removed
        too. If you cannot sign in, message us on{' '}
        <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp</a>{' '}
        from the email address on the account and we will delete it.
      </p>

      <h2>Your choices</h2>
      <p>
        You can update your training data at any time in the app, clear your
        session by signing out, or request a copy of your data via WhatsApp. We
        will respond within a reasonable period.
      </p>

      <h2>Children</h2>
      <p>
        Mitora is intended for people aged 18 or older, or younger athletes
        under the supervision of a parent or coach. We do not knowingly collect
        data from children without that supervision.
      </p>

      <h2>Changes</h2>
      <p>
        If this policy changes materially, we will update the date at the top
        of this page. Continued use after a change means you accept the updated
        policy.
      </p>

      <h2>Contact</h2>
      <p>
        Questions or deletion requests: message Pranav on{' '}
        <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>.
      </p>
    </LegalLayout>
  );
}
