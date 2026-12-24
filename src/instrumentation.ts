import type { Instrumentation } from 'next';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { ensureSchema } = await import('./lib/db');
    await ensureSchema();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const { reportServerError } = await import('./lib/monitoring');
  await reportServerError(error, {
    source: 'next-request',
    routePath: request.path,
    method: request.method,
    routerKind: context.routerKind,
    routeType: context.routeType,
    renderSource: context.renderSource,
  });
};
