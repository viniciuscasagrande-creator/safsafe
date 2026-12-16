import assert from 'node:assert/strict'
import { parseAmount, parseCsv, parseOfx } from '../../server/src/statementParsers.js'
import { escapeCsvCell, parseBrlToCents, safeHttpUrl } from '../../src/utils/format.js'

assert.equal(parseAmount('1,005'), 101)
assert.equal(parseAmount('1.005'), 100500)
assert.equal(parseAmount('1.234,56'), 123456)
assert.equal(parseAmount('-50,00'), -5000)

assert.equal(parseBrlToCents('150.50'), 15050)
assert.equal(parseBrlToCents('150,50'), 15050)
assert.equal(parseBrlToCents('1.234,56'), 123456)
assert.equal(parseBrlToCents('1,234.56'), 123456)
assert.equal(parseBrlToCents('1.200'), 120000)
assert.equal(Number.isNaN(parseBrlToCents('abc')), true)

assert.equal(escapeCsvCell('=SUM(A1)'), `"'=SUM(A1)"`)
assert.equal(escapeCsvCell('+1+1'), `"'+1+1"`)
assert.equal(escapeCsvCell('normal'), `"normal"`)

assert.equal(safeHttpUrl('javascript:alert(1)'), '#')
assert.equal(safeHttpUrl('data:text/html,hi'), '#')
assert.equal(safeHttpUrl('https://diskingressos.com.br/a'), 'https://diskingressos.com.br/a')

const ofx = parseOfx(
  '<OFX><STMTTRN><DTPOSTED>20260820<TRNAMT>100.00<FITID>SAME<NAME>A</STMTTRN>' +
  '<STMTTRN><DTPOSTED>20260820<TRNAMT>100.00<FITID>SAME<NAME>B</STMTTRN>' +
  '<STMTTRN><DTPOSTED>20260820<TRNAMT>0.00<FITID>ZERO<NAME>Z</STMTTRN></OFX>',
)
assert.equal(ofx.lines.length, 2)
assert.notEqual(ofx.lines[0].fitId, ofx.lines[1].fitId)
assert.equal(ofx.errors.length, 1)

const csv = parseCsv('Data;Descricao;Credito;Debito\n20/08/2026;Teste;abc;0')
assert.equal(csv.lines.length, 0)
assert.equal(csv.errors.length, 1)

console.log('✅ Todos os testes unitários de parsers e formatadores passaram!')
