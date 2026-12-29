/**
 * 实验过程记录 → 实验报告（纯函数，可单元测试，无 DOM 依赖）。
 *
 * 输入：state.journal（每一步操作 / 错误 / 失败 ping / 测验 / 通关记录）、
 *       state.student（姓名 / 班级 / 小组）、state.quiz、state.completed 等。
 * 输出：buildReport() 的结构化报告数据；renderReportHtml() 可直接导出的完整 HTML 报告。
 */

import { getScenarioMeta } from './scenarios.js';
import { TASKS, QUIZ } from './lessons.js';

/** 测验题对应的知识点（供报告里的“薄弱知识点”使用） */
export const QUIZ_TOPICS = {
  q1: '同网段 / 跨网段判断',
  q2: 'VLAN 隔离',
  q3: '网关与路由条件',
  q4: '最长前缀匹配',
  q5: '子网掩码误配',
  q6: '网络安全与职业规范',
};

export const REPORT_TYPES = {
  system: { label: '系统', cls: 'sys' },
  cable: { label: '连线', cls: 'cable' },
  config: { label: '配置', cls: 'config' },
  ping: { label: '测试', cls: 'ping' },
  terminal: { label: '终端', cls: 'term' },
  step: { label: '步骤', cls: 'step' },
  task: { label: '任务', cls: 'task' },
  quiz: { label: '测验', cls: 'quiz' },
  error: { label: '错误', cls: 'error' },
};

export function typeMeta(type) {
  return REPORT_TYPES[type] || { label: type || '记录', cls: 'sys' };
}

function pad(n, w = 2) {
  return String(n).padStart(w, '0');
}

