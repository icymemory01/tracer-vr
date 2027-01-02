/**
 * 网络连通性判定引擎（可解释的简化 Ping 引擎）。
 *
 * 设计目标（来自《网络连通性判定逻辑设计文档》）：
 *  - 分层判定：源/目标地址 → 二层物理链路与 VLAN → 网关 → 路由 → 回程；
 *  - 任何“不通”都给出明确、可操作的原因与排错建议；
 *  - 规则与计算机网络课程一致（子网、VLAN 隔离、网关转发、静态路由），但做合理简化；
 *  - 在文档模型基础上补充了“回程可达性”校验：跨网段通信双方都要有网关且回程路由可达。
 *
 * 本模块为纯函数：不修改传入的 topology，也不依赖浏览器 / three.js，可直接用 node 测试。
 */

import {
  parseIp,
  parseMask,
  formatIp,
  sameSubnet,
  isSpecialUseIp,
} from './ip.js';
import {
  getDevice,
  getPort,
  getLinkAt,
  otherEnd,
  hasCable,
  portLabel,
  pathDeviceNames,
  typeName,
} from './topology.js';

const PC_PORT = 'eth0';

/* ------------------------------------------------------------------ */
/* 基础工具                                                             */
/* ------------------------------------------------------------------ */

/** 结束设备的人类可读描述：例如 “PC1” 或 “R1 的 G0/0” */
function ownerName(owner) {
  if (!owner) return '未知设备';
  if (owner.kind === 'router') return `${owner.device.name} 的 ${portLabel(owner.device, owner.portId)}`;
  return owner.device.name;
}

function describePath(topo, waypoints) {
  const names = pathDeviceNames(topo, waypoints);
  return names.length ? names.join(' → ') : '（无路径）';
}

/** 统计路径中在交换机内部的转发次数（用于估算时延） */
function countSwitchHops(topo, waypoints) {
  let n = 0;
  for (let i = 1; i < waypoints.length; i++) {
    if (waypoints[i].deviceId === waypoints[i - 1].deviceId) {
      const dev = getDevice(topo, waypoints[i].deviceId);
      if (dev?.type === 'switch') n++;
    }
  }
  return n;
}

/* ------------------------------------------------------------------ */
/* IP 归属                                                              */
/* ------------------------------------------------------------------ */

/**
 * 查找使用某个 IP 的所有设备接口（用于目标定位、冲突检测、网关/下一跳定位）。
 * @param {object} topo
 * @param {string} ip
 * @returns {Array<{deviceId:string, portId:string, kind:'pc'|'router', device:object}>}
 */
export function findIpOwners(topo, ip) {
  const u = parseIp(ip);
  if (u === null) return [];
  const owners = [];
  for (const dev of topo.devices) {
    if (dev.type === 'pc') {
      if (parseIp(dev.ip) === u) {
        owners.push({ deviceId: dev.id, portId: PC_PORT, kind: 'pc', device: dev });
      }
    } else if (dev.type === 'router') {
      for (const p of dev.ports) {
        if (parseIp(p.ip) === u) {
          owners.push({ deviceId: dev.id, portId: p.id, kind: 'router', device: dev });
        }
      }
    }
  }
  return owners;
}

/* ------------------------------------------------------------------ */
/* 二层连通性（物理链路 + VLAN）                                          */
/* ------------------------------------------------------------------ */

/**
 * 二层可达性搜索：从源端口发出的数据帧，经交换机转发，能否到达目标端口。
 * 教学简化规则：
 *  - 帧从 PC / 路由器端口发出时不带 VLAN 标签；进入交换机端口后打上该端口的 access VLAN；
 *  - 交换机内部只允许从同一 VLAN 的端口转发出去；
 *  - 交换机之间级联链路两端端口 VLAN 必须一致，否则数据帧被丢弃；
 *  - PC 与路由器不进行二层转发（只能作为终点）。
 *
 * @param {object} topo
 * @param {{fromDevice:string,fromPort:string,toDevice:string,toPort:string,ignoreVlan?:boolean}} opts
 * @returns {{ok:boolean, waypoints?:Array<{deviceId:string,portId:string}>, switchHops?:number, failure?:object}}
 */
