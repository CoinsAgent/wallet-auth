import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { initializeDatabase } from '../../backend/bootstrap/database';
import { createWalletGate } from '../../backend/wallet-auth/auth';
import { readAgentConfig } from '../../backend/infrastructure/config';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { parseSiweMessage } from 'viem/siwe';
import { AGENT_CLIENT, AGENT_RESOURCE, AGENT_GRANT, AGENT_METHOD, AGENT_STATEMENT, MACHINE_RESOURCE, setAgentSuspension } from '../../backend/oidc';
import { createTestWalletGate } from './database-fixture';
import { ManagementBrowser, managementOrigin as origin, type TestGate } from './management-fixture';

const config = { origin, secret: 'agent-integration-test-secret-qa-0123456789', databasePath: ':memory:' };
const metadata = () => ({ name: 'Agent RP', redirectUris: ['https://rp.example/callback'], requestId: randomUUID() });
let gate: TestGate;
class Agent {
  account = privateKeyToAccount(generatePrivateKey());
  jar = new Map<string, string>();
  address() { return this.account.address.toLowerCase(); }
  cookie() { return [...this.jar].map(([name, value]) => name + '=' + value).join('; '); }
  async auth(step: string, body: unknown = {}, headers: HeadersInit = {}) {
    const response = await gate.handle(new Request(origin + '/api/auth/agent/' + step, {
      method: 'POST', headers: { origin, 'x-walletgate-agent': '1', 'content-type': 'application/json', cookie: this.cookie(), ...headers },
      body: JSON.stringify(body),
    }));
    for (const value of response.headers.getSetCookie()) {
      const [key, ...parts] = value.split(';')[0].split('=');
      if (parts.join('=')) this.jar.set(key, parts.join('='));
      else this.jar.delete(key);
    }
    return response;
  }
  async challenge() {
    const r = await this.auth('challenge', { address: this.account.address, chainId: 1 });
    expect(r.status, await r.clone().text()).toBe(200);
    return await r.json() as { message: string; expiresAt: string };
  }
  async login() {
    const challenge = await this.challenge();
    const parsed = parseSiweMessage(challenge.message);
    expect(parsed).toMatchObject({ statement: AGENT_STATEMENT, domain: new URL(origin).host, uri: origin, chainId: 1 });
    const proof = { message: challenge.message, signature: await this.account.signMessage({ message: challenge.message }) };
    const r = await this.auth('verify', proof);
    expect(r.status, await r.clone().text()).toBe(200);
    expect(await r.json()).toEqual({ success: true, expires_at: expect.any(Number) });
    return proof;
  }
  exchange(scope = 'clients:read', fields: Record<string, string> = {}, headers: HeadersInit = {}, duplicate = false) {
    const body = new URLSearchParams({ grant_type: AGENT_GRANT, client_id: AGENT_CLIENT, resource: AGENT_RESOURCE, scope, ...fields });
    if (duplicate) body.append('scope', scope);
    return gate.handle(new Request(origin + '/api/auth/oauth2/token', {
      method: 'POST', headers: { origin, cookie: this.cookie(), 'x-walletgate-agent': '1', 'content-type': 'application/x-www-form-urlencoded', ...headers }, body,
    }));
  }
  async token(scope?: string) {
    const r = await this.exchange(scope);
    expect(r.status, await r.clone().text()).toBe(200);
    return (await r.json()).access_token as string;
  }
}
async function api(path: string, token: string, body?: unknown, method = body === undefined ? 'GET' : 'POST', headers: HeadersInit = {}) {
  return gate.handle(new Request(origin + path, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
}
async function iat(token: string, input: unknown) {
  const r = await api('/api/management/iat', token, input);
  expect(r.status, await r.clone().text()).toBe(201);
  return await r.json() as { initial_access_token: string; expires_at: number };
}
async function create(token: string, input = metadata()) {
  const r = await api('/api/applications', (await iat(token, input)).initial_access_token, input);
  expect(r.status, await r.clone().text()).toBe(201);
  return await r.json();
}
beforeEach(async () => { gate = await createTestWalletGate({ ...config, agent: { allowDelete: false } }); });
afterEach(() => { gate?.close(); vi.useRealTimers(); });

it('verifies native agent-purpose SIWE and issues opaque, sender-independent, session-bounded access at the native endpoint', async () => {
  const a = new Agent(), ordinary = new ManagementBrowser(gate);
  ordinary.account = a.account;
  await ordinary.login();
  expect((await a.exchange('clients:read', {}, { cookie: [...ordinary.cookies].map(([k,v]) => k + '=' + v).join('; ') })).status).toBe(400);
  const proof = await a.login();
  expect((await a.auth('verify', proof)).status).toBe(401);
  const lifetime = gate.db.prepare('SELECT authMethod, walletAddress, createdAt, expiresAt FROM session WHERE authMethod=?').get(AGENT_METHOD) as Record<string,string>;
  expect(lifetime.walletAddress).toBe(a.address());
  expect(Date.parse(lifetime.expiresAt) - Date.parse(lifetime.createdAt)).toBe(3600000);
  expect((await gate.handle(new Request(origin + '/api/session', { headers: { cookie: a.cookie() } }))).status).toBe(401);
  const r = await a.exchange();
  expect(r.status, await r.clone().text()).toBe(200);
  expect(r.headers.get('cache-control')).toContain('no-store');
  const value = await r.json();
  expect(value).toMatchObject({ expires_in: 900, scope: 'clients:read' });
  expect(value.access_token).not.toContain('.');
  expect(value).not.toHaveProperty('refresh_token');
  expect(value).not.toHaveProperty('id_token');
  expect((await api('/api/applications', value.access_token)).status).toBe(200);
  const deadline = Math.floor(Date.now() / 1000) + 120;
  gate.db.prepare('UPDATE agentSession SET expiresAt=?').run(deadline * 1000);
  gate.db.prepare('UPDATE session SET expiresAt=? WHERE authMethod=?').run(new Date(deadline * 1000).toISOString(), AGENT_METHOD);
  const bounded = await (await a.exchange()).json();
  expect(bounded.expires_at).toBe(deadline);
  expect(bounded.expires_in).toBeLessThanOrEqual(120);
  const discovery = await (await gate.handle(new Request(origin + '/api/auth/.well-known/openid-configuration'))).json();
  expect(discovery.grant_types_supported).toContain(AGENT_GRANT);
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(deadline * 1000);
  expect((await api('/api/applications', bounded.access_token)).status).toBe(401);
});

it('rejects purpose and origin substitution, invalid signature, untrusted fields and default delete authority', async () => {
  const a = new Agent(), b = new Agent();
  const { message } = await a.challenge();
  expect((await a.auth('verify', { message, signature: await b.account.signMessage({ message }) })).status).toBe(401);
  expect((await a.auth('verify', { message, signature: await a.account.signMessage({ message }) })).status).toBe(401);
  expect((await a.auth('challenge', { address: a.account.address, chainId: 2 })).status).toBe(400);
  expect((await a.auth('challenge', { address: a.account.address, chainId: 1 }, { origin: 'https://elsewhere.example' })).status).toBe(403);
  await a.login();
  for (const scope of ['', 'openid', 'clients:read clients:delete', 'clients:read clients:read']) {
    const response = await a.exchange(scope);
    expect(response.status).toBe(400);
  }
  const wrongFields: Record<string, string>[] = [{ client_id: 'walletgate-cli' }, { resource: 'urn:invalid:resource' }, { owner: b.address() }];
  for (const fields of wrongFields) expect((await a.exchange('clients:read', fields)).status).toBe(400);
  expect((await a.exchange('clients:read', {}, {}, true)).status).toBe(400);
  expect((await a.exchange('clients:read', {}, { 'x-walletgate-agent': '' })).status).toBe(403);
});

it('requires a bound one-use IAT and enforces independent scopes over existing and future clients', async () => {
  const a = new Agent(), b = new Agent(), browser = new ManagementBrowser(gate);
  browser.account = a.account;
  await browser.login();
  const legacy = await (await browser.register()).json();
  await a.login(); await b.login();
  const owner = await a.token('clients:register clients:read clients:update');
  const input = metadata(), ticket = await iat(owner, input);
  expect((await api('/api/applications', owner, input)).status).toBe(401);
  expect((await api('/api/applications', ticket.initial_access_token, { ...input, name: 'Substitution' })).status).toBe(400);
  const created = await api('/api/applications', ticket.initial_access_token, {...input,requestId:input.requestId.toUpperCase()});
  expect(created.status, await created.clone().text()).toBe(201);
  const app = (await created.json()).application, path = '/api/applications/' + app.clientId;
  expect((await api('/api/applications', ticket.initial_access_token, input)).status).toBe(401);
  expect((await api('/api/applications', owner, input)).status).toBe(200);
  expect((await (await api('/api/applications', owner)).json()).applications.map((x:{clientId:string})=>x.clientId))
    .toEqual(expect.arrayContaining([app.clientId, legacy.application.clientId]));
  const other = await b.token('clients:read clients:update');
  expect((await api(path, other)).status).toBe(404);
  expect((await api(path, other, {name:'Foreign',redirectUris:input.redirectUris}, 'PATCH')).status).toBe(404);
  const read = await a.token();
  expect((await api(path, read, {name:'No',redirectUris:input.redirectUris}, 'PATCH')).status).toBe(403);
  expect((await api(path, owner, {...input, referenceId:b.address()}, 'PATCH')).status).toBe(400);
  expect((await api(path, owner, {name:'Updated',redirectUris:input.redirectUris}, 'PATCH')).status).toBe(200);
  expect((await api(path, owner, undefined, 'DELETE', {'x-walletgate-confirm-delete':app.clientId})).status).toBe(403);
});

it('logs out one agent session, persistently suspends others and preserves independent machine access', async () => {
  const a = new Agent(), second = new Agent();
  second.account = a.account;
  await a.login(); await second.login();
  const one = await a.token('clients:register clients:read'), two = await second.token();
  const input = {...metadata(), redirectUris:[], machine:{authMethod:'client_secret_post',oidc:false,operations:['read']}};
  const c = await create(one, input);
  const r = await gate.handle(new Request(origin + '/api/auth/oauth2/token', {method:'POST',body:new URLSearchParams({
    grant_type:'client_credentials', resource:MACHINE_RESOURCE, client_id:c.application.clientId, client_secret:c.clientSecret,
  })}));
  expect(r.status,await r.clone().text()).toBe(200);
  const machine = (await r.json()).access_token;
  const ticket = await iat(one, metadata());
  expect((await a.auth('logout')).status).toBe(200);
  expect((await a.auth('logout')).status).toBe(200);
  expect((await api('/api/applications', one)).status).toBe(401);
  expect((await api('/api/applications', ticket.initial_access_token, input)).status).toBe(401);
  expect((await api('/api/applications', two)).status).toBe(200);
  setAgentSuspension(gate.db, a.address(), true);
  expect((await api('/api/applications', two)).status).toBe(401);
  const denied = new Agent(); denied.account = a.account; await denied.login();
  expect((await denied.exchange()).status).toBe(400);
  expect((await api('/api/applications/' + c.application.clientId, machine)).status).toBe(200);
  setAgentSuspension(gate.db, a.address(), false);
  expect((await denied.exchange()).status).toBe(400);
  const restored = new Agent();restored.account = a.account;await restored.login();
  expect((await api('/api/applications', await restored.token())).status).toBe(200);
  expect((await api('/api/applications', two)).status).toBe(401);
});

it('reconciles after natural session expiry and preserves revoked and deleted request outcomes', async () => {
  const a = new Agent(), b = new Agent();
  await a.login(); await b.login();
  const scope = 'clients:register clients:read';
  const first = await a.token(scope), input = metadata(), created = await create(first, input);
  const foreign = await b.token(scope);
  expect((await api('/api/applications', foreign, input)).status).toBe(401);
  expect((await api('/api/applications', first, { ...input, redirectUris: ['https://different.example/cb'] })).status).toBe(409);
  const later = Date.now() + 3_600_010;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(later);
  expect((await api('/api/applications', first, input)).status).toBe(401);
  await a.login();
  const renewed = await a.token(scope);
  const reconciled = await api('/api/applications', renewed, input);
  expect(reconciled.status,await reconciled.clone().text()).toBe(200);
  const result = await reconciled.json();
  expect(result).toMatchObject({replayed:true,application:{clientId:created.application.clientId}});
  expect(result).not.toHaveProperty('clientSecret');
  const second = metadata();
  await create(renewed,second);
  await a.auth('logout'); await a.login();
  const recovery = await a.token(scope);
  expect((await api('/api/applications', recovery, second)).status).toBe(403);
});

it('permits explicit delete only when enabled, releases a quota slot, and keeps tombstones', async () => {
  gate.close();
  gate = await createTestWalletGate({ ...config, agent: { allowDelete: true } });
  const a = new Agent(), b = new Agent();
  await a.login(); await b.login();
  const owner = await a.token('clients:register clients:read clients:delete'), stranger = await b.token('clients:delete');
  const input = metadata(), c = await create(owner, input);
  const path = '/api/applications/' + c.application.clientId;
  const add = gate.db.prepare('INSERT INTO oauthClient (id, clientId, redirectUris, referenceId) VALUES (?,?,?,?)');
  for (let i=0;i<19;i++) { const id=randomUUID(); add.run(id,id,'[]',a.address()); }
  const blockedInput = metadata(), blockedTicket = await iat(owner, blockedInput);
  expect((await api('/api/applications', blockedTicket.initial_access_token, blockedInput)).status).toBe(409);
  expect((await api(path, stranger, undefined, 'DELETE', {'x-walletgate-confirm-delete':c.application.clientId})).status).toBe(404);
  expect((await api(path, owner, undefined, 'DELETE')).status).toBe(400);
  expect((await api(path, owner, undefined, 'DELETE', {'x-walletgate-confirm-delete':c.application.clientId})).status).toBe(200);
  expect((await api('/api/applications', blockedTicket.initial_access_token, blockedInput)).status).toBe(201);
  expect((await api('/api/applications', owner, input)).status).toBe(404);
  expect((gate.db.prepare('SELECT count(*) n FROM oauthClient WHERE referenceId = ?').get(a.address()) as {n:number}).n).toBe(20);
});

it('shares existing wallet-level IAT and registration quotas without a new deployment-wide limit', async () => {
  const a = new Agent(), b = new Agent();
  await a.login(); await b.login();
  const one = await a.token('clients:register'), two = await b.token('clients:register');
  for (let i=0;i<5;i++) await create(one);
  const limited = await api('/api/management/iat', one, metadata());
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  const aReconciliation = await api('/api/applications', one, metadata());
  expect(aReconciliation.status).toBe(429);
  expect(await create(two)).toHaveProperty('application');
});

it('binds machine metadata and issues native independent JWTs for all three authentication methods', async () => {
  const a = new Agent(); await a.login();
  const owner = await a.token('clients:register clients:read clients:update');
  const key = generateKeyPairSync('rsa',{modulusLength:2048});
  const jwks = {keys:[{...key.publicKey.export({format:'jwk'}),kid:'agent-machine-test',alg:'RS256',use:'sig'}]};
  const input = (authMethod:string, operations:string[]) => ({
    ...metadata(), redirectUris:[], machine:{authMethod,oidc:false,operations,...(authMethod==='private_key_jwt'?{jwks}:{})},
  });
  expect((await api('/api/management/iat',owner,input('client_secret_basic',['delete']))).status).toBe(403);
  const forbidden = input('private_key_jwt',['read']);
  forbidden.machine.jwks = {keys:[{...jwks.keys[0], d:'private-material-fixture'} as typeof jwks.keys[number]]};
  expect((await api('/api/management/iat',owner,forbidden)).status).toBe(400);
  vi.useFakeTimers({toFake:['Date']}); vi.setSystemTime(Date.now()+60_001);
  const clients = [];
  for(const method of ['client_secret_basic','client_secret_post','private_key_jwt']){
    const registration = input(method,['read','update']);
    const app = await create(owner, registration), id = app.application.clientId as string;
    const form = new URLSearchParams({grant_type:'client_credentials',resource:MACHINE_RESOURCE});
    const headers = new Headers({'content-type':'application/x-www-form-urlencoded'});
    if(method==='client_secret_basic') headers.set('authorization','Basic '+Buffer.from(id+':'+app.clientSecret).toString('base64'));
    else if(method==='client_secret_post'){form.set('client_id',id);form.set('client_secret',app.clientSecret);}
    else {
      expect(app).not.toHaveProperty('clientSecret');
      const now=Math.floor(Date.now()/1000), enc=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url');
      const unsigned=enc({alg:'RS256',kid:'agent-machine-test'})+'.'+enc({iss:id,sub:id,aud:origin+'/api/auth/oauth2/token',iat:now,exp:now+60,jti:randomUUID()});
      form.set('client_id',id);
      form.set('client_assertion_type','urn:ietf:params:oauth:client-assertion-type:jwt-bearer');
      form.set('client_assertion',unsigned+'.'+sign('RSA-SHA256',Buffer.from(unsigned),key.privateKey).toString('base64url'));
    }
    const r=await gate.handle(new Request(origin+'/api/auth/oauth2/token',{method:'POST',headers,body:form}));
    expect(r.status,await r.clone().text()).toBe(200);
    const body=await r.json();
    const claims=JSON.parse(Buffer.from(body.access_token.split('.')[1],'base64url').toString());
    expect(claims).toMatchObject({sub:id,client_id:id,reference_id:a.address(),aud:MACHINE_RESOURCE,scope:'clients:read clients:update'});
    expect(claims.exp-claims.iat).toBe(900);
    expect((await api('/api/applications/'+id,body.access_token)).status).toBe(200);
    expect((await api('/api/applications/'+id,owner,{name:'Agent updated machine client',redirectUris:[]},'PATCH')).status).toBe(200);
    expect((await api('/api/management/iat',body.access_token,registration)).status).toBe(403);
    if(clients.length)expect((await api('/api/applications/'+clients[0],body.access_token)).status).toBe(404);
    clients.push(id);
  }
});

it('preserves human authorization controls while revoking an owner grant and its IAT through OAuth', async () => {
  const a = new Agent(), human = new ManagementBrowser(gate);
  human.account = a.account;
  await a.login();
  const owner = await a.token('clients:register clients:read'), input = metadata(), unused = await iat(owner,input);
  const agentGrant = gate.db.prepare('SELECT id FROM agentGrant').get() as {id:string};
  await human.login();
  const delegated = await human.authorize();
  const humanGrants = await human.request('/api/management/authorizations');
  expect((await humanGrants.json()).authorizations.map((x:{id:string})=>x.id)).toEqual([delegated.authorization_id]);
  expect((await human.request('/api/management/authorizations/'+agentGrant.id, {}, 'POST')).status).toBe(404);
  const replacement = await human.begin({walletgate_replace:agentGrant.id});
  expect((await human.request('/api/management/approval/'+replacement.id)).status).toBe(403);
  const revoked = await gate.handle(new Request(origin+'/api/auth/oauth2/revoke',{method:'POST',body:new URLSearchParams({
    client_id:AGENT_CLIENT, token_type_hint:'access_token', token:owner,
  })}));
  expect(revoked.status).toBe(200);
  expect((await (await api('/api/applications',owner)).json()).code).toBe('agent_revoked');
  expect((await (await api('/api/applications',unused.initial_access_token,input)).json()).code).toBe('agent_revoked');
  expect((await api('/api/applications',delegated.access_token)).status).toBe(200);
});

it('rejects narrowed-resource requests in full and tests IAT deadlines without consuming a failed registration', async () => {
  const a = new Agent(); await a.login();
  gate.db.prepare('UPDATE oauthResource SET allowedScopes=? WHERE identifier=?').run(JSON.stringify(['clients:read']),AGENT_RESOURCE);
  const r = await a.exchange('clients:read clients:register');
  expect(r.status).toBe(400);
  expect((await r.json()).error).toBe('invalid_scope');
  gate.db.prepare('UPDATE oauthResource SET allowedScopes=? WHERE identifier=?').run(JSON.stringify(['clients:read','clients:register']),AGENT_RESOURCE);
  const now = Date.now(), input = metadata();
  gate.db.prepare('UPDATE agentSession SET expiresAt=?').run(now+120_000);
  gate.db.prepare('UPDATE session SET expiresAt=? WHERE authMethod=?').run(new Date(now+120_000).toISOString(),AGENT_METHOD);
  const first = await a.exchange('clients:register');
  const owner = await first.json(), ticket = await iat(owner.access_token,input);
  expect(ticket.expires_at).toBe(owner.expires_at*1000);
  expect(ticket.expires_at-now).toBeLessThanOrEqual(120_000);
  gate.db.prepare('UPDATE oauthResource SET allowedScopes=? WHERE identifier=?').run(JSON.stringify(['clients:read']),AGENT_RESOURCE);
  const policyDenial = await api('/api/applications',ticket.initial_access_token,input);
  expect((await policyDenial.json()).code).toBe('agent_denied');
  gate.db.prepare('UPDATE oauthResource SET allowedScopes=? WHERE identifier=?').run(JSON.stringify(['clients:read','clients:register']),AGENT_RESOURCE);
  vi.useFakeTimers({toFake:['Date']}); vi.setSystemTime(ticket.expires_at);
  expect((await api('/api/applications',ticket.initial_access_token,input)).status).toBe(401);
  expect(gate.db.prepare('SELECT consumed FROM managementIat').get()).toEqual({consumed:0});
});

it('refuses incompatible storage, gates opt-in and supports the local operator command across connections', async () => {
  const dir = mkdtempSync(join(tmpdir(),'walletgate-agent-db-'));
  try {
    const legacyFile = join(dir,'legacy.sqlite'), legacy = new Database(legacyFile);
    initializeDatabase(legacy);
    const disabledGate = await createWalletGate({...config,databasePath:legacyFile},legacy);
    expect((await disabledGate.handle(new Request(origin+'/api/auth/agent/challenge',{method:'POST'}))).status).toBe(404);
    const discover = await (await disabledGate.handle(new Request(origin+'/api/auth/.well-known/openid-configuration'))).json();
    expect(discover.grant_types_supported).not.toContain(AGENT_GRANT);
    disabledGate.close();
    const baseline = readFileSync(legacyFile);
    await expect(createWalletGate({...config,databasePath:legacyFile,agent:{allowDelete:false}})).rejects.toThrow('incompatible');
    expect(readFileSync(legacyFile).equals(baseline)).toBe(true);
    expect(()=>readAgentConfig({WALLETGATE_AGENT_ENABLED:'true',WALLETGATE_AGENT_ENV:'test',NODE_ENV:'production'})).toThrow();

    gate.close();
    const databasePath = join(dir,'agent.sqlite');
    gate = await createTestWalletGate({...config,databasePath,agent:{allowDelete:true}});
    const owner = new Agent(); await owner.login();
    const token = await owner.token('clients:register clients:delete');
    const input = {...metadata(),redirectUris:[],machine:{authMethod:'client_secret_basic',oidc:false,operations:['delete']}};
    const unredeemed = await iat(token,input);
    gate.close();
    gate = await createWalletGate({...config,databasePath,agent:{allowDelete:false}});
    expect((await api('/api/applications',unredeemed.initial_access_token,input)).status).toBe(403);
    async function operator(op: string) {
      const result = spawnSync(process.execPath,['--import','tsx','scripts/agent-management.ts',op,'--wallet',owner.address()],{
        env:{...process.env, NODE_ENV:'test', WALLETGATE_AGENT_ENABLED:'true', WALLETGATE_AGENT_ENV:'test',
          TRUSTED_ORIGIN:origin, DATABASE_PATH:databasePath, BETTER_AUTH_SECRET:config.secret},encoding:'utf8',
      });
      expect(result.status, result.stderr).toBe(0);
    }
    await operator('suspend');
    expect((await (await api('/api/applications',token)).json()).code).toBe('agent_suspended');
    await operator('restore');
    expect((await api('/api/applications',token)).status).toBe(401);
    await owner.login();
    expect((await api('/api/applications',await owner.token())).status).toBe(200);
  } finally {
    // Close the persisted database before removing its temporary files.
    gate?.close();
    gate = await createTestWalletGate({...config,agent:{allowDelete:false}});
    rmSync(dir,{recursive:true,force:true});
  }
},20_000);
