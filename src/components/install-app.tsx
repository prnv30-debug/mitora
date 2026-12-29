'use client';

import { useState, useSyncExternalStore } from 'react';
import {
  canPromptInstall,
  isIOS,
  isNativeApp,
  isStandalone,
  promptInstall,
  subscribeInstall,
  wasInstalled,
} from '@/lib/pwa';

const noopSubscribe = () => () => {};
const serverFalse = () => false;

export function InstallApp() {
  const promptReady = useSyncExternalStore(subscribeInstall, canPromptInstall, serverFalse);
  const installed = useSyncExternalStore(subscribeInstall, wasInstalled, serverFalse);
  const ios = useSyncExternalStore(noopSubscribe, isIOS, serverFalse);
  const standalone = useSyncExternalStore(noopSubscribe, isStandalone, serverFalse);
  const native = useSyncExternalStore(noopSubscribe, isNativeApp, serverFalse);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onInstall() {
    setBusy(true);
    setMessage(null);
    try {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        setMessage('Mitora was installed on this device.');
      } else if (outcome === 'dismissed') {
        setMessage('Install cancelled. You can install it later from your browser menu.');
      } else {
        setMessage('Open your browser menu and choose Install app or Add to Home screen.');
      }
    } finally {
      setBusy(false);
    }
  }

  if (native) {
    return (
      <p className="hint" style={{ marginTop: 14 }}>
        Mitora is running as an installed app. Web updates arrive automatically when you open it.
      </p>
    );
  }

  if (standalone || installed) {
    return (
      <p className="hint" style={{ marginTop: 14 }}>
        Mitora is installed on this device. Updates arrive automatically when you open it.
      </p>
    );
  }

  if (promptReady) {
    return (
      <div className="install-block">
        <button type="button" className="btn btn-primary" onClick={onInstall} disabled={busy}>
          {busy ? 'Opening installer…' : 'Install Mitora'}
        </button>
        <p className="hint">
          Adds Mitora to your home screen or desktop. No app store account is needed.
        </p>
        {message && <div className="banner-ok" role="status">{message}</div>}
      </div>
    );
  }

  if (ios) {
    return (
      <div className="install-block">
        <p className="hint">
          On iPhone or iPad: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
          Mitora opens full screen and updates automatically.
        </p>
        {message && <div className="banner-ok" role="status">{message}</div>}
      </div>
    );
  }

  return (
    <div className="install-block">
      <p className="hint">
        Open your browser menu and choose <strong>Install app</strong> or{' '}
        <strong>Add to Home screen</strong>. Mitora opens full screen and updates automatically.
      </p>
      {message && <div className="banner-ok" role="status">{message}</div>}
    </div>
  );
}
