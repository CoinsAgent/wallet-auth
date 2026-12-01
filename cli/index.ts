import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { CliError,storage,login,logout } from './auth';
import { deviceLogin } from './device';
import { command } from './applications';
import { AgentError, agentExecution } from './agent-auth';
import { agentIdentityStore, publicAgentIdentity } from './identity';
export async function main(argv=process.argv.slice(2)){
  const operation=argv.shift();
  const flags=new Map<string,string[]>(),args:string[]=[];
  const switches=['yes','no-open','device','machine','oidc','agent','no-redirects'];const allowed=[...switches,'origin','state-dir','profile','label','ssh-host','name','redirect','request-id','secret-file','auth-method','self-operation','jwks-file','scope'];
  for(let i=0;i<argv.length;i++){
    const value=argv[i];if(!value.startsWith('--')){args.push(value);continue;}
    const key=value.slice(2);if(!allowed.includes(key))throw new CliError('Unknown option. See help.',2);
    const item=switches.includes(key)?'true':argv[++i];if(!item||item.startsWith('--'))throw new CliError('Missing option value: '+key,2);
    if(!['redirect','self-operation','scope'].includes(key)&&flags.has(key))throw new CliError('Duplicate option: '+key,2);
    flags.set(key,[...(flags.get(key)??[]),item]);
  }
  if(!operation||operation==='help'){console.log('WalletGate CLI: login | iat | create | list | get ID | update ID | delete ID | logout. Use login --device for a separate browser. Use create --machine [--oidc] --auth-method METHOD --self-operation read|update|delete (repeatable); private_key_jwt requires --jwks-file with public keys only. Use init --agent --origin ORIGIN for a persistent headless agent identity. See docs/DEVELOPMENT.md.');return;}
  if(flags.has('agent')){
    let unlock: (()=>void)|undefined;
    try{
      const explicit=flags.get('scope')??[];
      if(['profile','state-dir','device','ssh-host','label','no-open'].some(flag=>flags.has(flag)) ||
          (operation!=='init' && flags.has('origin')))throw new CliError('The agent runtime uses one protected identity and trusted issuer.',2);
      if(explicit.length && !['token','update','delete'].includes(operation) ||
          ['update','delete'].includes(operation) && explicit.some(scope=>scope!=='clients:read'))
        throw new CliError('Only token requests and explicit read verification for update/delete accept --scope.',2);
      if(['machine','oidc','auth-method','self-operation','jwks-file'].some(k=>flags.has(k)) &&
          (!['create','iat'].includes(operation)||!flags.has('machine')))throw new CliError('Machine options require agent create or iat --machine.',2);
      if(flags.has('no-redirects') && operation!=='update')throw new CliError('--no-redirects is available only for agent update.',2);
      const store=agentIdentityStore();
      unlock=await store.lock();
      let result;
      if(operation==='init')result=publicAgentIdentity(store.initialize(flags.get('origin')?.[0]??''));
      else {
        const agent=agentExecution(operation,explicit);
        if(operation==='identity')result=agent.identity();
        else if(operation==='login')result=await agent.login();
        else if(operation==='token')result=await agent.token();
        else if(operation==='request-id')result=agent.requestId();
        else if(operation==='logout')result=await agent.logout();
        else if(['iat','create','list','get','update','delete'].includes(operation))result=await command(undefined,operation,flags,args,agent);
        else throw new CliError('Unknown agent command.',2);
      }
      console.log(JSON.stringify({...result,status:'success'}));
    }catch(error){
      if(error instanceof AgentError)throw error;
      if(error instanceof CliError && error.code===5)throw new AgentError(error.message,'recoverable','runtime_busy');
      throw new AgentError(error instanceof CliError ? error.message : 'Agent operation failed. Protected state was not displayed.','terminal','agent_operation_failed');
    }finally{unlock?.();}
    return;
  }
  if(flags.has('scope') || flags.has('no-redirects'))throw new CliError('Use --agent with agent-specific options.',2);
  if(!['login','logout','iat','create','list','get','update','delete'].includes(operation))throw new CliError('Unknown command.',2);
  if(flags.has('device')&&(operation!=='login'||flags.has('ssh-host')))throw new CliError('--device requires login and cannot use --ssh-host.',2);
  if(['machine','oidc','auth-method','self-operation','jwks-file'].some(k=>flags.has(k))&&(operation!=='create'||!flags.has('machine')))throw new CliError('Machine registration options require create --machine.',2);
  const store=storage(flags.get('state-dir')?.[0],flags.get('profile')?.[0]);
  const result=operation==='login'&&flags.has('device')?await deviceLogin(store,flags.get('origin')?.[0]??'',flags.get('label')?.[0]??'CLI'):operation==='login'?await login(store,flags.get('origin')?.[0]??'',flags.get('label')?.[0]??'CLI',flags.has('no-open'),flags.get('ssh-host')?.[0]):operation==='logout'?await logout(store):await command(store,operation,flags,args);
  console.log(JSON.stringify(result));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{
  console.error(JSON.stringify({error:error instanceof CliError?error.message:'Operation failed. Credentials were not printed. Check connectivity and retry safely.',
    ...(error instanceof AgentError ? {status:error.outcome,code:error.reason} : {})}));process.exitCode=error instanceof CliError?error.code:1;
});
