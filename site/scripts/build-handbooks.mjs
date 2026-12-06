// Standalone interactive HTML handbook generator for site/public/project/handbook-*/index.html
// Builds all 6 handbooks (Sprint, Methodology, NoteWeave, Manufacturing, TencentDB, Glossary)
// with dark/light theme, in-page keyword jump, TOC scrollspy, Mermaid click-to-zoom,
// SVG vector lightbox links, oral blur practice toggle, expandable quiz answers, and checkboxes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_ROOT = path.resolve(__dirname, '..');
const PROJECT_OUT = path.join(SITE_ROOT, 'public', 'project');
const EXTERNAL_DOCS = 'D:\\笔记\\面试准备文档';

const HANDBOOKS = [
  {
    slug: 'handbook-sprint',
    navLabel: '考前 10 分钟冲刺总本',
    title: '考前 10 分钟冲刺总本 · 学习笔记',
    ogTitle: '考前 10 分钟冲刺总本',
    description: '考前 10 分钟唯一冲刺总本：含 1 分半自我介绍、三项目必记数字表、防串味矩阵、60 分钟模拟清单与 8 道二面/总监面高压质疑应答提纲。',
    eyebrow: '考前唯一冲刺入口 · 建议置顶',
    h1: '考前 10 分钟冲刺总本 · 数字抽背 · 防串味 · 8 道高压应答',
    lead: '一页打通 1 分半自我介绍、三项目必记数字与分子分母抽背表、跨项目同名词防串味矩阵、60 分钟全真模拟可勾选清单、分册 10 大深挖专题路由，以及 8 道二面/总监面高压质疑可折叠应答提纲。',
    kpis: [
      ['1 分半', '技术栈与三段经历脱稿自我介绍'],
      ['3 套数字账', '遮列抽背全部核心分子分母'],
      ['11 维防串味', '制造业 / NoteWeave / TencentDB 边界'],
      ['8 道高压应答', '二面/总监面扎心追问稳健应答']
    ],
    sourcePath: path.join(EXTERNAL_DOCS, '00_总索引.md')
  },
  {
    slug: 'handbook-methodology',
    navLabel: '通用工程方法论手册',
    title: '后端与 Agent 通用工程方法论手册 · 学习笔记',
    ogTitle: '后端与 Agent 通用工程方法论手册',
    description: '脱离单一项目、换任何新业务都能直接套用的通用后端与 Agent 工程方法论：涵盖系统设计答题骨架、异步防重、硬配额调度、跨存储一致、慢 IO 护库、Agent 控制流、防作弊评测、容量排障与面试证据链。',
    eyebrow: '二面 / 总监面 / 系统设计拔高 · 通用方法论',
    h1: '后端与 Agent 通用工程方法论手册 · 决策图 · 1 分钟口述 · 心法卡',
    lead: '提炼跨项目可迁移的 8 大后端与 Agent 通用工程方法论与面试答题框架：每章配决策流程图、可直接遮挡练嘴的 1 分钟通用口述模板、三项目落地对照与考前 30 秒九句心法卡，并直达主站 5 篇深度扩展专题。',
    kpis: [
      ['1 + 8 套体系', '答题四拍法 + 后端/Agent/排障/面试'],
      ['8 张决策图', '交互 Mermaid 流程图点击放大'],
      ['7 段口述稿', '一键遮挡脱稿练嘴 1 分钟模板'],
      ['9 句心法卡', '二面/总监面考前 30 秒速查']
    ],
    sourcePath: path.join(SITE_ROOT, 'content', 'knowledge-library', 'methodology-handbook.md')
  },
  {
    slug: 'handbook-noteweave',
    navLabel: 'NoteWeave 面试手册',
    title: 'NoteWeave 面试精炼手册 · 学习笔记',
    ogTitle: 'NoteWeave 面试精炼手册',
    description: 'NoteWeave｜AI 资料研究工作台面试精炼手册：覆盖 Table-as-State Deep Research、QA/Note/Wiki 撤销一致性、16k 上下文编译与长期 Memory、128 MB 流式接入与 SSE 续读、Schema 产物与 MCP。',
    eyebrow: '面试精炼手册 · 个人项目',
    h1: 'NoteWeave｜AI 资料研究工作台 · 面试精炼手册',
    lead: '围绕 Table-as-State Deep Research、QA/Note/Wiki 三链路与撤销一致性、Topic-aware Window 五层上下文编译与长期 Memory、128 MB 四阶段异步接入与 SSE 续读、Schema 产物框架与双工具 MCP。每章均含流程图、热门八股全中间件实况、优劣权衡表、折叠自测与自然口述稿。',
    kpis: [
      ['67% → 83%', '离线评测有效单元完成率（94/140→120/145）'],
      ['0.66 → 0.87', '单轮 Recall@10（MRR 0.51→0.78）'],
      ['−34% / 92%', '平均输入 Token 降幅 / 关键事实通过率'],
      ['128 MB', '受限 512MB 堆 8 路并发 0 Full GC']
    ],
    sourcePath: path.join(EXTERNAL_DOCS, 'NoteWeave_面试准备手册_面向简历精炼版.md')
  },
  {
    slug: 'handbook-manufacturing',
    navLabel: '制造业平台 面试手册',
    title: '制造业生产事件平台 面试精炼手册 · 学习笔记',
    ogTitle: '制造业生产事件平台 面试精炼手册',
    description: '制造业生产事件可靠触达与智能维修平台面试精炼手册：覆盖 Outbox + 仲裁队列 + 延迟对账、双维状态机 + Redis Lua 令牌桶、四层隔离 PG16 工业三路 RAG 与 HITL 维修工单。',
    eyebrow: '面试精炼手册 · 后端实习',
    h1: '制造业生产事件可靠触达与智能维修平台 · 面试精炼手册',
    lead: '覆盖通知可靠性闭环（Outbox + 仲裁队列 + 本地扫描兜底 + 8s 状态机超时回收 + 30s 原号对账）、告警降噪与分级流控（双维状态机 + Redis Lua 令牌桶 + 联合索引 SKIP LOCKED）、四层隔离式工业三路 RAG 与 HITL 维修工单（3/3/6 自排空池 + 三阶段双短事务）。每章均含全中间件实况、优劣权衡与折叠自测。',
    kpis: [
      ['5,200 / 8.9s', '演练全发布未观测重复 / 中断接管均值'],
      ['−60% / 99.4%', '普通催办压降 / P0·P1 时限受理率'],
      ['85% / 95% / −35%', 'Hit@6 / 引用支持 / 灰度定位耗时'],
      ['40.4s → 15.2s', '草稿 P95 压降 / 一次审批通过 80.9%']
    ],
    sourcePath: path.join(EXTERNAL_DOCS, '制造业生产事件平台_面试准备手册_面向简历精炼版.md')
  },
  {
    slug: 'handbook-tencentdb',
    navLabel: 'TencentDB 开源手册',
    title: 'TencentDB Agent Memory 开源精炼手册 · 学习笔记',
    ogTitle: 'TencentDB Agent Memory 开源精炼手册',
    description: 'TencentDB Agent Memory 开源经历面试精炼手册：覆盖三步信息缺口门控、三层运行时契约工具卡编译器与五段前缀稳定装配、39 仓 1,140 条 test1k 正负配对基准及真实 CLI 五级确定性轨迹漏斗。',
    eyebrow: '面试精炼手册 · 开源贡献',
    h1: 'TencentDB Agent Memory · 开源经历面试精炼手册',
    lead: '腾讯犀牛鸟开源人才优秀学生项目：清晰划定透明代理底座与个人独立负责的第 4 阶段提示词注入层及 test1k 评测体系，完整覆盖信息缺口门控、三层契约编译器与固定五段 Prefix Cache 装配、39 仓 1,140 条正负配对基准及真实 CLI 五级确定性轨迹漏斗。',
    kpis: [
      ['87.14% → 31.94%', '负例误调用率 FCR（−55.20pp）'],
      ['27.55% → 74.07%', '条件首步命中率（全量 26.47%→57.69%）'],
      ['25.49% → 55.77%', '必要链完成率 Complete（翻倍以上）'],
      ['−27.02% / 183', '工具说明压缩（3518→2567.5）/ 单测数']
    ],
    sourcePath: path.join(EXTERNAL_DOCS, 'TencentDB', 'TencentDB_Agent_Memory_面试准备手册_面向简历精炼版.md')
  },
  {
    slug: 'handbook-glossary',
    navLabel: '全量技术名词与公式手册',
    title: '全量技术名词、中间件八股与指标公式手册 · 学习笔记',
    ogTitle: '全量技术名词、中间件八股与指标公式手册',
    description: '全量技术名词、中间件底层原理、Agent 工程协议与评估指标手算公式背诵手册：覆盖 Java/IO、MySQL、Redis、MQ、RAG 与 Agent 6 大专题及三项目防串台矩阵。',
    eyebrow: '面试背诵总典 · 三项目贯通',
    h1: '全量技术名词、中间件八股与评估指标公式背诵手册',
    lead: '对照个人简历三段经历出现的全部技术名词、底层数据结构、中间件原理、Agent 工程协议与评估指标手算公式（BM25/BM25F、HNSW、RRF、Cross-Encoder、Recall@10/MRR/nDCG@10/Hit@6、Prefix KV Cache、Structured Output、利特尔定律、FCR/TSR/CCR 等），按「本质定义 → 底层公式/机制 → 项目权衡 → 脱稿背诵」一册贯通。',
    kpis: [
      ['6 大专题', 'Java/IO · MySQL · Redis · MQ · RAG · Agent'],
      ['35+ 核心原理', 'BM25/HNSW/RRF/FSM/KV Cache 全覆盖'],
      ['10 组指标公式', 'Recall@10 · MRR · nDCG · Hit@6 · 利特尔 · FCR'],
      ['三项目防串台', '同名机制选型边界一表贯通']
    ],
    sourcePath: path.join(EXTERNAL_DOCS, '黄文杰_简历全量技术名词与中间件考点面试背诵手册.md')
  }
];

