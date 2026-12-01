import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { toNodeHandler } from 'better-auth/node';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createTestWalletGate } from './database-fixture';

type Gate = Awaited<ReturnType<typeof createTestWalletGate>>;
type Hook = (request: Request, next: Gate['handle']) => Promise<Response>;
let server: Server, gate: Gate, state: string, origin: string;
let hook: Hook | undefined;
const installedExecutable = process.env.AGENT_AUTH_TEST_EXECUTABLE;
const stateFile = (file: string) => join(state, 'walletgate', 'agent-auth', file);
const jsonError = (status: number, fields: Record<string,string> = {}, headers: Record<string,string> = {}) =>
  new Response(JSON.stringify({ error: 'Fixture response', ...fields }), { status, headers: { 'content-type': 'application/json', ...headers } });
beforeEach(async () => {
  state = mkdtempSync(join(tmpdir(), 'walletgate-agent-runtime-'));
  hook = undefined;
  server = createServer(toNodeHandler(request => hook ? hook(request, gate.handle) : gate.handle(request)));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing fixture address');
  origin = 'http://127.0.0.1:' + address.port;
  gate = await createTestWalletGate({ origin, databasePath: ':memory:', secret: 'agent-cli-test-session-secret-01234567890123456789', agent: { allowDelete: true } });
});
afterEach(async () => {
  await new Promise<void>(resolve => server?.close(() => resolve()));
  gate?.close();
  rmSync(state, { recursive: true, force: true });
});

