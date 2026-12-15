// Client-side session tokens held strictly in JS memory (never localStorage/sessionStorage)

let erpToken: string | null = null;
let workerToken: string | null = null;

export function setErpBearerToken(token: string | null) {
  erpToken = token;
}

export function getErpBearerToken(): string | null {
  return erpToken;
}

export function setWorkerBearerToken(token: string | null) {
  workerToken = token;
}

export function getWorkerBearerToken(): string | null {
  return workerToken;
}

export async function erpFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (erpToken) {
    headers.set('Authorization', `Bearer ${erpToken}`);
  }
  return fetch(input, { ...init, headers });
}

export async function workerFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (workerToken) {
    headers.set('Authorization', `Bearer ${workerToken}`);
  }
  return fetch(input, { ...init, headers });
}
