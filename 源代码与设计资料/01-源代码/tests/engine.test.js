import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ping,
  classifyFailure,
  findL2Path,
  findL3Path,
  lookupRoute,
  findIpOwners,
} from '../src/core/engine.js';
import {
  makePc,
  makeSwitch,
  makeRouter,
  makeLink,
  getDevice,
  getPort,
} from '../src/core/topology.js';
import { createTopology } from '../src/core/scenarios.js';
import { TASKS, evaluateTask } from '../src/core/lessons.js';

const pos = { x: 0, z: 0 };

function topo(devices, links) {
  return {
    devices,
    links: links.map(([aDev, aPort, bDev, bPort], i) => makeLink(`l${i + 1}`, aDev, aPort, bDev, bPort)),
  };
}

function pc(id, ip = '', mask = '', gateway = '') {
  return makePc({ id, name: id.toUpperCase(), pos, ip, mask, gateway });
}
function sw(id, vlans = {}) {
  return makeSwitch({ id, name: id.toUpperCase(), pos, vlans });
}
function rt(id, interfaces = {}, routes = []) {
  return makeRouter({ id, name: id.toUpperCase(), pos, interfaces, routes });
}

/* ---------- 文档测试用例 T1–T7 ---------- */

test('T1 两台 PC 直连、同网段 → 通', () => {
  const t = topo(
    [pc('pc0', '192.168.1.10', '255.255.255.0'), pc('pc1', '192.168.1.20', '255.255.255.0')],
    [['pc0', 'eth0', 'pc1', 'eth0']],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.20' });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.code, 'OK');
  assert.equal(r.latencyMs < 1, true);
  assert.deepEqual(r.forward.waypoints.map((w) => w.deviceId), ['pc0', 'pc1']);
  assert.equal(r.steps.every((s) => typeof s.ok === 'boolean'), true);
});

test('T2 经交换机、同 VLAN → 通，路径包含交换机', () => {
  const t = topo(
    [pc('pc0', '192.168.1.10', '255.255.255.0'), sw('sw1'), pc('pc1', '192.168.1.20', '255.255.255.0')],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['pc1', 'eth0', 'sw1', 'fa0/2'],
    ],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.20' });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(r.forward.waypoints.map((w) => w.deviceId), ['pc0', 'sw1', 'sw1', 'pc1']);
});

test('T3 经交换机、不同 VLAN → 不通：VLAN 隔离；修复后通', () => {
  const t = topo(
    [pc('pc0', '192.168.1.10', '255.255.255.0'), sw('sw1', { 'fa0/1': 10, 'fa0/2': 20 }), pc('pc1', '192.168.1.20', '255.255.255.0')],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['pc1', 'eth0', 'sw1', 'fa0/2'],
    ],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.20' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'VLAN_MISMATCH');
  assert.equal(r.category, 'VLAN 隔离');
  assert.match(r.reason, /VLAN 不一致/);
  assert.match(r.reason, /SW1/);
  assert.match(r.hint, /VLAN/);
  assert.equal(r.steps[r.steps.length - 1].ok, false);

  // 修复：把 Fa0/2 改回 VLAN 10
  getPort(getDevice(t, 'sw1'), 'fa0/2').vlan = 10;
  const r2 = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.20' });
  assert.equal(r2.ok, true, r2.reason);
});

test('T3b 跨交换机级联链路两端 VLAN 不一致 → VLAN 隔离', () => {
  const t = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0'),
      sw('sw1', { 'fa0/1': 10, 'fa0/2': 10 }),
      sw('sw2', { 'fa0/1': 20, 'fa0/2': 20 }),
      pc('pc1', '192.168.1.20', '255.255.255.0'),
    ],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['sw1', 'fa0/2', 'sw2', 'fa0/1'],
      ['pc1', 'eth0', 'sw2', 'fa0/2'],
    ],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.20' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'VLAN_MISMATCH');
});

