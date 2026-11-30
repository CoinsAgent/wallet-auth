import { readFileSync } from 'node:fs';
import { CliError } from './auth';
export function machineProfile(flags:Map<string,string[]>){
  const authMethod=flags.get('auth-method')?.[0]??'client_secret_basic',operations=flags.get('self-operation')??[];
  if(!['client_secret_basic','client_secret_post','private_key_jwt'].includes(authMethod)||operations.some(op=>!['read','update','delete'].includes(op))||new Set(operations).size!==operations.length)throw new CliError('Choose a supported authentication method and distinct read/update/delete operations.',2);
  const file=flags.get('jwks-file')?.[0];let jwks:{keys:Record<string,unknown>[]} | undefined;
  if(authMethod==='private_key_jwt'){
    if(!file)throw new CliError('private_key_jwt requires --jwks-file containing public keys only.',2);
    try{
      const content=readFileSync(file);if(content.byteLength>6000)throw new Error();jwks=JSON.parse(content.toString());
      if(!jwks||!Array.isArray(jwks.keys)||!jwks.keys.length||jwks.keys.length>5||jwks.keys.some(key=>!key||typeof key!=='object'||['d','p','q','dp','dq','qi','oth','k'].some(k=>k in key)))throw new Error();
    }catch{throw new CliError('Invalid public JWKS file. Private keys must never be uploaded.',2);}
  }else if(file)throw new CliError('--jwks-file is only valid with private_key_jwt.',2);
  return {authMethod,operations,oidc:flags.has('oidc'),...(jwks?{jwks}:{})};
}
type Api=(path:string,method?:string,body?:unknown)=>Promise<any>;
export async function machineIat(api:Api,body:unknown){
  const pending=await api('/api/management/machine/registrations','POST',body);
  console.log(JSON.stringify({machine_approval_url:pending.approval_url,expires_at:pending.expires_at}));
  while(Date.now()<pending.expires_at){
    const state=await api('/api/management/machine/registrations/'+pending.id);
    if(state.status==='denied')throw new CliError('Owner denied machine registration.',2);
    if(state.status==='approved')return api('/api/management/machine/registrations/'+pending.id,'POST',{});
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  throw new CliError('Machine registration approval expired. Start a new attempt.',3);
}
