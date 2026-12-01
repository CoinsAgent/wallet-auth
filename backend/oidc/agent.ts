import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { GenericEndpointContext } from '@better-auth/core';
import { APIError } from 'better-auth/api';
import { getOAuthProviderApi, oauthProvider, type OAuthOptions, type Scope } from '@better-auth/oauth-provider';
import { getGrant, grantActive, hashManagement, type ManagementGrant } from './management';

export const AGENT_CLIENT = 'walletgate-agent';
export const AGENT_RESOURCE = 'urn:walletgate:agent-management';
export const AGENT_GRANT = 'urn:walletgate:oauth:grant-type:wallet-session';
export const AGENT_SCOPES = ['clients:register', 'clients:read', 'clients:update', 'clients:delete'] as const;
export const AGENT_METHOD = 'siwe-agent';
export const AGENT_STATEMENT = 'Authorize autonomous application management for this WalletGate identity.';
export const agentTables = ['agentIat', 'agentGrant', 'agentSession', 'agentSuspension'] as const;

export const agentSchema = `
CREATE TABLE agentSession (id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE, credential TEXT NOT NULL UNIQUE, expiresAt INTEGER NOT NULL, revoked INTEGER);
CREATE INDEX agentSession_owner ON agentSession (owner);
CREATE TABLE agentGrant (id TEXT PRIMARY KEY REFERENCES managementGrant(id) ON DELETE CASCADE, sessionId TEXT NOT NULL REFERENCES agentSession(id) ON DELETE CASCADE, scopes TEXT NOT NULL);
CREATE INDEX agentGrant_session ON agentGrant (sessionId);
CREATE TABLE agentIat (token TEXT PRIMARY KEY REFERENCES managementIat(token) ON DELETE CASCADE, digest TEXT NOT NULL);
CREATE TABLE agentSuspension (owner TEXT PRIMARY KEY, suspendedAt INTEGER NOT NULL);
${agentTables.flatMap(table => ['INSERT', 'UPDATE', 'DELETE'].map(action =>
  `CREATE TRIGGER walletgate_fence_${table}_${action} BEFORE ${action} ON ${table} WHEN walletgate_generation() != (SELECT generation FROM walletgateIdentityState WHERE id = 1) BEGIN SELECT RAISE(ABORT, 'WalletGate reset: restart this connection'); END;`)).join('\n')}
`;
type SessionRecord = { id: string; owner: string; expiresAt: number; revoked: number | null };
type GrantRecord = { id: string; sessionId: string; scopes: string };
type SessionAuthority = { id: string; address: string; expiresAt: number };
type AgentScope = typeof AGENT_SCOPES[number];
export type AgentOwnerGrant = ManagementGrant & { agentScopes: AgentScope[] };
export type AgentDenial = 'agent_session_expired' | 'agent_token_expired' | 'agent_iat_expired' |
  'agent_revoked' | 'agent_suspended' | 'agent_denied' | 'agent_session_required';
type AgentAuthentication = { grant: AgentOwnerGrant } | { denial: AgentDenial } | null;

export function assertAgentStorage(db: Database.Database) {
  try {
    db.prepare('SELECT id,owner,credential,expiresAt,revoked FROM agentSession LIMIT 0').all();
    db.prepare('SELECT id,sessionId,scopes FROM agentGrant LIMIT 0').all();
    db.prepare('SELECT token,digest FROM agentIat LIMIT 0').all();
    db.prepare('SELECT owner,suspendedAt FROM agentSuspension LIMIT 0').all();
    if (!db.prepare('SELECT 1 FROM oauthClient c JOIN oauthClientResource a ON a.clientId=c.clientId JOIN oauthResource r ON a.resourceId=r.identifier WHERE c.clientId=? AND c.tokenEndpointAuthMethod=? AND r.identifier=?').get(AGENT_CLIENT, 'none', AGENT_RESOURCE)) throw new Error();
  } catch {
    throw new Error('Agent storage is incompatible. Initialize a new local/test database. Startup does not migrate or reset existing storage.');
  }
}

function resourceScopes(db: Database.Database): readonly AgentScope[] {
  const resource = db.prepare('SELECT allowedScopes FROM oauthResource WHERE identifier = ? AND disabled IS NOT 1')
    .get(AGENT_RESOURCE) as { allowedScopes: string | null } | undefined;
  return !resource ? [] : resource.allowedScopes === null ? AGENT_SCOPES : JSON.parse(resource.allowedScopes) as AgentScope[];
}

