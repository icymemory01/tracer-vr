/**
 * 界面层：任务面板、设备检查器、终端、浮动提示、弹窗（测验 / 帮助 / 完成 / 重置确认）。
 * 只负责渲染 DOM 与收集用户输入，业务规则都在 App 中。
 */

import {
  SCENARIOS,
  getScenarioMeta,
} from '../core/scenarios.js';
import { TASKS, QUIZ, FREE_GUIDE, evaluateTask, getTaskByScenario } from '../core/lessons.js';
import {
  getDevice,
  getPort,
  getLinkAt,
  otherEnd,
  portLabel,
  typeName,
  pathDeviceNames,
} from '../core/topology.js';
import { parseMask } from '../core/ip.js';
import {
  buildReport,
  renderReportHtml,
  typeMeta,
  fmtTime,
  fmtElapsed,
  fmtDuration,
  safeFileName,
  reportStamp,
} from '../core/report.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const TYPE_BADGE = { pc: 'PC', switch: 'SW', router: 'RT' };
const TYPE_LABEL = { pc: 'PC / 终端', switch: '交换机', router: '路由器' };

function svgIcon(name) {
  const icons = {
    target: '<svg viewBox="0 0 24 24" width="15" height="15"><circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="2" fill="none"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    cube: '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M12 2.8l8 4.4v9.6l-8 4.4-8-4.4V7.2l8-4.4z" stroke="#9fe0ff" stroke-width="1.6" fill="rgba(56,189,248,0.12)"/><path d="M12 12l8-4.4M12 12L4 7.6M12 12v9.2" stroke="#9fe0ff" stroke-width="1.4" fill="none"/></svg>',
  };
  return icons[name] || '';
}

function devicePeer(topo, dev, portId) {
  const link = getLinkAt(topo, dev.id, portId);
  if (!link) return null;
  const peer = otherEnd(link, dev.id, portId);
  const peerDev = getDevice(topo, peer.deviceId);
  return {
    link,
    peer,
    peerDev,
    text: peerDev ? `${peerDev.name} ${portLabel(peerDev, peer.portId)}` : '未知设备',
  };
}

function terminalWelcome(dev) {
  if (dev.type === 'pc') {
    return [
      { cls: 'dim', text: `已进入 ${dev.name} 的教学命令行（静态 IPv4 配置）。` },
      { cls: 'dim', text: '可用命令：ipconfig · ping <目标IP> · show interfaces status · help · clear' },
    ];
  }
  if (dev.type === 'switch') {
    return [
      { cls: 'dim', text: `已进入 ${dev.name}（二层交换机）的教学命令行。` },
      { cls: 'dim', text: '可用命令：show vlan brief · show interfaces status · help · clear' },
    ];
  }
  return [
    { cls: 'dim', text: `已进入 ${dev.name}（路由器）的教学命令行。` },
    { cls: 'dim', text: '可用命令：show ip interface brief · show ip route · show interfaces status · help · clear' },
  ];
}

export class UI {
  constructor(app) {
    this.app = app;
    this.cmdHistory = [];
    this.cmdHistoryIndex = -1;
    this.el = {};
    this.cacheDom();
    this.bindEvents();
  }

