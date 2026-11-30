# US-005 — Manually test three client authentication methods

This local evaluation uses one confidential client per server. It adds no agent-specific identity or production-readiness guarantee. The wallet-authorized CLI can manage selected owned clients; an application's machine token can manage only its own registration.

## 1. Prepare an isolated local server

Run commands from this repository's US-005 checkout in Bash. Use Node 22.22+
(Node 22), installed dependencies (`npm ci` if needed), and a test Ethereum
Mainnet wallet in your browser. Wallet signatures do not require a payment.
This guide tests the local branch, not an assumed deployed version.

Run `npm run build` first: the backend serves the built frontend. Terminal A
will run the server; Terminal B will run registration and test commands.

| Method | What authenticates the client at the token endpoint | Local credential |
|---|---|---|
| `client_secret_basic` | HTTP Basic authorization header | One-time client secret |
| `client_secret_post` | Form fields `client_id` and `client_secret` | One-time client secret |
| `private_key_jwt` | Signed JWT assertion; server checks registered public JWKS | RSA private key; only public JWKS uploaded |

All three use `grant_type=client_credentials`. The auth method determines how
the application proves its identity; the owner's approval determines its permissions.
Do not enable shell tracing (`set -x`) or paste credential/token file contents into chat.


Use Node and dependencies from docs/DEVELOPMENT.md. Existing databases are not migrated. The repository's ordinary data/walletgate.sqlite is used by a deployed service and must not be reset for this walkthrough. Create a separate disposable local environment:

```bash
US005_DIR=$(mktemp -d)
chmod 700 "$US005_DIR"
printf 'Terminal B: export US005_DIR=%q\n' "$US005_DIR"
node --import tsx scripts/init-database.ts --database "$US005_DIR/walletgate.sqlite"
DATABASE_PATH="$US005_DIR/walletgate.sqlite" TRUSTED_ORIGIN=http://localhost:3205 PORT=3205 NODE_ENV=development BETTER_AUTH_SECRET="$(openssl rand -hex 32)" node --import tsx backend/index.ts
```

Keep Terminal A open. In Terminal B, run the `export US005_DIR=/tmp/...` line printed by Terminal A, then authorize the existing CLI:

```bash
export US005_ORIGIN=http://localhost:3205
US005_STATE="$US005_DIR/cli"
npm run cli -- login --origin "$US005_ORIGIN" --state-dir "$US005_STATE" --no-open
```

Open the printed authorization URL, sign in with the wallet and explicitly select registration permission. A remote/headless operator can use the existing `login --device` alternative. The CLI receives its own revocable wallet delegation; it does not receive implicit management access to newly registered applications.

## 2. Register one disposable application for each method

Run all three registration commands below, one at a time. In Terminal B, use
`export US005_DIR=/tmp/...` printed by Terminal A before running the login above.
For a server on another Linux host, forward port 3205 to your browser machine
(for example `ssh -L 3205:localhost:3205 HOST`) and use the forwarded localhost
origin consistently. Keep browser, server and CLI on the same configured origin.

For each approval:

1. Open the printed approval URL and complete wallet sign-in if requested.
2. Verify the application name, auth method, redirect set and requesting CLI context.
3. Confirm all operation checkboxes start unchecked. Select **read**, **update**
   and **delete**, then approve. The CLI's requested operations do not preapprove them.
4. Expect successful creation with a distinct `application.clientId`. Copy only
   that public client ID. Secret files must be created only for Basic and Post.



Choose one method for each server. Every create command prints an application-specific approval URL and waits up to the existing five-minute approval window. Open it with the owner wallet, review the application/method/redirects and choose operations. All operations start unchecked, even when requested by the command. Approve registration; only that exact registration and selected subset can use its IAT.

Basic authentication, combined with ordinary OIDC sign-in:

```bash
npm run cli -- create --machine --oidc --name 'Server Basic' --redirect https://rp.example/callback --auth-method client_secret_basic --self-operation read --self-operation update --self-operation delete --state-dir "$US005_STATE" --secret-file "$US005_DIR/basic-secret.json"
```

