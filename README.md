# ReviseLoop

ReviseLoop tracks expanding revision intervals on a six-column board. **Complete** and adjacent forward drags advance one stage. The destination is due 1, 4, 7, or 11 calendar days after the actual completion date in the browser's local timezone. To Do and Mastered have no deadline. Completing on schedule starting December 8, 2026 yields December 9, 13, 20, and 31. Completing Day 1 on December 10 instead makes Day 4 due December 14.

Confirm skips in either direction. A skip records the stages crossed. For a manual move into a dated stage, enter a due date unless a backward move can restore that stage's previous date. Returning to To Do clears the active schedule. **Undo** on the card restores the most recent movement even after reload and retains later edits to the title, notes, resource, and category.

**Today** shows unscheduled To Do cards separately from overdue, due, and upcoming revisions. Its counters and the Board use the same task list and refresh when you return to the app. The due buckets also roll over at local midnight.

## Local setup

Use Node.js 22.12 or later in the Node.js 22 release line.

```sh
npm ci
npm run dev
```

Open [the local board](http://127.0.0.1:5173). The local server binds to the loopback interface and runs as a single development user. One local server process writes cards atomically to `.reviseloop/tasks.json`. Cards survive server restarts and are available in every browser connected to that same server. The loopback-only development identity is shared by those browsers. Set `REVISE_DATA_DIR` to use a different data directory. Run `npm run dev:demo` to open a sample board with a separate data file under `.reviseloop/demo/`.

```sh
npm test
npm run build
npx playwright install chromium
npm run test:browser
npm ci --prefix backend
npm run test:cloud
```

Set `REVISE_BROWSER_PATH` to an installed Chrome executable to run the browser suite with that browser. The suite starts a loopback server on port 15173 and uses temporary task storage. The cloud suite exercises the Lambda handler with simulated API Gateway JWT claims and a mocked DynamoDB client.

## AWS and Vercel deployment

The cloud stack uses API Gateway HTTP API, Lambda, a DynamoDB task table, and Cognito Lite. Cognito signs in users through authorization code with PKCE. The API verifies the Cognito access token and keys every DynamoDB operation by the authenticated subject. Optimistic version checks and DynamoDB conditional writes protect against stale or repeated mutations. The dev server exercises the same API and transition code using a local file.

### Storage and migration

Locally, the store maps `local/<task-id>` to a task object. In DynamoDB, the partition key is the Cognito subject (`owner`) and the sort key is the task UUID (`id`). Each row stores the task JSON and a numeric optimistic-lock `version`. Cognito owns the account profile and credentials. The Lambda handler rejects requests without an access token for the configured client. Local mode has no account sign-in or cross-device user identity.

The task JSON includes card content, order, stage, due date, solved date, IANA timezone, and UTC creation, update, solve, and Mastered timestamps when known. It stores completion records and movement events together. An event records its ID, action, source and destination stages, due date, skipped stages, actual completion time when applicable, before and after workflow state, and undo time. A conditional write commits both the workflow and its event on the same item. The item size bounds the audit history on very heavily moved cards.

Existing cards load in the same format and keep their stored deadlines. The API recovers the latest legacy undo snapshot where available. Legacy versions did not record every manual move, so older missing events cannot be reconstructed. Future completions use expanding intervals. A read does not rewrite the original data. Before upgrading a local installation, stop the development server and back up its data directory. Restart the upgraded app against the same directory. Keep the backup if you need to roll back to the old application.

To migrate to a deployed stack after eligibility checks:

1. Take an offline copy of the local file and confirm which Cognito account owns those cards. Use its immutable user-pool `sub` as the target owner.
2. Inspect the backup and record each source UUID and its destination owner. Select only records belonging to that person. Keep the source UUID, version, deadline, task JSON, and any history. For each selected record, use an administrator-controlled DynamoDB `PutItem` with `owner` and `id` as strings, `task` as the original serialized JSON string, and `version` as a number. Use the condition `attribute_not_exists(id)` so retries or conflicts never overwrite a stored card. Handle collisions individually and record success per UUID.
3. Compare imported UUIDs, deadlines, and history against the backup before resuming editing. Verify that separate signed-in sessions for the same account see the records and a second user cannot see them. Keep the original backup and local data through verification.

### Cost and eligibility

Before creating anything, confirm the existing AWS account is an active **Free** plan using `aws freetier get-account-plan-state --region us-east-1`. Check remaining credits and the expiry, regional service permissions, and current account-level usage. Check that the chosen Vercel team is on Hobby and that the project is personal and non-commercial. If either account or any required service is ineligible, use the local board until an eligible account or region is available. [AWS Free Plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier.html) · [AWS service availability](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html) · [Vercel Hobby](https://vercel.com/docs/plans/hobby)

For a small pilot of 10,000 monthly API calls, direct Cognito sign-in for a handful of users, and a small task table, expected AWS cash charges are $0 while these services stay within the account's free allowances or eligible credits. Check the remaining allowances for API calls, shared DynamoDB capacity, Lambda compute, Cognito usage, CloudWatch logs, transfer, and the SAM artifact bucket before deployment.

The template uses 3 provisioned read and write units with no autoscaling, API throttling of 2 requests per second with a burst of 5, Cognito Lite with admin-created accounts, and three-day Lambda log retention. The budget sends an email alert when monthly costs before credits exceed $0.01. Verify the billing subscription if AWS requests it. Budget notifications and API throttling are not spending caps. Check shared quotas and usage before applying the stack. [DynamoDB pricing](https://aws.amazon.com/dynamodb/pricing/) · [Lambda pricing](https://aws.amazon.com/lambda/pricing/) · [API Gateway pricing](https://aws.amazon.com/api-gateway/pricing/) · [Cognito pricing](https://aws.amazon.com/cognito/pricing/) · [AWS Budgets](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/)

### Deploy after eligibility checks

1. In the eligible Vercel Hobby team, create a Vite project and identify its stable production origin, for example `https://your-reviseloop.vercel.app`. Use the exact origin for the cloud deployment. Vite builds to `dist`.
2. Run the verification commands above. Then set `REVISE_AWS_REGION` to a region verified for your account and prepare the stack with the AWS SAM CLI.

   ```sh
   sam validate --lint --region "$REVISE_AWS_REGION"
   sam build
   sam deploy --guided --region "$REVISE_AWS_REGION"
   ```

   Supply `FrontendOrigin` without a trailing slash, a unique `CognitoDomainPrefix`, and a billing contact as `BudgetEmail`. Leave `EnableReservedConcurrency` at its default unless the account has at least 102 units of unreserved Lambda concurrency and allows the setting. Review the change set before executing it. SAM uploads deployment artifacts to S3, so include artifact storage in the account check.
3. In Vercel, set the production variables `VITE_API_URL`, `VITE_COGNITO_DOMAIN`, and `VITE_CLIENT_ID` from the stack outputs, then deploy. The callback and logout URL are the production origin with a trailing slash.
4. Create users from the Cognito user pool console and give them their temporary credentials through your normal secure process. Verify sign-in, task persistence, and isolation from a second user before sharing the board.
5. Check Free Plan usage and the expiration date during the pilot. The CloudFormation stack retains the DynamoDB table and the user pool when deleted so you can explicitly decide when to remove user data.

No passwords or AWS credentials belong in the repository. The three Vite variables are public configuration values.
