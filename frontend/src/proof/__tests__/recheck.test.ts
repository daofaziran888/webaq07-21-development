// @ts-nocheck
import { beforeEach, describe, expect, it, vi } from 'vitest'

// ---- 内存版 localStorage，隔离浏览器持久化 ----
const memory = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => (memory.has(key) ? memory.get(key)! : null),
  setItem: (key: string, value: string) => void memory.set(key, String(value)),
  removeItem: (key: string) => void memory.delete(key),
  clear: () => memory.clear(),
})

import {
  PROOF_TAGS,
  currentQualification,
  decideReviewKind,
  isDeliveryEligible,
  matchesKeyword,
  sanitizeProofHTML,
  searchReturnedProofs,
  snippetAround,
  stripMarkup,
  trialCollect,
} from '@/proof/recheck'
import { seedProofs, listProofs, markProof } from '@/proof/records'
import { PROOF_SEED } from '@/proof/seed-proofs'
import {
  collectByReviewNo,
  listReceipts,
  listReviews,
  listTasks,
  resetRecheck,
  resolveTask,
  submitReview,
} from '@/proof/recheck-store'
import { buildPrintDocument, printableProofs } from '@/proof/printing'

function seedAndReturned() {
  memory.clear()
  resetRecheck()
  const proofs = seedProofs(PROOF_SEED)
  return proofs
}

function proofOf(paper: string, number: string, audience = '考生') {
  return listProofs().find((p) => p.paper === paper && p.number === number && p.audience === audience)!
}

beforeEach(() => {
  memory.clear()
  resetRecheck()
})

describe('退回词句检索', () => {
  it('只检索退回状态校样，准印与待校不出现', () => {
    seedAndReturned()
    const hits = searchReturnedProofs(listProofs(), '青藤')
    const papers = hits.map((h) => h.number)
    expect(papers).toContain('12')
    expect(papers).not.toContain('23')
  })

  it('命中试题强调处时保留同一题的题文入口，命中来源为题文', () => {
    seedAndReturned()
    const hits = searchReturnedProofs(listProofs(), '两个主要环节')
    expect(hits).toHaveLength(1)
    expect(hits[0].hitField).toBe('题文')
    expect(hits[0].snippet).toContain('两个主要环节')
    // 结果携带题文供接办人从同一条记录重新核对
    expect(hits[0].body).toContain('青藤中学读书节')
  })

  it('内部备注可单独命中，但结果不回传备注文字', () => {
    seedAndReturned()
    const hits = searchReturnedProofs(listProofs(), '青藤备注九七')
    expect(hits).toHaveLength(1)
    expect(hits[0].hitField).toBe('内部备注')
    expect(JSON.stringify(hits)).not.toContain('青藤备注九七')
    expect(JSON.stringify(hits)).not.toContain('教务处要求退回核对')
  })

  it('空词不检索，大小写不敏感', () => {
    seedAndReturned()
    expect(searchReturnedProofs(listProofs(), '   ')).toEqual([])
    expect(matchesKeyword('ABC 文本', 'abc')).toBe(true)
    expect(snippetAround('开头这是命中词结尾', '命中词', 2)).toContain('…')
  })
})

