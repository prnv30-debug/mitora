'use client';

import { useState } from 'react';

export function InviteCopy({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="invite">
      <div>
        <div className="eyebrow" style={{ marginBottom: 8 }}>Invite code</div>
        <div className="invite-code">{code}</div>
      </div>
      <button type="button" className="btn" onClick={copy}>
        {copied ? 'Copied' : 'Copy code'}
      </button>
    </div>
  );
}
