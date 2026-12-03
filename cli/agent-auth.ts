import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createSiweMessage, parseSiweMessage } from 'viem/siwe';
import { z } from 'zod';
import { CliError, readPrivate, writePrivate } from './auth';
import { agentTokenPath, walletSessionGrant } from './agent-discovery';
import { type AgentIdentity, agentIdentityStore, publicAgentIdentity } from './identity';

const resource = 'urn:walletgate:agent-management';
const statement = 'Authorize autonomous application management for this WalletGate identity.';
const scopes = ['clients:register', 'clients:read', 'clients:update', 'clients:delete'] as const;
const scopeType = z.enum(scopes);
const publicClientId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const agentApplication = z.object({
  clientId: publicClientId,
  name: z.string(),
  redirectUris: z.array(z.string()),
  createdAt: z.string(),
  profile: z.string(),
});
type Scope = typeof scopes[number];
type Outcome = 'recoverable' | 'terminal' | 'indeterminate';
type Json = Record<string, unknown>;
const expiryReasons = new Set(['agent_session_expired','agent_token_expired','agent_iat_expired','agent_iat_consumed']);
const reasons = new Set([...expiryReasons, 'agent_revoked', 'agent_suspended', 'agent_denied', 'agent_session_required', 'agent_registration_not_found']);
const maxAttempts = 3;
const stepLimit = 60_000, timeout = 15_000;
const agentPath = '/api/auth/agent/';

export class AgentError extends CliError {
  constructor(message: string, public outcome: Outcome, public reason: string, public status = 0) {
    super(message, outcome === 'terminal' ? 3 : outcome === 'recoverable' ? 5 : 7);
  }
}
const protocolError = () => new AgentError('The issuer response did not match the agent protocol.', 'terminal', 'protocol_error');
const hasReason = (error: unknown, ...expected: string[]) => error instanceof AgentError && expected.includes(error.reason);
const resultUnknown = (message: string) => new AgentError(message, 'indeterminate', 'outcome_unknown');
function record(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw protocolError();
  return value as Json;
}
function readBody(response: Response) { return response.json().then(record); }

const cookiePair = (response: Response, name: string) =>
  response.headers.getSetCookie().map(value => value.split(';')[0]).find(value =>
    value.startsWith(name + '=') && /^[A-Za-z0-9_%.=+/-]+$/.test(value.slice(name.length + 1)));

const tokenSchema = z.object({
  value: z.string().regex(/^[A-Za-z0-9_-]{20,128}$/), expiresAt: z.number().int(),
}).strict();
const credentialSchema = z.object({
  issuer: z.string(), address: z.string(), cookie: z.string(), expiresAt: z.number().int(),
  tokens: z.record(z.string(), tokenSchema),
}).strict();
type Credential = z.infer<typeof credentialSchema>;
type Body = { requestId: string; name: string; redirectUris: string[]; machine?: {operations: string[]} };