  cacheDom() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      scenarioSelect: $('scenario-select'),
      taskPanel: $('task-panel'),
      inspector: $('inspector'),
      center: $('center'),
      toolbar: $('toolbar'),
      modeHint: $('mode-hint'),
      terminal: $('terminal'),
      terminalOutput: $('terminal-output'),
      terminalInput: $('terminal-input'),
      terminalPrompt: $('terminal-prompt'),
      terminalDevice: $('terminal-device'),
      terminalClear: $('terminal-clear'),
      terminalClose: $('terminal-close'),
      hoverTip: $('hover-tip'),
      toastStack: $('toast-stack'),
      modalRoot: $('modal-root'),
      modalCard: $('modal-card'),
      btnTask: $('btn-task'),
      btnTerminal: $('btn-terminal'),
      btnReport: $('btn-report'),
      btnQuiz: $('btn-quiz'),
      btnHelp: $('btn-help'),
      btnReset: $('btn-reset'),
      btnFullscreen: $('btn-fullscreen'),
      btnMore: $('btn-more'),
      btnTerminalClose: $('terminal-close'),
    };
  }

  /** 是否处于移动端（与 CSS 断点一致） */
  isMobile() {
    try {
      return window.matchMedia('(max-width: 900px)').matches;
    } catch {
      return window.innerWidth <= 900;
    }
  }

  /** 移动端：检查器作为底部面板，仅在有选中设备/线缆且终端未打开时显示 */
  syncInspectorVisibility() {
    const mobile = this.isMobile();
    if (!mobile) {
      this.el.inspector.classList.remove('hidden');
      return;
    }
    const hasSelection = !!(this.app.getSelectedDevice() || this.app.getSelectedLink());
    const show = hasSelection && !this.app.state.showTerminal;
    this.el.inspector.classList.toggle('hidden', !show);
  }

  /* ------------------------------- 事件绑定 ------------------------------- */

  bindEvents() {
    const app = this.app;
    const el = this.el;

    el.scenarioSelect.addEventListener('change', () => app.selectScenario(el.scenarioSelect.value));
    el.btnTask.addEventListener('click', () => app.toggleTaskPanel());
    el.btnTerminal.addEventListener('click', () => app.toggleTerminal());
    el.btnReport?.addEventListener('click', () => this.openReportModal());
    el.btnQuiz.addEventListener('click', () => this.openQuizModal());
    el.btnHelp.addEventListener('click', () => this.openHelpModal());
    el.btnReset.addEventListener('click', () => this.confirmReset());
    el.btnFullscreen.addEventListener('click', () => this.toggleFullscreen());
    el.btnMore?.addEventListener('click', () => this.openMobileMenu());

    // 横竖屏 / 窗口跨断点时，同步面板布局
    this.lastMobile = this.isMobile();
    window.addEventListener('resize', () => {
      const mobile = this.isMobile();
      if (mobile !== this.lastMobile) {
        this.lastMobile = mobile;
        if (mobile) {
          app.state.showTaskPanel = false;
          app.state.showTerminal = false;
          this.el.hoverTip.classList.add('hidden');
        }
        this.updatePanels();
        this.updateHint();
      }
    });

    // 3D HUD 工具栏
    el.toolbar.addEventListener('click', (e) => {
      const modeBtn = e.target.closest('[data-mode]');
      if (modeBtn) {
        app.setMode(modeBtn.dataset.mode);
        return;
      }
      const viewBtn = e.target.closest('[data-view]');
      if (viewBtn) {
        app.scene3d.setView(viewBtn.dataset.view);
      }
    });

    // 检查器：按钮与表单（事件委托，innerHTML 更新后依然有效）
    el.inspector.addEventListener('click', (e) => this.onInspectorClick(e));
    el.inspector.addEventListener('submit', (e) => this.onInspectorSubmit(e));

    // 终端
    el.terminalInput.addEventListener('keydown', (e) => this.onTerminalKeydown(e));
    el.terminalClear.addEventListener('click', () => {
      const dev = app.getSelectedDevice();
      if (dev) app.state.console[dev.id] = [];
      this.renderTerminal();
    });
    el.terminalClose.addEventListener('click', () => app.toggleTerminal(false));

    // 弹窗
    el.modalRoot.addEventListener('click', (e) => this.onModalClick(e));

    // 键盘快捷键
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!el.modalRoot.classList.contains('hidden')) {
          this.closeModal();
          return;
        }
        const tag = (e.target?.tagName || '').toUpperCase();
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
        if (app.state.mode === 'cable') app.setMode('select');
        else if (app.getSelectedDevice() || app.getSelectedLink()) app.selectDevice(null);
        return;
      }
      const tag = (e.target?.tagName || '').toUpperCase();
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      if (!el.modalRoot.classList.contains('hidden')) return;
      if (e.key === '1') app.setMode('select');
      if (e.key === '2') app.setMode('cable');
      if (e.key === '0') app.scene3d.setView('overview');
      if (e.key === 'f' || e.key === 'F') {
        const dev = app.getSelectedDevice();
        if (dev) app.scene3d.focusDevice(dev.id);
      }
    });
  }

  toggleFullscreen() {
    try {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else document.exitFullscreen?.();
    } catch {
      /* 忽略 */
    }
  }

  /* ------------------------------- 全局渲染 ------------------------------- */

  renderAll() {
    this.renderScenarioSelect();
    this.renderTaskPanel();
    this.renderInspector();
    this.renderTerminal();
    this.updateToolbar();
    this.updateHint();
  }

  updatePanels() {
    const showTask = this.app.state.showTaskPanel;
    const showTerminal = this.app.state.showTerminal;
    this.el.taskPanel.classList.toggle('hidden', !showTask);
    this.el.terminal.classList.toggle('hidden', !showTerminal);
    this.el.btnTask.classList.toggle('active', showTask);
    this.el.btnTerminal.classList.toggle('active', showTerminal);
    this.syncInspectorVisibility();
    requestAnimationFrame(() => {
      this.app.scene3d?.resize?.();
      if (showTerminal) this.scrollTerminalToBottom();
    });
  }

  updateToolbar() {
    const mode = this.app.state.mode;
    this.el.toolbar.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
  }

  updateHint() {
    const app = this.app;
    const el = this.el.modeHint;
    if (this.isMobile()) {
      el.classList.toggle('cable', app.state.mode === 'cable');
      const from = app.state.cableFrom;
      if (app.state.mode === 'cable') {
        if (from) {
          const dev = getDevice(app.topo, from.deviceId);
          el.innerHTML = `连线模式：已选起点 <strong>${esc(dev?.name || '')} ${esc(dev ? portLabel(dev, from.portId) : '')}</strong>，请点击另一端设备并在弹出的端口列表中选择端口。`;
        } else {
          el.innerHTML = '连线模式：点击一台设备，在弹出的端口列表里选择端口；再点击另一端设备完成连接。';
        }
      } else {
        el.innerHTML = '选择模式：点击设备配置参数，单指旋转视角，双指缩放 / 平移。';
      }
      return;
    }
    if (app.state.mode === 'cable') {
      el.classList.add('cable');
      const from = app.state.cableFrom;
      if (from) {
        const dev = getDevice(app.topo, from.deviceId);
        el.innerHTML = `连线模式：已选择起点 <strong>${esc(dev?.name || '')} ${esc(dev ? portLabel(dev, from.portId) : '')}</strong>，请点击另一个端口完成连接；再次点击起点可取消。`;
      } else {
        el.innerHTML = '连线模式：依次点击两个端口即可连接网线（端口上有蓝色光点）。已有连线的端口会被新连线替换。';
      }
    } else {
      el.classList.remove('cable');
      el.innerHTML = '选择模式：点击设备查看 / 修改配置；点击线缆可选中并断开；点击空白处取消选择。';
    }
  }

  renderScenarioSelect() {
    const app = this.app;
    const current = app.state.scenarioId;
    this.el.scenarioSelect.innerHTML = SCENARIOS.map((s) => {
      const done = s.kind === 'task' && app.state.completed[s.id] ? '  ✓' : '';
      return `<option value="${esc(s.id)}" ${s.id === current ? 'selected' : ''}>${esc(s.title)}${done}</option>`;
    }).join('');
    this.el.scenarioSelect.value = current;
  }

  /* ------------------------------- 任务面板 ------------------------------- */

  renderTaskPanel() {
    const app = this.app;
    const meta = app.getScenarioMeta();
    const task = app.getTask();
    const stats = app.getPingStats();
    let html = '';

    if (task) {
      const ev = evaluateTask(task, app.topo, { history: app.getHistory(), inspected: app.getInspected() });
      const completed = !!app.state.completed[task.id] || ev.completed;
      const doneCount = ev.steps.filter((s) => s.ok).length;
      const pct = Math.round((doneCount / ev.steps.length) * 100);

      html += `
        <div class="panel-head">
          <div class="panel-kicker">教学任务 · 步骤式学习</div>
          <h2 class="panel-title">${esc(task.title)}</h2>
          <div class="panel-sub">
            <span>${esc(task.subtitle)}</span><span class="dot"></span><span>${esc(task.duration)}</span>
            <span class="tag ${completed ? 'tag-green' : 'tag-cyan'}">${completed ? '已完成 ✓' : '自动检测中'}</span>
          </div>
          <div class="progress-wrap">
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
            <div class="progress-text"><span>步骤进度 ${doneCount} / ${ev.steps.length}</span><span>${pct}%</span></div>
          </div>
          ${completed ? '<div class="complete-banner">✓ 本关已完成，继续自由探索或切换到下一任务吧</div>' : ''}
        </div>
        <div class="panel-inner">
          <div class="task-story">${esc(task.story)}</div>

          <div class="section">
            <div class="section-title">学习目标</div>
            <ul class="obj-list">${task.objectives.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
          </div>

          <div class="section">
            <div class="section-title">操作步骤（完成即自动打勾）</div>
            <div class="steps">
              ${ev.steps
                .map(
                  (s, i) => `
                <div class="step ${s.ok ? 'done' : ''}">
                  <div class="step-icon">${s.ok ? '✓' : i + 1}</div>
                  <div class="step-body">
                    <div class="step-title">${esc(s.title)}</div>
                    ${!s.ok && s.hint ? `<div class="step-hint">${esc(s.hint)}</div>` : ''}
                  </div>
                </div>`,
                )
                .join('')}
            </div>
          </div>

          <div class="section">
            <div class="section-title">知识卡片</div>
            <div class="knowledge-list">
              ${task.knowledge
                .map(
                  (k, i) => `
                <details class="knowledge-item" ${i === 0 ? 'open' : ''}>
                  <summary>${esc(k.title)}</summary>
                  <div class="knowledge-body">${esc(k.body)}</div>
                </details>`,
                )
                .join('')}
            </div>
          </div>

          <div class="section">
            <div class="section-title">诊断统计（本场景）</div>
            ${this.renderStatsHtml(stats)}
          </div>
        </div>
      `;
    } else {
      // 自由实训
      const planRows = FREE_GUIDE.plan
        .map(
          (p) => `
          <tr>
            <td>${esc(p.device)}</td>
            <td>${esc(p.ip)}</td>
            <td>${esc(p.mask)}${p.gateway && p.gateway !== '—' ? `<br /><span class="mask-note">网关 ${esc(p.gateway)}</span>` : ''}</td>
          </tr>`,
        )
        .join('');
      const routeRows = FREE_GUIDE.routes
        .map(
          (r) => `
          <tr>
            <td>${esc(r.router)}</td>
            <td>${esc(r.network)}<br /><span class="mask-note">${esc(r.mask)}</span></td>
            <td>${esc(r.nextHop)}</td>
          </tr>`,
        )
        .join('');
      html += `
        <div class="panel-head">
          <div class="panel-kicker">自由实训 · 开放式练习</div>
          <h2 class="panel-title">${esc(meta.title)}</h2>
          <div class="panel-sub"><span>${esc(meta.subtitle)}</span><span class="dot"></span><span>无固定通关条件</span></div>
        </div>
        <div class="panel-inner">
          <div class="task-story">${esc(meta.description)} 下方给出了一套参考地址规划，先点击 3D 场景中的设备逐台配置，再用 PC0 ping PC1（192.168.3.10）验证。</div>

          <div class="section">
            <div class="section-title">练习目标</div>
            <ul class="obj-list">${FREE_GUIDE.objectives.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
          </div>

          <div class="section">
            <div class="section-title">参考地址规划</div>
            <div class="card" style="padding:8px 8px 6px">
              <table class="plan-table">
                <thead><tr><th>设备 / 接口</th><th>IP 地址</th><th>掩码 / 网关</th></tr></thead>
                <tbody>${planRows}</tbody>
              </table>
            </div>
            <div class="field-hint" style="margin-top:8px">PC0 接 SW1（VLAN 1），SW1 接 R1 G0/0；R1 G0/1 与 R2 G0/0 通过 WAN 链路直连；R2 G0/1 接 SW2，SW2 接 PC1。</div>
          </div>

          <div class="section">
            <div class="section-title">参考静态路由</div>
            <div class="card" style="padding:8px 8px 6px">
              <table class="plan-table">
                <thead><tr><th>路由器</th><th>目标网段 / 掩码</th><th>下一跳</th></tr></thead>
                <tbody>${routeRows}</tbody>
              </table>
            </div>
            <div class="field-hint" style="margin-top:8px">去程与回程都要配置：R1 去分部网段，R2 回总部网段。</div>
          </div>

          <div class="section">
            <div class="section-title">实训提示</div>
            <ul class="tip-list">${FREE_GUIDE.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
          </div>

          <div class="section">
            <div class="section-title">诊断统计（本场景）</div>
            ${this.renderStatsHtml(stats)}
          </div>
        </div>
      `;
    }
    this.el.taskPanel.innerHTML = html;
  }

  renderStatsHtml(stats) {
    if (!stats.total) {
      return '<div class="empty-hint">本场景还没有进行过 ping 测试。点击 PC 后使用“连通性测试”或在终端输入 ping，系统会把每次失败的原因分类统计在这里。</div>';
    }
    const rows = stats.rows
      .map(
        (r) => `
        <div class="stat-row">
          <div class="label"><span class="cat-dot"></span><span>${esc(r.label)}</span></div>
          <div class="count">× ${r.count}</div>
        </div>`,
      )
      .join('');
    return `
      <div class="field-hint" style="margin-bottom:8px">共 ${stats.total} 次 ping：成功 <b class="green">${stats.oks}</b> 次，失败 <b class="amber">${stats.fails}</b> 次。失败原因分类如下，可用于了解常见错误类型。</div>
      <div class="stats-box">${rows || '<div class="empty-hint">暂无失败记录，当前测试全部连通。</div>'}</div>
    `;
  }

  /* ------------------------------- 检查器 ------------------------------- */

  renderInspector() {
    const app = this.app;
    const link = app.getSelectedLink();
    let html = '';
    if (link) {
      html = this.renderLinkInspector(link);
    } else {
      const dev = app.getSelectedDevice();
      html = dev ? this.renderDeviceInspector(dev) : this.renderEmptyInspector();
    }
    this.el.inspector.innerHTML = html;
    if (this.isMobile()) {
      // 移动端：底部面板顶部加一条“设备快速切换条”，无需关闭面板即可切换 PC / 交换机 / 路由器
      if (app.getSelectedDevice() || app.getSelectedLink()) {
        const selId = app.state.selectedDeviceId;
        const chips = app.topo.devices
          .map((d) => {
            const dot = d.type === 'pc' ? '#38bdf8' : d.type === 'switch' ? '#34d399' : '#a78bfa';
            return `<button type="button" class="mdb-chip ${d.id === selId ? 'active' : ''}" data-action="select-device" data-device="${esc(d.id)}"><span class="sw" style="background:${dot}"></span>${esc(d.name)}</button>`;
          })
          .join('');
        this.el.inspector.insertAdjacentHTML(
          'afterbegin',
          `<div class="mobile-device-bar">${chips}<button type="button" class="mdb-chip mdb-close" data-action="deselect">✕ 收起</button></div>`,
        );
      }
      this.syncInspectorVisibility();
    }
  }

  renderEmptyInspector() {
    const app = this.app;
    const meta = app.getScenarioMeta();
    const chips = app.topo.devices
      .map(
        (d) => `
        <button class="chip-btn" data-action="select-device" data-device="${esc(d.id)}">
          <span class="sw" style="background:${d.type === 'pc' ? '#38bdf8' : d.type === 'switch' ? '#34d399' : '#a78bfa'}"></span>${esc(d.name)}
        </button>`,
      )
      .join('');
    return `
      <div class="inspector-empty">
        <div class="empty-hero">
          <div class="orb">${svgIcon('cube')}</div>
          <h3>选择设备开始配置</h3>
          <p>点击 3D 场景中的 PC、交换机或路由器，即可在这里配置地址、VLAN、静态路由，并测试连通性。</p>
        </div>

        <div class="section">
          <div class="section-title">操作流程</div>
          <div class="guide-list">
            <div class="guide-step"><div class="guide-num">1</div><div><div class="t">选设备、做配置</div><div class="d">PC 配置 IP / 掩码 / 网关；交换机端口划分 VLAN；路由器配置接口与静态路由。</div></div></div>
            <div class="guide-step"><div class="guide-num">2</div><div><div class="t">连线</div><div class="d">点击左上角“连线”，依次点击两个端口（蓝色光点）即可接好一根网线。</div></div></div>
            <div class="guide-step"><div class="guide-num">3</div><div><div class="t">Ping 验证</div><div class="d">选中 PC 后在下方“连通性测试”输入目标 IP，观察 3D 报文动画与诊断报告。</div></div></div>
            <div class="guide-step"><div class="guide-num">4</div><div><div class="t">按原因排错</div><div class="d">不通时看诊断报告的“失效阶段”“原因”“建议”，一次只改一处并复测。</div></div></div>
          </div>
        </div>

        <div class="section">
          <div class="section-title">当前场景设备</div>
          <div class="device-chips">${chips}</div>
        </div>

        <div class="section">
          <div class="section-title">场景说明</div>
          <div class="card muted" style="font-size:12.5px;line-height:1.7">${esc(meta.description)}</div>
        </div>
      </div>
    `;
  }

  renderDeviceInspector(dev) {
    let body = '';

    if (dev.type === 'pc') body += this.renderPcConfig(dev);
    if (dev.type === 'switch') body += this.renderSwitchConfig(dev);
    if (dev.type === 'router') body += this.renderRouterConfig(dev);

    body += this.renderLinksSection(dev);

    return `
      <div class="dev-head">
        <div class="dev-badge ${dev.type}">${TYPE_BADGE[dev.type]}</div>
        <div class="dev-head-main">
          <div class="dev-name">${esc(dev.name)} <span class="tag ${dev.type === 'pc' ? 'tag-cyan' : dev.type === 'switch' ? 'tag-green' : 'tag-violet'}">${TYPE_LABEL[dev.type]}</span></div>
          <div class="dev-model">${esc(dev.model)}</div>
        </div>
        <div class="dev-head-actions">
          <button class="icon-btn" data-action="focus-device" title="聚焦到该设备 (F)">${svgIcon('target')}</button>
          <button class="icon-btn" data-action="deselect" title="取消选择 (Esc)">${svgIcon('close')}</button>
        </div>
      </div>
      <div class="insp-body">${body}</div>
    `;
  }

  renderPcConfig(dev) {
    const app = this.app;
    const topo = app.topo;
    const peer = devicePeer(topo, dev, 'eth0');
    const maskInfo = parseMask(dev.mask);
    const suggested = app.getSuggestedTarget(dev.id);
    const targets = app.getTargets(dev.id);
    const datalist = targets
      .map((t) => `<option value="${esc(t.ip)}">${esc(t.label)}</option>`)
      .join('');

    let resultHtml = '';
    const last = app.state.lastPing;
    if (last && last.from === dev.id) {
      const res = last.res;
      const meta = res.category + (res.label ? ` · ${res.label}` : '');
      const pathNames = pathDeviceNames(topo, res.forward?.waypoints || []);
      const steps = (res.steps || [])
        .map(
          (s) => `
          <li class="res-step ${s.ok ? 'ok' : 'fail'}">
            <span class="ic">${s.ok ? '✓' : '✗'}</span>
            <span class="tx"><b>${esc(s.title)}</b>：${esc(s.detail)}</span>
          </li>`,
        )
        .join('');
      const metaLine = res.ok
        ? `时延约 ${res.latencyMs} ms · TTL=${res.ttl} · 目标 ${esc(res.targetIp)}`
        : `原因码 ${esc(res.code)} · 失效方向：${res.phase === 'return' ? '回程（目标返回源 PC）' : '去程（源 PC 到目标）'}`;
      resultHtml = `
        <div class="ping-result ${res.ok ? 'ok' : 'fail'}">
          <div class="result-head">
            <span class="result-badge">${res.ok ? '✓ 连通' : '✗ 不通'}</span>
            <span class="result-target">ping ${esc(last.targetIp)}</span>
            <span class="result-cat">${esc(meta)}</span>
          </div>
          <div class="result-reason">${esc(res.ok ? res.reason : res.reason)}</div>
          ${!res.ok && res.hint ? `<div class="result-hint">${esc(res.hint)}</div>` : ''}
          <div class="result-meta">${metaLine}</div>
          ${pathNames.length ? `<div class="path-line">报文路径：<b>${esc(pathNames.join(' → '))}</b></div>` : ''}
          <details class="result-details" ${res.ok ? '' : 'open'}>
            <summary>诊断过程（${res.steps?.length || 0} 步）</summary>
            <ul class="res-steps">${steps}</ul>
          </details>
        </div>
      `;
    }

    return `
      <div class="config-block">
        <div class="block-title">网络配置 <span class="aside-note">eth0 · ${peer ? `已连接 ${esc(peer.text)}` : '未连接'}</span></div>
        <form id="pc-form" autocomplete="off">
          <div class="form-grid">
            <div class="field">
              <label>IP 地址 <span class="sub">IPv4</span></label>
              <input name="ip" id="pc-ip" placeholder="例如 192.168.1.10" value="${esc(dev.ip)}" spellcheck="false" />
            </div>
            <div class="field">
              <label>子网掩码 <span class="sub">${maskInfo ? `/${maskInfo.prefix}` : ''}</span></label>
              <input name="mask" id="pc-mask" placeholder="例如 255.255.255.0" value="${esc(dev.mask)}" spellcheck="false" />
            </div>
            <div class="field">
              <label>默认网关 <span class="sub">可选</span></label>
              <input name="gateway" id="pc-gateway" placeholder="例如 192.168.1.1" value="${esc(dev.gateway)}" spellcheck="false" />
            </div>
          </div>
          <div class="field-hint" style="margin-top:8px">同网段通信网关可留空；跨网段通信需填写路由器接口地址。常用掩码：/24 = 255.255.255.0。</div>
          <div id="pc-form-error" class="form-error hidden"></div>
          <div class="form-actions">
            <button type="submit" class="btn btn-primary">应用配置</button>
            <button type="button" class="btn btn-ghost" data-action="clear-pc">清空配置</button>
          </div>
        </form>
      </div>

      <div class="ping-box">
        <div class="ping-title"><span class="live-dot"></span>连通性测试 · 可解释 Ping 引擎</div>
        <form id="ping-form" class="ping-form" autocomplete="off">
          <input name="target" id="ping-target" list="ping-targets" value="${esc(suggested)}" placeholder="目标 IP，如 192.168.1.20" spellcheck="false" />
          <button type="submit" class="btn btn-primary">Ping</button>
        </form>
        <datalist id="ping-targets">${datalist}</datalist>
        <div class="ping-suggest">
          <span>快捷目标：</span>
          ${targets.length ? targets.slice(0, 4).map((t) => `<button type="button" data-action="fill-target" data-ip="${esc(t.ip)}">${esc(t.label)} ${esc(t.ip)}</button>`).join('') : '<span class="muted">场景中暂无已配置地址的目标</span>'}
        </div>
        ${resultHtml}
      </div>
    `;
  }

  renderSwitchConfig(dev) {
    const app = this.app;
    const topo = app.topo;
    const rows = dev.ports
      .map((p) => {
        const peer = devicePeer(topo, dev, p.id);
        return `
          <tr class="${peer ? 'conn' : ''}">
            <td class="port">${esc(p.label)}</td>
            <td><input class="vlan-input" name="vlan-${esc(p.id)}" value="${esc(p.vlan)}" inputmode="numeric" /></td>
            <td class="peer">${peer ? `<span class="peer-name">${esc(peer.text)}</span>` : '<span class="off">未连接</span>'}</td>
          </tr>`;
      })
      .join('');
    return `
      <div class="config-block">
        <div class="block-title">端口 VLAN <span class="aside-note">Access VLAN · 1 ~ 4094</span></div>
        <form id="switch-form" autocomplete="off">
          <table class="vlan-table">
            <thead><tr><th>端口</th><th>VLAN</th><th>链路 / 对端</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
          <div class="field-hint" style="margin-top:8px">同一路径上的端口需属于同一 VLAN 才能二层互通；VLAN 不同则相互隔离，需经路由器转发。</div>
          <div id="switch-form-error" class="form-error hidden"></div>
          <div class="form-actions">
            <button type="submit" class="btn btn-primary">应用 VLAN 配置</button>
          </div>
        </form>
      </div>
    `;
  }

  renderRouterConfig(dev) {
    const app = this.app;
    const topo = app.topo;
    const ifaceRows = dev.ports
      .map((p) => {
        const peer = devicePeer(topo, dev, p.id);
        return `
          <div class="iface-row">
            <div class="iface-name">${esc(p.label)}<small>${peer ? `→ ${esc(peer.text)}` : '未连接'}</small></div>
            <input name="ip-${esc(p.id)}" placeholder="IP" value="${esc(p.ip)}" spellcheck="false" />
            <input name="mask-${esc(p.id)}" placeholder="掩码" value="${esc(p.mask)}" spellcheck="false" />
          </div>`;
      })
      .join('');
    const routes = dev.routes || [];
    const routeRows = routes.length
      ? routes
          .map(
            (r, i) => `
          <div class="route-row">
            <div class="route-main">${esc(r.network)} / ${esc(r.mask)} <span class="via">→ 下一跳</span> <span class="nh">${esc(r.nextHop)}</span></div>
            <button type="button" class="route-remove" data-action="remove-route" data-index="${i}" title="删除该静态路由">×</button>
          </div>`,
          )
          .join('')
      : '<div class="empty-hint">尚未配置静态路由。直连网段会自动出现在路由表中，无需手工添加。</div>';
    return `
      <div class="config-block">
        <div class="block-title">接口配置 <span class="aside-note">IP / 掩码，成对填写</span></div>
        <form id="router-form" autocomplete="off">
          ${ifaceRows}
          <div class="field-hint" style="margin-top:4px">每个接口是一个网段；接口 IP 往往是相连 PC 的默认网关。没有使用的接口可同时留空。</div>
          <div id="router-form-error" class="form-error hidden"></div>
          <div class="form-actions">
            <button type="submit" class="btn btn-primary">应用接口配置</button>
          </div>
        </form>
      </div>

      <div class="config-block">
        <div class="block-title">静态路由 <span class="aside-note">目标网段 + 掩码 + 下一跳</span></div>
        <div class="route-list">${routeRows}</div>
        <form id="route-form" autocomplete="off">
          <div class="route-add">
            <input name="network" placeholder="目标网段，如 192.168.3.0" spellcheck="false" />
            <input name="mask" placeholder="掩码，如 255.255.255.0" spellcheck="false" />
            <input name="nextHop" placeholder="下一跳地址，如 10.0.0.2" spellcheck="false" />
          </div>
          <div id="route-form-error" class="form-error hidden"></div>
          <div class="form-actions">
            <button type="submit" class="btn btn-ghost">添加静态路由</button>
          </div>
        </form>
        <div class="field-hint" style="margin-top:6px">下一跳必须位于某个直连接口的网段内。跨多台路由器时，去程与回程都要配置路由。</div>
      </div>
    `;
  }

  renderLinksSection(dev) {
    const app = this.app;
    const topo = app.topo;
    const links = topo.links.filter((l) => l.a.deviceId === dev.id || l.b.deviceId === dev.id);
    const items = links
      .map((l) => {
        const end = l.a.deviceId === dev.id ? l.a : l.b;
        const peer = otherEnd(l, dev.id, end.portId);
        const pd = getDevice(topo, peer.deviceId);
        return `
          <div class="link-item">
            <span class="link-swatch" style="background:${esc(l.color || '#2f7de1')}"></span>
            <span class="link-text"><span class="mono">${esc(portLabel(dev, end.portId))}</span> ↔ <span class="peer">${esc(pd?.name || '?')} ${esc(pd ? portLabel(pd, peer.portId) : '')}</span></span>
            <button class="mini-btn danger" data-action="disconnect-link" data-link="${esc(l.id)}">断开</button>
          </div>`;
      })
      .join('');
    return `
      <div class="config-block">
        <div class="block-title">线缆连接 <span class="aside-note">${links.length} 条</span></div>
        <div class="link-list">${items || '<div class="empty-hint">尚未连接任何线缆。点击左上角“连线”，再依次点击两个端口即可接线。</div>'}</div>
        ${links.length ? '<div class="field-hint" style="margin-top:7px">在 3D 场景中也可以直接点击线缆选中后断开。</div>' : ''}
      </div>
    `;
  }

  renderLinkInspector(link) {
    const app = this.app;
    const topo = app.topo;
    const a = getDevice(topo, link.a.deviceId);
    const b = getDevice(topo, link.b.deviceId);
    if (!a || !b) return this.renderEmptyInspector();
    const row = (d, end) => `
      <div class="link-endpoint">
        <span class="dot" style="background:${d.type === 'pc' ? '#38bdf8' : d.type === 'switch' ? '#34d399' : '#a78bfa'}"></span>
        <span>${esc(d.name)}</span>
        <span class="mono">${esc(portLabel(d, end.portId))}</span>
      </div>`;
    return `
      <div class="panel-head">
        <div class="panel-kicker">线缆连接</div>
        <h2 class="panel-title">${esc(a.name)} ↔ ${esc(b.name)}</h2>
        <div class="panel-sub"><span>网线 · ${esc(link.color || '')}</span></div>
      </div>
      <div class="link-detail">
        <div class="link-endpoints">
          ${row(a, link.a)}
          ${row(b, link.b)}
        </div>
        <div class="field-hint">点击 3D 场景空白处可取消选择。在“连线”模式下可重新连接这些端口；若只是误接，可直接断开。</div>
        <div class="form-actions">
          <button class="btn btn-danger" data-action="disconnect-link" data-link="${esc(link.id)}">断开这根网线</button>
          <button class="btn btn-ghost" data-action="deselect">取消选择</button>
        </div>
      </div>
    `;
  }

  /* ------------------------------- 检查器事件 ------------------------------- */

  onInspectorClick(e) {
    const app = this.app;
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const dev = app.getSelectedDevice();

    if (action === 'focus-device') {
      if (dev) app.scene3d.focusDevice(dev.id);
      return;
    }
    if (action === 'deselect') {
      app.selectDevice(null);
      return;
    }
    if (action === 'select-device') {
      app.selectDevice(btn.dataset.device);
      return;
    }
    if (action === 'disconnect-link') {
      if (btn.dataset.link) app.disconnectLink(btn.dataset.link);
      return;
    }
    if (action === 'remove-route') {
      if (dev) app.removeRoute(dev.id, Number(btn.dataset.index));
      return;
    }
    if (action === 'fill-target') {
      const input = document.getElementById('ping-target');
      if (input) {
        input.value = btn.dataset.ip || '';
        input.focus();
      }
      return;
    }
    if (action === 'clear-pc') {
      if (dev) {
        const res = app.applyPcConfig(dev.id, { ip: '', mask: '', gateway: '' });
        if (!res.ok) this.showFormError('pc-form-error', res.error);
      }
      return;
    }
  }

  onInspectorSubmit(e) {
    const app = this.app;
    const form = e.target;
    e.preventDefault();
    const dev = app.getSelectedDevice();
    if (!dev) return;

    if (form.id === 'pc-form') {
      const fd = new FormData(form);
      const res = app.applyPcConfig(dev.id, {
        ip: fd.get('ip'),
        mask: fd.get('mask'),
        gateway: fd.get('gateway'),
      });
      if (!res.ok) this.showFormError('pc-form-error', res.error);
      return;
    }
    if (form.id === 'ping-form') {
      const fd = new FormData(form);
      app.performPing(dev.id, fd.get('target'));
      return;
    }
    if (form.id === 'switch-form') {
      const fd = new FormData(form);
      const vlans = {};
      for (const p of dev.ports) vlans[p.id] = fd.get(`vlan-${p.id}`);
      const res = app.applySwitchConfig(dev.id, vlans);
      if (!res.ok) this.showFormError('switch-form-error', res.error);
      return;
    }
    if (form.id === 'router-form') {
      const fd = new FormData(form);
      const ifaces = {};
      for (const p of dev.ports) {
        ifaces[p.id] = { ip: fd.get(`ip-${p.id}`), mask: fd.get(`mask-${p.id}`) };
      }
      const res = app.applyRouterConfig(dev.id, ifaces);
      if (!res.ok) this.showFormError('router-form-error', res.error);
      return;
    }
    if (form.id === 'route-form') {
      const fd = new FormData(form);
      const res = app.addRoute(dev.id, {
        network: fd.get('network'),
        mask: fd.get('mask'),
        nextHop: fd.get('nextHop'),
      });
      if (!res.ok) this.showFormError('route-form-error', res.error);
      return;
    }
  }

  showFormError(id, message) {
    const el = document.getElementById(id);
    if (!el) {
      this.toast(message, 'err');
      return;
    }
    el.textContent = message;
    el.classList.remove('hidden');
  }

  /* ------------------------------- 终端 ------------------------------- */

  renderTerminal() {
    const app = this.app;
    const el = this.el;
    const dev = app.getSelectedDevice();
    el.terminalDevice.textContent = dev ? `终端 · ${dev.name}` : '终端 · 未选择设备';
    el.terminalPrompt.textContent = dev ? `${dev.name}>` : '设备>';
    el.terminalInput.disabled = !dev;
    el.terminalInput.placeholder = dev
      ? dev.type === 'pc'
        ? '输入命令，例如：ipconfig / ping 192.168.1.20 / help'
        : dev.type === 'switch'
          ? '输入命令，例如：show vlan brief / show interfaces status / help'
          : '输入命令，例如：show ip route / show ip interface brief / help'
      : '请先在 3D 场景中选择一台设备';

    const buf = dev ? app.getConsole(dev.id) : [];
    let lines = buf;
    if (dev && buf.length === 0) lines = terminalWelcome(dev);
    el.terminalOutput.innerHTML = lines
      .map((line) => `<div class="term-line ${esc(line.cls || 'out')}">${esc(line.text)}</div>`)
      .join('');
    this.scrollTerminalToBottom();
  }

  scrollTerminalToBottom() {
    const out = this.el.terminalOutput;
    if (!out) return;
    out.scrollTop = out.scrollHeight;
  }

  onTerminalKeydown(e) {
    const app = this.app;
    const input = this.el.terminalInput;
    if (e.key === 'Enter') {
      e.preventDefault();
      const value = input.value.trim();
      if (!value) return;
      if (!app.state.selectedDeviceId) {
        this.toast('请先在 3D 场景中选择一台设备。', 'warn');
        return;
      }
      this.cmdHistory.push(value);
      if (this.cmdHistory.length > 60) this.cmdHistory.shift();
      this.cmdHistoryIndex = this.cmdHistory.length;
      input.value = '';
      app.runTerminalCommand(value);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!this.cmdHistory.length) return;
      this.cmdHistoryIndex = Math.max(0, (this.cmdHistoryIndex === -1 ? this.cmdHistory.length : this.cmdHistoryIndex) - 1);
      input.value = this.cmdHistory[this.cmdHistoryIndex] || '';
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!this.cmdHistory.length) return;
      this.cmdHistoryIndex = Math.min(this.cmdHistory.length, this.cmdHistoryIndex + 1);
      input.value = this.cmdHistory[this.cmdHistoryIndex] || '';
    }
  }

  /* ------------------------------- 悬停提示 ------------------------------- */

  showHover(info, x, y) {
    const tip = this.el.hoverTip;
    if (!info || this.isMobile()) {
      tip.classList.add('hidden');
      return;
    }
    const app = this.app;
    const topo = app.topo;
    let html = '';
    if (info.type === 'device') {
      const dev = getDevice(topo, info.deviceId);
      if (!dev) return;
      let extra = '';
      if (dev.type === 'pc') extra = dev.ip ? `IP ${esc(dev.ip)}${parseMask(dev.mask) ? `/${parseMask(dev.mask).prefix}` : ''}` : '未配置 IP 地址';
      if (dev.type === 'switch') {
        const vlans = [...new Set(dev.ports.map((p) => p.vlan))].sort((a, b) => a - b);
        extra = `8 口二层交换机 · VLAN ${vlans.join('/')}`;
      }
      if (dev.type === 'router') {
        const ips = dev.ports.filter((p) => p.ip).map((p) => `${p.label} ${p.ip}`);
        extra = ips.length ? ips.join(' · ') : '路由器 · 接口未配置';
      }
      html = `<b>${esc(dev.name)}</b> <span class="tip-dim" style="display:inline">${esc(TYPE_LABEL[dev.type])}</span><span class="tip-dim">${extra}</span><span class="tip-accent">点击选择并配置</span>`;
    } else if (info.type === 'port') {
      const dev = getDevice(topo, info.deviceId);
      const port = getPort(dev, info.portId);
      if (!dev || !port) return;
      const peer = devicePeer(topo, dev, info.portId);
      const lines = [];
      lines.push(`<b>${esc(dev.name)} · ${esc(portLabel(dev, info.portId))}</b>`);
      if (dev.type === 'switch') lines.push(`<span class="tip-dim">Access VLAN ${esc(port.vlan)}</span>`);
      if (dev.type === 'router') lines.push(`<span class="tip-dim">${port.ip ? `${esc(port.ip)} / ${esc(port.mask)}` : '接口未配置 IP'}</span>`);
      if (dev.type === 'pc') lines.push(`<span class="tip-dim">${port.ip ? '' : ''}${peer ? `<span class="tip-good">已连接 → ${esc(peer.text)}</span>` : '未连接'}</span>`);
      else lines.push(peer ? `<span class="tip-good">已连接 → ${esc(peer.text)}</span>` : '<span class="tip-warn">未连接</span>');
      if (app.state.mode === 'cable') {
        lines.push('<span class="tip-accent">点击选择为连线端点</span>');
      } else {
        lines.push('<span class="tip-dim">点击选择所属设备</span>');
      }
      html = lines.join('');
    } else if (info.type === 'link') {
      const link = topo.links.find((l) => l.id === info.linkId);
      if (!link) return;
      const a = getDevice(topo, link.a.deviceId);
      const b = getDevice(topo, link.b.deviceId);
      html = `<b>网线</b><span class="tip-dim">${esc(a?.name)} ${esc(a ? portLabel(a, link.a.portId) : '')} ↔ ${esc(b?.name)} ${esc(b ? portLabel(b, link.b.portId) : '')}</span><span class="tip-accent">点击选中，可查看并断开</span>`;
    }

    tip.innerHTML = html;
    tip.classList.remove('hidden');
    const rect = this.el.center.getBoundingClientRect();
    const tipW = 300;
    const tipH = 96;
    let left = x - rect.left + 18;
    let top = y - rect.top + 18;
    if (left + tipW > rect.width - 8) left = x - rect.left - tipW - 18;
    if (top + tipH > rect.height - 8) top = y - rect.top - tipH - 18;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${Math.max(8, top)}px`;
  }

  /* ------------------------------- Toast ------------------------------- */

  toast(message, kind = 'info') {
    const stack = this.el.toastStack;
    // 相同内容紧接着重复出现时不重复堆叠（例如连续点按同一按钮）
    const last = stack.lastElementChild;
    if (last && last.dataset.msg === message) {
      last.classList.remove('out');
      return;
    }
    while (stack.children.length >= 3) stack.removeChild(stack.firstElementChild);
    const div = document.createElement('div');
    div.className = `toast ${kind === 'info' ? '' : kind}`;
    div.dataset.msg = message;
    div.textContent = message;
    stack.appendChild(div);
    setTimeout(() => {
      div.classList.add('out');
      setTimeout(() => div.remove(), 320);
    }, 3200);
  }

  /* ------------------------------- 实验报告 ------------------------------- */

  reportData() {
    return buildReport(this.app.state, { url: window.location.href });
  }

  downloadFile(filename, content, mime) {
    try {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return true;
    } catch (err) {
      this.toast(`导出失败：${err?.message || err}`, 'err');
      return false;
    }
  }

  /** 导出可直接打印 / 另存 PDF 的完整 HTML 实验报告 */
  exportReportHtml() {
    const data = this.reportData();
    const html = renderReportHtml(data);
    const name = safeFileName(data.student.name || getScenarioMeta(this.app.state.scenarioId).title);
    const filename = `实验报告-${name}-${reportStamp(data.generatedAt)}.html`;
    if (this.downloadFile(filename, html, 'text/html;charset=utf-8')) {
      this.toast(`已导出：${filename}（用浏览器打开后可打印或另存为 PDF）`, 'ok');
    }
  }

  /** 导出原始实验过程记录（JSON），便于二次统计或教师批量分析 */
  exportReportJson() {
    const data = this.reportData();
    const payload = {
      app: '虚拟机房网络配置教学系统（3D）',
      schema: 'tracer-vr-journal-v1',
      generatedAt: data.generatedAt,
      url: data.url,
      student: data.student,
      experimentStart: data.experimentStart,
      experimentEnd: data.experimentEnd,
      completed: this.app.state.completed,
      quiz: this.app.state.quiz,
      journal: data.journal,
    };
    const name = safeFileName(data.student.name || getScenarioMeta(this.app.state.scenarioId).title);
    const filename = `实验过程记录-${name}-${reportStamp(data.generatedAt)}.json`;
    if (this.downloadFile(filename, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8')) {
      this.toast(`已导出：${filename}`, 'ok');
    }
  }

  confirmClearJournal() {
    this.openModal({
      kicker: '清空记录',
      title: '清空实验记录？',
      body: `<div class="report-weak"><div class="weak-item"><span class="wk-count">!</span><div><div class="wk-label">将删除全部实验过程记录（含错误、失败 ping、测验记录）</div><div class="wk-detail">场景里的连线、设备配置与任务进度不会改变；清空后将立即开始一条新的实验记录。此操作不可恢复，如需保留请先导出报告或 JSON。</div></div></div></div>`,
      foot: '<button class="btn btn-ghost" data-action="close-modal">取消</button><button class="btn btn-danger" data-action="report-clear-confirm">确认清空</button>',
    });
  }

  reportTimelineHtml(data, limitPerScenario = 80) {
    return data.scenarios
      .map((s) => {
        const entries = s.entries.length > limitPerScenario ? s.entries.slice(-limitPerScenario) : s.entries;
        const note =
          s.entries.length > limitPerScenario
            ? `<div class="report-note">仅预览最近 ${limitPerScenario} 条（本场景共 ${s.entries.length} 条），完整记录请导出报告 / JSON。</div>`
            : '';
        const rows = entries
          .map((e) => {
            const meta = typeMeta(e.type);
            const details = [];
            if (e.detail) details.push(`<div class="re-detail">${esc(e.detail)}</div>`);
            if (e.ok === false && e.hint) details.push(`<div class="re-hint">建议：${esc(e.hint)}</div>`);
            return `<div class="report-entry ${e.ok === false ? 'bad' : ''}">
              <div class="re-head"><span class="re-time">${esc(fmtTime(e.t))} · ${esc(fmtElapsed(e.t, data.experimentStart))}</span><span class="tag" style="border:1px solid var(--line-2);padding:0 6px;border-radius:6px;font-size:10.5px;color:#b9cbe0">${esc(meta.label)}</span><span class="re-result">${e.ok === false ? '✗ 失败 / 错误' : '✓ 完成'}</span></div>
              <div class="re-text">${esc(e.text || '')}</div>
              ${details.join('')}
            </div>`;
          })
          .join('');
        return `<div class="report-group-title">${esc(s.title)} · ${s.entries.length} 步 · 错误/失败 ${s.errorCount} 次${s.completed ? ' · ✓ 已完成' : ''}</div>${rows}${note}`;
      })
      .join('');
  }

  openReportModal() {
    const data = this.reportData();
    const o = data.overall;
    const stu = data.student;
    const weak = data.weakPoints.length
      ? `<div class="report-weak">${data.weakPoints
          .map(
            (w) => `<div class="weak-item"><span class="wk-count">${w.count} 次</span><div><div class="wk-label">${esc(w.kind)} · ${esc(w.label)}</div><div class="wk-detail">${esc(w.advice || w.latestDetail || '')}</div></div></div>`,
          )
          .join('')}</div>`
      : '<div class="report-empty">本次实验暂未出现 ping 失败、测验答错或操作错误。</div>';
    const body = `
      <div class="report-student">
        <div class="field"><label>学生姓名</label><input id="report-name" maxlength="30" value="${esc(stu.name)}" placeholder="用于报告抬头" /></div>
        <div class="field"><label>班级 / 学号</label><input id="report-cls" maxlength="30" value="${esc(stu.cls)}" placeholder="如：网络 2301 / 20230101" /></div>
        <div class="field"><label>小组</label><input id="report-group" maxlength="30" value="${esc(stu.group)}" placeholder="如：第 3 组" /></div>
        <button type="button" class="btn btn-ghost" data-action="report-save-student">保存信息</button>
      </div>
      <div class="report-summary">
        <div class="report-stat"><div class="n">${o.entries}</div><div class="l">记录步数</div></div>
        <div class="report-stat ${o.errors ? 'bad' : ''}"><div class="n">${o.errors}</div><div class="l">错误 / 失败</div></div>
        <div class="report-stat ok"><div class="n">${o.pingOk}</div><div class="l">ping 连通</div></div>
        <div class="report-stat ${o.pingFail ? 'bad' : ''}"><div class="n">${o.pingFail}</div><div class="l">ping 不通</div></div>
        <div class="report-stat"><div class="n">${o.completedTasks}/${o.tasksTotal}</div><div class="l">完成任务</div></div>
        <div class="report-stat"><div class="n">${data.quiz ? `${data.quiz.score}/${data.quiz.total}` : '未测'}</div><div class="l">测验得分</div></div>
      </div>
      <div class="report-section-title">薄弱知识点（按出现次数排序，供教师参考）</div>
      ${weak}
      <div class="report-section-title">完整过程记录（含错误与失败；失败条目以红色标出并附建议）</div>
      <div class="report-timeline">${this.reportTimelineHtml(data)}</div>
      <div class="report-note">共 ${data.journal.length} 步，用时 ${esc(fmtDuration(data.elapsedSec))}；记录保存在本浏览器本地，换设备请先导出报告。导出 HTML 后可直接打印或另存为 PDF。</div>
    `;
    const foot = `
      <button class="btn btn-ghost" data-action="close-modal">关闭</button>
      <button class="btn btn-ghost" data-action="report-clear">清空记录</button>
      <button class="btn btn-ghost" data-action="report-export-json">导出 JSON</button>
      <button class="btn btn-primary" data-action="report-export-html">导出实验报告 (HTML)</button>
    `;
    this.openModal({
      kicker: '过程性评价 · 实验记录',
      title: '实验报告',
      sub: '记录每一步操作与错误，展示从“不通”到“连通”的完整过程',
      body,
      foot,
      wide: true,
    });
  }

  /* ------------------------------- 弹窗 ------------------------------- */

  openModal({ kicker = '', title = '', sub = '', body = '', foot = '', wide = false }) {
    const el = this.el;
    el.modalCard.style.width = wide ? 'min(860px, 100%)' : '';
    el.modalCard.innerHTML = `
      <div class="modal-head">
        <div class="modal-head-main">
          ${kicker ? `<div class="modal-kicker">${esc(kicker)}</div>` : ''}
          <h2 class="modal-title">${esc(title)}</h2>
          ${sub ? `<div class="modal-sub">${esc(sub)}</div>` : ''}
        </div>
        <button class="modal-close" data-action="close-modal" title="关闭 (Esc)">✕</button>
      </div>
      <div class="modal-body">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
    `;
    el.modalRoot.classList.remove('hidden');
    // 焦点放在弹窗卡片，便于 Esc / 键盘操作
    el.modalCard.setAttribute('tabindex', '-1');
    el.modalCard.focus?.();
  }

  closeModal() {
    this.el.modalRoot.classList.add('hidden');
    this.el.modalCard.innerHTML = '';
  }

  onModalClick(e) {
    const app = this.app;
    const target = e.target.closest('[data-action]');
    if (!target) {
      // 点击遮罩关闭
      if (e.target.classList.contains('modal-backdrop')) this.closeModal();
      return;
    }
    const action = target.dataset.action;
    if (action === 'close-modal') {
      this.closeModal();
    } else if (action === 'reset-confirm') {
      this.closeModal();
      app.resetScenario();
    } else if (action === 'next-task') {
      const next = target.dataset.next;
      this.closeModal();
      if (next) app.selectScenario(next);
    } else if (action === 'quiz-submit') {
      this.submitQuizFromModal();
    } else if (action === 'quiz-retry') {
      app.resetQuiz();
      this.openQuizModal();
    } else if (action === 'cable-device') {
      const devId = target.dataset.device;
      this.closeModal();
      app.onCableDeviceTap(devId);
    } else if (action === 'pick-port') {
      const devId = target.dataset.device;
      const portId = target.dataset.port;
      this.closeModal();
      app.handlePortClick(devId, portId);
    } else if (action === 'menu-report' || action === 'menu-journal') {
      this.closeModal();
      this.openReportModal();
    } else if (action === 'report-save-student') {
      const nameEl = document.getElementById('report-name');
      const clsEl = document.getElementById('report-cls');
      const groupEl = document.getElementById('report-group');
      app.setStudent({ name: nameEl?.value || '', cls: clsEl?.value || '', group: groupEl?.value || '' });
      this.toast('学生信息已保存，将用于实验报告抬头。', 'ok');
    } else if (action === 'report-export-html') {
      this.exportReportHtml();
    } else if (action === 'report-export-json') {
      this.exportReportJson();
    } else if (action === 'report-clear') {
      this.confirmClearJournal();
    } else if (action === 'report-clear-confirm') {
      this.closeModal();
      app.clearJournal();
      this.openReportModal();
      this.toast('实验记录已清空，并开始新的实验记录。', 'ok');
    } else if (action === 'menu-quiz') {
      this.closeModal();
      this.openQuizModal();
    } else if (action === 'menu-help') {
      this.closeModal();
      this.openHelpModal();
    } else if (action === 'menu-reset') {
      this.closeModal();
      this.confirmReset();
    } else if (action === 'menu-fullscreen') {
      this.closeModal();
      this.toggleFullscreen();
    }
  }

  /* ------------------------------- 移动端：更多菜单 / 端口选择器 ------------------------------- */

  openMobileMenu() {
    const body = `
      <div class="mobile-menu">
        <button type="button" class="mobile-menu-btn" data-action="menu-quiz">
          <span class="mm-title">课后测验</span>
          <span class="mm-desc">6 道形成性评价题，自动判分与逐题解析</span>
        </button>
        <button type="button" class="mobile-menu-btn" data-action="menu-report">
          <span class="mm-title">实验报告</span>
          <span class="mm-desc">查看每一步操作与错误（含失败 ping、测验错题），导出 HTML / JSON 报告</span>
        </button>
        <button type="button" class="mobile-menu-btn" data-action="menu-help">
          <span class="mm-title">使用帮助</span>
          <span class="mm-desc">操作说明、触屏手势、终端命令与判定引擎说明</span>
        </button>
        <button type="button" class="mobile-menu-btn" data-action="menu-reset">
          <span class="mm-title">重置本关</span>
          <span class="mm-desc">清空当前场景的连线、配置、进度与诊断统计</span>
        </button>
        <button type="button" class="mobile-menu-btn" data-action="menu-fullscreen">
          <span class="mm-title">全屏显示</span>
          <span class="mm-desc">把 3D 机房铺满整个屏幕</span>
        </button>
      </div>
    `;
    this.openModal({ kicker: '更多', title: '更多操作', body, foot: '<button class="btn btn-ghost" data-action="close-modal">取消</button>' });
  }

  /**
   * 触屏连线：点设备后弹出的大号端口选择器（避免手指点不中 3D 场景里的小端口）。
   * @param {object} dev
   */
  openPortPicker(dev) {
    const app = this.app;
    const topo = app.topo;
    const from = app.state.cableFrom;
    const fromDev = from ? getDevice(topo, from.deviceId) : null;
    const fromText = fromDev ? `${fromDev.name} ${portLabel(fromDev, from.portId)}` : '';
    // 起点就在当前设备上：不再列出本设备的其他端口（避免误点同一设备报错），改为列出“另一端设备”供一键切换
    if (from && from.deviceId === dev.id) {
      const fromPort = dev.ports.find((p) => p.id === from.portId);
      const otherButtons = topo.devices
        .filter((d) => d.id !== dev.id)
        .map(
          (d) =>
            `<button type="button" class="port-pick-btn" data-action="cable-device" data-device="${esc(d.id)}"><span class="pp-name">${esc(d.name)}</span><span class="pp-meta">点击选择它的端口</span></button>`,
        )
        .join('');
      this.openModal({
        kicker: '连线 · 选择端口',
        title: `${dev.name} 的端口`,
        sub: '触屏端口选择器',
        body: `
          <div class="port-pick-hint">已选起点 <b>${esc(fromText)}</b> 就在 <b>${esc(dev.name)}</b> 上，不能连接同一设备的两个端口（PC/路由器不做二层桥接）。请点击下面另一台设备，再选择它的端口；或者取消起点重新选择。</div>
          <div class="port-pick-devices-title">选择另一端设备</div>
          <div class="port-pick-grid">${otherButtons}</div>
          <div class="port-pick-devices-title">或者</div>
          <div class="port-pick-grid">
            <button type="button" class="port-pick-btn is-from" data-action="pick-port" data-device="${esc(dev.id)}" data-port="${esc(from.portId)}">
              <span class="pp-name">取消起点（${esc(fromPort ? fromPort.label : from.portId)}）</span>
              <span class="pp-meta">取消后重新选择起点端口</span>
            </button>
          </div>
        `,
        foot: '<button class="btn btn-ghost" data-action="close-modal">取消</button>',
      });
      return;
    }
    const buttons = dev.ports
      .map((p) => {
        const peer = devicePeer(topo, dev, p.id);
        let meta = '';
        if (dev.type === 'switch') {
          meta = `VLAN ${p.vlan} · ${peer ? `已连接 ${peer.text}` : '未连接'}`;
        } else if (dev.type === 'router') {
          meta = `${p.ip ? `${p.ip} / ${p.mask}` : '未配置 IP'} · ${peer ? `已连接 ${peer.text}` : '未连接'}`;
        } else {
          meta = peer ? `已连接 ${peer.text}` : '未连接';
        }
        const isFrom = !!(from && from.deviceId === dev.id && from.portId === p.id);
        return `
          <button type="button" class="port-pick-btn ${peer ? 'connected' : ''} ${isFrom ? 'is-from' : ''}"
                  data-action="pick-port" data-device="${esc(dev.id)}" data-port="${esc(p.id)}">
            <span class="pp-name">${esc(p.label)}${isFrom ? ' · 起点' : ''}</span>
            <span class="pp-meta">${esc(meta)}</span>
          </button>`;
      })
      .join('');
    const hint = from
      ? `已选起点：<b>${esc(fromText)}</b>。请选择 <b>${esc(dev.name)}</b> 上的目标端口完成连接（已有连线的端口会被新连线替换）。`
      : `点击 <b>${esc(dev.name)}</b> 的一个端口作为连线起点，再点击另一台设备完成连接（已有连线的端口会被新连线替换）。`;
    this.openModal({
      kicker: '连线 · 选择端口',
      title: `${dev.name} 的端口`,
      sub: '触屏端口选择器',
      body: `<div class="port-pick-hint">${hint}</div><div class="port-pick-grid">${buttons}</div>`,
      foot: '<button class="btn btn-ghost" data-action="close-modal">取消</button>',
    });
  }

  /* ------------------------------- 完成弹窗 ------------------------------- */

  showCompletionModal(task, ev) {
    const app = this.app;
    const stats = app.getPingStats();
    const tasks = TASKS;
    const idx = tasks.findIndex((t) => t.id === task.id);
    const next = idx >= 0 && idx < tasks.length - 1 ? tasks[idx + 1] : tasks[0];
    const nextLabel = idx >= 0 && idx < tasks.length - 1 ? `下一任务：${next.title}` : '回到任务 1';
    const doneSteps = ev.steps.filter((s) => s.ok).length;
    const points = [
      `已完成 <b>${doneSteps} / ${ev.steps.length}</b> 个操作步骤（教学目标全部达成），并通过系统自动检测（Ping 引擎判定连通）。`,
      `本场景共进行 <b>${stats.total}</b> 次 ping 测试：成功 ${stats.oks} 次，失败 ${stats.fails} 次。`,
      stats.fails > 0 ? `已诊断并修复的失败类型：${stats.rows.map((r) => `${esc(r.label)} ×${r.count}`).join('、')}。` : '测试过程中没有出现失败，说明配置一次到位。',
      `关键知识：${esc(task.knowledge[0]?.title || '')} —— ${esc(task.knowledge[0]?.body || '')}`,
    ];
    const body = `
      <div class="complete-hero">
        <div class="trophy">🏆</div>
        <h3>${esc(task.title)} · 已完成</h3>
        <p>${esc(task.subtitle)}</p>
      </div>
      <div class="complete-summary">
        ${points.map((p) => `<div class="complete-point"><span class="ok-ic">✓</span><span>${p}</span></div>`).join('')}
      </div>
    `;
    const foot = `
      <button class="btn btn-ghost" data-action="close-modal">继续探索</button>
      <button class="btn btn-primary" data-action="next-task" data-next="${esc(next.id)}">${esc(nextLabel)}</button>
    `;
    this.openModal({ kicker: '任务完成', title: '通关成功', body, foot });
  }

  /* ------------------------------- 重置确认 ------------------------------- */

  confirmReset() {
    const meta = this.app.getScenarioMeta();
    const body = `
      <div class="confirm-body">
        将重置当前场景 <b>${esc(meta.title)}</b>：清空连线与所有地址 / VLAN / 路由配置，清空本关任务进度与诊断统计，并恢复初始状态。<br />
        此操作不可撤销。
      </div>
    `;
    const foot = `
      <button class="btn btn-ghost" data-action="close-modal">取消</button>
      <button class="btn btn-danger" data-action="reset-confirm">确认重置</button>
    `;
    this.openModal({ kicker: '重置本关', title: '确定重置？', body, foot });
  }

  /* ------------------------------- 测验 ------------------------------- */

  openQuizModal() {
    const app = this.app;
    const quiz = app.state.quiz;
    if (quiz.submitted) {
      this.renderQuizResult();
      return;
    }
    const answers = quiz.answers || {};
    const questionsHtml = QUIZ.map((q, qi) => {
      const selected = answers[q.id];
      const opts = q.options
        .map(
          (opt, oi) => `
          <label class="quiz-opt ${selected === oi ? 'selected' : ''}">
            <input type="radio" name="quiz-${esc(q.id)}" value="${oi}" ${selected === oi ? 'checked' : ''} />
            <span>${esc(opt)}</span>
          </label>`,
        )
        .join('');
      return `
        <div class="quiz-q" data-q="${esc(q.id)}">
          <div class="q-title"><span class="q-num">Q${qi + 1}.</span>${esc(q.question)}</div>
          ${opts}
        </div>`;
    }).join('');
    const answered = Object.values(answers).filter((v) => v !== null && v !== undefined).length;
    const body = `
      <div class="quiz-progress"><span class="tag tag-cyan">形成性评价</span><span>共 ${QUIZ.length} 题，已作答 ${answered} 题。提交后可查看得分与逐题解析。</span></div>
      ${questionsHtml}
    `;
    const foot = `
      <button class="btn btn-ghost" data-action="close-modal">稍后再做</button>
      <button class="btn btn-primary" data-action="quiz-submit">提交答案</button>
    `;
    this.openModal({ kicker: '课后测验', title: '网络连通性判定 · 小测', sub: '检验对子网、VLAN、网关、静态路由与回程可达性的理解', body, foot, wide: true });
    this.el.modalCard.addEventListener('change', this._quizChangeHandler || (this._quizChangeHandler = (e) => {
      const input = e.target;
      if (input?.type !== 'radio' || !input.name?.startsWith('quiz-')) return;
      this.el.modalCard.querySelectorAll(`input[name="${input.name}"]`).forEach((r) => {
        r.closest('.quiz-opt')?.classList.toggle('selected', r.checked);
      });
    }));
  }

  submitQuizFromModal() {
    const app = this.app;
    const answers = {};
    for (const q of QUIZ) {
      const input = this.el.modalCard.querySelector(`input[name="quiz-${q.id}"]:checked`);
      answers[q.id] = input ? Number(input.value) : null;
    }
    const unanswered = QUIZ.filter((q) => answers[q.id] === null).length;
    if (unanswered > 0) {
      this.toast(`还有 ${unanswered} 题未作答，请全部作答后再提交。`, 'warn');
      return;
    }
    // 转成按题目顺序的数组，App.submitQuiz 内部按 QUIZ 顺序读取
    const arr = QUIZ.map((q) => answers[q.id]);
    app.submitQuiz(arr);
    this.renderQuizResult();
  }

  renderQuizResult() {
    const app = this.app;
    const quiz = app.state.quiz;
    const answers = quiz.answers || {};
    const score = quiz.score || 0;
    const pct = Math.round((score / QUIZ.length) * 100);
    const grade = pct >= 85 ? '优秀' : pct >= 60 ? '合格' : '需要再练一练';
    const questionsHtml = QUIZ.map((q, qi) => {
      const chosen = answers[q.id];
      const opts = q.options
        .map((opt, oi) => {
          let cls = '';
          if (oi === q.answer) cls = 'correct';
          else if (oi === chosen) cls = 'wrong';
          return `
            <div class="quiz-opt ${cls}">
              <input type="radio" disabled ${oi === chosen ? 'checked' : ''} />
              <span>${esc(opt)}${oi === q.answer ? ' ✓' : oi === chosen && oi !== q.answer ? ' ✗' : ''}</span>
            </div>`;
        })
        .join('');
      return `
        <div class="quiz-q">
          <div class="q-title"><span class="q-num">Q${qi + 1}.</span>${esc(q.question)}</div>
          ${opts}
          <div class="quiz-explanation"><b>解析：</b>${esc(q.explanation)}</div>
        </div>`;
    }).join('');
    const body = `
      <div class="quiz-score">
        <div class="score-ring" style="--pct:${pct}"><span>${score} / ${QUIZ.length}</span></div>
        <div class="score-text">
          <div class="big">得分 ${score} / ${QUIZ.length} · ${grade}</div>
          <div class="small">红色为错选、绿色为正确答案。建议把做错的题目对应到知识卡片再回顾一遍，并回到 3D 场景中动手验证。</div>
        </div>
      </div>
      ${questionsHtml}
    `;
    const foot = `
      <button class="btn btn-ghost" data-action="quiz-retry">重新作答</button>
      <button class="btn btn-primary" data-action="close-modal">关闭</button>
    `;
    this.openModal({ kicker: '课后测验 · 结果', title: '测验结果与解析', body, foot, wide: true });
  }

  /* ------------------------------- 帮助 ------------------------------- */

  openHelpModal() {
    const body = `
      <div class="help-grid">
        <div class="help-card">
          <h5>快速上手</h5>
          <ul>
            <li><b>选择设备</b>：点击 3D 场景中的 PC / 交换机 / 路由器，在右侧面板配置。</li>
            <li><b>连线</b>：点击左上角“连线”，依次点击两个端口（蓝色光点）完成接线；已连接端口会被替换。</li>
            <li><b>Ping</b>：选中 PC 后在“连通性测试”输入目标 IP，或在终端输入 <span class="kbd">ping 192.168.1.20</span>。</li>
            <li><b>排错</b>：查看诊断报告的“原因”“建议”和“诊断过程”，按阶段定位问题。</li>
          </ul>
        </div>
        <div class="help-card">
          <h5>视角与快捷键</h5>
          <ul>
            <li>左键拖动旋转 · 滚轮缩放 · 右键拖动平移</li>
            <li><span class="kbd">1</span> 选择模式 · <span class="kbd">2</span> 连线模式</li>
            <li><span class="kbd">F</span> 聚焦选中设备 · <span class="kbd">0</span> 回到全景</li>
            <li><span class="kbd">Esc</span> 取消连线 / 取消选择 / 关闭弹窗</li>
            <li>选中设备后点击检查器右上角准星可聚焦；点击线缆可断开。</li>
          </ul>
        </div>
        <div class="help-card">
          <h5>终端命令</h5>
          <ul>
            <li>PC：<span class="kbd">ipconfig</span> · <span class="kbd">ping &lt;IP&gt;</span> · <span class="kbd">show interfaces status</span></li>
            <li>交换机：<span class="kbd">show vlan brief</span> · <span class="kbd">show interfaces status</span></li>
            <li>路由器：<span class="kbd">show ip interface brief</span> · <span class="kbd">show ip route</span></li>
            <li>通用：<span class="kbd">help</span> · <span class="kbd">clear</span>；上下方向键可翻历史命令。</li>
            <li>简化规则：只有 PC 可以主动发起 ping。</li>
          </ul>
        </div>
        <div class="help-card">
          <h5>连通性判定引擎</h5>
          <p>分层判定并给出原因：源/目标地址 → 物理链路与 VLAN → 默认网关 → 路由（最长前缀匹配，静态 + 直连）→ 回程。规则与课程一致，做教学简化：不模拟 ARP 缓存/STP/动态路由协议。</p>
          <p>任何“不通”都会返回明确的失效阶段、原因码与排错建议；3D 场景中的线缆与报文标签显示的是引擎计算出的真实路径。</p>
        </div>
        <div class="help-card">
          <h5>教学任务与数据</h5>
          <p>顶部可切换 6 个任务与自由实训。任务步骤由系统实时检测（连线 / 地址 / VLAN / 路由 / ping 结果），失败原因分类统计在左侧“诊断统计”。</p>
          <p>配置与进度自动保存在浏览器本地（localStorage）；可用“重置本关”恢复初始状态。</p>
        </div>
        <div class="help-card">
          <h5>写实细节</h5>
          <p>机房、机柜、PC、交换机、路由器的材质与贴图（地板、木纹、面板丝印、白板、海报等）均由程序实时生成，无外部图片；PC 屏幕会实时显示地址、链路状态与最近一次 ping 结果。</p>
          <p>提示：俯视视角下天花板会自动隐藏；选中 PC 后使用准星可近距离查看屏幕。</p>
        </div>
      </div>
    `;
    const foot = '<button class="btn btn-primary" data-action="close-modal">知道了</button>';
    this.openModal({ kicker: '使用帮助', title: '使用说明与教学提示', body, foot, wide: true });
  }
}

export { getScenarioMeta, getTaskByScenario, typeName };
