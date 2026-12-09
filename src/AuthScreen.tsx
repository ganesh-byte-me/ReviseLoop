import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { acceptAccessToken, ApiError, authRequest, signIn, type LoginResult } from './client';
import { Icon } from './Icon';
import './auth.css';

type Page = 'signin' | 'signup' | 'verify' | 'forgot' | 'reset' | 'new-password';
const passwordHint = 'At least 12 characters, including uppercase, lowercase, a number, and a symbol.';
const usernameRule = /^[a-z0-9][a-z0-9_.-]{2,29}$/;
const titles: Record<Page, string> = {
  signin: 'Sign in', signup: 'Create your account', verify: 'Verify your email',
  forgot: 'Recover your account', reset: 'Reset your password', 'new-password': 'Choose a new password',
};

function route() {
  const value = location.hash.slice(1);
  return value === 'signup' || value === 'forgot' || value === 'verify' ? value : 'signin';
}

function Password({ label = 'Password', name = 'password', fresh = false }: { label?: string; name?: string; fresh?: boolean }) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return <div className="auth-password-field">
    <label htmlFor={id}>{label}</label>
    <span className="auth-password">
      <input id={id} type={visible ? 'text' : 'password'} name={name} autoComplete={fresh ? 'new-password' : 'current-password'}
        maxLength={256} minLength={fresh ? 12 : undefined} required aria-describedby={fresh && name === 'password' ? 'password-hint' : undefined} />
      <button type="button" aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()} onClick={() => setVisible(!visible)}>{visible ? 'Hide' : 'Show'}</button>
    </span>
  </div>;
}