export function agentExecution(operation: string, explicitScopes: string[] = []) {
  const store = agentIdentityStore();
  const identity = store.read();
  const secure = identity.origin.startsWith('https:');
  const cookieName = (secure ? '__Secure-' : '') + 'better-auth.session_token';
  const attemptName = secure ? '__Host-walletgate-agent-attempt' : 'walletgate-agent-attempt';
  const credentialFile = join(store.directory, 'session.json');
  let credential = load();
  let recovered = false;

  function load(): Credential | null {
    const state = readPrivate(credentialFile);
    if (!state) return null;
    const parsed = credentialSchema.safeParse(state);
    if (!parsed.success || parsed.data.issuer !== identity.issuer || parsed.data.address !== identity.address ||
      !parsed.data.cookie.startsWith(cookieName + '=') || !/^[A-Za-z0-9_%.=+/-]+$/.test(parsed.data.cookie.slice(cookieName.length+1)))
      throw new AgentError('Protected session state does not match this agent identity.', 'terminal', 'invalid_local_state');
    return parsed.data;
  }
  function save(next: Credential) { writePrivate(credentialFile, next); credential = next; }

  function requestedScopes(required: string[] = []) {
    const selected = [...required, ...explicitScopes];
    if (new Set(selected).size !== selected.length || selected.some(scope => !scopeType.safeParse(scope).success))
      throw new AgentError('Request distinct supported management scopes.', 'terminal', 'invalid_scope');
    return (selected as Scope[]).sort().join(' ');
  }

  async function request(path: string, init: RequestInit, safe: boolean, deadline = Date.now() + stepLimit,
    budget = { remaining: maxAttempts }) {
    while (budget.remaining > 0) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const attempt = maxAttempts - budget.remaining--;
      let response: Response | undefined, body: Json | undefined;
      try {
        response = await fetch(identity.origin + path, { ...init, redirect: 'error', signal: AbortSignal.timeout(Math.min(timeout, remaining)) });
        body = await readBody(response);
      } catch {
        if (!safe && (!response || response.ok || response.status >= 500)) throw resultUnknown('The request outcome is unknown.');
      }
      if (response?.ok && body) return { response, body };
      const status = response?.status ?? 0;
      if (response && status < 500 && status !== 429 && !response.ok) {
        const remote = body?.code ?? body?.error_description;
        const reason = typeof remote === 'string' && reasons.has(remote) ? remote : 'request_denied';
        throw new AgentError('WalletGate denied the agent request.', 'terminal', reason, status);
      }
      if (!safe && status !== 429) throw resultUnknown('The request outcome is unknown.');
      if (budget.remaining === 0) {
        if (status === 429) throw new AgentError('The server rate limit was reached. Retry later.', 'recoverable', 'rate_limit', 429);
        break;
      }
      const retryAfter = response?.headers.get('retry-after') ?? response?.headers.get('x-retry-after');
      const instructed = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 :
        retryAfter ? Math.max(0, Date.parse(retryAfter) - Date.now()) : 0;
      const wait = Math.max(2 ** attempt * 1000, Number.isFinite(instructed) ? instructed : 0);
      if (Date.now() + wait >= deadline) {
        if (status === 429) throw new AgentError('The server retry window exceeds this step budget.', 'recoverable', 'rate_limit', 429);
        break;
      }
      await delay(wait);
    }
    throw new AgentError('Temporary connectivity or service failure. Retry the same operation.', 'recoverable', 'temporary_failure');
  }

  const headlessHeaders = (cookie?: string, type = 'application/json') => ({
    origin: identity.origin, 'x-walletgate-agent': '1', 'content-type': type, ...(cookie ? { cookie } : {}),
  });

  async function login() {
    const deadline = Date.now() + stepLimit;
    const proofBudget = { remaining: maxAttempts };
    while (proofBudget.remaining > 0 && Date.now() < deadline) {
      const challenge = await request(agentPath + 'challenge', { method: 'POST', headers: headlessHeaders(),
        body: JSON.stringify({ address: identity.address, chainId: 1 }) }, true, deadline);
      const message = verifyChallenge(identity, challenge.body);
      const attemptCookie = cookiePair(challenge.response, attemptName);
      if (!attemptCookie) throw protocolError();
      const signature = await identity.account.signMessage({ message });
      let signed;
      try {
        // The proof consumes its challenge. If the response is lost, obtain a
        // fresh challenge for the same identity instead of replaying proof.
        signed = await request(agentPath + 'verify', { method: 'POST', headers: headlessHeaders(attemptCookie),
          body: JSON.stringify({ message, signature }) }, false, deadline, proofBudget);
      } catch (error) {
        if (!hasReason(error, 'outcome_unknown')) throw error;
        const wait = 2 ** (maxAttempts - proofBudget.remaining - 1) * 1000;
        if (proofBudget.remaining === 0 || Date.now() + wait >= deadline) break;
        await delay(wait);
        continue;
      }
      const cookie = cookiePair(signed.response, cookieName), expiresAt = signed.body.expires_at;
      if (!cookie || signed.body.success !== true || typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt) ||
          expiresAt <= Date.now() || expiresAt > Date.now() + 3_600_000) throw protocolError();
      save({ issuer: identity.issuer, address: identity.address, cookie, expiresAt, tokens: {} });
      return { ...publicAgentIdentity(identity), session_expires_at: expiresAt };
    }
    throw new AgentError('Temporary sign-in failure. Retry with the same identity.', 'recoverable', 'temporary_failure');
  }

  async function logout() {
    if (!credential) return { logged_out: true };
    try {
      const r = await request(agentPath + 'logout', { method: 'POST', headers: headlessHeaders(credential.cookie), body: '{}' }, true);
      if (r.body.success !== true) throw protocolError();
    } catch {
      throw new AgentError('Logout is incomplete. Protected session state was retained for an authorized retry.', 'indeterminate', 'logout_incomplete');
    }
    unlinkSync(credentialFile);
    return { logged_out: true };
  }

  async function renewSession() {
    if (recovered) throw new AgentError('Automatic authentication recovery was already used for this operation.', 'recoverable', 'recovery_exhausted');
    recovered = true;
    await login();
  }

  async function access(scope: string, deadline?: number, fresh = false) {
    if (!scope) throw new AgentError('Request at least one management scope.', 'terminal', 'invalid_scope');
    if (!credential) await login();
    const current = credential!.tokens[scope];
    if (!fresh && current && current.expiresAt * 1000 > Date.now() && credential!.expiresAt > Date.now()) return current;
    async function issue() {
      return request(agentTokenPath, {
        method: 'POST', headers: headlessHeaders(credential!.cookie, 'application/x-www-form-urlencoded'),
        body: new URLSearchParams({ grant_type: walletSessionGrant, resource, client_id: 'walletgate-agent', scope }),
      }, true, deadline);
    }
    let issued;
    try { issued = await issue(); }
    catch (error) {
      if (!hasReason(error, 'agent_session_expired')) throw error;
      await renewSession();
      issued = await issue();
    }
    const value = tokenSchema.safeParse({ value: issued.body.access_token, expiresAt: issued.body.expires_at });
    if (!value.success || issued.body.scope !== scope || String(issued.body.token_type).toLowerCase() !== 'bearer' ||
        'refresh_token' in issued.body || 'id_token' in issued.body || value.data.expiresAt * 1000 > credential!.expiresAt) throw protocolError();
    const tokens = Object.fromEntries(Object.entries(credential!.tokens).filter(([,token]) => token.expiresAt * 1000 > Date.now()));
    save({ ...credential!, tokens: { ...tokens, [scope]: value.data } });
    return value.data;
  }
  async function authenticated(path: string, scope: string, method: string, body?: unknown, extra?: Record<string,string>,
    safe = true, deadline = Date.now() + stepLimit) {
    async function send() {
      const token = await access(scope, deadline);
      return request(path, { method, headers: { authorization: 'Bearer ' + token.value, 'content-type': 'application/json', ...extra },
        body: body === undefined ? undefined : JSON.stringify(body) }, safe, deadline);
    }
    try { return await send(); }
    catch (error) {
      if (!hasReason(error, 'agent_token_expired', 'agent_session_expired')) throw error;
      if (hasReason(error, 'agent_session_expired')) await renewSession();
      else {
        const tokens = { ...credential!.tokens };
        delete tokens[scope];
        save({ ...credential!, tokens });
      }
      return send();
    }
  }
  const defaultScope: Record<string, Scope> = { list:'clients:read', get:'clients:read', update:'clients:update', delete:'clients:delete' };
  async function api(path: string, method = 'GET', body?: unknown, extra?: Record<string,string>) {
    const scope = requestedScopes([defaultScope[operation]]);
    const mutation = method === 'PATCH' || method === 'DELETE';
    const verify = mutation && explicitScopes.includes('clients:read');
    if (verify) await authenticated(path, scope, 'GET');
    try {
      const data = (await authenticated(path, scope, method, body, extra, !mutation)).body;
      if (mutation) {
        const response = z.object({ clientId: publicClientId, outcome: z.literal(method === 'PATCH' ? 'updated' : 'deleted') }).safeParse(data);
        if (!response.success) throw resultUnknown('The issuer returned an unexpected change result.');
        return response.data;
      }
      const schema = operation === 'list' ? z.object({ applications: z.array(agentApplication) }) : z.object({ application: agentApplication });
      const response = schema.safeParse(data);
      if (!response.success) throw protocolError();
      return response.data;
    }
    catch (error) {
      if (!hasReason(error, 'outcome_unknown') || !mutation) throw error;
      if (verify) {
        try {
          const result = agentApplication.parse((await authenticated(path, scope, 'GET')).body.application);
          const expected = body as { name?: string; redirectUris?: string[] } | undefined;
          if (method === 'PATCH' && result.name === expected?.name?.trim() && JSON.stringify(result.redirectUris) === JSON.stringify(expected?.redirectUris))
            return { clientId: result.clientId, outcome: 'updated', reconciled: true };
        } catch (verificationError) {
          if (method === 'DELETE' && verificationError instanceof AgentError && verificationError.status === 404)
            return { clientId: decodeURIComponent(path.split('/').at(-1)!), outcome: 'deleted', reconciled: true };
        }
      }
      throw resultUnknown('The change may have been applied. Its outcome could not be verified with the current authority.');
    }
  }

  function registrationScope(body: Body) {
    return requestedScopes(['clients:register', ...(body.machine?.operations ?? []).map(operation => 'clients:' + operation)]);
  }
  async function ticket(body: Body, scope: string, deadline: number) {
    const r = await authenticated('/api/management/iat', scope, 'POST', body, undefined, true, deadline);
    const value = r.body.initial_access_token, expiresAt = r.body.expires_at;
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{20,128}$/.test(value) || typeof expiresAt !== 'number') throw protocolError();
    return { initial_access_token: value, expires_at: expiresAt };
  }
  async function getIat(body: Body) { return ticket(body, registrationScope(body), Date.now() + stepLimit); }
  async function register(body: Body) {
    const scope = registrationScope(body), deadline = Date.now() + stepLimit;
    const pending = join(store.directory, 'registration-' + body.requestId + '.json');
    const authority = join(store.directory, 'registration-' + body.requestId + '-authority.json');
    let previous = readPrivate(pending);
    if (!previous) {
      try { writePrivate(pending, body, false); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        previous = readPrivate(pending);
      }
    }
    if (previous && JSON.stringify(previous) !== JSON.stringify(body))
      throw new AgentError('Existing request ID has different registration metadata.', 'terminal', 'registration_metadata_changed');

    async function reconcile() {
      const stored = readPrivate(authority);
      const original = stored === null ? undefined : tokenSchema.safeParse(stored);
      if (original && !original.success) throw new AgentError('Protected registration state is invalid.', 'terminal', 'invalid_local_state');
      try {
        if (original?.data && original.data.expiresAt * 1000 > Date.now()) {
          try {
            return (await request('/api/applications', {
              method: 'POST', headers: { authorization: 'Bearer ' + original.data.value, 'content-type': 'application/json' },
              body: JSON.stringify(body),
            }, true, deadline)).body;
          } catch (error) {
            if (!hasReason(error, 'agent_token_expired', 'agent_session_expired')) throw error;
          }
        }
        return (await authenticated('/api/applications', scope, 'POST', body, undefined, true, deadline)).body;
      } catch (error) {
        if (hasReason(error, 'agent_registration_not_found')) return null;
        throw error;
      }
    }

    let authorization: Awaited<ReturnType<typeof ticket>> | undefined;
    if (previous) {
      const existing = await reconcile();
      if (existing) return existing;
    }
    const submissionBudget = { remaining: maxAttempts };
    while (submissionBudget.remaining > 0 && Date.now() < deadline) {
      if (!authorization || authorization.expires_at <= Date.now()) {
        authorization = await ticket(body, scope, deadline);
        writePrivate(authority, credential!.tokens[scope]);
      }
      try {
        return (await request('/api/applications', { method: 'POST',
          headers: { authorization: 'Bearer ' + authorization.initial_access_token, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }, false, deadline, submissionBudget)).body;
      } catch (error) {
        if (!hasReason(error, 'outcome_unknown', 'agent_iat_expired', 'agent_iat_consumed','agent_token_expired','agent_session_expired')) throw error;
        try {
          const existing = await reconcile();
          if (existing) return existing;
        } catch (reconciliationError) {
          if (hasReason(error, 'outcome_unknown') && reconciliationError instanceof AgentError && reconciliationError.outcome === 'recoverable')
            throw resultUnknown('Registration may have committed. Retry the same request ID and metadata.');
          throw reconciliationError;
        }
        if (!hasReason(error, 'outcome_unknown')) authorization = undefined;
        const wait = 2 ** (maxAttempts - submissionBudget.remaining - 1) * 1000;
        if (submissionBudget.remaining === 0 || Date.now() + wait >= deadline) break;
        await delay(wait);
      }
    }
    throw resultUnknown('Registration outcome is unresolved. Retry the same request ID and metadata.');
  }

  return { directory: store.directory, login, logout, api, getIat, register,
    identity: () => publicAgentIdentity(identity),
    async token() { const scope = requestedScopes(), token = await access(scope, undefined, true); return { scope, expires_at: token.expiresAt }; },
    requestId: () => ({ request_id: randomUUID() }),
  };
}

