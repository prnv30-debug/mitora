export const REST_ALERTS_KEY = 'mitora_rest_alerts';
export const REST_NOTIFICATION_ID = 4001;

export function restAlertsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(REST_ALERTS_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setRestAlertsEnabled(on: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REST_ALERTS_KEY, on ? '1' : '0');
  } catch {
    // Ignore storage failures.
  }
}

export type AlertPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export async function currentAlertPermission(): Promise<AlertPermission> {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (Capacitor.isNativePlatform()) {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const perm = await LocalNotifications.checkPermissions();
      return perm.display === 'granted' ? 'granted' : perm.display === 'denied' ? 'denied' : 'default';
    }
  } catch {
    // Fall through to web permissions.
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestRestAlertPermission(): Promise<AlertPermission> {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (Capacitor.isNativePlatform()) {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const perm = await LocalNotifications.requestPermissions();
      return perm.display === 'granted' ? 'granted' : perm.display === 'denied' ? 'denied' : 'default';
    }
  } catch {
    // Fall through to web permissions.
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}
