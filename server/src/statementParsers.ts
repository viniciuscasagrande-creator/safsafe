// Leitura de extrato bancário: OFX (1.x SGML e 2.x XML) e CSV exportado pelos bancos.
// Devolve linhas com valor em centavos e sinal (+ crédito, - débito).
import { createHash } from 'node:crypto'

export type ParsedLine = { fitId: string; postedAt: Date; amountCents: number; description: string }
export type ParseResult = { lines: ParsedLine[]; errors: string[] }

/** "1.234,56", "-1234.56", "R$ 1.234,56", "(50,00)" → centavos. NaN se inválido. */
export function parseAmount(raw: string): number {
  let s = raw.trim().replace(/R\$\s*/i, '').replace(/\s/g, '')
  let neg = false
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1) }
  if (s.endsWith('-')) { neg = true; s = s.slice(0, -1) }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1) } else if (s.startsWith('+')) s = s.slice(1)
  if (/^\d{1,3}(\.\d{3})*(,\d+)?$/.test(s) || /^\d+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(s)) s = s.replace(/,/g, '')
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN
  const cents = Math.round(Number(s) * 100)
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

const clean = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()

export function parseOfx(text: string): ParseResult {
  const lines: ParsedLine[] = [], errors: string[] = []
  const blocks = text.split(/<STMTTRN>/i).slice(1).map(b => b.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0])
  const tag = (block: string, name: string) => block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i'))?.[1]?.trim() ?? ''
  blocks.forEach((b, i) => {
    const postedAt = parseDay(tag(b, 'DTPOSTED')), rawAmt = tag(b, 'TRNAMT').replace(',', '.'), amountCents = /^[+-]?\d+(\.\d+)?$/.test(rawAmt) ? Math.round(Number(rawAmt) * 100) : NaN
    if (!postedAt || Number.isNaN(amountCents)) { errors.push(`Transação ${i + 1}: data ou valor inválido.`); return }
    const description = clean([tag(b, 'NAME'), tag(b, 'MEMO')].filter(Boolean).filter((v, j, a) => a.indexOf(v) === j).join(' · ')) || 'Sem descrição'
    const fit = tag(b, 'FITID') || tag(b, 'CHECKNUM')
    lines.push({ fitId: fit ? `ofx:${fit}` : '', postedAt, amountCents, description })
  })
  if (!blocks.length) errors.push('Nenhuma transação <STMTTRN> encontrada no arquivo OFX.')
  return { lines: withIds(lines), errors }
}

function splitCsv(line: string, sep: string) {
  const out: string[] = []; let cur = '', q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++ } else q = !q }
    else if (c === sep && !q) { out.push(cur); cur = '' }
    else cur += c
  }
  out.push(cur)
  return out.map(s => s.trim())
}

export function parseCsv(text: string): ParseResult {
  const rows = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim())
  const errors: string[] = [], lines: ParsedLine[] = []
  if (rows.length < 2) return { lines, errors: ['O CSV precisa de uma linha de cabeçalho e ao menos uma transação.'] }
  const sep = [';', '\t', ','].sort((a, b) => rows[0].split(b).length - rows[0].split(a).length)[0]
  const head = splitCsv(rows[0], sep).map(h => h.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase())
  const col = (re: RegExp) => head.findIndex(h => re.test(h))
  const iDate = col(/^data|date|dt/), iDesc = col(/descri|historico|memo|lancamento|detalhe/)
  const iAmt = col(/^valor|amount|quantia|montante/), iCred = col(/credito|entrada/), iDeb = col(/debito|saida/)
  if (iDate < 0 || (iAmt < 0 && iCred < 0 && iDeb < 0)) return { lines, errors: ['Cabeçalho não reconhecido: o CSV precisa das colunas Data e Valor (ou Crédito/Débito).'] }
  rows.slice(1).forEach((r, i) => {
    const c = splitCsv(r, sep)
    const postedAt = parseDay(c[iDate] ?? '')
    let amountCents = NaN
    if (iAmt >= 0 && c[iAmt]) amountCents = parseAmount(c[iAmt])
    else {
      const cr = iCred >= 0 && c[iCred] ? parseAmount(c[iCred]) : 0, db = iDeb >= 0 && c[iDeb] ? parseAmount(c[iDeb]) : 0
      amountCents = Math.abs(cr || 0) - Math.abs(db || 0)
    }
    if (!postedAt || Number.isNaN(amountCents) || amountCents === 0) { if (/saldo/i.test(r)) return; errors.push(`Linha ${i + 2}: data ou valor inválido.`); return }
    lines.push({ fitId: '', postedAt, amountCents, description: clean(iDesc >= 0 ? c[iDesc] ?? '' : '') || 'Sem descrição' })
  })
  return { lines: withIds(lines), errors }
}

/** Sem FITID: id estável por data+valor+descrição (+ ordem entre iguais), para reimportar sem duplicar. */
function withIds(lines: ParsedLine[]) {
  const seen = new Map<string, number>()
  return lines.map(l => {
    if (l.fitId) return l
    const base = `${l.postedAt.toISOString().slice(0, 10)}|${l.amountCents}|${l.description.toLowerCase()}`
    const n = (seen.get(base) ?? 0) + 1; seen.set(base, n)
    return { ...l, fitId: `h:${createHash('sha1').update(`${base}|${n}`).digest('hex').slice(0, 24)}` }
  })
}

export function parseStatement(content: string, filename = ''): ParseResult & { format: 'ofx' | 'csv' } {
  const ofx = /\.ofx$/i.test(filename) || /<OFX>|<STMTTRN>/i.test(content)
  return ofx ? { ...parseOfx(content), format: 'ofx' } : { ...parseCsv(content), format: 'csv' }
}