const LINK_MAP = new Map([
  ['00_总索引.md', '../handbook-sprint/'],
  ['../00_总索引.md', '../handbook-sprint/'],
  ['后端与Agent共性工程方法论手册.md', '../handbook-methodology/'],
  ['../后端与Agent共性工程方法论手册.md', '../handbook-methodology/'],
  ['NoteWeave_面试准备手册_面向简历精炼版.md', '../handbook-noteweave/'],
  ['../NoteWeave_面试准备手册_面向简历精炼版.md', '../handbook-noteweave/'],
  ['制造业生产事件平台_面试准备手册_面向简历精炼版.md', '../handbook-manufacturing/'],
  ['../制造业生产事件平台_面试准备手册_面向简历精炼版.md', '../handbook-manufacturing/'],
  ['TencentDB/TencentDB_Agent_Memory_面试准备手册_面向简历精炼版.md', '../handbook-tencentdb/'],
  ['TencentDB_Agent_Memory_面试准备手册_面向简历精炼版.md', '../handbook-tencentdb/'],
  ['黄文杰_简历全量技术名词与中间件考点面试背诵手册.md', '../handbook-glossary/'],
  ['../黄文杰_简历全量技术名词与中间件考点面试背诵手册.md', '../handbook-glossary/']
]);

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function texToHtml(raw) {
  let s = String(raw || '').trim();
  // Unwrap \text{...} and \mathrm{...}
  for (let pass = 0; pass < 4; pass++) {
    s = s.replace(/\\(?:text|mathrm|operatorname)\{([^{}]*)\}/g, (_, inner) => inner.replace(/\\_/g, '_'));
  }
  // Fractions \frac{A}{B}
  for (let pass = 0; pass < 4; pass++) {
    s = s.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, num, den) => {
      const n = num.trim();
      const d = den.trim();
      const nWrap = /[+\-= ]/.test(n) && !/^\(.*\)$/.test(n) ? `(${n})` : n;
      const dWrap = /[+\-= ]/.test(d) && !/^\(.*\)$/.test(d) ? `(${d})` : d;
      return `${nWrap} / ${dWrap}`;
    });
  }
  const sym = [
    [/\\sum(?![A-Za-z])/g, '∑'],
    [/\\prod(?![A-Za-z])/g, '∏'],
    [/\\in(?![A-Za-z])/g, '∈'],
    [/\\notin(?![A-Za-z])/g, '∉'],
    [/\\times(?![A-Za-z])/g, '×'],
    [/\\div(?![A-Za-z])/g, '÷'],
    [/\\cdot(?![A-Za-z])/g, '·'],
    [/\\approx(?![A-Za-z])/g, '≈'],
    [/\\neq(?![A-Za-z])|\\ne(?![A-Za-z])/g, '≠'],
    [/\\leq(?![A-Za-z])|\\le(?![A-Za-z])/g, '≤'],
    [/\\geq(?![A-Za-z])|\\ge(?![A-Za-z])/g, '≥'],
    [/\\ll(?![A-Za-z])/g, '≪'],
    [/\\gg(?![A-Za-z])/g, '≫'],
    [/\\infty(?![A-Za-z])/g, '∞'],
    [/\\dots(?![A-Za-z])|\\ldots(?![A-Za-z])|\\cdots(?![A-Za-z])/g, '…'],
    [/\\to(?![A-Za-z])|\\rightarrow(?![A-Za-z])/g, '→'],
    [/\\Delta(?![A-Za-z])/g, 'Δ'],
    [/\\alpha(?![A-Za-z])/g, 'α'],
    [/\\beta(?![A-Za-z])/g, 'β'],
    [/\\lambda(?![A-Za-z])/g, 'λ'],
    [/\\mu(?![A-Za-z])/g, 'μ'],
    [/\\sigma(?![A-Za-z])/g, 'σ'],
    [/\\log(?![A-Za-z])/g, 'log'],
    [/\\ln(?![A-Za-z])/g, 'ln'],
    [/\\min(?![A-Za-z])/g, 'min'],
    [/\\max(?![A-Za-z])/g, 'max'],
    [/\\_/g, '_'],
    [/\\,/g, ' '],
    [/\\;/g, ' '],
    [/\\left|\\right/g, '']
  ];
  for (const [re, rep] of sym) s = s.replace(re, rep);
  // Escape HTML first before adding <sup> / <sub>
  s = esc(s);
  s = s.replace(/\^\{([^{}]+)\}/g, '<sup>$1</sup>');
  s = s.replace(/\^([A-Za-z0-9+\-]+)/g, '<sup>$1</sup>');
  s = s.replace(/_\{([^{}]+)\}/g, '<sub>$1</sub>');
  s = s.replace(/_([A-Za-z0-9]+)/g, (m, sub, off, str) => {
    // Keep snake_case identifiers like RRF_Score, TSR_all, TSR_cond untouched
    const prev = off > 0 ? str[off - 1] : '';
    if (/[A-Z]{2,}|[a-z]{2,}/.test(str.slice(Math.max(0, off - 4), off)) && sub.length > 1) return m;
    if (prev === '\\') return m;
    return `<sub>${sub}</sub>`;
  });
  return s.replace(/\s+/g, ' ').trim();
}