Form-body authentication, Client Credentials only:

```bash
npm run cli -- create --machine --name 'Server Post' --auth-method client_secret_post --self-operation read --self-operation update --self-operation delete --state-dir "$US005_STATE" --secret-file "$US005_DIR/post-secret.json"
```

Private-key authentication: generate keys locally; upload only the public JWKS. Keep the private key in protected storage and never commit it.

```bash
US005_DIR="$US005_DIR" node --input-type=module <<'JS'
import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
writeFileSync(join(process.env.US005_DIR,'private.pem'),privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600,flag:'wx'});
writeFileSync(join(process.env.US005_DIR,'public.json'),JSON.stringify({keys:[{...publicKey.export({format:'jwk'}),kid:'server-key',alg:'RS256'}]}),{mode:0o600,flag:'wx'});
JS
npm run cli -- create --machine --name 'Server Key' --auth-method private_key_jwt --jwks-file "$US005_DIR/public.json" --self-operation read --self-operation update --self-operation delete --state-dir "$US005_STATE"
```

Save each returned application.clientId. Secret-based clients receive one secret saved to the protected --secret-file (0600), not printed. Key-based clients receive no secret. Lost response/secret recovery follows the existing registration request-ID reconciliation policy; plaintext secrets are never redisclosed. Credential rotation is deferred: owner-authorized deletion and replacement creates a different client ID.

Record the public IDs in Terminal B, replacing the three placeholders:

```bash
export BASIC_ID='REPLACE_WITH_BASIC_CLIENT_ID'
export POST_ID='REPLACE_WITH_POST_CLIENT_ID'
export KEY_ID='REPLACE_WITH_KEY_CLIENT_ID'
```

If approval expires, start a new create attempt. If a secret response is lost,
follow the request-ID reconciliation policy; do not expect redisclosure of a secret.

## 3. Exchange each credential for a machine token

The endpoint is POST /api/auth/oauth2/token, form encoded. Required grant is client_credentials and required resource is urn:walletgate:self-management. Supported operation scopes are clients:read, clients:update and clients:delete. Omit scope to receive all currently approved machine operations; requesting any unapproved scope fails rather than partially granting it. No approved operations means issuance is denied.

Save this helper to the disposable directory; it passes only file paths/client IDs on the command line and writes tokens privately instead of printing them:

```bash
cat > "$US005_DIR/exchange.mjs" <<'JS'
import { readFileSync,writeFileSync } from 'node:fs';
import { randomUUID,sign } from 'node:crypto';
const [origin,method,credentialFile,outputFile,clientId,scope]=process.argv.slice(2);
const headers={'content-type':'application/x-www-form-urlencoded'};
const form=new URLSearchParams({grant_type:'client_credentials',resource:'urn:walletgate:self-management'});
if(scope!==undefined)form.set('scope',scope);
if(method==='private_key_jwt'){
  if(!clientId || clientId.startsWith('REPLACE_WITH_'))throw new Error('Set KEY_ID to the application.clientId returned by Server Key registration before exchanging its token.');
  const enc=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const now=Math.floor(Date.now()/1000);
  const unsigned=enc({alg:'RS256',kid:'server-key'})+'.'+enc({iss:clientId,sub:clientId,aud:origin+'/api/auth/oauth2/token',iat:now,exp:now+60,jti:randomUUID()});
  form.set('client_id',clientId);
  form.set('client_assertion_type','urn:ietf:params:oauth:client-assertion-type:jwt-bearer');
  form.set('client_assertion',unsigned+'.'+sign('RSA-SHA256',Buffer.from(unsigned),readFileSync(credentialFile)).toString('base64url'));
}else{
  const credentials=JSON.parse(readFileSync(credentialFile,'utf8'));
  if(method==='client_secret_basic')headers.authorization='Basic '+Buffer.from(credentials.client_id+':'+credentials.client_secret).toString('base64');
  else if(method==='client_secret_post'){form.set('client_id',credentials.client_id);form.set('client_secret',credentials.client_secret);}
  else throw new Error('Unsupported method');
}
const response=await fetch(origin+'/api/auth/oauth2/token',{method:'POST',headers,body:form,redirect:'error'});
if(!response.ok){
  const failure=await response.json().catch(()=>({}));
  const codes=['invalid_request','invalid_client','unauthorized_client','invalid_scope','invalid_target','invalid_grant','unsupported_grant_type'];
  const code=codes.includes(failure.error)?failure.error:'unrecognized_error';
  throw new Error('Token request failed with HTTP '+response.status+' ('+code+'). Check the configured origin, registered client ID/auth method, public JWKS and owner-approved permissions.');
}
const tokens=await response.json();
writeFileSync(outputFile,JSON.stringify(tokens),{mode:0o600,flag:'wx'});
const claims=JSON.parse(Buffer.from(tokens.access_token.split('.')[1],'base64url').toString());
console.log(JSON.stringify({saved:true,token_type:tokens.token_type,expires_in:tokens.expires_in,scope:tokens.scope,has_refresh:!!tokens.refresh_token,has_id:!!tokens.id_token,sub:claims.sub,reference_id:claims.reference_id,aud:claims.aud,lifetime:claims.exp-claims.iat}));
JS
node "$US005_DIR/exchange.mjs" "$US005_ORIGIN" client_secret_basic "$US005_DIR/basic-secret.json" "$US005_DIR/basic-token.json"
node "$US005_DIR/exchange.mjs" "$US005_ORIGIN" client_secret_post "$US005_DIR/post-secret.json" "$US005_DIR/post-token.json"
node "$US005_DIR/exchange.mjs" "$US005_ORIGIN" private_key_jwt "$US005_DIR/private.pem" "$US005_DIR/key-token.json" "$KEY_ID"
```

Each JWT lasts exactly 900 seconds, has application client ID as sub and a server-derived wallet reference_id, and supplies no refresh token. Obtain a fresh token using the same method; private-key assertions need a fresh jti. Reusing an assertion fails. A combined client's ordinary OIDC user tokens remain wallet-subject tokens and cannot substitute for management JWTs.

Expected for **each** exchange: HTTP success, `token_type` Bearer,
`expires_in` and `lifetime` 900, all three approved `clients:*` scopes, no refresh
or ID token, `sub` matching that application's client ID, your lowercase owner
wallet in `reference_id`, and audience `urn:walletgate:self-management`.
The helper prints selected claims for inspection; decoding alone does not verify
JWT signatures. Successful authenticated API calls below exercise server validation.

Token files use exclusive creation. For another exchange, choose a new output
filename rather than overwriting a token needed for the revocation comparison.
A fresh invocation generates a fresh private-key assertion and `jti`.

## 4. Test read/update and cross-client isolation

Save this helper in Terminal B. It reads tokens from disk, prints only HTTP status,
and exits unsuccessfully when the expected status differs. It never prints secrets,
JWTs or returned application configuration.

```bash
cat > "$US005_DIR/request.mjs" <<'JS'
import {readFileSync} from 'node:fs';
const [origin,tokenFile,method,path,expected,name,confirmId]=process.argv.slice(2);
const {access_token}=JSON.parse(readFileSync(tokenFile,'utf8'));
const headers={authorization:'Bearer '+access_token,'content-type':'application/json'};
if(confirmId)headers['x-walletgate-confirm-delete']=confirmId;
const body=method==='PATCH'?{name,redirectUris:tokenFile.includes('basic-')?['https://rp.example/updated']:[]}:undefined;
const response=await fetch(origin+path,{method,headers,body:body?JSON.stringify(body):undefined,redirect:'error'});
console.log(JSON.stringify({method,path,status:response.status,expected:Number(expected)}));
if(response.status!==Number(expected))process.exitCode=1;
JS
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/basic-token.json" GET "/api/applications/$BASIC_ID" 200
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/post-token.json" GET "/api/applications/$POST_ID" 200
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/key-token.json" GET "/api/applications/$KEY_ID" 200
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/basic-token.json" PATCH "/api/applications/$BASIC_ID" 200 'Updated Basic Server'
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/post-token.json" PATCH "/api/applications/$POST_ID" 200 'Updated Post Server'
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/key-token.json" PATCH "/api/applications/$KEY_ID" 200 'Updated Key Server'
```