test('T4 跨网段但源 PC 未配网关 → 不通：未配置网关', () => {
  const t = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0'),
      sw('sw1'),
      rt('r1', { 'g0/0': { ip: '192.168.1.1', mask: '255.255.255.0' }, 'g0/1': { ip: '192.168.2.1', mask: '255.255.255.0' } }),
      sw('sw2'),
      pc('pc1', '192.168.2.10', '255.255.255.0', '192.168.2.1'),
    ],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['sw1', 'fa0/2', 'r1', 'g0/0'],
      ['pc1', 'eth0', 'sw2', 'fa0/1'],
      ['sw2', 'fa0/2', 'r1', 'g0/1'],
    ],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.2.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'NO_GATEWAY');
  assert.equal(r.category, '网关');
  assert.match(r.hint, /默认网关/);
});

test('T5 跨网段、网关与路由正确 → 通，路径经路由器', () => {
  const t = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0', '192.168.1.1'),
      sw('sw1'),
      rt('r1', { 'g0/0': { ip: '192.168.1.1', mask: '255.255.255.0' }, 'g0/1': { ip: '192.168.2.1', mask: '255.255.255.0' } }),
      sw('sw2'),
      pc('pc1', '192.168.2.10', '255.255.255.0', '192.168.2.1'),
    ],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['sw1', 'fa0/2', 'r1', 'g0/0'],
      ['pc1', 'eth0', 'sw2', 'fa0/1'],
      ['sw2', 'fa0/2', 'r1', 'g0/1'],
    ],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.2.10' });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual([...new Set(r.forward.waypoints.map((w) => w.deviceId))], ['pc0', 'sw1', 'r1', 'sw2', 'pc1']);
  assert.equal(r.forward.routers.includes('r1'), true);
  assert.equal(r.latencyMs >= 1, true);
  // 路由器接口配置正确时，ping 网关也应通
  const gw = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.1' });
  assert.equal(gw.ok, true, gw.reason);
});

test('T6 掩码写错（/16 误判同网段）：能给出明确原因', () => {
  // 两台 PC 直连，PC0 掩码 /16，PC1 掩码 /24
  const direct = topo(
    [pc('pc0', '192.168.1.10', '255.255.0.0'), pc('pc1', '192.168.2.10', '255.255.255.0')],
    [['pc0', 'eth0', 'pc1', 'eth0']],
  );
  const r = ping(direct, { fromDeviceId: 'pc0', targetIp: '192.168.2.10' });
  // PC0 认为同网段并二层送达；PC1 用 /24 判断不同网段且没有网关 → 回程不通，提示检查掩码
  assert.equal(r.ok, false);
  assert.equal(r.code, 'RETURN_NO_GATEWAY');
  assert.match(r.hint, /掩码/);

  // 两侧掩码一致为 /16 时，同网段判定成立，直连可以通
  getDevice(direct, 'pc1').mask = '255.255.0.0';
  const r2 = ping(direct, { fromDeviceId: 'pc0', targetIp: '192.168.2.10' });
  assert.equal(r2.ok, true, r2.reason);
});

test('T6b 掩码误判同网段但二层不通 → 提示检查掩码', () => {
  const t = topo(
    [pc('pc0', '192.168.1.10', '255.255.0.0'), pc('pc1', '192.168.2.10', '255.255.255.0')],
    [],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.2.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'NO_CABLE_SRC');
  assert.match(r.hint, /掩码/);
});

test('T7 物理链路未插 → 不通：链路未连接', () => {
  const t = topo([pc('pc0', '192.168.1.10', '255.255.255.0'), pc('pc1', '192.168.1.20', '255.255.255.0')], []);
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.20' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'NO_CABLE_SRC');
  assert.equal(r.category, '物理连接');
});

/* ---------- 额外：网关、路由、回程、冲突、自 ping ---------- */