function renderInline(raw) {
  const placeholders = [];
  const hold = (html) => {
    const idx = placeholders.length;
    placeholders.push(html);
    return `\u0000H${idx}\u0000`;
  };

  let s = String(raw ?? '');

  // 1. Protect inline code `...`
  s = s.replace(/`([^`\n]+)`/g, (_, code) => hold(`<code>${esc(code)}</code>`));

  // 2. Inline math $...$ (single line, not $$)
  s = s.replace(/(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g, (_, expr) => hold(`<span class="math">${texToHtml(expr)}</span>`));

  // 3. Links [label](href)
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const cleanHref = href.trim();
    const mapped = LINK_MAP.get(cleanHref);
    if (mapped) {
      const display = cleanHref.endsWith('00_总索引.md') && !label.includes('冲刺')
        ? `${label}（冲刺总本）`
        : label;
      return hold(`<a href="${esc(mapped)}">${renderInlineTextOnly(display, placeholders)}</a>`);
    }
    if (cleanHref.startsWith('#/e/')) {
      return hold(`<a href="../../${esc(cleanHref)}">${renderInlineTextOnly(label, placeholders)}</a>`);
    }
    if (/^https?:\/\//i.test(cleanHref)) {
      return hold(`<a href="${esc(cleanHref)}" target="_blank" rel="noopener">${renderInlineTextOnly(label, placeholders)} ↗</a>`);
    }
    if (cleanHref.startsWith('#')) {
      return hold(`<a href="${esc(cleanHref)}">${renderInlineTextOnly(label, placeholders)}</a>`);
    }
    return hold(`<span class="doc-ref" title="本地完整版参考文档：${esc(cleanHref)}">${renderInlineTextOnly(label, placeholders)}</span>`);
  });

  // 4. Escape remaining HTML
  s = esc(s);

  // 5. Bold **...**
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');

  // 6. Restore placeholders
  s = s.replace(/\u0000H(\d+)\u0000/g, (_, idx) => placeholders[Number(idx)]);
  return s;
}

function renderInlineTextOnly(label, placeholders) {
  let t = esc(label);
  t = t.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\u0000H(\d+)\u0000/g, (_, idx) => placeholders[Number(idx)]);
  return t;
}

function splitTableCells(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (ch === '`') inCode = !inCode;
    if (ch === '|' && !inCode) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function resolveImgSrc(rawSrc, outDir) {
  const clean = rawSrc.trim().replace(/\\/g, '/');
  const baseName = path.basename(clean);
  const stem = baseName.replace(/\.(png|jpg|jpeg|webp|svg)$/i, '');
  const svgRel = `images/${stem}.svg`;
  if (fs.existsSync(path.join(outDir, svgRel))) return svgRel;
  const origRel = `images/${baseName}`;
  if (fs.existsSync(path.join(outDir, origRel))) return origRel;
  return clean;
}

function classifyH3(text) {
  if (/^高压\s*\d+/.test(text)) {
    return { cls: 'h3-qa', pill: '<span class="pill pill-qa">高压反杀</span>' };
  }
  if (/先懂再背|设计推演/.test(text)) {
    return { cls: 'h3-walk', pill: '<span class="pill pill-walk">先懂再背</span>' };
  }
  if (/高频追问|连环追问/.test(text)) {
    return { cls: 'h3-qa', pill: '<span class="pill pill-qa">高频追问</span>' };
  }
  return { cls: 'h3-std', pill: '' };
}