Expect all six calls to return 200. Check the names in the owner's browser client
permission list after reload. Basic retains a nonempty HTTPS redirect set because
it also supports OIDC; machine-only Post and Key may keep empty redirects.

Now try a sibling client and a global list with each token:

```bash
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/basic-token.json" GET "/api/applications/$POST_ID" 404
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/post-token.json" GET "/api/applications/$KEY_ID" 404
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/key-token.json" GET "/api/applications/$BASIC_ID" 404
for method in basic post key; do
  node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/$method-token.json" GET /api/applications 404
done
```

Expected: every call above is denied with 404, even though all clients share an
owner wallet. A machine token cannot list or manage sibling applications.

## 5. Check wrong authentication methods and signatures

Send the Basic registration using Post, and the Post registration using Basic:

```bash
node "$US005_DIR/exchange.mjs" "$US005_ORIGIN" client_secret_post "$US005_DIR/basic-secret.json" "$US005_DIR/should-not-exist-basic.json"
node "$US005_DIR/exchange.mjs" "$US005_ORIGIN" client_secret_basic "$US005_DIR/post-secret.json" "$US005_DIR/should-not-exist-post.json"
```

Expected: both commands fail with a non-2xx token response and no token file.
These are intentional negative cases; continue only after confirming rejection.

Generate an unrelated private key without changing the registered public JWKS:

```bash
node --input-type=module - "$US005_DIR/wrong-private.pem" <<'JS'
import {generateKeyPairSync} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
writeFileSync(process.argv[2],privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600,flag:'wx'});
JS
node "$US005_DIR/exchange.mjs" "$US005_ORIGIN" private_key_jwt "$US005_DIR/wrong-private.pem" "$US005_DIR/should-not-exist-key.json" "$KEY_ID"
```

Expected: signature authentication fails and no token file is created. The original
private key must still obtain a token when you use a new output filename.

## 6. Change/revoke permissions for each application


Open /#machine-authorizations on this local instance, sign in as owner, and review the client. Change the operation selection and explicitly approve it. Cancel a revocation to verify it preserves the selection; then confirm revoke.

Expected behavior: new tokens reflect permission changes. Revoking all approval denies new management tokens but does not delete the client or stop ordinary OIDC sign-in. Previously issued JWTs keep only their issued permissions until expiry, for at most 15 minutes. Reapproval does not expand old JWTs. Another wallet cannot see/edit your approvals. There is no inactivity or absolute authorization deadline.

For each application, first reduce approval to **read only** in the browser.
Repeat its exchange command from section 3, changing the output filename to
`basic-read-token.json`, `post-read-token.json` or `key-read-token.json`.
Expect only `clients:read`. Use that new file with the section 4 request helper:
GET its own registration must return 200; PATCH must be denied with 404 (the API intentionally uses “not found or not authorized”).
Request an unapproved scope explicitly (example for Basic):

```bash
node "$US005_DIR/exchange.mjs" "$US005_ORIGIN" client_secret_basic "$US005_DIR/basic-secret.json" "$US005_DIR/should-not-exist-scope.json" "$BASIC_ID" clients:update
```

Expected: HTTP 400; no token file. For Post and Key, repeat with their method,
credential file, client ID and distinct output paths.

Next revoke each application's approval in the browser. Confirm its exchange now
fails (use new output filenames). Try its original full-permission token from
section 3 before it expires: GET/PATCH still succeed under its issued scopes.
If 15 minutes have elapsed, an expired token must return 401 instead. Do not treat
immediate invalidation on permission revocation as the expected behavior.
Reapprove read/update/delete for all three and obtain fresh full-permission tokens
as `basic-delete-token.json`, `post-delete-token.json`, `key-delete-token.json`.

