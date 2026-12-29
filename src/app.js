/**
 * 应用控制器：状态、持久化、业务规则（配置校验 / 连线 / ping / 任务检测 / 测验 / 终端）。
 * 3D 场景（Scene3D）与界面（UI）通过本类协作：UI 调方法，Scene3D 通过回调通知交互。
 */

import { ping } from './core/engine.js';
import { parseIp, parseMask, formatIp, isSpecialUseIp } from './core/ip.js';
import {
  getDevice,
  getPort,
  getLinkAt,
  getLinkById,
  makeLink,
  portLabel,
  CABLE_COLORS,
  typeName,
} from './core/topology.js';
import { SCENARIOS, DEFAULT_SCENARIO, createTopology, getScenarioMeta } from './core/scenarios.js';
import {
  getTaskByScenario,
  evaluateTask,
  QUIZ,
  FREE_GUIDE,
} from './core/lessons.js';
import { runCommand } from './core/commands.js';
import { QUIZ_TOPICS } from './core/report.js';

const STORAGE_KEY = 'tracer-vr:v1';
const STORAGE_VERSION = 1;

export class App {
  constructor() {
    this.scene3d = null;
    this.ui = null;
    this.state = {
      scenarioId: DEFAULT_SCENARIO,
      topo: null,
      selectedDeviceId: null,
      selectedLinkId: null,
      mode: 'select',
      cableFrom: null,
      showTaskPanel: true,
      showTerminal: false,
      console: {},
      history: {},
      inspected: {},
      completed: {},
      quiz: { answers: {}, submitted: false, score: 0 },
      lastPing: null,
      // 实验过程记录：每一步操作、每一次错误/失败与修复过程
      journal: [],
      journalStart: null,
      student: { name: '', cls: '', group: '' },
    };
    this.savedTopologies = {};
    this.linkSeq = 0;
    this.storageAvailable = true;
    this.stepSnap = {};
  }

  /* ------------------------------ 初始化 ------------------------------ */

  init(scene3d, ui) {
    this.scene3d = scene3d;
    this.ui = ui;
    const viewport = document.getElementById('viewport');
    scene3d.init(viewport, {
      onSelectDevice: (id) => this.selectDevice(id),
      onSelectLink: (id) => this.selectLink(id),
      onPortClick: (deviceId, portId) => this.handlePortClick(deviceId, portId),
      onCableDeviceTap: (deviceId) => this.onCableDeviceTap(deviceId),
      onHover: (info, x, y) => this.ui.showHover(info, x, y),
    });

    const saved = this.readStorage();
    if (saved) {
      this.savedTopologies = saved.topologies || {};
      this.state.scenarioId = this.scenariosInclude(saved.scenarioId) ? saved.scenarioId : DEFAULT_SCENARIO;
      this.state.history = saved.history || {};
      this.state.inspected = saved.inspected || {};
      this.state.completed = saved.completed || {};
      this.state.quiz = saved.quiz && typeof saved.quiz === 'object' ? saved.quiz : this.state.quiz;
      if (typeof saved.showTaskPanel === 'boolean') this.state.showTaskPanel = saved.showTaskPanel;
      if (typeof saved.showTerminal === 'boolean') this.state.showTerminal = saved.showTerminal;
      if (Array.isArray(saved.journal)) this.state.journal = saved.journal.filter((e) => e && typeof e === 'object');
      if (typeof saved.journalStart === 'number') this.state.journalStart = saved.journalStart;
      if (saved.student && typeof saved.student === 'object') {
        this.state.student = {
          name: String(saved.student.name || ''),
          cls: String(saved.student.cls || ''),
          group: String(saved.student.group || ''),
        };
      }
    }

    this.state.topo = this.resolveTopology(this.state.scenarioId);
    this.savedTopologies[this.state.scenarioId] = this.state.topo;

    // 移动端默认收起侧栏与终端，让 3D 机房占满屏幕；需要的面板通过顶部按钮呼出
    if (window.innerWidth <= 900) {
      this.state.showTaskPanel = false;
      this.state.showTerminal = false;
    }

    scene3d.loadTopology(this.state.topo);
    scene3d.setMode('select');
    this.ui.renderAll();
    this.ui.updatePanels();

    // 读取已有进度作为步骤基线（不把“以前完成过的步骤”再次记为本次新完成）
    this.syncStepSnapshot();
    if (!this.state.journal.length) {
      this.state.journalStart = Date.now();
      this.log('system', true, `开始实验：${getScenarioMeta(this.state.scenarioId).title}`, {
        detail: '从这一刻起，每一步操作、每一次错误与失败尝试都会自动记录；可在顶栏“报告”查看并导出实验报告。',
      });
    } else if (!this.state.journalStart) {
      this.state.journalStart = this.state.journal[0].t || Date.now();
    }
  }

  scenariosInclude(id) {
    return SCENARIOS.some((s) => s.id === id);
  }

  resolveTopology(scenarioId) {
    const saved = this.savedTopologies[scenarioId];
    if (saved && isValidTopology(saved)) return saved;
    return createTopology(scenarioId);
  }

  /* ------------------------------ 持久化 ------------------------------ */