test('非 PC 发起 ping → SOURCE_NOT_PC', () => {
  const t = topo([rt('r1', { 'g0/0': { ip: '192.168.1.1', mask: '255.255.255.0' } }), pc('pc0', '192.168.1.10', '255.255.255.0')], []);
  const r = ping(t, { fromDeviceId: 'r1', targetIp: '192.168.1.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'SOURCE_NOT_PC');
});

test('源 PC 未配置 IP → SOURCE_NO_IP', () => {
  const t = topo([pc('pc0'), pc('pc1', '192.168.1.20', '255.255.255.0')], []);
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.20' });
  assert.equal(r.code, 'SOURCE_NO_IP');
});

test('目标 IP 无设备 → TARGET_NOT_FOUND', () => {
  const t = topo([pc('pc0', '192.168.1.10', '255.255.255.0'), pc('pc1', '192.168.1.20', '255.255.255.0')], [['pc0', 'eth0', 'pc1', 'eth0']]);
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.99' });
  assert.equal(r.code, 'TARGET_NOT_FOUND');
});

test('IP 冲突 → SOURCE_IP_CONFLICT / TARGET_IP_CONFLICT', () => {
  const t = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0'),
      pc('pc1', '192.168.1.10', '255.255.255.0'),
      pc('pc2', '192.168.1.20', '255.255.255.0'),
    ],
    [['pc0', 'eth0', 'pc2', 'eth0']],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.20' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'SOURCE_IP_CONFLICT');
  const t2 = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0'),
      pc('pc1', '192.168.1.20', '255.255.255.0'),
      pc('pc2', '192.168.1.20', '255.255.255.0'),
    ],
    [['pc0', 'eth0', 'pc1', 'eth0']],
  );
  const r2 = ping(t2, { fromDeviceId: 'pc0', targetIp: '192.168.1.20' });
  assert.equal(r2.code, 'TARGET_IP_CONFLICT');
});

test('目标格式错误 / 特殊地址 → TARGET_INVALID', () => {
  const t = topo([pc('pc0', '192.168.1.10', '255.255.255.0')], []);
  assert.equal(ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1' }).code, 'TARGET_INVALID');
  assert.equal(ping(t, { fromDeviceId: 'pc0', targetIp: '224.0.0.1' }).code, 'TARGET_INVALID');
});

test('ping 本机 → 通', () => {
  const t = topo([pc('pc0', '192.168.1.10', '255.255.255.0')], []);
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.10' });
  assert.equal(r.ok, true);
  assert.equal(r.self, true);
});

test('网关不在本机网段 → GATEWAY_OFF_SUBNET', () => {
  const t = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0', '192.168.2.1'),
      pc('pc1', '192.168.2.10', '255.255.255.0', '192.168.2.1'),
    ],
    [['pc0', 'eth0', 'pc1', 'eth0']],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.2.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'GATEWAY_OFF_SUBNET');
});

test('网关地址没有对应设备 → GATEWAY_NOT_FOUND', () => {
  const t = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0', '192.168.1.254'),
      pc('pc1', '192.168.1.20', '255.255.255.0'),
      pc('pc2', '10.0.0.10', '255.255.255.0', '10.0.0.1'),
    ],
    [['pc0', 'eth0', 'pc1', 'eth0']],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '10.0.0.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'GATEWAY_NOT_FOUND');
});

test('网关是 PC 地址 → GATEWAY_NOT_ROUTER', () => {
  const t = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0', '192.168.1.20'),
      pc('pc1', '192.168.1.20', '255.255.255.0'),
      pc('pc2', '10.0.0.10', '255.255.255.0', '10.0.0.1'),
    ],
    [['pc0', 'eth0', 'pc1', 'eth0']],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '10.0.0.10' });
  assert.equal(r.code, 'GATEWAY_NOT_ROUTER');
});

test('网关不可达（VLAN 不一致）→ GATEWAY_UNREACHABLE', () => {
  const t = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0', '192.168.1.1'),
      sw('sw1', { 'fa0/1': 10, 'fa0/2': 20 }),
      rt('r1', { 'g0/0': { ip: '192.168.1.1', mask: '255.255.255.0' }, 'g0/1': { ip: '192.168.2.1', mask: '255.255.255.0' } }),
      pc('pc1', '192.168.2.10', '255.255.255.0', '192.168.2.1'),
    ],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['sw1', 'fa0/2', 'r1', 'g0/0'],
    ],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.2.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'GATEWAY_UNREACHABLE');
  assert.match(r.reason, /VLAN 不一致/);
});

