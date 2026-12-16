import type { Request } from 'express'
import { prisma } from './prisma.js'

function safeJson(details: unknown): string | null {
  if (details === undefined || details === null) return null
  try {
    const s = JSON.stringify(details)
    return s.length > 8000 ? `${s.slice(0, 8000)}…` : s
  } catch {
    return JSON.stringify({ note: 'unserializable-details' })
  }
}

export async function audit(
  req: Request,
  userId: number | null,
  producerId: number | null,
  action: string,
  resource: string,
  resourceId?: string,
  details?: unknown,
  status = 'success',
) {
  try {
    await prisma.auditLog.create({
      data: {
        userId,
        producerId,
        action,
        resource,
        resourceId,
        status,
        ip: req.ip,
        details: safeJson(details),
      },
    })
  } catch (err) {
    console.error('[audit] falha ao registrar log:', err)
  }
}
