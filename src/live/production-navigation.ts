import {ADMIN_LOGIN_URL} from './cookie-client';

/** Production authorization is handled by the protected same-origin gateway. */
export async function workspaceAuthorizationUrl():Promise<string>{return ADMIN_LOGIN_URL}
export function clearWorkspaceAuthorization():void{/* The HttpOnly cookie is cleared by explicit server logout. */}