export function findL2Path(topo, opts) {
  const { fromDevice, fromPort, toDevice, toPort } = opts;
  const srcDev = getDevice(topo, fromDevice);
  const dstDev = getDevice(topo, toDevice);
  const fail = (code, message, hint, extra = {}) => ({
    ok: false,
    failure: { code, message, hint, ...extra },
  });

  if (!srcDev || !dstDev) {
    return fail('PATH_NOT_FOUND', '拓扑中的设备不存在', '请检查场景拓扑数据。');
  }
  if (!hasCable(topo, fromDevice, fromPort)) {
    return fail(
      'NO_CABLE_SRC',
      `${srcDev.name} 的 ${portLabel(srcDev, fromPort)} 没有插网线`,
      '请在“连线”模式下，从该端口拉一根网线连接到对端设备（PC 需要接到交换机或另一台 PC 的网口）。',
    );
  }
  if (!hasCable(topo, toDevice, toPort)) {
    return fail(
      'NO_CABLE_TARGET',
      `${dstDev.name} 的 ${portLabel(dstDev, toPort)} 没有插网线`,
      '请检查目标设备的端口是否已接入网络（用网线连接到交换机或源设备）。',
    );
  }

  // 1) VLAN 感知的真实判定
  const vlanPath = searchL2(topo, { fromDevice, fromPort, toDevice, toPort, ignoreVlan: false });
  if (vlanPath.ok) {
    return { ok: true, waypoints: vlanPath.waypoints, switchHops: countSwitchHops(topo, vlanPath.waypoints) };
  }

  // 2) 忽略 VLAN 再搜一次：用于区分“根本没接通”与“物理通但 VLAN 隔离”
  const physical = searchL2(topo, { fromDevice, fromPort, toDevice, toPort, ignoreVlan: true });
  if (!physical.ok) {
    return fail(
      'PATH_NOT_FOUND',
      `${srcDev.name} 与 ${dstDev.name} 之间没有可用的二层物理链路`,
      '请检查：两端网线是否接到交换机或对方设备、交换机之间的级联线是否接好。注意：同网段通信不能跨路由器（路由器不转发二层广播帧）。',
    );
  }

  const switchPorts = [];
  for (const wp of physical.waypoints) {
    const d = getDevice(topo, wp.deviceId);
    if (d?.type === 'switch') {
      const p = getPort(d, wp.portId);
      if (p) {
        switchPorts.push({
          deviceId: d.id,
          deviceName: d.name,
          portId: wp.portId,
          portLabel: p.label,
          vlan: p.vlan,
        });
      }
    }
  }
  const first = switchPorts[0];
  const expected = first ? first.vlan : undefined;
  const mismatch = switchPorts.find((sp) => sp.vlan !== expected) || first;
  const describe = (sp) => `${sp.deviceName} 的 ${sp.portLabel}（VLAN ${sp.vlan}）`;
  const vlanDetail = switchPorts.map((sp) => `${sp.deviceName}.${sp.portLabel} VLAN ${sp.vlan}`).join(' → ');
  const message = `物理链路已连通，但 VLAN 不一致：${describe(first)} 与 ${describe(mismatch)} 不在同一个 VLAN，交换机不会把数据帧从一个 VLAN 转发到另一个 VLAN`;
  return fail(
    'VLAN_MISMATCH',
    message,
    `请到交换机配置面板，把同一路径上的端口划入相同的 VLAN（例如都设为 VLAN ${expected}）。`,
    { vlanDetail, expectedVlan: expected, mismatchPort: mismatch, physicalWaypoints: physical.waypoints },
  );
}

/** 在交换机组成的二层网络中做 BFS。 */
function searchL2(topo, { fromDevice, fromPort, toDevice, toPort, ignoreVlan }) {
  const start = {
    devId: fromDevice,
    portId: fromPort,
    tag: null,
    waypoints: [{ deviceId: fromDevice, portId: fromPort }],
  };
  const queue = [start];
  const seen = new Set([`${fromDevice}|${fromPort}`]);

  while (queue.length) {
    const node = queue.shift();
    const link = getLinkAt(topo, node.devId, node.portId);
    if (!link) continue;
    const peer = otherEnd(link, node.devId, node.portId);
    const peerDev = getDevice(topo, peer.deviceId);
    if (!peerDev) continue;
    const waypoints = [...node.waypoints, { deviceId: peer.deviceId, portId: peer.portId }];

    // 到达目标
    if (peer.deviceId === toDevice && peer.portId === toPort) {
      return { ok: true, waypoints };
    }

    // 只有交换机继续做二层转发
    if (peerDev.type !== 'switch') continue;
    const peerPort = getPort(peerDev, peer.portId);
    if (!peerPort) continue;

    let vlan;
    if (ignoreVlan) {
      vlan = peerPort.vlan;
    } else if (node.tag === null) {
      vlan = peerPort.vlan;
    } else if (peerPort.vlan !== node.tag) {
      // 级联链路两端 VLAN 不一致：丢弃
      continue;
    } else {
      vlan = node.tag;
    }

    for (const q of peerDev.ports) {
      if (q.id === peer.portId) continue;
      if (!hasCable(topo, peerDev.id, q.id)) continue;
      if (!ignoreVlan && q.vlan !== vlan) continue;
      const key = ignoreVlan ? `${peerDev.id}|${q.id}` : `${peerDev.id}|${q.id}|${vlan}`;
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push({
        devId: peerDev.id,
        portId: q.id,
        tag: ignoreVlan ? null : vlan,
        waypoints: [...waypoints, { deviceId: peerDev.id, portId: q.id }],
      });
    }
  }
  return { ok: false };
}

/* ------------------------------------------------------------------ */
/* PC 地址校验                                                          */
/* ------------------------------------------------------------------ */

/**
 * 校验 PC 的 IP / 掩码 / 网关配置。返回内部错误码（NO_IP、BAD_IP、NO_MASK、BAD_MASK、BAD_GATEWAY）。
 * @param {object} pc
 */
function validatePcAddress(pc) {
  if (!pc.ip) {
    return { ok: false, code: 'NO_IP', message: `${pc.name} 未配置 IP 地址`, hint: '请点击该 PC，在右侧配置面板填写 IP 地址、子网掩码（跨网段时还需填写默认网关）。' };
  }
  const ipU = parseIp(pc.ip);
  if (ipU === null) {
    return { ok: false, code: 'BAD_IP', message: `${pc.name} 的 IP 地址“${pc.ip}”格式不正确`, hint: 'IP 地址应为 4 段 0~255 的数字，例如 192.168.1.10。' };
  }
  if (!pc.mask) {
    return { ok: false, code: 'NO_MASK', message: `${pc.name} 未配置子网掩码`, hint: '请填写子网掩码，例如 255.255.255.0（/24）。' };
  }
  const maskInfo = parseMask(pc.mask);
  if (!maskInfo || maskInfo.prefix < 1 || maskInfo.prefix > 30) {
    return { ok: false, code: 'BAD_MASK', message: `${pc.name} 的子网掩码“${pc.mask}”无效`, hint: '子网掩码必须是连续的点分十进制形式（如 255.255.255.0），终端一般使用 /1 ~ /30。' };
  }
  let gwU = null;
  if (pc.gateway) {
    gwU = parseIp(pc.gateway);
    if (gwU === null) {
      return { ok: false, code: 'BAD_GATEWAY', message: `${pc.name} 的默认网关“${pc.gateway}”格式不正确`, hint: '默认网关应为路由器接口的 IPv4 地址，例如 192.168.1.1；同网段通信可以留空。' };
    }
  }
  return {
    ok: true,
    ipU,
    maskInfo,
    gwU,
    prefix: maskInfo.prefix,
    network: formatIp((ipU & maskInfo.mask) >>> 0),
  };
}

