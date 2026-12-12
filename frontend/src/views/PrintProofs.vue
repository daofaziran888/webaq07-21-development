<template>
  <section class="page">
    <header class="page-head">
      <div><h2>印制校样</h2><p class="page-desc">登记校样、按退回词句接办重校，并签发考生版。</p></div>
      <div class="page-actions">
        <button type="button" class="btn ghost" @click="resetAll">恢复合成示例数据</button>
      </div>
    </header>

    <form class="filter-bar" @submit.prevent="register">
      <label class="filter-item">试卷号<input v-model.trim="draft.paper" required></label>
      <label class="filter-item">题号<input v-model.trim="draft.number" required></label>
      <label class="filter-item">用途
        <select v-model="draft.audience"><option>考生</option><option>内部</option></select>
      </label>
      <label class="filter-item">校样正文<textarea v-model="draft.body" required /></label>
      <label class="filter-item">内部备注<input v-model="draft.note" placeholder="仅供校对检索，不进考生校样"></label>
      <button class="btn primary" type="submit">登记校样</button>
    </form>
    <p v-if="message" role="status">{{ message }}</p>

    <div class="table-scroll"><table class="data-table">
      <thead><tr><th>试卷号</th><th>题号</th><th>用途</th><th>校样预览</th><th>内部备注</th><th>状态</th><th>办理</th></tr></thead>
      <tbody>
        <tr v-for="proof in proofs" :key="proof.id">
          <td>{{ proof.paper }}</td><td>{{ proof.number }}</td><td>{{ proof.audience }}</td>
          <td><div aria-label="校样预览" v-html="proofHTML(proof.body)" /></td>
          <td>{{ proof.note }}</td><td>{{ proof.status }}</td>
          <td><button type="button" class="btn" @click="decide(proof.id, '准印')">准印</button>
            <button type="button" class="btn" @click="decide(proof.id, '退回')">退回</button></td>
        </tr>
        <tr v-if="!proofs.length"><td colspan="7">暂无校样</td></tr>
      </tbody>
    </table></div>

    <section class="recheck-panel">
      <h3>退回词句检索 · 待重校题接办</h3>
      <p class="page-desc">按正文或内部备注中的词句筛选「退回」题；备注命中仅提示来源，打开核对与下载的考生校样都不含备注及装饰属性。</p>
      <form class="filter-bar" @submit.prevent="runSearch">
        <label class="filter-item">退回词句
          <input v-model.trim="keyword" placeholder="如：两个主要环节 / 青藤备注九七" required>
        </label>
        <button class="btn primary" type="submit">检索待重校题</button>
        <span class="refresh-hint" v-if="searched">命中 {{ hits.length }} 条，结果按最新数据回查办理资格</span>
      </form>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>试卷号</th><th>题号</th><th>命中位置</th><th>命中片段</th><th>当前办理资格</th><th>操作</th></tr></thead>
        <tbody>
          <tr v-for="(hit, index) in hits" :key="`${hit.proofId}-${hit.hitField}-${index}`">
            <td>{{ hit.paper }}</td>
            <td>{{ hit.number }}</td>
            <td><span class="hit-badge" :class="hit.hitField === '内部备注' ? 'note' : 'body'">{{ hit.hitField }}</span></td>
            <td>{{ hit.snippet }}</td>
            <td>{{ qualificationLabel(hit) }}</td>
            <td class="row-actions">
              <button type="button" class="link" @click="openProof(hit)">打开题文核对</button>
              <button type="button" class="link" @click="openRecheck(hit)">接办重校</button>
            </td>
          </tr>
          <tr v-if="searched && !hits.length"><td colspan="6">没有命中的退回题</td></tr>
        </tbody>
      </table></div>
    </section>

    <section class="recheck-panel">
      <h3>重校复核记录</h3>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>复核号</th><th>试卷号/题号</th><th>类型</th><th>提交人</th><th>提交时间</th><th>新措辞（净化后）</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="review in reviews" :key="review.reviewNo">
            <td>{{ review.reviewNo }}</td><td>{{ review.paper }} / 第 {{ review.number }} 题</td>
            <td>{{ review.kind }}</td><td>{{ review.reviewer }}</td>
            <td>{{ formatTime(review.submittedAt) }}</td>
            <td><div v-html="review.newBody" /></td>
            <td>
              <span v-if="review.withdrawn">已撤回首份</span>
              <span v-else-if="review.collected">已领取</span>
              <span v-else>在库</span>
            </td>
          </tr>
          <tr v-if="!reviews.length"><td colspan="7">暂无复核记录</td></tr>
        </tbody>
      </table></div>
    </section>

    <section class="recheck-panel">
      <h3>待复核事项（分歧暂停）</h3>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>待办单号</th><th>试卷号/题号</th><th>原复核号</th><th>分歧复核号</th><th>状态</th><th>办理</th></tr></thead>
        <tbody>
          <tr v-for="task in tasks" :key="task.taskNo">
            <td>{{ task.taskNo }}</td><td>{{ task.paper }} / 第 {{ task.number }} 题</td>
            <td>{{ task.originalReviewNo }}</td><td>{{ task.sourceReviewNo }}</td>
            <td>{{ task.status }}<template v-if="task.resolvedAt">（{{ task.resolution }}）</template></td>
            <td class="row-actions" v-if="task.status === '待复核'">
              <button type="button" class="btn" @click="resolve(task.taskNo, '确认准印')">按原号确认准印</button>
              <button type="button" class="btn" @click="resolve(task.taskNo, '撤回首份')">撤回首份准印</button>
            </td>
            <td v-else>已办妥</td>
          </tr>
          <tr v-if="!tasks.length"><td colspan="6">暂无待办事项</td></tr>
        </tbody>
      </table></div>
    </section>

    <section class="recheck-panel">
      <h3>印务试领（持原复核号）</h3>
      <form class="filter-bar" @submit.prevent="collect">
        <label class="filter-item">原复核号<input v-model.trim="collectNo" placeholder="如 RC-QT-2026-C1-12-01" required></label>
        <button class="btn primary" type="submit">实际试领</button>
      </form>
      <p v-if="trialMessage" role="status" :class="trialOk ? 'ok-text' : 'error-text'">{{ trialMessage }}</p>
      <div class="table-scroll" v-if="receipts.length"><table class="data-table">
        <thead><tr><th>回执号</th><th>持办复核号</th><th>实际采用</th><th>随件补证</th><th>领取时间</th></tr></thead>
        <tbody>
          <tr v-for="receipt in receipts" :key="receipt.receiptNo">
            <td>{{ receipt.receiptNo }}</td><td>{{ receipt.reviewNo }}</td><td>{{ receipt.adoptedReviewNo }}</td>
            <td>{{ receipt.supplementReviewNos.length ? receipt.supplementReviewNos.join('、') : '无' }}</td>
            <td>{{ formatTime(receipt.collectedAt) }}</td>
          </tr>
        </tbody>
      </table></div>
    </section>

    <form class="filter-bar" @submit.prevent="issue">
      <label class="filter-item">签发试卷号
        <select v-model="issuePaper" required><option disabled value="">选择试卷</option><option v-for="paper in papers" :key="paper">{{ paper }}</option></select>
      </label>
      <button class="btn" type="submit" :disabled="!available.length">下载考生校样</button>
      <p aria-live="polite">{{ available.length }} 题可签发（仅考生用途·已准印，独立文档不含备注与装饰属性）</p>
    </form>

    <div v-if="viewing" class="modal-backdrop" @click.self="viewing = null">
      <div class="modal" role="dialog" aria-modal="true" aria-label="题文核对">
        <h3>题文核对 · {{ viewing.hit.paper }} 第 {{ viewing.hit.number }} 题</h3>
        <p class="page-desc">命中位置：{{ viewing.hit.hitField }}<template v-if="viewing.hit.hitField === '内部备注'">（备注仅用于检索，以下题文及下载文档均不含备注）</template></p>
        <div class="proof-view" v-html="sanitizeProofHTML(viewing.hit.body)"></div>
        <p class="page-desc">当前资格：{{ viewing.qualification.label }} —— {{ viewing.qualification.detail }}</p>
        <div class="row-actions">
          <button type="button" class="btn primary" @click="openRecheck(viewing.hit)">接办重校</button>
          <button type="button" class="btn" @click="viewing = null">关闭</button>
        </div>
      </div>
    </div>

    <div v-if="editing" class="modal-backdrop" @click.self="editing = null">
      <div class="modal" role="dialog" aria-modal="true" aria-label="提交重校复核">
        <h3>重校复核 · {{ editing.hit.paper }} 第 {{ editing.hit.number }} 题</h3>
        <p class="page-desc">当前资格：{{ editing.qualification.label }} —— {{ editing.qualification.detail }}</p>
        <label class="create-field"><span>接办校对员</span><input v-model.trim="reviewer" placeholder="请输入姓名"></label>
        <label class="create-field"><span>复核题文（提交时剥除全部装饰属性；内部备注不能充当新文）</span>
          <textarea rows="6" v-model="recheckBody"></textarea>
        </label>
        <label class="create-field"><span>办理方式</span>
          <select v-model="requestedKind">
            <option v-if="editing.qualification.canReapprove" value="首份准印">首份准印（题面更新为新措辞并准印）</option>
            <option value="补证">补证（留作原准印件后续补证，不覆盖首稿）</option>
            <option value="分歧复核">分歧复核（暂停领取，开出待复核事项）</option>
          </select>
        </label>
        <div class="row-actions">
          <button type="button" class="btn primary" @click="submit">提交复核</button>
          <button type="button" class="btn" @click="editing = null">取消</button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { proofHTML } from '@/proof/content'
