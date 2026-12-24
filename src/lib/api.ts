/**
 * Same-origin API fetch wrapper backed strictly by Better Auth HttpOnly session cookies.
 * Never attaches spoofable user-ID headers or reads authentication tokens from browser storage.
 */
export function apiFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const modifiedInit: RequestInit = {
    ...(init || {}),
    credentials: "include",
  };
  return fetch(input, modifiedInit);
}