const sessionRecord = (db: Database.Database, id: string) =>
  db.prepare('SELECT id, owner, expiresAt, revoked FROM agentSession WHERE id = ?').get(id) as SessionRecord | undefined;
const suspended = (db: Database.Database, owner: string) =>
  !!db.prepare('SELECT 1 FROM agentSuspension WHERE owner = ?').get(owner);

function revokeSession(db: Database.Database, id: string, now: number) {
  db.prepare('UPDATE agentSession SET revoked = COALESCE(revoked, ?) WHERE id = ?').run(now, id);
  db.prepare('UPDATE managementGrant SET revoked = COALESCE(revoked, ?) WHERE id IN (SELECT id FROM agentGrant WHERE sessionId = ?)').run(now, id);
  db.prepare('UPDATE oauthAccessToken SET revoked = COALESCE(revoked, ?) WHERE clientId = ? AND referenceId IN (SELECT id FROM agentGrant WHERE sessionId = ?)').run(now, AGENT_CLIENT, id);
  db.prepare('DELETE FROM session WHERE id = ? AND authMethod = ?').run(id, AGENT_METHOD);
}

export function setAgentSuspension(db: Database.Database, owner: string, suspend: boolean) {
  if (!/^0x[0-9a-f]{40}$/.test(owner)) throw new Error('Use a canonical wallet address.');
  db.transaction(() => {
    if (!suspend) {
      db.prepare('DELETE FROM agentSuspension WHERE owner = ?').run(owner);
      return;
    }
    const now = Date.now();
    db.prepare('INSERT OR IGNORE INTO agentSuspension VALUES (?, ?)').run(owner, now);
    const sessions = db.prepare('SELECT id FROM agentSession WHERE owner = ? AND revoked IS NULL').all(owner) as { id: string }[];
    for (const session of sessions) revokeSession(db, session.id, now);
  }).immediate();
}

export function agentGrantRecord(db: Database.Database, id: string): GrantRecord | undefined {
  // Disabled deployments can still read the previous schema and must refuse
  // agent IATs on databases that have the new tables.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agentGrant'").get()) return;
  return db.prepare('SELECT id,sessionId,scopes FROM agentGrant WHERE id = ?').get(id) as GrantRecord | undefined;
}

function checkGrant(db: Database.Database, grant: ManagementGrant, record: GrantRecord): AgentDenial | null {
  if (suspended(db, grant.owner)) return 'agent_suspended';
  const session = sessionRecord(db, record.sessionId);
  if (!session || session.owner !== grant.owner || grant.revoked || session.revoked) return 'agent_revoked';
  if (session.expiresAt <= Date.now()) return 'agent_session_expired';
  const native = db.prepare('SELECT expiresAt FROM session WHERE id = ? AND authMethod = ? AND userId = ? AND walletAddress = ?').get(session.id, AGENT_METHOD, grant.owner, grant.owner) as { expiresAt: string } | undefined;
  if (!native) return 'agent_revoked';
  if (new Date(native.expiresAt).getTime() <= Date.now()) return 'agent_session_expired';
  if (grant.expiresAt <= Date.now()) return 'agent_token_expired';
  return grantActive(grant) ? null : 'agent_denied';
}

export function agentIatDenial(db: Database.Database, grant: ManagementGrant, enabled: boolean) {
  const record = agentGrantRecord(db, grant.id);
  if (!record) return null;
  if (!enabled || !resourceScopes(db).includes('clients:register')) return 'agent_denied';
  return checkGrant(db, grant, record);
}
export function agentIatActive(db: Database.Database, grant: ManagementGrant, enabled: boolean) {
  return !agentIatDenial(db, grant, enabled);
}

