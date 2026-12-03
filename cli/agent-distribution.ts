import { dirname } from 'node:path';
import { CliError, enforceInstalledAgentStorage, safeDirectory } from './auth';
import { verifyAgentProvider } from './agent-discovery';
import { agentIdentityStore } from './identity';
import { parseOptions, reportError, runAgentOperation } from './agent-command';

const commands = new Set(['init', 'identity', 'login', 'token', 'request-id', 'iat', 'create', 'list', 'get', 'update', 'delete', 'logout']);

// This entry is imported by the npm wrapper. No credential logic is implemented
// in that wrapper or selected by a user-controlled execution flag.
export async function runAgentCommand(args: string[]) {
  try {
    const [operation, ...flags] = args;
    if (!commands.has(operation)) throw new CliError('Unknown agent command. Run agent-auth help.', 2);
    enforceInstalledAgentStorage();
    const parsed = parseOptions([operation, ...flags]);
    await runAgentOperation(operation, parsed.flags, parsed.args, true);
  } catch (error) {
    reportError(error);
  }
}

export async function checkAgentRuntime(origin?: string) {
  enforceInstalledAgentStorage();
  const store = agentIdentityStore();
  safeDirectory(dirname(store.directory));
  const unlock = await store.lock();
  try {
    const target = origin || process.env.AGENT_AUTH_ORIGIN;
    return target ? { issuer: await verifyAgentProvider(target) } : {};
  } finally {
    unlock();
  }
}
