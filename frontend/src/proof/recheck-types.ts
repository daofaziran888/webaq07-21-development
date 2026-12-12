/** 退回重校流程的记录类型。 */

export type ReviewKind = '首份准印' | '补证' | '分歧复核'
export type TaskStatus = '待复核' | '已确认准印' | '已撤回首份'

/** 一次重校复核。复核号一经生成永不复用、永不改派。 */
export interface RecheckReview {
  reviewNo: string
  reviewKey: string
  paper: string
  number: string
  proofId: string
  kind: ReviewKind
  /** 提交人输入的新措辞，落盘前已剥除装饰属性；备注不会进入这里。 */
  newBody: string
  reviewer: string
  submittedAt: string
  /** 分歧复核被处置、首份准印被撤回首份时置真。 */
  withdrawn: boolean
  /** 该复核是否已被印务实际领取（仅首份准印可被领取）。 */
  collected: boolean
}

/** 分歧复核触发的待办事项，下一班按原复核号补办确认。 */
export interface PendingTask {
  taskNo: string
  reviewKey: string
  paper: string
  number: string
  /** 触发暂停的分歧复核号。 */
  sourceReviewNo: string
  /** 待办指向的原复核号（首份准印）。 */
  originalReviewNo: string
  status: TaskStatus
  createdAt: string
  resolvedAt: string | null
  resolution: string
}

/** 退回词句检索的一条命中。 */
export interface SearchHit {
  proofId: string
  paper: string
  number: string
  /** 仅含题文（已可直接用于考生文档的安全 HTML），不含内部备注。 */
  body: string
  hitField: '题文' | '内部备注'
  snippet: string
  status: string
}

/** 印务持原复核号试领的判定结果。 */
export interface TrialResult {
  ok: boolean
  eligible: boolean
  message: string
  reviewNo?: string
  eligibleReviewNo?: string
  supplementNos?: string[]
  taskNo?: string
}

/** 领取回执，保存补证链与实际采用的复核号。 */
export interface CollectReceipt {
  receiptNo: string
  reviewNo: string
  reviewKey: string
  paper: string
  number: string
  collectedAt: string
  adoptedReviewNo: string
  supplementReviewNos: string[]
}
