import { CliError } from './auth';
import { command } from './applications';
import { AgentError, agentExecution } from './agent-auth';
import { agentIdentityStore, publicAgentIdentity } from './identity';
import { verifyAgentProvider } from './agent-discovery';

export function parseOptions(argv: string[]) {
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
  return { operation, flags, args };
}

export async function runAgentOperation(operation: string, flags: Map<string, string[]>, args: string[], installedAgent = false) {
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
    if(operation==='init'){
      const origin=flags.get('origin')?.[0] ?? (installedAgent ? process.env.AGENT_AUTH_ORIGIN : undefined) ?? '';
      if(installedAgent)await verifyAgentProvider(origin);
      result=publicAgentIdentity(store.initialize(origin));
    }
    else {
      if(installedAgent && !['identity','request-id'].includes(operation)) await verifyAgentProvider(store.read().origin);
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
}

export function reportError(error: unknown) {
  console.error(JSON.stringify({error:error instanceof CliError?error.message:'Operation failed. Credentials were not printed. Check connectivity and retry safely.',
    ...(error instanceof AgentError ? {status:error.outcome,code:error.reason} : {})}));process.exitCode=error instanceof CliError?error.code:1;
}
