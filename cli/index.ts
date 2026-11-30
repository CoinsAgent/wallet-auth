import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { CliError,storage,login,logout } from './auth';
import { deviceLogin } from './device';
import { command } from './applications';
export async function main(argv=process.argv.slice(2)){
  const operation=argv.shift();
  const flags=new Map<string,string[]>(),args:string[]=[];
  const switches=['yes','no-open','device','machine','oidc'];const allowed=[...switches,'origin','state-dir','profile','label','ssh-host','name','redirect','request-id','secret-file','auth-method','self-operation','jwks-file'];
  for(let i=0;i<argv.length;i++){
    const value=argv[i];if(!value.startsWith('--')){args.push(value);continue;}
    const key=value.slice(2);if(!allowed.includes(key))throw new CliError('Unknown option. See help.',2);
    const item=switches.includes(key)?'true':argv[++i];if(!item||item.startsWith('--'))throw new CliError('Missing option value: '+key,2);
    if(!['redirect','self-operation'].includes(key)&&flags.has(key))throw new CliError('Duplicate option: '+key,2);
    flags.set(key,[...(flags.get(key)??[]),item]);
  }
  if(!operation||operation==='help'){console.log('WalletGate CLI: login | iat | create | list | get ID | update ID | delete ID | logout. Use login --device for a separate browser. Use create --machine [--oidc] --auth-method METHOD --self-operation read|update|delete (repeatable); private_key_jwt requires --jwks-file with public keys only. See docs/US-005-WALKTHROUGH.md.');return;}
  if(!['login','logout','iat','create','list','get','update','delete'].includes(operation))throw new CliError('Unknown command.',2);
  if(flags.has('device')&&(operation!=='login'||flags.has('ssh-host')))throw new CliError('--device requires login and cannot use --ssh-host.',2);
  if(['machine','oidc','auth-method','self-operation','jwks-file'].some(k=>flags.has(k))&&(operation!=='create'||!flags.has('machine')))throw new CliError('Machine registration options require create --machine.',2);
  const store=storage(flags.get('state-dir')?.[0],flags.get('profile')?.[0]);
  const result=operation==='login'&&flags.has('device')?await deviceLogin(store,flags.get('origin')?.[0]??'',flags.get('label')?.[0]??'CLI'):operation==='login'?await login(store,flags.get('origin')?.[0]??'',flags.get('label')?.[0]??'CLI',flags.has('no-open'),flags.get('ssh-host')?.[0]):operation==='logout'?await logout(store):await command(store,operation,flags,args);
  console.log(JSON.stringify(result));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{
  console.error(JSON.stringify({error:error instanceof CliError?error.message:'Operation failed. Credentials were not printed. Check connectivity and retry safely.'}));process.exitCode=error instanceof CliError?error.code:1;
});
