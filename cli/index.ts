import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { CliError,storage,login,logout } from './auth';
import { deviceLogin } from './device';
import { command } from './applications';
import { parseOptions, reportError, runAgentOperation } from './agent-command';

export async function main(argv=process.argv.slice(2)){
  const { operation, flags, args } = parseOptions(argv);
  if(!operation||operation==='help'){console.log('WalletGate CLI: login | iat | create | list | get ID | update ID | delete ID | logout. Use login --device for a separate browser. Use create --machine [--oidc] --auth-method METHOD --self-operation read|update|delete (repeatable); private_key_jwt requires --jwks-file with public keys only. Use init --agent --origin ORIGIN for a persistent headless agent identity. See docs/DEVELOPMENT.md.');return;}
  if (flags.has('agent')) return runAgentOperation(operation, flags, args);
  if(flags.has('scope') || flags.has('no-redirects'))throw new CliError('Use --agent with agent-specific options.',2);
  if(!['login','logout','iat','create','list','get','update','delete'].includes(operation))throw new CliError('Unknown command.',2);
  if(flags.has('device')&&(operation!=='login'||flags.has('ssh-host')))throw new CliError('--device requires login and cannot use --ssh-host.',2);
  if(['machine','oidc','auth-method','self-operation','jwks-file'].some(k=>flags.has(k))&&(operation!=='create'||!flags.has('machine')))throw new CliError('Machine registration options require create --machine.',2);
  const store=storage(flags.get('state-dir')?.[0],flags.get('profile')?.[0]);
  const result=operation==='login'&&flags.has('device')?await deviceLogin(store,flags.get('origin')?.[0]??'',flags.get('label')?.[0]??'CLI'):operation==='login'?await login(store,flags.get('origin')?.[0]??'',flags.get('label')?.[0]??'CLI',flags.has('no-open'),flags.get('ssh-host')?.[0]):operation==='logout'?await logout(store):await command(store,operation,flags,args);
  console.log(JSON.stringify(result));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))void main().catch(reportError);
