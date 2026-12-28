/**
 * 程序化纹理：全部用 Canvas 现场绘制，不依赖外部图片，
 * 因此单文件打包后仍可离线运行，也能保证“写实机房”的细节（地板、木纹、面板丝印、白板等）。
 */

import * as THREE from 'three';

const FONT_CN = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
const FONT_MONO = 'Consolas, "Cascadia Mono", "Courier New", monospace';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function canvasTexture(canvas, { repeatX = 1, repeatY = 1, anisotropy = 8, srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* 地板：601mm 架空防静电地板的观感                                      */
/* ------------------------------------------------------------------ */

export function makeFloorTexture() {
  const size = 512;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const r = rng(7);
  ctx.fillStyle = '#c9cdd2';
  ctx.fillRect(0, 0, size, size);

  // 2×2 块地板砖，每块轻微色差
  const half = size / 2;
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      const v = 198 + Math.floor(r() * 14);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(tx * half, ty * half, half, half);
      // 细颗粒噪点
      for (let i = 0; i < 900; i++) {
        const x = tx * half + r() * half;
        const y = ty * half + r() * half;
        const a = 0.03 + r() * 0.07;
        ctx.fillStyle = r() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(40,46,54,${a})`;
        ctx.fillRect(x, y, 1 + r() * 1.5, 1 + r() * 1.5);
      }
    }
  }
  // 砖缝
  ctx.strokeStyle = 'rgba(80,88,98,0.55)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 2; i++) {
    const p = i * half;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 2; i++) {
    const p = i * half + 2;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
  }
  return canvasTexture(c, { repeatX: 11, repeatY: 7 });
}

/* ------------------------------------------------------------------ */
/* 木纹 / 墙面                                                           */
/* ------------------------------------------------------------------ */

export function makeWoodTexture() {
  const w = 512;
  const h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const r = rng(21);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#c8a170');
  g.addColorStop(0.5, '#bd9563');
  g.addColorStop(1, '#b0885a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // 木纹长条
  for (let i = 0; i < 120; i++) {
    const y = r() * h;
    const amp = 2 + r() * 5;
    ctx.beginPath();
    const dark = r() > 0.5;
    ctx.strokeStyle = dark ? `rgba(92,62,34,${0.05 + r() * 0.12})` : `rgba(255,232,196,${0.04 + r() * 0.1})`;
    ctx.lineWidth = 0.6 + r() * 1.8;
    for (let x = 0; x <= w; x += 16) {
      const yy = y + Math.sin(x * 0.021 + i) * amp;
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  // 木节
  for (let i = 0; i < 3; i++) {
    const kx = 80 + r() * 360;
    const ky = 80 + r() * 360;
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      ctx.ellipse(kx, ky, 4 + k * 4, 2 + k * 2.4, 0.4, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(86,56,30,${0.14 - k * 0.02})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
  return canvasTexture(c, { repeatX: 1.2, repeatY: 1 });
}

export function makeWallTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const r = rng(5);
  ctx.fillStyle = '#e2e5e9';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(120,130,142,0.07)';
    ctx.fillRect(r() * size, r() * size, 1.5, 1.5);
  }
  return canvasTexture(c, { repeatX: 3, repeatY: 2 });
}

export function makeBackWallTexture() {
  const w = 512;
  const h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#1d283b');
  g.addColorStop(0.55, '#26344d');
  g.addColorStop(1, '#1b2536');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // 吸音板竖条
  for (let x = 0; x < w; x += 32) {
    ctx.fillStyle = x % 64 === 0 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.10)';
    ctx.fillRect(x, 0, 3, h);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(0, h - 70, w, 70);
  return canvasTexture(c, { repeatX: 4, repeatY: 1 });
}

/* ------------------------------------------------------------------ */
/* 背墙标题墙贴                                                          */
/* ------------------------------------------------------------------ */

export function makeBannerTexture() {
  const w = 2048;
  const h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // 左侧文字
  ctx.fillStyle = '#eaf4ff';
  ctx.font = `800 156px ${FONT_CN}`;
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(40,150,255,0.55)';
  ctx.shadowBlur = 24;
  ctx.fillText('虚拟网络实训室', 50, 190);
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#5cc8ff';
  ctx.fillRect(58, 290, 700, 6);

  ctx.fillStyle = '#9fc9ef';
  ctx.font = `600 44px ${FONT_CN}`;
  ctx.fillText('VIRTUAL NETWORK LAB  ·  3D 网络配置实训系统', 60, 372);

  // 右侧网络节点图案（避开文字区域）
  const nodes = [
    [1320, 96],
    [1560, 66],
    [1810, 120],
    [1410, 224],
    [1650, 262],
    [1890, 224],
    [1280, 310],
  ];
  const edges = [
    [0, 1],
    [1, 2],
    [0, 3],
    [1, 4],
    [2, 4],
    [3, 5],
    [4, 5],
    [3, 6],
  ];
  ctx.strokeStyle = 'rgba(92,200,255,0.35)';
  ctx.lineWidth = 4;
  for (const [a, b] of edges) {
    ctx.beginPath();
    ctx.moveTo(nodes[a][0], nodes[a][1]);
    ctx.lineTo(nodes[b][0], nodes[b][1]);
    ctx.stroke();
  }
  for (const [x, y] of nodes) {
    const rg = ctx.createRadialGradient(x, y, 0, x, y, 46);
    rg.addColorStop(0, 'rgba(140,225,255,0.95)');
    rg.addColorStop(1, 'rgba(60,150,255,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(x, y, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#dff5ff';
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* ------------------------------------------------------------------ */
/* 白板 / 安全海报 / 时钟                                                 */
/* ------------------------------------------------------------------ */

export function makeWhiteboardTexture() {
  const w = 1024;
  const h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#fbfdff');
  g.addColorStop(0.6, '#f2f6fa');
  g.addColorStop(1, '#e9eff5');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#12345c';
  ctx.font = `800 44px ${FONT_CN}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('连通性判定 · 五步排障法', 44, 62);
  ctx.fillStyle = '#2e8ad6';
  ctx.fillRect(46, 96, 420, 4);

  const rows = [
    ['1', '地址与掩码', '#1f7ae0', 'IP / 掩码 / 网关 是否配置正确'],
    ['2', '物理链路与 VLAN', '#1a9d6a', '网线是否接好、端口 VLAN 是否一致'],
    ['3', '默认网关', '#d07a12', '网关是否在本网段、是否可达'],
    ['4', '路由', '#7a55d6', '路由器是否有去往目标网段的路由'],
    ['5', '回程', '#c2413f', '对端网关与回程路由是否可达'],
  ];
  rows.forEach(([num, title, color, desc], i) => {
    const y = 152 + i * 66;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(72, y, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `800 26px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(num, 72, y + 1);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#17324d';
    ctx.font = `700 30px ${FONT_CN}`;
    ctx.fillText(title, 108, y - 2);
    ctx.fillStyle = '#4b5d70';
    ctx.font = `400 22px ${FONT_CN}`;
    ctx.fillText(desc, 360, y + 2);
  });

  ctx.fillStyle = '#e3ecf6';
  ctx.strokeStyle = '#b9c9da';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(40, 452, 944, 44, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#33526f';
  ctx.font = `600 22px ${FONT_CN}`;
  ctx.fillText('提示：ping 不通时，先看诊断报告的“失效阶段”，再按层次逐项排查；每次只改一处并复测。', 58, 475);
  ctx.textAlign = 'left';
  return canvasTexture(c, { repeatX: 1, repeatY: 1 });
}

export function makePosterTexture() {
  const w = 512;
  const h = 680;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f5f7fa';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1c56a0';
  ctx.fillRect(0, 0, w, 108);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 46px ${FONT_CN}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('实训室安全规范', 36, 56);
  const items = [
    ['01', '规范接线', '连线前确认端口，不强行插拔'],
    ['02', '变更可控', '配置改动先评估、再执行、后验证'],
    ['03', '用电安全', '离开前关闭设备电源，保持通道畅通'],
    ['04', '保密意识', '不把真实网络配置与口令外传'],
    ['05', '记录留痕', '故障与修复过程如实记录'],
  ];
  items.forEach(([n, t, d], i) => {
    const y = 172 + i * 92;
    ctx.fillStyle = '#2e8ad6';
    ctx.beginPath();
    ctx.arc(66, y, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `700 22px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(n, 66, y + 1);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#16324f';
    ctx.font = `700 30px ${FONT_CN}`;
    ctx.fillText(t, 112, y - 14);
    ctx.fillStyle = '#526578';
    ctx.font = `400 21px ${FONT_CN}`;
    ctx.fillText(d, 112, y + 20);
  });
  ctx.fillStyle = '#dfe7ef';
  ctx.fillRect(36, 622, w - 72, 3);
  ctx.fillStyle = '#71869b';
  ctx.font = `500 20px ${FONT_CN}`;
  ctx.fillText('虚拟网络实训室 · 教学演示用', 36, 650);
  return canvasTexture(c, { repeatX: 1, repeatY: 1 });
}

export function makeClockTexture() {
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const cx = s / 2;
  const cy = s / 2;
  ctx.fillStyle = '#f7f9fb';
  ctx.beginPath();
  ctx.arc(cx, cy, 118, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#27313d';
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.strokeStyle = '#2a3542';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const len = i % 5 === 0 ? 16 : 7;
    ctx.lineWidth = i % 5 === 0 ? 5 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 108, cy + Math.sin(a) * 108);
    ctx.lineTo(cx + Math.cos(a) * (108 - len), cy + Math.sin(a) * (108 - len));
    ctx.stroke();
  }
  const hand = (angle, len, width, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * len, cy + Math.sin(angle) * len);
    ctx.stroke();
  };
  hand(((10 + 10 / 60) / 12) * Math.PI * 2 - Math.PI / 2, 58, 11, '#1f2a36');
  hand((10 / 60) * Math.PI * 2 - Math.PI / 2, 86, 8, '#1f2a36');
  hand((35 / 60) * Math.PI * 2 - Math.PI / 2, 92, 3, '#d8443f');
  ctx.fillStyle = '#1f2a36';
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ctx.fill();
  return canvasTexture(c, { repeatX: 1, repeatY: 1 });
}

/* ------------------------------------------------------------------ */
/* 设备面板丝印 / 键盘                                                   */
/* ------------------------------------------------------------------ */

/**
 * 生成设备前面板贴图（深色拉丝 + 名称 + 端口丝印）。
 * @param {{title:string, subtitle:string, portLabels?:Array<{text:string,xFrac:number}>, accent?:string, height?:number}} opts
 */
export function makePanelTexture({ title, subtitle = 'NETLAB', portLabels = [], accent = '#22c1ff', height = 192 }) {
  const w = 1024;
  const h = height;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#20252c');
  g.addColorStop(0.5, '#14181e');
  g.addColorStop(1, '#0c0f13');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // 拉丝质感
  const r = rng(31);
  for (let i = 0; i < 150; i++) {
    const y = r() * h;
    ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(0, y, w, 1);
  }
  // 边框
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  // 标题
  ctx.fillStyle = '#eef4fa';
  ctx.font = `800 ${Math.round(h * 0.24)}px ${FONT_CN}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(title, 36, h * 0.3);
  // 副标题
  ctx.fillStyle = '#7f8ea0';
  ctx.font = `600 ${Math.round(h * 0.13)}px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.fillText(subtitle, w - 36, h * 0.3);
  // 强调条
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(36, h * 0.45, 64, 4);
  ctx.globalAlpha = 1;
  // 端口丝印
  ctx.textAlign = 'center';
  ctx.fillStyle = '#aebccb';
  ctx.font = `600 ${Math.round(h * 0.15)}px ${FONT_MONO}`;
  for (const pl of portLabels) {
    ctx.fillText(pl.text, pl.xFrac * w, h * 0.84);
  }
  return canvasTexture(c, { repeatX: 1, repeatY: 1 });
}

export function makeKeyboardTexture() {
  const w = 512;
  const h = 160;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1a1d22';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#2c323b';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  const rows = 4;
  const cols = 14;
  const pad = 12;
  const kw = (w - pad * 2) / cols;
  const kh = (h - pad * 2) / rows;
  for (let ry = 0; ry < rows; ry++) {
    for (let cx = 0; cx < cols; cx++) {
      // 底排留出空格键位置
      if (ry === rows - 1 && cx > 4 && cx < 10) {
        if (cx === 5) {
          ctx.fillStyle = '#2b3037';
          ctx.beginPath();
          ctx.roundRect(pad + cx * kw + 3, pad + ry * kh + 3, kw * 5 - 6, kh - 6, 5);
          ctx.fill();
        }
        continue;
      }
      ctx.fillStyle = '#2a2f36';
      ctx.beginPath();
      ctx.roundRect(pad + cx * kw + 3, pad + ry * kh + 3, kw - 6, kh - 6, 5);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(pad + cx * kw + 6, pad + ry * kh + 5, kw - 12, 2);
    }
  }
  return canvasTexture(c, { repeatX: 1, repeatY: 1 });
}

/* ------------------------------------------------------------------ */
/* 机房机柜装饰（服务器机柜）                                             */
/* ------------------------------------------------------------------ */

export function makeRackTexture(seed = 3) {
  const w = 512;
  const h = 1024;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const r = rng(seed);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#24292f');
  g.addColorStop(1, '#15181d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // 机柜边框
  ctx.strokeStyle = '#3a4048';
  ctx.lineWidth = 18;
  ctx.strokeRect(9, 9, w - 18, h - 18);
  ctx.strokeStyle = '#0b0d10';
  ctx.lineWidth = 6;
  ctx.strokeRect(26, 26, w - 52, h - 52);

  // 设备面板行
  let y = 48;
  while (y < h - 90) {
    const unitH = 44 + Math.floor(r() * 3) * 10;
    const isBlank = r() < 0.18;
    if (isBlank) {
      ctx.fillStyle = '#111419';
      ctx.fillRect(36, y, w - 72, unitH - 8);
    } else {
      ctx.fillStyle = `rgb(${34 + Math.floor(r() * 14)},${38 + Math.floor(r() * 14)},${46 + Math.floor(r() * 14)})`;
      ctx.fillRect(36, y, w - 72, unitH - 8);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 2;
      ctx.strokeRect(36, y, w - 72, unitH - 8);
      // 硬盘位
      const driveCount = 4 + Math.floor(r() * 4);
      const dw = 28;
      for (let i = 0; i < driveCount; i++) {
        ctx.fillStyle = '#1b2026';
        ctx.fillRect(58 + i * (dw + 8), y + 9, dw, unitH - 26);
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fillRect(58 + i * (dw + 8), y + 9, dw, 5);
        if (r() < 0.75) {
          ctx.fillStyle = r() > 0.5 ? '#3ddc84' : '#35a6ff';
          ctx.fillRect(58 + i * (dw + 8) + 6, y + unitH - 22, 6, 6);
        }
      }
      // 散热孔 + 指示灯
      ctx.fillStyle = '#0e1116';
      for (let i = 0; i < 6; i++) {
        ctx.fillRect(w - 180 + i * 10, y + 12, 5, unitH - 30);
      }
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = r() > 0.45 ? (r() > 0.5 ? '#38d67e' : '#ffb648') : '#2c3a30';
        ctx.beginPath();
        ctx.arc(w - 74 + i * 9, y + 14, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    y += unitH;
  }
  // 底部散热网
  ctx.fillStyle = '#0e1116';
  for (let gy = h - 78; gy < h - 40; gy += 8) {
    for (let gx = 60; gx < w - 60; gx += 8) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return canvasTexture(c, { repeatX: 1, repeatY: 1 });
}

/* ------------------------------------------------------------------ */
/* 窗外天空 / 阴影 / 光晕 / 标记 / 报文标签                                */
/* ------------------------------------------------------------------ */

export function makeSkyTexture() {
  const w = 512;
  const h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#6ea9e8');
  g.addColorStop(0.55, '#b6d8f7');
  g.addColorStop(1, '#e9f3fc');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // 云
  const r = rng(11);
  for (let i = 0; i < 7; i++) {
    const cx = r() * w;
    const cy = 30 + r() * 80;
    const rad = 26 + r() * 40;
    const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad * 1.7);
    cg.addColorStop(0, 'rgba(255,255,255,0.75)');
    cg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rad * 1.8, rad * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // 远处楼群剪影
  ctx.fillStyle = 'rgba(110,134,164,0.55)';
  let x = 0;
  while (x < w) {
    const bw = 26 + r() * 46;
    const bh = 40 + r() * 80;
    ctx.fillRect(x, h - bh, bw, bh);
    x += bw + 6 + r() * 10;
  }
  ctx.fillStyle = 'rgba(200,225,250,0.25)';
  for (let i = 0; i < 60; i++) {
    ctx.fillRect(r() * w, h - 20 - r() * 70, 3, 2);
  }
  return canvasTexture(c, { repeatX: 1, repeatY: 1 });
}

export function makeShadowTexture() {
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 10, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.25)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeGlowTexture() {
  const s = 128;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.3)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 端口标记：柔和的发光圆环（中心透明），避免多个叠加时把机身“烧白”。
 */
export function makeMarkerTexture() {
  const s = 128;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const cx = s / 2;
  const cy = s / 2;
  // 外圈柔光
  const outer = ctx.createRadialGradient(cx, cy, s * 0.2, cx, cy, s * 0.5);
  outer.addColorStop(0, 'rgba(255,255,255,0)');
  outer.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  outer.addColorStop(0.82, 'rgba(255,255,255,0.34)');
  outer.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = outer;
  ctx.fillRect(0, 0, s, s);
  // 圆环主体
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.36, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.49, 0, Math.PI * 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeXTexture() {
  const s = 128;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  ctx.strokeStyle = '#ff4d4f';
  ctx.lineWidth = 16;
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(255,60,60,0.8)';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.moveTo(34, 34);
  ctx.lineTo(94, 94);
  ctx.moveTo(94, 34);
  ctx.lineTo(34, 94);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 生成 3D 浮动标签贴图（设备名 + 第二行状态）。
 * @param {string} title
 * @param {string} subtitle
 * @param {{accent?:string, width?:number, height?:number, titleSize?:number, subSize?:number}} [opts]
 */
export function makeLabelTexture(title, subtitle, opts = {}) {
  const { accent = '#38bdf8', width = 512, height = 150, titleSize = 58, subSize = 34 } = opts;
  const c = makeCanvas(width, height);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  // 圆角深色底
  ctx.fillStyle = 'rgba(8, 14, 24, 0.82)';
  ctx.beginPath();
  ctx.roundRect(6, 6, width - 12, height - 12, 30);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 190, 255, 0.38)';
  ctx.lineWidth = 3;
  ctx.stroke();
  // 左侧强调条
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(18, 28, 8, height - 56, 4);
  ctx.fill();
  // 标题
  ctx.fillStyle = '#f3f8ff';
  ctx.font = `800 ${titleSize}px ${FONT_CN}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(title, 44, subtitle ? height * 0.38 : height * 0.5);
  if (subtitle) {
    ctx.fillStyle = '#a8bdd4';
    ctx.font = `500 ${subSize}px ${FONT_MONO}`;
    ctx.fillText(subtitle, 44, height * 0.72);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** 报文标签（小号） */
export function makePacketLabelTexture(text, color = '#7fe3ff') {
  const w = 320;
  const h = 84;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(6, 12, 22, 0.85)';
  ctx.beginPath();
  ctx.roundRect(4, 8, w - 8, h - 16, 22);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = `700 40px ${FONT_CN}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