  readStorage() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || data.version !== STORAGE_VERSION) return null;
      return data;
    } catch {
      this.storageAvailable = false;
      return null;
    }
  }

  save() {
    if (!this.state.topo) return;
    this.savedTopologies[this.state.scenarioId] = this.state.topo;
    const data = {
      version: STORAGE_VERSION,
      scenarioId: this.state.scenarioId,
      topologies: this.savedTopologies,
      history: this.state.history,
      inspected: this.state.inspected,
      completed: this.state.completed,
      quiz: this.state.quiz,
      showTaskPanel: this.state.showTaskPanel,
      showTerminal: this.state.showTerminal,
      journal: this.state.journal,
      journalStart: this.state.journalStart,
      student: this.state.student,
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      this.storageAvailable = false;
    }
  }

  /* ------------------------------ 实验过程记录 ------------------------------ */

  /**
   * 追加一条实验过程记录并持久化。
   * @param {string} type system|cable|config|ping|terminal|step|task|quiz|error
   * @param {boolean} ok 操作是否成功（失败 / 错误 / 不通 传 false）
   * @param {string} text 操作或现象的一句话描述
   * @param {object} [extra] category/label/code/detail/hint/fromName/targetIp/scenarioId
   */
  log(type, ok, text, extra = {}) {
    const now = typeof extra.t === 'number' ? extra.t : Date.now();
    const entry = {
      t: now,
      sid: extra.scenarioId || this.state.scenarioId,
      type,
      ok: ok !== false,
      text: String(text || ''),
    };
    for (const key of ['category', 'label', 'code', 'detail', 'hint', 'fromName', 'targetIp']) {
      if (extra[key] !== undefined && extra[key] !== null && extra[key] !== '') entry[key] = String(extra[key]);
    }
    if (!Array.isArray(this.state.journal)) this.state.journal = [];
    this.state.journal.push(entry);
    if (this.state.journal.length > 2000) this.state.journal.splice(0, this.state.journal.length - 2000);
    if (!this.state.journalStart) this.state.journalStart = now;
    this.save();
    return entry;
  }

  logError(text, extra = {}) {
    return this.log('error', false, text, {
      category: '操作规范',
      label: '操作 / 输入错误',
      ...extra,
    });
  }

  /** 清空实验记录（场景配置与进度保持不变），开始一次新的实验记录 */
  clearJournal() {
    this.state.journal = [];
    this.state.journalStart = Date.now();
    this.log('system', true, `开始新实验：${getScenarioMeta(this.state.scenarioId).title}`, {
      detail: '已清空此前的实验记录（场景配置、连线与任务进度保持不变）。',
    });
    return this.state.journal;
  }

  /** 保存报告抬头中的学生信息 */
  setStudent(values = {}) {
    const cut = (v) => String(v || '').trim().slice(0, 30);
    this.state.student = { name: cut(values.name), cls: cut(values.cls), group: cut(values.group) };
    this.save();
    return this.state.student;
  }

  /** 以当前进度为“已完成步骤”基线，避免把历史已完成步骤误记为新完成 */
  syncStepSnapshot() {
    if (!this.stepSnap) this.stepSnap = {};
    const task = this.getTask();
    if (!task) return;
    const ev = evaluateTask(task, this.state.topo, {
      history: this.getHistory(),
      inspected: this.getInspected(),
    });
    this.stepSnap[task.id] = ev.steps.map((s) => !!s.ok);
  }

  /* ------------------------------ 便捷读取 ------------------------------ */

  get topo() {
    return this.state.topo;
  }

  getScenarioMeta(id = this.state.scenarioId) {
    return getScenarioMeta(id);
  }

  getTask() {
    return getTaskByScenario(this.state.scenarioId);
  }

  getHistory() {
    const id = this.state.scenarioId;
    if (!this.state.history[id]) this.state.history[id] = [];
    return this.state.history[id];
  }

  getInspected() {
    const id = this.state.scenarioId;
    if (!this.state.inspected[id]) this.state.inspected[id] = {};
    return this.state.inspected[id];
  }

  getConsole(deviceId) {
    if (!this.state.console[deviceId]) this.state.console[deviceId] = [];
    return this.state.console[deviceId];
  }

  getSelectedDevice() {
    const id = this.state.selectedDeviceId;
    return id ? getDevice(this.state.topo, id) : null;
  }

  getSelectedLink() {
    const id = this.state.selectedLinkId;
    return id ? getLinkById(this.state.topo, id) : null;
  }

  getTargets(excludeDeviceId = null) {
    const list = [];
    for (const d of this.state.topo.devices) {
      if (d.type === 'pc' && d.ip) {
        if (d.id !== excludeDeviceId) list.push({ ip: d.ip, label: d.name });
      } else if (d.type === 'router') {
        for (const p of d.ports) {
          if (p.ip) list.push({ ip: p.ip, label: `${d.name} ${p.label}` });
        }
      }
    }
    return list;
  }

  getSuggestedTarget(deviceId) {
    if (this.state.lastPing && this.state.lastPing.from === deviceId) return this.state.lastPing.targetIp;
    const dev = getDevice(this.state.topo, deviceId);
    const others = this.state.topo.devices.filter((d) => d.type === 'pc' && d.id !== deviceId && d.ip);
    if (others.length) return others[0].ip;
    const list = this.getTargets(deviceId);
    if (dev?.ip) {
      const nonSelf = list.filter((t) => t.ip !== dev.ip);
      if (nonSelf.length) return nonSelf[0].ip;
    }
    return list[0]?.ip || '';
  }

  getPingStats() {
    const hist = this.getHistory();
    const map = new Map();
    let fails = 0;
    let oks = 0;
    for (const h of hist) {
      if (h.ok) {
        oks++;
        continue;
      }
      fails++;
      const key = h.label || h.category || h.code || '未知';
      map.set(key, (map.get(key) || 0) + 1);
    }
    const rows = [...map.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
    return { total: hist.length, oks, fails, rows, latest: hist[hist.length - 1] || null };
  }

  getQuizProgress() {
    return {
      total: QUIZ.length,
      answered: Object.keys(this.state.quiz.answers || {}).filter((k) => this.state.quiz.answers[k] !== undefined && this.state.quiz.answers[k] !== null).length,
      submitted: !!this.state.quiz.submitted,
      score: this.state.quiz.score || 0,
    };
  }

  /* ------------------------------ 选择与模式 ------------------------------ */

  selectDevice(deviceId) {
    this.state.selectedDeviceId = deviceId || null;
    this.state.selectedLinkId = null;
    if (deviceId) {
      const ins = this.getInspected();
      if (!ins[deviceId]) {
        ins[deviceId] = true;
        this.save();
      }
    }
    this.scene3d.setSelection(this.state.selectedDeviceId, null);
    this.ui.renderInspector();
    this.ui.renderTaskPanel();
    this.ui.renderTerminal();
    // 移动端：选中设备时自动收起任务抽屉，让检查器（底部面板）露出来
    if (window.innerWidth <= 900 && this.state.showTaskPanel) this.state.showTaskPanel = false;
    this.ui.updatePanels();
    this.updateTaskCompletion(false);
  }

  selectLink(linkId) {
    this.state.selectedLinkId = linkId || null;
    this.state.selectedDeviceId = null;
    this.scene3d.setSelection(null, this.state.selectedLinkId);
    this.ui.renderInspector();
    this.ui.renderTerminal();
    this.ui.updatePanels();
    this.ui.updateToolbar();
  }

  setMode(mode) {
    if (mode !== 'select' && mode !== 'cable') return;
    this.state.mode = mode;
    this.state.cableFrom = null;
    this.scene3d.setMode(mode);
    this.scene3d.setCableFrom(null);
    this.ui.updateToolbar();
    this.ui.updateHint();
    if (mode === 'cable') {
      this.ui.toast('连线模式：依次点击两个端口即可连接网线（已连接的端口会被新连线替换）。', 'info');
    }
  }

  /** 触屏连线：点设备后弹出端口选择器（避免手指难以点中 3D 里的小端口） */
  onCableDeviceTap(deviceId) {
    if (this.state.mode !== 'cable') return;
    const dev = getDevice(this.state.topo, deviceId);
    if (!dev) return;
    this.ui.openPortPicker(dev);
  }

  handlePortClick(deviceId, portId) {
    if (this.state.mode !== 'cable') return;
    const from = this.state.cableFrom;
    if (!from) {
      this.state.cableFrom = { deviceId, portId };
      this.scene3d.setCableFrom(this.state.cableFrom);
      this.ui.updateHint();
      if (this.ui.isMobile?.()) {
        const dev = getDevice(this.state.topo, deviceId);
        this.ui.toast(`已选择起点 ${dev?.name || ''} ${dev ? portLabel(dev, portId) : ''}，请点击另一端设备上的端口。`, 'info');
      }
      return;
    }
    if (from.deviceId === deviceId && from.portId === portId) {
      const dev0 = getDevice(this.state.topo, deviceId);
      this.log('cable', true, `取消连线起点：${dev0?.name || ''} ${dev0 ? portLabel(dev0, portId) : portId}`, {
        detail: '再次点击已选起点端口即取消选择。',
        category: '连线',
        label: '连线操作',
      });
      this.state.cableFrom = null;
      this.scene3d.setCableFrom(null);
      this.ui.updateHint();
      return;
    }
    if (from.deviceId === deviceId) {
      const dev = getDevice(this.state.topo, deviceId);
      const fromLabel = dev ? portLabel(dev, from.portId) : from.portId;
      const toLabel = dev ? portLabel(dev, portId) : portId;
      this.log('error', false, `连线失败：不能连接同一设备的两个端口（${dev?.name || ''} ${fromLabel} ↔ ${toLabel}）`, {
        detail: 'PC 与路由器不做二层桥接，请分别连接到对端设备或交换机。',
        hint: '选择另一台设备上的端口；在触屏端口选择器中可直接点“选择另一端设备”。',
        category: '连线规则',
        label: '同设备端口互连',
        code: 'SAME_DEVICE',
      });
      this.ui.toast('不能连接同一设备的两个端口：PC 与路由器不做二层桥接，请分别连接到对端设备或交换机。', 'warn');
      return;
    }
    this.connectPorts(from, { deviceId, portId });
  }

  connectPorts(from, to) {
    const topo = this.state.topo;
    const fromDev = getDevice(topo, from.deviceId);
    const toDev = getDevice(topo, to.deviceId);
    const fromPort = getPort(fromDev, from.portId);
    const toPort = getPort(toDev, to.portId);
    if (!fromDev || !toDev || !fromPort || !toPort) {
      this.log('error', false, `连线失败：端口不存在（${from.deviceId}/${from.portId} ↔ ${to.deviceId}/${to.portId}）`, {
        detail: '设备或端口数据缺失，无法建立连线。',
        hint: '请重新选择设备与端口；必要时点击“重置本关”恢复场景。',
        category: '连线规则',
        label: '端口不存在',
      });
      this.ui.toast('端口不存在，无法连线。', 'err');
      return;
    }
    let replaced = 0;
    const removeAt = (deviceId, portId) => {
      const link = getLinkAt(topo, deviceId, portId);
      if (link) {
        topo.links = topo.links.filter((l) => l.id !== link.id);
        replaced++;
        if (this.state.selectedLinkId === link.id) this.state.selectedLinkId = null;
      }
    };
    removeAt(from.deviceId, from.portId);
    removeAt(to.deviceId, to.portId);
    const id = `l${Date.now().toString(36)}-${++this.linkSeq}`;
    const color = CABLE_COLORS[topo.links.length % CABLE_COLORS.length];
    topo.links.push(makeLink(id, from.deviceId, from.portId, to.deviceId, to.portId, color));
    this.state.cableFrom = null;
    this.scene3d.setCableFrom(null);
    this.ui.updateHint();
    this.log('cable', true, `连线：${fromDev.name} ${portLabel(fromDev, from.portId)} ↔ ${toDev.name} ${portLabel(toDev, to.portId)}`, {
      detail: replaced ? '替换了端口上原有的连线' : '',
      category: '连线',
      label: '连线操作',
    });
    const msg = `已连接 ${fromDev.name} ${portLabel(fromDev, from.portId)} ↔ ${toDev.name} ${portLabel(toDev, to.portId)}${replaced ? '（已替换原有连线）' : ''}`;
    this.afterTopologyChange({ toast: msg, kind: 'ok', links: true });
  }

  disconnectLink(linkId, silent = false) {
    const topo = this.state.topo;
    const link = getLinkById(topo, linkId);
    if (!link) return;
    const a = getDevice(topo, link.a.deviceId);
    const b = getDevice(topo, link.b.deviceId);
    topo.links = topo.links.filter((l) => l.id !== linkId);
    if (this.state.selectedLinkId === linkId) this.state.selectedLinkId = null;
    if (a && b) {
      this.log('cable', true, `断开网线：${a.name} ${portLabel(a, link.a.portId)} ↔ ${b.name} ${portLabel(b, link.b.portId)}`, {
        detail: '两端端口恢复为未连接状态。',
        category: '连线',
        label: '连线操作',
      });
    }
    if (!silent && a && b) {
      this.afterTopologyChange({
        toast: `已断开 ${a.name} ${portLabel(a, link.a.portId)} ↔ ${b.name} ${portLabel(b, link.b.portId)}`,
        kind: 'info',
        links: true,
      });
    } else {
      this.afterTopologyChange({ links: true });
    }
  }

  disconnectPort(deviceId, portId) {
    const link = getLinkAt(this.state.topo, deviceId, portId);
    if (link) this.disconnectLink(link.id);
  }

  /* ------------------------------ 配置写入 ------------------------------ */

  applyPcConfig(deviceId, values) {
    const dev = getDevice(this.state.topo, deviceId);
    if (!dev || dev.type !== 'pc') return { ok: false, error: '设备类型不符。' };
    const ip = String(values.ip || '').trim();
    const mask = String(values.mask || '').trim();
    const gateway = String(values.gateway || '').trim();
    const err = validatePcFields(ip, mask, gateway);
    if (err) {
      this.log('error', false, `配置 ${dev.name} 失败：${err}`, {
        detail: `输入：IP ${ip || '空'} ｜ 掩码 ${mask || '空'} ｜ 网关 ${gateway || '空'}`,
        hint: '按提示修正后重新点击“应用配置”。',
        category: '配置校验',
        label: 'PC 地址 / 掩码 / 网关',
      });
      return { ok: false, error: err };
    }
    const before = `IP ${dev.ip || '空'} / ${dev.mask || '空'} / 网关 ${dev.gateway || '空'}`;
    dev.ip = ip;
    dev.mask = mask;
    dev.gateway = gateway;
    const after = `IP ${ip || '空'} / ${mask || '空'} / 网关 ${gateway || '空'}`;
    this.log('config', true, `配置 ${dev.name}：${after}`, {
      detail: before === after ? '配置未发生变化' : `修改前：${before}`,
      category: '设备配置',
      label: 'PC 地址配置',
    });
    this.afterTopologyChange({ toast: `${dev.name} 配置已应用`, kind: 'ok' });
    return { ok: true };
  }

  applySwitchConfig(deviceId, vlanMap) {
    const dev = getDevice(this.state.topo, deviceId);
    if (!dev || dev.type !== 'switch') return { ok: false, error: '设备类型不符。' };
    const updates = [];
    const beforeMap = {};
    for (const port of dev.ports) beforeMap[port.id] = port.vlan;
    for (const port of dev.ports) {
      const raw = String(vlanMap[port.id] ?? '').trim();
      const n = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isInteger(n) || n < 1 || n > 4094) {
        const err = `${port.label} 的 VLAN “${raw}” 无效：应为 1~4094 的整数。`;
        this.log('error', false, `配置 ${dev.name} VLAN 失败：${err}`, {
          detail: `输入：${dev.ports.map((p) => `${p.label}=${vlanMap[p.id] ?? '空'}`).join('，')}`,
          hint: 'VLAN 应为 1~4094 的整数，例如 10 或 1。',
          category: '配置校验',
          label: '交换机 VLAN 配置',
        });
        return { ok: false, error: err };
      }
      updates.push([port, n]);
    }
    for (const [port, n] of updates) port.vlan = n;
    const changes = dev.ports
      .filter((p) => beforeMap[p.id] !== p.vlan)
      .map((p) => `${p.label}：${beforeMap[p.id]} → ${p.vlan}`);
    this.log('config', true, `应用 ${dev.name} 端口 VLAN 配置`, {
      detail: changes.length
        ? `变更：${changes.join('，')}`
        : `配置未发生变化（${dev.ports.map((p) => `${p.label}=${p.vlan}`).join('，')}）`,
      category: '设备配置',
      label: '交换机 VLAN 配置',
    });
    this.afterTopologyChange({ toast: `${dev.name} 的 VLAN 配置已应用`, kind: 'ok' });
    return { ok: true };
  }

  applyRouterConfig(deviceId, ifaceMap) {
    const dev = getDevice(this.state.topo, deviceId);
    if (!dev || dev.type !== 'router') return { ok: false, error: '设备类型不符。' };
    const updates = [];
    const inputSummary = dev.ports
      .map((p) => `${p.label}：${ifaceMap[p.id]?.ip || '空'}/${ifaceMap[p.id]?.mask || '空'}`)
      .join('；');
    for (const port of dev.ports) {
      const ip = String(ifaceMap[port.id]?.ip || '').trim();
      const mask = String(ifaceMap[port.id]?.mask || '').trim();
      if (!ip && !mask) {
        updates.push([port, '', '']);
        continue;
      }
      if (!ip || !mask) {
        const err = `${port.label}：IP 地址与子网掩码需同时填写，或同时留空。`;
        this.log('error', false, `配置 ${dev.name} 接口失败：${err}`, {
          detail: `输入：${inputSummary}`,
          hint: '每个接口要么同时填写 IP 与掩码，要么同时留空。',
          category: '配置校验',
          label: '路由器接口配置',
        });
        return { ok: false, error: err };
      }
      const err = validateInterface(port.label, ip, mask);
      if (err) {
        this.log('error', false, `配置 ${dev.name} 接口失败：${err}`, {
          detail: `输入：${inputSummary}`,
          hint: '检查接口 IP 与掩码是否为合法的主机地址（不能用网络地址 / 广播地址）。',
          category: '配置校验',
          label: '路由器接口配置',
        });
        return { ok: false, error: err };
      }
      updates.push([port, ip, mask]);
    }
    const beforeMap = {};
    for (const port of dev.ports) beforeMap[port.id] = port.ip ? `${port.ip}/${port.mask}` : '未配置';
    for (const [port, ip, mask] of updates) {
      port.ip = ip;
      port.mask = mask;
    }
    const changes = dev.ports
      .map((p) => {
        const after = p.ip ? `${p.ip}/${p.mask}` : '未配置';
        return beforeMap[p.id] !== after ? `${p.label}：${beforeMap[p.id]} → ${after}` : null;
      })
      .filter(Boolean);
    this.log('config', true, `应用 ${dev.name} 接口配置`, {
      detail: changes.length ? `变更：${changes.join('；')}` : '配置未发生变化',
      category: '设备配置',
      label: '路由器接口配置',
    });
    this.afterTopologyChange({ toast: `${dev.name} 的接口配置已应用`, kind: 'ok' });
    return { ok: true };
  }

  addRoute(deviceId, values) {
    const dev = getDevice(this.state.topo, deviceId);
    if (!dev || dev.type !== 'router') return { ok: false, error: '设备类型不符。' };
    const net = String(values.network || '').trim();
    const mask = String(values.mask || '').trim();
    const nextHop = String(values.nextHop || '').trim();
    const fail = (err, hint = '') => {
      this.log('error', false, `在 ${dev.name} 添加静态路由失败：${err}`, {
        detail: `输入：目标 ${net || '空'} / 掩码 ${mask || '空'} / 下一跳 ${nextHop || '空'}`,
        hint: hint || '按提示修正三项后重新添加；下一跳必须是直连可达的路由器接口地址。',
        category: '配置校验',
        label: '静态路由配置',
      });
      return { ok: false, error: err };
    };
    if (!net || !mask || !nextHop) {
      return fail('请完整填写目标网段、子网掩码和下一跳地址。', '三个字段都必须填写。');
    }
    const netU = parseIp(net);
    if (netU === null) return fail('目标网段格式不正确，应为网络地址（如 192.168.3.0）。', '例如 192.168.3.0。');
    const mi = parseMask(mask);
    if (!mi) {
      return fail('子网掩码无效：应为连续的点分十进制形式（如 255.255.255.0；默认路由用 0.0.0.0）。');
    }
    if (mi.prefix >= 1 && ((netU & mi.mask) >>> 0) !== netU) {
      return fail(
        `目标网段应为网络地址：按掩码 ${mask} 计算应填写 ${formatIp((netU & mi.mask) >>> 0)}。`,
        '目标网段要写网络地址（主机位全 0），例如 192.168.3.0/24。',
      );
    }
    const nhU = parseIp(nextHop);
    if (nhU === null) return fail('下一跳地址格式不正确。', '例如 10.0.0.2 或 192.168.2.2。');
    if (nhU === 0 || isSpecialUseIp(nextHop)) {
      return fail('下一跳地址不能是 0.0.0.0、环回、组播或保留地址。');
    }
    if ((dev.routes || []).some((r) => parseIp(r.network) === netU && parseMask(r.mask)?.mask === mi.mask)) {
      return fail('该目标网段已存在静态路由，请先删除原有路由，再添加新的下一跳。');
    }
    const normalized = { network: formatIp(netU), mask: formatIp(mi.mask), nextHop: formatIp(nhU) };
    if (!dev.routes) dev.routes = [];
    dev.routes.push(normalized);
    this.log('config', true, `在 ${dev.name} 添加静态路由：${normalized.network}/${mi.prefix} → 下一跳 ${normalized.nextHop}`, {
      detail: `目标网段 ${normalized.network} / 掩码 ${normalized.mask} / 下一跳 ${normalized.nextHop}`,
      category: '设备配置',
      label: '静态路由配置',
    });
    this.afterTopologyChange({
      toast: `已在 ${dev.name} 添加静态路由 ${normalized.network}/${mi.prefix} → ${normalized.nextHop}`,
      kind: 'ok',
    });
    return { ok: true };
  }

  removeRoute(deviceId, index) {
    const dev = getDevice(this.state.topo, deviceId);
    if (!dev || dev.type !== 'router') return;
    if (!dev.routes || index < 0 || index >= dev.routes.length) return;
    const [removed] = dev.routes.splice(index, 1);
    this.log('config', true, `删除 ${dev.name} 的静态路由：${removed.network}/${removed.mask} → ${removed.nextHop}`, {
      category: '设备配置',
      label: '静态路由配置',
    });
    this.afterTopologyChange({
      toast: `已删除 ${dev.name} 的静态路由 ${removed.network}/${removed.mask} → ${removed.nextHop}`,
      kind: 'info',
    });
  }

  afterTopologyChange({ toast = '', kind = 'ok', links = false } = {}) {
    this.state.lastPing = null;
    this.save();
    if (links) {
      this.scene3d.updateLinks(this.state.topo);
    } else {
      this.scene3d.refresh(this.state.topo, null);
    }
    this.ui.renderInspector();
    this.ui.renderTaskPanel();
    this.ui.renderTerminal();
    this.updateTaskCompletion(true);
    if (toast) this.ui.toast(toast, kind);
  }

  /* ------------------------------ Ping ------------------------------ */

  performPing(fromDeviceId, targetIp) {
    const fromDev = getDevice(this.state.topo, fromDeviceId);
    if (!fromDev) {
      this.logError('ping 失败：未选择发起设备', {
        detail: '尚未在 3D 场景中选择发起 ping 的设备。',
        hint: '先点击一台 PC，再在“连通性测试”中输入目标地址。',
        category: '操作规范',
        label: '未选择设备',
      });
      this.ui.toast('请先选择一台 PC。', 'warn');
      return;
    }
    const target = String(targetIp || '').trim();
    if (!target) {
      this.logError(`ping 失败：${fromDev.name} 未填写目标地址`, {
        detail: '目标 IP 为空。',
        hint: '请输入目标 IP，例如 192.168.1.20。',
        category: '操作规范',
        label: '目标地址为空',
      });
      this.ui.toast('请输入目标 IP 地址，例如 192.168.1.20。', 'warn');
      return;
    }
    const res = ping(this.state.topo, { fromDeviceId, targetIp: target });
    this.handlePingResult(fromDeviceId, target, res);
  }

  handlePingResult(fromDeviceId, targetIp, res) {
    const fromDev = getDevice(this.state.topo, fromDeviceId);
    const fromName = fromDev?.name || fromDeviceId;
    const outcome = res.ok ? '连通' : `不通（${res.category} / ${res.label}）`;
    this.log('ping', res.ok, `ping ${targetIp}（${fromName} 发起）→ ${outcome}`, {
      detail: res.reason || '',
      hint: res.ok ? '' : res.hint || '',
      code: res.code,
      category: res.category,
      label: res.label,
      fromName,
      targetIp,
    });
    const hist = this.getHistory();
    hist.push({
      ok: res.ok,
      code: res.code,
      category: res.category,
      label: res.label,
      from: fromDeviceId,
      targetIp,
      at: Date.now(),
    });
    if (hist.length > 60) hist.splice(0, hist.length - 60);
    this.state.lastPing = { from: fromDeviceId, targetIp, res, at: Date.now() };
    this.save();

    this.scene3d.refresh(this.state.topo, this.state.lastPing);
    this.scene3d.playPing(this.state.topo, res);
    this.ui.renderInspector();
    this.ui.renderTaskPanel();
    this.ui.renderTerminal();
    this.updateTaskCompletion(true);
  }

  runTerminalCommand(rawInput) {
    const deviceId = this.state.selectedDeviceId;
    if (!deviceId) {
      this.logError('终端命令失败：未选择设备', {
        detail: '在终端中输入命令前，需要先在 3D 场景中选择一台设备。',
        hint: '先点击 PC / 交换机 / 路由器，再使用终端。',
        category: '操作规范',
        label: '终端未选设备',
      });
      this.ui.toast('请先在 3D 场景中选择一台设备，再在终端中输入命令。', 'warn');
      return;
    }
    const input = String(rawInput || '').trim();
    if (!input) return;
    const buf = this.getConsole(deviceId);
    const out = runCommand(this.state.topo, deviceId, input);
    if (out.clear) {
      buf.length = 0;
      this.ui.renderTerminal();
      return;
    }
    buf.push({ cls: 'cmd', text: input });
    buf.push(...out.lines);
    if (buf.length > 400) buf.splice(0, buf.length - 400);
    if (out.pingResult) {
      // ping 命令的结果由 handlePingResult 以统一的“测试”记录写入实验记录，避免重复
      this.handlePingResult(deviceId, out.pingResult.targetIp, out.pingResult);
      return;
    }
    const dev = getDevice(this.state.topo, deviceId);
    const hasErr = out.lines.some((l) => l.cls === 'err');
    const output = out.lines.map((l) => l.text).join('\n').slice(0, 600);
    this.log(
      'terminal',
      !hasErr,
      `终端（${dev?.name || deviceId}）$ ${input}`,
      hasErr
        ? {
            detail: output,
            hint: '输入 help 查看当前设备支持的命令。',
            category: '终端命令',
            label: '终端命令错误',
          }
        : { detail: output, category: '终端命令', label: '终端命令' },
    );
    this.ui.renderTerminal();
  }

  /* ------------------------------ 任务通关 ------------------------------ */

  updateTaskCompletion(showModal = true) {
    const task = this.getTask();
    if (!task) return;
    const ev = evaluateTask(task, this.state.topo, {
      history: this.getHistory(),
      inspected: this.getInspected(),
    });
    if (!this.stepSnap) this.stepSnap = {};
    const prev = this.stepSnap[task.id];
    if (Array.isArray(prev)) {
      // 任务步骤逐步达成：新增完成的步骤也进入实验记录，方便老师看到完整过程
      ev.steps.forEach((s, i) => {
        if (s.ok && !prev[i]) {
          this.log('step', true, `步骤 ${i + 1} 完成：${s.title}`, {
            detail: `当前进度：${ev.steps.filter((x) => x.ok).length}/${ev.steps.length} 步。`,
            category: '任务步骤',
            label: task.title,
          });
        }
      });
    }
    this.stepSnap[task.id] = ev.steps.map((s) => !!s.ok);

    const wasCompleted = !!this.state.completed[task.id];
    if (!ev.completed || wasCompleted) return;
    this.state.completed[task.id] = true;
    const doneCount = ev.steps.filter((s) => s.ok).length;
    this.log('task', true, `完成任务：${task.title}（${doneCount}/${ev.steps.length} 步）`, {
      detail: '所有步骤均已达标，Ping 引擎判定连通并已记录。',
      category: '任务',
      label: task.title,
    });
    this.save();
    this.ui.renderTaskPanel();
    this.ui.renderScenarioSelect();
    if (showModal) this.ui.showCompletionModal(task, ev);
  }

  /* ------------------------------ 场景与重置 ------------------------------ */

  selectScenario(scenarioId) {
    if (!this.scenariosInclude(scenarioId) || scenarioId === this.state.scenarioId) return;
    const prevTitle = getScenarioMeta(this.state.scenarioId).title;
    this.save();
    this.packetsCancel();
    this.state.scenarioId = scenarioId;
    this.state.topo = this.resolveTopology(scenarioId);
    this.savedTopologies[scenarioId] = this.state.topo;
    this.state.selectedDeviceId = null;
    this.state.selectedLinkId = null;
    this.state.cableFrom = null;
    this.state.mode = 'select';
    this.state.lastPing = null;
    this.state.console = {};
    this.scene3d.setMode('select');
    this.scene3d.setCableFrom(null);
    this.scene3d.setSelection(null, null);
    this.scene3d.loadTopology(this.state.topo);
    this.save();
    this.ui.renderAll();
    this.ui.updatePanels();
    this.syncStepSnapshot();
    const nextTitle = getScenarioMeta(scenarioId).title;
    this.log('system', true, `切换场景：${nextTitle}`, {
      detail: `从「${prevTitle}」切换到「${nextTitle}」；后续操作将记录在新场景下。`,
    });
    this.ui.toast(`已切换到：${nextTitle}`, 'info');
  }

  resetScenario() {
    const id = this.state.scenarioId;
    const meta = getScenarioMeta(id);
    this.packetsCancel();
    this.state.topo = createTopology(id);
    this.savedTopologies[id] = this.state.topo;
    delete this.state.history[id];
    delete this.state.inspected[id];
    const task = this.getTask();
    if (task) delete this.state.completed[task.id];
    this.state.lastPing = null;
    this.state.console = {};
    this.state.selectedDeviceId = null;
    this.state.selectedLinkId = null;
    this.state.cableFrom = null;
    this.state.mode = 'select';
    this.save();
    this.scene3d.setMode('select');
    this.scene3d.setCableFrom(null);
    this.scene3d.setSelection(null, null);
    this.scene3d.loadTopology(this.state.topo);
    this.ui.renderAll();
    this.ui.updatePanels();
    this.syncStepSnapshot();
    this.log('system', true, `重置本关：${meta.title}`, {
      detail: '已清空当前场景的连线、配置、进度与诊断统计；此前的操作记录仍保留在实验记录中。',
    });
    this.ui.toast(`已重置：${meta.title}`, 'ok');
  }

  packetsCancel() {
    this.scene3d?.packets?.cancel?.();
  }

  nextTaskScenario() {
    const list = SCENARIOS.filter((s) => s.kind === 'task');
    const idx = list.findIndex((s) => s.id === this.state.scenarioId);
    if (idx >= 0 && idx < list.length - 1) return list[idx + 1].id;
    // 当前是自由实训时，返回第一个任务
    return list[0]?.id || null;
  }

  /* ------------------------------ 测验 ------------------------------ */

  submitQuiz(answers) {
    let score = 0;
    const normalized = {};
    const wrong = [];
    QUIZ.forEach((q, i) => {
      const a = answers[i];
      normalized[q.id] = a === undefined ? null : a;
      if (a === q.answer) score++;
      else wrong.push({ i, q, chosen: a === undefined ? null : a });
    });
    this.state.quiz = { answers: normalized, submitted: true, score, at: Date.now() };
    this.log('quiz', true, `提交课后测验：${score} / ${QUIZ.length} 分`, {
      detail: wrong.length
        ? `答错 ${wrong.length} 题：${wrong.map((w) => QUIZ_TOPICS[w.q.id] || `第 ${w.i + 1} 题`).join('、')}`
        : '全部答对。',
      category: '测验',
      label: '课后测验',
    });
    for (const w of wrong) {
      const chosenText = w.chosen === null || w.chosen === undefined ? '未作答' : w.q.options[w.chosen] ?? '未作答';
      this.log('quiz', false, `测验第 ${w.i + 1} 题答错：${QUIZ_TOPICS[w.q.id] || '知识点'}`, {
        detail: `题目：${w.q.question} ｜ 你的答案：${chosenText} ｜ 正确答案：${w.q.options[w.q.answer]}`,
        hint: w.q.explanation,
        category: '测验',
        label: QUIZ_TOPICS[w.q.id] || `第 ${w.i + 1} 题`,
      });
    }
    this.save();
    return this.state.quiz;
  }

  resetQuiz() {
    this.state.quiz = { answers: {}, submitted: false, score: 0 };
    this.log('system', true, '重置课后测验', { detail: '测验作答与得分已清空，可重新作答（历史测验记录保留在实验记录中）。' });
    this.save();
  }

  /* ------------------------------ 面板开关 ------------------------------ */

  toggleTaskPanel() {
    this.state.showTaskPanel = !this.state.showTaskPanel;
    // 移动端打开任务抽屉时，关闭检查器底部面板，避免两个面板互相遮挡
    if (window.innerWidth <= 900 && this.state.showTaskPanel) {
      this.state.selectedDeviceId = null;
      this.state.selectedLinkId = null;
      this.state.cableFrom = null;
      this.scene3d.setSelection(null, null);
      this.scene3d.setCableFrom(null);
      this.ui.renderInspector();
      this.ui.updateHint();
    }
    this.save();
    this.ui.updatePanels();
  }

  toggleTerminal(force) {
    this.state.showTerminal = typeof force === 'boolean' ? force : !this.state.showTerminal;
    if (window.innerWidth <= 900 && this.state.showTerminal) this.state.showTaskPanel = false;
    this.save();
    this.ui.updatePanels();
    if (this.state.showTerminal) this.ui.renderTerminal();
  }
}

