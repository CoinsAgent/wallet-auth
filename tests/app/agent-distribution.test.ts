import { execFile } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { toNodeHandler } from 'better-auth/node';
import { build } from 'esbuild';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestWalletGate } from './database-fixture';

const execute = promisify(execFile);
type WalletGate = Awaited<ReturnType<typeof createTestWalletGate>>;
let root: string;
let agent: string;
const installedExecutable = process.env.AGENT_AUTH_TEST_EXECUTABLE;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'walletgate-distribution-'));
  if (installedExecutable) return;
  const bundle = join(root, 'package', 'vendor', 'agent-cli.mjs');
  await build({
    entryPoints: ['cli/agent-distribution.ts'], outfile: bundle,
    bundle: true, platform: 'node', format: 'esm', target: 'node22.22',
  });
  agent = 'import { runAgentCommand } from ' + JSON.stringify(pathToFileURL(bundle).href) +
    '; await runAgentCommand(process.argv.slice(1));';
});

afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

async function cli(state: string, ...args: string[]) {
  let status = 0;
  let output: string;
  const options = { cwd: root, env: { ...process.env, AGENT_AUTH_ORIGIN: '', XDG_STATE_HOME: state } };
  try {
    output = (await (installedExecutable ? execute(installedExecutable, args, options) :
      execute(process.execPath, ['--input-type=module', '-e', agent, '--', ...args], options))).stdout;
  } catch (error) {
    const result = error as { code: number; stderr: string };
    status = result.code;
    output = result.stderr;
  }
  expect(/0x[a-f0-9]{64}|better-auth\.session_token=|"access_token"|"privateKey"|"client_secret":/.test(output)).toBe(false);
  return { status, result: JSON.parse(output) };
}

async function withGate(enabled: boolean,
  test: (origin: string, setResponse: (intercept: (request: Request, response: Response) => Promise<Response>) => void) => Promise<void>) {
  let gate: WalletGate | undefined;
  let intercept: ((request: Request, response: Response) => Promise<Response>) | undefined;
  const server: Server = createServer(toNodeHandler(async request => {
    const response = await gate!.handle(request);
    if (intercept && new URL(request.url).pathname.endsWith('/.well-known/openid-configuration')) {
      expect(request.headers.has('authorization')).toBe(false);
      expect(request.headers.has('cookie')).toBe(false);
    }
    return intercept ? intercept(request, response) : response;
  }));
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing test listener');
    const origin = 'http://127.0.0.1:' + address.port;
    gate = await createTestWalletGate({
      origin, databasePath: ':memory:', secret: 'test-fixture-walletgate-bundle-0123456789012345',
      ...(enabled ? { agent: { allowDelete: false } } : {}),
    });
    await test(origin, value => { intercept = value; });
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    gate?.close();
  }
}

it('runs the bundled commands on the actual WalletGate public API and reuses the existing runtime', async () => {
  await withGate(true, async (origin, setResponse) => {
    const state = join(root, 'client-state');
    // Codex mounts an empty protected .git directory in a writable state root.
    await mkdir(join(state, '.git'), { recursive: true, mode: 0o700 });
    const existing = await execute(process.execPath, ['--import', 'tsx', 'cli/index.ts', 'init', '--agent', '--origin', origin],
      { env: { ...process.env, XDG_STATE_HOME: state } });
    const identity = JSON.parse(existing.stdout);
    expect(await cli(state, 'init', '--origin', origin)).toMatchObject({ status: 0, result: { agent_id: identity.agent_id } });
    expect(await cli(state, 'login')).toMatchObject({ status: 0, result: { agent_id: identity.agent_id } });
    const request = await cli(state, 'request-id');
    const registration = ['--request-id', request.result.request_id, '--name', 'Bundle test', '--redirect', 'https://app.example/callback'];
    expect((await cli(state, 'iat', ...registration)).status).toBe(0);
    const client = await cli(state, 'create', ...registration);
    expect(client).toMatchObject({ status: 0, result: { application: { name: 'Bundle test' } } });
    expect((await stat(client.result.secret_file)).mode & 0o777).toBe(0o600);
    setResponse(async (request, response) => {
      if (request.method !== 'GET' || !new URL(request.url).pathname.startsWith('/api/applications')) return response;
      const data = await response.json();
      return Response.json({
        ...data,
        access_token: 'synthetic-extra-credential',
        applications: data.applications.map((app: object) => ({ ...app, client_secret: 'synthetic-extra-secret' })),
      });
    });
    expect(await cli(state, 'list')).toMatchObject({
      status: 0, result: { applications: [{ clientId: client.result.application.clientId }] },
    });
    expect((await cli(state, 'delete', client.result.application.clientId, '--yes')).status).not.toBe(0);
    expect(await cli(state, 'logout')).toMatchObject({ status: 0, result: { logged_out: true } });
    expect(await cli(state, 'identity')).toMatchObject({ status: 0, result: { agent_id: identity.agent_id } });
  });
}, 30_000);

