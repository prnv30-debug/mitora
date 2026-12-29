import type { Metadata } from "next";
import { LegalLayout } from "@/components/legal-layout";
import { WHATSAPP_URL } from "@/lib/contact";

export const metadata: Metadata = {
  title: "Terms of Use",
  description: "The ground rules for using Mitora.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalLayout
      kicker="Legal · Last updated 18 December 2026"
      title="Terms of"
      accent="use."
      lede="Short version: use Mitora honestly, train safely, and don't break it for other people. The longer version is below."
    >
      <h2>The service</h2>
      <p>
        Mitora is a training ledger that helps you write a mesocycle, log
        sessions, and follow a double-progression protocol. It is provided free
        of charge as-is, and features may change or be removed.
      </p>

      <h2>Your account</h2>
      <p>
        Give accurate details, keep your password private, and be responsible
        for activity under your account. You must be 18 or older, or train
        under the supervision of a parent or coach. Tell us via{' '}
        <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp</a>{' '}
        if you believe your account has been accessed without permission.
      </p>

      <h2>Not medical advice</h2>
      <p>
        Mitora provides general training organization, not medical, clinical,
        or physiotherapy advice. Barbells are heavy and injury is possible.
        Consult a qualified professional before starting a program, especially
        with a pre-existing condition. Stop if something hurts and get it
        checked. You train at your own risk.
      </p>

      <h2>Your content</h2>
      <p>
        The blocks, notes, and logs you enter are yours. You grant us only the
        permission needed to store and display them to you and to people you
        invite into your workspaces. We do not sell your data.
      </p>

      <h2>Acceptable use</h2>
      <ul>
        <li>Do not attempt to access other accounts, workspaces, or data you were not invited to.</li>
        <li>Do not probe, overload, scrape, or disrupt the service or its infrastructure.</li>
        <li>Do not upload unlawful content or use session notes to harass anyone.</li>
        <li>If workspace invites are enabled, invite codes are for the people you intend to train with. Do not publish them publicly.</li>
      </ul>
      <p>
        We may suspend or remove accounts that break these rules or put other
        people&apos;s data at risk.
      </p>

      <h2>Availability and warranty</h2>
      <p>
        The service is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;
        without warranties of any kind, express or implied, including fitness
        for a particular purpose. We do not guarantee uninterrupted access or
        that data will never be lost. Keep your own record of anything critical.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the fullest extent permitted by law, Mitora and its developer are
        not liable for indirect, incidental, special, consequential, or
        punitive damages, or for lost profits, data, or gains, arising from
        your use of the service — including injury or training outcomes. The
        total liability for any claim is limited to the amount you paid us,
        which is zero.
      </p>

      <h2>Ending use</h2>
      <p>
        You can stop using Mitora at any time and delete your account from{' '}
        <strong>Settings</strong>. Deleting your account removes your workspaces
        and logs as described in the{' '}
        <a href="/privacy">Privacy Policy</a>.
      </p>

      <h2>Changes and governing law</h2>
      <p>
        We may update these terms; the date at the top will change. Continued
        use means you accept the update. These terms are governed by the laws
        of India, and disputes are subject to the courts of Kerala, India.
      </p>

      <h2>Contact</h2>
      <p>
        Questions: message Pranav on{' '}
        <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>.
      </p>
    </LegalLayout>
  );
}