describe('考生校样净化：装饰属性与备注隔离', () => {
  it('sanitizeProofHTML 保留结构标签、剥除全部装饰属性与未知标签', () => {
    const source =
      '<p class="stem" style="color:red" data-x="1">题干<em data-mark="a" class="hi">强调</em><span>裸文本</span><script>alert(1)</script></p><br style="clear:both"/>'
    const clean = sanitizeProofHTML(source)
    expect(clean).not.toContain('class=')
    expect(clean).not.toContain('style=')
    expect(clean).not.toContain('data-')
    expect(clean).not.toContain('<span')
    expect(clean).not.toContain('<script')
    expect(clean).toContain('<em>强调</em>')
    expect(clean).toContain('裸文本')
    expect(clean).toContain('<br>')
    expect([...PROOF_TAGS]).toEqual(expect.arrayContaining(['P', 'EM', 'STRONG', 'OL', 'UL', 'LI', 'BR']))
  })

  it('stripMarkup 去标签后纯文本可用于检索', () => {
    expect(stripMarkup('<p class="x">青藤<em>读书节</em>&amp;展评</p>')).toBe('青藤读书节&展评')
  })

  it('实际下载的考生校样不含备注词句与装饰属性，且不含内部用途校样', () => {
    seedAndReturned()
    // 先让 12 题重新准印，才能进入考生校样
    const proof = proofOf('QT-2026-C1', '12')
    submitReview({
      proofId: proof.id,
      requested: '首份准印',
      newBody: '<p class="stem" style="color:#000">阅读<em data-mark="1">青藤中学读书节</em>材料。</p>',
      reviewer: '甲校对',
    })
    const latest = listProofs()
    const downloadable = printableProofs(latest, 'QT-2026-C1')
    // 23 题的内部用途校样被排除；考生版准印校样每条只出现一次
    expect(downloadable.every((p) => p.audience === '考生')).toBe(true)
    expect(downloadable.filter((p) => p.number === '23')).toHaveLength(1)
    expect(downloadable.map((p) => p.number)).toContain('12')
    const html = buildPrintDocument(latest, 'QT-2026-C1')
    expect(html).not.toContain('青藤备注九七')
    expect(html).not.toContain('备注')
    expect(html).not.toContain('内部校对版')
    expect(html).not.toContain('class=')
    expect(html).not.toContain('style=')
    expect(html).not.toContain('data-mark')
    expect(html).toContain('<em>青藤中学读书节</em>')
  })
})

