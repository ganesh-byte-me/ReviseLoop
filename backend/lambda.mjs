import {
  DynamoDBClient, GetItemCommand, PutItemCommand, QueryCommand, DeleteItemCommand,
} from '@aws-sdk/client-dynamodb';
import { createApi } from './api.mjs';

const key = (owner, id) => ({ owner: { S: owner }, id: { S: id } });

async function conditional(dynamo, command) {
  try {
    await dynamo.send(command);
    return true;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') return false;
    throw error;
  }
}

export function createLambdaHandler(dynamo, { tableName: TableName, clientId }) {
  const api = createApi({
    async list(owner) {
      const tasks = [];
      let cursor;
      do {
        const result = await dynamo.send(new QueryCommand({
          TableName, KeyConditionExpression: '#owner = :owner',
          ExpressionAttributeNames: { '#owner': 'owner' },
          ExpressionAttributeValues: { ':owner': { S: owner } }, ExclusiveStartKey: cursor,
          ConsistentRead: true,
        }));
        for (const item of result.Items ?? []) tasks.push(JSON.parse(item.task.S));
        cursor = result.LastEvaluatedKey;
      } while (cursor);
      return tasks;
    },
    async get(owner, id) {
      const result = await dynamo.send(new GetItemCommand({ TableName, Key: key(owner, id), ConsistentRead: true }));
      return result.Item && JSON.parse(result.Item.task.S);
    },
    put(owner, task, version) {
      return conditional(dynamo, new PutItemCommand({
        TableName,
        Item: { ...key(owner, task.id), task: { S: JSON.stringify(task) }, version: { N: String(task.version) } },
        ...(version === null
          ? { ConditionExpression: 'attribute_not_exists(id)' }
          : { ConditionExpression: 'version = :version', ExpressionAttributeValues: { ':version': { N: String(version) } } }),
      }));
    },
    remove(owner, id, version) {
      return conditional(dynamo, new DeleteItemCommand({
        TableName, Key: key(owner, id),
        ConditionExpression: 'version = :version', ExpressionAttributeValues: { ':version': { N: String(version) } },
      }));
    },
  });

  return async function handle(event) {
    const claims = event.requestContext?.authorizer?.jwt?.claims;
    const result = await api({
      owner: clientId && claims?.token_use === 'access' && claims.client_id === clientId ? claims.sub : null,
      method: event.requestContext?.http?.method,
      path: event.rawPath,
      body: event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body,
    });
    return {
      statusCode: result.status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify(result.data),
    };
  };
}

export const handler = createLambdaHandler(new DynamoDBClient({}), {
  tableName: process.env.TASKS_TABLE, clientId: process.env.COGNITO_CLIENT_ID,
});
