/**
 * 教学终端命令（类 Cisco IOS，简化）。
 * 纯函数：不修改拓扑；返回要显示的行，以及可选的 ping 结果（供 UI 触发动画/统计）。
 */

import { ping } from './engine.js';
import { parseIp, parseMask, sameSubnet, formatIp } from './ip.js';
import { getDevice, getLinkAt, otherEnd, hasCable, portLabel } from './topology.js';

const l = (text, cls = 'out') => ({ text, cls });

function peerText(topo, dev, portId) {
  const link = getLinkAt(topo, dev.id, portId);
  if (!link) return '未连接';
  const peer = otherEnd(link, dev.id, portId);
  const pd = getDevice(topo, peer.deviceId);
  return pd ? `${pd.name} ${portLabel(pd, peer.portId)}` : '未连接';
}

function ipconfigLines(topo, dev) {
  const maskInfo = parseMask(dev.mask);
  const prefix = maskInfo ? `/${maskInfo.prefix}` : '';
  return [
    l('以太网适配器 eth0：'),
    l(`   链路状态  : ${hasCable(topo, dev.id, 'eth0') ? `已连接 ${peerText(topo, dev, 'eth0')}` : '未连接'}`),
    l(`   IPv4 地址 : ${dev.ip || '（未配置）'}`),
    l(`   子网掩码  : ${dev.mask || '（未配置）'}${prefix}`),
    l(`   默认网关  : ${dev.gateway || '（未配置）'}`),
  ];
}

function showVlanBrief(topo, dev) {
  if (dev.type !== 'switch') {
    return [l(`设备 ${dev.name} 不是交换机，没有 VLAN 表。`, 'err')];
  }
  const groups = new Map();
  for (const p of dev.ports) {
    const key = Number(p.vlan);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(portLabel(dev, p.id));
  }
  const lines = [
    l(`VLAN  Name          Status    Ports`),
    l(`----  ------------  --------  --------------------`),
  ];
  for (const vlan of [...groups.keys()].sort((a, b) => a - b)) {
    lines.push(l(`${String(vlan).padEnd(4)}  ${(vlan === 1 ? 'default' : `VLAN${String(vlan).padStart(4, '0')}`).padEnd(12)}  active    ${groups.get(vlan).join(', ')}`));
  }
  lines.push(l('说明：同一 VLAN 内的端口属于同一个广播域；跨 VLAN 通信需要三层设备（路由器）转发。', 'dim'));
  return lines;
}

function showInterfacesStatus(topo, dev) {
  if (dev.type === 'pc') {
    return [
      l('接口    状态'),
      l(`eth0    ${hasCable(topo, dev.id, 'eth0') ? `已连接 → ${peerText(topo, dev, 'eth0')}` : '未连接'}`),
    ];
  }
  if (dev.type === 'switch') {
    const lines = [l('端口      VLAN   链路状态'), l('-------   ----   ----------------------')];
    for (const p of dev.ports) {
      lines.push(l(`${portLabel(dev, p.id).padEnd(9)} ${String(p.vlan).padEnd(6)} ${hasCable(topo, dev.id, p.id) ? `已连接 → ${peerText(topo, dev, p.id)}` : '未连接'}`));
    }
    return lines;
  }
  const lines = [l('接口      IP 地址          掩码             链路状态'), l('-------   ---------------  ---------------  ----------------------')];
  for (const p of dev.ports) {
    lines.push(l(`${portLabel(dev, p.id).padEnd(9)} ${(p.ip || '（未配置）').padEnd(15)}  ${(p.mask || '（未配置）').padEnd(15)}  ${hasCable(topo, dev.id, p.id) ? `已连接 → ${peerText(topo, dev, p.id)}` : '未连接'}`));
  }
  return lines;
}

function showIpInterfaceBrief(dev) {
  if (dev.type !== 'router') return [l(`设备 ${dev.name} 不是路由器；PC 请使用 ipconfig 查看地址。`, 'err')];
  const lines = [l('接口                 IP 地址          掩码              状态'), l('------------------   ---------------  ---------------  ----------')];
  for (const p of dev.ports) {
    const ok = parseIp(p.ip) !== null && parseMask(p.mask);
    lines.push(l(`${portLabel(dev, p.id).padEnd(20)} ${(p.ip || 'unassigned').padEnd(15)}  ${(p.mask || 'unassigned').padEnd(15)}  ${ok ? 'up' : 'down'}`));
  }
  return lines;
}

function showIpRoute(topo, dev) {
  if (dev.type !== 'router') return [l(`设备 ${dev.name} 不是路由器，没有路由表。`, 'err')];
  const lines = [l(`${dev.name} 的路由表：`), l('类型   目标网段            出接口 / 下一跳'), l('----   ------------------  -----------------------------')];
  let count = 0;
  // 直连路由
  for (const p of dev.ports) {
    const ipU = parseIp(p.ip);
    const m = parseMask(p.mask);
    if (ipU === null || !m) continue;
    const net = formatIp((ipU & m.mask) >>> 0);
    lines.push(l(`C      ${`${net}/${m.prefix}`.padEnd(20)}  ${portLabel(dev, p.id)}（直连）`, 'ok'));
    count++;
  }
  // 静态路由
  for (const r of dev.routes || []) {
    const netU = parseIp(r.network);
    const m = parseMask(r.mask);
    const nhU = parseIp(r.nextHop);
    if (netU === null || !m || nhU === null) {
      lines.push(l(`S      ${`${r.network || '?'}/${r.mask || '?'}`.padEnd(20)}  ${r.nextHop || '?'}（格式错误，未生效）`, 'warn'));
      count++;
      continue;
    }
    let out = null;
    for (const p of dev.ports) {
      const ipU = parseIp(p.ip);
      const pm = parseMask(p.mask);
      if (ipU === null || !pm || !p.mask) continue;
      if (sameSubnet(ipU, nhU, pm.mask)) {
        out = portLabel(dev, p.id);
        break;
      }
    }
    if (out) {
      lines.push(l(`S      ${`${formatIp(netU)}/${m.prefix}`.padEnd(20)}  via ${formatIp(nhU)}（${out}）`, 'ok'));
    } else {
      lines.push(l(`S      ${`${formatIp(netU)}/${m.prefix}`.padEnd(20)}  via ${formatIp(nhU)}（下一跳不可达！）`, 'warn'));
    }
    count++;
  }
  if (count === 0) lines.push(l('（路由表为空：路由器所有接口都未配置 IP，也没有静态路由）', 'dim'));
  lines.push(l('提示：C = 直连路由，S = 静态路由；路由器按最长前缀匹配选择路由。', 'dim'));
  return lines;
}

