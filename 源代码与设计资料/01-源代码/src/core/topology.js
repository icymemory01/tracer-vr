/**
 * 拓扑数据模型（纯数据，可序列化）。
 *
 * 与设计文档的对应关系：
 *  - Device 对应 devices[] 中的对象；Port（端口）对应 device.ports[] 中的对象；
 *  - 端口之间的远端引用（Port.remote）由 links[] 表示：每条 link 连接两个端口；
 *  - PC 的 ip / mask / gateway 存在设备自身；交换机端口带 access VLAN；
 *  - 路由器端口带 ip / mask，路由器另有静态路由表 routes[]。
 */

export const PC_PORT = 'eth0';

export const SWITCH_PORTS = Array.from({ length: 8 }, (_, i) => ({
  id: `fa0/${i + 1}`,
  name: `FastEthernet0/${i + 1}`,
  label: `Fa0/${i + 1}`,
}));

export const ROUTER_PORTS = [0, 1, 2].map((i) => ({
  id: `g0/${i}`,
  name: `GigabitEthernet0/${i}`,
  label: `G0/${i}`,
}));

export const MAX_VLAN = 4094;

/** 统一的端口“显示名” */
export function portLabel(dev, portId) {
  const p = dev?.ports?.find((x) => x.id === portId);
  return p?.label || portId;
}

/**
 * @param {object} opts
 * @param {string} opts.id
 * @param {string} opts.name
 * @param {{x:number,z:number,rotY?:number}} opts.pos
 * @param {string} [opts.ip]
 * @param {string} [opts.mask]
 * @param {string} [opts.gateway]
 */
export function makePc({ id, name, pos, ip = '', mask = '', gateway = '' }) {
  return {
    id,
    name,
    type: 'pc',
    model: '实训工作站',
    pos: { x: pos.x, z: pos.z, rotY: pos.rotY || 0 },
    ip,
    mask,
    gateway,
    ports: [{ id: PC_PORT, name: 'eth0', label: 'eth0' }],
  };
}

/**
 * @param {object} opts
 * @param {string} opts.id
 * @param {string} opts.name
 * @param {{x:number,z:number,rotY?:number}} opts.pos
 * @param {Record<string,number>} [opts.vlans] 端口 id -> VLAN
 */
export function makeSwitch({ id, name, pos, vlans = {} }) {
  return {
    id,
    name,
    type: 'switch',
    model: '8 口二层交换机',
    pos: { x: pos.x, z: pos.z, rotY: pos.rotY || 0 },
    ports: SWITCH_PORTS.map((p) => ({ ...p, vlan: vlans[p.id] ?? 1 })),
  };
}

/**
 * @param {object} opts
 * @param {string} opts.id
 * @param {string} opts.name
 * @param {{x:number,z:number,rotY?:number}} opts.pos
 * @param {Record<string,{ip:string,mask:string}>} [opts.interfaces]
 * @param {Array<{network:string,mask:string,nextHop:string}>} [opts.routes]
 */
export function makeRouter({ id, name, pos, interfaces = {}, routes = [] }) {
  return {
    id,
    name,
    type: 'router',
    model: 'ISR 4331 路由器',
    pos: { x: pos.x, z: pos.z, rotY: pos.rotY || 0 },
    ports: ROUTER_PORTS.map((p) => ({
      ...p,
      ip: interfaces[p.id]?.ip ?? '',
      mask: interfaces[p.id]?.mask ?? '',
    })),
    routes: routes.map((r) => ({ ...r })),
  };
}

/**
 * @param {string} id
 * @param {string} aDevice
 * @param {string} aPort
 * @param {string} bDevice
 * @param {string} bPort
 * @param {string} [color] 线缆颜色（仅用于 3D 显示）
 */
export function makeLink(id, aDevice, aPort, bDevice, bPort, color) {
  return { id, a: { deviceId: aDevice, portId: aPort }, b: { deviceId: bDevice, portId: bPort }, color };
}

export function getDevice(topo, deviceId) {
  return topo.devices.find((d) => d.id === deviceId) || null;
}

export function getPort(dev, portId) {
  return dev?.ports?.find((p) => p.id === portId) || null;
}

/** 查找某端口上的链路 */
export function getLinkAt(topo, deviceId, portId) {
  return (
    topo.links.find(
      (l) =>
        (l.a.deviceId === deviceId && l.a.portId === portId) ||
        (l.b.deviceId === deviceId && l.b.portId === portId),
    ) || null
  );
}

export function getLinkById(topo, linkId) {
  return topo.links.find((l) => l.id === linkId) || null;
}

/** 链路另一端 */
export function otherEnd(link, deviceId, portId) {
  if (link.a.deviceId === deviceId && link.a.portId === portId) return link.b;
  return link.a;
}

export function hasCable(topo, deviceId, portId) {
  return getLinkAt(topo, deviceId, portId) !== null;
}

export function linksOfDevice(topo, deviceId) {
  return topo.links.filter((l) => l.a.deviceId === deviceId || l.b.deviceId === deviceId);
}

export function connectedCount(topo, deviceId) {
  return linksOfDevice(topo, deviceId).length;
}

/**
 * 深拷贝拓扑（纯数据，不含函数）。
 * @template T
 * @param {T} obj
 * @returns {T}
 */
export function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * 拓扑的规模信息（UI 展示用）
 */
export function topologyStats(topo) {
  const count = { pc: 0, switch: 0, router: 0 };
  for (const d of topo.devices) count[d.type] = (count[d.type] || 0) + 1;
  return { devices: topo.devices.length, links: topo.links.length, ...count };
}

/**
 * 把端口路径（[{deviceId, portId}]）压缩为设备名序列，用于展示“经过路径”。
 * 相邻同设备端口只保留一次。
 * @param {object} topo
 * @param {Array<{deviceId:string,portId:string}>} waypoints
 * @returns {string[]}
 */
export function pathDeviceNames(topo, waypoints) {
  const names = [];
  for (const wp of waypoints || []) {
    const dev = getDevice(topo, wp.deviceId);
    if (!dev) continue;
    if (names[names.length - 1] !== dev.name) names.push(dev.name);
  }
  return names;
}

export function typeName(type) {
  return type === 'pc' ? 'PC' : type === 'switch' ? '交换机' : type === 'router' ? '路由器' : type;
}

/** 给新链路挑选一个颜色（按现有链路数量循环） */
export const CABLE_COLORS = ['#2f7de1', '#f2b544', '#e0524d', '#3cae7a', '#8b6fe8', '#e57f3a', '#cfd6df', '#19a7c9'];
