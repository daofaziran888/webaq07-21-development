export type Audience = '考生' | '内部'
export type ProofStatus = '待校' | '准印' | '退回'

export interface ProofInput {
  paper: string
  number: string
  body: string
  audience: Audience
  note: string
}

export interface Proof extends ProofInput {
  id: string
  status: ProofStatus
  enteredAt: string
}

const KEY = 'exam-proof-desk:print-proof-v1'

export function listProofs(): Proof[] {
  const value = localStorage.getItem(KEY)
  return value ? JSON.parse(value) as Proof[] : []
}

function saveProofs(proofs: Proof[]): void {
  localStorage.setItem(KEY, JSON.stringify(proofs))
}

export type SeedProofInput = ProofInput & { status?: ProofStatus }

/** 首次进入时播种合成学校数据；已有登记时不覆盖。 */
export function seedProofs(inputs: SeedProofInput[]): Proof[] {
  const existing = listProofs()
  if (existing.length) return existing
  const seeded: Proof[] = inputs.map((input) => ({
    ...input,
    paper: input.paper.trim(),
    number: input.number.trim(),
    id: crypto.randomUUID(),
    status: input.status ?? '待校',
    enteredAt: new Date().toISOString(),
  }))
  saveProofs(seeded)
  return seeded
}

export function registerProof(input: ProofInput): Proof {
  const proof: Proof = {
    ...input,
    paper: input.paper.trim(),
    number: input.number.trim(),
    id: crypto.randomUUID(),
    status: '待校',
    enteredAt: new Date().toISOString(),
  }
  if (!proof.paper || !proof.number || !proof.body.trim()) {
    throw new Error('请输入试卷号、题号和校样正文')
  }
  saveProofs([...listProofs(), proof])
  return proof
}

export function markProof(id: string, status: Exclude<ProofStatus, '待校'>): void {
  const proofs = listProofs()
  const proof = proofs.find((entry) => entry.id === id)
  if (!proof) throw new Error('找不到该份校样')
  proof.status = status
  saveProofs(proofs)
}

/** 首份准印生效时更新题面；仅题文可改，内部备注不在此处变更。 */
export function updateProofBody(id: string, body: string): void {
  const proofs = listProofs()
  const proof = proofs.find((entry) => entry.id === id)
  if (!proof) throw new Error('找不到该份校样')
  if (!body.trim()) throw new Error('题文不能为空')
  proof.body = body
  saveProofs(proofs)
}