export type AgentExecution = ReturnType<typeof agentExecution>;
function verifyChallenge(identity: AgentIdentity, challenge: Json) {
  if (typeof challenge.message !== 'string' || challenge.message.length > 4096) throw protocolError();
  try {
    const parsed = parseSiweMessage(challenge.message);
    const now = Date.now(), issued = parsed.issuedAt?.getTime(), expiry = parsed.expirationTime?.getTime();
    if (parsed.address?.toLowerCase() !== identity.address || challenge.address !== identity.address ||
        parsed.domain !== identity.domain || parsed.uri !== identity.origin || parsed.statement !== statement ||
        parsed.version !== '1' || parsed.chainId !== 1 || !parsed.nonce || !/^[A-Za-z0-9]{8,128}$/.test(parsed.nonce) ||
        !issued || issued > now || !expiry || expiry <= now || expiry - issued > 300_000 ||
        new Date(expiry).toISOString() !== challenge.expiresAt ||
        parsed.resources || parsed.requestId || parsed.notBefore || parsed.scheme ||
        createSiweMessage({ address: identity.account.address, chainId: 1, domain: identity.domain, uri: identity.origin,
          version: '1', nonce: parsed.nonce, issuedAt: parsed.issuedAt, expirationTime: parsed.expirationTime, statement }) !== challenge.message)
      throw protocolError();
    return challenge.message;
  } catch { throw protocolError(); }
}
