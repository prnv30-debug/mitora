import { SITE_URL } from './site';

type EmailProvider = 'resend' | 'brevo';

type EmailConfig = {
  provider: EmailProvider;
  apiKey: string;
  from: string;
  fromName: string;
};

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

function emailConfig(): EmailConfig | null {
  const requested = (process.env.EMAIL_PROVIDER ?? '').trim().toLowerCase();
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasBrevo = Boolean(process.env.BREVO_API_KEY?.trim());
  let provider: EmailProvider | null = null;
  if (requested === 'resend' || requested === 'brevo') {
    provider = requested;
  } else if (!requested && hasResend !== hasBrevo) {
    provider = hasResend ? 'resend' : 'brevo';
  }
  if (!provider) return null;

  const apiKey =
    provider === 'resend' ? process.env.RESEND_API_KEY?.trim() : process.env.BREVO_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(from)) return null;
  const fromName =
    (process.env.EMAIL_FROM_NAME ?? 'Mitora')
      .replace(/[\r\n<>"]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'Mitora';
  return { provider, apiKey, from, fromName };
}

export function isEmailConfigured(): boolean {
  return emailConfig() !== null;
}

function safeHttpUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return raw.trim().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function emailSiteUrl(): string {
  const configured = process.env.EMAIL_SITE_URL?.trim();
  return (configured && safeHttpUrl(configured)) || safeHttpUrl(SITE_URL) || 'http://localhost:3000';
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

export async function sendEmail(message: MailMessage): Promise<boolean> {
  const config = emailConfig();
  if (!config) return false;

  const url =
    config.provider === 'resend'
      ? (process.env.RESEND_API_URL?.trim() || 'https://api.resend.com/emails')
      : (process.env.BREVO_API_URL?.trim() || 'https://api.brevo.com/v3/smtp/email');
  const headers: Record<string, string> =
    config.provider === 'resend'
      ? { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' }
      : { 'api-key': config.apiKey, 'Content-Type': 'application/json' };
  const body =
    config.provider === 'resend'
      ? {
          from: `${config.fromName} <${config.from}>`,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }
      : {
          sender: { name: config.fromName, email: config.from },
          to: [{ email: message.to }],
          subject: message.subject,
          htmlContent: message.html,
          textContent: message.text,
        };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error('[email] provider rejected message', config.provider, res.status);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[email] delivery request failed', config.provider, err instanceof Error ? err.name : 'unknown');
    return false;
  }
}