/* ------------------------------------------------------------------ */
/* 三层路由                                                             */
/* ------------------------------------------------------------------ */

function l3Fail(code, message, hint, trace, extra = {}) {
  return { ok: false, code, message, hint, trace, waypoints: [], routers: [], switches: 0, ...extra };
}

function failStep(trace, title, code, message, hint, extra = {}) {
  trace.push({ ok: false, title, detail: message });
  return l3Fail(code, message, hint, trace, extra);
}

/**
 * 在路由器中查找去往 dstU 的最佳路由（直连路由 + 静态路由，最长前缀匹配）。
 * @returns {{route:object|null, candidates:object[]}}
 */
export function lookupRoute(topo, router, dstU) {
  const candidates = [];
  for (const p of router.ports) {
    const ipU = parseIp(p.ip);
    if (ipU === null || !p.mask) continue;
    const maskInfo = parseMask(p.mask);
    if (!maskInfo || maskInfo.prefix < 1) continue;
    if (((dstU & maskInfo.mask) >>> 0) === ((ipU & maskInfo.mask) >>> 0)) {
      candidates.push({
        type: 'connected',
        prefix: maskInfo.prefix,
        network: formatIp((ipU & maskInfo.mask) >>> 0),
        maskStr: p.mask,
        nextHop: formatIp(dstU),
        nextHopU: dstU,
        outPort: p.id,
        order: 0,
      });
    }
  }
  let order = 1;
  for (const r of router.routes || []) {
    const netU = parseIp(r.network);
    const maskInfo = parseMask(r.mask);
    const nhU = parseIp(r.nextHop);
    if (netU === null || !maskInfo || nhU === null) continue;
    if (((netU & maskInfo.mask) >>> 0) !== netU) continue; // 网络地址主机位应为 0
    if (((dstU & maskInfo.mask) >>> 0) !== netU) continue;
    // 下一跳必须在某个直连接口的网段内，才能确定出接口
    let outPort = null;
    for (const p of router.ports) {
      const ipU = parseIp(p.ip);
      if (ipU === null || !p.mask) continue;
      const pm = parseMask(p.mask);
      if (!pm) continue;
      if (((nhU & pm.mask) >>> 0) === ((ipU & pm.mask) >>> 0)) {
        outPort = p.id;
        break;
      }
    }
    candidates.push({
      type: 'static',
      prefix: maskInfo.prefix,
      network: formatIp(netU),
      maskStr: r.mask,
      nextHop: formatIp(nhU),
      nextHopU: nhU,
      outPort,
      order: order++,
    });
  }
  candidates.sort(
    (a, b) =>
      b.prefix - a.prefix ||
      (a.type === 'connected' ? 0 : 1) - (b.type === 'connected' ? 0 : 1) ||
      a.order - b.order,
  );
  return { route: candidates[0] || null, candidates };
}

/**
 * 从路由器（或由网关转发）开始逐跳转发，直到目标。
 * @param {object} topo
 * @param {{router:object, ingressPort:string|null, dstIp:string, dstU:number, targetOwner:object, waypoints:Array, routers:string[], switches:number, trace:Array}} state
 */
