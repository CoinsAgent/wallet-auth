import { useCallback,useEffect,useRef,useState,type ReactNode } from 'react';
import { Button } from '../ui/button';
import './style.css';
type Operation='read'|'update'|'delete';
type Client={clientId:string;name:string;operations:Operation[];revision:number;review:string};
type Details={address:string;expiresAt?:number;requester?:{clientId:string;label:string;authorizationId:string};input?:{name:string;redirectUris:string[];machine:{authMethod:string;oidc:boolean;operations:Operation[]}};clients?:Client[]};
const names={read:'Read own configuration',update:'Update own name and redirects',delete:'Permanently delete itself'};
export function MachineAuthorization({id,signIn}:{id?:string;signIn:(ready:()=>void)=>ReactNode}){
  const [details,setDetails]=useState<Details|null>(null),[login,setLogin]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState<Operation[]>([]),[drafts,setDrafts]=useState<Record<string,Operation[]>>({}),[confirm,setConfirm]=useState<string|null>(null);
  const active=useRef(true),flight=useRef(false),heading=useRef<HTMLHeadingElement>(null);
  const endpoint=id?'approval/'+id:'authorizations';
  const request=useCallback(async(path:string,body?:unknown)=>{
    const response=await fetch('/api/management/machine/'+path,{credentials:'same-origin',cache:'no-store',...(body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})});
    const value=await response.json();if(value.needsLogin){if(active.current){setDetails(null);setLogin(true);}return null;}
    if(!response.ok)throw new Error(value.error??'Request failed.');return value;
  },[]);
  const load=useCallback(async()=>{try{const value=await request(endpoint);if(!active.current||!value)return;setDetails(value);setLogin(false);setSelected([]);setDrafts(Object.fromEntries((value.clients??[]).map((c:Client)=>[c.clientId,c.operations])));setError('');}catch(e){if(active.current){setDetails(null);setError(e instanceof Error?e.message:'Request failed.');}}},[request,endpoint]);
  useEffect(()=>{active.current=true;void load();return()=>{active.current=false;};},[load]);
  useEffect(()=>{if(details)heading.current?.focus();},[details]);
  useEffect(()=>{if(!details?.expiresAt)return;const timer=setTimeout(()=>{setDetails(null);setError('Registration approval expired. Start again from the CLI.');},Math.max(0,details.expiresAt-Date.now()));return()=>clearTimeout(timer);},[details]);
  async function submit(path:string,body:unknown,message:string,reload=false){
    if(flight.current)return;flight.current=true;setBusy(true);setError('');
    try{const value=await request(path,body);if(!active.current||!value)return;setConfirm(null);if(reload)await load();else setDetails(null);setStatus(message);}
    catch(e){if(active.current)setError(e instanceof Error?e.message:'Request failed.');}
    finally{flight.current=false;if(active.current)setBusy(false);}
  }
  function choices(values:Operation[],available:Operation[],change:(v:Operation[])=>void){return available.map(op=><label key={op} className="management-choice"><input type="checkbox" checked={values.includes(op)} onChange={()=>change(values.includes(op)?values.filter(v=>v!==op):[...values,op])}/>{names[op]}</label>);}
  return <div className="authorization-shell"><section className="auth-card authorization-card" aria-labelledby="machine-title">
    <h1 id="machine-title" tabIndex={-1} ref={heading}>{id?'Approve application self-management':'Application self-management'}</h1>
    <p>These permissions let an application manage only its own registration. They are separate from CLI delegation and user sign-in consent.</p>
    <p>Authorization lasts until you revoke it or delete the client. Tokens last 15 minutes. Removed permissions and revocation stop future token grants; issued tokens retain their permissions until expiry. Deleting the client stops its machine tokens immediately.</p>
    {!details&&!login&&!error&&!status&&<p role="status">Loading owner permissions…</p>}
    {details&&<><dl><dt>Your verified wallet</dt><dd>{details.address}</dd></dl>
      {details.input&&<><p>Requested by CLI installation: <strong>{details.requester?.label}</strong>. This label does not verify the executable.</p><dl><dt>Requesting client</dt><dd>{details.requester?.clientId}</dd><dt>CLI authorization</dt><dd>{details.requester?.authorizationId}</dd></dl><h2>{details.input.name}</h2><p>Authentication method: {details.input.machine.authMethod}. {details.input.machine.oidc?'Also supports OIDC user sign-in.':'Client Credentials only.'}</p><ul>{details.input.redirectUris.map(uri=><li key={uri} className="management-id">{uri}</li>)}</ul>
        <p>Select the requested operations you approve. No permission is selected automatically. The application cannot manage sibling clients or change its credentials.</p>
        <fieldset disabled={busy}><legend>Self-management permissions</legend>{choices(selected,details.input.machine.operations,setSelected)}{!details.input.machine.operations.length&&<p>No self-management operations requested.</p>}</fieldset>
        <div className="authorization-actions"><Button variant="secondary" disabled={busy} onClick={()=>void submit(endpoint,{accept:false,operations:[]},'Registration denied. Return to the CLI.')}>Deny</Button><Button disabled={busy} onClick={()=>void submit(endpoint,{accept:true,operations:selected},'Registration approved. Return to the CLI to finish registration.')}>Approve registration</Button></div>
      </>}
      {details.clients?.map(c=><article className="management-authorization" key={c.clientId}><h2>{c.name}</h2><p className="management-id">{c.clientId}</p><p>{c.operations.length?'Authorized until revoked or deleted.':'No machine-management authorization.'}</p>
        <fieldset disabled={busy}><legend>Permissions for {c.name}</legend>{choices(drafts[c.clientId]??[],['read','update','delete'],v=>setDrafts(previous=>({...previous,[c.clientId]:v})))}</fieldset>
        <Button disabled={busy} onClick={()=>void submit('authorizations/'+c.clientId,{operations:drafts[c.clientId]??[],revision:c.revision,review:c.review},'Permissions saved. Existing tokens retain their grants until expiry.',true)}>Approve selected permissions for {c.name}</Button>
        {!!c.operations.length&&(confirm===c.clientId?<><p>Stop new machine tokens? Existing tokens can still work for up to 15 minutes. User sign-in remains available.</p><Button variant="secondary" disabled={busy} onClick={()=>setConfirm(null)}>Cancel</Button><Button disabled={busy} onClick={()=>void submit('authorizations/'+c.clientId,{operations:[],revision:c.revision,review:c.review},'Authorization revoked. Existing tokens remain usable until expiry.',true)}>Confirm revoke</Button></>:<Button variant="secondary" disabled={busy} onClick={()=>setConfirm(c.clientId)}>Revoke {c.name}</Button>)}
      </article>)}
      {details.clients?.length===0&&<p>No applications with machine self-management configured.</p>}
    </>}
    {login&&<p>Sign in with the owner wallet to review these permissions.</p>}{busy&&<p role="status">Saving your decision…</p>}{status&&<p role="status">{status}</p>}{error&&<><p role="alert" className="error">{error}</p><Button variant="secondary" disabled={busy} onClick={()=>void load()}>Reload permissions</Button></>}
    <p><a href="/#authorizations">CLI authorizations</a> · <a href="/#machine-authorizations">Application self-management</a></p>
  </section>{login&&signIn(()=>void load())}</div>;
}
