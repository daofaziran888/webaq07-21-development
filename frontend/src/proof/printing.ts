import { sanitizeProofHTML } from './recheck'
import type { Proof } from './records'

export function printableProofs(proofs: Proof[], paper: string): Proof[] {
  return proofs.filter((proof) => proof.paper === paper && proof.audience === '考生' && proof.status === '准印')
}

function escapeText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * 独立考生校样文档（纯字符串拼装，可在 Node 下直接测试）：
 * - 只含该卷「考生」用途且已准印的题；
 * - 题文统一再过一遍 sanitizeProofHTML，装饰属性与非白名单标签不进文档；
 * - 内部备注完全不参与拼装。
 */
export function buildPrintDocument(proofs: Proof[], paper: string): string {
  const sections = printableProofs(proofs, paper).map((proof) => {
    const body = sanitizeProofHTML(proof.body)
    return `  <section>\n    <h2>第 ${escapeText(proof.number)} 题</h2>\n    <div>${body}</div>\n  </section>`
  })
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    `<head><meta charset="utf-8"><title>考生校样 ${escapeText(paper)}</title></head>`,
    '<body>',
    `<h1>考生校样 ${escapeText(paper)}</h1>`,
    ...sections,
    '</body>',
    '</html>',
    '',
  ].join('\n')
}

export function downloadPrintDocument(proofs: Proof[], paper: string): void {
  const url = URL.createObjectURL(new Blob([buildPrintDocument(proofs, paper)], { type: 'text/html;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `proof-${paper}.html`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
