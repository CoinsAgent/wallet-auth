import { generateKeyPairSync, randomUUID, sign,randomBytes,createHash,type KeyObject } from 'node:crypto';
import { signJWT,type JwtOptions } from 'better-auth/plugins/jwt';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { createTestWalletGate } from './database-fixture';
import { ManagementBrowser,managementOrigin as origin,type TestGate } from './management-fixture';
import { MACHINE_RESOURCE } from '../../backend/oidc';
let gate:TestGate,b:ManagementBrowser,cli:{access_token:string;authorization_id:string};
beforeEach(async()=>{gate=await createTestWalletGate({origin,secret:'machine-test-only-secret-012345678901234567890123456789',databasePath:':memory:'});b=new ManagementBrowser(gate);await b.login();cli=await b.authorize();});
afterEach(()=>{gate.close();vi.useRealTimers();});
const ops=['read','update','delete'];
function input(method='client_secret_basic',oidc=false,jwks?:unknown){return {name:'Server X',redirectUris:oidc?['https://rp.example/callback']:[],requestId:randomUUID(),machine:{authMethod:method,oidc,operations:ops,...(jwks?{jwks}:{})}};}
async function approval(body=input(),selected=ops){
 const r=await b.api('/api/management/machine/registrations',cli.access_token,body);expect(r.status,await r.clone().text()).toBe(201);const pending=await r.json();
 expect((await b.request('/api/management/machine/approval/'+pending.id)).status).toBe(200);
 const approved=await b.request('/api/management/machine/approval/'+pending.id,{accept:true,operations:selected});expect(approved.status,await approved.clone().text()).toBe(200);
 const iat=await b.api('/api/management/machine/registrations/'+pending.id,cli.access_token,{});expect(iat.status,await iat.clone().text()).toBe(201);
 return {pending,iat:await iat.json(),body};
}
async function register(body=input(),selected=ops){const f=await approval(body,selected),r=await b.api('/api/applications',f.iat.initial_access_token,body);expect(r.status,await r.clone().text()).toBe(201);return {...await r.json(),flow:f};}
async function token(c:any,fields:Record<string,string>={},authorization?:string){
 const method=c.flow.body.machine.authMethod,form={grant_type:'client_credentials',resource:MACHINE_RESOURCE,...fields};
 const headers:Record<string,string>={'content-type':'application/x-www-form-urlencoded'};
 if(method==='client_secret_post')Object.assign(form,{client_id:c.application.clientId,client_secret:c.clientSecret});else headers.authorization=authorization??'Basic '+Buffer.from(c.application.clientId+':'+c.clientSecret).toString('base64');
 return gate.handle(new Request(origin+'/api/auth/oauth2/token',{method:'POST',headers,body:new URLSearchParams(form)}));
}
async function jwt(c:any,fields:Record<string,string>={}){const r=await token(c,fields);expect(r.status,await r.clone().text()).toBe(200);return r.json();}
const self=(c:any,t:string,body?:unknown,method=body===undefined?'GET':'PATCH',extra={})=>b.api('/api/applications/'+c.application.clientId,t,body,method,extra);
function assertion(c:any,key:KeyObject,endpoint='token'){const enc=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url'),now=Math.floor(Date.now()/1000),unsigned=enc({alg:'RS256',kid:'server-key'})+'.'+enc({iss:c.application.clientId,sub:c.application.clientId,aud:origin+'/api/auth/oauth2/'+endpoint,iat:now,exp:now+60,jti:randomUUID()});return unsigned+'.'+sign('RSA-SHA256',Buffer.from(unsigned),key).toString('base64url');}
function ordinaryExchange(c:any,fields:Record<string,string>,key?:KeyObject,endpoint='token'){
 const headers:Record<string,string>={'content-type':'application/x-www-form-urlencoded'},form={...fields};
 if(key)Object.assign(form,{client_id:c.application.clientId,client_assertion_type:'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',client_assertion:assertion(c,key,endpoint)});
 else if(c.flow.body.machine.authMethod==='client_secret_post')Object.assign(form,{client_id:c.application.clientId,client_secret:c.clientSecret});
 else headers.authorization='Basic '+Buffer.from(c.application.clientId+':'+c.clientSecret).toString('base64');
 return gate.handle(new Request(origin+'/api/auth/oauth2/'+endpoint,{method:'POST',headers,body:new URLSearchParams(form)}));
}
async function permissions(c:any,selected:string[]){const list=await(await b.request('/api/management/machine/authorizations')).json(),row=list.clients.find((r:any)=>r.clientId===c.application.clientId);return b.request('/api/management/machine/authorizations/'+c.application.clientId,{operations:selected,revision:row.revision,review:row.review});}
describe('US-005 native machine profile and self-only management',()=>{
 for(const method of ['client_secret_basic','client_secret_post'])it('issues native resource JWT and exercises self CRUD with '+method,async()=>{
  const c=await register(input(method)),r=await jwt(c),claims=JSON.parse(Buffer.from(r.access_token.split('.')[1],'base64url').toString());
  expect(r.token_type.toLowerCase()).toBe('bearer');expect(r.refresh_token).toBeUndefined();expect(r.id_token).toBeUndefined();expect(r.expires_in).toBe(900);
  expect(claims).toMatchObject({sub:c.application.clientId,client_id:c.application.clientId,reference_id:b.account.address.toLowerCase(),aud:MACHINE_RESOURCE,iss:origin+'/api/auth',walletgate_purpose:'self-management'});expect(claims.exp-claims.iat).toBe(900);expect(claims.jti).toBeTypeOf('string');
  expect((await self(c,r.access_token)).status).toBe(200);
  expect((await self(c,r.access_token,{name:'Changed',redirectUris:[]})).status).toBe(200);
  expect((await self(c,r.access_token,undefined,'DELETE')).status).toBe(400);
  expect((await self(c,r.access_token,undefined,'DELETE',{'x-walletgate-confirm-delete':c.application.clientId})).status).toBe(200);
  expect((await self(c,r.access_token)).status).toBe(401);expect((await token(c)).ok).toBe(false);
 });
 it('rejects sibling, foreign, list, registration and IAT access while preserving CLI delegation',async()=>{
  const c=await register(),other=await register(),r=await jwt(c);
  expect((await self(other,r.access_token)).status).toBe(404);expect((await b.api('/api/applications',r.access_token)).status).toBe(404);
  expect((await b.api('/api/management/iat',r.access_token,{})).status).toBe(403);
  expect((await b.api('/api/applications',r.access_token,input())).status).toBe(401);
  const owner=new ManagementBrowser(gate);await owner.login();const foreign=await(await owner.register()).json();expect((await b.api('/api/applications/'+foreign.application.clientId,r.access_token)).status).toBe(404);
  const delegated=await b.authorize({[c.application.clientId]:['read'],[other.application.clientId]:['read']},false);expect((await self(other,delegated.access_token)).status).toBe(200);
 });
 it('enforces server scope ceilings and zero-operation denial',async()=>{
  const c=await register(input(),['read','update']);expect((await jwt(c)).scope.split(' ').sort()).toEqual(['clients:read','clients:update']);expect((await jwt(c,{scope:'clients:read'})).scope).toBe('clients:read');
  for(const scope of ['clients:delete','clients:read clients:delete','openid','clients:read clients:read','']){const r=await token(c,{scope});expect(r.status).toBe(400);expect((await r.json()).error).toBe('invalid_scope');}
  const empty=await register(input(),[]);expect((await token(empty)).status).toBe(400);
 });
 it('keeps issued permissions after change/revoke, denies new issuance, and expires exactly',async()=>{
  const c=await register(),t1=await jwt(c);expect((await permissions(c,['read'])).status).toBe(200);const t2=await jwt(c);
  expect((await self(c,t1.access_token,{name:'Still permitted',redirectUris:[]})).status).toBe(200);expect((await self(c,t2.access_token,{name:'Denied',redirectUris:[]})).status).toBe(404);
  expect((await permissions(c,[])).status).toBe(200);expect((await token(c)).ok).toBe(false);expect((await self(c,t1.access_token)).status).toBe(200);
  const claims=JSON.parse(Buffer.from(t1.access_token.split('.')[1],'base64url').toString());vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(claims.exp*1000);expect((await self(c,t1.access_token)).status).toBe(401);
 });
 it('cannot add permission to an old token and owner controls reject stale/cross-owner edits',async()=>{
  const c=await register(input(),['read']),t=await jwt(c),path='/api/management/machine/authorizations/'+c.application.clientId;
  const list=await(await b.request('/api/management/machine/authorizations')).json();expect(list.clients[0].operations).toEqual(['read']);
  const review=list.clients[0].review;
  const foreign=new ManagementBrowser(gate);await foreign.login();expect((await foreign.request(path,{operations:ops,revision:1,review})).status).toBe(404);
  expect((await permissions(c,ops)).status).toBe(200);expect((await b.request(path,{operations:[],revision:1,review})).status).toBe(409);
  expect((await self(c,t.access_token,undefined,'DELETE',{'x-walletgate-confirm-delete':c.application.clientId})).status).toBe(404);
  const noOrigin=await gate.handle(new Request(origin+path,{method:'POST',headers:{cookie:[...b.cookies].map(([k,v])=>k+'='+v).join('; '),'content-type':'application/json'},body:JSON.stringify({operations:[],revision:2})}));expect(noOrigin.status).toBe(403);
 });
 it('binds exact registration metadata and rejects generic IAT machine bypass/partial failure',async()=>{
  const f=await approval();const forged={...f.body,name:'Substituted'};expect((await b.api('/api/applications',f.iat.initial_access_token,forged)).status).toBe(400);
  expect((await b.api('/api/applications',f.iat.initial_access_token,{name:'Ordinary',redirectUris:['https://rp.example/callback'],requestId:randomUUID()})).status).toBe(400);
  const generic=await(await b.api('/api/management/iat',cli.access_token,{})).json();expect((await b.api('/api/applications',generic.initial_access_token,f.body)).status).toBe(400);
  gate.db.exec("CREATE TRIGGER machine_fail BEFORE INSERT ON machineAuthorization BEGIN SELECT RAISE(ABORT,'fixture'); END;");
  expect((await b.api('/api/applications',f.iat.initial_access_token,f.body)).status).toBe(500);expect((gate.db.prepare('SELECT count(*) n FROM oauthClient WHERE referenceId IS NOT NULL').get() as any).n).toBe(0);
  gate.db.exec('DROP TRIGGER machine_fail');expect((await b.api('/api/applications',f.iat.initial_access_token,f.body)).status).toBe(201);
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(Date.now()+60001);
  const replay=await b.api('/api/applications',f.iat.initial_access_token,f.body);expect(replay.status).toBe(200);expect((await replay.json()).clientSecret).toBeUndefined();
 });
 it('enforces reviewed session, denial, IAT expiry and parent revocation',async()=>{
  const body=input(),p=await(await b.api('/api/management/machine/registrations',cli.access_token,body)).json(),path='/api/management/machine/approval/'+p.id;
  expect((await b.request(path,{accept:true,operations:ops})).status).toBe(409);await b.request(path);await b.request('/api/logout',{});await b.login();expect((await b.request(path,{accept:true,operations:ops})).status).toBe(409);
  await b.request(path);expect((await b.request(path,{accept:false,operations:[]})).status).toBe(200);expect((await b.api('/api/management/machine/registrations/'+p.id,cli.access_token,{})).status).toBe(409);
  const f=await approval();await b.request('/api/management/authorizations/'+cli.authorization_id,{});expect((await b.api('/api/applications',f.iat.initial_access_token,f.body)).status).toBe(401);
 });
 it('rejects missing/wrong resources, wrong methods/secrets and forbidden updates',async()=>{
  const c=await register(),r=await jwt(c);
  for(const resource of ['', 'urn:other']){const t=await token(c,{resource});expect(t.status).toBe(400);expect((await t.json()).error).toBe('invalid_target');}
  expect((await token(c,{},'Basic '+Buffer.from(c.application.clientId+':bad').toString('base64'))).status).toBe(401);
  const post=await token({...c,flow:{body:input('client_secret_post')}});expect(post.ok).toBe(false);
  for(const field of ['referenceId','clientCredentialsScopes','grantTypes','jwks','clientSecret'])expect((await self(c,r.access_token,{name:'Bad',redirectUris:[],[field]:'override'})).status).toBe(400);
  for(const bad of [r.access_token.slice(0,-3)+'abc',c.clientSecret,cli.access_token]){const response=await self(c,bad);expect(response.status).not.toBe(200);}
 });
 it('fails closed when authoritative lookup fails',async()=>{
  const c=await register(),t=await jwt(c);gate.db.exec('ALTER TABLE oauthClient RENAME TO unavailableClient');expect((await self(c,t.access_token)).status).toBe(401);gate.db.exec('ALTER TABLE unavailableClient RENAME TO oauthClient');
 });
 it('rejects validly signed wrong purpose/owner/subject/audience/issuer/type and malformed scope claims',async()=>{
  const c=await register(),t=await jwt(c),base=JSON.parse(Buffer.from(t.access_token.split('.')[1],'base64url').toString()),context=await gate.auth.$context;
  const options=(context.options.plugins.find(p=>p.id==='jwt') as {options:JwtOptions}).options;
  for(const override of [{reference_id:'0x'+'b'.repeat(40)},{sub:'other'},{walletgate_purpose:'oidc'},{aud:'urn:wrong'},{iss:'https://wrong.example'},{scope:'clients:manage'},{scope:''},{exp:base.exp+1}]){
   const forged=await signJWT({context} as any,{options,header:{typ:'at+jwt'},payload:{...base,...override}});expect((await self(c,forged)).status).toBe(401);
  }
  const wrongType=await signJWT({context} as any,{options,header:{typ:'JWT'},payload:base});expect((await self(c,wrongType)).status).toBe(401);
 });
 it('retains independent nonexpiring permission after registration grant revocation and restart',async()=>{
  const c=await register();await b.request('/api/management/authorizations/'+cli.authorization_id,{});
  const dir=mkdtempSync(join(tmpdir(),'machine-restart-')),path=join(dir,'fixture.sqlite');
  try{
   await gate.db.backup(path);gate.close();gate=await createTestWalletGate({origin,secret:'machine-test-only-secret-012345678901234567890123456789',databasePath:path});b.gate=gate;
   vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(Date.now()+45*86400000);
   const t=await jwt(c);expect((await self(c,t.access_token)).status).toBe(200);
  }finally{gate.close();rmSync(dir,{recursive:true,force:true});gate=await createTestWalletGate({origin,secret:'machine-test-only-secret-012345678901234567890123456789',databasePath:':memory:'});}
 });
 it('binds permission review to target/session/revision, rejects replay and expiry',async()=>{
  const c=await register(),y=await register(),list=await(await b.request('/api/management/machine/authorizations')).json(),x=list.clients.find((r:any)=>r.clientId===c.application.clientId);
  const body={operations:['read'],revision:x.revision,review:x.review},path='/api/management/machine/authorizations/';
  expect((await b.request(path+y.application.clientId,body)).status).toBe(409);
  expect((await b.request(path+c.application.clientId,body)).status).toBe(200);expect((await b.request(path+c.application.clientId,body)).status).toBe(409);
  const next=await(await b.request('/api/management/machine/authorizations')).json(),review=next.clients.find((r:any)=>r.clientId===c.application.clientId);
  await b.request('/api/logout',{});await b.login();expect((await b.request(path+c.application.clientId,{operations:[],revision:review.revision,review:review.review})).status).toBe(409);
  const again=await(await b.request('/api/management/machine/authorizations')).json(),latest=again.clients.find((r:any)=>r.clientId===c.application.clientId);vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(Date.now()+300000);
  expect((await b.request(path+c.application.clientId,{operations:[],revision:latest.revision,review:latest.review})).status).toBe(409);
 });
 it('rejects malformed/unsupported public keys without leaving an operational client',async()=>{
  for(const jwks of [{keys:[{kty:'RSA',e:'AQAB'}]},{keys:[{kty:'EC',crv:'P-256',x:'test',y:'test',alg:'HS256'}]}]){
   const f=await approval(input('private_key_jwt',false,jwks));expect((await b.api('/api/applications',f.iat.initial_access_token,f.body)).status).toBe(400);
   expect((gate.db.prepare('SELECT count(*) n FROM machineAuthorization').get() as any).n).toBe(0);
  }
 });
 it('rejects conflicting authentication, missing resource/grant, public/disabled clients and expired IAT',async()=>{
  const c=await register(),auth='Basic '+Buffer.from(c.application.clientId+':'+c.clientSecret).toString('base64');
  const request=(fields:Record<string,string>,authorization=auth)=>gate.handle(new Request(origin+'/api/auth/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',authorization},body:new URLSearchParams(fields)}));
  expect((await request({grant_type:'client_credentials'})).status).toBe(400);
  expect((await request({grant_type:'client_credentials',resource:MACHINE_RESOURCE,client_id:c.application.clientId,client_secret:c.clientSecret})).status).toBe(400);
  gate.db.prepare('UPDATE oauthClient SET disabled = 1 WHERE clientId = ?').run(c.application.clientId);expect((await token(c)).ok).toBe(false);
  expect((await b.exchange({grant_type:'client_credentials',resource:MACHINE_RESOURCE})).ok).toBe(false);
  const normal=await(await b.register(cli)).json();expect((await request({grant_type:'client_credentials',resource:MACHINE_RESOURCE},'Basic '+Buffer.from(normal.application.clientId+':'+normal.clientSecret).toString('base64'))).ok).toBe(false);
  const f=await approval();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(f.iat.expires_at);expect((await b.api('/api/applications',f.iat.initial_access_token,f.body)).status).toBe(401);
 });
 it('fresh local reset removes machine permissions/clients and fences an old running connection',async()=>{
  const c=await register(),t=await jwt(c),dir=mkdtempSync(join(tmpdir(),'machine-reset-')),path=join(dir,'fixture.sqlite');
  try{
   await gate.db.backup(path);gate.close();gate=await createTestWalletGate({origin,secret:'machine-test-only-secret-012345678901234567890123456789',databasePath:path});b.gate=gate;
   const result=spawnSync(process.execPath,['--import','tsx','scripts/reset-local-database.ts','--database',path,'--environment','test','--confirm','DELETE-LOCAL-DATABASE'],{env:{...process.env,NODE_ENV:'test'},encoding:'utf8',timeout:10000});expect(result.status,result.stderr).toBe(0);
   expect((await self(c,t.access_token)).status).toBe(503);gate.close();gate=await createTestWalletGate({origin,secret:'machine-test-only-secret-012345678901234567890123456789',databasePath:path});b.gate=gate;
   expect((gate.db.prepare('SELECT count(*) n FROM user').get() as any).n).toBe(0);expect((gate.db.prepare('SELECT count(*) n FROM machineAuthorization').get() as any).n).toBe(0);expect((gate.db.prepare('SELECT count(*) n FROM machineRegistration').get() as any).n).toBe(0);expect(gate.db.prepare('SELECT clientId FROM oauthClient').all()).toEqual([{clientId:'walletgate-cli'}]);expect((await self(c,t.access_token)).status).toBe(401);
  }finally{gate.close();rmSync(dir,{recursive:true,force:true});gate=await createTestWalletGate({origin,secret:'machine-test-only-secret-012345678901234567890123456789',databasePath:':memory:'});}
 });
 for(const method of ['client_secret_basic','client_secret_post','private_key_jwt'])it('preserves combined OIDC code/refresh/revoke with '+method,async()=>{
  const keys=generateKeyPairSync('rsa',{modulusLength:2048}),key=method==='private_key_jwt'?keys.privateKey:undefined;
  const c=await register(input(method,true,key?{keys:[{...keys.publicKey.export({format:'jwk'}),kid:'server-key',alg:'RS256'}]}:undefined));
  const verifier=randomBytes(32).toString('base64url'),query=new URLSearchParams({client_id:c.application.clientId,redirect_uri:'https://rp.example/callback',response_type:'code',scope:'openid offline_access',state:'oidc-state',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
  const begin=await b.request('/api/auth/oauth2/authorize?'+query);expect(begin.status).toBe(302);const id=begin.headers.get('location')!.split('=')[1];expect((await b.request('/api/authorization/'+id)).status).toBe(200);const consent=await b.request('/api/authorization/'+id,{accept:true});expect(consent.status).toBe(200);const code=new URL((await consent.json()).url).searchParams.get('code')!;
  const exchange=await ordinaryExchange(c,{grant_type:'authorization_code',code,code_verifier:verifier,redirect_uri:'https://rp.example/callback'},key);expect(exchange.status,await exchange.clone().text()).toBe(200);const tokens=await exchange.json();expect(tokens.id_token).toBeTypeOf('string');expect(tokens.refresh_token).toBeTypeOf('string');
  const claims=JSON.parse(Buffer.from(tokens.id_token.split('.')[1],'base64url').toString());expect(claims.sub).toBe(b.account.address.toLowerCase());expect(claims.sub).not.toBe(c.application.clientId);expect((await self(c,tokens.access_token)).status).toBe(401);
  const refreshed=await ordinaryExchange(c,{grant_type:'refresh_token',refresh_token:tokens.refresh_token},key);expect(refreshed.status,await refreshed.clone().text()).toBe(200);const next=await refreshed.json();expect(next.refresh_token).not.toBe(tokens.refresh_token);
  const revoke=await ordinaryExchange(c,{token:next.refresh_token},key,'revoke');expect(revoke.status).toBe(200);expect((await ordinaryExchange(c,{grant_type:'refresh_token',refresh_token:next.refresh_token},key)).status).toBe(400);
 });
});

describe('US-005 native private_key_jwt',()=>{
 it('issues using inline public JWKS and rejects replay/wrong claims/keys/private parameters',async()=>{
  const keys=generateKeyPairSync('rsa',{modulusLength:2048}),jwk={...keys.publicKey.export({format:'jwk'}),kid:'server-key',alg:'RS256'};
  const c=await register(input('private_key_jwt',true,{keys:[jwk]}));expect(c.clientSecret).toBeUndefined();
  const assertion=(overrides:Record<string,unknown>={},key=keys.privateKey)=>{const enc=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url'),now=Math.floor(Date.now()/1000),unsigned=enc({alg:'RS256',kid:'server-key',typ:'JWT'})+'.'+enc({iss:c.application.clientId,sub:c.application.clientId,aud:origin+'/api/auth/oauth2/token',iat:now,exp:now+60,jti:randomUUID(),...overrides});return unsigned+'.'+sign('RSA-SHA256',Buffer.from(unsigned),key).toString('base64url');};
  const exchange=(a:string)=>gate.handle(new Request(origin+'/api/auth/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'client_credentials',resource:MACHINE_RESOURCE,client_id:c.application.clientId,client_assertion_type:'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',client_assertion:a})}));
  const a=assertion(),r=await exchange(a);expect(r.status,await r.clone().text()).toBe(200);expect((await self(c,(await r.json()).access_token)).status).toBe(200);expect((await exchange(a)).ok).toBe(false);
  for(const override of [{iss:'wrong'},{sub:'wrong'},{aud:'https://wrong.example'},{exp:1}])expect((await exchange(assertion(override))).ok).toBe(false);
  expect((await exchange(assertion({},generateKeyPairSync('rsa',{modulusLength:2048}).privateKey))).ok).toBe(false);
  const privateInput=input('private_key_jwt',false,{keys:[keys.privateKey.export({format:'jwk'})]});expect((await b.api('/api/management/machine/registrations',cli.access_token,privateInput)).status).toBe(400);
 });
});
