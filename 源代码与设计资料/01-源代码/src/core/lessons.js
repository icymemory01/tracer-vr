/**
 * 教学任务（关卡）、自动检测、知识卡片与课后测验。
 * 任务步骤的检测全部基于当前拓扑 + Ping 引擎实时计算，不依赖固定操作序列，
 * 学生可以用自己的方式完成任务，只要最终配置满足教学目标即可。
 */

import { ping } from './engine.js';
import { parseIp, parseMask } from './ip.js';
import { getDevice, getPort } from './topology.js';

/* ------------------------------------------------------------------ */
/* 检测原语                                                             */
/* ------------------------------------------------------------------ */

function ipEq(a, b) {
  if (!a && !b) return true;
  const x = parseIp(a);
  const y = parseIp(b);
  return x !== null && y !== null && x === y;
}

function maskEq(a, b) {
  const x = parseMask(a);
  const y = parseMask(b);
  if (!a && !b) return true;
  return !!x && !!y && x.mask === y.mask;
}

function linkBetween(topo, check) {
  return topo.links.some((l) => {
    const endA = l.a.deviceId === check.a ? l.a : l.b.deviceId === check.a ? l.b : null;
    const endB = l.a.deviceId === check.b ? l.a : l.b.deviceId === check.b ? l.b : null;
    if (!endA || !endB) return false;
    if (check.aPort && endA.portId !== check.aPort) return false;
    if (check.bPort && endB.portId !== check.bPort) return false;
    return true;
  });
}

/**
 * 执行单个检测条件。
 * @param {object} topo
 * @param {object|Array} check
 * @param {{history?:Array, inspected?:Record<string,boolean>}} [ctx]
 */
export function runCheck(topo, check, ctx = {}) {
  if (Array.isArray(check)) return check.every((c) => runCheck(topo, c, ctx));
  if (!check) return false;
  const history = ctx.history || [];
  const inspected = ctx.inspected || {};

  switch (check.type) {
    case 'cable':
      return linkBetween(topo, check);

    case 'connectedTo': {
      return linkBetween(topo, { a: check.device, b: check.other });
    }

    case 'pc': {
      const dev = getDevice(topo, check.deviceId);
      if (!dev || dev.type !== 'pc') return false;
      if (check.ip !== undefined && !ipEq(dev.ip, check.ip)) return false;
      if (check.mask !== undefined && !maskEq(dev.mask, check.mask)) return false;
      if (check.gateway !== undefined && !ipEq(dev.gateway, check.gateway)) return false;
      return true;
    }

    case 'routerIface': {
      const dev = getDevice(topo, check.deviceId);
      if (!dev || dev.type !== 'router') return false;
      const p = getPort(dev, check.portId);
      if (!p) return false;
      if (check.ip !== undefined && !ipEq(p.ip, check.ip)) return false;
      if (check.mask !== undefined && !maskEq(p.mask, check.mask)) return false;
      return true;
    }

    case 'route': {
      const dev = getDevice(topo, check.deviceId);
      if (!dev || dev.type !== 'router') return false;
      const netU = parseIp(check.network);
      const maskInfo = parseMask(check.mask);
      const nhU = parseIp(check.nextHop);
      if (netU === null || !maskInfo || nhU === null) return false;
      return (dev.routes || []).some((r) => {
        const rn = parseIp(r.network);
        const rm = parseMask(r.mask);
        const rh = parseIp(r.nextHop);
        return rn === netU && rm && rm.mask === maskInfo.mask && rh === nhU;
      });
    }

    case 'vlanSame': {
      const dev = getDevice(topo, check.deviceId);
      if (!dev || dev.type !== 'switch') return false;
      const ports = check.ports || [];
      if (!ports.length) return false;
      const vals = ports.map((id) => getPort(dev, id)?.vlan);
      if (vals.some((v) => v === undefined || v === null)) return false;
      if (check.vlan !== undefined) return vals.every((v) => Number(v) === Number(check.vlan));
      return vals.every((v) => Number(v) === Number(vals[0]));
    }

    case 'ping': {
      // 不仅当前配置要能通，还要求学生真实执行过一次成功的 ping（形成“配置→验证”的习惯）
      const res = ping(topo, { fromDeviceId: check.from, targetIp: check.target });
      if (!res.ok) return false;
      if (check.via && check.via.length) {
        const ids = new Set((res.forward.waypoints || []).map((w) => w.deviceId));
        if (!check.via.every((id) => ids.has(id))) return false;
      }
      return history.some((h) => h.ok && h.from === check.from && ipEq(h.targetIp, check.target));
    }

    case 'observed': {
      return history.some((h) => {
        if (h.ok) return false;
        if (check.code !== undefined && h.code !== check.code && !String(h.code || '').includes(check.code)) return false;
        if (check.from && h.from !== check.from) return false;
        if (check.target && h.targetIp !== check.target) return false;
        return true;
      });
    }

    case 'inspected':
      return !!inspected[check.deviceId];

    default:
      return false;
  }
}