import { listProofs, markProof, registerProof, seedProofs } from '@/proof/records'
import type { ProofInput, ProofStatus, Proof } from '@/proof/records'
import { PROOF_SEED } from '@/proof/seed-proofs'
import { downloadPrintDocument, printableProofs } from '@/proof/printing'
import { sanitizeProofHTML, searchReturnedProofs } from '@/proof/recheck'
import type { SearchHit } from '@/proof/recheck-types'
import {
  collectByReviewNo,
  listReceipts,
  listReviews,
  listTasks,
  qualificationOf,
  resetRecheck,
  resolveTask,
  submitReview,
} from '@/proof/recheck-store'
import type { ReviewKind } from '@/proof/recheck-types'

const draft = reactive<ProofInput>({ paper: '', number: '', body: '', audience: '考生', note: '' })
const proofs = ref<Proof[]>(seedProofs(PROOF_SEED))
const message = ref('')
const issuePaper = ref('')
const papers = computed(() => Array.from(new Set(proofs.value.map((proof) => proof.paper))))
const available = computed(() => printableProofs(proofs.value, issuePaper.value))

const keyword = ref('')
const searched = ref(false)
const hits = ref<SearchHit[]>([])
const reviews = ref(listReviews())
const tasks = ref(listTasks())
const receipts = ref(listReceipts())
const collectNo = ref('')
const trialMessage = ref('')
const trialOk = ref(false)

