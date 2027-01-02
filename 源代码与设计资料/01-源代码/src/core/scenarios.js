/**
 * 场景（关卡）预设：设备摆放 + 初始配置 + 初始连线。
 * 坐标单位为米；桌面高度由 3D 场景统一为 0.75 m，这里只给出桌面平面坐标 (x, z)。
 */

import { makePc, makeSwitch, makeRouter, makeLink, CABLE_COLORS } from './topology.js';

const SLOT = {
  // 左侧工作台 T1（x: -6.0 ~ -3.0）
  A1: { x: -5.45, z: -2.95 },
  A2: { x: -4.5, z: -2.74 },
  A3: { x: -3.55, z: -2.95 },
  // 中间工作台 T2（x: -1.55 ~ 1.55）
  M1: { x: -1.1, z: -2.95 },
  M2: { x: 0, z: -2.74 },
  M3: { x: 1.05, z: -2.95 },
  // 右侧工作台 T3（x: 3.0 ~ 6.0）
  C1: { x: 3.45, z: -2.95 },
  C2: { x: 4.35, z: -2.74 },
  C3: { x: 5.3, z: -2.95 },
};

function build(devices, links) {
  let n = 0;
  return {
    devices,
    links: links.map(([aDevice, aPort, bDevice, bPort]) => {
      const link = makeLink(`l${++n}`, aDevice, aPort, bDevice, bPort, CABLE_COLORS[(n - 1) % CABLE_COLORS.length]);
      return link;
    }),
  };
}

function pos(slot) {
  return typeof slot === 'string' ? SLOT[slot] : slot;
}

function pc(id, name, slot, cfg = {}) {
  return makePc({ id, name, pos: pos(slot), ...cfg });
}

function sw(id, name, slot, vlans = {}) {
  return makeSwitch({ id, name, pos: pos(slot), vlans });
}

function router(id, name, slot, interfaces = {}, routes = []) {
  return makeRouter({ id, name, pos: pos(slot), interfaces, routes });
}

/* ------------------------------------------------------------------ */
/* 各场景的构建函数                                                     */
/* ------------------------------------------------------------------ */

function task1() {
  // 两台 PC 直连：不连线、不配置地址
  return build(
    [
      pc('pc0', 'PC0', { x: -0.62, z: -2.95 }),
      pc('pc1', 'PC1', { x: 0.72, z: -2.95 }),
    ],
    [],
  );
}

function task2() {
  // 经交换机连通：IP 已配好，线缆未接
  return build(
    [
      pc('pc0', 'PC0', 'M1', { ip: '192.168.1.10', mask: '255.255.255.0' }),
      sw('sw1', 'SW1', 'M2'),
      pc('pc1', 'PC1', 'M3', { ip: '192.168.1.20', mask: '255.255.255.0' }),
    ],
    [],
  );
}

function task3() {
  // VLAN 隔离排查：已连线、IP 已配好，但 Fa0/1 与 Fa0/2 被划入不同 VLAN
  return build(
    [
      pc('pc0', 'PC0', 'M1', { ip: '192.168.1.10', mask: '255.255.255.0' }),
      sw('sw1', 'SW1', 'M2', { 'fa0/1': 10, 'fa0/2': 20 }),
      pc('pc1', 'PC1', 'M3', { ip: '192.168.1.20', mask: '255.255.255.0' }),
    ],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['pc1', 'eth0', 'sw1', 'fa0/2'],
    ],
  );
}

function task4() {
  // 跨网段路由：PC 地址与网关已配好，路由器接口未配置、线缆未连接
  return build(
    [
      pc('pc0', 'PC0', 'A1', { ip: '192.168.1.10', mask: '255.255.255.0', gateway: '192.168.1.1' }),
      sw('sw1', 'SW1', 'A2'),
      router('r1', 'R1', 'A3'),
      sw('sw2', 'SW2', 'M1'),
      pc('pc1', 'PC1', 'M2', { ip: '192.168.2.10', mask: '255.255.255.0', gateway: '192.168.2.1' }),
    ],
    [],
  );
}