test('任务 4 场景：未配路由器接口 → 网关地址无对应设备；按步骤完成后通', () => {
  const t = createTopology('task4');
  let r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.2.10' });
  assert.equal(r.ok, false);

  // 接线
  t.links.push(makeLink('x1', 'pc0', 'eth0', 'sw1', 'fa0/1'));
  t.links.push(makeLink('x2', 'sw1', 'fa0/2', 'r1', 'g0/0'));
  t.links.push(makeLink('x3', 'pc1', 'eth0', 'sw2', 'fa0/1'));
  t.links.push(makeLink('x4', 'sw2', 'fa0/2', 'r1', 'g0/1'));
  const r1 = getDevice(t, 'r1');
  getPort(r1, 'g0/0').ip = '192.168.1.1';
  getPort(r1, 'g0/0').mask = '255.255.255.0';
  getPort(r1, 'g0/1').ip = '192.168.2.1';
  getPort(r1, 'g0/1').mask = '255.255.255.0';

  r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.2.10' });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.forward.routers.includes('r1'), true);
});

test('任务 3 场景：初始 VLAN 隔离，修改后通；任务检测回报进度', () => {
  const t = createTopology('task3');
  const task = TASKS.find((x) => x.id === 'task3');
  const before = evaluateTask(task, t, { history: [], inspected: {} });
  assert.equal(before.completed, false);
  assert.equal(before.steps.find((s) => s.id === 's3').ok, false);

  getPort(getDevice(t, 'sw1'), 'fa0/2').vlan = 10;
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.1.20' });
  assert.equal(r.ok, true);
  const ctx = {
    history: [
      { ok: false, code: 'VLAN_MISMATCH', from: 'pc0', targetIp: '192.168.1.20' },
      { ok: true, code: 'OK', from: 'pc0', targetIp: '192.168.1.20' },
    ],
    inspected: { sw1: true },
  };
  const after = evaluateTask(task, t, ctx);
  assert.equal(after.completed, true);
  assert.equal(after.steps.every((s) => s.ok), true);
  // 仅修好配置但还没真正 ping，不应判为完成（步骤 4 尚未验证）
  const notVerified = evaluateTask(task, t, {
    history: [{ ok: false, code: 'VLAN_MISMATCH', from: 'pc0', targetIp: '192.168.1.20' }],
    inspected: { sw1: true },
  });
  assert.equal(notVerified.completed, false);
});

test('任务 5 场景：只配去程 → 回程不通（RETURN_NO_ROUTE）；配齐回程后通', () => {
  const t = createTopology('task5');
  let r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.3.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'NO_ROUTE');

  getDevice(t, 'r1').routes.push({ network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.2' });
  r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.3.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'RETURN_NO_ROUTE');
  assert.equal(r.phase, 'return');
  assert.equal(r.forward.ok, true);
  assert.equal(classifyFailure(r.code).category, '回程可达性');
  assert.match(r.reason, /回程不通/);

  getDevice(t, 'r2').routes.push({ network: '192.168.1.0', mask: '255.255.255.0', nextHop: '10.0.0.1' });
  r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.3.10' });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual([...new Set(r.forward.waypoints.map((w) => w.deviceId))], ['pc0', 'sw1', 'r1', 'r2', 'sw2', 'pc1']);
  const task = TASKS.find((x) => x.id === 'task5');
  const ev = evaluateTask(task, t, { history: [{ ok: true, from: 'pc0', targetIp: '192.168.3.10' }] });
  assert.equal(ev.completed, true);
});

