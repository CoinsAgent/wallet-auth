import { test,expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdtempSync,writeFileSync,readFileSync,rmSync,statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync,randomUUID,sign } from 'node:crypto';
import { walletLogin,origin } from './management-fixture';
import { launchDevice } from './device-fixture';
test.use({trace:'off'});
for(const [method,theme,width] of [['client_secret_basic','light',375],['client_secret_post','dark',1280],['private_key_jwt','dark',375]] as const)test('actual CLI '+method+' self-management approval, API and revocation',async({page})=>{
 const dir=mkdtempSync(join(tmpdir(),'walletgate-machine-browser-'));const processes:ReturnType<typeof launchDevice>[]=[];
 const launch=(args:string[])=>{const p=launchDevice([...args,'--state-dir',dir]);processes.push(p);return p;};
 try{
  await walletLogin(page);await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});await page.setViewportSize({width,height:900});
  const login=launch(['login','--origin',origin,'--no-open','--label','Machine registration CLI']);
  const event=JSON.parse(await login.line());await page.goto(event.authorization_url);await page.getByLabel('Create new applications using single-use IATs').check();await page.getByRole('button',{name:'Allow selected access'}).click();expect((await login.done).status).toBe(0);
  const keys=generateKeyPairSync('rsa',{modulusLength:2048}),publicFile=join(dir,'public.json');writeFileSync(publicFile,JSON.stringify({keys:[{...keys.publicKey.export({format:'jwk'}),kid:'server-key',alg:'RS256'}]}));
  const args=['create','--machine','--name','Server '+method,'--auth-method',method,'--self-operation','read','--self-operation','update','--self-operation','delete'];
  if(method==='private_key_jwt')args.push('--jwks-file',publicFile);
  if(method==='client_secret_basic')args.push('--oidc','--redirect','https://rp.example/callback');
  const create=launch(args);JSON.parse(await create.line());const pending=JSON.parse(await create.line());await page.goto(pending.machine_approval_url);
  await expect(page.getByRole('heading',{name:'Approve application self-management',exact:true})).toBeVisible();
  await expect(page.getByText('Machine registration CLI',{exact:true})).toBeVisible();
  for(const label of ['Read own configuration','Update own name and redirects','Permanently delete itself'])expect(await page.getByLabel(label).isChecked()).toBe(false);
  expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.setViewportSize({width:750,height:1000});await page.evaluate(()=>{document.documentElement.style.zoom='2';});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.evaluate(()=>{document.documentElement.style.zoom='1';});await page.setViewportSize({width,height:900});
  await page.getByLabel('Read own configuration').focus();await page.keyboard.press('Space');await expect(page.getByLabel('Read own configuration')).toBeChecked();
  await page.getByLabel('Update own name and redirects').check();await page.getByLabel('Permanently delete itself').check();
  await page.screenshot({path:'work/US-005/artifacts/consent-'+method+'.png',fullPage:true});
  await page.getByRole('button',{name:'Approve registration',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Registration approved.'})).toBeVisible();
  const result=await create.done;expect(result.status,result.stderr).toBe(0);const created=JSON.parse(result.stdout.trim().split('\n').pop()!);const id=created.application.clientId;
  const fields:Record<string,string>={grant_type:'client_credentials',resource:'urn:walletgate:self-management'},headers:Record<string,string>={};
  if(method==='private_key_jwt'){
   expect(created.secret_file).toBeUndefined();const enc=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url'),now=Math.floor(Date.now()/1000),unsigned=enc({alg:'RS256',kid:'server-key'})+'.'+enc({iss:id,sub:id,aud:origin+'/api/auth/oauth2/token',iat:now,exp:now+60,jti:randomUUID()});Object.assign(fields,{client_id:id,client_assertion_type:'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',client_assertion:unsigned+'.'+sign('RSA-SHA256',Buffer.from(unsigned),keys.privateKey).toString('base64url')});
  }else{
   expect(statSync(created.secret_file).mode&0o777).toBe(0o600);const secret=JSON.parse(readFileSync(created.secret_file,'utf8')).client_secret;expect(result.stdout).not.toContain(secret);
   if(method==='client_secret_basic')headers.authorization='Basic '+Buffer.from(id+':'+secret).toString('base64');else Object.assign(fields,{client_id:id,client_secret:secret});
  }
  const exchange=await page.request.post('/api/auth/oauth2/token',{form:fields,headers});expect(exchange.status()).toBe(200);const tokens=await exchange.json();const bearer={authorization:'Bearer '+tokens.access_token};
  expect((await page.request.get('/api/applications/'+id,{headers:bearer})).status()).toBe(200);
  const redirects=method==='client_secret_basic'?['https://rp.example/updated']:[];expect((await page.request.patch('/api/applications/'+id,{headers:bearer,data:{name:'Updated '+method,redirectUris:redirects}})).status()).toBe(200);
  await page.goto('/#machine-authorizations');await expect(page.getByRole('heading',{name:'Application self-management',exact:true})).toBeVisible();
  expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations).toEqual([]);
  const entry=page.locator('article').filter({hasText:id});await entry.getByLabel('Update own name and redirects').uncheck();await entry.getByRole('button',{name:'Approve selected permissions for Updated '+method,exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Permissions saved.'})).toBeVisible();await expect(entry.getByLabel('Update own name and redirects')).not.toBeChecked();
  expect((await page.request.patch('/api/applications/'+id,{headers:bearer,data:{name:'Updated '+method,redirectUris:redirects}})).status()).toBe(200);
  await entry.getByRole('button',{name:'Revoke Updated '+method,exact:true}).click();await entry.getByRole('button',{name:'Cancel',exact:true}).click();await expect(entry.getByLabel('Read own configuration')).toBeChecked();
  await entry.getByRole('button',{name:'Revoke Updated '+method,exact:true}).click();await entry.getByRole('button',{name:'Confirm revoke',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Authorization revoked.'})).toBeVisible();
  expect((await page.request.get('/api/applications/'+id,{headers:bearer})).status()).toBe(200);
  expect((await page.request.delete('/api/applications/'+id,{headers:{...bearer,'x-walletgate-confirm-delete':id}})).status()).toBe(200);expect((await page.request.get('/api/applications/'+id,{headers:bearer})).status()).toBe(401);
  await page.screenshot({path:'work/US-005/artifacts/permissions-'+method+'.png',fullPage:true});
 }finally{for(const p of processes)if(p.child.exitCode===null)p.child.kill('SIGTERM');rmSync(dir,{recursive:true,force:true});}
});
