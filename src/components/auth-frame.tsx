import type { ReactNode } from 'react';
import { WHATSAPP_URL } from '@/lib/contact';

export function AuthFrame({
  posterEyebrow,
  posterTitle,
  posterSub,
  meta,
  kicker,
  title,
  sub,
  children,
}: {
  posterEyebrow: string;
  posterTitle: ReactNode;
  posterSub: string;
  meta: string[];
  kicker: string;
  title: string;
  sub: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="auth">
      <section className="auth-poster">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span>
            <span className="brand-name">Mitora</span>
            <span className="brand-sub">Training Ledger · Est. 2026</span>
          </span>
        </div>

        <div>
          <p className="eyebrow" style={{ marginBottom: 20 }}>{posterEyebrow}</p>
          <h1 className="auth-poster-title">{posterTitle}</h1>
          <p className="auth-poster-sub">{posterSub}</p>
        </div>

        <div className="auth-meta">
          {meta.map((item) => (
            <span key={item}>{item}</span>
          ))}
        </div>
      </section>

      <section className="auth-form-side">
        <div className="auth-form-wrap">
          <p className="auth-kicker">{kicker}</p>
          <h2 className="auth-title">{title}</h2>
          <p className="auth-sub">{sub}</p>
          {children}
          <p className="auth-dev">
            Developed by{' '}
            <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
              Pranav · WhatsApp ↗
            </a>
          </p>
        </div>
      </section>
    </div>
  );
}
