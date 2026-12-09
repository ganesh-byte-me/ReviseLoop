import { DynamoDBClient, GetItemCommand, TransactWriteItemsCommand } from '@aws-sdk/client-dynamodb';
import { RequestError } from './domain.mjs';

export const usernamePattern = /^[a-z0-9][a-z0-9_.-]{2,29}$/;
export const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normalize = value => typeof value === 'string' ? value.trim().toLowerCase() : '';

export function identityDirectory(dynamo, table) {
  const key = (kind, value) => ({ owner: { S: 'auth#' + kind }, id: { S: value } });
  return {
    async find(kind, value) {
      const result = await dynamo.send(new GetItemCommand({
        TableName: table, Key: key(kind, value), ConsistentRead: true,
      }));
      return result.Item?.identity?.S;
    },
    async reserve(identity, email, username) {
      const entries = [['email', email], ...(username ? [['username', username]] : [])];
      await dynamo.send(new TransactWriteItemsCommand({
        TransactItems: entries.map(([kind, value]) => ({
          Put: {
            TableName: table,
            Item: { ...key(kind, value), identity: { S: identity }, email: { S: email } },
            ConditionExpression: 'attribute_not_exists(id) OR (#identity = :identity AND #email = :email)',
            ExpressionAttributeNames: { '#identity': 'identity', '#email': 'email' },
            ExpressionAttributeValues: { ':identity': { S: identity }, ':email': { S: email } },
          },
        })),
      }));
    },
  };
}

export function createPreSignup(directory) {
  return async event => {
    const { triggerSource, userName, request } = event;
    const attributes = request.userAttributes;
    const email = normalize(attributes.email);
    const federated = triggerSource === 'PreSignUp_ExternalProvider';
    const administrator = triggerSource === 'PreSignUp_AdminCreateUser';
    if (administrator && !email) return event;
    if (!emailPattern.test(email) || email.length > 254 ||
        (!federated && !administrator && !usernamePattern.test(userName)) ||
        (federated && attributes.email_verified !== 'true')) {
      throw new Error('This registration could not be verified.');
    }
    try {
      await directory.reserve(userName, email, federated ? undefined : normalize(userName));
    } catch (error) {
      if (error.name === 'TransactionCanceledException' &&
          error.CancellationReasons?.some(reason => reason.Code === 'ConditionalCheckFailed')) {
        throw new Error('An account already uses these details. Sign in using the original method.');
      }
      console.error('Identity reservation failed', error.name);
      throw new Error('Registration is temporarily unavailable.');
    }
    return event;
  };
}

export const preSignup = createPreSignup(identityDirectory(new DynamoDBClient({}), process.env.TASKS_TABLE));

export function readText(value, limit, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    throw new RequestError(400, 'Enter a valid ' + label + '.');
  }
  return value;
}
