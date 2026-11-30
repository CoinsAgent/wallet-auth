import { mkdtempSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe,it,expect,vi } from 'vitest';
import { machineProfile,machineIat } from '../../cli/machine';
describe('US-005 CLI registration boundary',()=>{
 it('requires distinct valid operations and public-only keys before any upload',()=>{
  const dir=mkdtempSync(join(tmpdir(),'machine-cli-'));try{
   const file=join(dir,'jwks.json');writeFileSync(file,JSON.stringify({keys:[{kty:'RSA',n:'test',e:'AQAB',d:'must-not-upload'}]}));
   expect(()=>machineProfile(new Map([['auth-method',['private_key_jwt']],['jwks-file',[file]]]))).toThrow('Private keys must never be uploaded');
   expect(()=>machineProfile(new Map([['auth-method',['none']]]))).toThrow();expect(()=>machineProfile(new Map([['self-operation',['read','read']]]))).toThrow();
   writeFileSync(file,JSON.stringify({keys:[{kty:'RSA',n:'test',e:'AQAB'}]}));expect(machineProfile(new Map([['auth-method',['private_key_jwt']],['jwks-file',[file]],['self-operation',['read']]]))).toMatchObject({authMethod:'private_key_jwt',operations:['read'],oidc:false});
   expect(machineProfile(new Map())).toEqual({authMethod:'client_secret_basic',operations:[],oidc:false});
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
 it('requests only the approved registration IAT, without printing credentials',async()=>{
  const log=vi.spyOn(console,'log').mockImplementation(()=>{});try{
   const api=vi.fn().mockResolvedValueOnce({id:'approval',approval_url:'http://localhost/#machine=approval',expires_at:Date.now()+300000}).mockResolvedValueOnce({status:'approved'}).mockResolvedValueOnce({initial_access_token:'fixture-only-iat'});
   const body={name:'Worker',machine:{operations:['read']}};expect(await machineIat(api,body)).toEqual({initial_access_token:'fixture-only-iat'});
   expect(api.mock.calls).toEqual([['/api/management/machine/registrations','POST',body],['/api/management/machine/registrations/approval'],['/api/management/machine/registrations/approval','POST',{}]]);expect(JSON.stringify(log.mock.calls)).not.toContain('fixture-only-iat');
  }finally{log.mockRestore();}
 });
 it('does not mint an IAT after denial or expiry',async()=>{
  const log=vi.spyOn(console,'log').mockImplementation(()=>{});try{
   const denied=vi.fn().mockResolvedValueOnce({id:'approval',expires_at:Date.now()+300000}).mockResolvedValueOnce({status:'denied'});await expect(machineIat(denied,{})).rejects.toThrow('denied');expect(denied).toHaveBeenCalledTimes(2);
   const expired=vi.fn().mockResolvedValue({id:'approval',expires_at:Date.now()-1});await expect(machineIat(expired,{})).rejects.toThrow('expired');expect(expired).toHaveBeenCalledTimes(1);
  }finally{log.mockRestore();}
 });
});