it('rejects unsupported or substituted discovery before creating an identity', async () => {
  const state = join(root, 'reject-state');
  await withGate(false, async origin => {
    expect(await cli(state, 'init', '--origin', origin)).toMatchObject({
      status: 3, result: { error: expect.stringContaining('compatibility') },
    });
  });
  await withGate(true, async (origin, setDiscovery) => {
    for (const change of [
      { issuer: 'https://other.example/api/auth' },
      { token_endpoint: 'https://other.example/token' },
      { grant_types_supported: [] },
    ]) {
      setDiscovery(async (_request, response) => Response.json({ ...await response.json(), ...change }));
      expect((await cli(state, 'init', '--origin', origin)).status).toBe(3);
    }
    setDiscovery(async () => Response.redirect('https://other.example/discovery'));
    expect((await cli(state, 'init', '--origin', origin)).status).toBe(3);
    expect((await cli(state, 'init', '--origin', 'http://example.test')).status).toBe(3);
  });
  await expect(stat(join(state, 'walletgate', 'agent-runtime.json'))).rejects.toMatchObject({ code: 'ENOENT' });
}, 25_000);

it('protects installed package and project paths before creating state', async () => {
  const project = join(root, 'project');
  await mkdir(project);
  await writeFile(join(project, '.git'), 'fixture');
  const installed = installedExecutable ? dirname(dirname(await realpath(installedExecutable))) : join(root, 'package', 'vendor');
  for (const path of [join(installed, 'state'), join(project, 'state'), join(root, '.agents', 'skills', 'state')]) {
    expect((await cli(path, 'identity')).status).not.toBe(0);
    await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' });
  }
});

it('rejects an untrusted TLS certificate before sending an HTTP request or creating a wallet', async () => {
  const state = join(root, 'tls-state');
  const certificate = join(root, 'fixture.pem');
  const key = join(root, 'fixture-key.pem');
  await execute('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
    '-nodes', '-sha256', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1', '-days', '1',
    '-keyout', key, '-out', certificate]);
  let requests = 0;
  const server = createHttpsServer({ key: await readFile(key), cert: await readFile(certificate) }, (_request, response) => {
    requests++;
    response.end();
  });
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing TLS fixture address');
    expect(await cli(state, 'init', '--origin', 'https://127.0.0.1:' + address.port)).toMatchObject({
      status: 3, result: { error: expect.stringContaining('compatibility') },
    });
    expect(requests).toBe(0);
    await expect(stat(join(state, 'walletgate', 'agent-runtime.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

it('uses each installed registration authentication method with self-only machine access', async () => {
  await withGate(true, async origin => {
    const state = join(root, 'machine-state');
    const otherState = join(root, 'other-owner');
    expect((await cli(state, 'init', '--origin', origin)).status).toBe(0);
    expect((await cli(otherState, 'init', '--origin', origin)).status).toBe(0);
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwks = join(root, 'public-jwks.json');
    await writeFile(jwks, JSON.stringify({ keys: [{ ...key.publicKey.export({ format: 'jwk' }),
      kid: 'fixture', alg: 'RS256', use: 'sig' }] }));
    const credentials: { id: string; token: string }[] = [];
    const endpoint = origin + '/api/auth/oauth2/token';
    for (const method of ['client_secret_basic', 'client_secret_post', 'private_key_jwt']) {
      const args = ['create', '--machine', '--auth-method', method, '--self-operation', 'read',
        '--request-id', randomUUID(), '--name', 'Machine fixture ' + method];
      if (method === 'private_key_jwt') args.push('--jwks-file', jwks);
      const response = await cli(state, ...args);
      expect(response.status).toBe(0);
      const id = response.result.application.clientId;
      const form = new URLSearchParams({ grant_type: 'client_credentials', scope: 'clients:read', resource: 'urn:walletgate:self-management' });
      const headers = new Headers({ 'content-type': 'application/x-www-form-urlencoded' });
      if (method === 'private_key_jwt') {
        const now = Math.floor(Date.now() / 1000);
        const encode = (object: object) => Buffer.from(JSON.stringify(object)).toString('base64url');
        const assertion = encode({ alg: 'RS256', kid: 'fixture' }) + '.' +
          encode({ iss: id, sub: id, aud: endpoint, iat: now, exp: now + 60, jti: randomUUID() });
        form.set('client_id', id);
        form.set('client_assertion_type', 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer');
        form.set('client_assertion', assertion + '.' + sign('RSA-SHA256', Buffer.from(assertion), key.privateKey).toString('base64url'));
      } else {
        const { client_secret: secret } = JSON.parse(await readFile(response.result.secret_file, 'utf8'));
        if (method === 'client_secret_basic') headers.set('authorization', 'Basic ' + Buffer.from(id + ':' + secret).toString('base64'));
        else {
          form.set('client_id', id);
          form.set('client_secret', secret);
        }
      }
      const token = await fetch(endpoint, { method: 'POST', headers, body: form });
      expect(token.status).toBe(200);
      const { access_token: access } = await token.json();
      expect(typeof access === 'string').toBe(true);
      credentials.push({ id, token: access });
    }
    for (const { id, token } of credentials) {
      const headers = { authorization: 'Bearer ' + token };
      const sibling = credentials.find(other => other.id !== id)!.id;
      expect((await fetch(origin + '/api/applications/' + id, { headers })).status).toBe(200);
      expect((await fetch(origin + '/api/applications/' + sibling, { headers })).status).toBe(404);
      expect((await cli(otherState, 'get', id)).status).not.toBe(0);
    }
  });
}, 30_000);