const reviewer = ref('')
const recheckBody = ref('')
const requestedKind = ref<ReviewKind>('首份准印')

const viewing = ref<{ hit: SearchHit; qualification: ReturnType<typeof qualificationOf> } | null>(null)
const editing = ref<{ hit: SearchHit; qualification: ReturnType<typeof qualificationOf> } | null>(null)

function refresh(): void {
  proofs.value = listProofs()
  reviews.value = listReviews()
  tasks.value = listTasks()
  receipts.value = listReceipts()
  if (searched.value) hits.value = searchReturnedProofs(proofs.value, keyword.value)
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN', { hour12: false })
}

function register(): void {
  try {
    const proof = registerProof(draft)
    refresh()
    issuePaper.value = proof.paper
    draft.number = ''
    draft.body = ''
    draft.note = ''
    message.value = '校样已登记'
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
}

function decide(id: string, status: Exclude<ProofStatus, '待校'>): void {
  markProof(id, status)
  refresh()
  message.value = `校样已${status}`
}

function runSearch(): void {
  searched.value = true
  hits.value = searchReturnedProofs(listProofs(), keyword.value)
  refresh()
}

function qualificationLabel(hit: SearchHit): string {
  const proof = listProofs().find((entry) => entry.id === hit.proofId)
  if (!proof) return '校样已不存在'
  return qualificationOf(proof).label
}

function openProof(hit: SearchHit): void {
  const proof = listProofs().find((entry) => entry.id === hit.proofId)
  if (!proof) {
    message.value = '该退回校样已不存在'
    return
  }
  // 每次打开都按最新存储回查，旧结果不会显示过期资格。
  viewing.value = { hit, qualification: qualificationOf(proof) }
}

function openRecheck(hit: SearchHit): void {
  const proof = listProofs().find((entry) => entry.id === hit.proofId)
  if (!proof) {
    message.value = '该退回校样已不存在'
    return
  }
  const qualification = qualificationOf(proof)
  editing.value = { hit, qualification }
  recheckBody.value = sanitizeProofHTML(proof.body)
  requestedKind.value = qualification.canReapprove ? '首份准印' : '补证'
  viewing.value = null
}

function submit(): void {
  if (!editing.value) return
  try {
    const output = submitReview({
      proofId: editing.value.hit.proofId,
      requested: requestedKind.value,
      newBody: recheckBody.value,
      reviewer: reviewer.value,
    })
    message.value = `${output.review.reviewNo} 已登记：${output.message}`
    editing.value = null
    reviewer.value = ''
    refresh()
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
}

function resolve(taskNo: string, resolution: '确认准印' | '撤回首份'): void {
  try {
    const output = resolveTask(taskNo, resolution)
    message.value = output.message
    refresh()
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
}

function collect(): void {
  const result = collectByReviewNo(collectNo.value)
  trialOk.value = result.ok
  trialMessage.value = result.message
  refresh()
}

function issue(): void {
  const latest = listProofs()
  if (!printableProofs(latest, issuePaper.value).length) {
    proofs.value = latest
    message.value = '当前试卷没有可签发考生校样'
    return
  }
  downloadPrintDocument(latest, issuePaper.value)
  message.value = '已下载考生校样（独立文档，不含内部备注与装饰属性）'
}

function resetAll(): void {
  localStorage.removeItem('exam-proof-desk:print-proof-v1')
  resetRecheck()
  seedProofs(PROOF_SEED)
  searched.value = false
  hits.value = []
  keyword.value = ''
  refresh()
  message.value = '已恢复合成示例数据'
}
</script>

<style scoped>
.recheck-panel {
  margin: 22px 0;
  padding: 16px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
}
.recheck-panel h3 {
  margin: 0 0 8px;
  font-size: 16px;
}
.hit-badge {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
}
.hit-badge.body { background: #dce9cc; color: #163e32; }
.hit-badge.note { background: #f6e0c4; color: #8a4b08; }
.proof-view {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 14px;
  background: #fafbf9;
  margin: 10px 0;
  line-height: 1.8;
}
.ok-text { color: #1a7f4b; }
textarea {
  width: 100%;
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px;
}
</style>