export function createAgentAuthorization(deps: {
  db: Database.Database;
  origin: string;
  allowDelete: boolean;
  identity: (headers: Headers) => Promise<SessionAuthority | null>;
  credential: (headers: Headers) => string;
  context: () => Promise<GenericEndpointContext>;
}) {
  const { db, origin } = deps;
  const allowed = (scope: AgentScope) => scope !== 'clients:delete' || deps.allowDelete;
  const options: OAuthOptions<Scope[]> = {
    loginPage: '/oidc-login', consentPage: '/oidc-consent', disableJwtPlugin: true,
    storeClientSecret: 'encrypted', storeTokens: 'hashed', accessTokenExpiresIn: 900,
    scopes: [...AGENT_SCOPES], grantTypes: ['authorization_code'],
    extensions: [{ grants: { [AGENT_GRANT]: issue } }],
  };

  async function issue({ ctx, provider }: Parameters<NonNullable<NonNullable<typeof options.extensions>[number]['grants']>[string]>[0]) {
    const identity = ctx.headers ? await deps.identity(ctx.headers) : null;
    if (!identity) {
      const record = ctx.headers && sessionForCredential(deps.credential(ctx.headers));
      const reason = !record ? 'agent_session_required' : suspended(db, record.owner) ? 'agent_suspended' :
        record.revoked ? 'agent_revoked' : record.expiresAt <= Date.now() ? 'agent_session_expired' : 'agent_denied';
      throw invalid('invalid_grant', reason);
    }
    const session = sessionRecord(db, identity.id);
    if (suspended(db, identity.address)) throw invalid('invalid_grant', 'agent_suspended');
    if (!session || session.owner !== identity.address || session.revoked) throw invalid('invalid_grant', 'agent_revoked');
    const deadline = Math.floor(Math.min(session.expiresAt, identity.expiresAt) / 1000);
    const remaining = deadline - Math.floor(Date.now() / 1000);
    if (remaining <= 0) throw invalid('invalid_grant', 'agent_session_expired');
    const scopes = typeof ctx.body.scope === 'string' ? ctx.body.scope.split(' ') as AgentScope[] : [];
    if (!scopes.length || scopes.some(scope => !AGENT_SCOPES.includes(scope) || !allowed(scope)) ||
      new Set(scopes).size !== scopes.length) throw invalid('invalid_scope', 'agent_denied');
    const policy = resourceScopes(db);
    if (scopes.some(scope => !policy.includes(scope)))
      throw invalid('invalid_scope', 'agent_denied');
    const { client } = await provider.authenticateClient({ requireCredentials: false, scopes });
    if (client.clientId !== AGENT_CLIENT || client.tokenEndpointAuthMethod !== 'none' || ctx.body.resource !== AGENT_RESOURCE)
      throw invalid('invalid_target', 'agent_denied');
    const user = await ctx.context.internalAdapter.findUserById(identity.address);
    if (!user || user.id !== identity.address) throw invalid('invalid_grant', 'agent_denied');
    const id = randomUUID(), now = Date.now();
    const issuance: GenericEndpointContext = { ...ctx, json: async body => body };
    const native = getOAuthProviderApi(issuance, { ...options, accessTokenExpiresIn: Math.min(900, remaining) }, AGENT_GRANT);
    const result = await native.issueTokens({
      client, user, sessionId: identity.id, referenceId: id, resources: [AGENT_RESOURCE], scopes,
    });
    // Do not return a token past the authoritative deadline if the second
    // boundary advanced during issuance. The caller rolls back this response.
    if (result.scope !== scopes.join(' ')) throw new APIError('INTERNAL_SERVER_ERROR', { error: 'server_error' });
    if (result.expires_at > deadline || Date.now() >= Math.min(identity.expiresAt, result.expires_at * 1000)) {
      throw new APIError('INTERNAL_SERVER_ERROR', { error: 'server_error', error_description: 'Session deadline reached during issuance.' });
    }
    db.prepare('INSERT INTO managementGrant (id,owner,label,permissions,registration,createdAt,lastActivity,expiresAt,activated) VALUES (?,?,?,?,?,?,?,?,1)')
      .run(id, identity.address, 'Agent identity', '{}', Number(scopes.includes('clients:register')), now, now, result.expires_at * 1000);
    db.prepare('INSERT INTO agentGrant (id, sessionId, scopes) VALUES (?,?,?)').run(id, identity.id, JSON.stringify(scopes));
    return result;
  }

  function invalid(error: string, reason: AgentDenial) {
    return new APIError('BAD_REQUEST', { error, error_description: reason });
  }

  function recordSession(session: SessionAuthority, credential: string) {
    db.prepare('INSERT INTO agentSession (id,owner,credential,expiresAt,revoked) VALUES (?,?,?,?,?)')
      .run(session.id, session.address, hashManagement(credential), session.expiresAt,
        suspended(db, session.address) ? Date.now() : null);
  }

  function sessionForCredential(credential: string) {
    if (!credential) return;
    return db.prepare('SELECT id,owner,expiresAt,revoked FROM agentSession WHERE credential = ?').get(hashManagement(credential)) as SessionRecord | undefined;
  }

  function logout(credential: string) {
    const row = sessionForCredential(credential);
    if (!row) return false;
    revokeSession(db, row.id, Date.now());
    return true;
  }

  async function authenticate(headers: Headers): Promise<AgentAuthentication> {
    const raw = /^Bearer ([A-Za-z0-9_-]{20,128})$/.exec(headers.get('authorization') ?? '')?.[1];
    if (!raw) return null;
    const ctx = { ...await deps.context(), headers };
    const provider = getOAuthProviderApi(ctx, options);
    const row = db.prepare('SELECT referenceId,sessionId,revoked FROM oauthAccessToken WHERE token = ? AND clientId = ?')
      .get(await provider.hashToken(raw, 'access_token'), AGENT_CLIENT) as { referenceId: string; sessionId: string | null; revoked: number | null } | undefined;
    if (!row) return null;
    const grant = getGrant(db, row.referenceId), record = agentGrantRecord(db, row.referenceId);
    if (!grant || !record) return { denial: 'agent_revoked' };
    const denial = checkGrant(db, grant, record);
    if (denial) return { denial };
    if (row.revoked || row.sessionId !== record.sessionId) return { denial: 'agent_revoked' };
    const token = await provider.validateAccessToken(raw, AGENT_CLIENT);
    const scopes = JSON.parse(record.scopes) as AgentScope[];
    if (!token.active || token.iss !== origin + '/api/auth' || token.sub !== grant.owner || token.client_id !== AGENT_CLIENT ||
        ![token.aud].flat().includes(AGENT_RESOURCE) || token.scope !== scopes.join(' ') || token.exp !== grant.expiresAt / 1000)
      return { denial: 'agent_denied' };
    const permitted = grantedScopes(grant.id);
    return { grant: { ...grant, registration: Number(permitted.includes('clients:register')), agentScopes: permitted } };
  }

  function grantedScopes(id: string) {
    const record = agentGrantRecord(db, id);
    const policy = resourceScopes(db);
    return record ? (JSON.parse(record.scopes) as AgentScope[]).filter(scope => allowed(scope) && policy.includes(scope)) : [];
  }

  async function revokeAccess(raw: string) {
    if (!/^[A-Za-z0-9_-]{20,128}$/.test(raw)) return;
    const provider = getOAuthProviderApi(await deps.context(), options);
    const hash = await provider.hashToken(raw, 'access_token');
    const row = db.prepare('SELECT referenceId FROM oauthAccessToken WHERE token = ? AND clientId = ?')
      .get(hash, AGENT_CLIENT) as { referenceId: string } | undefined;
    if (!row || !agentGrantRecord(db, row.referenceId)) return;
    const now = Date.now();
    db.prepare('UPDATE managementGrant SET revoked = COALESCE(revoked, ?) WHERE id = ?').run(now, row.referenceId);
    db.prepare('UPDATE oauthAccessToken SET revoked = COALESCE(revoked, ?) WHERE token = ? AND clientId = ?').run(now, hash, AGENT_CLIENT);
  }

  function canReconcile(grant: AgentOwnerGrant, originalId: string, input: string) {
    const original = getGrant(db, originalId), record = agentGrantRecord(db, originalId);
    if (!original || !record || original.owner !== grant.owner || original.revoked || suspended(db, grant.owner)) return false;
    const session = sessionRecord(db, record.sessionId);
    if (!session || session.revoked || session.owner !== grant.owner) return false;
    if (grant.id === originalId) return true;
    const iat = db.prepare('SELECT i.expiresAt FROM agentIat a JOIN managementIat i ON i.token = a.token WHERE i.grantId = ? AND i.consumed = 1 AND a.digest = ?')
      .get(originalId, hashManagement(input)) as { expiresAt: number } | undefined;
    return Math.min(original.expiresAt, session.expiresAt, iat?.expiresAt ?? Infinity) <= Date.now();
  }

  return { plugin: oauthProvider(options), authenticate, recordSession, sessionForCredential, logout, grantedScopes, revokeAccess, canReconcile };
}
