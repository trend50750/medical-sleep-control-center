import {clearPendingAuthorization,createAuthorizationUrl} from './auth';

/** Public preview authorization: the production build resolves a server-login adapter. */
export async function workspaceAuthorizationUrl():Promise<string>{return createAuthorizationUrl(window.sessionStorage)}
export function clearWorkspaceAuthorization():void{clearPendingAuthorization(window.sessionStorage)}
