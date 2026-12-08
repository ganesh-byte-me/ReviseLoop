import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLambdaHandler } from '../backend/lambda.mjs';

test('Lambda uses the JWT subject and DynamoDB conditional writes across independent invocations', async () => {
  const rows = new Map();
  const key = attributes => attributes.owner.S + '/' + attributes.id.S;
  const dynamo = {
    async send(command) {
      const input = command.input;
      assert.equal(input.TableName, 'TaskTable');
      if (command.constructor.name === 'QueryCommand') {
        assert.equal(input.KeyConditionExpression, '#owner = :owner');
        const owner = input.ExpressionAttributeValues[':owner'].S;
        return { Items: [...rows.values()].filter(item => item.owner.S === owner) };
      }
      if (command.constructor.name === 'GetItemCommand') return { Item: rows.get(key(input.Key)) };
      assert.equal(command.constructor.name, 'PutItemCommand');
      const rowKey = key(input.Item);
      const previous = rows.get(rowKey);
      if (input.ConditionExpression === 'attribute_not_exists(id)') assert.equal(previous, undefined);
      else if (previous?.version.N !== input.ExpressionAttributeValues[':version'].N) {
        throw Object.assign(new Error('Write conflict'), { name: 'ConditionalCheckFailedException' });
      }
      rows.set(rowKey, input.Item);
      return {};
    },
  };

  const owner = randomUUID();
  const other = randomUUID();
  const id = randomUUID();
  async function call(method, path, claims, body) {
    // Each session or cold start creates an independent handler over the same store.
    const handler = createLambdaHandler(dynamo, { tableName: 'TaskTable', clientId: 'app-client' });
    const result = await handler({
      requestContext: { authorizer: { jwt: { claims } }, http: { method } },
      rawPath: '/tasks' + path, body: JSON.stringify(body),
    });
    return { status: result.statusCode, data: JSON.parse(result.body) };
  }

  const alice = { sub: owner, token_use: 'access', client_id: 'app-client' };
  const bob = { ...alice, sub: other };
  assert.equal((await call('GET', '', undefined)).status, 401);
  assert.equal((await call('GET', '', { ...alice, token_use: 'id' })).status, 401);
  assert.equal((await call('GET', '', { ...alice, client_id: 'other-client' })).status, 401);
  assert.equal((await call('POST', '', alice, { id, title: 'Private card', owner: other })).status, 201);
  assert.deepEqual((await call('GET', '', bob)).data, []);
  assert.equal((await call('POST', '/' + id + '/move', bob, { stage: 1, version: 0 })).status, 404);
  const request = () => call('POST', '/' + id + '/advance', alice, { stage: 1, version: 0, timeZone: 'UTC' });
  assert.deepEqual((await Promise.all([request(), request()])).map(result => result.status).sort(), [200, 409]);
  const [saved] = (await call('GET', '', alice)).data;
  assert.equal(saved.canUndo, true);
  assert.equal(saved.movements.length, 1);
  assert.equal(rows.size, 1);
  const undone = await call('POST', '/' + id + '/undo', alice, { version: saved.version });
  assert.equal(undone.data.stage, 0);
  assert.equal(undone.data.due, null);
  assert.equal(undone.data.history.length, 0);
});
