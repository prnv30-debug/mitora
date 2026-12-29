import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthFrame } from '@/components/auth-frame';
import { isValidAuthToken } from '@/lib/email-auth';
import { ResetPasswordForm } from './reset-form';

export const metadata: Metadata = {
  title: 'Reset password',
  description: 'Choose a new Mitora password.',
  robots: { index: false, follow: false },
};

const tokenPattern = /^[A-Za-z0-9_-]{20,200}$/;

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const validToken = typeof token === 'string' && tokenPattern.test(token)
    && (await isValidAuthToken(token, 'reset'));

  return (
    <AuthFrame
      posterEyebrow="New key · Same ledger"
      posterTitle={<>Pick a new <span className="accent">password.</span></>}
      posterSub="Choose something unique, at least 10 characters. The reset link is single-use, expires after 30 minutes, and signs out every existing session."
      meta={['10+ characters', 'Single-use link', 'All sessions signed out']}
      kicker="Account recovery"
      title="Set new password"
      sub="Choose a new password for your Mitora account."
    >
      {validToken && token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <div className="banner-error" role="alert">
          This password reset link is invalid or has expired. Request a new one.
        </div>
      )}
      <p className="auth-alt">
        {validToken ? 'Link expired or already used? ' : ''}
        <Link href="/forgot-password">Request a new reset link →</Link>
      </p>
    </AuthFrame>
  );
}
