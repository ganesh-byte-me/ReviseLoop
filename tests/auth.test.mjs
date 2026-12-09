import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createAuth } from '../backend/auth.mjs';
import { createPreSignup, identityDirectory } from '../backend/identity.mjs';

test('CloudFormation Google provider condition follows the EnableGoogle parameter', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');
  assert.match(template, /GoogleConfigured:\s*!Equals\s+\[!Ref EnableGoogle,\s*'true'\]/);
});

test('sign-up sends name and email to Cognito and never forces an existing alias', async () => {
  const commands = [];
  const auth = createAuth({
    cognito: { async send(command) { commands.push(command); return {}; } },
    directory: { find: async (kind, value) => kind === 'email' && value === 'reader@example.org' ? 'reader' : undefined },
    clientId: 'client', poolId: 'pool', google: false,
  });
  const call = (action, body) => auth(action, JSON.stringify(body));
  assert.equal((await call('register', { name: 'Reader', username: 'Reader', email: 'Reader@example.org', password: 'ValidFixture!42' })).status, 200);
  assert.equal(commands[0].input.Username, 'reader');
  assert.deepEqual(commands[0].input.UserAttributes, [{ Name: 'name', Value: 'Reader' }, { Name: 'email', Value: 'reader@example.org' }]);
  assert.equal((await call('verify', { identifier: 'Reader@example.org', code: '123456' })).status, 200);
  assert.equal(commands[1].input.Username, 'reader');
  assert.equal(commands[1].input.ForceAliasCreation, false);
  assert.deepEqual((await call('providers')).data, { google: false });
});

test('password and recovery actions resolve usernames and emails to the same Cognito identity', async () => {
  const commands = [];
  const auth = createAuth({
    cognito: { async send(command) {
      commands.push(command);
      if (command.constructor.name === 'InitiateAuthCommand') return { AuthenticationResult: { AccessToken: 'fixture-token' } };
      return {};
    } },
    directory: { find: async () => 'reader' }, clientId: 'client', poolId: 'pool',
  });
  for (const identifier of ['Reader', 'Reader@example.org']) {
    const result = await auth('login', JSON.stringify({ identifier, password: 'ValidFixture!42' }));
    assert.equal(result.data.accessToken, 'fixture-token');
    assert.equal(commands.at(-1).input.AuthParameters.USERNAME, 'reader');
  }
  await auth('forgot', JSON.stringify({ identifier: 'Reader@example.org' }));
  assert.equal(commands.at(-1).constructor.name, 'ForgotPasswordCommand');
  await auth('reset', JSON.stringify({ identifier: 'Reader', code: '123456', password: 'ValidFixture!42' }));
  assert.equal(commands.at(-1).constructor.name, 'ConfirmForgotPasswordCommand');
  assert.equal(commands.at(-1).input.Username, 'reader');
});

test('Cognito pre-sign-up rejects unverified Google email and refuses collisions without linking', async () => {
  const stored = new Map();
  const dynamo = { async send(command) {
    const items = command.input.TransactItems.map(value => value.Put.Item);
    const key = item => item.owner.S + '/' + item.id.S;
    if (items.some(item => stored.has(key(item)) && (stored.get(key(item)).identity.S !== item.identity.S || stored.get(key(item)).email.S !== item.email.S))) {
      throw Object.assign(new Error(), { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'ConditionalCheckFailed' }] });
    }
    for (const item of items) stored.set(key(item), item);
  } };
  const signup = createPreSignup(identityDirectory(dynamo, 'Tasks'));
  const event = (source, userName, email, emailVerified = 'true') => ({
    triggerSource: source, userName, request: { userAttributes: { email, email_verified: emailVerified } }, response: {},
  });
  const native = 'PreSignUp_SignUp';
  const google = 'PreSignUp_ExternalProvider';
  await signup(event(native, 'reader', 'Reader@example.org'));
  assert.equal(stored.size, 2);
  await assert.rejects(signup(event(google, 'Google_123', 'reader@example.org')), /original method/);
  await assert.rejects(signup(event(native, 'reader', 'second@example.org')), /original method/);
  await assert.rejects(signup(event(google, 'Google_456', 'third@example.org', 'false')), /verified/);
  await signup(event(google, 'Google_456', 'third@example.org'));
  assert.equal(stored.get('auth#email/third@example.org').identity.S, 'Google_456');
  assert.equal(stored.size, 3);
});
