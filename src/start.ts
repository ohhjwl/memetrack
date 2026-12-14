import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";

/**
 * Global middleware. Rate limits live in `src/lib/rate-limit.server.ts`, rules in
 * `src/lib/security-core.ts`.
 *
 * Declaring a start instance replaces TanStack Start's built-in CSRF check for server functions,
 * so it is added back here first: a server function only runs for a same-origin request.
 */
const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" });

/** Every request: pages, server function calls and /api routes, per caller. */
const requestLimit = createMiddleware().server(async ({ request, pathname, next }) => {
  const { limitRequest } = await import("./lib/rate-limit.server");
  const blocked = limitRequest(request, pathname);
  if (blocked) return blocked;
  return next();
});

/** Server functions that call slow or paid upstreams get a bucket of their own, by name. */
const functionLimit = createMiddleware({ type: "function" }).server(async ({ serverFnMeta, next }) => {
  const [{ limitFunction }, { getRequest, setResponseStatus, setResponseHeader }] = await Promise.all([
    import("./lib/rate-limit.server"),
    import("@tanstack/react-start/server"),
  ]);
  const blocked = limitFunction(getRequest(), serverFnMeta?.name);
  if (blocked) {
    setResponseStatus(429);
    setResponseHeader("Retry-After", String(blocked.wait));
    throw new Error(blocked.message);
  }
  return next();
});

export const startInstance = createStart(() => ({
  requestMiddleware: [csrf, requestLimit],
  functionMiddleware: [functionLimit],
}));
