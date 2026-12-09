export type Fields = { title: string; notes: string; resource: string; category: string };
export type Task = Fields & {
  id: string; stage: number; version: number; order: string | number;
  createdAt: string; solved: string | null; due: string | null;
  canUndo: boolean; priorStageDates: Partial<Record<number, string>>; history: unknown[];
};

const { VITE_API_URL, VITE_COGNITO_DOMAIN, VITE_CLIENT_ID } = import.meta.env;
const tokenKey = 'reviseloop.access';
const redirect = location.origin + '/';
export const cloud = Boolean(VITE_API_URL);
export const signedIn = () => Boolean(sessionStorage.getItem(tokenKey));

export async function signIn(provider?: 'Google') {
  const encode = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const state = crypto.randomUUID();
  const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  sessionStorage.setItem('reviseloop.oauth', JSON.stringify({ verifier, state, startedAt: Date.now() }));
  const params = new URLSearchParams({
    response_type: 'code', client_id: VITE_CLIENT_ID, redirect_uri: redirect,
    scope: 'openid', state, code_challenge: challenge, code_challenge_method: 'S256',
  });
  if (provider) params.set('identity_provider', provider);
  location.assign(VITE_COGNITO_DOMAIN + '/oauth2/authorize?' + params);
}

export function signOut() {
  sessionStorage.removeItem(tokenKey);
  const params = new URLSearchParams({ client_id: VITE_CLIENT_ID, logout_uri: redirect });
  location.assign(VITE_COGNITO_DOMAIN + '/logout?' + params);
}

export async function finishSignIn() {
  const params = new URLSearchParams(location.search);
  if (!cloud || (!params.has('code') && !params.has('error'))) return;
  history.replaceState(null, '', redirect);
  const raw = sessionStorage.getItem('reviseloop.oauth');
  sessionStorage.removeItem('reviseloop.oauth');
  const saved = JSON.parse(raw ?? 'null');
  if (!saved || saved.state !== params.get('state') || (saved.startedAt && Date.now() - saved.startedAt > 600000)) {
    throw new Error('That sign-in session expired. Please start again.');
  }
  if (!params.has('code')) throw new Error('Sign-in could not be completed. If you already have an account, use your original sign-in method.');
  const response = await fetch(VITE_COGNITO_DOMAIN + '/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: VITE_CLIENT_ID, redirect_uri: redirect,
      code: params.get('code')!, code_verifier: saved.verifier,
    }),
  });
  if (!response.ok) throw new Error('Sign-in could not be completed.');
  const { access_token } = await response.json();
  sessionStorage.setItem(tokenKey, access_token);
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}

export type LoginResult = { accessToken: string } | { challenge: 'new-password'; session: string };

export async function authRequest<T>(action: string, input: object = {}): Promise<T> {
  const response = await fetch(VITE_API_URL + '/auth/' + action, {
    method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.message ?? 'Authentication is temporarily unavailable. Try again.', data.code);
  return data;
}

export function acceptAccessToken(token: string) {
  sessionStorage.setItem(tokenKey, token);
}

export async function request<T>(path = '', method = 'GET', body?: object): Promise<T> {
  const token = sessionStorage.getItem(tokenKey);
  const response = await fetch((VITE_API_URL || '/api') + '/tasks' + path, {
    method,
    cache: 'no-store',
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(cloud && token && { Authorization: 'Bearer ' + token }),
    },
    body: body && JSON.stringify(body),
  });
  const data = await response.json();
  if (response.status === 401 && cloud) sessionStorage.removeItem(tokenKey);
  if (!response.ok) throw new ApiError(response.status, data.message ?? 'Try again in a moment.');
  return data;
}