/* ------------------------------------------------------------------ */
/* 校验函数                                                             */
/* ------------------------------------------------------------------ */

export function validatePcFields(ip, mask, gateway) {
  if (!ip && !mask && !gateway) return null; // 允许全部清空
  if (!ip) return '请填写 IPv4 地址（或同时清空 IP、掩码、网关以重置）。';
  const ipU = parseIp(ip);
  if (ipU === null) return 'IP 地址格式不正确：应为 4 段 0~255 的数字（如 192.168.1.10），且不能有前导 0。';
  if (isSpecialUseIp(ip)) return '不能使用环回、组播或保留地址（如 127.x.x.x、224.x.x.x、255.x.x.x）。';
  if (!mask) return '请填写子网掩码，例如 255.255.255.0。';
  const mi = parseMask(mask);
  if (!mi || mi.prefix < 1 || mi.prefix > 30) {
    return '子网掩码无效：应为连续的点分十进制形式（终端建议 /1 ~ /30），如 255.255.255.0。';
  }
  const net = (ipU & mi.mask) >>> 0;
  const bc = (net | (~mi.mask >>> 0)) >>> 0;
  if (ipU === net) return `按掩码 ${mask} 计算，${ip} 是网络地址（主机位全 0），不能配置给主机。`;
  if (ipU === bc) return `按掩码 ${mask} 计算，${ip} 是广播地址（主机位全 1），不能配置给主机。`;
  if (gateway) {
    const gwU = parseIp(gateway);
    if (gwU === null) return '默认网关格式不正确：应为路由器接口的 IPv4 地址（如 192.168.1.1）。';
    if (isSpecialUseIp(gateway)) return '默认网关不能使用环回、组播或保留地址。';
  }
  return null;
}

