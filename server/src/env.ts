import fs from 'node:fs'
import path from 'node:path'

let loaded = false

/**
 * Carrega variáveis de `.env` local quando ainda não definidas no ambiente.
 * Nunca sobrescreve variáveis já injetadas pelo sistema/container.
 */
export function loadLocalEnv() {
  if (loaded) return
  loaded = true
  const envPath = path.resolve(process.cwd(), '.env')
  if (!fs.existsSync(envPath)) return
  const content = fs.readFileSync(envPath, 'utf8')
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    if (!key || process.env[key] !== undefined) continue
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    process.env[key] = val
  }
}

export function isProd() {
  return process.env.NODE_ENV === 'production'
}

export function assertProductionSecrets() {
  if (!isProd()) return
  const jwt = (process.env.JWT_SECRET || '').trim()
  if (jwt.length < 32 || jwt === 'dev-secret-change-me' || jwt.includes('troque-por')) {
    throw new Error('JWT_SECRET obrigatório em produção com no mínimo 32 caracteres aleatórios.')
  }
  const tracking = (process.env.TRACKING_TOKEN_SECRET || '').trim()
  if (tracking.length < 32 || tracking === 'dev-only-change-me' || tracking === jwt) {
    throw new Error('TRACKING_TOKEN_SECRET obrigatório em produção (mínimo 32 caracteres e distinto do JWT_SECRET).')
  }
  const origins = [process.env.FRONTEND_URL, process.env.PUBLIC_APP_URL]
    .filter(Boolean)
    .join(',')
    .split(',')
    .map(v => v.trim())
    .filter(Boolean)
  if (origins.length === 0) {
    throw new Error('FRONTEND_URL (ou PUBLIC_APP_URL) obrigatório em produção para restringir CORS.')
  }
}

loadLocalEnv()