function shortTocLabel(text) {
  const plain = text.replace(/`([^`]+)`/g, '$1').replace(/\*\*/g, '').replace(/（[^）]*）$/, '').trim();
  return plain.length > 22 ? plain.slice(0, 21) + '…' : plain;
}

function parseMarkdownToHandbook(md, cfg, outDir) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const state = {
    h3Count: 0,
    mmCount: 0,
    chkCount: 0,
    slug: cfg.slug,
    outDir
  };

  // Split into intro (before first ##) and sections (each starting with ##)
  const introLines = [];
  const sections = [];
  let curSec = null;
  let inFence = false;
  let droppedH1 = false;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    }
    if (!inFence && !droppedH1 && /^#\s+/.test(line)) {
      droppedH1 = true;
      continue;
    }
    if (!inFence && /^##\s+(.+)$/.test(line)) {
      const m = /^##\s+(.+)$/.exec(line);
      curSec = { title: m[1].trim(), lines: [] };
      sections.push(curSec);
      continue;
    }
    if (curSec) curSec.lines.push(line);
    else introLines.push(line);
  }

  function renderBlocks(blkLines) {
    const out = [];
    let i = 0;

    while (i < blkLines.length) {
      const line = blkLines[i];
      const trimmed = line.trim();

      if (!trimmed || /^(?:---+|___+|\*\*\*+)\s*$/.test(trimmed)) {
        i++;
        continue;
      }

      // Fenced code / mermaid
      const fenceM = /^\s*```([^\s`]*)/.exec(line);
      if (fenceM) {
        const lang = (fenceM[1] || '').toLowerCase();
        const buf = [];
        i++;
        while (i < blkLines.length && !/^\s*```\s*$/.test(blkLines[i])) {
          buf.push(blkLines[i]);
          i++;
        }
        if (i < blkLines.length) i++;
        if (lang === 'mermaid') {
          state.mmCount++;
          out.push(
            `<figure class="mmf"><div class="sc mm" tabindex="0" role="button" aria-pressed="false" title="点击切换放大/适应宽度"><div class="mermaid">${esc(buf.join('\n'))}</div></div><figcaption>交互流程图 #${state.mmCount}<span class="zh">点图切换放大 / 手机可左右滑动</span></figcaption></figure>`
          );
        } else {
          out.push(`<pre class="code-blk"><code>${esc(buf.join('\n'))}</code></pre>`);
        }
        continue;
      }

      // Display math $$ ... $$
      if (/^\s*\$\$/.test(line)) {
        const single = /^\s*\$\$(.+)\$\$\s*$/.exec(line);
        if (single) {
          out.push(`<div class="math-blk">${texToHtml(single[1])}</div>`);
          i++;
          continue;
        }
        const buf = [];
        const firstRem = line.replace(/^\s*\$\$/, '').trim();
        if (firstRem) buf.push(firstRem);
        i++;
        while (i < blkLines.length && !/\$\$\s*$/.test(blkLines[i])) {
          buf.push(blkLines[i]);
          i++;
        }
        if (i < blkLines.length) {
          const lastRem = blkLines[i].replace(/\$\$\s*$/, '').trim();
          if (lastRem) buf.push(lastRem);
          i++;
        }
        out.push(`<div class="math-blk">${texToHtml(buf.join(' '))}</div>`);
        continue;
      }

      // <details> ... </details>
      if (/^\s*<details\b/i.test(line)) {
        const buf = [];
        i++;
        while (i < blkLines.length && !/^\s*<\/details>/i.test(blkLines[i])) {
          buf.push(blkLines[i]);
          i++;
        }
        if (i < blkLines.length) i++;
        let summaryText = '点击展开核对采分点';
        const bodyLines = [];
        for (const dl of buf) {
          const sm = /^\s*<summary[^>]*>([\s\S]*?)<\/summary>\s*$/i.exec(dl);
          if (sm) {
            summaryText = sm[1].trim();
          } else {
            bodyLines.push(dl);
          }
        }
        const innerHtml = renderBlocks(bodyLines);
        out.push(
          `<details class="quiz-ans"><summary>${renderInline(summaryText)}</summary><div class="quiz-ans-body">${innerHtml}</div></details>`
        );
        continue;
      }

      // Standalone image ![alt](src)
      const imgM = /^\s*!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(line);
      if (imgM) {
        const alt = imgM[1].trim();
        const resolved = resolveImgSrc(imgM[2], state.outDir);
        out.push(
          `<figure class="archf"><a class="arch-link" href="${esc(resolved)}" target="_blank" rel="noopener" title="新标签页打开高清原图"><img src="${esc(resolved)}" alt="${esc(alt)}" loading="lazy"></a><figcaption>${esc(alt || path.basename(resolved))}<span class="zh">点击图片在新窗口查看高清矢量大图</span></figcaption></figure>`
        );
        i++;
        continue;
      }

      // Headings ### and ####
      const h3M = /^###\s+(.+)$/.exec(trimmed);
      if (h3M) {
        state.h3Count++;
        const rawT = h3M[1].trim();
        const { cls, pill } = classifyH3(rawT);
        out.push(`<h3 id="h3-${state.h3Count}" class="${cls}">${pill}${renderInline(rawT)}</h3>`);
        i++;
        continue;
      }
      const h4M = /^####+\s+(.+)$/.exec(trimmed);
      if (h4M) {
        out.push(`<h4 class="h4">${renderInline(h4M[1].trim())}</h4>`);
        i++;
        continue;
      }

      // Blockquote > ...
      if (/^\s*>\s?/.test(line)) {
        const qLines = [];
        while (i < blkLines.length && /^\s*>\s?/.test(blkLines[i])) {
          qLines.push(blkLines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        out.push(renderQuoteBlock(qLines));
        continue;
      }

      // Pipe table
      if (/^\s*\|/.test(line) && i + 1 < blkLines.length && /^\s*\|[\s:|\-]+\|?\s*$/.test(blkLines[i + 1])) {
        const tblLines = [];
        while (i < blkLines.length && /^\s*\|/.test(blkLines[i])) {
          tblLines.push(blkLines[i]);
          i++;
        }
        out.push(renderTable(tblLines));
        continue;
      }

      // Lists (checkboxes, unordered, ordered) with indentation support
      if (isListStart(line)) {
        const { html, nextIdx } = parseList(blkLines, i);
        out.push(html);
        i = nextIdx;
        continue;
      }

      // Plain paragraph
      const pLines = [];
      while (
        i < blkLines.length &&
        blkLines[i].trim() !== '' &&
        !/^(?:---+|___+|\*\*\*+)\s*$/.test(blkLines[i].trim()) &&
        !/^\s*```/.test(blkLines[i]) &&
        !/^\s*\$\$/.test(blkLines[i]) &&
        !/^\s*<details\b/i.test(blkLines[i]) &&
        !/^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(blkLines[i]) &&
        !/^###/.test(blkLines[i].trim()) &&
        !/^\s*>\s?/.test(blkLines[i]) &&
        !( /^\s*\|/.test(blkLines[i]) && i + 1 < blkLines.length && /^\s*\|[\s:|\-]+\|?\s*$/.test(blkLines[i + 1]) ) &&
        !isListStart(blkLines[i])
      ) {
        pLines.push(blkLines[i].trim());
        i++;
      }
      if (pLines.length) {
        out.push(`<p class="tx">${renderInline(pLines.join(' '))}</p>`);
      }
    }
    return out.join('');
  }

  function renderQuoteBlock(qLines) {
    const nonEmpty = qLines.filter((l) => l.trim() !== '');
    if (!nonEmpty.length) return '';
    const first = nonEmpty[0].trim();

    // 1. Resume quote (.rb)
    const rbM = /^\*\*(简历原文|对应简历关键词)\*\*[：:]\s*(.*)$/.exec(first);
    if (rbM) {
      const rest = [rbM[2], ...nonEmpty.slice(1).map((x) => x.trim())].filter(Boolean).join(' ');
      return `<blockquote class="rb"><span>${esc(rbM[1])}</span>${renderInline(rest)}</blockquote>`;
    }

    // 2. Interviewer question (.interviewer)
    const ivM = /^\*\*(面试官发问|面试官)\*\*[：:]\s*(.*)$/.exec(first);
    if (ivM) {
      const rest = [ivM[2], ...nonEmpty.slice(1).map((x) => x.trim())].filter(Boolean).join(' ');
      return `<blockquote class="interviewer"><strong>${esc(ivM[1])}</strong>：${renderInline(rest)}</blockquote>`;
    }

    // 3. Quiz box (.quiz-box)
    if (/^\*\*学完就测/.test(first)) {
      const hd = renderInline(first);
      const qItems = [];
      for (const l of nonEmpty.slice(1)) {
        const t = l.trim();
        const om = /^\d+\.\s+(.*)$/.exec(t);
        if (om) qItems.push(`<li>${renderInline(om[1])}</li>`);
        else if (qItems.length) qItems[qItems.length - 1] = qItems[qItems.length - 1].replace(/<\/li>$/, ' ' + renderInline(t) + '</li>');
      }
      return `<div class="quiz-box"><div class="quiz-hd">${hd}</div><ol>${qItems.join('')}</ol></div>`;
    }

    // 4. Oral speech blockquote (.oral) — blurrable for脱稿练嘴!
    if (/^[「“]/.test(first) || /^\*\*【脱稿背诵】\*\*/.test(first) || /^\*\*面试\s*1\s*分钟口述模板/.test(first)) {
      // Split into paragraphs separated by blank lines
      const paras = [];
      let buf = [];
      for (const l of qLines) {
        if (l.trim() === '') {
          if (buf.length) {
            paras.push(buf.join(' '));
            buf = [];
          }
        } else {
          buf.push(l.trim());
        }
      }
      if (buf.length) paras.push(buf.join(' '));
      return `<blockquote class="oral">${paras.map((p) => `<p>${renderInline(p)}</p>`).join('')}</blockquote>`;
    }

    // 5. General callout (.callout)
    const inner = renderCalloutInner(qLines);
    return `<div class="callout">${inner}</div>`;
  }

  function renderCalloutInner(qLines) {
    const out = [];
    let i = 0;
    while (i < qLines.length) {
      const t = qLines[i].trim();
      if (!t) {
        i++;
        continue;
      }
      if (/^[-*]\s+/.test(t)) {
        const items = [];
        while (i < qLines.length && /^\s*[-*]\s+/.test(qLines[i])) {
          items.push(qLines[i].replace(/^\s*[-*]\s+/, '').trim());
          i++;
        }
        out.push(`<ul>${items.map((x) => `<li>${renderInline(x)}</li>`).join('')}</ul>`);
        continue;
      }
      const pBuf = [];
      while (i < qLines.length && qLines[i].trim() !== '' && !/^\s*[-*]\s+/.test(qLines[i])) {
        pBuf.push(qLines[i].trim());
        i++;
      }
      if (pBuf.length) out.push(`<p>${renderInline(pBuf.join(' '))}</p>`);
    }
    return out.join('');
  }

  function renderTable(tblLines) {
    const rows = tblLines.map(splitTableCells);
    const isSep = (r) => r.every((c) => /^:?-{2,}:?$/.test(c));
    const head = rows[0];
    const body = rows.slice(1).filter((r) => !isSep(r));
    return (
      `<div class="tw"><table><thead><tr>${head.map((c) => `<th>${renderInline(c)}</th>`).join('')}</tr></thead>` +
      `<tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    );
  }

  function getIndent(line) {
    const m = /^(\s*)/.exec(line);
    return m ? m[1].replace(/\t/g, '  ').length : 0;
  }

  function listMarker(line) {
    const mChk = /^(\s*)[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (mChk) return { kind: 'chk', indent: mChk[1].replace(/\t/g, '  ').length, checked: mChk[2].toLowerCase() === 'x', text: mChk[3] };
    const mUl = /^(\s*)[-*]\s+(.*)$/.exec(line);
    if (mUl) return { kind: 'ul', indent: mUl[1].replace(/\t/g, '  ').length, text: mUl[2] };
    const mOl = /^(\s*)\d+\.\s+(.*)$/.exec(line);
    if (mOl) return { kind: 'ol', indent: mOl[1].replace(/\t/g, '  ').length, text: mOl[2] };
    return null;
  }

  function isListStart(line) {
    return listMarker(line) !== null;
  }

  function parseList(allLines, startIdx) {
    const first = listMarker(allLines[startIdx]);
    const baseIndent = first.indent;
    const listKind = first.kind;
    const items = [];
    let i = startIdx;

    while (i < allLines.length) {
      const m = listMarker(allLines[i]);
      if (!m || m.indent !== baseIndent || m.kind !== listKind) break;
      const headText = m.text;
      const checked = m.checked;
      i++;
      const childLines = [];
      while (i < allLines.length) {
        const nxt = allLines[i];
        if (nxt.trim() === '') {
          // Look ahead to see if next non-blank line belongs to this item (indented > baseIndent)
          let look = i + 1;
          while (look < allLines.length && allLines[look].trim() === '') look++;
          if (look < allLines.length && getIndent(allLines[look]) > baseIndent) {
            childLines.push('');
            i++;
            continue;
          }
          break;
        }
        const nm = listMarker(nxt);
        if (nm && nm.indent <= baseIndent) break;
        const ind = getIndent(nxt);
        if (ind > baseIndent) {
          // Strip common indentation (at least baseIndent + 2)
          const strip = Math.min(ind, baseIndent + 2);
          childLines.push(nxt.slice(strip));
          i++;
        } else {
          break;
        }
      }

      if (listKind === 'chk') {
        state.chkCount++;
        const chkAttr = `${state.slug}-${state.chkCount}`;
        const childHtml = childLines.length ? renderBlocks(childLines) : '';
        items.push(
          `<li class="chk-li"><label class="chk-item"><input type="checkbox" data-chk="${esc(chkAttr)}"${checked ? ' checked' : ''}><span class="chk-txt">${renderInline(headText)}</span></label>${childHtml}</li>`
        );
      } else {
        // Dedent childLines cleanly by minimum non-empty leading indent
        const minChildIndent = childLines
          .filter((l) => l.trim() !== '')
          .reduce((acc, l) => Math.min(acc, getIndent(l)), Infinity);
        const normChildren =
          minChildIndent > 0 && minChildIndent < Infinity
            ? childLines.map((l) => (l.trim() === '' ? '' : l.slice(minChildIndent)))
            : childLines;
        const childHtml = normChildren.length ? renderBlocks(normChildren) : '';
        items.push(`<li><div class="li-head">${renderInline(headText)}</div>${childHtml}</li>`);
      }
    }

    if (listKind === 'chk') {
      return { html: `<ul class="md-list chk-list">${items.join('')}</ul>`, nextIdx: i };
    }
    const tag = listKind === 'ol' ? 'ol' : 'ul';
    return { html: `<${tag} class="md-list">${items.join('')}</${tag}>`, nextIdx: i };
  }

  const introHtml = renderBlocks(introLines);
  const tocItems = [];
  const sectionHtmls = sections.map((sec, idx) => {
    const code = String(idx).padStart(2, '0');
    const secId = `sec-${idx}`;
    tocItems.push({ id: secId, code, label: shortTocLabel(sec.title) });
    const body = renderBlocks(sec.lines);
    return `<section id="${secId}" class="bl"><h2><i>${code}</i>${renderInline(sec.title)}</h2>${body}</section>`;
  });

  return {
    introHtml,
    bodyHtml: sectionHtmls.join(''),
    tocItems,
    stats: { sections: sections.length, h3: state.h3Count, mermaid: state.mmCount, checkboxes: state.chkCount }
  };
}

// Shared CSS & JS shell (faithful to the polished handbook design)
const SHARED_CSS = `:root{color-scheme:light;--bg:#f6f5f1;--sf:#fff;--sf2:#f7f6f2;--sf3:#eeede7;--ln:#e7e5de;--ln2:#d7d5cc;--tx:#1c1b18;--tx2:#46443e;--mu:#6f6c62;--ac:#3553d1;--aci:#2a43ad;--acs:#eff2fd;--acl:#cdd6f7;--ok:#2a7d40;--oks:#edf7ef;--okl:#c7e6cf;--wa:#b25a00;--was:#fdf4e7;--wal:#f2d7b0;--bd:#c43d3d;--bds:#fcf0ef;--bdl:#f2cdca;--sh:0 1px 2px rgba(28,27,24,.04),0 10px 28px -14px rgba(28,27,24,.16)}
:root[data-theme=dark]{color-scheme:dark;--bg:#131416;--sf:#18191c;--sf2:#1d1e22;--sf3:#25272c;--ln:#2a2c31;--ln2:#3a3d44;--tx:#ecebe7;--tx2:#c8c6c0;--mu:#8e8c86;--ac:#8aa0ff;--aci:#a9b8ff;--acs:rgba(138,160,255,.12);--acl:rgba(138,160,255,.32);--ok:#62c27b;--oks:rgba(98,194,123,.11);--okl:rgba(98,194,123,.3);--wa:#f0a24c;--was:rgba(240,162,76,.11);--wal:rgba(240,162,76,.3);--bd:#ff7b72;--bds:rgba(255,123,114,.1);--bdl:rgba(255,123,114,.3);--sh:0 1px 2px rgba(0,0,0,.3),0 10px 28px -14px rgba(0,0,0,.6)}
@media(prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;--bg:#131416;--sf:#18191c;--sf2:#1d1e22;--sf3:#25272c;--ln:#2a2c31;--ln2:#3a3d44;--tx:#ecebe7;--tx2:#c8c6c0;--mu:#8e8c86;--ac:#8aa0ff;--aci:#a9b8ff;--acs:rgba(138,160,255,.12);--acl:rgba(138,160,255,.32);--ok:#62c27b;--oks:rgba(98,194,123,.11);--okl:rgba(98,194,123,.3);--wa:#f0a24c;--was:rgba(240,162,76,.11);--wal:rgba(240,162,76,.3);--bd:#ff7b72;--bds:rgba(255,123,114,.1);--bdl:rgba(255,123,114,.3);--sh:0 1px 2px rgba(0,0,0,.3),0 10px 28px -14px rgba(0,0,0,.6)}}
:root[data-font=sm] body{font-size:14.5px}
:root[data-font=lg] body{font-size:16.8px}
:root[data-font=xl] body{font-size:18px}
*{box-sizing:border-box}html{scroll-padding-top:70px}
body{margin:0;font:15.5px/1.75 "Inter","PingFang SC","HarmonyOS Sans SC","Microsoft YaHei UI","Microsoft YaHei","Noto Sans SC",system-ui,sans-serif;background:var(--bg);color:var(--tx);-webkit-font-smoothing:antialiased}
a{color:var(--ac);text-decoration:none}a:hover{text-decoration:underline}
code{font-family:"JetBrains Mono","Cascadia Code",ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.88em;background:var(--sf3);color:var(--tx);padding:1px 5px;border-radius:5px}
.math{font-family:"JetBrains Mono","Cascadia Code",ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.9em;color:var(--aci);font-weight:600}
.math-blk{margin:10px 0;padding:10px 16px;background:var(--sf2);border:1px solid var(--acl);border-left:4px solid var(--ac);border-radius:9px;font-family:"JetBrains Mono","Cascadia Code",ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.92rem;font-weight:600;color:var(--tx);overflow-x:auto}
.top{position:sticky;top:0;z-index:20;height:54px;display:flex;align-items:center;gap:14px;padding:0 16px;background:var(--sf);border-bottom:1px solid var(--ln)}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;color:var(--tx);white-space:nowrap}.brand:hover{text-decoration:none}.brand i{display:grid;place-items:center;width:26px;height:26px;border-radius:7px;background:#1d2433;color:#fff;font-style:normal;font-size:12px}
.tabs{display:flex;gap:2px;overflow-x:auto;scrollbar-width:none;flex:1;min-width:0}.tabs::-webkit-scrollbar{display:none}
.tabs a{display:flex;align-items:center;gap:6px;padding:5px 10px;border-radius:8px;color:var(--tx2);font-size:14px;font-weight:500;white-space:nowrap}.tabs a:hover{background:var(--sf3);text-decoration:none}.tabs a b{width:7px;height:7px;border-radius:50%}
.tabs a.on{background:var(--acs);color:var(--aci);border:1px solid var(--acl)}
.tg{border:1px solid var(--ln2);background:var(--sf2);color:var(--tx2);border-radius:8px;width:32px;height:30px;cursor:pointer;font-size:15px;flex:none}
.wrap{display:grid;grid-template-columns:268px minmax(0,1fr)}
.side{position:sticky;top:54px;height:calc(100vh - 54px);overflow-y:auto;border-right:1px solid var(--ln);background:var(--sf2);padding:16px 12px 28px;font-size:13.8px}
.side h4{margin:14px 10px 6px;font-size:11.5px;color:var(--mu);font-weight:700;letter-spacing:.05em;text-transform:uppercase}.side h4:first-child{margin-top:0}
.side a{display:flex;align-items:center;gap:8px;padding:5px 10px;border-radius:7px;color:var(--tx2);line-height:1.45}.side a:hover{background:var(--sf3);text-decoration:none}
.side a.on{background:var(--sf);color:var(--tx);font-weight:600;box-shadow:var(--sh)}
.side .toc a{padding:4px 10px 4px 12px;font-size:13px}.side .toc a.act{color:var(--ac);background:var(--acs);font-weight:600}
.side .toc-code{font-family:ui-monospace,monospace;font-size:11px;color:var(--mu);min-width:18px}
.side-find{margin:8px 4px 10px;display:flex;gap:6px}
.side-find input{width:100%;padding:6px 9px;border:1px solid var(--ln2);border-radius:8px;background:var(--sf);color:var(--tx);font-size:13px;outline:none}
.side-find input:focus{border-color:var(--ac)}
.side-btn{display:block;width:calc(100% - 8px);margin:8px 4px 0;padding:6px 10px;border:1px solid var(--acl);border-radius:8px;background:var(--acs);color:var(--aci);font-size:12.5px;font-weight:600;cursor:pointer;text-align:center}
.side-btn:hover{opacity:.9}
main{max-width:1020px;width:100%;margin:0 auto;padding:30px 36px 72px}
.mchips{display:none}
.hero h1{font-size:2rem;line-height:1.3;margin:.3em 0 .3em}
.lead{color:var(--tx2);margin:0;max-width:860px;font-size:15px}
.eyebrow{display:inline-block;font-size:12px;font-weight:600;color:var(--aci);background:var(--acs);border:1px solid var(--acl);border-radius:99px;padding:2px 11px}
.strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin-top:16px}
.kpi{background:var(--sf);border:1px solid var(--ln);border-radius:11px;padding:10px 12px;box-shadow:var(--sh)}
.kpi b{display:block;font-size:1.32rem;line-height:1.25;color:var(--ac);font-variant-numeric:tabular-nums}
.kpi small{color:var(--mu);font-size:12px;line-height:1.4;display:block;margin-top:2px}
.hero-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.hero-actions button,.hero-actions a{display:inline-flex;align-items:center;gap:6px;padding:6px 13px;border-radius:9px;font-size:13.5px;font-weight:600;cursor:pointer;border:1px solid var(--ln2);background:var(--sf);color:var(--tx)}
.hero-actions button.prim{background:var(--tx);color:var(--bg);border-color:var(--tx)}
.hero-actions a:hover,.hero-actions button:hover{text-decoration:none;opacity:.9}
section.bl{border-top:1px solid var(--ln);margin-top:34px;padding-top:28px}
section.bl h2{font-size:1.38rem;margin:0 0 12px;display:flex;align-items:center;gap:10px;line-height:1.35}
section.bl h2 i{font-style:normal;font-size:12px;font-family:ui-monospace,monospace;color:var(--ac);background:var(--acs);border:1px solid var(--acl);border-radius:6px;padding:1px 7px;flex:none}
section.bl h3{font-size:1.12rem;margin:26px 0 12px;padding:6px 12px;border-left:4px solid var(--ac);background:var(--sf2);border-radius:0 8px 8px 0;display:flex;align-items:center;flex-wrap:wrap;gap:8px}
section.bl h3.h3-walk{border-left-color:var(--ok)}
section.bl h3.h3-oral{border-left-color:var(--ac)}
section.bl h3.h3-tech{border-left-color:var(--wa)}
section.bl h3.h3-qa{border-left-color:var(--bd)}
.pill{font-size:11.5px;font-weight:700;border-radius:99px;padding:1px 9px;border:1px solid}
.pill-walk{background:var(--oks);color:var(--ok);border-color:var(--okl)}
.pill-oral{background:var(--acs);color:var(--aci);border-color:var(--acl)}
.pill-tech{background:var(--was);color:var(--wa);border-color:var(--wal)}
.pill-qa{background:var(--bds);color:var(--bd);border-color:var(--bdl)}
.h4{font-size:1rem;margin:20px 0 8px;color:var(--tx);font-weight:700}
.tx{color:var(--tx2);margin:0 0 12px;max-width:920px}
.rb{margin:10px 0 16px;padding:13px 16px;background:var(--acs);border:1px solid var(--acl);border-radius:12px;color:var(--tx);font-size:14.8px;line-height:1.75}
.rb span{display:inline-block;font-size:12px;font-weight:700;color:var(--aci);border:1px solid var(--acl);border-radius:99px;padding:0 9px;margin-right:8px;background:var(--sf)}
.oral{position:relative;margin:8px 0 14px;padding:12px 16px;background:var(--sf);border:1px solid var(--ln);border-left:4px solid var(--ac);border-radius:0 11px 11px 0;box-shadow:var(--sh);color:var(--tx);transition:border-color .15s}
.oral p{margin:0 0 8px;line-height:1.8}.oral p:last-child{margin-bottom:0}
body.oral-mask-on .oral:not(.revealed){cursor:pointer;user-select:none;border-left-color:var(--ok)}
body.oral-mask-on .oral:not(.revealed) p{filter:blur(7px);opacity:.32;pointer-events:none}
body.oral-mask-on .oral:not(.revealed)::after{content:"先自己脱稿口述 30 秒 · 点击展开核对口述稿";position:absolute;inset:0;display:grid;place-items:center;padding:8px 14px;text-align:center;font-size:13px;font-weight:700;color:var(--aci);background:color-mix(in srgb,var(--acs) 45%,transparent)}
.hero-actions button.on,.side-btn.on{background:var(--ok);color:#fff;border-color:var(--ok)}
.interviewer{margin:8px 0 10px;padding:10px 14px;background:var(--sf2);border:1px solid var(--ln);border-left:4px solid var(--wa);border-radius:0 10px 10px 0;color:var(--tx2);font-size:14.5px}
.callout{margin:10px 0 14px;padding:11px 15px;background:var(--was);border:1px solid var(--wal);border-radius:11px;color:var(--tx2);font-size:14.5px}
.callout p{margin:0 0 6px}.callout p:last-child{margin-bottom:0}
.callout ul{margin:4px 0 0;padding-left:20px}.callout li{margin:4px 0}
.quiz-box{margin:16px 0 8px;padding:13px 16px;background:var(--sf);border:1px solid var(--okl);border-left:4px solid var(--ok);border-radius:11px;box-shadow:var(--sh)}
.quiz-hd{font-weight:700;color:var(--ok);margin-bottom:6px;font-size:14.5px}
.quiz-box ol{margin:0;padding-left:20px;color:var(--tx)}.quiz-box li{margin:5px 0}
.quiz-ans{margin:0 0 18px;border:1px solid var(--ln);border-radius:10px;background:var(--sf2);overflow:hidden}
.quiz-ans summary{cursor:pointer;padding:8px 14px;font-size:13.5px;font-weight:600;color:var(--aci);background:var(--acs);list-style:none;display:flex;align-items:center;gap:8px;user-select:none}
.quiz-ans summary::before{content:"▸";transition:transform .15s}.quiz-ans[open] summary::before{transform:rotate(90deg)}
.quiz-ans-body{padding:12px 16px;border-top:1px solid var(--ln);font-size:14.3px;color:var(--tx2)}
.quiz-ans-body ol{margin:0;padding-left:20px}.quiz-ans-body li{margin:6px 0}
.md-list{margin:6px 0 14px;padding-left:22px;color:var(--tx2)}
.md-list li{margin:6px 0}.md-list .li-head{line-height:1.75}
.md-list .md-list{margin:6px 0 6px}
.chk-list{list-style:none;padding-left:0;display:grid;gap:8px}
.chk-li{margin:0!important;background:var(--sf);border:1px solid var(--ln);border-radius:10px;padding:10px 14px;box-shadow:var(--sh);transition:border-color .15s,background .15s}
.chk-li:has(input:checked){background:var(--oks);border-color:var(--okl)}
.chk-item{display:flex;align-items:flex-start;gap:10px;cursor:pointer;line-height:1.7}
.chk-item input[type=checkbox]{margin-top:5px;width:16px;height:16px;accent-color:var(--ok);flex:none;cursor:pointer}
.chk-item input:checked + .chk-txt{color:var(--mu);text-decoration:line-through}
.tw{overflow-x:auto;border:1px solid var(--ln);border-radius:12px;background:var(--sf);box-shadow:var(--sh);margin:12px 0 16px}
table{border-collapse:collapse;width:100%;font-size:13.8px}
th,td{padding:9px 12px;text-align:left;vertical-align:top;border-bottom:1px solid var(--ln);line-height:1.6}
th{background:var(--sf2);font-weight:700;color:var(--tx2);white-space:nowrap}
tr:last-child td{border-bottom:0}
td:first-child{font-weight:600;min-width:110px}
figure.mmf,figure.archf{margin:16px 0 22px;background:var(--sf);border:1px solid var(--ln);border-radius:16px;padding:14px;box-shadow:0 2px 4px rgba(15,23,42,.04),0 14px 32px -14px rgba(15,23,42,.16);transition:transform .16s ease,box-shadow .16s ease}
figure.archf:hover{box-shadow:0 4px 10px rgba(15,23,42,.06),0 18px 38px -12px rgba(37,99,235,.18)}
figure.mmf .sc{overflow-x:auto;background:#fafbfd;border:1px solid #e6ecf5;border-radius:12px;padding:16px 14px;cursor:zoom-in;text-align:center}
figure.mmf .sc.z{cursor:zoom-out}
figure.mmf .sc .mermaid svg{max-width:100%;height:auto}
figure.mmf .sc.z .mermaid svg{max-width:none;width:auto;min-width:120%}
figure.archf .arch-link{display:block;background:#fafbfd;border:1px solid #e6ecf5;border-radius:12px;padding:6px;overflow-x:auto}
figure.archf img{display:block;max-width:100%;height:auto;margin:0 auto;border-radius:9px}
figcaption{color:var(--mu);font-size:12.6px;margin-top:10px;padding:0 4px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px}
.zh{color:var(--aci);background:var(--acs);border:1px solid var(--acl);border-radius:99px;padding:1px 9px;font-size:11.5px;font-weight:600}
.code-blk{background:var(--sf2);border:1px solid var(--ln);border-radius:10px;padding:12px 14px;overflow-x:auto;font-size:13px;line-height:1.6}
.code-blk code{background:none;padding:0}
.doc-ref{display:inline-block;font-size:.9em;color:var(--tx2);background:var(--sf3);border:1px solid var(--ln2);border-radius:6px;padding:0 6px}
mark.hl{background:#ffe58f;color:#1c1b18;padding:0 2px;border-radius:3px}
footer{color:var(--mu);font-size:13px;border-top:1px solid var(--ln);margin-top:44px;padding-top:18px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px}
#backtop{position:fixed;right:18px;bottom:18px;z-index:30;width:40px;height:40px;border-radius:50%;border:1px solid var(--ln2);background:var(--sf);color:var(--tx2);font-size:17px;line-height:1;cursor:pointer;box-shadow:var(--sh);opacity:0;pointer-events:none;transition:opacity .15s}
#backtop.on{opacity:1;pointer-events:auto}
@media(max-width:960px){.wrap{grid-template-columns:minmax(0,1fr)}.side{display:none}main{padding:20px 16px 56px}
.mchips{display:flex;gap:6px;overflow-x:auto;position:sticky;top:54px;z-index:10;background:var(--bg);padding:8px 16px;margin:0 -16px 14px;border-bottom:1px solid var(--ln);scrollbar-width:none}
.mchips a{white-space:nowrap;font-size:12.8px;border:1px solid var(--ln);background:var(--sf);border-radius:99px;padding:3px 10px;color:var(--tx2)}
.hero h1{font-size:1.55rem}.top .brand span{display:none}.tw table{min-width:620px}}
@media print{.top,.side,.mchips,#backtop,.hero-actions{display:none}.wrap{display:block}details{display:block}}`;

const SHARED_JS = `function tgl(){
  var r=document.documentElement,d=r.dataset.theme||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'),n=d==='dark'?'light':'dark';
  r.dataset.theme=n;try{localStorage.setItem('iv8-theme',n)}catch(e){}
}
function toggleAllQuizzes(forceOpen){
  var ds=[].slice.call(document.querySelectorAll('details.quiz-ans'));
  var allOpen=ds.every(function(d){return d.open});
  var next=(typeof forceOpen==='boolean')?forceOpen:!allOpen;
  ds.forEach(function(d){d.open=next});
  var b1=document.getElementById('quiz-toggle-btn'),b2=document.getElementById('side-quiz-btn');
  var txt=next?'收起全部自测采分点':'展开全部自测采分点';
  if(b1)b1.textContent=txt;if(b2)b2.textContent=txt;
}
function toggleOralMask(){
  var next=!document.body.classList.contains('oral-mask-on');
  document.body.classList.toggle('oral-mask-on',next);
  [].slice.call(document.querySelectorAll('.oral.revealed')).forEach(function(el){el.classList.remove('revealed')});
  var txt=next?'口述遮挡：已开启（点单块核对）':'遮挡口述稿（脱稿练嘴）';
  var b1=document.getElementById('oral-mask-btn'),b2=document.getElementById('side-oral-btn');
  [b1,b2].forEach(function(b){if(b){b.textContent=txt;b.classList.toggle('on',next);b.setAttribute('aria-pressed',next?'true':'false')}});
}
(function(){
  document.addEventListener('click',function(e){
    if(!document.body.classList.contains('oral-mask-on'))return;
    var o=e.target.closest('.oral');
    if(o&&!o.classList.contains('revealed'))o.classList.add('revealed');
  });
  [].slice.call(document.querySelectorAll('input[type=checkbox][data-chk]')).forEach(function(cb){
    var key='iv8-chk-'+cb.getAttribute('data-chk');
    try{var saved=localStorage.getItem(key);if(saved==='1')cb.checked=true;else if(saved==='0')cb.checked=false}catch(e){}
    cb.addEventListener('change',function(){try{localStorage.setItem(key,cb.checked?'1':'0')}catch(e){}});
  });
  var L=[].slice.call(document.querySelectorAll('.toc a'));
  if(L.length&&('IntersectionObserver'in window)){
    var m={};L.forEach(function(a){m[a.getAttribute('href').slice(1)]=a});
    var o=new IntersectionObserver(function(es){
      es.forEach(function(e){
        if(e.isIntersecting){
          L.forEach(function(a){a.classList.remove('act')});
          var a=m[e.target.id];if(a)a.classList.add('act');
        }
      });
    },{rootMargin:'-64px 0px -72% 0px'});
    Object.keys(m).forEach(function(k){var s=document.getElementById(k);if(s)o.observe(s)});
  }
  var bt=document.getElementById('backtop');
  if(bt){
    window.addEventListener('scroll',function(){bt.classList.toggle('on',window.scrollY>420)},{passive:true});
    bt.addEventListener('click',function(){window.scrollTo({top:0,behavior:'smooth'})});
  }
  function toggleZoom(box){
    var z=box.classList.toggle('z');
    box.setAttribute('aria-pressed',z?'true':'false');
  }
  document.addEventListener('click',function(e){
    var box=e.target.closest('figure.mmf .sc.mm');
    if(box)toggleZoom(box);
  });
  document.addEventListener('keydown',function(e){
    if(e.key!=='Enter'&&e.key!==' ')return;
    var box=e.target.closest('figure.mmf .sc.mm');
    if(!box)return;
    e.preventDefault();
    toggleZoom(box);
  });
  var inp=document.getElementById('page-find');
  if(inp){
    var lastQ='',matches=[],curIdx=-1;
    function clearHL(){
      [].slice.call(document.querySelectorAll('mark.hl')).forEach(function(mk){
        mk.replaceWith(document.createTextNode(mk.textContent));
      });
    }
    function doSearch(q){
      clearHL();matches=[];curIdx=-1;lastQ=q;
      if(!q||q.length<2)return;
      var root=document.getElementById('main-content');
      var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{
        acceptNode:function(node){
          var p=node.parentElement;
          if(!p||p.closest('.mermaid,script,style,pre'))return NodeFilter.FILTER_REJECT;
          return node.nodeValue.toLowerCase().indexOf(q.toLowerCase())!==-1?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP;
        }
      });
      var nodes=[];while(w.nextNode())nodes.push(w.currentNode);
      var re=new RegExp('('+q.replace(/[.*+?^$()|[\\]\\\\]/g,'\\\\$&')+')','gi');
      nodes.forEach(function(tn){
        var frag=document.createDocumentFragment();
        var parts=tn.nodeValue.split(re);
        parts.forEach(function(part,idx){
          if(idx%2===1){var mk=document.createElement('mark');mk.className='hl';mk.textContent=part;frag.appendChild(mk);matches.push(mk)}
          else if(part){frag.appendChild(document.createTextNode(part))}
        });
        tn.parentNode.replaceChild(frag,tn);
      });
      if(matches.length){curIdx=0;matches[0].scrollIntoView({behavior:'smooth',block:'center'})}
    }
    inp.addEventListener('keydown',function(e){
      if(e.key==='Enter'){
        e.preventDefault();
        var q=inp.value.trim();
        if(q!==lastQ){doSearch(q)}
        else if(matches.length){curIdx=(curIdx+1)%matches.length;matches[curIdx].scrollIntoView({behavior:'smooth',block:'center'})}
      }else if(e.key==='Escape'){inp.value='';clearHL();lastQ='';matches=[]}
    });
  }
  var nodes=[].slice.call(document.querySelectorAll('.mermaid'));
  if(nodes.length&&window.mermaid){
    window.mermaid.initialize({
      startOnLoad:false,
      securityLevel:'strict',
      theme:'base',
      themeVariables:{
        primaryColor:'#eff6ff',primaryTextColor:'#0f172a',primaryBorderColor:'#60a5fa',
        lineColor:'#64748b',secondaryColor:'#f0fdf4',secondaryBorderColor:'#34d399',
        tertiaryColor:'#fffbeb',tertiaryBorderColor:'#fbbf24',clusterBkg:'#f8fafc',
        clusterBorder:'#cbd5e1',actorBkg:'#eff6ff',actorBorder:'#3b82f6',
        actorTextColor:'#0f172a',signalColor:'#334155',signalTextColor:'#0f172a',
        noteBkgColor:'#fefce8',noteBorderColor:'#facc15',noteTextColor:'#1e293b',
        fontFamily:'"Inter","PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif',
        fontSize:'13.5px'
      },
      flowchart:{useMaxWidth:true,curve:'basis',padding:14,nodeSpacing:36,rankSpacing:42},
      sequence:{useMaxWidth:true,wrap:true,actorMargin:42,messageMargin:34},
      er:{useMaxWidth:true},
      fontFamily:'"Inter","PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif'
    });
    window.mermaid.run({nodes:nodes}).catch(function(err){console.error('Mermaid render error:',err)});
  }
})();`;

function buildPageHtml(cfg, parsed) {
  const navLinks = HANDBOOKS.map(
    (h) => `<a class="${h.slug === cfg.slug ? 'on' : ''}" href="../${h.slug}/">${esc(h.navLabel)}</a>`
  ).join('');

  const tocHtml = parsed.tocItems
    .map((t) => `<a href="#${t.id}"><span class="toc-code">${t.code}</span>${esc(t.label)}</a>`)
    .join('');

  const mchipsHtml = parsed.tocItems
    .map((t) => `<a href="#${t.id}">${esc(t.label)}</a>`)
    .join('');

  const kpiHtml = cfg.kpis
    .map(([v, s]) => `<div class="kpi"><b>${esc(v)}</b><small>${esc(s)}</small></div>`)
    .join('');

  const extraHeroBtn = cfg.slug === 'handbook-methodology'
    ? '<a href="../../#/e/kb-method-overview">主站 6 篇深度专题 →</a>'
    : '<a href="../handbook-methodology/">通用工程方法论 →</a>';

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title>${esc(cfg.title)}</title>
  <meta name="description" content="${esc(cfg.description)}">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${esc(cfg.ogTitle)}">
  <meta property="og:description" content="${esc(cfg.description)}">
  <meta property="og:url" content="https://guichena.github.io/notes-58c0/project/${cfg.slug}/">
  <link rel="canonical" href="https://guichena.github.io/notes-58c0/project/${cfg.slug}/">
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%231d2433'/%3E%3Cpath d='M22 20 12 32l10 12M42 20l10 12-10 12M36 16l-8 32' fill='none' stroke='%23fff' stroke-width='5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
  <script>try{var t=localStorage.getItem('iv8-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;var f=localStorage.getItem('iv8-font');if(f)document.documentElement.dataset.font=f}catch(e){}</script>
  <style>${SHARED_CSS}</style>
</head>
<body>
  <header class="top">
    <a class="brand" href="../../"><i>&lt;/&gt;</i><span>学习笔记</span></a>
    <nav class="tabs">
      <a href="../../#/"><b style="background:#1c1b18"></b>冲刺台</a>
      <a href="../../#/m/algo"><b style="background:#3553d1"></b>算法</a>
      <a href="../../#/m/code"><b style="background:#0f8a6c"></b>手撕</a>
      <a href="../../#/m/design"><b style="background:#d24a12"></b>场景</a>
      <a href="../../#/m/knowledge"><b style="background:#76520c"></b>考点</a>
      <a href="../../#/m/syntax"><b style="background:#0b7285"></b>语法</a>
      <a href="../../#/m/plan"><b style="background:#9a6a00"></b>策略</a>
      <a class="on" href="../">项目</a>
    </nav>
    <button class="tg" onclick="tgl()" aria-label="切换深色模式" title="切换深色模式">◐</button>
  </header>
  <div class="wrap">
    <aside class="side"><h4>面试精炼手册（6 本）</h4>${navLinks}<h4>页内定位</h4><div class="side-find"><input id="page-find" type="search" placeholder="输入关键词按回车跳转…" aria-label="页内搜索"></div><button type="button" class="side-btn" id="side-quiz-btn" onclick="toggleAllQuizzes()">展开全部自测采分点</button><button type="button" class="side-btn" id="side-oral-btn" aria-pressed="false" onclick="toggleOralMask()">遮挡口述稿（脱稿练嘴）</button><h4>本页目录</h4><div class="toc">${tocHtml}</div><h4>项目展示板</h4><a href="../">项目总览</a><a href="../manufacturing/">生产事件展示板</a><a href="../noteweave/">NoteWeave 展示板</a><h4>主站专题</h4><a href="../../#/e/kb-method-overview">方法论深度专题（6 篇）</a><a href="../../">← 返回学习笔记</a></aside>
    <main id="main-content">
      <nav class="mchips" aria-label="本页目录">${mchipsHtml}</nav>
      <div class="hero">
        <span class="eyebrow">${esc(cfg.eyebrow)}</span>
        <h1>${esc(cfg.h1)}</h1>
        <p class="lead">${esc(cfg.lead)}</p>
        <div class="strip">${kpiHtml}</div>
        <div class="hero-actions">
          <button type="button" class="prim" id="quiz-toggle-btn" onclick="toggleAllQuizzes()">展开全部自测采分点</button>
          <button type="button" id="oral-mask-btn" aria-pressed="false" onclick="toggleOralMask()">遮挡口述稿（脱稿练嘴）</button>
          ${extraHeroBtn}
          <a href="../">← 返回项目总览</a>
        </div>
      </div>
      ${parsed.introHtml}${parsed.bodyHtml}
      <footer>
        <span>© 2026 Guichena · 面试准备精炼手册</span>
        <span><a href="../">项目总览</a> · <a href="../../#/e/kb-method-overview">方法论专题</a> · <a href="../../">学习笔记</a></span>
      </footer>
    </main>
  </div>
  <button id="backtop" type="button" aria-label="回到顶部" title="回到顶部">↑</button>
  <script src="../../assets/vendor/mermaid.min.js"></script>
  <script>${SHARED_JS}</script>
</body>
</html>
`;
}

let hasError = false;
for (const cfg of HANDBOOKS) {
  if (!fs.existsSync(cfg.sourcePath)) {
    console.error('MISSING SOURCE:', cfg.sourcePath);
    hasError = true;
    continue;
  }
  const outDir = path.join(PROJECT_OUT, cfg.slug);
  fs.mkdirSync(outDir, { recursive: true });
  const md = fs.readFileSync(cfg.sourcePath, 'utf8');
  const parsed = parseMarkdownToHandbook(md, cfg, outDir);
  const html = buildPageHtml(cfg, parsed);
  const outPath = path.join(outDir, 'index.html');
  fs.writeFileSync(outPath, html, 'utf8');

  // Automated post-build checks on every handbook
  const imgs = [...html.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]);
  const missingImgs = imgs.filter((src) => !src.startsWith('http') && !fs.existsSync(path.join(outDir, src)));
  const rawMathLeak = /\\text\{|\\frac\{|\$\$/.test(html);
  const oralCount = (html.match(/class="oral"/g) || []).length;
  const quizCount = (html.match(/class="quiz-ans"/g) || []).length;
  const mmCount = (html.match(/class="mermaid"/g) || []).length;
  const rawMdLink = /\]\([^)]+\.md\)/.test(html);
  console.log(
    `BUILT ${cfg.slug}: ${(html.length / 1024).toFixed(1)}KB | secs=${parsed.stats.sections} | oral=${oralCount} | quiz=${quizCount} | mmd=${mmCount} | imgs=${imgs.length} (missing=${missingImgs.length}) | rawMath=${rawMathLeak} | rawMdLink=${rawMdLink}`
  );
  if (missingImgs.length) {
    console.error('  MISSING IMGS:', missingImgs);
    hasError = true;
  }
  if (rawMathLeak) {
    console.error('  RAW MATH LEAK in', cfg.slug);
    hasError = true;
  }
  if (rawMdLink) {
    console.error('  UNCONVERTED MD LINK in', cfg.slug);
    hasError = true;
  }
}

if (hasError) process.exit(1);
console.log('All 6 standalone handbooks built & verified cleanly!');
