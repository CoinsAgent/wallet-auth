import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { CliError,refresh,storage,writePrivate } from './auth';
import { machineProfile, machineIat } from './machine';
import { AgentError, type AgentExecution } from './agent-auth';
import { z } from 'zod';

function registrationInput(flags:Map<string,string[]>, agent:boolean) {
  const name=flags.get('name')?.[0]?.trim(),redirectUris=flags.get('redirect')??[];
  const machine=flags.has('machine')?machineProfile(flags):undefined;
  if(!name||(!redirectUris.length&&(!machine||machine.oidc)))throw new CliError('Registration requires --name and redirects for OIDC clients.',2);
  const supplied=flags.get('request-id')?.[0];
  if(agent && !z.uuid().safeParse(supplied).success)throw new CliError('Agent registration requires a stable --request-id UUID.',2);
  return {name,redirectUris,requestId:(agent ? supplied?.toLowerCase() : supplied)??randomUUID(),...(machine?{machine}:{})};
}
const agentApplication = z.object({clientId:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),name:z.string(),
  redirectUris:z.array(z.string()),createdAt:z.string(),profile:z.string()});

export async function command(store:ReturnType<typeof storage>|undefined,operation:string,flags:Map<string,string[]>,args:string[],agent?:AgentExecution){
  let credential=store?.read();
  if(store){
    if(!credential)throw new CliError('Run login first.',3);
    if(credential.expires_at*1000<=Date.now())credential=await refresh(store,credential);
  }
  const directory = agent?.directory ?? store!.directory;
  async function api(path:string,method='GET',body?:unknown,token?:string,extra:Record<string,string>={}){
    if(agent)return agent.api(path,method,body,extra);
    const send=()=>fetch(credential!.origin+path,{method,redirect:'error',headers:{authorization:'Bearer '+(token??credential!.access_token),'content-type':'application/json',...extra},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    let response=await send();
    if(response.status===401&&!token){credential=await refresh(store!,credential!);response=await send();}
    const value=await response.json();
    if(!response.ok)throw new CliError(value.error??'Management request failed.',response.status===401?3:response.status===429?5:response.status===404?6:2);
    return value;
  }
  if(operation==='iat'){
    if(agent) {
      const input=registrationInput(flags,true), value=await agent.getIat(input);
      const file=join(directory,'iat-'+input.requestId+'.json');
      writePrivate(file,value);
      return {iat_file:file,expires_at:value.expires_at,request_id:input.requestId};
    }
    const value=await api('/api/management/iat','POST',{});const file=join(directory,'iat-'+credential!.authorization_id+'.json');writePrivate(file,value);return {iat_file:file,expires_at:value.expires_at};
  }
  if(operation==='create'){
    const body=registrationInput(flags,!!agent),{requestId,machine}=body;
    let value;
    if(agent){
      const outcome=await agent.register(body);
      const app=agentApplication.safeParse(outcome.application);
      if(!app.success || (outcome.clientSecret !== undefined && typeof outcome.clientSecret !== 'string'))
        throw new AgentError('The registration may have committed. Keep the request ID and retry with the same metadata.','indeterminate','invalid_registration_response');
      value={application:app.data,replayed:outcome.replayed===true,clientSecret:outcome.clientSecret as string|undefined};
    }else{
      console.log(JSON.stringify({registration_request_id:requestId}));
      const iat=machine?await machineIat(api,body):await api('/api/management/iat','POST',{});
      const response=await fetch(credential!.origin+'/api/applications',{method:'POST',redirect:'error',headers:{authorization:'Bearer '+iat.initial_access_token,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
      value=await response.json();if(!response.ok)throw new CliError(value.error??'Registration failed. Retry the same request ID.',response.status===429?5:2);
    }
    if(value.clientSecret){
      const path=flags.get('secret-file')?.[0]??join(directory,'client-'+value.application.clientId+'.json');
      if(!/^[A-Za-z0-9_-]{1,128}$/.test(value.application.clientId))throw new CliError('Unexpected client ID. Registration may have committed; keep the request ID.',1);
      try{writePrivate(path,{client_id:value.application.clientId,client_secret:value.clientSecret},!agent);}
      catch{
        if(agent)throw new AgentError('Registration committed but the one-time secret could not be saved. Reconcile using the same request ID.','terminal','secret_not_saved');
        throw new CliError('Registration committed but its one-time secret could not be saved. Retain the request ID; the secret cannot be recovered. See the documented consented deletion/replacement procedure.',1);
      }
      delete value.clientSecret;value.secret_file=path;
    }
    if(agent)delete value.clientSecret;
    return {...value,requestId};
  }
  if(operation==='list')return api('/api/applications');
  const id=args[0];if(!id)throw new CliError(operation+' requires a client ID.',2);
  const path='/api/applications/'+encodeURIComponent(id);
  if(operation==='get')return api(path);
  if(operation==='update'){
    const name=flags.get('name')?.[0],redirectUris=flags.get('redirect')??[];if(!name||(!redirectUris.length && !(agent && flags.has('no-redirects'))) || (redirectUris.length && flags.has('no-redirects')))
      throw new CliError('Update requires the complete name and redirect set. Agent machine-only clients can use --no-redirects.',2);
    return api(path,'PATCH',{name,redirectUris});
  }
  if(operation==='delete'){
    if(!flags.has('yes')){
      if(agent||!process.stdin.isTTY)throw new CliError('Noninteractive deletion requires --yes.',2);
      const prompt=createInterface({input:process.stdin,output:process.stderr});
      try{if(await prompt.question('Permanently delete '+id+'? Type the client ID: ')!==id)throw new CliError('Deletion cancelled.',2);}finally{prompt.close();}
    }
    return api(path,'DELETE',undefined,undefined,{'x-walletgate-confirm-delete':id});
  }
  throw new CliError('Unknown command.',2);
}
