/**
 * PC 显示器画面：Windows 风格的实训桌面 + 网络状态小组件 + ping 终端窗口。
 * 画面会随配置与最近一次 ping 结果实时重绘（CanvasTexture）。
 */

import { parseMask } from '../core/ip.js';

const FONT_CN = '"Microsoft YaHei", "PingFang SC", sans-serif';
const FONT_MONO = 'Consolas, "Cascadia Mono", monospace';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  let line = '';
  let lines = 0;
  for (const ch of String(text)) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y + lines * lineHeight);
      lines++;
      line = ch;
      if (lines >= maxLines) {
        return lines;
      }
    } else {
      line = test;
    }
  }
  if (line && lines < maxLines) {
    ctx.fillText(line, x, y + lines * lineHeight);
    lines++;
  }
  return lines;
}

function drawIcon(ctx, x, y, kind, label) {
  ctx.save();
  if (kind === 'pc') {
    ctx.fillStyle = '#d7e6f6';
    roundRect(ctx, x + 4, y + 2, 30, 20, 3);
    ctx.fill();
    ctx.fillStyle = '#2f85d8';
    roundRect(ctx, x + 7, y + 5, 24, 14, 2);
    ctx.fill();
    ctx.fillStyle = '#c8d6e6';
    ctx.fillRect(x + 14, y + 24, 10, 3);
    ctx.fillRect(x + 9, y + 27, 20, 3);
  } else if (kind === 'net') {
    ctx.fillStyle = '#54b6ff';
    ctx.beginPath();
    ctx.arc(x + 19, y + 12, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f2f8ff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(x + 19, y + 12, 5.5, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + 7, y + 12);
    ctx.lineTo(x + 31, y + 12);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#ffb43f';
    roundRect(ctx, x + 3, y + 4, 32, 24, 4);
    ctx.fill();
    ctx.fillStyle = '#ffe4b0';
    ctx.fillRect(x + 6, y + 8, 26, 4);
    ctx.fillStyle = '#d98a13';
    ctx.fillRect(x + 6, y + 14, 26, 2);
    ctx.fillRect(x + 6, y + 18, 26, 2);
  }
  ctx.fillStyle = '#f0f6ff';
  ctx.font = `500 17px ${FONT_CN}`;
  ctx.textAlign = 'center';
  ctx.fillText(label, x + 19, y + 53);
  ctx.textAlign = 'left';
  ctx.restore();
}

/**
 * @param {HTMLCanvasElement} canvas 640×360
 * @param {{name:string, ip:string, mask:string, gateway:string, linkText:string, ping?:object|null}} info
 */
export function drawPcScreen(canvas, info) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // 壁纸：深蓝科技渐变
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0c2a4d');
  bg.addColorStop(0.5, '#124b78');
  bg.addColorStop(1, '#0a1e35');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // 柔和光斑
  const g1 = ctx.createRadialGradient(W * 0.3, H * 0.35, 10, W * 0.3, H * 0.35, 300);
  g1.addColorStop(0, 'rgba(80,180,255,0.28)');
  g1.addColorStop(1, 'rgba(80,180,255,0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);
  const g2 = ctx.createRadialGradient(W * 0.82, H * 0.78, 10, W * 0.82, H * 0.78, 260);
  g2.addColorStop(0, 'rgba(30,220,180,0.2)');
  g2.addColorStop(1, 'rgba(30,220,180,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);
  // 网格线
  ctx.strokeStyle = 'rgba(160,210,255,0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y < H; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // 桌面图标
  drawIcon(ctx, 22, 26, 'pc', '此电脑');
  drawIcon(ctx, 22, 104, 'net', '网络');
  drawIcon(ctx, 22, 182, 'folder', '实训资料');

  // 左上角水印
  ctx.fillStyle = 'rgba(200,230,255,0.55)';
  ctx.font = `700 22px ${FONT_CN}`;
  ctx.fillText(`${info.name} · 实训工作站`, 96, 40);

  const maskInfo = parseMask(info.mask);
  // 网络状态面板
  const px = 286;
  const py = 30;
  const pw = 328;
  const ph = 168;
  ctx.fillStyle = 'rgba(8, 18, 34, 0.78)';
  roundRect(ctx, px, py, pw, ph, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(110,190,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#7fd3ff';
  ctx.font = `700 20px ${FONT_CN}`;
  ctx.fillText('网络状态', px + 18, py + 30);
  ctx.fillStyle = '#54e08b';
  ctx.beginPath();
  ctx.arc(px + pw - 24, py + 24, 5, 0, Math.PI * 2);
  ctx.fill();

  const rows = [
    ['IPv4', info.ip ? `${info.ip}${maskInfo ? `/${maskInfo.prefix}` : ''}` : '未配置'],
    ['掩码', info.mask || '未配置'],
    ['网关', info.gateway || '未配置'],
  ];
  ctx.font = `500 17px ${FONT_CN}`;
  rows.forEach(([k, v], i) => {
    const y = py + 62 + i * 26;
    ctx.fillStyle = '#8ea9c4';
    ctx.fillText(k, px + 18, y);
    ctx.fillStyle = info.ip ? '#e8f3ff' : '#c98a8a';
    ctx.font = `600 17px ${FONT_MONO}`;
    ctx.fillText(v, px + 72, y);
    ctx.font = `500 17px ${FONT_CN}`;
  });
  ctx.fillStyle = '#8ea9c4';
  ctx.fillText('链路', px + 18, py + 62 + 3 * 26);
  ctx.fillStyle = info.linkText.startsWith('已连接') ? '#54e08b' : '#ff9f6b';
  ctx.font = `500 16px ${FONT_CN}`;
  ctx.fillText(info.linkText, px + 72, py + 62 + 3 * 26);

  // ping 终端窗口
  if (info.ping) {
    const res = info.ping;
    const tx = 118;
    const ty = 86;
    const tw = 500;
    const th = 228;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#0a0c10';
    roundRect(ctx, tx, ty, tw, th, 8);
    ctx.fill();
    ctx.shadowBlur = 0;
    // 标题栏
    ctx.fillStyle = '#1f2430';
    roundRect(ctx, tx, ty, tw, 30, 8);
    ctx.fill();
    ctx.fillStyle = '#2a3140';
    ctx.fillRect(tx, ty + 18, tw, 12);
    ctx.fillStyle = '#d8e2ee';
    ctx.font = `600 14px ${FONT_CN}`;
    ctx.fillText(`命令提示符 - ${info.name}`, tx + 14, ty + 21);
    ctx.fillStyle = '#ff6b6b';
    ctx.beginPath();
    ctx.arc(tx + tw - 18, ty + 15, 6, 0, Math.PI * 2);
    ctx.fill();

    // 终端内容
    ctx.font = `500 14px ${FONT_MONO}`;
    ctx.fillStyle = '#d7e3ef';
    ctx.fillText(`C:\\> ping ${res.targetIp}`, tx + 14, ty + 56);
    let y = ty + 80;
    if (res.ok) {
      ctx.fillStyle = '#7fe3a1';
      ctx.fillText(`来自 ${res.targetIp} 的回复：字节=32 时间=${res.self ? '<1' : res.latencyMs.toFixed(1)}ms TTL=${res.ttl || 64}`, tx + 14, y);
      y += 22;
      ctx.fillStyle = '#a9bbcc';
      ctx.fillText('已发送 = 4，已接收 = 4，丢失 = 0 (0% 丢失)', tx + 14, y);
      y += 26;
      ctx.fillStyle = '#5ee08e';
      ctx.font = `700 15px ${FONT_CN}`;
      ctx.fillText(`连通 ✓  ${res.reason.slice(0, 34)}`, tx + 14, y);
    } else {
      ctx.fillStyle = '#ff9a9a';
      for (let i = 0; i < 2; i++) ctx.fillText('请求超时。', tx + 14, y + i * 20);
      y += 46;
      ctx.font = `700 15px ${FONT_CN}`;
      ctx.fillText('不通 ✗ 诊断原因：', tx + 14, y);
      y += 22;
      ctx.font = `500 13px ${FONT_CN}`;
      ctx.fillStyle = '#ffc9a3';
      wrapText(ctx, res.reason, tx + 14, y, tw - 28, 19, 3);
    }
    ctx.restore();
  }

  // 任务栏
  ctx.fillStyle = 'rgba(8, 14, 24, 0.86)';
  ctx.fillRect(0, H - 36, W, 36);
  // 开始按钮（四格）
  const sx = 18;
  const sy = H - 27;
  ctx.fillStyle = '#38bdf8';
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) ctx.fillRect(sx + j * 8, sy + i * 8, 6, 6);
  // 搜索框
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  roundRect(ctx, 56, H - 29, 150, 22, 11);
  ctx.fill();
  ctx.fillStyle = '#a8bdd4';
  ctx.font = `500 13px ${FONT_CN}`;
  ctx.fillText('搜索', 76, H - 13);
  // 应用图标
  const appIcon = (x, color) => {
    ctx.fillStyle = color;
    roundRect(ctx, x, H - 28, 18, 18, 4);
    ctx.fill();
  };
  appIcon(226, '#ffb43f');
  appIcon(254, '#4b5563');
  appIcon(282, '#3b82f6');
  // 时钟
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  ctx.fillStyle = '#e6eef7';
  ctx.font = `600 13px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.fillText(`${hh}:${mm}`, W - 16, H - 20);
  ctx.font = `500 11px ${FONT_CN}`;
  ctx.fillStyle = '#93a7bb';
  ctx.fillText(`${now.getMonth() + 1}/${now.getDate()}`, W - 16, H - 7);
  ctx.textAlign = 'left';
}
