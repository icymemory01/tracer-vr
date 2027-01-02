import test from 'node:test';
import assert from 'node:assert/strict';
import { runCommand } from '../src/core/commands.js';
import { createTopology, SCENARIOS } from '../src/core/scenarios.js';
import { getDevice, getPort, makeLink } from '../src/core/topology.js';
import { validatePcFields, validateInterface, isValidTopology } from '../src/app.js';

function textOf(result) {
  return result.lines.map((l) => l.text).join('\n');
}

test('终端：PC ipconfig 显示地址、掩码、网关与链路', () => {
  const topo = createTopology('free');
  const dev = getDevice(topo, 'pc0');
  topo.links = topo.links.filter(() => false);
  topo.links.push(makeLink('l1', 'pc0', 'eth0', 'sw1', 'fa0/1'));
  dev.ip = '192.168.1.10';
  dev.mask = '255.255.255.0';
  dev.gateway = '192.168.1.1';
  const out = runCommand(topo, 'pc0', 'ipconfig');
  const txt = textOf(out);
  assert.match(txt, /192\.168\.1\.10/);
  assert.match(txt, /255\.255\.255\.0/);
  assert.match(txt, /192\.168\.1\.1/);
  assert.match(txt, /SW1 Fa0\/1/);
});

test('终端：PC ping 失败时输出原因与建议，并返回 pingResult', () => {
  const topo = createTopology('task3');
  const out = runCommand(topo, 'pc0', 'ping 192.168.1.20');
  assert.ok(out.pingResult);
  assert.equal(out.pingResult.ok, false);
  assert.equal(out.pingResult.code, 'VLAN_MISMATCH');
  const txt = textOf(out);
  assert.match(txt, /请求超时/);
  assert.match(txt, /结果：不通/);
  assert.match(txt, /原因：/);
  assert.match(txt, /建议：/);
  assert.match(txt, /VLAN/);
});

test('终端：PC ping 成功后输出回复与统计', () => {
  const topo = createTopology('task3');
  getPort(getDevice(topo, 'sw1'), 'fa0/2').vlan = 10;
  const out = runCommand(topo, 'pc0', 'ping 192.168.1.20');
  assert.equal(out.pingResult.ok, true);
  const txt = textOf(out);
  assert.match(txt, /正在 Ping 192\.168\.1\.20/);
  assert.match(txt, /来自 192\.168\.1\.20 的回复/);
  assert.match(txt, /已发送 = 4，已接收 = 4/);
  assert.match(txt, /结果：连通/);
});

test('终端：交换机 show vlan brief', () => {
  const topo = createTopology('task3');
  const out = runCommand(topo, 'sw1', 'show vlan brief');
  const txt = textOf(out);
  assert.match(txt, /VLAN/);
  assert.match(txt, /10/);
  assert.match(txt, /20/);
  assert.match(txt, /Fa0\/1/);
  assert.match(txt, /Fa0\/2/);
});

test('终端：路由器 show ip route 显示直连与静态路由', () => {
  const topo = createTopology('task5');
  const r1 = getDevice(topo, 'r1');
  r1.routes.push({ network: '192.168.3.0', mask: '255.255.255.0', nextHop: '10.0.0.2' });
  const out = runCommand(topo, 'r1', 'show ip route');
  const txt = textOf(out);
  assert.match(txt, /192\.168\.1\.0\/24/);
  assert.match(txt, /10\.0\.0\.0\/30/);
  assert.match(txt, /192\.168\.3\.0\/24/);
  assert.match(txt, /10\.0\.0\.2/);
});

test('终端：路由器不能主动 ping（教学简化规则）', () => {
  const topo = createTopology('task5');
  const out = runCommand(topo, 'r1', 'ping 192.168.3.10');
  assert.equal(out.pingResult, undefined);
  const txt = textOf(out);
  assert.match(txt, /只有 PC 可以发起 ping/);
});

test('终端：help / clear / 不存在的命令', () => {
  const topo = createTopology('task3');
  assert.match(textOf(runCommand(topo, 'pc0', 'help')), /ping/);
  assert.equal(runCommand(topo, 'pc0', 'clear').clear, true);
  assert.match(textOf(runCommand(topo, 'pc0', 'foobar')), /无法识别的命令/);
  assert.match(textOf(runCommand(topo, 'pc0', 'show vlan brief')), /不是交换机/);
});

test('校验：PC 字段（IP/掩码/网关）', () => {
  assert.equal(validatePcFields('', '', ''), null);
  assert.equal(validatePcFields('192.168.1.10', '255.255.255.0', ''), null);
  assert.equal(validatePcFields('192.168.2.10', '255.255.255.0', '192.168.2.1'), null);
  // 网络地址 / 广播地址不可分配给主机
  assert.match(validatePcFields('192.168.1.0', '255.255.255.0', ''), /网络地址/);
  assert.match(validatePcFields('192.168.1.255', '255.255.255.0', ''), /广播地址/);
  // 掩码不连续
  assert.match(validatePcFields('192.168.1.10', '255.255.0.255', ''), /子网掩码无效/);
  // 缺掩码 / 非法 IP / 非法网关
  assert.match(validatePcFields('192.168.1.10', '', ''), /子网掩码/);
  assert.match(validatePcFields('192.168.1.300', '255.255.255.0', ''), /IP 地址格式不正确/);
  assert.match(validatePcFields('192.168.1.10', '255.255.255.0', 'gateway'), /默认网关格式不正确/);
  // 特殊地址
  assert.match(validatePcFields('127.0.0.1', '255.0.0.0', ''), /环回/);
  // /30 正常主机地址
  assert.equal(validatePcFields('10.0.0.1', '255.255.255.252', ''), null);
  // 非法的 /30 网络地址
  assert.match(validatePcFields('10.0.0.0', '255.255.255.252', ''), /网络地址/);
});

test('校验：路由器接口', () => {
  assert.equal(validateInterface('G0/0', '192.168.1.1', '255.255.255.0'), null);
  assert.equal(validateInterface('G0/1', '10.0.0.1', '255.255.255.252'), null);
  assert.match(validateInterface('G0/1', '10.0.0.0', '255.255.255.252'), /网络地址/);
  assert.match(validateInterface('G0/1', '10.0.0.3', '255.255.255.252'), /广播地址/);
  assert.match(validateInterface('G0/0', '1.2.3.4', '255.255.255.1'), /子网掩码无效/);
});

test('场景拓扑结构合法：所有预设都能通过 isValidTopology', () => {
  for (const s of SCENARIOS) {
    const topo = createTopology(s.id);
    assert.equal(isValidTopology(topo), true, `场景 ${s.id} 拓扑无效`);
  }
});

test('isValidTopology：拒绝重复端口占用与非法 VLAN', () => {
  const topo = createTopology('task3');
  assert.equal(isValidTopology(topo), true);
  // 同一端口被两条线占用
  topo.links.push(makeLink('bad', 'pc0', 'eth0', 'sw1', 'fa0/3'));
  assert.equal(isValidTopology(topo), false);
  // 非法 VLAN
  const topo2 = createTopology('task3');
  getPort(getDevice(topo2, 'sw1'), 'fa0/1').vlan = 5000;
  assert.equal(isValidTopology(topo2), false);
});
