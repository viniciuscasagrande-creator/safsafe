// Express 4 não repassa erros de handlers async: uma exceção vira rejeição não tratada,
// a requisição fica pendurada e o Node encerra o processo. Este módulo envolve todo handler
// registrado em rotas (app.get, router.post, router.use, ...) para que erros cheguem ao `next(err)`.
// Precisa ser importado antes de qualquer arquivo de rotas.
import express, { type NextFunction, type Request, type Response } from 'express'
import { ZodError } from 'zod'
import { Prisma } from '@prisma/client'

type Handler = (req: Request, res: Response, next: NextFunction) => unknown

function wrap(fn: unknown) {
  if (typeof fn !== 'function' || fn.length === 4) return fn // middleware de erro: manter
  if ((fn as { __wrappedAsync?: boolean }).__wrappedAsync) return fn
  const handler = fn as Handler
  const wrapped = function wrapped(req: Request, res: Response, next: NextFunction) {
    try {
      const out = handler(req, res, next)
      if (out && typeof (out as Promise<unknown>).then === 'function') (out as Promise<unknown>).catch(next)
    } catch (err) {
      next(err)
    }
  }
  ;(wrapped as { __wrappedAsync?: boolean }).__wrappedAsync = true
  return wrapped
}

// `Route` e `Router` existem no Express 4 em tempo de execução.
const routeProto = (express as unknown as { Route: { prototype: Record<string, (...h: unknown[]) => unknown> } }).Route.prototype
for (const method of ['get', 'post', 'put', 'patch', 'delete', 'all', 'head', 'options']) {
  const original = routeProto[method]
  if (typeof original !== 'function') continue
  routeProto[method] = function (this: unknown, ...handlers: unknown[]) {
    return original.apply(this, handlers.flat(Infinity).map(wrap))
  }
}

const routerProto = (express as unknown as { Router: { use: (...args: unknown[]) => unknown } }).Router
if (routerProto && typeof routerProto.use === 'function') {
  const originalUse = routerProto.use
  routerProto.use = function (this: unknown, ...args: unknown[]) {
    const mapped = args.map(arg => {
      if (Array.isArray(arg)) return arg.flat(Infinity).map(a => (typeof a === 'function' && !('handle' in a) ? wrap(a) : a))
      // Não embrulhar sub-routers Express (que são funções com propriedade `handle`)
      if (typeof arg === 'function' && !('handle' in arg)) return wrap(arg)
      return arg
    })
    return originalUse.apply(this, mapped)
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
    if (err.code === 'P2003' || err.code === 'P2014') return res.status(409).json({ message: 'Operação bloqueada por vínculo com outros registros.' })
  }
  // id não numérico na URL (Number('abc') = NaN) ou tipo errado chegando ao Prisma
  if (err instanceof Prisma.PrismaClientValidationError) return res.status(400).json({ message: 'Dados inválidos.' })
  if (err && typeof err === 'object' && ('status' in err || 'type' in err)) {
    const e = err as { status?: number; type?: string; message?: string }
    if (e.status === 413 || e.type === 'entity.too.large') {
      return res.status(413).json({ message: 'Conteúdo enviado excede o tamanho máximo permitido.' })
    }
    if (e.status && e.status >= 400 && e.status < 500) {
      return res.status(e.status).json({ message: e.message || 'Requisição inválida.' })
    }
  }
  if (err instanceof SyntaxError && 'body' in (err as object)) return res.status(400).json({ message: 'JSON inválido.' })
  console.error('[api] erro não tratado:', err)
  res.status(500).json({ message: 'Erro interno. Tente novamente.' })
}

process.on('unhandledRejection', err => console.error('[api] rejeição não tratada:', err))