function routeLoop(topo, state) {
  const { dstIp, dstU, targetOwner, trace, routers } = state;
  let { router, waypoints, switches } = state;
  const visits = new Map();
  visits.set(router.id, 1);

  for (let guard = 0; guard < 32; guard++) {
    // 1) 目的地址是本路由器接口：本机投递
    const localOwner = findIpOwners(topo, dstIp).find((o) => o.deviceId === router.id);
    if (localOwner) {
      trace.push({ ok: true, title: `${router.name} 本机投递`, detail: `${dstIp} 是 ${router.name} 的接口地址，数据包已到达目标路由器` });
      return { ok: true, waypoints, routers, switches, trace };
    }

    // 2) 查路由表
    const { route } = lookupRoute(topo, router, dstU);
    if (!route) {
      const stat = (router.routes || []).length === 0 ? '未配置任何静态路由' : `已配置 ${router.routes.length} 条静态路由，但都不匹配 ${dstIp}`;
      return failStep(
        trace,
        `${router.name} 路由查找`,
        'NO_ROUTE',
        `${router.name} 没有到 ${dstIp} 所在网段的路由（${stat}）`,
        `请点击 ${router.name}，在配置面板的“静态路由”中添加：目标网段、子网掩码、下一跳。注意去程与回程都需要路由。`,
        { routers, waypoints, switches },
      );
    }

    // 3) 静态路由下一跳不可达（不在直连网段）
    if (!route.outPort) {
      return failStep(
        trace,
        `${router.name} 路由查找`,
        'ROUTE_INVALID_NEXT_HOP',
        `${router.name} 的静态路由 ${route.network}/${route.prefix} → ${route.nextHop} 无效：下一跳不在任何直连接口的网段内`,
        '静态路由的下一跳必须是某个直连接口网段中、对端路由器的接口地址（如 10.0.0.2）。',
        { routers, waypoints, switches },
      );
    }
    const routeLabel = route.type === 'connected' ? '直连网段' : '静态路由';
    trace.push({
      ok: true,
      title: `${router.name} 路由查找`,
      detail: `${routeLabel} ${route.network}/${route.prefix} → 下一跳 ${route.nextHop}，出接口 ${portLabel(router, route.outPort)}`,
    });

    // 4) 下一跳归属
    const nextOwners = findIpOwners(topo, route.nextHop);
    if (nextOwners.length === 0) {
      return failStep(
        trace,
        `${router.name} 下一跳检查`,
        'NEXT_HOP_NOT_FOUND',
        `${router.name} 的下一跳 ${route.nextHop} 没有对应的设备接口`,
        '请检查静态路由中的下一跳地址是否填写正确，且对端路由器接口已经配置了该 IP。',
        { routers, waypoints, switches },
      );
    }
    if (nextOwners.length > 1) {
      return failStep(
        trace,
        `${router.name} 下一跳检查`,
        'NEXT_HOP_CONFLICT',
        `下一跳 ${route.nextHop} 同时被多个设备接口使用：${nextOwners.map(ownerName).join('、')}`,
        '请检查重复配置的 IP 地址。',
        { routers, waypoints, switches },
      );
    }
    const nextOwner = nextOwners[0];

    // 5) 二层送达下一跳（经交换机，受 VLAN 约束）
    const l2 = findL2Path(topo, {
      fromDevice: router.id,
      fromPort: route.outPort,
      toDevice: nextOwner.deviceId,
      toPort: nextOwner.portId,
    });
    if (!l2.ok) {
      const f = l2.failure;
      return failStep(
        trace,
        `${router.name} 下一跳送达`,
        'NEXT_HOP_UNREACHABLE',
        `${router.name} 无法把数据包送达下一跳 ${route.nextHop}：${f.message}`,
        f.hint,
        { routers, waypoints, switches, innerCode: f.code, vlanDetail: f.vlanDetail },
      );
    }
    waypoints = [...waypoints, ...l2.waypoints];
    switches += l2.switchHops;
    trace.push({
      ok: true,
      title: `${router.name} → 下一跳`,
      detail: `经 ${describePath(topo, l2.waypoints)} 到达 ${nextOwner.device.name}${nextOwner.kind === 'router' ? ' ' + portLabel(nextOwner.device, nextOwner.portId) : ''}`,
    });

    // 6) 已到达目标？
    const delivered = nextOwner.deviceId === targetOwner.deviceId && route.nextHopU === dstU;
    if (delivered) {
      trace.push({ ok: true, title: '到达目标', detail: `数据包已到达 ${ownerName(targetOwner)}` });
      return { ok: true, waypoints, routers, switches, trace };
    }

    // 7) 下一跳必须是路由器才能继续转发
    if (nextOwner.kind !== 'router') {
      return failStep(
        trace,
        `${router.name} 下一跳检查`,
        'NEXT_HOP_NOT_ROUTER',
        `${router.name} 的下一跳 ${route.nextHop} 指向 ${nextOwner.device.name}（PC），无法继续转发到 ${dstIp}`,
        '静态路由的下一跳应填写对端路由器的接口地址；只有目标主机本身可以作为下一跳。',
        { routers, waypoints, switches },
      );
    }

    // 8) 继续下一台路由器
    router = nextOwner.device;
    const n = (visits.get(router.id) || 0) + 1;
    visits.set(router.id, n);
    routers.push(router.id);
    if (n > 3 || routers.length > 12) {
      return failStep(
        trace,
        '转发跳数检查',
        'HOP_LIMIT',
        `数据包在路由器之间转发次数过多（${routers.length} 跳），可能存在路由环路`,
        '检查各路由器静态路由的下一跳是否互相指向，导致数据包来回绕圈。',
        { routers, waypoints, switches },
      );
    }
  }
  return failStep(trace, '转发跳数检查', 'HOP_LIMIT', '转发跳数超过上限', '可能存在路由环路。', { routers, waypoints, switches });
}

