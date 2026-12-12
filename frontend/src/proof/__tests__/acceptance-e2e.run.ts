// 端到端验收脚本：用 vite-node 手动执行（非 vitest 用例，文件名不匹配 *.test.ts）。
// 命令：npx vite-node src/proof/__tests__/acceptance-e2e.run.ts
// @ts-nocheck
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'

const memory = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => (memory.has(k) ? memory.get(k)! : null),
  setItem: (k: string, v: string) => void memory.set(k, String(v)),
  removeItem: (k: string) => void memory.delete(k),
  clear: () => memory.clear(),
}
if (!globalThis.crypto) {
  globalThis.crypto = { randomUUID: () => `id-${Math.random().toString(36).slice(2)}` } as Crypto
}

import { seedProofs, listProofs } from '@/proof/records'
import { PROOF_SEED } from '@/proof/seed-proofs'
import { searchReturnedProofs } from '@/proof/recheck'
import { submitReview, collectByReviewNo, listReviews } from '@/proof/recheck-store'
import { buildPrintDocument } from '@/proof/printing'

const check = (name: string, cond: boolean) => {
  if (!cond) {
    console.error(`✗ ${name}`)
    process.exitCode = 1
  } else {
    console.log(`✓ ${name}`)
  }
}

seedProofs(PROOF_SEED)

// 1. 只用内部备注里的词句搜索
const noteHits = searchReturnedProofs(listProofs(), '青藤备注九七')
check('备注专属词句命中 1 条退回题', noteHits.length === 1 && noteHits[0].hitField === '内部备注')
check('命中结果不携带备注文字', !JSON.stringify(noteHits).includes('青藤备注九七'))

// 2. 题文强调词句搜索
const bodyHits = searchReturnedProofs(listProofs(), '两个主要环节')
check('题文强调词句命中且可从同条结果核对题文', bodyHits.length === 1 && bodyHits[0].body.includes('青藤中学读书节'))

// 3. 甲首份准印 → 乙补证
const target = listProofs().find((p) => p.paper === 'QT-2026-C1' && p.number === '12')!
const first = submitReview({ proofId: target.id, requested: '首份准印', newBody: target.body, reviewer: '甲校对' })
const second = submitReview({
  proofId: target.id,
  requested: '补证',
  newBody: '<p class="x" style="color:red">乙版不同措辞<span>裸文本</span></p>',
  reviewer: '乙校对',
})
check('第二份落为补证而非第二份准印', second.review.kind === '补证')
check('首份题文未被覆盖', listProofs().find((p) => p.id === target.id)!.body.includes('两个主要环节'))

// 4. 印务持原复核号试领
const trial = collectByReviewNo(first.review.reviewNo)
check(
  '原复核号可领且采用首份、回执可查补证',
  trial.ok && trial.receipt!.adoptedReviewNo === first.review.reviewNo && trial.receipt!.supplementReviewNos.includes(second.review.reviewNo),
)
check('原号不能重复领取', collectByReviewNo(first.review.reviewNo).message.includes('已领取过'))

// 5. 实际下载考生校样并落盘检查
const html = buildPrintDocument(listProofs(), 'QT-2026-C1')
rmSync('/tmp/acceptance', { recursive: true, force: true })
mkdirSync('/tmp/acceptance', { recursive: true })
writeFileSync('/tmp/acceptance/proof-QT-2026-C1.html', html)
check('考生校样不含备注专属词句', !html.includes('青藤备注九七'))
check('考生校样不含任何装饰属性', !/class=|style=|data-/.test(html))
check('考生校样不含非白名单标签', !/<span|<script/.test(html))
check('考生校样保留强调标签', html.includes('<em>青藤中学读书节</em>'))
check('考生校样不含内部用途校样', !html.includes('内部校对版'))

console.log(`\n准印复核类型分布:`, listReviews().map((r) => `${r.reviewNo}=${r.kind}`).join(', '))
console.log('考生校样已写出: /tmp/acceptance/proof-QT-2026-C1.html')