test('任务 6 场景：三处故障依次暴露并最终可修复', () => {
  const t = createTopology('task6');
  // 1) PC0 网关错误
  let r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.3.10' });
  assert.equal(r.code, 'GATEWAY_NOT_FOUND');
  getDevice(t, 'pc0').gateway = '192.168.1.1';
  // 2) R1 缺静态路由
  r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.3.10' });
  assert.equal(r.code, 'NO_ROUTE');
  assert.match(r.reason, /R1/);
  getDevice(t, 'r1').routes.push({ network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.2' });
  // 3) SW2 VLAN 不一致
  r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.3.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'NEXT_HOP_UNREACHABLE');
  assert.match(r.reason, /R2/);
  assert.match(r.reason, /VLAN 不一致/);
  getPort(getDevice(t, 'sw2'), 'fa0/2').vlan = 1;
  r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.3.10' });
  assert.equal(r.ok, true, r.reason);
  const task = TASKS.find((x) => x.id === 'task6');
  const ev = evaluateTask(task, t, { history: [{ ok: true, from: 'pc0', targetIp: '192.168.3.10' }] });
  assert.equal(ev.completed, true);
});

test('自由实训场景按建议配置后可通，且可 ping 路由器接口 10.0.0.2', () => {
  const t = createTopology('free');
  getDevice(t, 'pc0').ip = '192.168.1.10';
  getDevice(t, 'pc0').mask = '255.255.255.0';
  getDevice(t, 'pc0').gateway = '192.168.1.1';
  getDevice(t, 'pc1').ip = '192.168.3.10';
  getDevice(t, 'pc1').mask = '255.255.255.0';
  getDevice(t, 'pc1').gateway = '192.168.3.1';
  const r1 = getDevice(t, 'r1');
  const r2 = getDevice(t, 'r2');
  Object.assign(getPort(r1, 'g0/0'), { ip: '192.168.1.1', mask: '255.255.255.0' });
  Object.assign(getPort(r1, 'g0/1'), { ip: '10.0.0.1', mask: '255.255.255.252' });
  Object.assign(getPort(r2, 'g0/0'), { ip: '10.0.0.2', mask: '255.255.255.252' });
  Object.assign(getPort(r2, 'g0/1'), { ip: '192.168.3.1', mask: '255.255.255.0' });
  r1.routes.push({ network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.2' });
  r2.routes.push({ network: '192.168.1.0', mask: '255.255.255.0', nextHop: '10.0.0.1' });

  let r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.3.10' });
  assert.equal(r.ok, true, r.reason);
  r = ping(t, { fromDeviceId: 'pc0', targetIp: '10.0.0.2' });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.to, 'r2');
  // 回程经过 R2 → R1
  r = ping(t, { fromDeviceId: 'pc1', targetIp: '192.168.1.10' });
  assert.equal(r.ok, true, r.reason);
});

test('路由器静态路由无效下一跳 → ROUTE_INVALID_NEXT_HOP', () => {
  const t = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0', '192.168.1.1'),
      sw('sw1'),
      rt('r1', { 'g0/0': { ip: '192.168.1.1', mask: '255.255.255.0' }, 'g0/1': { ip: '10.0.0.1', mask: '255.255.255.252' } }, [
        { network: '192.168.3.0', mask: '255.255.255.0', nextHop: '172.16.0.1' },
      ]),
      pc('pc1', '192.168.3.10', '255.255.255.0', '192.168.3.1'),
    ],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['sw1', 'fa0/2', 'r1', 'g0/0'],
    ],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.3.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'ROUTE_INVALID_NEXT_HOP');
});

test('静态路由指向 PC（非目标主机）→ NEXT_HOP_NOT_ROUTER', () => {
  const t = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0', '192.168.1.1'),
      sw('sw1'),
      pc('helper', '192.168.1.50', '255.255.255.0'),
      rt('r1', { 'g0/0': { ip: '192.168.1.1', mask: '255.255.255.0' } }, [
        { network: '192.168.3.0', mask: '255.255.255.0', nextHop: '192.168.1.50' },
      ]),
      pc('pc1', '192.168.3.10', '255.255.255.0', '192.168.3.1'),
    ],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['helper', 'eth0', 'sw1', 'fa0/2'],
      ['sw1', 'fa0/3', 'r1', 'g0/0'],
    ],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.3.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'NEXT_HOP_NOT_ROUTER');
});

