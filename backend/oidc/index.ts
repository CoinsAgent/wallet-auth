import type Database from 'better-sqlite3';
import { oauthProvider, oauthDeviceAuthorization, DEVICE_CODE_GRANT_TYPE, type OAuthOptions, type Scope } from '@better-auth/oauth-provider';
import { deviceTokenPolicy } from './device';
import { jwt } from 'better-auth/plugins';
import { CLI_CLIENT, MANAGEMENT_RESOURCE, MANAGEMENT_SCOPES, managementTokenPolicy, getGrant, grantActive, hashManagement } from './management';
import { tokenPolicy, TOKEN_SECONDS, FAMILY_SECONDS } from './policy';
import { MACHINE_SCOPES } from './machine';
export { createMachineManagement, issueMachineToken, approvedMachineRegistration, completeMachineRegistration, recordAgentMachineApproval, machineSchema, machineTables, assertMachineStorage, MACHINE_SCOPES, MACHINE_RESOURCE } from './machine';
export { createProtocol } from './protocol';

import { agentIatActive } from './agent';
export { createAgentAuthorization, assertAgentStorage, setAgentSuspension, agentSchema, agentTables,
  agentGrantRecord, agentIatActive, agentIatDenial, AGENT_CLIENT, AGENT_GRANT, AGENT_RESOURCE, AGENT_SCOPES, AGENT_METHOD, AGENT_STATEMENT } from './agent';
export type { AgentOwnerGrant, AgentDenial } from './agent';

export function registrationProvider(db: Database.Database, agentEnabled = false) {
  const options: OAuthOptions<Scope[]> = {
    loginPage: '/oidc-login', consentPage: '/oidc-consent', storeClientSecret: 'hashed',
    allowDynamicClientRegistration: true, allowUnauthenticatedClientRegistration: false,
    validateInitialAccessToken: async ({initialAccessToken}) => {
      const row=db.prepare('SELECT grantId,expiresAt,consumed FROM managementIat WHERE token = ?').get(hashManagement(initialAccessToken)) as {grantId:string;expiresAt:number;consumed:number}|undefined;
      const grant=row?getGrant(db,row.grantId):undefined;
      return row && !row.consumed && row.expiresAt>Date.now() && grantActive(grant) && grant.registration && agentIatActive(db, grant, agentEnabled) ? {referenceId:grant.owner}:false;
    },
    scopes: ['openid', 'offline_access', ...MACHINE_SCOPES], grantTypes: ['authorization_code', 'refresh_token', 'client_credentials'],
    clientRegistrationDefaultScopes: ['openid'], clientRegistrationAllowedScopes: ['openid'],
    accessTokenExpiresIn: TOKEN_SECONDS, idTokenExpiresIn: TOKEN_SECONDS,
    m2mAccessTokenExpiresIn: TOKEN_SECONDS,
    refreshTokenExpiresIn: FAMILY_SECONDS, codeExpiresIn: 60, refreshTokenReuseInterval: 0,
    advertisedMetadata: { claims_supported: ['sub', 'iss', 'aud', 'exp', 'iat', 'auth_time', 'nonce', 'at_hash', 'acr'] },
    clientPrivileges: () => false,
  };
  return [jwt({ jwks: { keyPairConfig: { alg: 'RS256' } }, disableSettingJwtHeader: true }), oauthProvider(options), tokenPolicy(db, options)] as const;
}

export { createManagement, managementSchema, CLI_CLIENT, MANAGEMENT_RESOURCE, MANAGEMENT_SCOPES } from './management';
export type { ManagementGrant, Permissions } from './management';
export { getGrant, grantActive, hashManagement, revokeManagement } from './management';

export function managementProvider(db: Database.Database) {
  const options: OAuthOptions<Scope[]> = {
    loginPage:'/oidc-login', consentPage:'/oidc-consent', storeClientSecret:'encrypted', disableJwtPlugin:true,
    allowDynamicClientRegistration:false, allowUnauthenticatedClientRegistration:false,
    scopes:MANAGEMENT_SCOPES, grantTypes:['authorization_code','refresh_token',DEVICE_CODE_GRANT_TYPE],
    clientRegistrationAllowedScopes:[], accessTokenExpiresIn:900, refreshTokenExpiresIn:30*86400,
    codeExpiresIn:60, refreshTokenReuseInterval:0, clientPrivileges:()=>false,
    validateInitialAccessToken: async ({initialAccessToken}) => {
      const row = db.prepare('SELECT grantId,expiresAt,consumed FROM managementIat WHERE token = ?').get(hashManagement(initialAccessToken)) as { grantId:string;expiresAt:number;consumed:number } | undefined;
      const grant = row ? getGrant(db,row.grantId) : undefined;
      if (!row || row.consumed || row.expiresAt<=Date.now() || !grantActive(grant) || !grant.registration) return false;
      return { referenceId:grant.owner };
    },
  };
  // Registration's confidential web profile remains openid-only. The system
  // management client is initialized explicitly and is never self-registered.
  const registrationOptions = options;
  return { options:registrationOptions, plugins:[oauthProvider(registrationOptions),oauthDeviceAuthorization({expiresIn:'5m',interval:'5s',verificationUri:'/device'}),deviceTokenPolicy(db,registrationOptions),managementTokenPolicy(db,registrationOptions)] };
}
export const systemCliRecord = { clientId:CLI_CLIENT, resource:MANAGEMENT_RESOURCE };
export { invalidateClientAuthorization } from './protocol';

export { clearDeviceAuthorization, deviceDataTables, createDeviceAuthorization, deviceSchema, assertDeviceStorage } from './device';

export const deviceStoragePlugin = { id:'walletgate-device-storage',schema:oauthDeviceAuthorization().schema };