export function validateInterface(portText, ip, mask) {
  const ipU = parseIp(ip);
  if (ipU === null) return `${portText}：IP 地址格式不正确（如 192.168.1.1）。`;
  if (isSpecialUseIp(ip)) return `${portText}：不能使用环回、组播或保留地址。`;
  const mi = parseMask(mask);
  if (!mi || mi.prefix < 1 || mi.prefix > 30) {
    return `${portText}：子网掩码无效（应为连续掩码，建议 /1 ~ /30，如 255.255.255.0 或 255.255.255.252）。`;
  }
  const net = (ipU & mi.mask) >>> 0;
  const bc = (net | (~mi.mask >>> 0)) >>> 0;
  if (ipU === net) return `${portText}：${ip} 是按掩码 ${mask} 计算的网络地址，不能作为接口地址。`;
  if (ipU === bc) return `${portText}：${ip} 是按掩码 ${mask} 计算的广播地址，不能作为接口地址。`;
  return null;
}

/* ------------------------------------------------------------------ */
/* 拓扑结构合法性检查（读取本地缓存时用）                                 */
/* ------------------------------------------------------------------ */

export function isValidTopology(topo) {
  if (!topo || !Array.isArray(topo.devices) || !Array.isArray(topo.links)) return false;
  const ids = new Set();
  for (const d of topo.devices) {
    if (!d || typeof d.id !== 'string' || ids.has(d.id)) return false;
    if (!['pc', 'switch', 'router'].includes(d.type)) return false;
    if (!d.pos || typeof d.pos.x !== 'number' || typeof d.pos.z !== 'number') return false;
    if (!Array.isArray(d.ports) || !d.ports.length) return false;
    if (d.type === 'switch' && !d.ports.every((p) => Number.isInteger(p.vlan) && p.vlan >= 1 && p.vlan <= 4094)) return false;
    ids.add(d.id);
  }
  for (const l of topo.links) {
    if (!l || !l.a || !l.b || !ids.has(l.a.deviceId) || !ids.has(l.b.deviceId)) return false;
    const da = topo.devices.find((d) => d.id === l.a.deviceId);
    const db = topo.devices.find((d) => d.id === l.b.deviceId);
    if (!getPort(da, l.a.portId) || !getPort(db, l.b.portId)) return false;
    if (l.a.deviceId === l.b.deviceId && l.a.portId === l.b.portId) return false;
  }
  // 端口不能同时属于两条线缆
  const used = new Set();
  for (const l of topo.links) {
    for (const end of [l.a, l.b]) {
      const key = `${end.deviceId}|${end.portId}`;
      if (used.has(key)) return false;
      used.add(key);
    }
  }
  return true;
}

export { FREE_GUIDE, SCENARIOS, typeName };