describe('两位校对员同词句查询：首份准印后旧入口不能再发第二份', () => {
  it('第二份按补证接收：原复核号指向首份，印务可凭原来件领取且回执可查补证', () => {
    seedAndReturned()
    const proof = proofOf('QT-2026-C1', '12')
    const first = submitReview({
      proofId: proof.id,
      requested: '首份准印',
      newBody: '<p>甲版措辞：概括<strong>两个主要环节</strong>。</p>',
      reviewer: '甲校对',
    })
    expect(first.review.kind).toBe('首份准印')
    expect(proofOf('QT-2026-C1', '12').status).toBe('准印')

    // 乙从旧搜索结果再提交一份不同措辞，选补证
    const second = submitReview({
      proofId: proof.id,
      requested: '补证',
      newBody: '<p>乙版措辞：概括两项活动环节。</p>',
      reviewer: '乙校对',
    })
    expect(second.review.kind).toBe('补证')
    expect(second.task).toBeNull()
    // 第二份没有覆盖首稿题文
    expect(proofOf('QT-2026-C1', '12').body).toContain('两个主要环节')
    // 没有产生第二份准印件：准印资格仍只在首份
    const reviews = listReviews()
    expect(reviews.filter((r) => r.kind === '首份准印')).toHaveLength(1)

    // 印务持原复核号（首份号）办理一次
    const trial = collectByReviewNo(first.review.reviewNo)
    expect(trial.ok).toBe(true)
    expect(trial.eligible).toBe(true)
    expect(trial.eligibleReviewNo).toBe(first.review.reviewNo)
    expect(trial.supplementNos).toEqual([second.review.reviewNo])
    expect(trial.receipt.adoptedReviewNo).toBe(first.review.reviewNo)
    expect(trial.receipt.supplementReviewNos).toContain(second.review.reviewNo)
    // 回执里能查到第二份已作为补证接下
    expect(listReceipts()[0].supplementReviewNos).toEqual([second.review.reviewNo])

    // 持补证号不能领第二份
    const bySupplement = collectByReviewNo(second.review.reviewNo)
    expect(bySupplement.ok).toBe(false)
    // 原复核号不能重复领取
    const again = collectByReviewNo(first.review.reviewNo)
    expect(again.message).toContain('已领取过')
  })

  it('第二份按分歧复核接收：暂停领取并开出待复核事项，办妥前不能领稿', () => {
    seedAndReturned()
    const proof = proofOf('QT-2026-C1', '12')
    const first = submitReview({
      proofId: proof.id,
      requested: '首份准印',
      newBody: '<p>甲版措辞：概括两个主要环节。</p>',
      reviewer: '甲校对',
    })
    const second = submitReview({
      proofId: proof.id,
      requested: '分歧复核',
      newBody: '<p>乙版措辞：概括两项活动环节。</p>',
      reviewer: '乙校对',
    })
    expect(second.review.kind).toBe('分歧复核')
    expect(second.task).not.toBeNull()
    expect(second.task.status).toBe('待复核')
    expect(second.task.originalReviewNo).toBe(first.review.reviewNo)
    // 首稿未被默默替换
    expect(proofOf('QT-2026-C1', '12').body).toContain('两个主要环节')

    // 持原复核号试领被拒，并指出待办单号
    const blocked = collectByReviewNo(first.review.reviewNo)
    expect(blocked.ok).toBe(false)
    expect(blocked.eligible).toBe(false)
    expect(blocked.taskNo).toBe(second.task.taskNo)
    expect(blocked.message).toContain('暂停领取')

    // 下一班按原复核号补办确认（维持首份准印）
    const resolved = resolveTask(second.task.taskNo, '确认准印')
    expect(resolved.task.status).toBe('已确认准印')
    const after = collectByReviewNo(first.review.reviewNo)
    expect(after.ok).toBe(true)
    expect(after.eligibleReviewNo).toBe(first.review.reviewNo)
  })

  it('撤回首份准印后题面退回待重校，撤回前已领取的记录不受影响', () => {
    seedAndReturned()
    const proof = proofOf('QT-2026-C1', '12')
    const first = submitReview({
      proofId: proof.id,
      requested: '首份准印',
      newBody: '<p>甲版措辞</p>',
      reviewer: '甲校对',
    })
    const second = submitReview({
      proofId: proof.id,
      requested: '分歧复核',
      newBody: '<p>乙版措辞</p>',
      reviewer: '乙校对',
    })
    resolveTask(second.task!.taskNo, '撤回首份')
    expect(proofOf('QT-2026-C1', '12').status).toBe('退回')
    const withdrawn = listReviews().find((r) => r.reviewNo === first.review.reviewNo)!
    expect(withdrawn.withdrawn).toBe(true)
    expect(collectByReviewNo(first.review.reviewNo).ok).toBe(false)
  })
})

describe('旧搜索结果回查办理资格', () => {
  it('已准印题从旧结果打开时获知最新资格，不能再发准印', () => {
    seedAndReturned()
    const proof = proofOf('QW-2026-M2', '5')
    const first = submitReview({
      proofId: proof.id,
      requested: '首份准印',
      newBody: '<p>重校后的数学题</p>',
      reviewer: '甲校对',
    })
    const qualification = currentQualification(`QW-2026-M2#5`, listReviews(), listTasks())
    expect(qualification.canReapprove).toBe(false)
    expect(qualification.label).toBe('已准印')
    expect(qualification.reviewNos).toContain(first.review.reviewNo)

    // 再次提交时 decideReviewKind 不会给出第二份首份准印
    const decision = decideReviewKind({
      reviews: listReviews(),
      tasks: listTasks(),
      key: 'QW-2026-M2#5',
      requested: '首份准印',
    })
    expect(decision.kind).not.toBe('首份准印')
  })

  it('待重校题仍可接办准印', () => {
    seedAndReturned()
    const qualification = currentQualification('QT-2026-C1#18', listReviews(), listTasks())
    expect(qualification.canReapprove).toBe(true)
    expect(qualification.label).toBe('待重校')
  })

  it('isDeliveryEligible：分歧暂停时首份暂失资格，补证资格跟随首份', () => {
    seedAndReturned()
    const proof = proofOf('QT-2026-C1', '18')
    const first = submitReview({ proofId: proof.id, requested: '首份准印', newBody: '<p>首稿</p>', reviewer: '甲' })
    const supplement = submitReview({ proofId: proof.id, requested: '补证', newBody: '<p>补证稿</p>', reviewer: '乙' })
    expect(isDeliveryEligible(first.review, listReviews(), listTasks())).toBe(true)
    expect(isDeliveryEligible(supplement.review, listReviews(), listTasks())).toBe(true)
    const dispute = submitReview({ proofId: proof.id, requested: '分歧复核', newBody: '<p>分歧稿</p>', reviewer: '丙' })
    expect(isDeliveryEligible(first.review, listReviews(), listTasks())).toBe(false)
    expect(isDeliveryEligible(dispute.review, listReviews(), listTasks())).toBe(false)
    expect(trialCollect({ reviewNo: first.review.reviewNo, reviews: listReviews(), tasks: listTasks() }).ok).toBe(false)
  })
})