/** 从某台 PC 出发的三层路径（用于去程，以及回程时目标 PC 的视角）。 */
function pathFromPc(topo, pc, dstIp, dstU, targetOwner, trace) {
  const addr = validatePcAddress(pc);
  if (!addr.ok) return failStep(trace, '源地址检查', addr.code, addr.message, addr.hint);
  trace.push({ ok: true, title: '源地址', detail: `${pc.name}: ${pc.ip} / ${addr.prefix}（网段 ${addr.network}/${addr.prefix}）` });

  if (dstU === addr.ipU) {
    return { ok: true, self: true, waypoints: [], routers: [], switches: 0, trace };
  }

  const same = sameSubnet(addr.ipU, dstU, addr.maskInfo.mask);
  if (same) {
    trace.push({ ok: true, title: '同网段判断', detail: `${dstIp} 与 ${pc.name} 同属 ${addr.network}/${addr.prefix} → 直接二层送达，无需网关` });
    const l2 = findL2Path(topo, { fromDevice: pc.id, fromPort: PC_PORT, toDevice: targetOwner.deviceId, toPort: targetOwner.portId });
    if (!l2.ok) {
      const f = l2.failure;
      const hint = maskHint(pc, addr.prefix, hintFallback(f, '请检查两台 PC 的网线、交换机端口 VLAN 是否一致；若两台 PC 不在同一网段，则需要配置网关并通过路由器通信。'));
      return failStep(trace, '二层链路', f.code, `${pc.name} 无法二层送达 ${dstIp}（${targetOwner.device.name}）：${f.message}`, hint, {
        innerCode: f.code,
        vlanDetail: f.vlanDetail,
        waypoints: f.physicalWaypoints || [],
      });
    }
    trace.push({ ok: true, title: '二层链路', detail: `经 ${describePath(topo, l2.waypoints)} 送达 ${targetOwner.device.name}（同一 VLAN 广播域）` });
    return { ok: true, waypoints: l2.waypoints, routers: [], switches: l2.switchHops, trace };
  }

  // ---------- 跨网段：先找默认网关 ----------
  if (!pc.gateway) {
    return failStep(
      trace,
      '网关检查',
      'NO_GATEWAY',
      `${pc.name} 的默认网关未配置`,
      `目标 ${dstIp} 不在本机网段 ${addr.network}/${addr.prefix} 内。跨网段通信必须配置默认网关（通常为路由器接口的地址，例如 192.168.1.1）。`,
    );
  }
  if (addr.gwU === null) {
    return failStep(trace, '网关检查', 'BAD_GATEWAY', `${pc.name} 的默认网关“${pc.gateway}”格式不正确`, '默认网关应为路由器接口的 IPv4 地址。');
  }
  if (!sameSubnet(addr.ipU, addr.gwU, addr.maskInfo.mask)) {
    return failStep(
      trace,
      '网关检查',
      'GATEWAY_OFF_SUBNET',
      `默认网关 ${pc.gateway} 不在 ${pc.name} 的网段 ${addr.network}/${addr.prefix} 内`,
      '默认网关必须与本机 IP 处于同一网段，请检查 IP、掩码或网关地址是否填错。',
    );
  }
  trace.push({ ok: true, title: '网段判断', detail: `${dstIp} 与 ${pc.name} 不在同一网段（${addr.network}/${addr.prefix}）→ 交给默认网关 ${pc.gateway} 转发` });

  const gwOwners = findIpOwners(topo, pc.gateway);
  if (gwOwners.length === 0) {
    return failStep(
      trace,
      '网关检查',
      'GATEWAY_NOT_FOUND',
      `默认网关 ${pc.gateway} 没有对应的设备接口`,
      '请确认网关地址填写正确，并且路由器相应接口已配置该 IP 地址。',
    );
  }
  if (gwOwners.length > 1) {
    return failStep(
      trace,
      '网关检查',
      'GATEWAY_CONFLICT',
      `默认网关 ${pc.gateway} 同时被多个设备接口使用：${gwOwners.map(ownerName).join('、')}`,
      '同一网段内地址必须唯一，请检查重复配置的 IP 地址。',
    );
  }
  const gwOwner = gwOwners[0];
  if (gwOwner.kind !== 'router') {
    return failStep(
      trace,
      '网关检查',
      'GATEWAY_NOT_ROUTER',
      `默认网关 ${pc.gateway} 对应的是 ${gwOwner.device.name}（PC），不是路由器接口`,
      '默认网关应填写路由器接口的 IP 地址，请检查网关地址。',
    );
  }

  const gwL2 = findL2Path(topo, { fromDevice: pc.id, fromPort: PC_PORT, toDevice: gwOwner.deviceId, toPort: gwOwner.portId });
  if (!gwL2.ok) {
    const f = gwL2.failure;
    return failStep(
      trace,
      '网关可达性',
      'GATEWAY_UNREACHABLE',
      `${pc.name} 无法到达默认网关 ${pc.gateway}：${f.message}`,
      f.hint,
      { innerCode: f.code, vlanDetail: f.vlanDetail, waypoints: f.physicalWaypoints || [] },
    );
  }
  trace.push({ ok: true, title: '网关可达性', detail: `经 ${describePath(topo, gwL2.waypoints)} 到达网关 ${pc.gateway}（${ownerName(gwOwner)}）` });

  return routeLoop(topo, {
    router: gwOwner.device,
    ingressPort: gwOwner.portId,
    dstIp,
    dstU,
    targetOwner,
    waypoints: gwL2.waypoints,
    routers: [gwOwner.device.id],
    switches: gwL2.switchHops,
    trace,
  });
}

/** 从一台路由器本地发起三层转发（用于“ping 路由器接口”时路由器产生回包）。 */
function pathFromRouter(topo, router, dstIp, dstU, targetOwner, trace) {
  trace.push({ ok: true, title: '路由器本地发起', detail: `${router.name} 查路由表并向 ${dstIp} 转发回包` });
  return routeLoop(topo, {
    router,
    ingressPort: null,
    dstIp,
    dstU,
    targetOwner,
    waypoints: [],
    routers: [router.id],
    switches: 0,
    trace,
  });
}

function hintFallback(failure, fallback) {
  return failure.hint ? failure.hint : fallback;
}

function maskHint(pc, prefix, hint) {
  if (prefix !== 24) {
    return `${hint} 当前 ${pc.name} 的掩码是 /${prefix}，请确认掩码是否填写正确。`;
  }
  return hint;
}

/**
 * 从某一设备（PC 或路由器）出发，到 dstIp 的三层路径（去程 / 回程通用）。
 * @returns {{ok:boolean, trace:Array, waypoints?:Array, routers?:string[], switches?:number, code?:string, message?:string, hint?:string}}
 */
export function findL3Path(topo, srcDeviceId, dstIp) {
  const trace = [];
  const srcDev = getDevice(topo, srcDeviceId);
  if (!srcDev) return l3Fail('SOURCE_NOT_FOUND', '发起设备不存在', '请选择有效的设备。', trace);
  const dstU = parseIp(dstIp);
  if (dstU === null) {
    return l3Fail('TARGET_INVALID', `目标地址“${dstIp}”格式不正确`, '请输入形如 192.168.1.10 的 IPv4 地址。', trace);
  }
  const targetOwners = findIpOwners(topo, dstIp);
  if (targetOwners.length === 0) {
    return l3Fail('TARGET_NOT_FOUND', `场景中没有 IP 地址为 ${dstIp} 的设备`, '请确认目标 IP 输入正确，且目标设备已配置好 IP 地址。', trace);
  }
  if (targetOwners.length > 1) {
    return l3Fail('TARGET_IP_CONFLICT', `IP 地址 ${dstIp} 同时被多台设备接口使用：${targetOwners.map(ownerName).join('、')}`, '同一网段内 IP 地址必须唯一，请检查并修改重复的地址。', trace);
  }
  const targetOwner = targetOwners[0];
  if (srcDev.type === 'pc') return pathFromPc(topo, srcDev, dstIp, dstU, targetOwner, trace);
  if (srcDev.type === 'router') return pathFromRouter(topo, srcDev, dstIp, dstU, targetOwner, trace);
  return l3Fail('SOURCE_NOT_PC', `${srcDev.name} 不能主动发起三层转发`, '该简化模型只支持 PC 发起 ping。', trace);
}

