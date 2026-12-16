import type { AuthRequest } from './middleware/auth.js'
import { globalAdmin } from './auth.js'

export function requestedProducerId(req: AuthRequest): number | undefined {
  if (!globalAdmin(req.auth!.role)) return req.auth!.producerId ?? -1
  const raw = req.query.producerId
  if (raw === undefined || raw === '' || raw === 'all') return undefined
  const id = Number(raw)
  return Number.isInteger(id) && id > 0 ? id : -1
}

export function writeProducerId(req: AuthRequest, bodyProducerId?: number): number | null {
  if (globalAdmin(req.auth!.role)) {
    return typeof bodyProducerId === 'number' && Number.isInteger(bodyProducerId) && bodyProducerId > 0 ? bodyProducerId : null
  }
  return req.auth!.producerId ?? null
}

export function ownsProducer(req: AuthRequest, producerId: number): boolean {
  return globalAdmin(req.auth!.role) || (req.auth!.producerId !== null && req.auth!.producerId === producerId)
}

export function tenantWhere(user: { role: string; producerId?: number | null }, queryProducerId?: unknown): { producerId?: number } {
  if (globalAdmin(user.role)) {
    if (queryProducerId !== undefined && queryProducerId !== '' && queryProducerId !== 'all') {
      const id = Number(queryProducerId)
      return { producerId: Number.isInteger(id) && id > 0 ? id : -1 }
    }
    return {}
  }
  return { producerId: user.producerId ?? -1 }
}

// Retorna null quando não há produtora definida: quem chama deve responder 400.
// Nunca usar uma produtora padrão, para não gravar dados no tenant errado.
export function tenantProducerId(user: { role: string; producerId?: number | null }, bodyProducerId?: unknown): number | null {
  if (globalAdmin(user.role)) {
    const id = Number(bodyProducerId)
    if (Number.isInteger(id) && id > 0) return id
    return user.producerId ?? null
  }
  return user.producerId ?? null
}
