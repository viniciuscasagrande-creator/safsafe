import type { NextFunction, Request, Response } from 'express'

type Bucket = { count: number; resetAt: number }

export function createRateLimiter(options: {
  windowMs: number
  max: number
  keyFn?: (req: Request) => string
  message?: string
  maxEntries?: number
}) {
  const { windowMs, max, keyFn, message = 'Muitas requisições. Tente novamente em instantes.', maxEntries = 10_000 } = options
  const store = new Map<string, Bucket>()

  const timer = setInterval(() => {
    const now = Date.now()
    for (const [k, b] of store) {
      if (b.resetAt <= now) store.delete(k)
    }
  }, Math.max(windowMs, 60_000))
  timer.unref()

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now()
    const key = keyFn ? keyFn(req) : (req.ip || 'unknown')
    let bucket = store.get(key)
    if (!bucket || bucket.resetAt <= now) {
      if (store.size >= maxEntries) {
        const firstKey = store.keys().next().value
        if (firstKey !== undefined) store.delete(firstKey)
      }
      bucket = { count: 0, resetAt: now + windowMs }
      store.set(key, bucket)
    }
    bucket.count += 1
    const remaining = Math.max(0, max - bucket.count)
    res.setHeader('X-RateLimit-Limit', String(max))
    res.setHeader('X-RateLimit-Remaining', String(remaining))
    if (bucket.count > max) {
      const retrySec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
      res.setHeader('Retry-After', String(retrySec))
      return res.status(429).json({ message })
    }
    next()
  }
}
