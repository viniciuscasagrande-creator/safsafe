import type { NextFunction, Request, Response } from 'express'
import { verifyToken, type TokenUser } from '../auth.js'
import { prisma } from '../prisma.js'
import { ACTION_LABEL, MODULE_LABEL, actionOf, allowed, isOpenRead, loadOverrides, moduleOf } from '../permissions.js'

export type AuthRequest = Request & { auth?: TokenUser }

// Estado atual do usuário no banco, com cache curto para não consultar a cada requisição.
type Live = { status: string; role: string; producerId: number | null; name: string; revokedAt: number; at: number }
const live = new Map<number, Live>()
const TTL = 10_000

/** Chamar sempre que status, perfil, produtora ou sessões do usuário mudarem. */
export function forgetUser(id: number) { live.delete(id) }

async function liveUser(id: number): Promise<Live | null> {
  const hit = live.get(id)
  if (hit && Date.now() - hit.at < TTL) return hit
  const u = await prisma.user.findUnique({ where: { id }, select: { status: true, role: true, producerId: true, name: true, sessionsRevokedAt: true } })
  if (!u) { live.delete(id); return null }
  const row = { status: u.status, role: u.role, producerId: u.producerId, name: u.name, revokedAt: u.sessionsRevokedAt?.getTime() ?? 0, at: Date.now() }
  live.set(id, row)
  return row
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const raw = req.headers.authorization
  if (!raw?.startsWith('Bearer ')) return res.status(401).json({ message: 'Não autenticado.' })
  let token: TokenUser & { iat?: number; issuedAtMs?: number }
  try { token = verifyToken(raw.slice(7)) } catch { return res.status(401).json({ message: 'Sessão inválida ou expirada.' }) }
  try {
    const u = await liveUser(token.id)
    if (!u) return res.status(401).json({ message: 'Sessão inválida ou expirada.', code: 'session-ended' })
    if (u.status !== 'ativo') return res.status(401).json({ message: 'Sua conta foi desativada. Fale com o administrador.', code: 'session-ended' })
    // Tokens emitidos antes da revogação não valem mais (tokens antigos, sem issuedAtMs, usam o iat em segundos).
    const issued = token.issuedAtMs ?? (token.iat ?? 0) * 1000
    if (u.revokedAt && issued < u.revokedAt) {
      return res.status(401).json({ message: 'Sua sessão foi encerrada. Entre novamente.', code: 'session-ended' })
    }
    // Perfil e produtora vêm do banco: uma alteração vale já na próxima requisição.
    req.auth = { id: token.id, email: token.email, name: u.name, role: u.role, producerId: u.producerId }

    const module = moduleOf(req.baseUrl)
    if (module) {
      const action = actionOf(req.method, req.path)
      await loadOverrides()
      if (!isOpenRead(req.baseUrl, action) && !allowed(u.role, module, action)) {
        return res.status(403).json({ message: `Seu perfil não pode ${ACTION_LABEL[action]} em ${MODULE_LABEL[module]}.`, code: 'forbidden' })
      }
    }
    next()
  } catch (err) {
    next(err)
  }
}

export function requireRoles(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => req.auth && roles.includes(req.auth.role) ? next() : res.status(403).json({ message: 'Sem permissão.' })
}
