/**
 * IPv4 地址与掩码工具（教学用，纯函数、无依赖）。
 * 说明：内部把 IPv4 表示为 32 位无符号整数，便于做按位与 / 网段判断。
 */

const OCTET_RE = /^(0|[1-9]\d{0,2})$/;

/**
 * 把点分十进制字符串解析为 32 位无符号整数。
 * @param {string} str 例如 "192.168.1.10"
 * @returns {number|null} 失败返回 null
 */
export function parseIp(str) {
  if (typeof str !== 'string') return null;
  const parts = str.trim().split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!OCTET_RE.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = ((value << 8) | n) >>> 0;
  }
  return value;
}

/**
 * 把 32 位无符号整数还原为点分十进制字符串。
 * @param {number} value
 */
export function formatIp(value) {
  const u = value >>> 0;
  return [(u >>> 24) & 255, (u >>> 16) & 255, (u >>> 8) & 255, u & 255].join('.');
}

/**
 * @param {string} str
 */
export function isValidIp(str) {
  return parseIp(str) !== null;
}

/**
 * 解析子网掩码字符串，要求是连续的前缀 1（例如 255.255.255.0）。
 * @param {string} str
 * @returns {{mask:number, prefix:number}|null}
 */
export function parseMask(str) {
  const u = parseIp(str);
  if (u === null) return null;
  const inv = (~u) >>> 0;
  // 连续 1 的掩码取反后是低位连续的 0…0 后接 1…1，满足 inv & (inv + 1) === 0
  if ((((inv + 1) >>> 0) & inv) !== 0) return null;
  let ones = 0;
  let x = inv;
  while (x) {
    ones += x & 1;
    x >>>= 1;
  }
  const prefix = 32 - ones;
  return { mask: u, prefix };
}

/**
 * 前缀长度转掩码字符串。
 * @param {number} prefix 0..32
 */
export function prefixToMask(prefix) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return formatIp(mask);
}

/**
 * 掩码字符串转前缀长度。
 * @param {string} str
 */
export function maskToPrefix(str) {
  const info = parseMask(str);
  return info ? info.prefix : null;
}

/**
 * 判断两个 IP 是否在同一网段（用给定掩码做按位与后比较网络号）。
 * @param {string|number} ipA
 * @param {string|number} ipB
 * @param {string|number} mask
 * @returns {boolean}
 */
export function sameSubnet(ipA, ipB, mask) {
  const a = typeof ipA === 'string' ? parseIp(ipA) : ipA;
  const b = typeof ipB === 'string' ? parseIp(ipB) : ipB;
  const m = typeof mask === 'string' ? (parseMask(mask)?.mask ?? null) : mask;
  if (a === null || b === null || m === null || m === undefined) return false;
  return ((a & m) >>> 0) === ((b & m) >>> 0);
}

/**
 * 计算网络地址。
 * @param {number|string} ip
 * @param {number|string} mask
 */
export function networkOf(ip, mask) {
  const ipU = typeof ip === 'string' ? parseIp(ip) : ip;
  const maskU = typeof mask === 'string' ? (parseMask(mask)?.mask ?? null) : mask;
  if (ipU === null || maskU === null || maskU === undefined) return null;
  return (ipU & maskU) >>> 0;
}

/**
 * 主机位是否全 0（即输入的是网络地址本身）。
 * @param {string} ip
 * @param {string} mask
 */
export function isNetworkAddress(ip, mask) {
  const ipU = parseIp(ip);
  const info = parseMask(mask);
  if (ipU === null || !info) return false;
  return ((ipU & info.mask) >>> 0) === ipU;
}

/**
 * 是否是保留/特殊用途地址（教学简化：不把这类地址当作可 ping 的单播目标）。
 * @param {string} ip
 */
export function isSpecialUseIp(ip) {
  const u = parseIp(ip);
  if (u === null) return true;
  const a = (u >>> 24) & 255;
  if (u === 0 || u === 0xffffffff) return true;
  if (a === 127) return true; // 环回
  if (a >= 224) return true; // 组播与保留段
  return false;
}
