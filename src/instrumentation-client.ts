import { reportClientError } from './lib/client-monitoring';

if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    if (event.error !== null && event.error !== undefined) {
      reportClientError(event.error, { source: 'window-error' });
    }
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportClientError(event.reason, { source: 'unhandled-rejection' });
  });
}