async function cli(name: string, ...args: string[]) {
  const child = spawn(installedExecutable ?? process.execPath, installedExecutable ? [name, ...args] :
    ['--import', 'tsx', 'cli/index.ts', name, '--agent', ...args], {
    env: { ...process.env, AGENT_AUTH_ORIGIN: '', XDG_STATE_HOME: state }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', value => stdout += value);
  child.stderr.on('data', value => stderr += value);
  const status = await new Promise<number|null>((resolve,reject) => { child.on('close',resolve); child.on('error',reject); });
  // Never print credentials on an assertion failure.
  expect(/0x[a-f0-9]{64}|better-auth\.session_token=|"access_token"|"privateKey"|"client_secret":/.test(stdout + stderr)).toBe(false);
  return { status, value: JSON.parse(status ? stderr : stdout) };
}
async function ok(name: string, ...args: string[]) {
  const r = await cli(name, ...args);
  expect(r.status, JSON.stringify(r.value)).toBe(0);
  expect(r.value.status).toBe('success');
  return r.value;
}
const init = () => ok('init', '--origin', origin);
function registration(requestId: string, name = 'Test agent app') {
  return ['--request-id', requestId, '--name', name, '--redirect', 'https://app.example/callback'];
}

it('uses one persistent local signing identity, rejects a second issuer/profile, and never silently replaces a missing key', async () => {
  const identity = await init();
  expect((await init()).agent_id).toBe(identity.agent_id);
  expect((await ok('identity')).issuer).toBe(origin + '/api/auth');
  expect((await cli('init', '--origin', 'http://127.0.0.1:1')).status).not.toBe(0);
  expect((await cli('identity','--profile','staging')).status).not.toBe(0);
  expect((await cli('identity','--state-dir',state)).status).not.toBe(0);
  expect(statSync(stateFile('identity.json')).mode & 0o777).toBe(0o600);
  unlinkSync(stateFile('identity.json'));
  expect((await cli('init', '--origin', origin)).status).not.toBe(0);
  expect((await cli('identity')).value.status).toBe('terminal');
}, 30_000);

it('executes the actual skill CLI workflow across processes with protected output', async () => {
  const identity = await init();
  const session = await ok('login');
  expect(session.agent_id).toBe(identity.agent_id);
  const token = await ok('token','--scope','clients:read');
  expect(token).toMatchObject({scope:'clients:read',expires_at:expect.any(Number)});
  const {request_id: requestId} = await ok('request-id');
  const c = await ok('create', ...registration(requestId));
  const clientId = c.application.clientId as string;
  expect(statSync(c.secret_file).mode & 0o777).toBe(0o600);
  expect((await ok('list')).applications[0].clientId).toBe(clientId);
  expect((await ok('get',clientId)).application.name).toBe('Test agent app');
  const replay = await ok('create', ...registration(requestId.toUpperCase()));
  expect(replay).toMatchObject({replayed:true,application:{clientId}});
  expect(replay).not.toHaveProperty('secret_file');
  expect((await ok('update',clientId,'--name','Changed','--redirect','https://app.example/callback')).outcome).toBe('updated');
  expect((await cli('delete',clientId)).status).not.toBe(0);
  expect((await ok('delete',clientId,'--yes')).outcome).toBe('deleted');
  expect((await cli('create', ...registration(requestId))).status).not.toBe(0);
  expect(await ok('logout')).toMatchObject({logged_out:true});
  expect((await ok('identity')).agent_id).toBe(identity.agent_id);
}, 45_000);

it('reuses a valid session on owner expiry, signs again after natural session expiry and stops on an unknown denial', async () => {
  await init();
  await ok('token','--scope','clients:read');
  const count = () => (gate.db.prepare('SELECT count(*) n FROM agentSession').get() as {n:number}).n;
  expect(count()).toBe(1);
  gate.db.prepare('UPDATE managementGrant SET expiresAt=? WHERE id IN (SELECT id FROM agentGrant)').run(Date.now()-1);
  await ok('list');
  expect(count()).toBe(1);
  gate.db.prepare('UPDATE agentSession SET expiresAt=?').run(Date.now()-1);
  gate.db.prepare("UPDATE session SET expiresAt=? WHERE authMethod='siwe-agent'").run(new Date(Date.now()-1).toISOString());
  await ok('list');
  expect(count()).toBe(2);
  let requests = 0;
  hook = async (request,next) => {
    if (new URL(request.url).pathname !== '/api/applications') return next(request);
    requests++;
    return jsonError(401);
  };
  expect((await cli('list')).value.status).toBe('terminal');
  expect(requests).toBe(1);
  expect(count()).toBe(2);
},30_000);

it('reconciles a committed registration when the response is lost and keeps the request ID after restart', async () => {
  await init();
  const requestId = randomUUID();
  let creates = 0, submissions = 0, limitedAt = 0, retriedAt = 0;
  hook = async (request,next) => {
    if (request.method!=='POST' || new URL(request.url).pathname!=='/api/applications') return next(request);
    submissions++;
    if (submissions===1) { limitedAt=Date.now(); return jsonError(429,{}, {'Retry-After':'1'}); }
    if (submissions===2) retriedAt=Date.now();
    const response = await next(request);
    if (response.status===201) { creates++; return jsonError(503); }
    return response;
  };
  const c = await ok('create', ...registration(requestId));
  expect(c).toMatchObject({ replayed:true, requestId });
  expect(c).not.toHaveProperty('secret_file');
  expect(creates).toBe(1);
  expect(submissions).toBe(3);
  expect(retriedAt-limitedAt).toBeGreaterThanOrEqual(950);
  expect(readFileSync(stateFile('registration-'+requestId+'.json'),'utf8')).toContain(requestId);
  expect((await ok('create', ...registration(requestId))).application.clientId).toBe(c.application.clientId);
  expect((await cli('create', ...registration(requestId,'Different'))).value.code).toBe('registration_metadata_changed');
},30_000);

it('retries an uncommitted registration and reports a committed client whose secret could not be saved', async () => {
  await init();
  const requestId = randomUUID();
  let dropped = false;
  hook = async (request,next) => {
    if (request.method==='POST' && new URL(request.url).pathname==='/api/applications' && !dropped) {
      dropped = true;
      return jsonError(503);
    }
    return next(request);
  };
  const failure = await cli('create', ...registration(requestId), '--secret-file', 'unsafe-relative-file');
  expect(failure.value.code).toBe('secret_not_saved');
  expect((await ok('create', ...registration(requestId))).replayed).toBe(true);
  expect(await ok('list')).toMatchObject({applications:[{name:'Test agent app'}]});
  const identity = await ok('identity');
  const other = await cli('create', ...registration(randomUUID(),'Protected handoff'), '--secret-file', stateFile('identity.json'));
  expect(other.value.code).toBe('secret_not_saved');
  expect((await ok('identity')).agent_id).toBe(identity.agent_id);
},30_000);

it('checks issuer challenge fields before signing and retains state on incomplete logout', async () => {
  await init();
  let verifications = 0;
  hook = async (request,next) => {
    const path = new URL(request.url).pathname;
    if (path.endsWith('/verify')) verifications++;
    const response = await next(request);
    if (!path.endsWith('/challenge')) return response;
    const body = await response.json();
    return new Response(JSON.stringify({...body,message:body.message.replace('URI: '+origin,'URI: https://wrong.example')}),
      {status:response.status,headers:response.headers});
  };
  expect((await cli('login')).value.code).toBe('protocol_error');
  expect(verifications).toBe(0);
  hook = async (request,next) => {
    const response = await next(request);
    if (new URL(request.url).pathname.endsWith('/verify') && ++verifications === 1) return jsonError(503);
    return response;
  };
  await ok('login');
  expect(verifications).toBe(2);
  let logouts = 0;
  hook = async (request,next) => {
    if (!new URL(request.url).pathname.endsWith('/logout')) return next(request);
    logouts++;
    return jsonError(503);
  };
  expect((await cli('logout')).value).toMatchObject({status:'indeterminate',code:'logout_incomplete'});
  expect(logouts).toBe(3);
  expect(statSync(stateFile('session.json')).mode & 0o777).toBe(0o600);
  hook = undefined;
  expect(await ok('logout')).toMatchObject({logged_out:true});
},30_000);

it('verifies an uncertain change only with explicit read authority and bounds rate-limit retries', async () => {
  await init();
  const c = await ok('create', ...registration(randomUUID()));
  const clientId = c.application.clientId as string;
  let reads = 0, rates = 0;
  hook = async (request,next) => {
    const path = new URL(request.url).pathname;
    if (path===('/api/applications/'+clientId) && request.method==='GET') reads++;
    if (path==='/api/applications' && request.method==='GET' && rates++===0) return jsonError(429,{}, {'Retry-After':'1'});
    const response = await next(request);
    if (path===('/api/applications/'+clientId) && request.method==='PATCH' && response.ok) return jsonError(503);
    return response;
  };
  const edit = ['--name','Changed','--redirect','https://app.example/callback'];
  const uncertain = await cli('update',clientId,...edit);
  expect(uncertain.value.status).toBe('indeterminate');
  expect(reads).toBe(0);
  expect((await ok('update',clientId,...edit,'--scope','clients:read')).reconciled).toBe(true);
  expect(reads).toBe(2);
  expect((await ok('list')).applications[0].name).toBe('Changed');
  expect(rates).toBe(2);
},30_000);

it('atomically preserves the first registration metadata when two processes race on a request ID', async () => {
  await init();
  await ok('token','--scope','clients:register');
  const id = randomUUID();
  const results = await Promise.all([cli('create', ...registration(id,'Concurrent A')), cli('create', ...registration(id,'Concurrent B'))]);
  const winner = results.find(result => result.status === 0);
  expect(winner).toBeDefined();
  expect(results.find(result => result.status !== 0)?.value.code).toBe('registration_metadata_changed');
  const input = JSON.parse(readFileSync(stateFile('registration-'+id+'.json'),'utf8'));
  expect(input.name).toBe(winner!.value.application.name);
  expect(await ok('list')).toMatchObject({applications:[{name:input.name}]});
},30_000);

it('keeps a newer login intact when it overlaps logout in another process', async () => {
  await init();
  await ok('login');
  let seen!: () => void, release!: () => void, verifications = 0;
  const entered = new Promise<void>(resolve => { seen = resolve; });
  const parked = new Promise<void>(resolve => { release = resolve; });
  hook = async (request,next) => {
    const path = new URL(request.url).pathname;
    if (path.endsWith('/logout')) { seen(); await parked; }
    if (path.endsWith('/verify')) verifications++;
    return next(request);
  };
  const leaving = cli('logout');
  await entered;
  const entering = cli('login');
  await delay(1400);
  const overlap = verifications;
  release();
  expect((await leaving).status).toBe(0);
  expect((await entering).status).toBe(0);
  expect(overlap).toBe(0);
  expect(verifications).toBe(1);
  expect(statSync(stateFile('session.json')).isFile()).toBe(true);
  await ok('token','--scope','clients:read');
  expect(verifications).toBe(1);
},30_000);