test('路由环路 → HOP_LIMIT', () => {
  // R1 与 R2 都配置了去 192.168.3.0/24 的静态路由互指，且 R2 没有 192.168.3.0/24 的直连接口
  const t = topo(
    [
      pc('pc0', '192.168.1.10', '255.255.255.0', '192.168.1.1'),
      sw('sw1'),
      rt(
        'r1',
        { 'g0/0': { ip: '192.168.1.1', mask: '255.255.255.0' }, 'g0/1': { ip: '10.0.0.1', mask: '255.255.255.252' } },
        [{ network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.2' }],
      ),
      rt(
        'r2',
        { 'g0/0': { ip: '10.0.0.2', mask: '255.255.255.252' }, 'g0/1': { ip: '192.168.4.1', mask: '255.255.255.0' } },
        [{ network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.1' }],
      ),
      sw('sw2'),
      pc('pc1', '192.168.3.10', '255.255.255.0', '192.168.4.1'),
    ],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['sw1', 'fa0/2', 'r1', 'g0/0'],
      ['r1', 'g0/1', 'r2', 'g0/0'],
      ['pc1', 'eth0', 'sw2', 'fa0/1'],
      ['sw2', 'fa0/2', 'r2', 'g0/1'],
    ],
  );
  const r = ping(t, { fromDeviceId: 'pc0', targetIp: '192.168.3.10' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'HOP_LIMIT');
});

test('L2 直接调用：未连接返回 NO_CABLE_SRC / NO_CABLE_TARGET', () => {
  const t = topo([pc('pc0', '192.168.1.10', '255.255.255.0'), pc('pc1', '192.168.1.20', '255.255.255.0')], [['pc0', 'eth0', 'pc1', 'eth0']]);
  assert.equal(findL2Path(t, { fromDevice: 'pc0', fromPort: 'eth0', toDevice: 'pc1', toPort: 'eth0' }).ok, true);
  assert.equal(findL2Path(t, { fromDevice: 'pc0', fromPort: 'eth0', toDevice: 'pc1', toPort: 'eth9' }).failure.code, 'NO_CABLE_TARGET');
});

test('lookupRoute：最长前缀匹配与默认路由', () => {
  const t = topo(
    [
      rt('r1', { 'g0/0': { ip: '192.168.1.1', mask: '255.255.255.0' } }, [
        { network: '192.168.0.0', mask: '255.255.0.0', nextHop: '192.168.1.2' },
        { network: '192.168.3.0', mask: '255.255.255.0', nextHop: '192.168.1.9' },
        { network: '0.0.0.0', mask: '0.0.0.0', nextHop: '192.168.1.254' },
      ]),
    ],
    [],
  );
  const r1 = getDevice(t, 'r1');
  const { route } = lookupRoute(t, r1, 3232236298 /* 192.168.3.10 */);
  assert.equal(route.prefix, 24);
  assert.equal(route.network, '192.168.3.0');
  const { route: def } = lookupRoute(t, r1, 0x0a000001 /* 10.0.0.1 */);
  assert.equal(def.prefix, 0);
  // 直连网段命中
  const { route: conn } = lookupRoute(t, r1, 3232235786 /* 192.168.1.10 */);
  assert.equal(conn.type, 'connected');
});

test('findIpOwners：PC 与路由器接口', () => {
  const t = topo([pc('pc0', '192.168.1.10', '255.255.255.0'), rt('r1', { 'g0/0': { ip: '192.168.1.1', mask: '255.255.255.0' } })], []);
  assert.equal(findIpOwners(t, '192.168.1.10').length, 1);
  const o = findIpOwners(t, '192.168.1.1')[0];
  assert.equal(o.kind, 'router');
  assert.equal(o.portId, 'g0/0');
});

test('findL3Path：从 PC 到路由器接口', () => {
  const t = topo(
    [pc('pc0', '192.168.1.10', '255.255.255.0', '192.168.1.1'), sw('sw1'), rt('r1', { 'g0/0': { ip: '192.168.1.1', mask: '255.255.255.0' } })],
    [
      ['pc0', 'eth0', 'sw1', 'fa0/1'],
      ['sw1', 'fa0/2', 'r1', 'g0/0'],
    ],
  );
  const r = findL3Path(t, 'pc0', '192.168.1.1');
  assert.equal(r.ok, true);
  assert.deepEqual([...new Set(r.waypoints.map((w) => w.deviceId))], ['pc0', 'sw1', 'r1']);
});
