import {LiveError} from './types';

export const STORE_ORIGIN='https://medicalsleep.com.sa';
export const API_BASE=`${STORE_ORIGIN}/wp-json/mscc/v1`;
export const CLIENT_ID='medical-sleep-dashboard';
export const REDIRECT_URI='https://trend50750.github.io/medical-sleep-control-center/';
export const PENDING_KEY='mscc-auth-pending-v1';
export const PENDING_MAX_AGE=5*60*1000;
export interface PendingAuthorization {state:string;verifier:string;createdAt:number}
export interface AuthorizationGrant {code:string;code_verifier:string;client_id:typeof CLIENT_ID;redirect_uri:typeof REDIRECT_URI}
type StoragePort=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export function base64Url(bytes:Uint8Array):string {
  return btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export async function pkceChallenge(verifier:string,cryptoPort:Crypto=globalThis.crypto):Promise<string> {
  if(!cryptoPort?.subtle)throw new LiveError('crypto_unavailable');
  const hash=await cryptoPort.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(hash));
}
export async function createAuthorizationUrl(storage:StoragePort,now=Date.now(),cryptoPort:Crypto=globalThis.crypto):Promise<string> {
  if(!cryptoPort?.getRandomValues||!cryptoPort.subtle)throw new LiveError('crypto_unavailable');
  const state=Array.from(cryptoPort.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  const verifier=base64Url(cryptoPort.getRandomValues(new Uint8Array(32)));
  const challenge=await pkceChallenge(verifier,cryptoPort);
  try{storage.setItem(PENDING_KEY,JSON.stringify({state,verifier,createdAt:now} satisfies PendingAuthorization))}catch{throw new LiveError('storage_unavailable')}
  const url=new URL('/wp-admin/admin-post.php',STORE_ORIGIN);
  url.search=new URLSearchParams({action:'mscc_authorize',client_id:CLIENT_ID,redirect_uri:REDIRECT_URI,state,code_challenge:challenge,code_challenge_method:'S256'}).toString();
  return url.toString();
}
function equalState(actual:string,expected:string):boolean {
  if(actual.length!==expected.length)return false;
  let different=0;
  for(let i=0;i<actual.length;i++)different|=actual.charCodeAt(i)^expected.charCodeAt(i);
  return different===0;
}
/** Remove the sensitive fragment synchronously; consume the one-use pending record before any network work. */
export function consumeAuthorizationCallback(href:string,storage:StoragePort,replaceUrl:(url:string)=>void,now=Date.now()):AuthorizationGrant|null {
  const url=new URL(href);
  if(!url.hash.startsWith('#/live?'))return null;
  const params=new URLSearchParams(url.hash.slice('#/live?'.length));
  if(!['code','state','error'].some(key=>params.has(key)))return null;
  replaceUrl(`${url.origin}${url.pathname}${url.search}#/live`);
  let raw:string|null;
  try{raw=storage.getItem(PENDING_KEY);storage.removeItem(PENDING_KEY)}catch{throw new LiveError('storage_unavailable')}
  if(`${url.origin}${url.pathname}`!==REDIRECT_URI||url.search)throw new LiveError('invalid_callback');
  if(!raw)throw new LiveError('invalid_state');
  let pending:PendingAuthorization;
  try{pending=JSON.parse(raw)}catch{throw new LiveError('invalid_state')}
  if(!pending||typeof pending.state!=='string'||!/^[a-f0-9]{64}$/.test(pending.state)||typeof pending.verifier!=='string'||!/^[A-Za-z0-9_-]{43,128}$/.test(pending.verifier)||typeof pending.createdAt!=='number'||!Number.isFinite(pending.createdAt))throw new LiveError('invalid_state');
  if(now-pending.createdAt>PENDING_MAX_AGE||now<pending.createdAt)throw new LiveError('expired_state');
  const state=params.get('state');
  if(params.getAll('state').length!==1||!state||!equalState(state,pending.state))throw new LiveError('invalid_state');
  if(params.has('error'))throw new LiveError('denied');
  const code=params.get('code');
  if(params.getAll('code').length!==1||!code||!/^[A-Za-z0-9._~-]{16,2048}$/.test(code))throw new LiveError('invalid_callback');
  return {code,code_verifier:pending.verifier,client_id:CLIENT_ID,redirect_uri:REDIRECT_URI};
}
export function clearPendingAuthorization(storage:StoragePort):void {try{storage.removeItem(PENDING_KEY)}catch{/* No credentials are retained by this module. */}}