## 7. Confirm deletion and immediate cutoff

Only run this section against the three disposable registrations created here.
Try Basic deletion without confirmation first, then confirm it:

```bash
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/basic-delete-token.json" DELETE "/api/applications/$BASIC_ID" 400
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/basic-delete-token.json" DELETE "/api/applications/$BASIC_ID" 200 '' "$BASIC_ID"
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/basic-delete-token.json" GET "/api/applications/$BASIC_ID" 401
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/post-delete-token.json" GET "/api/applications/$POST_ID" 200
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/key-delete-token.json" GET "/api/applications/$KEY_ID" 200
```

Basic can no longer obtain new tokens. Repeat its section 3 exchange with a fresh
output filename and expect failure. Post and Key remain usable, proving isolation.
Delete those two and check their old tokens are immediately rejected:

```bash
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/post-delete-token.json" DELETE "/api/applications/$POST_ID" 200 '' "$POST_ID"
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/post-delete-token.json" GET "/api/applications/$POST_ID" 401
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/key-delete-token.json" DELETE "/api/applications/$KEY_ID" 200 '' "$KEY_ID"
node "$US005_DIR/request.mjs" "$US005_ORIGIN" "$US005_DIR/key-delete-token.json" GET "/api/applications/$KEY_ID" 401
```

Their new token exchanges must also fail. Already-issued OIDC ID tokens and external
application sessions are not retracted by deleting the client.

## 8. Record results and stop

Use this checklist for the actual human run; no cells are premarked as passing.

| Check | Basic | Post | Private key JWT |
|---|---|---|---|
| Correct unchecked approval and successful registration | Pending | Pending | Pending |
| Correct token claims/lifetime, no refresh token | Pending | Pending | Pending |
| Own read/update succeeds | Pending | Pending | Pending |
| Sibling/global access denied | Pending | Pending | Pending |
| Wrong method/signature rejected | Pending | Pending | Pending |
| Read-only approval constrains new token | Pending | Pending | Pending |
| Revocation denies new issuance; old token lasts until expiry | Pending | Pending | Pending |
| Deletion immediately invalidates tokens | Pending | Pending | Pending |

Record checkout revision (`git rev-parse HEAD`), date, browser/wallet, configured
origin, observed statuses and failures. Keep credentials and tokens out of results.
Stop Terminal A with Ctrl+C when finished. The disposable directory contains private
credentials; retain it only in protected local storage if you need to investigate.
This guide does not reset or change the deployed database. Automated test evidence
and remaining manual gaps are in [evidence.md](evidence.md); product status remains
QA_PASSED pending human review, PR/CI authorization and human merge acceptance.

## Agent execution results — 2026-11-30

All eight checklist rows above passed for Basic, Post and private-key JWT in an
agent-driven Chromium run against disposable local storage at
`http://localhost:3205`, revision `ec230eaadd61387e5b0f5a65cccf5718b5b13edf`.
The run used real CLI commands and the exact helpers from this guide. Browser
wallet signing used a simulated EIP-1193 provider with real test-wallet signatures.
The human-run cells above remain pending because this was an automated agent run.

Observed: 1 complete browser scenario passed with 85 recorded observations,
including 50 management API status assertions; 23 focused integration/CLI tests
also passed. Registration, claims, read/update, isolation, wrong credentials,
read-only permissions, cancellation/revocation and deletion/cutoff passed for
all three methods. Assertion replay, foreign-owner denial, old-token permission
snapshots after reapproval, and Basic OIDC sign-in after machine revocation also
passed. No product failures were observed.

Exact expiry was checked with mocked server time in the focused integration
suite; the browser run completed before its tokens expired. Physical wallet,
remote-host forwarding and human acceptance were not exercised. Full commands,
per-case statuses, logs, screenshots and runner limitations are recorded in
[evidence.md](evidence.md#requested-manual-checklist-execution--2026-11-30).
