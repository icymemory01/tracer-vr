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
    };
    this.savedTopologies = {};
    this.linkSeq = 0;
    this.storageAvailable = true;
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
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      this.storageAvailable = false;
    }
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
      this.state.cableFrom = null;
      this.scene3d.setCableFrom(null);
      this.ui.updateHint();
      return;
    }
    if (from.deviceId === deviceId) {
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
    if (err) return { ok: false, error: err };
    dev.ip = ip;
    dev.mask = mask;
    dev.gateway = gateway;
    this.afterTopologyChange({ toast: `${dev.name} 配置已应用`, kind: 'ok' });
    return { ok: true };
  }

  applySwitchConfig(deviceId, vlanMap) {
    const dev = getDevice(this.state.topo, deviceId);
    if (!dev || dev.type !== 'switch') return { ok: false, error: '设备类型不符。' };
    const updates = [];
    for (const port of dev.ports) {
      const raw = String(vlanMap[port.id] ?? '').trim();
      const n = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isInteger(n) || n < 1 || n > 4094) {
        return { ok: false, error: `${port.label} 的 VLAN “${raw}” 无效：应为 1~4094 的整数。` };
      }
      updates.push([port, n]);
    }
    for (const [port, n] of updates) port.vlan = n;
    this.afterTopologyChange({ toast: `${dev.name} 的 VLAN 配置已应用`, kind: 'ok' });
    return { ok: true };
  }

  applyRouterConfig(deviceId, ifaceMap) {
    const dev = getDevice(this.state.topo, deviceId);
    if (!dev || dev.type !== 'router') return { ok: false, error: '设备类型不符。' };
    const updates = [];
    for (const port of dev.ports) {
      const ip = String(ifaceMap[port.id]?.ip || '').trim();
      const mask = String(ifaceMap[port.id]?.mask || '').trim();
      if (!ip && !mask) {
        updates.push([port, '', '']);
        continue;
      }
      if (!ip || !mask) {
        return { ok: false, error: `${port.label}：IP 地址与子网掩码需同时填写，或同时留空。` };
      }
      const err = validateInterface(port.label, ip, mask);
      if (err) return { ok: false, error: err };
      updates.push([port, ip, mask]);
    }
    for (const [port, ip, mask] of updates) {
      port.ip = ip;
      port.mask = mask;
    }
    this.afterTopologyChange({ toast: `${dev.name} 的接口配置已应用`, kind: 'ok' });
    return { ok: true };
  }

  addRoute(deviceId, values) {
    const dev = getDevice(this.state.topo, deviceId);
    if (!dev || dev.type !== 'router') return { ok: false, error: '设备类型不符。' };
    const net = String(values.network || '').trim();
    const mask = String(values.mask || '').trim();
    const nextHop = String(values.nextHop || '').trim();
    if (!net || !mask || !nextHop) {
      return { ok: false, error: '请完整填写目标网段、子网掩码和下一跳地址。' };
    }
    const netU = parseIp(net);
    if (netU === null) return { ok: false, error: '目标网段格式不正确，应为网络地址（如 192.168.3.0）。' };
    const mi = parseMask(mask);
    if (!mi) {
      return { ok: false, error: '子网掩码无效：应为连续的点分十进制形式（如 255.255.255.0；默认路由用 0.0.0.0）。' };
    }
    if (mi.prefix >= 1 && ((netU & mi.mask) >>> 0) !== netU) {
      return { ok: false, error: `目标网段应为网络地址：按掩码 ${mask} 计算应填写 ${formatIp((netU & mi.mask) >>> 0)}。` };
    }
    const nhU = parseIp(nextHop);
    if (nhU === null) return { ok: false, error: '下一跳地址格式不正确。' };
    if (nhU === 0 || isSpecialUseIp(nextHop)) {
      return { ok: false, error: '下一跳地址不能是 0.0.0.0、环回、组播或保留地址。' };
    }
    if ((dev.routes || []).some((r) => parseIp(r.network) === netU && parseMask(r.mask)?.mask === mi.mask)) {
      return { ok: false, error: '该目标网段已存在静态路由，请先删除原有路由，再添加新的下一跳。' };
    }
    const normalized = { network: formatIp(netU), mask: formatIp(mi.mask), nextHop: formatIp(nhU) };
    if (!dev.routes) dev.routes = [];
    dev.routes.push(normalized);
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
      this.ui.toast('请先选择一台 PC。', 'warn');
      return;
    }
    const target = String(targetIp || '').trim();
    if (!target) {
      this.ui.toast('请输入目标 IP 地址，例如 192.168.1.20。', 'warn');
      return;
    }
    const res = ping(this.state.topo, { fromDeviceId, targetIp: target });
    this.handlePingResult(fromDeviceId, target, res);
  }

  handlePingResult(fromDeviceId, targetIp, res) {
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
      this.handlePingResult(deviceId, out.pingResult.targetIp, out.pingResult);
    } else {
      this.ui.renderTerminal();
    }
  }

  /* ------------------------------ 任务通关 ------------------------------ */

  updateTaskCompletion(showModal = true) {
    const task = this.getTask();
    if (!task) return;
    if (this.state.completed[task.id]) return;
    const ev = evaluateTask(task, this.state.topo, {
      history: this.getHistory(),
      inspected: this.getInspected(),
    });
    if (!ev.completed) return;
    this.state.completed[task.id] = true;
    this.save();
    this.ui.renderTaskPanel();
    this.ui.renderScenarioSelect();
    if (showModal) this.ui.showCompletionModal(task, ev);
  }

  /* ------------------------------ 场景与重置 ------------------------------ */

  selectScenario(scenarioId) {
    if (!this.scenariosInclude(scenarioId) || scenarioId === this.state.scenarioId) return;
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
    this.ui.toast(`已切换到：${getScenarioMeta(scenarioId).title}`, 'info');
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
    QUIZ.forEach((q, i) => {
      const a = answers[i];
      normalized[q.id] = a === undefined ? null : a;
      if (a === q.answer) score++;
    });
    this.state.quiz = { answers: normalized, submitted: true, score, at: Date.now() };
    this.save();
    return this.state.quiz;
  }

  resetQuiz() {
    this.state.quiz = { answers: {}, submitted: false, score: 0 };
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
