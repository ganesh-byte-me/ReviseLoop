import {
  CognitoIdentityProviderClient, AdminGetUserCommand, ConfirmForgotPasswordCommand,
  ConfirmSignUpCommand, ForgotPasswordCommand, InitiateAuthCommand,
  ResendConfirmationCodeCommand, RespondToAuthChallengeCommand, SignUpCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { RequestError } from './domain.mjs';
import { emailPattern, normalize, readText, usernamePattern } from './identity.mjs';

const password = input => readText(input.password, 256, 'password');
const identifier = input => readText(input.identifier, 254, 'username or email').trim();
const code = input => {
  const value = readText(input.code, 6, 'six-digit code').trim();
  if (!/^\d{6}$/.test(value)) throw new RequestError(400, 'Enter the six-digit code.');
  return value;
};

const messages = {
  UserNotConfirmedException: [403, 'Verify your email before signing in.', 'verification-required'],
  CodeMismatchException: [400, 'That code is incorrect. Check it and try again.'],
  ExpiredCodeException: [400, 'That code has expired. Request a new one.'],
  InvalidPasswordException: [400, 'Use at least 12 characters, including a capital letter, a lowercase letter, a number, and a symbol.'],
  PasswordHistoryPolicyViolationException: [400, 'Choose a password you have not used recently.'],
  UsernameExistsException: [409, 'An account already uses these details. Try signing in or resetting your password.'],
  UserLambdaValidationException: [409, 'These details could not be registered. Try signing in with your original method or try again.'],
  TooManyRequestsException: [429, 'Too many attempts. Wait a moment and try again.'],
  LimitExceededException: [429, 'Too many attempts. Wait a moment and try again.'],
  CodeDeliveryFailureException: [503, 'Cognito could not send a code right now. Try again later.'],
  InvalidParameterException: [400, 'Cognito could not use those details. Double-check the information and try again.'],
};

export function createAuth({ cognito, directory, clientId, poolId, google }) {
  async function resolve(value) {
    const lower = normalize(value);
    if (lower.includes('@')) return await directory.find('email', lower) ?? lower;
    return await directory.find('username', lower) ?? value;
  }

  return async (action, body) => {
    try {
      if (body?.length > 10000) throw new RequestError(400, 'The request is too large.');
      let input;
      try { input = JSON.parse(body || '{}'); }
      catch { throw new RequestError(400, 'Invalid request.'); }
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RequestError(400, 'Invalid request.');
      const execute = (Command, parameters) => cognito.send(new Command({ ClientId: clientId, ...parameters }));

      if (action === 'providers') return { status: 200, data: { google } };
      if (action === 'username') {
        const username = normalize(input.username);
        if (!usernamePattern.test(username)) throw new RequestError(400, 'Use 3–30 letters, numbers, dots, dashes, or underscores, starting with a letter or number.');
        if (await directory.find('username', username)) return { status: 200, data: { available: false } };
        try {
          await cognito.send(new AdminGetUserCommand({ UserPoolId: poolId, Username: username }));
          return { status: 200, data: { available: false } };
        } catch (error) {
          if (error.name !== 'UserNotFoundException') throw error;
          return { status: 200, data: { available: true } };
        }
      }
      if (action === 'register') {
        const name = readText(input.name, 100, 'full name').trim();
        const username = normalize(input.username);
        const email = normalize(input.email);
        if (!usernamePattern.test(username)) throw new RequestError(400, 'Choose a valid username.');
        if (email.length > 254 || !emailPattern.test(email)) throw new RequestError(400, 'Enter a valid email address.');
        await execute(SignUpCommand, {
          Username: username, Password: password(input),
          UserAttributes: [{ Name: 'name', Value: name }, { Name: 'email', Value: email }],
        });
        return { status: 200, data: {} };
      }

      if (!['verify', 'resend', 'forgot', 'reset', 'login', 'new-password'].includes(action)) {
        throw new RequestError(404, 'Authentication action not found.');
      }
      const username = await resolve(identifier(input));
      if (action === 'verify') {
        await execute(ConfirmSignUpCommand, { Username: username, ConfirmationCode: code(input), ForceAliasCreation: false });
      } else if (action === 'resend' || action === 'forgot') {
        try {
          await execute(action === 'forgot' ? ForgotPasswordCommand : ResendConfirmationCodeCommand, { Username: username });
        } catch (error) {
          if (!['UserNotFoundException', 'InvalidParameterException', 'NotAuthorizedException'].includes(error.name)) throw error;
        }
      } else if (action === 'reset') {
        await execute(ConfirmForgotPasswordCommand, { Username: username, ConfirmationCode: code(input), Password: password(input) });
      } else {
        const response = action === 'login'
          ? await execute(InitiateAuthCommand, {
            AuthFlow: 'USER_PASSWORD_AUTH', AuthParameters: { USERNAME: username, PASSWORD: password(input) },
          })
          : await execute(RespondToAuthChallengeCommand, {
            ChallengeName: 'NEW_PASSWORD_REQUIRED', Session: readText(input.session, 4096, 'sign-in session'),
            ChallengeResponses: { USERNAME: username, NEW_PASSWORD: password(input) },
          });
        if (response.ChallengeName === 'NEW_PASSWORD_REQUIRED') {
          return { status: 200, data: { challenge: 'new-password', session: response.Session } };
        }
        if (!response.AuthenticationResult?.AccessToken) {
          throw new RequestError(403, 'This account requires an additional sign-in step. Use Cognito hosted sign-in.');
        }
        return { status: 200, data: { accessToken: response.AuthenticationResult.AccessToken } };
      }
      return { status: 200, data: {} };
    } catch (error) {
      if (error instanceof RequestError) return { status: error.status, data: { message: error.message } };
      if (['NotAuthorizedException', 'UserNotFoundException', 'PasswordResetRequiredException'].includes(error.name)) {
        return { status: 401, data: { message: action === 'reset' || action === 'verify' ? 'That code could not be verified. Request a new one.' : 'Sign-in failed. Check your details or reset your password.' } };
      }
      const known = messages[error.name];
      if (known) return { status: known[0], data: { message: known[1], code: known[2] } };
      console.error('Cognito request failed', error.name);
      return { status: 503, data: { message: 'Authentication is temporarily unavailable. Try again.' } };
    }
  };
}

export function productionAuth(directory, env) {
  return createAuth({
    cognito: new CognitoIdentityProviderClient({}), directory, clientId: env.COGNITO_CLIENT_ID,
    poolId: env.COGNITO_POOL_ID, google: env.GOOGLE_ENABLED === 'true',
  });
}
