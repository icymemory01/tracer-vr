import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReport,
  renderReportHtml,
  fmtDuration,
  fmtElapsed,
  safeFileName,
  QUIZ_TOPICS,
} from '../src/core/report.js';
import { QUIZ } from '../src/core/lessons.js';

function sampleState() {
  const t0 = 1_000_000;
  return {
    journalStart: t0,
    student: { name: '张三', cls: '网络 2301 / 20230101', group: '第 3 组' },
    completed: { task3: true },
    quiz: {
      submitted: true,
      score: 5,
      answers: { q1: 1, q2: 0, q3: 2, q4: 2, q5: 1, q6: 2 },
    },
    journal: [
      { t: t0, sid: 'task3', type: 'system', ok: true, text: '开始实验：任务 3 · VLAN 隔离排查' },
      {
        t: t0 + 5000,
        sid: 'task3',
        type: 'ping',
        ok: false,
        text: 'ping 192.168.1.20（PC0 发起）→ 不通（VLAN 隔离 / VLAN 不一致）',
        category: 'VLAN 隔离',
        label: 'VLAN 不一致',
        code: 'VLAN_MISMATCH',
        detail: 'SW1 Fa0/1（VLAN 10）与 Fa0/2（VLAN 20）不在同一 VLAN',
        hint: '把 SW1 的 Fa0/2 改到与 Fa0/1 相同的 VLAN。',
        fromName: 'PC0',
        targetIp: '192.168.1.20',
      },
      {
        t: t0 + 9000,
        sid: 'task3',
        type: 'config',
        ok: true,
        text: '应用 SW1 端口 VLAN 配置',
        detail: '变更：Fa0/2：20 → 10',
      },
      {
        t: t0 + 12000,
        sid: 'task3',
        type: 'ping',
        ok: true,
        text: 'ping 192.168.1.20（PC0 发起）→ 连通',
        category: '成功',
        label: '连通',
        fromName: 'PC0',
        targetIp: '192.168.1.20',
      },
      {
        t: t0 + 15000,
        sid: 'task3',
        type: 'quiz',
        ok: false,
        text: '测验第 2 题答错：VLAN 隔离',
        category: '测验',
        label: 'VLAN 隔离',
        hint: '同一 VLAN 才能二层互通。',
      },
      {
        t: t0 + 18000,
        sid: 'task3',
        type: 'error',
        ok: false,
        text: '配置 PC0 失败：无法使用保留地址',
        category: '配置校验',
        label: 'PC 地址 / 掩码 / 网关',
        hint: '按提示修正后重新应用。',
      },
      { t: t0 + 20000, sid: 'task3', type: 'task', ok: true, text: '完成任务：任务 3 · VLAN 隔离排查（4/4 步）' },
    ],
  };
}

test('buildReport 汇总步数、错误、ping、完成任务与测验得分', () => {
  const state = sampleState();
  const r = buildReport(state, { now: 1_025_000, url: 'https://tracer-vr.wwyl-room.cn/' });

  assert.equal(r.overall.entries, 7);
  assert.equal(r.overall.errors, 3); // 失败 ping + 测验错题 + 配置错误
  assert.equal(r.overall.pings, 2);
  assert.equal(r.overall.pingOk, 1);
  assert.equal(r.overall.pingFail, 1);
  assert.equal(r.overall.completedTasks, 1);
  assert.equal(r.overall.tasksTotal, 6);
  assert.equal(r.overall.scenariosVisited, 1);
  assert.equal(r.elapsedSec, 25);
  assert.equal(r.student.name, '张三');
  assert.equal(r.url, 'https://tracer-vr.wwyl-room.cn/');
  assert.equal(r.scenarios[0].title, '任务 3 · VLAN 隔离排查');
  assert.equal(r.scenarios[0].completed, true);
});

test('buildReport 汇总薄弱知识点（ping 失败、测验错题、操作错误）', () => {
  const r = buildReport(sampleState(), { now: 1_025_000 });
  const kinds = r.weakPoints.map((w) => w.kind).sort();
  assert.deepEqual(kinds, ['ping 失败', '测验答错', '操作 / 输入错误'].sort());
  const vlan = r.weakPoints.find((w) => w.label === 'VLAN 不一致');
  assert.equal(vlan.kind, 'ping 失败');
  assert.equal(vlan.category, 'VLAN 隔离');
  assert.match(vlan.advice, /Fa0\/2/);
  assert.equal(vlan.scenarios[0], '任务 3 · VLAN 隔离排查');
  const quiz = r.weakPoints.find((w) => w.kind === '测验答错');
  assert.equal(quiz.label, 'VLAN 隔离');
  assert.equal(quiz.count, 1);
});

