import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { chromium } from 'playwright';

test('cloud frontend onboarding, recovery, Google PKCE, and logout', { timeout: 30000 }, async t => {
  const origin = 'http://127.0.0.1:15177';
  const api = 'https://api.fixture.invalid';
  const cognito = 'https://cognito.fixture.invalid';
  const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '15177', '--strictPort'], {
    env: { ...process.env, VITE_API_URL: api, VITE_COGNITO_DOMAIN: cognito, VITE_CLIENT_ID: 'test-client' },
  });
  t.after(async () => { if (vite.exitCode === null && vite.signalCode === null) { vite.kill(); await once(vite, 'exit'); } });
  await new Promise((resolve, reject) => {
    const failed = () => reject(new Error('The auth test development server exited.'));
    vite.once('exit', failed);
    vite.stdout.on('data', value => { if (value.toString().includes('15177')) { vite.off('exit', failed); resolve(); } });
  });
  const browser = await chromium.launch({ executablePath: process.env.REVISE_BROWSER_PATH, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6500);
  const calls = [];
  const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization,content-type' };

  await page.route(api + '/**', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET,POST,OPTIONS' } });
    const path = new URL(request.url()).pathname;
    calls.push({ path, input: request.postDataJSON(), authorization: request.headers().authorization });
    const data = path === '/auth/providers' ? { google: true } : path === '/auth/username' ? { available: true } :
      path === '/auth/login' ? { accessToken: 'native-token' } : path === '/tasks' ? [] : {};
    await route.fulfill({ json: data, headers: cors });
  });
  let googleChallenge;
  await page.route(cognito + '/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/logout') return route.fulfill({ status: 302, headers: { location: origin + '/' } });
    if (url.pathname === '/oauth2/authorize') {
      assert.equal(url.searchParams.get('identity_provider'), 'Google');
      assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
      googleChallenge = url.searchParams.get('code_challenge');
      const query = new URLSearchParams({ code: 'google-fixture', state: url.searchParams.get('state') });
      return route.fulfill({ status: 302, headers: { location: origin + '/?' + query } });
    }
    const body = new URLSearchParams(request.postData());
    const { createHash } = await import('node:crypto');
    assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), googleChallenge);
    assert.equal(body.get('code'), 'google-fixture');
    return route.fulfill({ json: { access_token: 'google-token' }, headers: cors });
  });

  const field = name => page.getByLabel(name, { exact: true });
  const button = name => page.getByRole('button', { name, exact: true });

  await page.goto(origin + '/dashboard');
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, '#signin');
  await page.goto(origin);
  await page.getByRole('heading', { name: /Learn once\.\s*Revise smarter\.\s*Remember longer\./ }).waitFor();
  await page.getByRole('heading', { name: 'Make remembering part of the plan.' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.getByRole('button', { name: 'Today' }).click();
  await page.getByRole('heading', { name: 'Today', exact: true }).waitFor();
  await page.getByRole('link', { name: 'Get Started', exact: true }).first().click();
  await page.getByRole('heading', { name: 'Create your account' }).waitFor();
  await field('Full name').fill('Test Reader');
  await field('Username').fill('fixture-reader');
  await field('Email address').fill('reader@example.org');
  await page.getByText('Username available.').waitFor();
  await field('Password').fill('FixturePass!42');
  await field('Confirm password').fill('DifferentPass!42');
  await button('Create account').click();
  await page.getByRole('alert').getByText('The passwords do not match.').waitFor();
  await field('Confirm password').fill('FixturePass!42');
  await button('Create account').click();
  await page.getByRole('heading', { name: 'Verify your email' }).waitFor();
  await button('Resend code').click();
  await page.getByText('If a code can be sent', { exact: false }).waitFor();
  await field('Verification code').fill('123456');
  await button('Verify email').click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  await field('Password').fill('FixturePass!42');
  await button('Show password').click();
  assert.equal(await field('Password').getAttribute('type'), 'text');
  await button('Sign in').click();
  await page.getByRole('heading', { name: 'Revision board' }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/dashboard');
  await page.getByText('Total tasks', { exact: true }).waitFor();
  assert.equal(calls.find(call => call.path === '/tasks').authorization, 'Bearer native-token');
  await button('Sign out').click();
  await page.getByRole('heading', { name: /Learn once\.\s*Revise smarter\.\s*Remember longer\./ }).waitFor();
  await page.getByRole('link', { name: 'Sign in', exact: true }).first().click();
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByRole('heading', { name: 'Recover your account' }).waitFor();
  await field('Username or email address').fill('fixture-reader');
  await button('Send recovery code').click();
  await page.getByRole('heading', { name: 'Reset your password' }).waitFor();
  await field('Verification code').fill('654321');
  await field('Password').fill('NewFixture!42');
  await field('Confirm password').fill('NewFixture!42');
  await button('Reset password').click();
  await page.getByText('Password updated.').waitFor();
  assert.equal(calls.find(call => call.path === '/auth/reset').input.identifier, 'fixture-reader');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await button('Continue with Google').click();
  await page.getByRole('heading', { name: 'Revision board' }).waitFor();
  await page.getByText('Total tasks', { exact: true }).waitFor();
  assert.equal(calls.filter(call => call.path === '/tasks').at(-1).authorization, 'Bearer google-token');
  await button('Sign out').click();
  await page.getByRole('heading', { name: /Learn once\.\s*Revise smarter\.\s*Remember longer\./ }).waitFor();
});