/* ------------------------------------------------------------------ */
/* 任务定义                                                             */
/* ------------------------------------------------------------------ */

/**
 * @typedef {object} TaskStep
 * @property {string} id
 * @property {string} title
 * @property {string} hint
 * @property {object|object[]} check
 */

export const TASKS = [
  {
    id: 'task1',
    scenarioId: 'task1',
    title: '任务 1 · 同网段直连',
    subtitle: '物理连线与 IP 配置',
    duration: '约 6 分钟',
    objectives: [
      '理解 IP 地址与子网掩码的作用，会判断两个地址是否在同一网段',
      '掌握同一网段内两台 PC 直连通信的条件：地址同网段 + 物理连通',
      '学会看懂 ping 结果与诊断报告，形成“配置—验证—排错”的习惯',
    ],
    story: '实训室新到两台电脑，既没有接线，也没有配置地址。请把它们用一根网线直连，并配置为同一网段，让 PC0 能 ping 通 PC1。',
    steps: [
      {
        id: 's1',
        title: '进入“连线”模式，把 PC0 的 eth0 与 PC1 的 eth0 用网线连接',
        hint: '点击左上角工具栏的“连线”，再依次点击 PC0 的 eth0 端口和 PC1 的 eth0 端口（端口会高亮）。',
        check: { type: 'cable', a: 'pc0', aPort: 'eth0', b: 'pc1', bPort: 'eth0' },
      },
      {
        id: 's2',
        title: '选择 PC0，配置 IP 192.168.1.10，掩码 255.255.255.0（同网段通信网关可留空）',
        hint: '点击 PC0，在右侧“网络配置”中填写 IP 与掩码，点击“应用配置”。',
        check: { type: 'pc', deviceId: 'pc0', ip: '192.168.1.10', mask: '255.255.255.0' },
      },
      {
        id: 's3',
        title: '选择 PC1，配置 IP 192.168.1.20，掩码 255.255.255.0',
        hint: '两台 PC 的掩码必须一致；IP 主机位不能相同。',
        check: { type: 'pc', deviceId: 'pc1', ip: '192.168.1.20', mask: '255.255.255.0' },
      },
      {
        id: 's4',
        title: '选择 PC0，在“连通性测试”中输入 192.168.1.20 并 ping 通',
        hint: '也可以打开“终端”，输入 ping 192.168.1.20。成功后观察 3D 场景中的报文动画与诊断报告。',
        check: { type: 'ping', from: 'pc0', target: '192.168.1.20' },
      },
    ],
    goals: [{ type: 'ping', from: 'pc0', target: '192.168.1.20' }],
    knowledge: [
      {
        title: 'IP 地址与子网掩码',
        body: 'IPv4 地址 32 位，由网络位与主机位组成，掩码决定哪部分是网络位。同网段判断：分别用掩码做按位与，网络号相同即同网段。例：192.168.1.10 与 192.168.1.20 在 255.255.255.0 下网络号都是 192.168.1.0 → 同网段。',
      },
      {
        title: '同网段通信的条件',
        body: '① 双方在各自掩码下判定为同一网段；② 两端之间二层物理链路可达（网线、交换机同一 VLAN）；③ 掩码一致且 IP 不冲突。同一广播域内数据帧按 MAC 地址直接交付，不需要网关。',
      },
      {
        title: '小技巧',
        body: '配置完成后先 ping 本机（自己的 IP）确认协议栈正常，再 ping 对端；失败时先读诊断报告的“原因”和“建议”，它会指出失效的层次。',
      },
    ],
  },
  {
    id: 'task2',
    scenarioId: 'task2',
    title: '任务 2 · 经交换机连通',
    subtitle: '二层转发与 VLAN 一致性',
    duration: '约 6 分钟',
    objectives: [
      '理解交换机工作在二层，依据 MAC 地址表转发数据帧',
      '理解端口 access VLAN 决定广播域，同一 VLAN 内的端口可以二层互通',
      '观察异步报文路径：PC0 → SW1 → PC1',
    ],
    story: '两台 PC 的地址已经配好（192.168.1.10 / 192.168.1.20，掩码 /24），但还没有接线。请把它们分别接到交换机 SW1 上，使 PC0 能 ping 通 PC1。',
    steps: [
      {
        id: 's1',
        title: '进入“连线”模式，把 PC0 的 eth0 接到 SW1 的任意端口',
        hint: '推荐接到 Fa0/1；默认所有端口都在 VLAN 1。',
        check: { type: 'connectedTo', device: 'pc0', other: 'sw1' },
      },
      {
        id: 's2',
        title: '把 PC1 的 eth0 接到 SW1 的任意端口',
        hint: '推荐接到 Fa0/2；注意与 PC0 所处端口保持同一 VLAN（默认都是 VLAN 1 即可）。',
        check: { type: 'connectedTo', device: 'pc1', other: 'sw1' },
      },
      {
        id: 's3',
        title: '在 PC0 上 ping 192.168.1.20 并成功（路径经过 SW1）',
        hint: '如果提示 VLAN 不一致：到 SW1 的“端口 VLAN”表，把两个端口改为相同的 VLAN。',
        check: { type: 'ping', from: 'pc0', target: '192.168.1.20', via: ['sw1'] },
      },
    ],
    goals: [{ type: 'ping', from: 'pc0', target: '192.168.1.20', via: ['sw1'] }],
    knowledge: [
      {
        title: '交换机与 MAC 地址表',
        body: '交换机是二层设备：收到帧后学习“源 MAC → 入端口”，再按目的 MAC 查表转发；未知单播与广播会在同一 VLAN 内泛洪。广播域 = 同一 VLAN 内所有端口。',
      },
      {
        title: 'VLAN 隔离',
        body: '每个交换机端口有一个 access VLAN（本系统简化模型）。帧从端口进入时就“属于”该 VLAN，只能从同一 VLAN 的端口转发出去。不同 VLAN 之间的通信必须经过路由器等三层设备。',
      },
      {
        title: '观察点',
        body: 'ping 时观察三层报文路径：请求从 PC0 的网口进入 SW1 的端口，SW1 从另一个同 VLAN 端口转发给 PC1；回包沿相反方向返回。',
      },
    ],
  },
  {
    id: 'task3',
    scenarioId: 'task3',
    title: '任务 3 · VLAN 隔离排查',
    subtitle: '按“不通”原因定位并修复 VLAN 故障',
    duration: '约 8 分钟',
    objectives: [
      '学会阅读诊断报告：不通时先看失效的阶段与原因',
      '掌握 VLAN 隔离故障的定位与修复方法',
      '理解“物理通 ≠ 业务通”：二层广播域由 VLAN 划分',
    ],
    story: '同事反馈：“两台电脑线都插好了、IP 也配了，但就是 ping 不通。” 请用系统的连通性诊断找出原因，修复配置并验证。',
    steps: [
      {
        id: 's1',
        title: '先在 PC0 上 ping 192.168.1.20，阅读诊断报告中的失败原因',
        hint: '选择 PC0 → 连通性测试 → 输入 192.168.1.20。注意诊断报告里的“失效阶段”“原因”和“建议”。',
        check: { type: 'observed', code: 'VLAN_MISMATCH', from: 'pc0', target: '192.168.1.20' },
      },
      {
        id: 's2',
        title: '选中 SW1，查看各端口的 VLAN 配置',
        hint: '点击 SW1，右侧“端口 VLAN”表中可以看到 Fa0/1 为 VLAN 10、Fa0/2 为 VLAN 20；也可以在终端中执行 show vlan brief。',
        check: { type: 'inspected', deviceId: 'sw1' },
      },
      {
        id: 's3',
        title: '修复：把 SW1 的 Fa0/2 改为与 Fa0/1 相同的 VLAN（例如都设为 VLAN 10）',
        hint: '修改后点击“应用 VLAN 配置”。只要同一路径上的端口 VLAN 相同即可。',
        check: { type: 'vlanSame', deviceId: 'sw1', ports: ['fa0/1', 'fa0/2'] },
      },
      {
        id: 's4',
        title: '再次在 PC0 上 ping 192.168.1.20，验证已连通（路径经过 SW1）',
        hint: '成功时观察 3D 场景中的请求/响应报文动画与绿色“连通”结果。',
        check: { type: 'ping', from: 'pc0', target: '192.168.1.20', via: ['sw1'] },
      },
    ],
    goals: [
      { type: 'vlanSame', deviceId: 'sw1', ports: ['fa0/1', 'fa0/2'] },
      { type: 'ping', from: 'pc0', target: '192.168.1.20', via: ['sw1'] },
    ],
    knowledge: [
      {
        title: 'VLAN 故障排查思路',
        body: '按层次排查：① 线插好了吗（物理链路）；② 两个端口在同一 VLAN 吗；③ IP 与掩码在同一网段吗；④ 跨网段时网关与路由通吗；⑤ 回程通吗？诊断报告会逐层给出结论，直接指出失效阶段。',
      },
      {
        title: '为什么配置 VLAN 要谨慎',
        body: '在真实网络中，VLAN 变更会影响整条业务路径。规范做法：变更前评估影响范围，变更中做好记录，变更后立即验证（ping/业务测试）。这既是技术习惯，也是网络工程师的职业规范与安全意识。',
      },
      {
        title: '常见误区',
        body: '“网线插着、IP 也对，就一定能通”是错误认识。还要保证：线接在正确的设备与端口、端口处于同一 VLAN、掩码一致无地址冲突；跨网段时还要有正确网关与双向路由。',
      },
    ],
  },
  {
    id: 'task4',
    scenarioId: 'task4',
    title: '任务 4 · 跨网段路由',
    subtitle: '默认网关与路由器接口配置',
    duration: '约 10 分钟',
    objectives: [
      '理解默认网关的作用：目标不在本网段时交给路由器转发',
      '掌握路由器接口 IP / 掩码配置与直连路由的概念',
      '理解跨网段通信是双向的：去程与回程都要可达',
    ],
    story: '总部两个部门分别位于 192.168.1.0/24 与 192.168.2.0/24 网段。两台 PC 的地址与网关已经填好，但路由器 R1 的接口还没有配置地址、线缆也没有连接。请完成接线与配置，使 PC0 能 ping 通 PC1。',
    steps: [
      {
        id: 's1',
        title: '连线：PC0 ↔ SW1，SW1 ↔ R1 的 G0/0',
        hint: '点击“连线”后依次点击两个端口；SW1 的端口任选，R1 必须使用 G0/0。',
        check: [
          { type: 'connectedTo', device: 'pc0', other: 'sw1' },
          { type: 'cable', a: 'sw1', b: 'r1', bPort: 'g0/0' },
        ],
      },
      {
        id: 's2',
        title: '连线：PC1 ↔ SW2，SW2 ↔ R1 的 G0/1',
        hint: 'R1 的 G0/1 用来连接 192.168.2.0/24 网段。',
        check: [
          { type: 'connectedTo', device: 'pc1', other: 'sw2' },
          { type: 'cable', a: 'sw2', b: 'r1', bPort: 'g0/1' },
        ],
      },
      {
        id: 's3',
        title: '选择 R1，配置接口 G0/0：192.168.1.1，掩码 255.255.255.0',
        hint: '这是 PC0 的默认网关地址。',
        check: { type: 'routerIface', deviceId: 'r1', portId: 'g0/0', ip: '192.168.1.1', mask: '255.255.255.0' },
      },
      {
        id: 's4',
        title: '配置 R1 接口 G0/1：192.168.2.1，掩码 255.255.255.0',
        hint: '这是 PC1 的默认网关地址。',
        check: { type: 'routerIface', deviceId: 'r1', portId: 'g0/1', ip: '192.168.2.1', mask: '255.255.255.0' },
      },
      {
        id: 's5',
        title: '在 PC0 上 ping 192.168.2.10 并成功',
        hint: '若提示“未配置网关/网关不可达/无路由/回程不通”，按诊断建议逐项检查：PC 网关、线缆与 VLAN、路由器接口。',
        check: { type: 'ping', from: 'pc0', target: '192.168.2.10', via: ['r1'] },
      },
    ],
    goals: [
      { type: 'routerIface', deviceId: 'r1', portId: 'g0/0', ip: '192.168.1.1', mask: '255.255.255.0' },
      { type: 'routerIface', deviceId: 'r1', portId: 'g0/1', ip: '192.168.2.1', mask: '255.255.255.0' },
      { type: 'ping', from: 'pc0', target: '192.168.2.10', via: ['r1'] },
    ],
    knowledge: [
      {
        title: '默认网关',
        body: '当目标 IP 与本机不在同一网段时，PC 把数据包交给默认网关（通常为路由器接口地址）。网关必须与本机 IP 在同一网段；同网段通信可以不需要网关。',
      },
      {
        title: '路由器与直连路由',
        body: '路由器每个接口属于一个网段，接口配置好 IP/掩码后，该网段会自动成为“直连路由”出现在路由表中，无需手工添加。路由器收到数据包后按目的 IP 查路由表，选择出接口转发。',
      },
      {
        title: '通信是双向的',
        body: 'ping 成功要求请求与回包都通：目标 PC 也要配置正确的网关与掩码，路由器回程方向也要有可达路由。系统会分别检查去程和回程，并在失败时明确告诉你问题出在哪个方向。',
      },
    ],
  },
  {
    id: 'task5',
    scenarioId: 'task5',
    title: '任务 5 · 静态路由互联',
    subtitle: '双路由器下的去程与回程路由',
    duration: '约 10 分钟',
    objectives: [
      '掌握静态路由的组成：目标网段、子网掩码、下一跳',
      '理解下一跳必须处于直连接口网段内，并能定位出接口',
      '理解跨多台路由器通信需要去程与回程路由都完整',
    ],
    story: '总部与分支机构通过 WAN 链路（10.0.0.0/30）互联。主机地址、路由器接口地址与全部连线都已就绪，但 R1 与 R2 还不会把数据包送到对方网段。请为两台路由器补全静态路由，使总部 PC0 能 ping 通分部 PC1（192.168.3.10）。',
    steps: [
      {
        id: 's1',
        title: '选择 R1，添加静态路由：目标网段 192.168.3.0，掩码 255.255.255.0，下一跳 10.0.0.2',
        hint: '点击 R1 → “静态路由” → 填写三个字段 → 添加。R1 通过 G0/1（10.0.0.1/30）连接 R2 的 G0/0（10.0.0.2/30）。',
        check: { type: 'route', deviceId: 'r1', network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.2' },
      },
      {
        id: 's2',
        title: '选择 R2，添加静态路由：目标网段 192.168.1.0，掩码 255.255.255.0，下一跳 10.0.0.1',
        hint: '这是回程路由：PC1 的回包要回到 192.168.1.0/24 网段。',
        check: { type: 'route', deviceId: 'r2', network: '192.168.1.0', mask: '255.255.255.0', nextHop: '10.0.0.1' },
      },
      {
        id: 's3',
        title: '在 PC0 上 ping 192.168.3.10 并成功（路径经过 R1 与 R2）',
        hint: '观察诊断报告：R1 路由查找 → 下一跳 10.0.0.2 → R2 → 直连网段 192.168.3.0/24 → PC1；回程同理。',
        check: { type: 'ping', from: 'pc0', target: '192.168.3.10', via: ['r1', 'r2'] },
      },
    ],
    goals: [
      { type: 'route', deviceId: 'r1', network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.2' },
      { type: 'route', deviceId: 'r2', network: '192.168.1.0', mask: '255.255.255.0', nextHop: '10.0.0.1' },
      { type: 'ping', from: 'pc0', target: '192.168.3.10', via: ['r1', 'r2'] },
    ],
    knowledge: [
      {
        title: '静态路由',
        body: '静态路由 = 目标网段 + 子网掩码 + 下一跳，由管理员手工配置。下一跳必须是某个直连接口网段内、对端路由器的接口地址，否则该路由无效（系统会提示“下一跳不在任何直连接口的网段内”）。直连路由与静态路由同时匹配时，选择掩码最长（最精确）的那条——最长前缀匹配。',
      },
      {
        title: '为什么只配去程不够',
        body: 'R1 配了去 192.168.3.0/24 的路由后，ping 请求可以从 PC0 到达 PC1；但 PC1 的 ICMP 回包要经 R2 回到 192.168.1.0/24，如果 R2 没有回程路由，回包会被丢弃，表现为“请求超时 / 回程不通”。诊断引擎会分别检查去程和回程。',
      },
      {
        title: '下一跳可达性的含义',
        body: '数据包到达下一跳之前，还要在直连网段内用二层方式送达（经过交换机、受 VLAN 约束）。如果下一跳对应的设备接口没有配 IP、线没接或 VLAN 不通，诊断会提示“下一跳不可达”。',
      },
    ],
  },
  {
    id: 'task6',
    scenarioId: 'task6',
    title: '任务 6 · 综合排障挑战',
    subtitle: '三处故障综合诊断',
    duration: '约 12 分钟',
    objectives: [
      '综合运用 VLAN、网关、静态路由知识进行故障排查',
      '学会依据诊断报告分阶段定位问题，一次只改一处并复测',
      '形成规范的故障记录与变更验证意识',
    ],
    story: '网络升级后，总部 PC0 无法访问分部 PC1（192.168.3.10）。监控显示升级期间有人改动过配置，但没有人记得改了什么。请根据诊断报告逐层排查，修复所有故障并验证。',
    steps: [
      {
        id: 's1',
        title: '排查并修复：PC0 的默认网关填写错误',
        hint: '先在 PC0 上 ping 192.168.3.10，读诊断报告。若提示网关地址无对应设备，检查 PC0 的默认网关是否为 192.168.1.1。',
        check: { type: 'pc', deviceId: 'pc0', gateway: '192.168.1.1' },
      },
      {
        id: 's2',
        title: '排查并修复：R1 缺少去往 192.168.3.0/24 的静态路由',
        hint: '修好网关后再次 ping，若提示 R1 没有路由，请在 R1 上添加静态路由：目标 192.168.3.0，掩码 255.255.255.0，下一跳 10.0.0.2。',
        check: { type: 'route', deviceId: 'r1', network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.2' },
      },
      {
        id: 's3',
        title: '排查并修复：SW2 上连接 R2 与 PC1 的两个端口 VLAN 不一致',
        hint: '修好路由后再次 ping，若提示 R2 无法把数据包送达下一跳 / VLAN 不一致，请到 SW2 检查 Fa0/1 与 Fa0/2 的 VLAN，把 Fa0/2 改回 VLAN 1。',
        check: { type: 'vlanSame', deviceId: 'sw2', ports: ['fa0/1', 'fa0/2'] },
      },
      {
        id: 's4',
        title: '最后在 PC0 上 ping 192.168.3.10，验证全部修复成功',
        hint: '成功标志：诊断报告显示“连通”，3D 场景中请求/回包报文往返动画正常。',
        check: { type: 'ping', from: 'pc0', target: '192.168.3.10', via: ['r1', 'r2'] },
      },
    ],
    goals: [
      { type: 'pc', deviceId: 'pc0', gateway: '192.168.1.1' },
      { type: 'route', deviceId: 'r1', network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.2' },
      { type: 'vlanSame', deviceId: 'sw2', ports: ['fa0/1', 'fa0/2'] },
      { type: 'ping', from: 'pc0', target: '192.168.3.10', via: ['r1', 'r2'] },
    ],
    knowledge: [
      {
        title: '排障方法论：先读证据，再动手',
        body: '① 先复现问题（ping 并保存诊断报告）；② 看报告指出的失效阶段：地址配置 → 二层链路/VLAN → 网关 → 路由 → 回程；③ 只改一处并复测；④ 记录“故障现象—原因—修复动作—验证结果”。',
      },
      {
        title: '常见故障速查',
        body: '未配置网关 / 网关不在本机网段 / 网关地址写错；掩码填错导致“误判同网段”；交换机端口 VLAN 不一致；静态路由缺失、下一跳写错、只配了去程忘了回程；网线没插或接错端口。',
      },
      {
        title: '职业素养',
        body: '生产网络变更应提前评估、留记录、可回退；不要为了“方便”使用弱口令或把配置随意发到公共网络。把排障过程写成清晰的记录，是网络工程师的重要职业能力。',
      },
    ],
  },
];

export const QUIZ = [
  {
    id: 'q1',
    question: '两台 PC 的地址分别为 192.168.1.10/24 与 192.168.2.10/24，用一根网线直连且没有配置任何网关。此时从前者 ping 后者，结果是？',
    options: ['能 ping 通，因为网线是通的', '不能 ping 通：源 PC 判定目标不在同一网段，却未配置默认网关', '能 ping 通，但延迟很大', '只有把掩码改成 255.255.0.0 才一定不通'],
    answer: 1,
    explanation: '192.168.1.10 用掩码 255.255.255.0 判断：目标 192.168.2.10 不在本网段，需要交给默认网关转发；未配置网关 → 判定不通过。',
  },
  {
    id: 'q2',
    question: '两台 PC 的 IP 在同一网段，都接到同一台交换机上，但两个端口分别属于 VLAN 10 与 VLAN 20，也没有三层设备。ping 的结果是？',
    options: ['能通，因为交换机有 MAC 地址表', '不能通：两个端口不在同一 VLAN，交换机不会跨 VLAN 转发', '能通，但只能单向通', '不确定，取决于网线颜色'],
    answer: 1,
    explanation: '交换机的每个 access 端口只属于一个 VLAN，数据帧只能在同一 VLAN 内转发；跨 VLAN 通信需要路由器（或三层交换机）转发。',
  },
  {
    id: 'q3',
    question: '跨网段 ping 想成功，下列哪组条件是必要的？',
    options: ['只要源 PC 配置了默认网关', '只要路由器有去程路由', '源与目标都判定目标在另一网段并配置了可达网关，且去程、回程路由都可达', '双方掩码都改成 255.0.0.0'],
    answer: 2,
    explanation: 'ping 需要请求与回包都通：双方都要有正确的网关/掩码，沿途路由器的去程与回程路由都要可达。',
  },
  {
    id: 'q4',
    question: '路由器收到目的地址为 192.168.3.10 的数据包，路由表中同时存在 192.168.0.0/16、192.168.3.0/24、0.0.0.0/0 三条路由。路由器会选择？',
    options: ['0.0.0.0/0，因为它是默认路由', '192.168.0.0/16，因为它最先匹配', '192.168.3.0/24，因为最长前缀匹配', '随机选择一条'],
    answer: 2,
    explanation: '路由器按最长前缀匹配选择最精确的路由：/24 比 /16、/0 更具体。',
  },
  {
    id: 'q5',
    question: '某 PC 的掩码被误配成 255.255.0.0（/16），对端 PC 的掩码是 255.255.255.0（/24）。这最可能导致什么现象？',
    options: ['完全不会影响通信', '源 PC 可能把跨网段目标“误判”为同网段，从而直接二层送达，导致不通或回程异常', '掩码只影响速度，不影响连通性', '必须把 IP 改成 127.0.0.1'],
    answer: 1,
    explanation: '掩码决定同网段判断。掩码配错会误判目标是否在本网段，进而走错路径；诊断报告会提示“二层链路不通/掩码”或回程判断异常，需要检查掩码。',
  },
  {
    id: 'q6',
    question: '在网络实训与今后工作中，下列哪种做法符合网络安全与职业规范？',
    options: ['为了方便，把路由器管理口令设为 123456 并共享给同学', '把实验环境的配置发到公开网络群，谁能用谁用', '变更前评估影响、留好记录，使用强口令并妥善保管，变更后验证并记录结果', '为了通得快，随便把端口 VLAN 改成 1 再说'],
    answer: 2,
    explanation: '网络安全意识与规范操作是网络工程师的基本素养：强口令、最小授权、变更可追溯、验证可回退。实验中养成的习惯会带入真实生产环境。',
  },
];

/* ------------------------------------------------------------------ */
/* 自由实训指引                                                         */
/* ------------------------------------------------------------------ */

export const FREE_GUIDE = {
  title: '自由实训 · 双区域互联',
  objectives: [
    '在完整的双路由器场景中独立完成：地址规划 → 接口配置 → 静态路由 → 连通性验证',
    '任意制造故障并用诊断报告验证原因（例如改错掩码、VLAN、网关或删掉一条路由）',
    '尝试向同一台路由器的一个接口 ping，观察回程路径（路由器本地回包）',
  ],
  plan: [
    { device: 'PC0', ip: '192.168.1.10', mask: '255.255.255.0', gateway: '192.168.1.1' },
    { device: 'PC1', ip: '192.168.3.10', mask: '255.255.255.0', gateway: '192.168.3.1' },
    { device: 'R1 · G0/0', ip: '192.168.1.1', mask: '255.255.255.0', gateway: '—' },
    { device: 'R1 · G0/1', ip: '10.0.0.1', mask: '255.255.255.252', gateway: '—' },
    { device: 'R2 · G0/0', ip: '10.0.0.2', mask: '255.255.255.252', gateway: '—' },
    { device: 'R2 · G0/1', ip: '192.168.3.1', mask: '255.255.255.0', gateway: '—' },
  ],
  routes: [
    { router: 'R1', network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.2' },
    { router: 'R2', network: '192.168.1.0', mask: '255.255.255.0', nextHop: '10.0.0.1' },
  ],
  tips: [
    '配置完成后，在 PC0 上 ping 192.168.3.10；成功后可继续尝试 ping 10.0.0.2（R2 的 WAN 接口）。',
    '自由实训没有通关检测，可随意断开线缆、修改 VLAN、删除路由，观察诊断报告如何变化。',
    '终端命令：ipconfig、ping、show vlan brief、show ip interface brief、show ip route、help。',
  ],
};

/** 根据场景 id 取得任务定义（自由实训返回 null） */
export function getTaskByScenario(scenarioId) {
  return TASKS.find((t) => t.scenarioId === scenarioId) || null;
}

/**
 * 评估一个任务在当前拓扑下的完成情况。
 * @param {object} task
 * @param {object} topo
 * @param {{history?:Array, inspected?:Record<string,boolean>}} ctx
 */
export function evaluateTask(task, topo, ctx = {}) {
  const steps = task.steps.map((s) => ({
    id: s.id,
    title: s.title,
    hint: s.hint,
    ok: runCheck(topo, s.check, ctx),
  }));
  const goals = task.goals.map((g) => runCheck(topo, g, ctx));
  return { completed: goals.every(Boolean), steps, goals };
}

/** 把错误码转成可读的“建议”列表时使用的分类顺序（用于统计展示） */
export const STATS_CATEGORY_ORDER = [
  '地址配置',
  '物理连接',
  'VLAN 隔离',
  '网关',
  '路由',
  '回程可达性',
  '目标定位',
  '请求检查',
  '其他',
];
