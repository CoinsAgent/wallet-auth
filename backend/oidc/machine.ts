import { randomBytes, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { GenericEndpointContext } from '@better-auth/core';
import { getOAuthProviderApi, type OAuthOptions, type Scope } from '@better-auth/oauth-provider';
import { APIError } from 'better-auth/api';
import { resolveSigningKey, type JwtOptions } from 'better-auth/plugins/jwt';
import { z } from 'zod';
import { ApplicationError, validateRegistration, type RegistrationInput } from '../applications';
import { CLI_CLIENT, grantActive, getGrant, hashManagement, type ManagementGrant } from './management';

export const MACHINE_SCOPES = ['clients:read','clients:update','clients:delete'];
export const MACHINE_RESOURCE = 'urn:walletgate:self-management';
export const machineTables = ['machineRegistration','machineAuthorization'] as const;
export const machineSchema = `
CREATE TABLE machineRegistration (id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE, grantId TEXT NOT NULL REFERENCES managementGrant(id) ON DELETE CASCADE, input TEXT NOT NULL, approved TEXT, status TEXT NOT NULL DEFAULT 'pending', reviewedSession TEXT, expiresAt INTEGER NOT NULL, createdAt INTEGER NOT NULL, iatHash TEXT UNIQUE, clientId TEXT);
CREATE TABLE machineAuthorization (clientId TEXT PRIMARY KEY REFERENCES oauthClient(clientId) ON DELETE CASCADE, revision INTEGER NOT NULL DEFAULT 1);
${machineTables.flatMap(table=>['INSERT','UPDATE','DELETE'].map(action=>`CREATE TRIGGER walletgate_fence_${table}_${action} BEFORE ${action} ON ${table} WHEN walletgate_generation() != (SELECT generation FROM walletgateIdentityState WHERE id = 1) BEGIN SELECT RAISE(ABORT, 'WalletGate reset: restart this connection'); END;`)).join('\n')}
`;
const operations = z.array(z.enum(['read','update','delete'])).max(3).refine(v=>new Set(v).size===v.length);
type Pending = {id:string;owner:string;grantId:string;input:string;approved:string|null;status:string;reviewedSession:string|null;expiresAt:number;iatHash:string|null;clientId:string|null};
export function assertMachineStorage(db:Database.Database){
  try{db.prepare('SELECT id,iatHash FROM machineRegistration LIMIT 0').all();db.prepare('SELECT clientId,revision FROM machineAuthorization LIMIT 0').all();}
  catch{throw new Error('Machine storage is incompatible. Explicit fresh local/test initialization is required; startup never migrates existing databases.');}
}
function invalid(error:string):never{throw new APIError('BAD_REQUEST',{error,error_description:'Machine authorization request rejected.'});}

export function approvedMachineRegistration(db:Database.Database,iatHash:string,grantId:string,input:RegistrationInput){
  const row=db.prepare('SELECT * FROM machineRegistration WHERE iatHash = ?').get(iatHash) as Pending|undefined;
  if(!row||row.grantId!==grantId||row.status!=='approved'||row.clientId||row.expiresAt<=Date.now()||JSON.stringify(input)!==row.input)throw new ApplicationError(400,'Registration does not match its owner-approved metadata.');
  return {id:row.id,operations:operations.parse(JSON.parse(row.approved??'[]'))};
}
export function recordAgentMachineApproval(db: Database.Database, grant: ManagementGrant, tokenHash: string,
    input: RegistrationInput, expiresAt: number) {
  if (!input.machine) return;
  db.prepare(`INSERT INTO machineRegistration (id,owner,grantId,input,approved,status,expiresAt,createdAt,iatHash)
    VALUES (?,?,?,?,?,'approved',?,?,?)`)
    .run(randomUUID(), grant.owner, grant.id, JSON.stringify(input), JSON.stringify(input.machine.operations),
      expiresAt, Date.now(), tokenHash);
}
export function completeMachineRegistration(db:Database.Database,approval:ReturnType<typeof approvedMachineRegistration>,clientId:string){
  const scopes=approval.operations.map(op=>'clients:'+op),now=new Date().toISOString();
  // Privileged server-only assignment, inside registration's savepoint. No
  // public metadata/CRUD path can write the provider's machine scope ceiling.
  db.prepare('UPDATE oauthClient SET clientCredentialsScopes = ? WHERE clientId = ?').run(JSON.stringify(scopes),clientId);
  db.prepare('INSERT INTO machineAuthorization (clientId) VALUES (?)').run(clientId);
  db.prepare('INSERT INTO oauthClientResource (id,clientId,resourceId,createdAt) VALUES (?,?,?,?)').run(randomUUID(),clientId,MACHINE_RESOURCE,now);
  db.prepare('UPDATE machineRegistration SET clientId = ? WHERE id = ?').run(clientId,approval.id);
}

// Uses the provider's supported native authentication and minting surface. This
// extension supplies only WalletGate's approval, scope, owner and resource policy.
export async function issueMachineToken(ctx:GenericEndpointContext,db:Database.Database,options:OAuthOptions<Scope[]>){
  const provider=getOAuthProviderApi(ctx,options,'client_credentials');
  const {client,confirmation}=await provider.authenticateClient();
  if(client.tokenEndpointAuthMethod==='none')invalid('unauthorized_client');
  if(ctx.body.resource!==MACHINE_RESOURCE)invalid('invalid_target');
  const stored=db.prepare('SELECT referenceId,clientCredentialsScopes FROM oauthClient WHERE clientId = ? AND disabled IS NOT 1').get(client.clientId) as {referenceId:string;clientCredentialsScopes:string}|undefined;
  if(!stored || !/^0x[0-9a-f]{40}$/.test(stored.referenceId??'') || !db.prepare('SELECT 1 FROM machineAuthorization WHERE clientId = ?').get(client.clientId))invalid('unauthorized_client');
  const ceiling=JSON.parse(stored.clientCredentialsScopes??'[]') as string[];
  if(!ceiling.length)invalid('unauthorized_client');
  const scopes=ctx.body.scope===undefined?ceiling:typeof ctx.body.scope==='string'?ctx.body.scope.split(' '):[];
  if(!scopes.length || new Set(scopes).size!==scopes.length || scopes.some((s:string)=>!MACHINE_SCOPES.includes(s)||!ceiling.includes(s)))invalid('invalid_scope');
  const jwtOptions=ctx.context.options.plugins?.find(p=>p.id==='jwt')?.options as JwtOptions|undefined;
  await resolveSigningKey(ctx,jwtOptions,{signingAlgorithm:'RS256'});
  const issuance:GenericEndpointContext={...ctx,json:async body=>body};
  const tokens=await getOAuthProviderApi(issuance,options,'client_credentials').issueTokens({client,scopes,resources:[MACHINE_RESOURCE],originalResources:[MACHINE_RESOURCE],referenceId:stored.referenceId,confirmation,accessTokenClaims:{reference_id:stored.referenceId,walletgate_purpose:'self-management'}});
  return ctx.json(tokens);
}

export function createMachineManagement(deps:{db:Database.Database;origin:string;identity:(headers:Headers)=>Promise<{id:string;address:string}|null>;authenticateCli:(headers:Headers)=>Promise<ManagementGrant|null>;context:()=>Promise<GenericEndpointContext>;options:OAuthOptions<Scope[]>}){
  const {db,origin}=deps;
  const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
  const sameOrigin=(r:Request)=>r.headers.get('origin')===origin&&r.headers.get('content-type')?.startsWith('application/json');
  const pending=(id:string)=>db.prepare('SELECT * FROM machineRegistration WHERE id = ?').get(id) as Pending|undefined;
  const active=(p:Pending)=>p.expiresAt>Date.now()&&grantActive(getGrant(db,p.grantId))&&!!getGrant(db,p.grantId)?.registration;
  async function authenticate(headers:Headers):Promise<(ManagementGrant & {machineClientId:string})|null>{
    try{
      const token=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(headers.get('authorization')??'')?.[1];if(!token)return null;
      const payload=await getOAuthProviderApi(await deps.context(),deps.options).requireActiveAccessToken(token);
      const header=JSON.parse(Buffer.from(token.split('.')[0],'base64url').toString());
      const row=db.prepare('SELECT referenceId FROM oauthClient WHERE clientId = ? AND disabled IS NOT 1').get(payload.client_id) as {referenceId:string}|undefined;
      const scopes=typeof payload.scope==='string'?payload.scope.split(' '):[];
      if(header.typ!=='at+jwt'||payload.iss!==origin+'/api/auth'||payload.aud!==MACHINE_RESOURCE||payload.walletgate_purpose!=='self-management'||typeof payload.client_id!=='string'||payload.sub!==payload.client_id||!row||payload.reference_id!==row.referenceId||!/^0x[0-9a-f]{40}$/.test(row.referenceId??'')||typeof payload.exp!=='number'||typeof payload.iat!=='number'||payload.exp-payload.iat!==900||Date.now()>=payload.exp*1000||typeof payload.jti!=='string'||!scopes.length||scopes.some(s=>!MACHINE_SCOPES.includes(s)))return null;
      // Do not consult current scope approval: issued grants survive permission
      // reduction/revocation until JWT expiry. Current client existence is checked.
      return {machineClientId:payload.client_id,id:'machine:'+payload.client_id,owner:row.referenceId,label:'Machine',permissions:JSON.stringify({[payload.client_id]:scopes.map(s=>s.slice('clients:'.length))}),registration:0,createdAt:payload.iat*1000,lastActivity:Date.now(),expiresAt:payload.exp*1000,codeId:null,replacement:null,revoked:null,activated:1};
    }catch{return null;}
  }
  async function handle(request:Request):Promise<Response|null>{
    const path=new URL(request.url).pathname;
    if(!path.startsWith('/api/management/machine/'))return null;
    if(request.method==='POST'&&!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'Use JSON.'},400);
    if(path==='/api/management/machine/registrations'&&request.method==='POST'){
      const grant=await deps.authenticateCli(request.headers);if(!grant?.registration)return json({error:'CLI registration authorization required.'},403);
      const input=validateRegistration(await request.json());if(!input.machine)return json({error:'Machine registration required.'},400);
      const recent=db.prepare('SELECT count(*) n FROM machineRegistration WHERE owner = ? AND createdAt > ?').get(grant.owner,Date.now()-60000) as {n:number};
      if(recent.n>=5)return json({error:'Too many registration approvals. Retry after one minute.'},429);
      const id=randomBytes(24).toString('hex'),now=Date.now();
      db.prepare('INSERT INTO machineRegistration (id,owner,grantId,input,expiresAt,createdAt) VALUES (?,?,?,?,?,?)').run(id,grant.owner,grant.id,JSON.stringify(input),Math.min(now+300000,grant.expiresAt),now);
      return json({id,approval_url:origin+'/#machine='+id,expires_at:Math.min(now+300000,grant.expiresAt)},201);
    }
    const poll=/^\/api\/management\/machine\/registrations\/([a-f0-9]{48})$/.exec(path);
    if(poll){
      const grant=await deps.authenticateCli(request.headers),row=pending(poll[1]);
      if(!grant?.registration||!row||row.grantId!==grant.id||!active(row))return json({error:'Registration approval unavailable.'},404);
      if(request.method==='GET')return json({status:row.status,expires_at:row.expiresAt});
      if(request.method==='POST'){
        if(row.status!=='approved'||row.iatHash||row.clientId)return json({error:'Approval is not available for IAT issuance.'},409);
        const token=randomBytes(32).toString('base64url'),key=hashManagement(token),expiresAt=Math.min(Date.now()+300000,row.expiresAt);
        db.prepare('INSERT INTO managementIat (token,grantId,expiresAt) VALUES (?,?,?)').run(key,grant.id,expiresAt);
        db.prepare('UPDATE machineRegistration SET iatHash = ? WHERE id = ?').run(key,row.id);
        return json({initial_access_token:token,expires_at:expiresAt},201);
      }
    }
    const approval=/^\/api\/management\/machine\/approval\/([a-f0-9]{48})$/.exec(path);
    if(approval){
      const identity=await deps.identity(request.headers);if(!identity)return json({needsLogin:true},request.method==='GET'?200:401);
      const row=pending(approval[1]);if(!row||row.owner!==identity.address||!active(row)||row.status!=='pending')return json({error:'Registration approval unavailable or expired.'},404);
      if(request.method==='GET'){
        db.prepare('UPDATE machineRegistration SET reviewedSession = ? WHERE id = ?').run(identity.id,row.id);
        const grant=getGrant(db,row.grantId)!;
        return json({input:JSON.parse(row.input),address:identity.address,expiresAt:row.expiresAt,requester:{clientId:CLI_CLIENT,label:grant.label,authorizationId:grant.id}});
      }
      if(request.method==='POST'){
        if(!sameOrigin(request))return json({error:'Use same-origin JSON.'},403);
        const body=z.object({accept:z.boolean(),operations}).strict().safeParse(await request.json());
        const input=JSON.parse(row.input) as RegistrationInput;
        if(!body.success||body.data.operations.some(op=>!input.machine!.operations.includes(op)))return json({error:'Invalid permission selection.'},400);
        if(row.reviewedSession!==identity.id)return json({error:'Session changed. Review again.'},409);
        db.prepare('UPDATE machineRegistration SET status = ?, approved = ? WHERE id = ?').run(body.data.accept?'approved':'denied',JSON.stringify(body.data.operations),row.id);
        return json({approved:body.data.accept});
      }
    }
    if(path==='/api/management/machine/authorizations'&&request.method==='GET'){
      const identity=await deps.identity(request.headers);if(!identity)return json({needsLogin:true});
      const clients=db.prepare('SELECT c.clientId,c.name,c.clientCredentialsScopes,a.revision FROM oauthClient c JOIN machineAuthorization a ON a.clientId = c.clientId WHERE c.referenceId = ? ORDER BY c.createdAt,c.clientId').all(identity.address) as {clientId:string;name:string;clientCredentialsScopes:string;revision:number}[];
      const now=Date.now();
      db.prepare("DELETE FROM verification WHERE identifier LIKE 'machine-review:%' AND expiresAt <= ?").run(new Date(now).toISOString());
      return json({address:identity.address,clients:clients.map(c=>{
        const review=randomBytes(24).toString('hex'),key='machine-review:'+review;
        db.prepare('INSERT INTO verification (id,identifier,value,expiresAt,createdAt,updatedAt) VALUES (?,?,?,?,?,?)').run(key,key,JSON.stringify({clientId:c.clientId,owner:identity.address,sessionId:identity.id,revision:c.revision}),new Date(now+300000).toISOString(),new Date(now).toISOString(),new Date(now).toISOString());
        return {clientId:c.clientId,name:c.name,operations:JSON.parse(c.clientCredentialsScopes??'[]').map((s:string)=>s.slice(8)),revision:c.revision,review};
      })});
    }
    const edit=/^\/api\/management\/machine\/authorizations\/([A-Za-z0-9_-]{1,128})$/.exec(path);
    if(edit&&request.method==='POST'){
      const identity=await deps.identity(request.headers);if(!identity)return json({error:'Sign in with your wallet.'},401);
      if(!sameOrigin(request))return json({error:'Use same-origin JSON.'},403);
      const body=z.object({operations,revision:z.number().int().positive(),review:z.string().regex(/^[a-f0-9]{48}$/)}).strict().safeParse(await request.json());if(!body.success)return json({error:'Invalid permission change.'},400);
      const client=db.prepare('SELECT a.revision FROM machineAuthorization a JOIN oauthClient c ON c.clientId = a.clientId WHERE a.clientId = ? AND c.referenceId = ?').get(edit[1],identity.address) as {revision:number}|undefined;
      if(!client)return json({error:'Not found or not authorized.'},404);
      const reviewed=db.prepare('SELECT value,expiresAt FROM verification WHERE identifier = ?').get('machine-review:'+body.data.review) as {value:string;expiresAt:string}|undefined;
      const proof=reviewed?JSON.parse(reviewed.value):null;
      if(!proof||new Date(reviewed!.expiresAt).getTime()<=Date.now()||proof.clientId!==edit[1]||proof.owner!==identity.address||proof.sessionId!==identity.id||proof.revision!==body.data.revision)return json({error:'Review the selected client permissions again.'},409);
      if(client.revision!==body.data.revision)return json({error:'Permissions changed. Reload and review again.'},409);
      db.prepare('UPDATE oauthClient SET clientCredentialsScopes = ?,updatedAt = ? WHERE clientId = ? AND referenceId = ?').run(JSON.stringify(body.data.operations.map(op=>'clients:'+op)),new Date().toISOString(),edit[1],identity.address);
      db.prepare('UPDATE machineAuthorization SET revision = revision + 1 WHERE clientId = ?').run(edit[1]);
      db.prepare('DELETE FROM verification WHERE identifier = ?').run('machine-review:'+body.data.review);
      return json({saved:true});
    }
    return json({error:'Not found.'},404);
  }
  return {handle,authenticate};
}
