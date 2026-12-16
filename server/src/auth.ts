import jwt from 'jsonwebtoken'
import './env.js'
import { isProd } from './env.js'

export type TokenUser = { id: number; name: string; email: string; role: string; producerId: number | null }

function getJwtSecret(): string {
  const s = (process.env.JWT_SECRET || '').trim()
  if (s && (!isProd() || (s.length >= 32 && s !== 'dev-secret-change-me'))) return s
  if (isProd()) {
    throw new Error('JWT_SECRET não configurado corretamente em produção.')
  }
  return 'dev-secret-change-me'
}

// issuedAtMs: hora exata de emissão (o `iat` do JWT só tem segundos), usada para revogar sessões.
export function signToken(user: TokenUser, hours = 8) {
  return jwt.sign({ ...user, issuedAtMs: Date.now() }, getJwtSecret(), { algorithm: 'HS256', expiresIn: `${hours}h` })
}

export function verifyToken(token: string): TokenUser & { iat?: number; issuedAtMs?: number } {
  const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] })
  if (!decoded || typeof decoded !== 'object' || !Number.isInteger((decoded as TokenUser).id)) {
    throw new Error('Token inválido.')
  }
  return decoded as TokenUser & { iat?: number; issuedAtMs?: number }
}

export function globalAdmin(role: string) {
  return role === 'admin-master' || role === 'admin'
}
