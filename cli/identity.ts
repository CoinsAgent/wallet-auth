import { closeSync, constants, fstatSync, openSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { z } from 'zod';
import { CliError, readPrivate, safeDirectory, validateOrigin, writePrivate } from './auth';

const marker = z.object({ issuer: z.string(), address: z.string().regex(/^0x[a-f0-9]{40}$/) }).strict();
const keyFile = z.object({ privateKey: z.string().regex(/^0x[a-f0-9]{64}$/) }).strict();

export function agentIdentityStore() {
  const base = join(process.env.XDG_STATE_HOME ?? join(homedir(), '.local/state'), 'walletgate');
  const directory = join(base, 'agent-auth');
  const runtime = join(base, 'agent-runtime.json');
  const keyPath = join(directory, 'identity.json');

  async function lock() {
    safeDirectory(directory);
    let fd: number;
    try { fd = openSync(join(directory, 'runtime.lock'), constants.O_CREAT | constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600); }
    catch { throw new CliError('The protected runtime lock could not be opened.', 3); }
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0)
        throw new CliError('Unsafe runtime lock file.', 3);
      // Linux flock is held on the inherited open-file description until this
      // process closes fd, including if the CLI exits unexpectedly.
      await new Promise<void>((resolve, reject) => {
        const locker = spawn('flock', ['-x', '-w', '60', '-E', '75', '3'], { stdio: ['ignore','ignore','ignore',fd] });
        locker.once('error', () => reject(new CliError('Agent mode requires Linux flock.', 3)));
        locker.once('exit', code => code === 0 ? resolve() : reject(new CliError('The agent runtime is busy. Retry after the current command.', 5)));
      });
      return () => closeSync(fd);
    } catch (error) {
      closeSync(fd);
      throw error;
    }
  }

  function read() {
    const data = marker.safeParse(readPrivate(runtime));
    const file = keyFile.safeParse(readPrivate(keyPath));
    if (!data.success || !file.success) throw new CliError('Agent identity is uninitialized or its protected state is incomplete.', 3);
    const origin = validateOrigin(new URL(data.data.issuer).origin);
    if (data.data.issuer !== origin + '/api/auth') throw new CliError('The configured agent issuer is invalid.', 3);
    let account: ReturnType<typeof privateKeyToAccount>;
    try { account = privateKeyToAccount(file.data.privateKey as `0x${string}`); }
    catch { throw new CliError('The persistent agent key is invalid.', 3); }
    if (account.address.toLowerCase() !== data.data.address) throw new CliError('The saved key does not match the agent identity.', 3);
    return { account, origin, issuer: data.data.issuer, address: data.data.address, domain: new URL(origin).host };
  }

  function initialize(originInput: string) {
    const origin = validateOrigin(originInput);
    safeDirectory(base);
    if (readPrivate(runtime) || readPrivate(keyPath)) {
      const existing = read();
      if (existing.origin !== origin) throw new CliError('This agent runtime already has a different trusted issuer.', 3);
      return existing;
    }
    // Reserve the one runtime slot atomically. Interrupted initialization
    // leaves the marker behind so a missing key fails closed on retry.
    let fd: number;
    try { fd = openSync(runtime, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600); }
    catch { throw new CliError('This agent runtime is already claimed. Read its existing identity before retrying.', 3); }
    try {
      const privateKey = generatePrivateKey(), account = privateKeyToAccount(privateKey);
      writeFileSync(fd, JSON.stringify({ issuer: origin + '/api/auth', address: account.address.toLowerCase() }) + '\n');
      writePrivate(keyPath, { privateKey });
    } finally { closeSync(fd); }
    return read();
  }

  return { directory, lock, read, initialize };
}

export type AgentIdentity = ReturnType<ReturnType<typeof agentIdentityStore>['read']>;
export function publicAgentIdentity(identity: AgentIdentity) {
  return { agent_id: identity.address + '@' + identity.domain, issuer: identity.issuer, address: identity.address, chain_id: 1 };
}