export function fmtTime(t) {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function fmtDateTime(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${fmtTime(t)}`;
}

export function fmtDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return rest ? `${m} 分 ${rest} 秒` : `${m} 分钟`;
  const h = Math.floor(m / 60);
  return `${h} 小时 ${m % 60} 分`;
}

export function fmtElapsed(t, start) {
  const s = Math.max(0, Math.round((Number(t) - Number(start)) / 1000));
  return `+${Math.floor(s / 60)}:${pad(s % 60)}`;
}

export function safeFileName(name) {
  return String(name || '未填写')
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30) || '未填写';
}

export function reportStamp(t) {
  const d = new Date(t);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function scenarioTitle(sid) {
  try {
    return getScenarioMeta(sid)?.title || sid || '未知场景';
  } catch {
    return sid || '未知场景';
  }
}

/**
 * 构建结构化实验报告数据。
 * @param {object} state 应用状态（journal / student / quiz / completed）
 * @param {{ now?: number, url?: string }} [options]
 */
export function buildReport(state = {}, options = {}) {
  const now = options.now || Date.now();
  const journal = Array.isArray(state.journal) ? state.journal.filter((e) => e && typeof e.t === 'number') : [];
  const start = typeof state.journalStart === 'number' && state.journalStart > 0
    ? state.journalStart
    : (journal[0]?.t || now);
  const student = {
    name: String(state.student?.name || '').trim(),
    cls: String(state.student?.cls || '').trim(),
    group: String(state.student?.group || '').trim(),
  };
  const lastT = journal.length ? journal[journal.length - 1].t : now;
  const end = Math.max(now, lastT || now);

  // 总体统计
  const pingEntries = journal.filter((e) => e.type === 'ping');
  const pingOks = pingEntries.filter((e) => e.ok !== false).length;
  const pingFails = pingEntries.length - pingOks;
  const errorEntries = journal.filter((e) => e.ok === false);
  const typeCounts = {};
  for (const e of journal) typeCounts[e.type || 'system'] = (typeCounts[e.type || 'system'] || 0) + 1;

  // 分场景汇总（按首次出现的顺序）
  const scenarioMap = new Map();
  for (const e of journal) {
    const sid = e.sid || 'unknown';
    if (!scenarioMap.has(sid)) {
      scenarioMap.set(sid, {
        id: sid,
        title: scenarioTitle(sid),
        entries: [],
        errorCount: 0,
        pingOk: 0,
        pingFail: 0,
        firstT: e.t,
        lastT: e.t,
      });
    }
    const s = scenarioMap.get(sid);
    s.entries.push(e);
    s.lastT = e.t;
    if (e.ok === false) s.errorCount++;
    if (e.type === 'ping') {
      if (e.ok === false) s.pingFail++;
      else s.pingOk++;
    }
  }
  for (const s of scenarioMap.values()) {
    s.completed = !!state.completed?.[s.id];
    s.durationSec = Math.max(0, Math.round((s.lastT - s.firstT) / 1000));
  }
  const scenarios = [...scenarioMap.values()];

  // 薄弱知识点：ping 失败（按类别/原因）、测验答错、其他操作/输入错误
  const weakMap = new Map();
  for (const e of journal) {
    if (e.ok !== false) continue;
    const kind =
      e.type === 'ping' ? 'ping 失败' : e.type === 'quiz' ? '测验答错' : '操作 / 输入错误';
    const category = e.category || (e.type === 'ping' ? '连通性' : e.type === 'quiz' ? '测验' : '操作规范');
    const label = e.label || (e.type === 'ping' ? '连通性失败' : e.type === 'quiz' ? '测验题' : '操作错误');
    const key = `${kind}|${category}|${label}`;
    if (!weakMap.has(key)) {
      weakMap.set(key, {
        kind,
        category,
        label,
        count: 0,
        advice: '',
        latestDetail: '',
        scenarios: new Set(),
      });
    }
    const w = weakMap.get(key);
    w.count++;
    if (e.hint) w.advice = e.hint;
    if (e.detail) w.latestDetail = e.detail;
    if (e.sid) w.scenarios.add(scenarioTitle(e.sid));
  }
  const kindRank = (kind) => (kind === 'ping 失败' ? 0 : kind === '测验答错' ? 1 : 2);
  const weakPoints = [...weakMap.values()]
    .map((w) => ({ ...w, scenarios: [...w.scenarios] }))
    .sort((a, b) => b.count - a.count || kindRank(a.kind) - kindRank(b.kind) || a.label.localeCompare(b.label, 'zh'));

  // 波折与修复：同一场景、同一目标 IP 的多次 ping 尝试
  const pingMap = new Map();
  for (const e of pingEntries) {
    const sid = e.sid || 'unknown';
    const target = e.targetIp || e.target || '';
    const key = `${sid}|${target}`;
    if (!pingMap.has(key)) {
      pingMap.set(key, {
        scenarioId: sid,
        scenarioTitle: scenarioTitle(sid),
        target,
        from: e.fromName || '',
        attempts: 0,
        fails: 0,
        oks: 0,
        firstFail: null,
        lastFail: null,
        lastOk: false,
      });
    }
    const p = pingMap.get(key);
    p.attempts++;
    if (!p.from && e.fromName) p.from = e.fromName;
    if (e.ok === false) {
      p.fails++;
      if (!p.firstFail) p.firstFail = { label: e.label || '', reason: e.detail || e.text || '', hint: e.hint || '' };
      p.lastFail = { label: e.label || '', reason: e.detail || e.text || '', hint: e.hint || '' };
      p.lastOk = false;
    } else {
      p.oks++;
      p.lastOk = true;
    }
  }
  const struggles = [...pingMap.values()]
    .filter((p) => p.fails > 0)
    .map((p) => ({ ...p, resolved: p.lastOk, resolvedAfterFail: p.lastOk && p.fails > 0 }));

  // 任务达标情况
  const taskStates = TASKS.map((t) => ({ id: t.id, title: t.title, completed: !!state.completed?.[t.id] }));
  const completedTasks = taskStates.filter((t) => t.completed).length;

  // 测验
  const quizState = state.quiz || {};
  let quiz = null;
  if (quizState.submitted) {
    const answers = quizState.answers || {};
    const wrong = [];
    QUIZ.forEach((q, i) => {
      const chosen = answers[q.id];
      if (chosen !== q.answer) {
        wrong.push({
          no: i + 1,
          id: q.id,
          topic: QUIZ_TOPICS[q.id] || `第 ${i + 1} 题`,
          question: q.question,
          chosenText: chosen === null || chosen === undefined ? '未作答' : q.options[chosen] ?? '未作答',
          correctText: q.options[q.answer] ?? '',
          explanation: q.explanation || '',
          answered: chosen !== null && chosen !== undefined,
        });
      }
    });
    quiz = {
      submitted: true,
      score: Number(quizState.score) || 0,
      total: QUIZ.length,
      wrong,
    };
  }

  return {
    generatedAt: now,
    url: String(options.url || ''),
    student,
    experimentStart: start,
    experimentEnd: end,
    elapsedSec: Math.max(0, Math.round((end - start) / 1000)),
    overall: {
      entries: journal.length,
      errors: errorEntries.length,
      pings: pingEntries.length,
      pingOk: pingOks,
      pingFail: pingFails,
      typeCounts,
      tasksTotal: taskStates.length,
      completedTasks,
      scenariosVisited: scenarios.length,
    },
    scenarios,
    weakPoints,
    struggles,
    tasks: taskStates,
    quiz,
    journal,
  };
}

/* ------------------------------------------------------------------ */
/* HTML 实验报告（自包含、可离线打开、可直接打印 / 另存 PDF）              */
/* ------------------------------------------------------------------ */

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function reportCss() {
  return `
  :root { --navy:#0b305b; --blue:#0e7490; --ink:#1f2a37; --muted:#596b7e; --line:#d7e1ec; --bg:#f4f7fb; --ok:#15803d; --bad:#b91c1c; --warn:#b45309; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font-family:"Microsoft YaHei","PingFang SC","Hiragino Sans GB","Noto Sans CJK SC",Arial,sans-serif; font-size:13px; line-height:1.65; }
  .page { max-width: 1020px; margin: 0 auto; background:#fff; padding: 30px 38px 44px; }
  .toolbar { display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; background:#0b305b; color:#dceaf8; padding:10px 14px; border-radius:8px; margin-bottom:18px; font-size:12px; }
  .toolbar button { background:#1ea7e8; border:0; color:#04111e; font-weight:700; padding:8px 16px; border-radius:6px; cursor:pointer; font-size:13px; }
  .toolbar button:hover { background:#54c1f3; }
  h1 { font-size:26px; margin:6px 0 4px; color:var(--navy); letter-spacing:1px; }
  .sub { color:var(--blue); font-weight:700; font-size:15px; margin-bottom:2px; }
  .tiny { color:var(--muted); font-size:11.5px; }
  h2 { font-size:16px; color:var(--navy); margin:24px 0 8px; padding-bottom:4px; border-bottom:2px solid #1f6fb2; }
  h3 { font-size:14px; color:var(--blue); margin:18px 0 6px; }
  table { width:100%; border-collapse:collapse; margin:6px 0 10px; }
  th, td { border:1px solid var(--line); padding:6px 8px; vertical-align:top; text-align:left; word-break:break-word; }
  th { background:#0b305b; color:#fff; font-weight:700; }
  tr { page-break-inside: avoid; }
  .meta td { width:auto; }
  .meta td.k { background:#eef5fb; font-weight:700; width:110px; color:var(--navy); white-space:nowrap; }
  .cards { display:grid; grid-template-columns:repeat(6,1fr); gap:8px; margin:12px 0 4px; }
  .card { border:1px solid var(--line); border-radius:8px; padding:8px 10px; background:#fbfdff; }
  .card .n { font-size:20px; font-weight:800; color:var(--navy); line-height:1.25; }
  .card .l { font-size:11px; color:var(--muted); }
  .card.bad .n { color:var(--bad); }
  .card.ok .n { color:var(--ok); }
  .pill { display:inline-block; border-radius:10px; padding:1px 8px; font-size:11.5px; font-weight:700; white-space:nowrap; }
  .pill.ok { background:#e7f7ee; color:#14532d; }
  .pill.bad { background:#fdecec; color:#7f1d1d; }
  .pill.info { background:#e8f4fd; color:#0c4a6e; }
  .tag { display:inline-block; border-radius:6px; padding:1px 7px; font-size:11px; background:#eef3f9; color:#23405e; white-space:nowrap; }
  .tag.error { background:#fdecec; color:#991b1b; }
  .tag.ping { background:#e8f4fd; color:#075985; }
  .tag.config { background:#eefaf3; color:#166534; }
  .tag.task { background:#f3ecff; color:#5b21b6; }
  .tag.quiz { background:#fff7e6; color:#92400e; }
  .time { font-family:Consolas,"SFMono-Regular",Menlo,monospace; font-size:11.5px; color:#475569; white-space:nowrap; }
  .el { font-family:Consolas,"SFMono-Regular",Menlo,monospace; font-size:11px; color:#64748b; white-space:nowrap; }
  .rec { font-weight:600; }
  .detail { color:#475569; font-size:12px; margin-top:2px; }
  .hint { color:#92400e; font-size:12px; margin-top:2px; }
  .ok-text { color:var(--ok); font-weight:700; }
  .bad-text { color:var(--bad); font-weight:700; }
  .note { background:#eef5fb; border-left:4px solid #1f6fb2; padding:8px 12px; border-radius:0 6px 6px 0; color:#23405e; font-size:12.5px; margin:8px 0; }
  .entry-bad td { background:#fffafa; }
  .entry-ok td { background:#ffffff; }
  .muted { color:var(--muted); }
  .footer { margin-top:26px; padding-top:10px; border-top:1px solid var(--line); color:var(--muted); font-size:11.5px; }
  @media (max-width: 860px) {
    .page { padding:16px 12px 26px; }
    .cards { grid-template-columns:repeat(3,1fr); }
  }
  @media print {
    @page { size: A4; margin: 12mm 10mm; }
    body { background:#fff; font-size:11px; }
    .page { max-width:none; padding:0; }
    .toolbar, .no-print { display:none !important; }
    h1 { font-size:22px; }
    h2 { font-size:14px; margin-top:16px; }
    th { background:#0b305b !important; color:#fff !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .card, .pill, .tag, .note { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    a { color:inherit; text-decoration:none; }
  }
  `;
}

function resultPill(entry) {
  if (entry.type === 'ping') {
    return entry.ok === false
      ? '<span class="pill bad">✗ 不通</span>'
      : '<span class="pill ok">✓ 连通</span>';
  }
  if (entry.type === 'quiz') {
    return entry.ok === false ? '<span class="pill bad">✗ 答错</span>' : '<span class="pill info">已记录</span>';
  }
  if (entry.ok === false) return '<span class="pill bad">✗ 失败</span>';
  return '<span class="pill info">✓ 完成</span>';
}

function entryRow(entry, index, start) {
  const meta = typeMeta(entry.type);
  const details = [];
  if (entry.detail) details.push(`<div class="detail">${esc(entry.detail)}</div>`);
  if (entry.hint && entry.ok === false) details.push(`<div class="hint">建议：${esc(entry.hint)}</div>`);
  if (entry.code) details.push(`<div class="detail muted">原因码：${esc(entry.code)}</div>`);
  return `<tr class="${entry.ok === false ? 'entry-bad' : 'entry-ok'}">
    <td>${index}</td>
    <td class="time">${esc(fmtTime(entry.t))}</td>
    <td class="el">${esc(fmtElapsed(entry.t, start))}</td>
    <td><span class="tag ${meta.cls}">${esc(meta.label)}</span></td>
    <td>${resultPill(entry)}</td>
    <td><div class="rec">${esc(entry.text || '')}</div></td>
    <td>${details.join('') || '<span class="muted">—</span>'}</td>
  </tr>`;
}

/**
 * 生成完整、自包含的 HTML 实验报告。
 * @param {object} report buildReport() 的返回值
 */
export function renderReportHtml(report) {
  const r = report;
  const o = r.overall;
  const stu = r.student;
  const e = esc;
  const title = `实验报告 · ${stu.name || '未填写姓名'}`;

  const metaRows = [
    ['学生姓名', stu.name || '（未填写）'],
    ['班级 / 学号', stu.cls || '（未填写）'],
    ['小组', stu.group || '（未填写）'],
    ['实验时间', `${fmtDateTime(r.experimentStart)} ~ ${fmtDateTime(r.experimentEnd)}（用时 ${fmtDuration(r.elapsedSec)}）`],
    ['导出时间', fmtDateTime(r.generatedAt)],
    ['实验平台', '虚拟机房网络配置教学系统（3D）· 单文件离线 / 在线 HTTPS'],
    ['访问地址', r.url || '（本地离线文件）'],
  ]
    .map(([k, v]) => `<tr><td class="k">${e(k)}</td><td>${e(v)}</td></tr>`)
    .join('');

  const cards = `
    <div class="cards">
      <div class="card"><div class="n">${o.entries}</div><div class="l">记录步数</div></div>
      <div class="card ${o.errors ? 'bad' : ''}"><div class="n">${o.errors}</div><div class="l">错误 / 失败</div></div>
      <div class="card ok"><div class="n">${o.pingOk}</div><div class="l">ping 连通</div></div>
      <div class="card ${o.pingFail ? 'bad' : ''}"><div class="n">${o.pingFail}</div><div class="l">ping 不通</div></div>
      <div class="card"><div class="n">${o.completedTasks}/${o.tasksTotal}</div><div class="l">完成任务</div></div>
      <div class="card"><div class="n">${r.quiz ? `${r.quiz.score}/${r.quiz.total}` : '未测'}</div><div class="l">测验得分</div></div>
    </div>`;

  // 一、薄弱知识点
  let weakHtml = '';
  if (r.weakPoints.length) {
    weakHtml = `<table>
      <thead><tr><th style="width:88px">类型</th><th style="width:190px">知识点 / 现象</th><th style="width:52px">次数</th><th>主要表现与建议</th></tr></thead>
      <tbody>
      ${r.weakPoints
        .map((w) => {
          const extra = [];
          if (w.category && w.category !== w.label) extra.push(`分类：${e(w.category)}`);
          if (w.latestDetail) extra.push(`最近一次：${e(w.latestDetail)}`);
          if (w.advice) extra.push(`建议：${e(w.advice)}`);
          return `<tr>
            <td><span class="tag ${w.kind.includes('测验') ? 'quiz' : w.kind.includes('ping') ? 'ping' : 'error'}">${e(w.kind)}</span></td>
            <td><b>${e(w.label)}</b></td>
            <td style="text-align:center"><b>${w.count}</b></td>
            <td>${extra.join('<br>') || '<span class="muted">—</span>'}${w.scenarios?.length ? `<div class="detail muted">出现在：${e(w.scenarios.join('、'))}</div>` : ''}</td>
          </tr>`;
        })
        .join('')}
      </tbody>
    </table>`;
  } else {
    weakHtml = '<div class="note">本次实验未出现 ping 失败、测验答错或操作错误，配置与理解都比较到位。</div>';
  }

  // 二、波折与修复
  let struggleHtml = '';
  if (r.struggles.length) {
    struggleHtml = `<table>
      <thead><tr><th style="width:150px">场景</th><th>目标</th><th style="width:52px">尝试</th><th style="width:52px">失败</th><th>首次失败原因</th><th style="width:90px">最终结果</th></tr></thead>
      <tbody>
      ${r.struggles
        .map(
          (s) => `<tr>
            <td>${e(s.scenarioTitle)}</td>
            <td><span class="time">${e(s.target || '—')}</span>${s.from ? ` <span class="muted">（从 ${e(s.from)} 发起）</span>` : ''}</td>
            <td style="text-align:center">${s.attempts}</td>
            <td style="text-align:center">${s.fails}</td>
            <td>${e(s.firstFail?.label || '—')}${s.firstFail?.reason ? `<div class="detail">${e(s.firstFail.reason)}</div>` : ''}${s.firstFail?.hint ? `<div class="hint">建议：${e(s.firstFail.hint)}</div>` : ''}</td>
            <td>${s.resolved ? '<span class="pill ok">✓ 已连通</span>' : '<span class="pill bad">✗ 仍未通过</span>'}</td>
          </tr>`,
        )
        .join('')}
      </tbody>
    </table>
    <div class="note">“失败 → 修改 → 再测试 → 连通”的完整过程已逐条记录在下方时间线中，可据此看出排障思路与薄弱环节。</div>`;
  } else {
    struggleHtml = '<div class="note">本次实验过程中没有出现 ping 失败（或尚未进行 ping 测试）。</div>';
  }

  // 三、达标与测验
  const taskRows = r.tasks
    .map(
      (t) =>
        `<tr><td>${e(t.title)}</td><td>${t.completed ? '<span class="pill ok">✓ 已完成</span>' : '<span class="pill info">未完成</span>'}</td></tr>`,
    )
    .join('');
  let quizHtml = '';
  if (r.quiz) {
    const wrong = r.quiz.wrong.length
      ? `<h3>答错题目与解析</h3>
         <table>
           <thead><tr><th style="width:40px">题号</th><th style="width:150px">知识点</th><th>题目 / 你的答案 / 正确答案</th><th style="width:240px">解析</th></tr></thead>
           <tbody>
           ${r.quiz.wrong
             .map(
               (w) => `<tr>
                 <td>Q${w.no}</td>
                 <td><b>${e(w.topic)}</b></td>
                 <td>${e(w.question)}<div class="detail"><span class="bad-text">你的答案：</span>${e(w.chosenText)}</div><div class="detail"><span class="ok-text">正确答案：</span>${e(w.correctText)}</div></td>
                 <td>${e(w.explanation)}</td>
               </tr>`,
             )
             .join('')}
           </tbody>
         </table>`
      : '<div class="note">测验全部答对，掌握良好。</div>';
    quizHtml = `
      <h3>课后测验：${r.quiz.score} / ${r.quiz.total} 分</h3>
      ${wrong}`;
  } else {
    quizHtml = '<div class="note">尚未提交课后测验。</div>';
  }

  // 四、完整过程记录
  const timelineHtml = r.scenarios
    .map((s) => {
      const rows = s.entries.map((entry, i) => entryRow(entry, i + 1, r.experimentStart)).join('');
      return `<h3>${e(s.title)} <span class="muted" style="font-weight:400">· ${s.entries.length} 步 · 错误/失败 ${s.errorCount} 次${s.completed ? ' · ✓ 已完成' : ''}</span></h3>
        <table>
          <thead><tr>
            <th style="width:34px">#</th><th style="width:62px">时间</th><th style="width:44px">用时</th>
            <th style="width:56px">类型</th><th style="width:58px">结果</th><th>操作 / 现象</th><th style="width:210px">说明与建议</th>
          </tr></thead>
          <tbody>${rows || '<tr><td colspan="7" class="muted">暂无记录</td></tr>'}</tbody>
        </table>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title>
<style>${reportCss()}</style>
</head>
<body>
<div class="page">
  <div class="toolbar no-print">
    <span>实验报告已生成 · 可打印或另存为 PDF 交给老师；原始记录（含错误、失败 ping 与测验错题）均已保留。</span>
    <span><button type="button" onclick="window.print()">🖨 打印 / 另存为 PDF</button></span>
  </div>

  <h1>实验报告</h1>
  <div class="sub">虚拟机房网络配置教学系统（3D）· 网络连通性配置与排障</div>
  <div class="tiny">本报告自动记录实验的每一步操作、每一次错误与失败尝试，以及从“不通”到“连通”的修复过程，用于过程性评价与教学诊断。</div>

  <h2>基本信息</h2>
  <table class="meta"><tbody>${metaRows}</tbody></table>
  ${cards}

  <h2>一、薄弱知识点分析（供教师参考）</h2>
  ${weakHtml}

  <h2>二、实验中的波折与修复</h2>
  ${struggleHtml}

  <h2>三、达标情况与课后测验</h2>
  <table>
    <thead><tr><th>教学任务</th><th style="width:120px">状态</th></tr></thead>
    <tbody>${taskRows}</tbody>
  </table>
  ${quizHtml}

  <h2>四、完整实验过程记录（按场景，含错误与失败）</h2>
  ${timelineHtml || '<div class="note">暂无操作记录。</div>'}

  <div class="footer">
    本报告由“虚拟机房网络配置教学系统（3D）”自动生成于 ${e(fmtDateTime(r.generatedAt))}。
    记录内容包括：连线 / 断线、PC / 交换机 / 路由器配置、静态路由增删、ping 成功与失败（含失败阶段、原因码与建议）、
    终端命令、任务步骤完成与通关、测验提交与错题、以及输入校验等错误。仅用于教学与过程性评价。
  </div>
</div>
</body>
</html>`;

  return html;
}