describe('内部备注不能充当获准新文', () => {
  it('提交空题文被拒，即使备注命中也无法准印', () => {
    seedAndReturned()
    const proof = proofOf('QT-2026-C1', '12')
    expect(() =>
      submitReview({ proofId: proof.id, requested: '首份准印', newBody: '   ', reviewer: '甲' }),
    ).toThrow('复核题文不能为空')
    // 装饰标签被剥光后没有文本同样拒绝
    expect(() =>
      submitReview({ proofId: proof.id, requested: '首份准印', newBody: '<span style="x:1"></span>', reviewer: '甲' }),
    ).toThrow('复核题文不能为空')
    expect(proofOf('QT-2026-C1', '12').status).toBe('退回')
  })

  it('查无复核号与空号的试领提示', () => {
    seedAndReturned()
    expect(trialCollect({ reviewNo: 'RC-NOPE-01', reviews: [], tasks: [] }).ok).toBe(false)
    expect(collectByReviewNo('').message).toContain('请输入原复核号')
  })

  it('持补证号不能直接领稿，必须回到原复核号；暂停中重复分歧不重复开单', () => {
    seedAndReturned()
    const proof = proofOf('QT-2026-C1', '12')
    const first = submitReview({ proofId: proof.id, requested: '首份准印', newBody: '<p>首稿</p>', reviewer: '甲' })
    const supplement = submitReview({ proofId: proof.id, requested: '补证', newBody: '<p>补证稿</p>', reviewer: '乙' })
    // 补证号下没有首份准印 → 拒绝，防止第二份说法另开发稿通道
    const bySupplement = collectByReviewNo(supplement.review.reviewNo)
    expect(bySupplement.ok).toBe(false)
    expect(bySupplement.message).toContain('没有首份准印')
    // 原号仍可领
    expect(collectByReviewNo(first.review.reviewNo).ok).toBe(true)

    // 新一轮：暂停期间再提分歧，不重复开 open 事项
    const proof2 = proofOf('QT-2026-C1', '18')
    submitReview({ proofId: proof2.id, requested: '首份准印', newBody: '<p>首稿18</p>', reviewer: '甲' })
    const disputeA = submitReview({ proofId: proof2.id, requested: '分歧复核', newBody: '<p>分歧A</p>', reviewer: '乙' })
    const disputeB = submitReview({ proofId: proof2.id, requested: '分歧复核', newBody: '<p>分歧B</p>', reviewer: '丙' })
    expect(disputeA.task).not.toBeNull()
    expect(disputeB.task).toBeNull()
    expect(listTasks().filter((t) => t.status === '待复核' && t.reviewKey === 'QT-2026-C1#18')).toHaveLength(1)
  })

  it('退回状态被手动改动后检索范围同步变化', () => {
    seedAndReturned()
    const proof = proofOf('QT-2026-C1', '18')
    markProof(proof.id, '准印')
    expect(searchReturnedProofs(listProofs(), '栖梧中学社团')).toHaveLength(0)
  })
})
