import './env.js'
import { assertProductionSecrets, isProd } from './env.js'
import { errorHandler } from './asyncErrors.js'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { prisma } from './prisma.js'
import { createRateLimiter } from './rateLimit.js'
import { authRouter } from './routes/auth.js'
import { producersRouter } from './routes/producers.js'
import { usersRouter } from './routes/users.js'
import { eventsRouter } from './routes/events.js'
import { auditRouter } from './routes/audit.js'
import { lotsRouter } from './routes/lots.js'
import { ordersRouter } from './routes/orders.js'
import { participantsRouter } from './routes/participants.js'
import { checkinsRouter } from './routes/checkins.js'
import { posRouter } from './routes/pos.js'
import { financeOperationsRouter } from './routes/financeOperations.js'
import { bankAccountsRouter, expensesRouter } from './routes/financeRecords.js'
import { reconciliationRouter } from './routes/reconciliation.js'
import { operationsRouter } from './routes/operations.js'
import { ticketsRouter } from './routes/tickets.js'
import { marketingRouter } from './routes/marketing.js'
import { automationRouter } from './routes/automation.js'
import { supportRouter } from './routes/support.js'
import { communicationRouter } from './routes/communication.js'
import { trackingPublicRouter } from './routes/trackingPublic.js'
import { growthRouter } from './routes/growth.js'
import { permissionsRouter } from './routes/permissions.js'
import { securityRouter } from './routes/security.js'

assertProductionSecrets()

const app = express()
app.use(helmet())

const trustProxyEnv = process.env.TRUST_PROXY
if (trustProxyEnv !== undefined) {
  app.set('trust proxy', trustProxyEnv === 'true' ? true : trustProxyEnv === 'false' ? false : Number(trustProxyEnv) || 1)
} else if (isProd()) {
  app.set('trust proxy', 1)
}

const allowedOrigins = Array.from(new Set(
  [process.env.FRONTEND_URL, process.env.PUBLIC_APP_URL]
    .filter(Boolean)
    .join(',')
    .split(',')
    .map(v => v.trim().replace(/\/+$/, ''))
    .filter(Boolean),
))

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true)
    const normalized = origin.replace(/\/+$/, '')
    if (allowedOrigins.includes(normalized)) return cb(null, true)
    if (!isProd() && (allowedOrigins.length === 0 || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized))) {
      return cb(null, true)
    }
    return cb(null, false)
  },
  credentials: false,
}))
app.use(express.json({ limit: '1mb' }))

const trackingLimiter = createRateLimiter({
  windowMs: 60_000,
  max: Number(process.env.TRACKING_RATE_LIMIT_MAX || 60),
  message: 'Muitas requisições de rastreamento. Aguarde um instante.',
})

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`
    res.json({ ok: true, service: 'DiskIngressos API', version: '16.8.1' })
  } catch {
    res.status(503).json({ ok: false, service: 'DiskIngressos API', version: '16.8.1' })
  }
})

app.use('/api/tracking', trackingLimiter, trackingPublicRouter)
app.use('/api/auth', authRouter)
app.use('/api/producers', producersRouter)
app.use('/api/users', usersRouter)
app.use('/api/events', eventsRouter)
app.use('/api/lots', lotsRouter)
app.use('/api/orders', ordersRouter)
app.use('/api/tickets', ticketsRouter)
app.use('/api/participants', participantsRouter)
app.use('/api/checkins', checkinsRouter)
app.use('/api/pos', posRouter)
app.use('/api/finance/expenses', expensesRouter)
app.use('/api/finance/bank-accounts', bankAccountsRouter)
app.use('/api/finance/reconciliation', reconciliationRouter)
app.use('/api/finance', financeOperationsRouter)
app.use('/api/operations', operationsRouter)
app.use('/api/marketing', marketingRouter)
app.use('/api/automation', automationRouter)
app.use('/api/growth', growthRouter)
app.use('/api/support', supportRouter)
app.use('/api/communication', communicationRouter)
app.use('/api/audit', auditRouter)
app.use('/api/permissions', permissionsRouter)
app.use('/api/security', securityRouter)
app.use((_req, res) => res.status(404).json({ message: 'Rota não encontrada.' }))
app.use(errorHandler)

const port = Number(process.env.PORT || process.env.API_PORT || 3333)
const server = app.listen(port, () => console.log(`DiskIngressos API v16.8.1: http://localhost:${port}/api`))

function shutdown(signal: string) {
  console.log(`[api] ${signal} recebido, encerrando...`)
  server.close(async () => {
    await prisma.$disconnect().catch(() => {})
    process.exit(0)
  })
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