test('buildReport 还原“失败 → 修复 → 连通”的波折过程', () => {
  const r = buildReport(sampleState(), { now: 1_025_000 });
  assert.equal(r.struggles.length, 1);
  const s = r.struggles[0];
  assert.equal(s.target, '192.168.1.20');
  assert.equal(s.attempts, 2);
  assert.equal(s.fails, 1);
  assert.equal(s.oks, 1);
  assert.equal(s.resolved, true);
  assert.equal(s.lastOk, true);
  assert.equal(s.firstFail.label, 'VLAN 不一致');
  assert.match(s.firstFail.reason, /Fa0\/2/);
});

test('buildReport 解析测验错题与知识点', () => {
  const r = buildReport(sampleState(), { now: 1_025_000 });
  assert.equal(r.quiz.score, 5);
  assert.equal(r.quiz.total, QUIZ.length);
  assert.equal(r.quiz.wrong.length, 1);
  assert.equal(r.quiz.wrong[0].no, 2);
  assert.equal(r.quiz.wrong[0].topic, QUIZ_TOPICS.q2);
  assert.equal(r.quiz.wrong[0].chosenText, QUIZ[1].options[0]);
  assert.equal(r.quiz.wrong[0].correctText, QUIZ[1].options[QUIZ[1].answer]);
});

test('renderReportHtml 输出自包含报告、打印按钮与全部关键段落', () => {
  const html = renderReportHtml(buildReport(sampleState(), { now: 1_025_000, url: 'https://example.test/' }));
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<meta charset="utf-8">/);
  assert.match(html, /window\.print\(\)/);
  assert.match(html, /@media print/);
  for (const section of ['基本信息', '薄弱知识点分析', '实验中的波折与修复', '达标情况与课后测验', '完整实验过程记录']) {
    assert.ok(html.includes(section), `缺少段落：${section}`);
  }
  assert.ok(html.includes('VLAN 不一致'));
  assert.ok(html.includes('任务 3 · VLAN 隔离排查'));
  assert.ok(html.includes('5 / 6'));
  assert.ok(html.includes('@media print'));
  assert.ok(!/<script/i.test(html), '报告不应包含脚本标签（除打印按钮内联属性外）');
});

test('renderReportHtml 对学生信息与记录文本做 HTML 转义', () => {
  const state = sampleState();
  state.student.name = '<img src=x onerror=alert(1)>';
  state.student.cls = '"><script>alert(2)</script>';
  state.journal[1].text = '<script>alert(3)</script>';
  const html = renderReportHtml(buildReport(state, { now: 1_025_000 }));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('&lt;img src=x'));
  assert.ok(html.includes('&lt;script&gt;alert(3)'));
});

test('空记录 / 未提交测验的报告也可正常生成', () => {
  const r = buildReport({}, { now: 2_000_000 });
  assert.equal(r.overall.entries, 0);
  assert.equal(r.overall.errors, 0);
  assert.equal(r.overall.tasksTotal, 6);
  assert.equal(r.weakPoints.length, 0);
  assert.equal(r.struggles.length, 0);
  assert.equal(r.quiz, null);
  const html = renderReportHtml(r);
  assert.ok(html.includes('尚未提交课后测验'));
  assert.ok(html.includes('暂无操作记录'));
  assert.ok(html.includes('本次实验未出现 ping 失败'));
});

test('报告工具函数：时长、用时与文件名清理', () => {
  assert.equal(fmtDuration(45), '45 秒');
  assert.equal(fmtDuration(65), '1 分 5 秒');
  assert.equal(fmtDuration(120), '2 分钟');
  assert.equal(fmtElapsed(1_000_000 + 125_000, 1_000_000), '+2:05');
  assert.equal(safeFileName('网络 2301 / 张三:*?'), '网络-2301-张三');
  assert.equal(safeFileName(''), '未填写');
  assert.equal(QUIZ_TOPICS.q2, 'VLAN 隔离');
});