function staticRouteTopology({ r1Route = false, r2Route = false, faults = false } = {}) {
  const r1Routes = r1Route ? [{ network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.2' }] : [];
  const r2Routes = r2Route ? [{ network: '192.168.1.0', mask: '255.255.255.0', nextHop: '10.0.0.1' }] : [];
  const pc0Gw = faults ? '192.168.1.254' : '192.168.1.1';
  const sw2Vlans = faults ? { 'fa0/1': 1, 'fa0/2': 20 } : { 'fa0/1': 1, 'fa0/2': 1 };
  return build(
    [
      pc('pc0', 'PC0', 'A1', { ip: '192.168.1.10', mask: '255.255.255.0', gateway: pc0Gw }),
      sw('sw1', 'SW1', 'A2'),
      router(
        'r1',
        'R1',
        'A3',
        {
          'g0/0': { ip: '192.168.1.1', mask: '255.255.255.0' },
          'g0/1': { ip: '10.0.0.1', mask: '255.255.255.252' },
        },
        r1Routes,
      ),
      router(
        'r2',
        'R2',
        'M1',
        {
          'g0/0': { ip: '10.0.0.2', mask: '255.255.255.252' },
          'g0/1': { ip: '192.168.3.1', mask: '255.255.255.0' },
        },
        r2Routes,
      ),
      sw('sw2', 'SW2', 'M2', sw2Vlans),
      pc('pc1', 'PC1', 'M3', { ip: '192.168.3.10', mask: '255.255.255.0', gateway: '192.168.3.1' }),
    ],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['sw1', 'fa0/2', 'r1', 'g0/0'],
      ['r1', 'g0/1', 'r2', 'g0/0'],
      ['r2', 'g0/1', 'sw2', 'fa0/1'],
      ['sw2', 'fa0/2', 'pc1', 'eth0'],
    ],
  );
}

function task5() {
  // 静态路由互联：全部连线与接口地址已配好，只差两条静态路由
  return staticRouteTopology({ r1Route: false, r2Route: false });
}

function task6() {
  // 综合排障：三处故障
  // 1) PC0 网关写错；2) R1 缺少去往 192.168.3.0/24 的静态路由（R2 的回程路由是好的）；3) SW2 Fa0/2 被误划入 VLAN 20
  return staticRouteTopology({ r1Route: false, r2Route: true, faults: true });
}

function free() {
  // 自由实训：双区域互联，连线已接好，所有地址与路由留空
  return build(
    [
      pc('pc0', 'PC0', 'A1'),
      sw('sw1', 'SW1', 'A2'),
      router('r1', 'R1', 'A3'),
      router('r2', 'R2', 'M1'),
      sw('sw2', 'SW2', 'M2'),
      pc('pc1', 'PC1', 'M3'),
    ],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['sw1', 'fa0/2', 'r1', 'g0/0'],
      ['r1', 'g0/1', 'r2', 'g0/0'],
      ['r2', 'g0/1', 'sw2', 'fa0/1'],
      ['sw2', 'fa0/2', 'pc1', 'eth0'],
    ],
  );
}

const BUILDERS = { task1, task2, task3, task4, task5, task6, free };

/**
 * 场景元信息（用于顶部场景选择器与教学说明）
 */
export const SCENARIOS = [
  {
    id: 'task1',
    kind: 'task',
    order: 1,
    title: '任务 1 · 同网段直连',
    subtitle: '物理连线与 IP 配置',
    description: '两台 PC 直接连线并配置同一网段地址：理解 IP 地址与子网掩码的基本作用。',
  },
  {
    id: 'task2',
    kind: 'task',
    order: 2,
    title: '任务 2 · 经交换机连通',
    subtitle: '二层转发与 VLAN 一致性',
    description: '两台 PC 经同一台交换机的同一 VLAN 端口互连：理解交换机的二层转发与广播域。',
  },
  {
    id: 'task3',
    kind: 'task',
    order: 3,
    title: '任务 3 · VLAN 隔离排查',
    subtitle: '按“不通”原因定位并修复 VLAN 故障',
    description: '线缆与 IP 都已配好，但 ping 不通。通过诊断报告定位 VLAN 隔离故障并修复。',
  },
  {
    id: 'task4',
    kind: 'task',
    order: 4,
    title: '任务 4 · 跨网段路由',
    subtitle: '默认网关与路由器接口配置',
    description: '跨网段通信需要 PC 配置默认网关、路由器接口配置地址，数据包才可经路由器转发。',
  },
  {
    id: 'task5',
    kind: 'task',
    order: 5,
    title: '任务 5 · 静态路由互联',
    subtitle: '双路由器下的去程与回程路由',
    description: '两台路由器通过 WAN 链路互联，为双方补全静态路由，使两个局域网间可以互相 ping 通。',
  },
  {
    id: 'task6',
    kind: 'task',
    order: 6,
    title: '任务 6 · 综合排障挑战',
    subtitle: '三处故障综合诊断',
    description: '网关、路由、VLAN 同时存在故障。利用诊断报告逐层定位并修复，最终 ping 通。',
  },
  {
    id: 'free',
    kind: 'free',
    order: 7,
    title: '自由实训 · 双区域互联',
    subtitle: '开放式配置与验证',
    description: '双区域双路由器场景，全部连线已接好，地址与路由由你自由配置。可动手验证各类故障原因。',
  },
];

/** 默认打开场景：VLAN 隔离排查（打开即可看到“不通→诊断→修复”的完整演示） */
export const DEFAULT_SCENARIO = 'task3';

/**
 * 创建一个场景的新拓扑（深拷贝，可放心修改）。
 * @param {string} scenarioId
 */
export function createTopology(scenarioId) {
  const builder = BUILDERS[scenarioId];
  if (!builder) throw new Error(`未知场景：${scenarioId}`);
  return builder();
}

export function getScenarioMeta(scenarioId) {
  return SCENARIOS.find((s) => s.id === scenarioId) || SCENARIOS[0];
}
