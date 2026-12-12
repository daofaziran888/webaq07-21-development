/**
 * 退回题重校领域逻辑。
 *
 * 设计要点：
 * - 退回词句检索同时覆盖「题文」与「内部备注」，但命中来源分别标注，
 *   内部备注只帮助校对找到题，永远不会进入考生校样，也不能充当获准新文。
 * - 同一题（试卷号+题号）只允许存在一份首份准印；之后的复核要么作为原准印件的
 *   后续补证，要么作为有分歧的复核暂停领取，不能再发第二份准印件。
 * - 印务始终凭原复核号试领，资格规则按这里的纯函数计算，UI 不自行判断。
 */

import type { Proof } from './records'
import type { PendingTask, RecheckReview, ReviewKind, SearchHit, TrialResult } from './recheck-types'

/** 考生校样允许保留的结构性标签；其余标签整体剥除，装饰属性在落盘时即丢弃。 */
export const PROOF_TAGS = new Set(['P', 'BR', 'EM', 'STRONG', 'OL', 'UL', 'LI'])

/** 剥离全部 HTML 标签与属性，只保留文本内容（用于词句检索与考生文档校验）。 */
export function stripMarkup(source: string): string {
  return source
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

/**
 * 输出考生校样用的安全题文：只保留白名单标签本身，丢弃任何装饰属性与未知标签。
 * 纯字符串实现，不依赖 DOM，保证规则可在 Node 下直接测试。
 */
export function sanitizeProofHTML(source: string): string {
  let output = source
    // 白名单开标签：仅保留标签名，丢弃全部属性（style、class、data-* 等）。
    .replace(/<([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?\/?>/g, (match, tag: string) => {
      return PROOF_TAGS.has(tag.toUpperCase()) ? `<${tag.toLowerCase()}>` : ''
    })
    // 白名单闭标签原样小写化，非白名单闭标签剥除。
    .replace(/<\/\s*([a-zA-Z][a-zA-Z0-9]*)\s*>/g, (match, tag: string) => {
      return PROOF_TAGS.has(tag.toUpperCase()) ? `</${tag.toLowerCase()}>` : ''
    })
    // 注释与 DOCTYPE 剥除。
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!doctype[^>]*>/gi, '')
  // 自闭合的 br 在 HTML 里写成 <br> 即可。
  output = output.replace(/<br\s*\/?>/gi, '<br>')
  return output
}

/** 关键词是否命中（空词不命中），纯字符串包含判断，大小写不敏感。 */
export function matchesKeyword(text: string, keyword: string): boolean {
  const word = keyword.trim()
  if (!word) return false
  return text.toLowerCase().includes(word.toLowerCase())
}

/** 截取命中位置附近的文本片段，便于在结果列表里提示命中上下文。 */
export function snippetAround(text: string, keyword: string, radius = 24): string {
  const word = keyword.trim()
  if (!word) return text.slice(0, radius * 2)
  const index = text.toLowerCase().indexOf(word.toLowerCase())
  if (index < 0) return text.slice(0, radius * 2)
  const start = Math.max(0, index - radius)
  const end = Math.min(text.length, index + word.length + radius)
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

/**
 * 按退回词句检索「退回」状态的校样。
 * 内部备注可单独命中（hitField === '内部备注'），但返回结果不携带备注原文，
 * 打开核对时只看题文，避免备注混入考生文档。
 */
export function searchReturnedProofs(proofs: Proof[], keyword: string): SearchHit[] {
  const word = keyword.trim()
  if (!word) return []
  return proofs
    .filter((proof) => proof.status === '退回')
    .flatMap((proof) => {
      const bodyText = stripMarkup(proof.body)
      const hits: SearchHit[] = []
      if (matchesKeyword(bodyText, word)) {
        hits.push({
          proofId: proof.id,
          paper: proof.paper,
          number: proof.number,
          body: proof.body,
          hitField: '题文',
          snippet: snippetAround(bodyText, word),
          status: proof.status,
        })
      }
      if (matchesKeyword(proof.note ?? '', word)) {
        // 备注命中：不回传备注内容，只告诉接办人命中来源，核对仍以题文为准。
        hits.push({
          proofId: proof.id,
          paper: proof.paper,
          number: proof.number,
          body: proof.body,
          hitField: '内部备注',
          snippet: snippetAround(bodyText, word) || `第 ${proof.number} 题（备注命中，题文需重新核对）`,
          status: proof.status,
        })
      }
      return hits
    })
}

/** 同题判定键：一份试卷内题号相同即视为同一份待重校题。 */
export function proofKey(proof: Pick<Proof, 'paper' | 'number'>): string {
  return `${proof.paper}#${proof.number}`
}

/** 复核编号：RC-试卷号-题号-序号，保持与原退回题可追溯。 */
export function buildReviewNo(paper: string, number: string, sequence: number): string {
  return `RC-${paper}-${number}-${String(sequence).padStart(2, '0')}`
}

/**
 * 提交复核时的资格判定（纯函数，便于双校对员并发场景测试）。
 *
 * - 题下还没有任何复核：首份，可直接准印（kind 由提交人选择，首份为准印）。
 * - 已有首份准印且印务未领取：
 *   - 选「补证」→ 作为原准印件后续补证接收，不覆盖首稿、不产生第二份准印。
 *   - 选「分歧复核」→ 暂停该题领取，开出待复核事项，办妥前不能领稿。
 * - 已存在暂停（待复核）事项时，新的分歧复核不再重复开单，提示先办妥原事项。
 * - 内部备注不能作为新文来源：newBody 经 sanitize 后必须非空。
 */
export function decideReviewKind(input: {
  reviews: RecheckReview[]
  requested: ReviewKind
  tasks: PendingTask[]
  key: string
}): { kind: ReviewKind; reason: string } {
  const mine = input.reviews.filter((review) => review.reviewKey === input.key)
  const openTask = input.tasks.find((task) => task.reviewKey === input.key && task.status === '待复核')
  if (!mine.length) return { kind: '首份准印', reason: '该题首次复核，可重新准印' }
  if (openTask && input.requested === '分歧复核') {
    return { kind: '分歧复核', reason: '该题已有待复核事项，须先按原复核号办妥确认，不再重复开单' }
  }
  if (input.requested === '补证') {
    return { kind: '补证', reason: '首份准印仍然有效，本次复核作为后续补证接收，不另发准印件' }
  }
  return { kind: '分歧复核', reason: '与首份准印措辞存在分歧，已暂停领取并开出待复核事项' }
}

/** 一份复核是否具备让印务领稿的交付资格。 */
export function isDeliveryEligible(review: RecheckReview, reviews: RecheckReview[], tasks: PendingTask[]): boolean {
  if (review.kind === '首份准印') {
    const blocked = tasks.some((task) => task.reviewKey === review.reviewKey && task.status === '待复核')
    return !blocked && !review.withdrawn
  }
  if (review.kind === '补证') {
    // 补证本身不是准印件；交付资格挂在它所跟随的首份准印上，且当前没有暂停事项。
    const first = reviews.find((candidate) => candidate.reviewKey === review.reviewKey && candidate.kind === '首份准印')
    const blocked = tasks.some((task) => task.reviewKey === review.reviewKey && task.status === '待复核')
    return Boolean(first && !first.withdrawn && !blocked)
  }
  return false
}

/**
 * 印务持原复核号试领。复核号永远指向首份记录；
 * 补证可以在回执里查到，分歧未办妥则明确拒绝，不会用新说法默默替换已核稿。
 */
export function trialCollect(input: {
  reviewNo: string
  reviews: RecheckReview[]
  tasks: PendingTask[]
}): TrialResult {
  const word = input.reviewNo.trim()
  if (!word) return { ok: false, message: '请输入原复核号', eligible: false }
  const all = input.reviews.filter((review) => review.reviewNo === word)
  if (!all.length) return { ok: false, message: `复核号 ${word} 查无记录`, eligible: false }
  const first = all.find((review) => review.kind === '首份准印')
  if (!first) {
    return { ok: false, message: `复核号 ${word} 下没有首份准印记录，不能领取`, eligible: false }
  }
  if (first.withdrawn) {
    return { ok: false, eligible: false, message: `原复核号 ${word} 的首份准印已撤回，须重新办理准印后才能领取`, reviewNo: word }
  }
  const openTask = input.tasks.find((task) => task.reviewKey === first.reviewKey && task.status === '待复核')
  if (openTask) {
    return {
      ok: false,
      eligible: false,
      message: `该题存在分歧待复核事项（单号 ${openTask.taskNo}），下一班按原复核号办妥确认前暂停领取`,
      reviewNo: word,
      taskNo: openTask.taskNo,
    }
  }
  // 补证与首份同属一道题（reviewKey 相同），但复核号各自独立；按题归集才能在回执里查到。
  const supplements = input.reviews.filter(
    (review) => review.reviewKey === first.reviewKey && review.kind === '补证',
  )
  return {
    ok: true,
    eligible: true,
    message: supplements.length
      ? `原准印件具备交付资格；另有 ${supplements.length} 份补证随件可查，采用首份准印措辞`
      : '原准印件具备交付资格，可领取已准印件',
    reviewNo: word,
    eligibleReviewNo: first.reviewNo,
    supplementNos: supplements.map((review) => review.reviewNo),
  }
}

/** 打开旧搜索结果时回查该题当前办理资格，供接办人判断旧结果是否还能操作。 */
export function currentQualification(key: string, reviews: RecheckReview[], tasks: PendingTask[]): {
  canReapprove: boolean
  label: string
  detail: string
  reviewNos: string[]
} {
  const mine = reviews.filter((review) => review.reviewKey === key)
  if (!mine.length) {
    return { canReapprove: true, label: '待重校', detail: '尚未提交复核，可接办并重新准印', reviewNos: [] }
  }
  const openTask = tasks.find((task) => task.reviewKey === key && task.status === '待复核')
  const nos = mine.map((review) => review.reviewNo)
  if (openTask) {
    return {
      canReapprove: false,
      label: '暂停领取·待复核',
      detail: `分歧复核已暂停领取，待办单号 ${openTask.taskNo}，办妥前不能领稿，也不能再发准印件`,
      reviewNos: nos,
    }
  }
  const first = mine.find((review) => review.kind === '首份准印')
  if (first) {
    return {
      canReapprove: false,
      label: '已准印',
      detail: `首份准印 ${first.reviewNo} 仍有效，旧入口不能再发第二份准印件，可提交补证或分歧复核`,
      reviewNos: nos,
    }
  }
  return { canReapprove: true, label: '待重校', detail: '现有复核均未准印，可重新办理', reviewNos: nos }
}
