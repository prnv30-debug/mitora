import type { Metadata } from "next";
import Link from "next/link";
import { LegalLayout } from "@/components/legal-layout";
import { WHATSAPP_URL } from "@/lib/contact";

export const metadata: Metadata = {
  title: "Delete your account",
  description: "How to delete your Mitora account and training data.",
  alternates: { canonical: "/account-deletion" },
};

export default function AccountDeletionPage() {
  return (
    <LegalLayout
      kicker="Account · Data deletion"
      title="Delete your"
      accent="account."
      lede="You can delete your Mitora account and every piece of training data linked to it in a few steps. Deletion is immediate and permanent."
    >
      <h2>Delete from inside the app</h2>
      <ol>
        <li>Sign in to Mitora.</li>
        <li>Open <strong>Settings</strong>.</li>
        <li>Go to <strong>Danger zone</strong> and choose <strong>Delete my account</strong>.</li>
        <li>Type your account email and current password to confirm.</li>
      </ol>
      <p>
        You can open Settings directly at <Link href="/settings">/settings</Link> after signing in.
      </p>

      <h2>What is deleted</h2>
      <ul>
        <li>Your profile, email address, password hash, two-factor secrets, and recovery codes.</li>
        <li>All active sessions and outstanding sign-in, verification, and password-reset links.</li>
        <li>Your personal workspace, training blocks, plan activations, workout sessions, set logs, and notes.</li>
      </ul>
      <p>
        Deletion is permanent. We cannot restore an account after it is deleted.
        If you want a copy of your data first, open <strong>Settings</strong> and
        choose <strong>Export sets (CSV)</strong> before deleting.
      </p>

      <h2>If you cannot sign in</h2>
      <p>
        Message Pranav on{' '}
        <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>{' '}
        from the email address on the account, or tell us the account email and
        we will verify ownership and delete the account. We process deletion
        requests within 7 days, normally much sooner.
      </p>

      <h2>More details</h2>
      <p>
        See the <Link href="/privacy">Privacy Policy</Link> for what Mitora stores
        and why.
      </p>
    </LegalLayout>
  );
}