export function AuthScreen({ onSignedIn, oauthError }: { onSignedIn: () => Promise<void>; oauthError?: string }) {
  const [page, setPage] = useState<Page>(route);
  const [identity, setIdentity] = useState('');
  const [session, setSession] = useState('');
  const [google, setGoogle] = useState(false);
  const [pending, setPending] = useState('');
  const lock = useRef(false);
  const [error, setError] = useState(oauthError ?? '');
  const [info, setInfo] = useState('');
  const [username, setUsername] = useState('');
  const [availability, setAvailability] = useState('');
  const availabilityRequest = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    function onRoute() { setPage(route()); setError(''); setInfo(''); }
    window.addEventListener('hashchange', onRoute);
    authRequest<{ google: boolean }>('providers').then(result => setGoogle(result.google)).catch(() => {});
    return () => window.removeEventListener('hashchange', onRoute);
  }, []);
  useEffect(() => { heading.current?.focus(); }, [page]);

  function navigate(next: Page, message = '') {
    if (['signin', 'signup', 'verify', 'forgot'].includes(next)) history.replaceState(null, '', '/#' + next);
    setPage(next);
    setInfo(message);
    setError('');
  }

  function run(label: string, work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setPending(label);
    setError('');
    setInfo('');
    void work().catch((failure: unknown) => {
      if (failure instanceof ApiError && failure.code === 'verification-required') {
        navigate('verify', 'Enter your verification code, or request a new one.');
      } else setError(failure instanceof Error ? failure.message : 'Try again in a moment.');
    }).finally(() => { lock.current = false; setPending(''); });
  }

  async function checkUsername(value: string) {
    const normalized = value.trim().toLowerCase();
    if (!usernameRule.test(normalized)) return;
    const request = ++availabilityRequest.current;
    const result = await authRequest<{ available: boolean }>('username', { username: normalized });
    if (request === availabilityRequest.current) setAvailability(result.available ? 'Username available.' : 'That username is taken.');
    return result.available;
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (field: string) => String(form.get(field) ?? '');
    const account = value('identifier').trim() || identity;
    const password = value('password');
    const fresh = page === 'signup' || page === 'reset' || page === 'new-password';
    if (fresh && (password.length < 12 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) ||
      !/[0-9]/.test(password) || !/[^a-zA-Z0-9\s]/.test(password))) {
      setError(passwordHint);
      return;
    }
    if (fresh && password !== value('confirm')) {
      setError('The passwords do not match.');
      return;
    }
    setIdentity(account);
    run('form', async () => {
      if (page === 'signup') {
        const email = value('email').trim();
        await authRequest('register', { name: value('name'), email, username: value('username'), password });
        setIdentity(email);
        navigate('verify', 'Check your inbox for your six-digit code.');
      } else if (page === 'verify') {
        await authRequest('verify', { identifier: account, code: value('code') });
        navigate('signin', 'Email verified. You can now sign in.');
      } else if (page === 'forgot') {
        await authRequest('forgot', { identifier: account });
        navigate('reset', 'If a verified email is available for this account, Cognito will send a code.');
      } else if (page === 'reset') {
        await authRequest('reset', { identifier: account, code: value('code'), password });
        navigate('signin', 'Password updated. Sign in with your new password.');
      } else {
        const result = await authRequest<LoginResult>(page === 'new-password' ? 'new-password' : 'login', {
          identifier: account, password, ...(page === 'new-password' && { session }),
        });
        if ('challenge' in result) {
          setSession(result.session);
          navigate('new-password');
        } else {
          acceptAccessToken(result.accessToken);
          history.replaceState(null, '', '/');
          await onSignedIn();
        }
      }
    });
  }

  const signup = page === 'signup';
  const recovery = page === 'forgot';
  const codePage = page === 'verify' || page === 'reset';
  const fresh = signup || page === 'reset' || page === 'new-password';
  const entry = signup || page === 'signin';
  const busy = Boolean(pending);

  return <main className="auth-page">
    <section className="auth-panel" aria-labelledby="auth-title">
      <a href="/" className="brand"><span className="brand-icon"><Icon name="loop" size={20} /></span>Revise<span>Loop</span></a>
      <h1 id="auth-title" ref={heading} tabIndex={-1}>{titles[page]}</h1>
      {error && <p className="auth-message auth-error" role="alert">{error}</p>}
      {info && <p className="auth-message" role="status">{info}</p>}
      {entry && <>
        <button type="button" className="secondary auth-google" disabled={busy || !google} aria-describedby={!google ? 'google-status' : undefined}
          onClick={() => run('google', () => signIn('Google'))}><span aria-hidden="true">G</span>{pending === 'google' ? 'Connecting…' : 'Continue with Google'}</button>
        {!google && <p className="auth-small" id="google-status">Google sign-in is currently unavailable.</p>}
        <div className="auth-divider"><span>or</span></div>
      </>}
      <form key={page} className="auth-form" onSubmit={submit}>
        <fieldset disabled={busy}>
          {signup && <>
            <label>Full name<input name="name" autoComplete="name" maxLength={100} required /></label>
            <label>Username<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
              value={username} onChange={event => { setUsername(event.target.value); availabilityRequest.current++; setAvailability(''); }}
              minLength={3} maxLength={30} required pattern="[A-Za-z0-9][A-Za-z0-9_.\u002d]{2,29}" aria-describedby="username-status"
              onBlur={() => { void checkUsername(username).catch(() => {}); }} /></label>
            <p className="auth-small" id="username-status" aria-live="polite">{availability || '3–30 letters, numbers, dots, dashes, or underscores.'}</p>
            <label>Email address<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
          </>}
          {!signup && page !== 'new-password' && <label>Username or email address<input name="identifier" autoComplete="username" autoCapitalize="none"
            spellCheck={false} defaultValue={identity} maxLength={254} required /></label>}
          {codePage && <label>Verification code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>}
          {!recovery && page !== 'verify' && <Password fresh={fresh} />}
          {fresh && <>
            <p className="auth-small" id="password-hint">{passwordHint}</p>
            <Password label="Confirm password" name="confirm" fresh />
          </>}
          {page === 'signin' && <a className="auth-link auth-forgot" href="#forgot">Forgot password?</a>}
          <button className="primary auth-submit">{pending === 'form' ? 'Please wait…' : ({
            signup: 'Create account', signin: 'Sign in', verify: 'Verify email', forgot: 'Send recovery code',
            reset: 'Reset password', 'new-password': 'Set password',
          })[page]}</button>
          {codePage && <button type="button" className="auth-link"
            onClick={event => {
              const form = event.currentTarget.form;
              const account = String(form && new FormData(form).get('identifier') || '').trim();
              if (!account) { form?.reportValidity(); return; }
              setIdentity(account);
              run('resend', async () => {
                await authRequest(page === 'verify' ? 'resend' : 'forgot', { identifier: account });
                setInfo('If a code can be sent for this account, check your inbox.');
              });
            }}>{pending === 'resend' ? 'Sending…' : 'Resend code'}</button>}
        </fieldset>
      </form>
      <p className="auth-switch">{page === 'signin' ? <>Don’t have an account? <a href="#signup">Sign up</a></> :
        signup ? <>Already have an account? <a href="#signin">Sign in</a></> : <a href="#signin">Back to sign in</a>}</p>
      {page === 'signin' && <p className="auth-small auth-verification"><a href="#verify">Verify an existing account</a></p>}
    </section>
  </main>;
}
