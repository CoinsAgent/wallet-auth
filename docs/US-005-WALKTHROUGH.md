# US-005 — Application self-management walkthrough

This local evaluation uses one confidential client per server. It adds no agent-specific identity or production-readiness guarantee. The wallet-authorized CLI can manage selected owned clients; an application's machine token can manage only its own registration.

## Isolated setup

Use Node and dependencies from DEVELOPMENT.md. Existing databases are not migrated. The repository's ordinary data/walletgate.sqlite is used by a deployed service and must not be reset for this walkthrough. Create a separate disposable local environment:

```bash
US005_DIR=$(mktemp -d)
chmod 700 "$US005_DIR"
node --import tsx scripts/init-database.ts --database "$US005_DIR/walletgate.sqlite"
DATABASE_PATH="$US005_DIR/walletgate.sqlite" TRUSTED_ORIGIN=http://localhost:3205 PORT=3205 NODE_ENV=development BETTER_AUTH_SECRET="$(openssl rand -hex 32)" node --import tsx backend/index.ts
```

Keep the server terminal open. In a second terminal, set US005_DIR to the directory created above, then authorize the existing CLI:

```bash
US005_ORIGIN=http://localhost:3205
US005_STATE="$US005_DIR/cli"
npm run cli -- login --origin "$US005_ORIGIN" --state-dir "$US005_STATE" --no-open
```

Open the printed authorization URL, sign in with the wallet and explicitly select registration permission. A remote/headless operator can use the existing `login --device` alternative. The CLI receives its own revocable wallet delegation; it does not receive implicit management access to newly registered applications.

## Register an application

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

## Obtain a native machine JWT

The endpoint is POST /api/auth/oauth2/token, form encoded. Required grant is client_credentials and required resource is urn:walletgate:self-management. Supported operation scopes are clients:read, clients:update and clients:delete. Omit scope to receive all currently approved machine operations; requesting any unapproved scope fails rather than partially granting it. No approved operations means issuance is denied.

Save this helper to the disposable directory; it passes only file paths/client IDs on the command line and writes tokens privately instead of printing them:

```bash
cat > "$US005_DIR/exchange.mjs" <<'JS'
import { readFileSync,writeFileSync } from 'node:fs';
import { randomUUID,sign } from 'node:crypto';
const [origin,method,credentialFile,outputFile,clientId]=process.argv.slice(2);
const headers={'content-type':'application/x-www-form-urlencoded'};
const form=new URLSearchParams({grant_type:'client_credentials',resource:'urn:walletgate:self-management'});
if(method==='private_key_jwt'){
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
if(!response.ok)throw new Error('Token request failed with HTTP '+response.status);
const tokens=await response.json();
writeFileSync(outputFile,JSON.stringify(tokens),{mode:0o600,flag:'wx'});
console.log(JSON.stringify({saved:true,expires_in:tokens.expires_in,scope:tokens.scope}));
JS
node "$US005_DIR/exchange.mjs" "$US005_ORIGIN" client_secret_basic "$US005_DIR/basic-secret.json" "$US005_DIR/basic-token.json"
node "$US005_DIR/exchange.mjs" "$US005_ORIGIN" client_secret_post "$US005_DIR/post-secret.json" "$US005_DIR/post-token.json"
node "$US005_DIR/exchange.mjs" "$US005_ORIGIN" private_key_jwt "$US005_DIR/private.pem" "$US005_DIR/key-token.json" REPLACE_WITH_KEY_CLIENT_ID
```

Each JWT lasts exactly 900 seconds, has application client ID as sub and a server-derived wallet reference_id, and supplies no refresh token. Obtain a fresh token using the same method; private-key assertions need a fresh jti. Reusing an assertion fails. A combined client's ordinary OIDC user tokens remain wallet-subject tokens and cannot substitute for management JWTs.

## Exercise self-management and isolation

Using a protected token file and the matching client ID, send bearer requests to GET/PATCH/DELETE /api/applications/CLIENT_ID. For example:

```bash
US005_ORIGIN="$US005_ORIGIN" US005_DIR="$US005_DIR" node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const dir=process.env.US005_DIR,origin=process.env.US005_ORIGIN;
const {client_id}=JSON.parse(readFileSync(join(dir,'basic-secret.json'),'utf8'));
const {access_token}=JSON.parse(readFileSync(join(dir,'basic-token.json'),'utf8'));
const headers={authorization:'Bearer '+access_token,'content-type':'application/json'};
for(const [method,body] of [['GET',undefined],['PATCH',{name:'Updated Basic Server',redirectUris:['https://rp.example/updated']} ]]){
 const response=await fetch(origin+'/api/applications/'+encodeURIComponent(client_id),{method,headers,body:body?JSON.stringify(body):undefined,redirect:'error'});
 console.log(JSON.stringify({method,status:response.status}));
}
JS
```

Only name and redirects are editable. Machine-only registrations may retain an empty redirect set; OIDC clients require valid HTTPS redirects. Reject credential/owner/grant/permission edits. Repeat with another client's ID: even the same wallet's sibling must be denied. Listing all applications and issuing IATs with a machine JWT must also fail. An update permission does not imply read or delete.

## Change/revoke permissions and delete

Open /#machine-authorizations on this local instance, sign in as owner, and review the client. Change the operation selection and explicitly approve it. Cancel a revocation to verify it preserves the selection; then confirm revoke.

Expected behavior: new tokens reflect permission changes. Revoking all approval denies new management tokens but does not delete the client or stop ordinary OIDC sign-in. Previously issued JWTs keep only their issued permissions until expiry, for at most 15 minutes. Reapproval does not expand old JWTs. Another wallet cannot see/edit your approvals. There is no inactivity or absolute authorization deadline.

If delete was in an existing token's grant, DELETE its own /api/applications/CLIENT_ID with X-WalletGate-Confirm-Delete: CLIENT_ID. This immediately prevents new issuance and all existing machine-token use for that client; another independently registered client stays usable. Owner CLI deletion remains available through separately consented US-004 target permissions. Already-issued OIDC ID tokens/external application sessions are not retracted.

## Reset boundary and evidence

After implementation completion, stop the disposable local server before explicitly resetting its exact local database:

```bash
NODE_ENV=development node --import tsx scripts/reset-local-database.ts --database "$US005_DIR/walletgate.sqlite" --environment development --confirm DELETE-LOCAL-DATABASE
```

This deletes local users, registrations and authorizations, then initializes empty storage with the system CLI/resource configuration. It is not a migration or a startup action. It is not authorization to reset the deployed production database. Do not reuse the old credentials after a reset.

Automated coverage: tests/app/machine.test.ts, machine-cli.test.ts and tests/e2e/machine.spec.ts. The browser tests run actual CLI registration for all three methods with simulated SIWE wallets, accessible consent and owner revocation; they do not certify physical wallets/devices. Actual command outcomes, reviewed revision, screenshots and any unexecuted human steps belong in work/US-005/evidence.md. Full delivery verification uses bash scripts/verify.sh; a walkthrough alone is not test evidence.
