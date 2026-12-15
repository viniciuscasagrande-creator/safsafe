import type { AuthRequest } from './middleware/auth.js'
import { globalAdmin } from './auth.js'

export function requestedProducerId(req: AuthRequest): number | undefined {
  if (!globalAdmin(req.auth!.role)) return req.auth!.producerId ?? -1
  const raw = req.query.producerId
  if (raw === undefined || raw === '' || raw === 'all') return undefined
  const id = Number(raw)
  return Number.isInteger(id) && id > 0 ? id : undefined
}

export function writeProducerId(req: AuthRequest, bodyProducerId?: number): number | null {
  return globalAdmin(req.auth!.role) ? (bodyProducerId ?? null) : (req.auth!.producerId ?? null)
}

export function ownsProducer(req: AuthRequest, producerId: number): boolean {
  return globalAdmin(req.auth!.role) || req.auth!.producerId === producerId
}

export function tenantWhere(user: { role: string; producerId?: number | null }, queryProducerId?: any): any {
  if (globalAdmin(user.role)) {
    if (queryProducerId && queryProducerId !== 'all') {
      const id = Number(queryProducerId);
      if (Number.isInteger(id) && id > 0) return { producerId: id };
    }
    return {};
  }
  return { producerId: user.producerId ?? -1 };
}

// Retorna null quando não há produtora definida: quem chama deve responder 400.
// Nunca usar uma produtora padrão, para não gravar dados no tenant errado.
export function tenantProducerId(user: { role: string; producerId?: number | null }, bodyProducerId?: any): number | null {
  if (globalAdmin(user.role)) {
    const id = Number(bodyProducerId);
    if (Number.isInteger(id) && id > 0) return id;
    return user.producerId ?? null;
  }
  return user.producerId ?? null;
}
