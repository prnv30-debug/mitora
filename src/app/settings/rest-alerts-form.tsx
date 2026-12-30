'use client';

import { useEffect, useState } from 'react';
import {
  currentAlertPermission,
  requestRestAlertPermission,
  restAlertsEnabled,
  setRestAlertsEnabled,
  type AlertPermission,
} from '@/lib/rest-alerts';

export function RestAlertsForm() {
  const [enabled, setEnabled] = useState(true);
  const [permission, setPermission] = useState<AlertPermission>('default');

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setEnabled(restAlertsEnabled()));
    currentAlertPermission().then(setPermission).catch(() => {});
    return () => window.cancelAnimationFrame(frame);
  }, []);

  function toggle(on: boolean) {
    setEnabled(on);
    setRestAlertsEnabled(on);
  }

  return (
    <div className="stack" style={{ marginTop: 14 }}>
      <label className="row" style={{ gap: 10, alignItems: 'center', cursor: 'pointer' }}>
        <input type="checkbox" checked={enabled} onChange={(e) => toggle(e.target.checked)} />
        <span>Play a sound and vibrate when rest ends</span>
      </label>
      <div className="row" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        {permission !== 'granted' && permission !== 'unsupported' && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={async () => {
              const next = await requestRestAlertPermission();
              setPermission(next);
            }}
          >
            Enable rest notifications
          </button>
        )}
        <span className="hint">
          {permission === 'granted'
            ? 'Notifications are on for this device.'
            : permission === 'denied'
              ? 'Notifications are blocked. Allow them in your browser or device settings.'
              : permission === 'unsupported'
                ? 'This browser has no notification support. Sound and vibration still work in the app.'
                : 'Turn on notifications to get alerted when the app is in the background.'}
        </span>
      </div>
    </div>
  );
}
