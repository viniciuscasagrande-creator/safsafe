/**
 * Utilitários seguros de formatação/parsing monetário, datas locais, URLs e CSV.
 */

/**
 * Converte string monetária em centavos sem erro de 100× em entradas com ponto decimal ("150.50").
 * Aceita "150,50", "150.50", "1.234,56", "1,234.56", "R$ 150,50" e "150".
 * Retorna NaN se inválido.
 */
export function parseBrlToCents(raw: string): number {
  let s = String(raw || '').trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '')
  if (!s) return NaN
  const neg = s.startsWith('-')
  if (neg || s.startsWith('+')) s = s.slice(1)

  if (s.includes(',') && s.includes('.')) {
    // Último separador define o decimal
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.')
    } else {
      s = s.replace(/,/g, '')
    }
  } else if (s.includes(',')) {
    // Vírgula simples = decimal pt-BR ("150,50"), múltiplas vírgulas = milhar
    const parts = s.split(',')
    if (parts.length === 2 && parts[1].length <= 2) s = `${parts[0]}.${parts[1]}`
    else if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '')
    else s = s.replace(',', '.')
  } else if (s.includes('.')) {
    // Ponto seguido de 1 ou 2 dígitos (ex.: "150.50" ou "150.5") é decimal; "1.200" ou "1.200.000" é milhar
    const parts = s.split('.')
    if (parts.length === 2 && parts[1].length <= 2) {
      // mantém como decimal
    } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
      s = s.replace(/\./g, '')
    } else {
      return NaN
    }
  }

  const m = s.match(/^(\d+)(?:\.(\d+))?$/)
  if (!m) return NaN
  const intPart = Number(m[1])
  const fracRaw = m[2] || ''
  const fracTwo = fracRaw.slice(0, 2).padEnd(2, '0')
  const roundUp = fracRaw.length > 2 && Number(fracRaw[2]) >= 5 ? 1 : 0
  const cents = intPart * 100 + Number(fracTwo) + roundUp
  if (!Number.isSafeInteger(cents)) return NaN
  return neg ? -cents : cents
}

/** Data local no formato AAAA-MM-DD (evita virar o dia seguinte após 21h em UTC-3). */
export function localDateIso(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Soma/subtrai dias usando o calendário local. */
export function addLocalDays(days: number, base = new Date()): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days)
  return localDateIso(d)
}

/** Neutraliza fórmulas Excel/Calc (CSV Injection / DDE) e escapa aspas. */
export function escapeCsvCell(value: unknown): string {
  let text = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`
  }
  return `"${text.replace(/"/g, '""')}"`
}

/** Garante que URLs renderizadas em `<a href>` usam apenas http:// ou https://. */
export function safeHttpUrl(url: string | null | undefined): string {
  if (!url) return '#'
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : '#'
  } catch {
    return '#'
  }
}