/** 供回程复用：从指定路由器出发。 */
export function findL3PathFromRouter(topo, routerId, dstIp) {
  return findL3Path(topo, routerId, dstIp);
}

/* ------------------------------------------------------------------ */
/* 原因分类                                                             */
/* ------------------------------------------------------------------ */

const BASE_META = {
  SOURCE_NOT_FOUND: { category: '请求检查', label: '发起设备无效' },
  SOURCE_NOT_PC: { category: '请求检查', label: '发起设备不支持 ping' },
  SOURCE_NO_IP: { category: '地址配置', label: '源 PC 未配置 IP' },
  SOURCE_BAD_IP: { category: '地址配置', label: '源 PC 的 IP 格式错误' },
  SOURCE_NO_MASK: { category: '地址配置', label: '源 PC 未配置掩码' },
  SOURCE_BAD_MASK: { category: '地址配置', label: '源 PC 的掩码无效' },
  SOURCE_BAD_GATEWAY: { category: '地址配置', label: '源 PC 的网关格式错误' },
  SOURCE_IP_CONFLICT: { category: '地址配置', label: '源 PC 的 IP 与其他设备冲突' },
  TARGET_INVALID: { category: '目标定位', label: '目标地址无效' },
  TARGET_NOT_FOUND: { category: '目标定位', label: '目标 IP 没有对应设备' },
  TARGET_IP_CONFLICT: { category: '目标定位', label: '目标 IP 冲突' },
  NO_IP: { category: '地址配置', label: '未配置 IP 地址' },
  BAD_IP: { category: '地址配置', label: 'IP 地址格式错误' },
  NO_MASK: { category: '地址配置', label: '未配置子网掩码' },
  BAD_MASK: { category: '地址配置', label: '子网掩码无效' },
  BAD_GATEWAY: { category: '网关', label: '默认网关格式错误' },
  NO_GATEWAY: { category: '网关', label: '未配置默认网关' },
  GATEWAY_OFF_SUBNET: { category: '网关', label: '默认网关不在本机网段' },
  GATEWAY_NOT_FOUND: { category: '网关', label: '网关地址无对应设备' },
  GATEWAY_CONFLICT: { category: '网关', label: '网关地址冲突' },
  GATEWAY_NOT_ROUTER: { category: '网关', label: '网关不是路由器接口' },
  GATEWAY_UNREACHABLE: { category: '网关', label: '默认网关不可达' },
  NO_CABLE_SRC: { category: '物理连接', label: '跳线未连接（源端口）' },
  NO_CABLE_TARGET: { category: '物理连接', label: '跳线未连接（目标端口）' },
  PATH_NOT_FOUND: { category: '物理连接', label: '二层链路不连通' },
  VLAN_MISMATCH: { category: 'VLAN 隔离', label: 'VLAN 不一致' },
  NO_ROUTE: { category: '路由', label: '路由器无匹配路由' },
  ROUTE_INVALID_NEXT_HOP: { category: '路由', label: '静态路由下一跳不可达' },
  NEXT_HOP_NOT_FOUND: { category: '路由', label: '下一跳无对应设备' },
  NEXT_HOP_CONFLICT: { category: '路由', label: '下一跳地址冲突' },
  NEXT_HOP_NOT_ROUTER: { category: '路由', label: '下一跳不是路由器' },
  NEXT_HOP_UNREACHABLE: { category: '路由', label: '下一跳二层不可达' },
  HOP_LIMIT: { category: '路由', label: '路由环路 / 跳数超限' },
};

/**
 * 根据原因码得到分类与中文标签。RETURN_ 前缀的原因归入“回程可达性”。
 * @param {string} code
 */
export function classifyFailure(code) {
  if (!code || code === 'OK') return { category: '成功', label: '连通' };
  const isReturn = code.startsWith('RETURN_');
  const base = isReturn ? code.slice('RETURN_'.length) : code;
  const meta = BASE_META[base] || { category: '其他', label: base };
  if (isReturn) {
    return { category: '回程可达性', label: `回程·${meta.label}`, baseCategory: meta.category, baseLabel: meta.label };
  }
  return { ...meta };
}

const SOURCE_CODE_MAP = {
  NO_IP: 'SOURCE_NO_IP',
  BAD_IP: 'SOURCE_BAD_IP',
  NO_MASK: 'SOURCE_NO_MASK',
  BAD_MASK: 'SOURCE_BAD_MASK',
  BAD_GATEWAY: 'SOURCE_BAD_GATEWAY',
};

