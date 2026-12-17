import type { Instrumentation } from "next";

// 17 Dec 2026: Next.js calls this for any error thrown while rendering a
// page or running a route that the route didn't catch itself. Routes that
// catch their own errors report through lib/api/respond.ts instead.
// Does nothing unless SENTRY_DSN is set (lib/monitoring/error-alerts.ts).
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError } = await import("@/lib/monitoring/error-alerts");
  await reportError(err, { path: request.path, method: request.method, where: context.routeType });
};
