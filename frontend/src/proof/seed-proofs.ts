import type { SeedProofInput } from './records'

/**
 * 合成学校数据（青藤中学 / 栖梧中学），用于演示退回词句检索与重校流程。
 *
 * 验收锚点：
 * - 「青藤备注九七」只出现在内部备注里，题文与考生文档都不含该词；
 * - 题文带有 class/style/data-* 等装饰属性，考生校样导出后必须全部剥除；
 * - 同时含一条「内部」用途校样，确认它不会进入考生校样下载。
 */
export const PROOF_SEED: SeedProofInput[] = [
  {
    paper: 'QT-2026-C1',
    number: '12',
    audience: '考生',
    status: '退回',
    body: '<p class="stem" style="color:#c0392b">阅读<em data-mark="1">青藤中学读书节</em>材料，概括活动安排的<strong>两个主要环节</strong>。</p><ul><li style="font-weight:700">环节一：开幕诵读</li><li>环节二：班级展评</li></ul>',
    note: '青藤备注九七：教务处要求退回核对活动名称，此条仅限内部传阅',
  },
  {
    paper: 'QT-2026-C1',
    number: '18',
    audience: '考生',
    status: '退回',
    body: '<p class="stem">某班统计栖梧中学社团报名人数，已知<strong>天文社比围棋社多 12 人</strong>，两社共 48 人，求围棋社人数。</p>',
    note: '数据口径待与栖梧中学教务处复核',
  },
  {
    paper: 'QT-2026-C1',
    number: '23',
    audience: '考生',
    status: '准印',
    body: '<p>以<em>窗台上的绿萝</em>为题写一段不少于 150 字的场景描写，至少使用一种修辞。</p>',
    note: '已准印，排版无特殊要求',
  },
  {
    paper: 'QT-2026-C1',
    number: '23',
    audience: '内部',
    status: '待校',
    body: '<p>内部校对版：<em>窗台上的绿萝</em>评分细则另附。</p>',
    note: '内部版仅供校对组使用，不随考生校样下发',
  },
  {
    paper: 'QW-2026-M2',
    number: '5',
    audience: '考生',
    status: '退回',
    body: '<p style="line-height:2">计算 <strong>栖梧中学实验楼</strong> 楼梯每级台阶的平均高度，已知总高度 3.6 米、共 24 级。</p>',
    note: '退回原因：单位换算表述需重校',
  },
]
