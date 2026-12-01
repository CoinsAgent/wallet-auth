import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'walletgate-distribution-'));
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
    output = (await execute(process.execPath, ['--input-type=module', '-e', agent, '--', ...args], options)).stdout;
  } catch (error) {
    const result = error as { code: number; stderr: string };
    status = result.code;
    output = result.stderr;
  }
  expect(/0x[a-f0-9]{64}|better-auth\.session_token=|"access_token"|"privateKey"|"client_secret":/.test(output)).toBe(false);
  return { status, result: JSON.parse(output) };
}

async function withGate(enabled: boolean,
  test: (origin: string, setDiscovery: (intercept: (response: Response) => Promise<Response>) => void) => Promise<void>) {
  let gate: WalletGate | undefined;
  let intercept: ((response: Response) => Promise<Response>) | undefined;
  const server: Server = createServer(toNodeHandler(async request => {
    const response = await gate!.handle(request);
    if (intercept && new URL(request.url).pathname.endsWith('/.well-known/openid-configuration')) {
      expect(request.headers.has('authorization')).toBe(false);
      expect(request.headers.has('cookie')).toBe(false);
      return intercept(response);
    }
    return response;
  }));
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing test listener');
    const origin = 'http://127.0.0.1:' + address.port;
    gate = await createTestWalletGate({
      origin, databasePath: ':memory:', secret: 'test-fixture-walletgate-bundle-0123456789012345',
      ...(enabled ? { agent: {} } : {}),
    });
    await test(origin, value => { intercept = value; });
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    gate?.close();
  }
}

it('runs the bundled commands on the actual WalletGate public API and reuses the existing runtime', async () => {
  await withGate(true, async origin => {
    const state = join(root, 'client-state');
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
      setDiscovery(async response => Response.json({ ...await response.json(), ...change }));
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
  for (const path of [join(root, 'package', 'vendor', 'state'), join(project, 'state'), join(root, '.agents', 'skills', 'state')]) {
    expect((await cli(path, 'identity')).status).not.toBe(0);
    await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' });
  }
});