const RETURN_CODE_MAP = {
  NO_IP: 'RETURN_NO_IP',
  BAD_IP: 'RETURN_BAD_IP',
  NO_MASK: 'RETURN_NO_MASK',
  BAD_MASK: 'RETURN_BAD_MASK',
  BAD_GATEWAY: 'RETURN_BAD_GATEWAY',
  NO_GATEWAY: 'RETURN_NO_GATEWAY',
  GATEWAY_OFF_SUBNET: 'RETURN_GATEWAY_OFF_SUBNET',
  GATEWAY_NOT_FOUND: 'RETURN_GATEWAY_NOT_FOUND',
  GATEWAY_CONFLICT: 'RETURN_GATEWAY_CONFLICT',
  GATEWAY_NOT_ROUTER: 'RETURN_GATEWAY_NOT_ROUTER',
  GATEWAY_UNREACHABLE: 'RETURN_GATEWAY_UNREACHABLE',
  NO_ROUTE: 'RETURN_NO_ROUTE',
  ROUTE_INVALID_NEXT_HOP: 'RETURN_ROUTE_INVALID_NEXT_HOP',
  NEXT_HOP_NOT_FOUND: 'RETURN_NEXT_HOP_NOT_FOUND',
  NEXT_HOP_CONFLICT: 'RETURN_NEXT_HOP_CONFLICT',
  NEXT_HOP_NOT_ROUTER: 'RETURN_NEXT_HOP_NOT_ROUTER',
  NEXT_HOP_UNREACHABLE: 'RETURN_NEXT_HOP_UNREACHABLE',
  HOP_LIMIT: 'RETURN_HOP_LIMIT',
  NO_CABLE_SRC: 'RETURN_NO_CABLE_SRC',
  NO_CABLE_TARGET: 'RETURN_NO_CABLE_TARGET',
  PATH_NOT_FOUND: 'RETURN_PATH_NOT_FOUND',
  VLAN_MISMATCH: 'RETURN_VLAN_MISMATCH',
  TARGET_NOT_FOUND: 'RETURN_TARGET_NOT_FOUND',
  TARGET_IP_CONFLICT: 'RETURN_TARGET_IP_CONFLICT',
  SOURCE_NOT_PC: 'RETURN_SOURCE_NOT_PC',
};

function mapSourceCode(code) {
  return SOURCE_CODE_MAP[code] || code;
}

function mapReturnCode(code) {
  return RETURN_CODE_MAP[code] || `RETURN_${code}`;
}

/* ------------------------------------------------------------------ */
/* Ping 主流程                                                          */
/* ------------------------------------------------------------------ */

/**
 * 连通性判定（Ping 引擎）。
 *
 * @param {object} topo 拓扑（纯数据，不被修改）
 * @param {{fromDeviceId:string, targetIp:string}} opts
 * @returns {{
 *   ok:boolean, code:string, reason:string, hint:string,
 *   category:string, label:string,
 *   steps:Array<{ok:boolean,title:string,detail:string}>,
 *   latencyMs:number, ttl:number, self:boolean,
 *   from:string, targetIp:string, to:string|null,
 *   forward:{ok:boolean, waypoints:Array, routers:string[], switches:number},
 *   reply:{ok:boolean, waypoints:Array, routers:string[], switches:number}|null,
 *   phase:'forward'|'return'|'done'
 * }}
 */
