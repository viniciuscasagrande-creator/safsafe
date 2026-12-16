// Leitura de extrato bancário: OFX (1.x SGML e 2.x XML) e CSV exportado pelos bancos.
// Devolve linhas com valor em centavos e sinal (+ crédito, - débito).
import { createHash } from 'node:crypto'

export type ParsedLine = { fitId: string; postedAt: Date; amountCents: number; description: string }
export type ParseResult = { lines: ParsedLine[]; errors: string[] }

const MAX_INT4 = 2_147_483_647

/** Converte decimal normalizado ("1234.56") em centavos exatos sem erro de ponto flutuante IEEE-754. */
function decimalToCents(unsigned: string): number {
  const m = unsigned.match(/^(\d+)(?:\.(\d+))?$/)
  if (!m) return NaN
  const intPart = Number(m[1])
  const fracRaw = m[2] || ''
  const fracTwo = fracRaw.slice(0, 2).padEnd(2, '0')
  const roundUp = fracRaw.length > 2 && Number(fracRaw[2]) >= 5 ? 1 : 0
  const cents = intPart * 100 + Number(fracTwo) + roundUp
  if (!Number.isSafeInteger(cents) || cents > MAX_INT4) return NaN
  return cents
}

/** "1.234,56", "-1234.56", "R$ 1.234,56", "(50,00)" → centavos. NaN se inválido ou acima de INT4. */
export function parseAmount(raw: string): number {
  let s = raw.trim().replace(/R\$\s*/i, '').replace(/\s/g, '')
  let neg = false
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1) }
  if (s.endsWith('-')) { neg = true; s = s.slice(0, -1) }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1) } else if (s.startsWith('+')) s = s.slice(1)
  if (/^\d{1,3}(\.\d{3})*(,\d+)?$/.test(s) || /^\d+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(s)) s = s.replace(/,/g, '')
  const cents = decimalToCents(s)
  if (Number.isNaN(cents)) return NaN
  return neg ? -cents : cents
}

/** "10/12/2026", "2026-12-10", "20261210..." → meio-dia UTC (o dia não muda com o fuso). */
export function parseDay(raw: string): Date | null {
  const s = raw.trim()
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  if (m) return mk(+m[3], +m[2], +m[1])
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return mk(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{4})(\d{2})(\d{2})/)
  if (m) return mk(+m[1], +m[2], +m[3])
  return null
}

function mk(y: number, mo: number, d: number) {
  const dt = new Date(Date.UTC(y, mo - 1, d, 12))
  return dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d && y > 1990 && y < 2100 ? dt : null
}

const clean = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim().slice(0, 300)

export function parseOfx(text: string): ParseResult {
  const lines: ParsedLine[] = []
  const errors: string[] = []
  const blocks = text.split(/<STMTTRN>/i).slice(1).map(b => b.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0])
  const tag = (block: string, name: string) => block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i'))?.[1]?.trim() ?? ''
  blocks.forEach((b, i) => {
    const postedAt = parseDay(tag(b, 'DTPOSTED'))
    const rawAmt = tag(b, 'TRNAMT').replace(',', '.')
    const amountCents = parseAmount(rawAmt)
    if (!postedAt || Number.isNaN(amountCents) || amountCents === 0) {
      errors.push(`Transação ${i + 1}: data ou valor inválido.`)
      return
    }
    const description = clean([tag(b, 'NAME'), tag(b, 'MEMO')].filter(Boolean).filter((v, j, a) => a.indexOf(v) === j).join(' · ')) || 'Sem descrição'
    const fit = (tag(b, 'FITID') || tag(b, 'CHECKNUM')).slice(0, 100)
    lines.push({ fitId: fit ? `ofx:${fit}` : '', postedAt, amountCents, description })
  })
  if (!blocks.length) errors.push('Nenhuma transação <STMTTRN> encontrada no arquivo OFX.')
  return { lines: withIds(lines), errors }
}

function splitCsv(line: string, sep: string) {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      if (q && line[i + 1] === '"') { cur += '"'; i++ } else q = !q
    } else if (c === sep && !q) {
      out.push(cur); cur = ''
    } else {
      cur += c
    }
  }
  out.push(cur)
  return out.map(s => s.trim())
}

export function parseCsv(text: string): ParseResult {
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim())
  const errors: string[] = []
  const lines: ParsedLine[] = []
  if (rows.length < 2) return { lines, errors: ['O CSV precisa de uma linha de cabeçalho e ao menos uma transação.'] }
  const sep = [';', '\t', ','].sort((a, b) => splitCsv(rows[0], b).length - splitCsv(rows[0], a).length)[0]
  const head = splitCsv(rows[0], sep).map(h => h.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())
  const col = (re: RegExp) => head.findIndex(h => re.test(h))
  const iDate = col(/^data|date|dt/)
  const iDesc = col(/descri|historico|memo|lancamento|detalhe/)
  const iAmt = col(/^valor|amount|quantia|montante/)
  const iCred = col(/credito|entrada/)
  const iDeb = col(/debito|saida/)
  if (iDate < 0 || (iAmt < 0 && iCred < 0 && iDeb < 0)) {
    return { lines, errors: ['Cabeçalho não reconhecido: o CSV precisa das colunas Data e Valor (ou Crédito/Débito).'] }
  }
  rows.slice(1).forEach((r, i) => {
    const c = splitCsv(r, sep)
    const postedAt = parseDay(c[iDate] ?? '')
    const desc = clean(iDesc >= 0 ? c[iDesc] ?? '' : '')
    let amountCents = NaN
    if (iAmt >= 0 && c[iAmt]) {
      amountCents = parseAmount(c[iAmt])
    } else {
      const cr = iCred >= 0 && c[iCred] ? parseAmount(c[iCred]) : 0
      const db = iDeb >= 0 && c[iDeb] ? parseAmount(c[iDeb]) : 0
      if (!Number.isNaN(cr) && !Number.isNaN(db)) {
        const diff = Math.abs(cr) - Math.abs(db)
        amountCents = Math.abs(diff) <= MAX_INT4 ? diff : NaN
      }
    }
    if (!postedAt || Number.isNaN(amountCents) || amountCents === 0) {
      if (/^\s*saldo\b/i.test(desc)) return
      errors.push(`Linha ${i + 2}: data ou valor inválido.`)
      return
    }
    lines.push({ fitId: '', postedAt, amountCents, description: desc || 'Sem descrição' })
  })
  return { lines: withIds(lines), errors }
}

/** Garante fitId único (mesmo quando o OFX repete FITID no mesmo arquivo) usando SHA-256. */
function withIds(lines: ParsedLine[]) {
  const seen = new Map<string, number>()
  const seenFit = new Map<string, number>()
  return lines.map(l => {
    if (l.fitId) {
      const count = (seenFit.get(l.fitId) ?? 0) + 1
      seenFit.set(l.fitId, count)
      return count === 1 ? l : { ...l, fitId: `${l.fitId}#${count}`.slice(0, 120) }
    }
    const base = `${l.postedAt.toISOString().slice(0, 10)}|${l.amountCents}|${l.description.toLowerCase()}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return { ...l, fitId: `h:${createHash('sha256').update(`${base}|${n}`).digest('hex').slice(0, 28)}` }
  })
}

export function parseStatement(content: string, filename = ''): ParseResult & { format: 'ofx' | 'csv' } {
  const ofx = /\.ofx$/i.test(filename) || /<OFX>|<STMTTRN>/i.test(content)
  return ofx ? { ...parseOfx(content), format: 'ofx' } : { ...parseCsv(content), format: 'csv' }
}
