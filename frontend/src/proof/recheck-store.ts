/**
 * 退回重校流程的本地持久化与动作流转。
 * 全部写入集中在这里，UI 只调用动作、不自行改状态。
 */

import {
  buildReviewNo,
  currentQualification,
  decideReviewKind,
  isDeliveryEligible,
  proofKey,
  sanitizeProofHTML,
  trialCollect,
} from './recheck'
import { listProofs, markProof, updateProofBody } from './records'
import type { Proof } from './records'
import type { CollectReceipt, PendingTask, RecheckReview, ReviewKind, TrialResult } from './recheck-types'

const REVIEW_KEY = 'exam-proof-desk:recheck-reviews-v1'
const TASK_KEY = 'exam-proof-desk:recheck-tasks-v1'
const RECEIPT_KEY = 'exam-proof-desk:recheck-receipts-v1'

function read<T>(key: string): T[] {
  const value = localStorage.getItem(key)
  return value ? (JSON.parse(value) as T[]) : []
}

function write<T>(key: string, rows: T[]): void {
  localStorage.setItem(key, JSON.stringify(rows))
}

export function listReviews(): RecheckReview[] {
  return read<RecheckReview>(REVIEW_KEY)
}

export function listTasks(): PendingTask[] {
  return read<PendingTask>(TASK_KEY)
}

export function listReceipts(): CollectReceipt[] {
  return read<CollectReceipt>(RECEIPT_KEY)
}

export function resetRecheck(): void {
  localStorage.removeItem(REVIEW_KEY)
  localStorage.removeItem(TASK_KEY)
  localStorage.removeItem(RECEIPT_KEY)
}

export interface SubmitReviewInput {
  proofId: string
  requested: ReviewKind
  newBody: string
  reviewer: string
}

export interface SubmitReviewOutput {
  review: RecheckReview
  task: PendingTask | null
  message: string
}

/**
 * 提交一份重校复核。
 * 规则由 domain/recheck.ts 的纯函数决定，这里只负责落盘与题面状态流转：
 * - 首份准印：题面更新为净化后的新措辞并置「准印」，旧入口不能再发第二份；
 * - 补证：只追加复核记录，首稿不动；
 * - 分歧复核：追加记录并开出待复核事项，该题领取暂停。
 */
export function submitReview(input: SubmitReviewInput): SubmitReviewOutput {
  const proofs = listProofs()
  const proof = proofs.find((entry) => entry.id === input.proofId)
  if (!proof) throw new Error('找不到该份退回校样')
  const cleanBody = sanitizeProofHTML(input.newBody).trim()
  if (!cleanBody) throw new Error('复核题文不能为空，内部备注不能充当获准新文')
  if (!input.reviewer.trim()) throw new Error('请填写接办校对员')

  const reviews = listReviews()
  const tasks = listTasks()
  const key = proofKey(proof)
  const decision = decideReviewKind({ reviews, tasks, key, requested: input.requested })
  const sequence = reviews.filter((review) => review.reviewKey === key).length + 1
  const review: RecheckReview = {
    reviewNo: buildReviewNo(proof.paper, proof.number, sequence),
    reviewKey: key,
    paper: proof.paper,
    number: proof.number,
    proofId: proof.id,
    kind: decision.kind,
    newBody: cleanBody,
    reviewer: input.reviewer.trim(),
    submittedAt: new Date().toISOString(),
    withdrawn: false,
    collected: false,
  }
  let task: PendingTask | null = null
  if (decision.kind === '首份准印') {
    // 只有首份准印能改题面与状态；补证/分歧都不动已核稿。
    updateProofBody(proof.id, cleanBody)
    markProof(proof.id, '准印')
  } else if (decision.kind === '分歧复核') {
    const first = reviews.find((entry) => entry.reviewKey === key && entry.kind === '首份准印')
    const alreadyOpen = tasks.some((entry) => entry.reviewKey === key && entry.status === '待复核')
    if (!alreadyOpen) {
      task = {
        taskNo: `TASK-${proof.paper}-${proof.number}-${String(tasks.length + 1).padStart(2, '0')}`,
        reviewKey: key,
        paper: proof.paper,
        number: proof.number,
        sourceReviewNo: review.reviewNo,
        originalReviewNo: first?.reviewNo ?? review.reviewNo,
        status: '待复核',
        createdAt: new Date().toISOString(),
        resolvedAt: null,
        resolution: '',
      }
      write(TASK_KEY, [...tasks, task])
    }
  }
  write(REVIEW_KEY, [...reviews, review])
  return { review, task, message: decision.reason }
}

export interface ResolveTaskOutput {
  task: PendingTask
  message: string
}

/** 下一班按原复核号补办确认：维持首份准印，或撤回首份后退回重校。 */
export function resolveTask(taskNo: string, resolution: '确认准印' | '撤回首份'): ResolveTaskOutput {
  const tasks = listTasks()
  const task = tasks.find((entry) => entry.taskNo === taskNo && entry.status === '待复核')
  if (!task) throw new Error('找不到待办的复核事项，或该事项已办妥')
  task.status = resolution === '确认准印' ? '已确认准印' : '已撤回首份'
  task.resolvedAt = new Date().toISOString()
  task.resolution = resolution
  write(TASK_KEY, tasks.map((entry) => (entry.taskNo === taskNo ? task : entry)))

  const reviews = listReviews()
  let message = `已按原复核号 ${task.originalReviewNo} 确认首份准印有效，恢复领取资格`
  if (resolution === '撤回首份') {
    const updated = reviews.map((review) =>
      review.reviewNo === task.originalReviewNo ? { ...review, withdrawn: true } : review,
    )
    write(REVIEW_KEY, updated)
    // 首份准印撤回后题面退回，允许重新办理；已领取的不允许走到这里。
    const proofs = listProofs()
    const proof = proofs.find((entry) => proofKey(entry) === task.reviewKey)
    if (proof && proof.status === '准印') markProof(proof.id, '退回')
    message = `已撤回首份准印 ${task.originalReviewNo}，题面退回待重校`
  }
  return { task, message }
}

/** 印务持原复核号实际试领；资格判定走纯函数，落回执并标记首份已领取。 */
export function collectByReviewNo(reviewNo: string): TrialResult & { receipt?: CollectReceipt } {
  const reviews = listReviews()
  const tasks = listTasks()
  const result = trialCollect({ reviewNo, reviews, tasks })
  if (!result.ok || !result.eligibleReviewNo) return result
  const target = reviews.find((review) => review.reviewNo === result.eligibleReviewNo)
  if (!target) return result
  if (target.collected) {
    return { ...result, message: `原复核号 ${reviewNo} 已领取过，不能重复发稿` }
  }
  const updated = reviews.map((review) =>
    review.reviewNo === target.reviewNo ? { ...review, collected: true } : review,
  )
  write(REVIEW_KEY, updated)
  const receipt: CollectReceipt = {
    receiptNo: `RCP-${String(listReceipts().length + 1).padStart(4, '0')}`,
    reviewNo,
    reviewKey: target.reviewKey,
    paper: target.paper,
    number: target.number,
    collectedAt: new Date().toISOString(),
    adoptedReviewNo: target.reviewNo,
    supplementReviewNos: result.supplementNos ?? [],
  }
  write(RECEIPT_KEY, [...listReceipts(), receipt])
  return { ...result, receipt }
}

/** 供旧搜索结果回查当前资格的透传方法。 */
export function qualificationOf(proof: Pick<Proof, 'paper' | 'number'>) {
  return currentQualification(proofKey(proof), listReviews(), listTasks())
}

export { isDeliveryEligible }
