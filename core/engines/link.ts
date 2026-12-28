import { createHash, createHmac, randomBytes } from 'node:crypto';
export function createTrackingSlug(){return randomBytes(9).toString('base64url')}
export function anonymizeVisitor(value:string,salt?:string){return(salt?createHmac('sha256',salt):createHash('sha256')).update(value).digest('hex').slice(0,24)}
export function validateRedirectTarget(value:string,allowedHosts:string[]){const url=new URL(value);if(url.protocol!=='https:'||!allowedHosts.some(h=>url.hostname===h||url.hostname.endsWith(`.${h}`)))throw new Error('Destino de redirecionamento não permitido');return url.toString()}
