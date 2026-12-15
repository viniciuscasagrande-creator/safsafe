import jwt from 'jsonwebtoken'
export type TokenUser={id:number;name:string;email:string;role:string;producerId:number|null}
const secret=process.env.JWT_SECRET||'dev-secret-change-me'
// issuedAtMs: hora exata de emissão (o `iat` do JWT só tem segundos), usada para revogar sessões.
export function signToken(user:TokenUser,hours=8){return jwt.sign({...user,issuedAtMs:Date.now()},secret,{expiresIn:`${hours}h`})}
export function verifyToken(token:string){return jwt.verify(token,secret) as TokenUser}
export function globalAdmin(role:string){return role==='admin-master'||role==='admin'}
