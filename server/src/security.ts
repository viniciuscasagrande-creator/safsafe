// Política global de segurança: senha, duração da sessão e bloqueio por tentativas.
// Lida do banco (linha única) com cache curto; a tela Administração > Segurança edita.
import { prisma } from './prisma.js'

export type Policy = {
  passwordMinLength: number
  passwordRequireMixed: boolean
  sessionHours: number
  lockoutEnabled: boolean
  lockoutAttempts: number
  lockoutMinutes: number
}

export const DEFAULT_POLICY: Policy = {
  passwordMinLength: 8, passwordRequireMixed: true, sessionHours: 8, lockoutEnabled: true, lockoutAttempts: 5, lockoutMinutes: 15,
}

export const MAX_PASSWORD_BYTES = 72

let cached: { policy: Policy; at: number } | null = null

export async function getPolicy(force = false): Promise<Policy> {
  if (!force && cached && Date.now() - cached.at < 30_000) return cached.policy
  const row = await prisma.securityPolicy.findUnique({ where: { id: 1 } })
  const policy: Policy = row ? {
    passwordMinLength: row.passwordMinLength, passwordRequireMixed: row.passwordRequireMixed, sessionHours: row.sessionHours,
    lockoutEnabled: row.lockoutEnabled, lockoutAttempts: row.lockoutAttempts, lockoutMinutes: row.lockoutMinutes,
  } : DEFAULT_POLICY
  cached = { policy, at: Date.now() }
  return policy
}

export async function savePolicy(p: Policy) {
  await prisma.securityPolicy.upsert({ where: { id: 1 }, create: { id: 1, ...p }, update: p })
  cached = { policy: p, at: Date.now() }
}

/** Mensagem de erro se a senha não atende à política; null se atende. */
export function checkPassword(pw: string, p: Policy): string | null {
  if (pw.length < p.passwordMinLength) return `A senha precisa de pelo menos ${p.passwordMinLength} caracteres.`
  if (Buffer.byteLength(pw, 'utf8') > MAX_PASSWORD_BYTES) return `A senha deve ter no máximo ${MAX_PASSWORD_BYTES} bytes.`
  if (p.passwordRequireMixed && !(/[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw))) {
    return 'A senha precisa ter letra maiúscula, minúscula, número e símbolo.'
  }
  return null
}

export function describePassword(p: Policy) {
  return `Mínimo de ${p.passwordMinLength} caracteres${p.passwordRequireMixed ? ', com maiúscula, minúscula, número e símbolo' : ''}.`
}
