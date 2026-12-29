import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthFrame } from '@/components/auth-frame';
import { getAuthUser } from '@/lib/auth';
import { isValidAuthToken } from '@/lib/email-auth';
import { VerifyEmailForm } from './verify-form';

export const metadata: Metadata = {
  title: 'Verify email',
  description: 'Confirm the email address on your Mitora account.',
  robots: { index: false, follow: false },
};

const tokenPattern = /^[A-Za-z0-9_-]{20,200}$/;

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; done?: string }>;
}) {
  const { token, done } = await searchParams;
  const completed = done === '1';
  const validToken = !completed && typeof token === 'string' && tokenPattern.test(token)
    && (await isValidAuthToken(token, 'verify'));
  const user = completed ? await getAuthUser() : null;

  return (
    <AuthFrame
      posterEyebrow={completed ? 'Inbox confirmed · Account ready' : 'One click · Address confirmed'}
      posterTitle={
        completed
          ? <>Email <span className="accent">confirmed.</span></>
          : <>Confirm your <span className="accent">email.</span></>
      }
      posterSub={
        completed
          ? 'Your email address is confirmed. Password recovery and account notices can reach you now.'
          : 'Confirm this address for your Mitora account. Verification links expire after 24 hours and work once.'
      }
      meta={['One-time link', 'Expires in 24 hours', 'No spam']}
      kicker={completed ? 'Email verified' : 'Email verification'}
      title={completed ? 'Email verified' : 'Verify email'}
      sub={
        completed
          ? 'Your Mitora account is ready to use.'
          : 'Confirm this address is yours.'
      }
    >
      {completed ? (
        <div className="banner-ok" role="status">
          Email verified. You can continue to your training ledger.
        </div>
      ) : validToken && token ? (
        <VerifyEmailForm token={token} />
      ) : (
        <div className="banner-error" role="alert">
          This verification link is invalid or has expired. Request a new one
          from Settings.
        </div>
      )}
      <p className="auth-alt">
        {completed ? (
          <Link href={user ? '/today' : '/login'}>
            {user ? 'Back to Today →' : 'Sign in →'}
          </Link>
        ) : (
          <>
            Wrong account? <Link href="/login">Sign in →</Link>
          </>
        )}
      </p>
    </AuthFrame>
  );
}
