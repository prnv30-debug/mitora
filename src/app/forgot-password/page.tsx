import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthFrame } from '@/components/auth-frame';
import { WHATSAPP_URL } from '@/lib/contact';
import { isEmailConfigured } from '@/lib/email';
import { ForgotPasswordForm } from './forgot-form';

export const metadata: Metadata = {
  title: 'Forgot password',
  description: 'Request a Mitora password reset link.',
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  const configured = isEmailConfigured();
  return (
    <AuthFrame
      posterEyebrow="Lost the key? · Reset it"
      posterTitle={<>Locked out? <span className="accent">Not for long.</span></>}
      posterSub="Enter your account email and we'll send a single-use link to choose a new password. Links expire after 30 minutes and sign out every session."
      meta={['Single-use link', 'Expires in 30 min', 'Sessions signed out']}
      kicker="Account recovery"
      title="Forgot password"
      sub="We'll email you a link to choose a new one."
    >
      {configured ? (
        <ForgotPasswordForm />
      ) : (
        <div className="banner-error" role="status">
          Password reset email is not available right now. Contact{' '}
          <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">Pranav on WhatsApp</a>{' '}
          for help.
        </div>
      )}
      <p className="auth-alt">
        Remembered it? <Link href="/login">Sign in →</Link>
      </p>
    </AuthFrame>
  );
}
