// Express 4 não repassa erros de handlers async: uma exceção vira rejeição não tratada,
// a requisição fica pendurada e o Node encerra o processo. Este módulo envolve todo handler
// registrado em rotas (app.get, router.post, ...) para que erros cheguem ao `next(err)`.
// Precisa ser importado antes de qualquer arquivo de rotas.
import express, { type NextFunction, type Request, type Response } from 'express'
import { ZodError } from 'zod'
import { Prisma } from '@prisma/client'

type Handler = (req: Request, res: Response, next: NextFunction) => unknown

function wrap(fn: unknown) {
  if (typeof fn !== 'function' || fn.length === 4) return fn // middleware de erro: manter
  const handler = fn as Handler
  return function wrapped(req: Request, res: Response, next: NextFunction) {
    try {
      const out = handler(req, res, next)
      if (out && typeof (out as Promise<unknown>).then === 'function') (out as Promise<unknown>).catch(next)
    } catch (err) {
      next(err)
    }
  }
}

// `Route` existe no Express 4 em tempo de execução, mas não está nos tipos.
const proto = (express as unknown as { Route: { prototype: Record<string, (...h: unknown[]) => unknown> } }).Route.prototype
for (const method of ['get', 'post', 'put', 'patch', 'delete', 'all']) {
  const original = proto[method]
  proto[method] = function (this: unknown, ...handlers: unknown[]) {
    return original.apply(this, handlers.flat(Infinity).map(wrap))
  }
}

/** Tratador central: transforma erros conhecidos em respostas JSON com o status certo. */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return
  if (err instanceof ZodError) {
    return res.status(400).json({ message: err.issues[0]?.message && err.issues[0].message !== 'Required' ? `Dados inválidos: ${err.issues[0].message}` : 'Dados inválidos.', issues: err.issues })
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return res.status(409).json({ message: 'Já existe um registro com esses dados.' })
    if (err.code === 'P2025') return res.status(404).json({ message: 'Registro não encontrado.' })
  }
  // id não numérico na URL (Number('abc') = NaN) ou tipo errado chegando ao Prisma
  if (err instanceof Prisma.PrismaClientValidationError) return res.status(400).json({ message: 'Dados inválidos.' })
  if (err instanceof SyntaxError && 'body' in (err as object)) return res.status(400).json({ message: 'JSON inválido.' })
  console.error('[api] erro não tratado:', err)
  res.status(500).json({ message: 'Erro interno. Tente novamente.' })
}

process.on('unhandledRejection', err => console.error('[api] rejeição não tratada:', err))