export function ping(topo, { fromDeviceId, targetIp }) {
  const fromDev = getDevice(topo, fromDeviceId);
  const steps = [];
  const target = typeof targetIp === 'string' ? targetIp.trim() : '';

  const fail = (code, reason, hint, extra = {}) => {
    const meta = classifyFailure(code);
    return {
      ok: false,
      code,
      reason,
      hint: hint || '',
      category: meta.category,
      label: meta.label,
      steps,
      latencyMs: 0,
      ttl: 0,
      self: false,
      from: fromDeviceId,
      targetIp: target,
      to: extra.to ?? null,
      phase: extra.phase || 'forward',
      forward: extra.forward || { ok: false, waypoints: [], routers: [], switches: 0 },
      reply: extra.reply || null,
    };
  };

  // 1) 源设备
  if (!fromDev) {
    steps.push({ ok: false, title: '发起设备', detail: '发起设备不存在' });
    return fail('SOURCE_NOT_FOUND', '发起设备不存在', '请选择一个有效的设备。');
  }
  if (fromDev.type !== 'pc') {
    const msg = `${fromDev.name} 是${typeName(fromDev.type)}；简化教学模型规定只有 PC 可以发起 ping`;
    steps.push({ ok: false, title: '发起设备', detail: msg });
    return fail('SOURCE_NOT_PC', msg, '请选择一台 PC 作为 ping 的发起设备。');
  }
  steps.push({ ok: true, title: '发起设备', detail: `${fromDev.name}（PC）发起 ping` });

  // 2) 源地址配置
  const pcCheck = validatePcAddress(fromDev);
  if (!pcCheck.ok) {
    steps.push({ ok: false, title: '源地址检查', detail: pcCheck.message });
    return fail(mapSourceCode(pcCheck.code), pcCheck.message, pcCheck.hint);
  }

  // 3) 源 IP 冲突
  const srcOwners = findIpOwners(topo, fromDev.ip);
  if (srcOwners.length > 1) {
    const msg = `源设备 ${fromDev.name} 的 IP 地址 ${fromDev.ip} 与其他设备冲突：${srcOwners.map(ownerName).join('、')}`;
    steps.push({ ok: false, title: '地址唯一性检查', detail: msg });
    return fail('SOURCE_IP_CONFLICT', msg, '同一网段内 IP 地址必须唯一，请修改冲突的地址后再测试。');
  }

  // 4) 目标地址
  const dstU = parseIp(target);
  if (dstU === null) {
    const msg = `目标地址“${target}”格式不正确`;
    steps.push({ ok: false, title: '目标地址检查', detail: msg });
    return fail('TARGET_INVALID', msg, '请输入形如 192.168.1.10 的 IPv4 地址。');
  }
  if (isSpecialUseIp(target)) {
    const msg = `不支持向 ${target} 发起 ping（该地址属于广播、组播、环回或保留地址）`;
    steps.push({ ok: false, title: '目标地址检查', detail: msg });
    return fail('TARGET_INVALID', msg, '请填写目标设备的单播 IPv4 地址。');
  }
  const targetOwners = findIpOwners(topo, target);
  if (targetOwners.length === 0) {
    const msg = `场景中没有 IP 地址为 ${target} 的设备`;
    steps.push({ ok: false, title: '目标定位', detail: msg });
    return fail('TARGET_NOT_FOUND', msg, '请确认目标 IP 是否输入正确，以及目标设备（PC / 路由器接口）是否已配置该 IP。');
  }
  if (targetOwners.length > 1) {
    const msg = `IP 地址 ${target} 同时被多台设备接口使用：${targetOwners.map(ownerName).join('、')}`;
    steps.push({ ok: false, title: '目标定位', detail: msg });
    return fail('TARGET_IP_CONFLICT', msg, '同一网段内 IP 地址必须唯一，请检查并修改重复的地址。');
  }
  const targetOwner = targetOwners[0];
  steps.push({ ok: true, title: '目标定位', detail: `${target} 对应 ${ownerName(targetOwner)}` });

  // 5) ping 本机
  if (dstU === pcCheck.ipU) {
    steps.push({ ok: true, title: '地址判断', detail: '目标地址就是本机 IP，无需经过网络' });
    const detail = '本机回环测试成功（时延 0.1 ms，TTL=64）';
    steps.push({ ok: true, title: '连通性结论', detail });
    return {
      ok: true,
      code: 'OK',
      reason: detail,
      hint: '',
      category: '成功',
      label: '连通',
      steps,
      latencyMs: 0.1,
      ttl: 64,
      self: true,
      from: fromDev.id,
      targetIp: target,
      to: targetOwner.deviceId,
      phase: 'done',
      forward: { ok: true, waypoints: [], routers: [], switches: 0 },
      reply: null,
    };
  }

  // 6) 去程
  const forward = findL3Path(topo, fromDev.id, target);
  if (!forward.ok) {
    steps.push(...forward.trace);
    return fail(mapSourceCode(forward.code), forward.message, forward.hint, {
      phase: 'forward',
      to: targetOwner.deviceId,
      forward: {
        ok: false,
        waypoints: forward.waypoints || [],
        routers: forward.routers || [],
        switches: forward.switches || 0,
      },
    });
  }
  steps.push(...forward.trace);
  steps.push({ ok: true, title: '请求到达', detail: `ICMP Echo Request 已到达 ${ownerName(targetOwner)}` });

  // 7) 回程（目标主机 / 路由器产生回包）
  let reply;
  if (targetOwner.kind === 'router') {
    reply = findL3PathFromRouter(topo, targetOwner.deviceId, fromDev.ip);
  } else {
    reply = findL3Path(topo, targetOwner.deviceId, fromDev.ip);
  }
  if (!reply.ok) {
    const code = mapReturnCode(reply.code);
    const msg = reply.message;
    steps.push(...reply.trace.map((s) => ({ ...s, title: `回程 · ${s.title}` })));
    steps.push({ ok: false, title: '回程检查', detail: msg });
    const baseHint = reply.hint || '请检查目标主机的默认网关、回程路由与链路。跨网段通信要求双方都能把数据包送回对端。';
    let hint = baseHint;
    if (targetOwner.kind === 'pc') {
      if (reply.code === 'NO_GATEWAY' || reply.code === 'GATEWAY_NOT_FOUND' || reply.code === 'GATEWAY_OFF_SUBNET' || reply.code === 'GATEWAY_UNREACHABLE') {
        hint = `${baseHint}（跨网段时，通信双方都要配置正确的默认网关，并保证回程路由可达；若两台主机实际处于同一网段，请检查双方子网掩码是否一致）`;
      } else if (reply.code === 'NO_MASK' || reply.code === 'BAD_MASK' || reply.code === 'NO_CABLE_TARGET' || reply.code === 'PATH_NOT_FOUND' || reply.code === 'VLAN_MISMATCH') {
        hint = `${baseHint}（请特别核对目标 PC 的子网掩码是否与网段一致，掩码配错会导致同网段误判）`;
      }
    }
    return fail(code, `回程不通：${msg}`, hint, {
      phase: 'return',
      to: targetOwner.deviceId,
      forward: {
        ok: true,
        waypoints: forward.waypoints,
        routers: forward.routers,
        switches: forward.switches,
      },
      reply: {
        ok: false,
        waypoints: reply.waypoints || [],
        routers: reply.routers || [],
        switches: reply.switches || 0,
      },
    });
  }
  steps.push(...reply.trace.map((s) => ({ ...s, title: `回程 · ${s.title}` })));
  steps.push({ ok: true, title: '回程检查', detail: `ICMP Echo Reply 已从 ${ownerName(targetOwner)} 返回 ${fromDev.name}` });

  // 8) 时延与 TTL 估算（教学用近似值）
  const fwdRouters = Math.max(0, (forward.routers || []).length - (targetOwner.kind === 'router' ? 1 : 0));
  const replyRouters = targetOwner.kind === 'router' ? Math.max(0, (reply.routers || []).length - 1) : (reply.routers || []).length;
  const latencyMs = Math.max(
    0.3,
    Math.round((0.35 + 0.12 * (forward.switches || 0) + 0.55 * fwdRouters + 0.12 * (reply.switches || 0) + 0.55 * replyRouters) * 10) / 10,
  );
  const ttl = Math.max(1, 64 - replyRouters);
  const pathNames = pathDeviceNames(topo, forward.waypoints);
  const detail = `请求与回包均成功，时延约 ${latencyMs} ms，TTL=${ttl}`;
  steps.push({ ok: true, title: '连通性结论', detail });
  return {
    ok: true,
    code: 'OK',
    reason: `连通：${pathNames.join(' → ')}，回程路径同样可达（时延约 ${latencyMs} ms，TTL=${ttl}）`,
    hint: '',
    category: '成功',
    label: '连通',
    steps,
    latencyMs,
    ttl,
    self: false,
    from: fromDev.id,
    targetIp: target,
    to: targetOwner.deviceId,
    phase: 'done',
    forward: {
      ok: true,
      waypoints: forward.waypoints,
      routers: forward.routers,
      switches: forward.switches,
    },
    reply: {
      ok: true,
      waypoints: reply.waypoints,
      routers: reply.routers,
      switches: reply.switches,
    },
  };
}