function helpLines(dev) {
  const base = ['help', 'clear', 'show interfaces(status)'];
  if (dev.type === 'pc') base.unshift('ipconfig', 'ping <IP>');
  if (dev.type === 'switch') base.unshift('show vlan brief');
  if (dev.type === 'router') base.unshift('show ip interface brief', 'show ip route');
  const lines = [l(`当前设备 ${dev.name} 支持的命令：`)];
  for (const c of base) lines.push(l(`  ${c}`, 'ok'));
  if (dev.type !== 'pc') lines.push(l('（简化模型中只有 PC 可以发起 ping；路由器/交换机请在界面中查看配置）', 'dim'));
  return lines;
}

/**
 * 执行一条终端命令。
 * @param {object} topo
 * @param {string} deviceId
 * @param {string} raw
 * @returns {{clear?:boolean, lines:Array<{text:string,cls:string}>, pingResult?:object}}
 */
export function runCommand(topo, deviceId, raw) {
  const input = String(raw || '').trim();
  const dev = getDevice(topo, deviceId);
  if (!dev) return { lines: [l('设备不存在', 'err')] };
  if (!input) return { lines: [] };
  const parts = input.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const rest = parts.slice(1);
  const restStr = rest.join(' ').toLowerCase();

  if (cmd === 'clear' || cmd === 'cls') return { clear: true, lines: [] };
  if (cmd === 'help' || cmd === '?') return { lines: helpLines(dev) };

  if (cmd === 'ipconfig') {
    if (dev.type !== 'pc') return { lines: [l('ipconfig 仅适用于 PC。', 'err')] };
    return { lines: ipconfigLines(topo, dev) };
  }

  if (cmd === 'ping') {
    if (dev.type !== 'pc') {
      return { lines: [l(`${dev.name} 是${dev.type === 'router' ? '路由器' : '交换机'}，简化模型中只有 PC 可以发起 ping。`, 'err')] };
    }
    const target = rest[0];
    if (!target) return { lines: [l('用法：ping <目标IP>    例如：ping 192.168.1.20', 'err')] };
    const res = ping(topo, { fromDeviceId: dev.id, targetIp: target });
    const lines = [l(`正在 Ping ${target} 具有 32 字节的数据：`)];
    if (res.ok) {
      for (let i = 0; i < 4; i++) {
        const t = res.self ? '<1' : res.latencyMs.toFixed(1);
        lines.push(l(`来自 ${target} 的回复：字节=32 时间=${t}ms TTL=${res.ttl || 64}`, 'ok'));
      }
      lines.push(l(''));
      lines.push(l(`${target} 的 Ping 统计信息：`));
      lines.push(l('    数据包：已发送 = 4，已接收 = 4，丢失 = 0 (0% 丢失)'));
      lines.push(l(`结果：连通 ✓  ${res.reason}`, 'ok'));
    } else {
      for (let i = 0; i < 4; i++) lines.push(l('请求超时。', 'err'));
      lines.push(l(''));
      lines.push(l(`${target} 的 Ping 统计信息：`));
      lines.push(l('    数据包：已发送 = 4，已接收 = 0，丢失 = 4 (100% 丢失)'));
      lines.push(l(`结果：不通 ✗`, 'err'));
      lines.push(l(`原因：${res.reason}`, 'err'));
      if (res.hint) lines.push(l(`建议：${res.hint}`, 'warn'));
      lines.push(l(`分类：${res.category} · ${res.label}`, 'dim'));
    }
    return { lines, pingResult: res };
  }

  if (cmd === 'show' || cmd === 'sh') {
    if (restStr === 'vlan brief' || restStr === 'vlan' || restStr === 'vlan br') return { lines: showVlanBrief(topo, dev) };
    if (restStr === 'interfaces status' || restStr === 'interfaces' || restStr === 'int status' || restStr === 'int st' || restStr === 'interface status') {
      return { lines: showInterfacesStatus(topo, dev) };
    }
    if (restStr === 'ip interface brief' || restStr === 'ip int brief' || restStr === 'ip int br' || restStr === 'ip interface') {
      return { lines: showIpInterfaceBrief(dev) };
    }
    if (restStr === 'ip route' || restStr === 'ip ro') return { lines: showIpRoute(topo, dev) };
    if (restStr === 'version' || restStr === 'ver') {
      return { lines: [l(`${dev.name} · ${dev.model} · 虚拟仿真设备（教学简化模型）`)] };
    }
    return { lines: [l(`无法识别的 show 命令：show ${rest.join(' ')}。输入 help 查看支持的命令。`, 'err')] };
  }

  return { lines: [l(`无法识别的命令：${input}。输入 help 查看支持的命令。`, 'err')] };
}
