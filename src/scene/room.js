/**
 * 3D 虚拟机房（实训室）环境：
 * 架空地板、三面墙 + 可自动隐藏的天花板、窗户与百叶、白板、墙贴、海报、挂钟、
 * 工作台、椅子、服务器机柜装饰、绿植、空调、门等，营造真实的教学机房氛围。
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  makeFloorTexture,
  makeWoodTexture,
  makeWallTexture,
  makeBackWallTexture,
  makeBannerTexture,
  makeWhiteboardTexture,
  makePosterTexture,
  makeClockTexture,
  makeSkyTexture,
  makeShadowTexture,
  makeRackTexture,
  makeCanvas,
  canvasTexture,
} from './textures.js';

export const ROOM = {
  width: 13.2,
  depth: 8.4,
  height: 3.05,
  deskY: 0.75,
  backZ: -4.2,
  frontZ: 4.2,
};

export const TABLES = [
  { id: 'T1', x: -4.5, z: -3.0, w: 3.0, d: 1.0 },
  { id: 'T2', x: 0, z: -3.0, w: 3.1, d: 1.0 },
  { id: 'T3', x: 4.5, z: -3.0, w: 3.0, d: 1.0 },
];

function makeCeilingTexture() {
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e9ecef';
  ctx.fillRect(0, 0, s, s);
  const r = (() => {
    let seed = 13;
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  })();
  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.28)' : 'rgba(120,130,140,0.10)';
    ctx.fillRect(r() * s, r() * s, 2, 2);
  }
  ctx.strokeStyle = 'rgba(140,148,158,0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1, 1, s - 2, s - 2);
  return canvasTexture(c, { repeatX: 7, repeatY: 5 });
}

function contactShadow(w, d, opacity = 0.55) {
  const mat = new THREE.MeshBasicMaterial({
    map: contactShadow.tex || (contactShadow.tex = makeShadowTexture()),
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.004;
  mesh.renderOrder = 1;
  return mesh;
}

function buildTable(t, materials) {
  const g = new THREE.Group();
  g.position.set(t.x, 0, t.z);
  const topY = ROOM.deskY;

  const top = new THREE.Mesh(new RoundedBoxGeometry(t.w, 0.05, t.d, 4, 0.012), materials.wood);
  top.position.y = topY - 0.025;
  top.castShadow = true;
  top.receiveShadow = true;
  g.add(top);

  // 桌沿包边（深色）
  const edge = new THREE.Mesh(new THREE.BoxGeometry(t.w - 0.02, 0.012, t.d - 0.02), materials.metalDark);
  edge.position.y = topY - 0.056;
  g.add(edge);

  // 金属桌腿
  const legGeo = new THREE.BoxGeometry(0.06, topY - 0.06, 0.06);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, materials.metalDark);
      leg.position.set(sx * (t.w / 2 - 0.12), (topY - 0.06) / 2, sz * (t.d / 2 - 0.1));
      leg.castShadow = true;
      g.add(leg);
    }
  }
  // 横梁与理线槽
  const beamF = new THREE.Mesh(new THREE.BoxGeometry(t.w - 0.2, 0.05, 0.05), materials.metalDark);
  beamF.position.set(0, 0.62, t.d / 2 - 0.1);
  beamF.castShadow = true;
  g.add(beamF);
  const beamB = beamF.clone();
  beamB.position.z = -(t.d / 2 - 0.1);
  g.add(beamB);
  const tray = new THREE.Mesh(new THREE.BoxGeometry(t.w - 0.4, 0.04, 0.14), materials.metalDark);
  tray.position.set(0, 0.6, -0.18);
  g.add(tray);

  const shadow = contactShadow(t.w + 0.5, t.d + 0.55, 0.5);
  shadow.position.y = 0.003;
  g.add(shadow);
  return g;
}

function buildChair(materials) {
  const g = new THREE.Group();
  const fabric = materials.fabric;
  const frame = materials.metalDark;
  // 座垫
  const seat = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.07, 0.46, 3, 0.03), fabric);
  seat.position.y = 0.47;
  seat.castShadow = true;
  g.add(seat);
  // 靠背
  const back = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.44, 0.07, 3, 0.03), fabric);
  back.position.set(0, 0.76, -0.24);
  back.rotation.x = -0.1;
  back.castShadow = true;
  g.add(back);
  // 靠背支杆
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.03), frame);
  spine.position.set(0, 0.52, -0.25);
  g.add(spine);
  // 气杆
  const lift = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.34, 12), frame);
  lift.position.y = 0.27;
  lift.castShadow = true;
  g.add(lift);
  // 五星脚
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.045), frame);
    arm.position.set(Math.cos(a) * 0.14, 0.085, Math.sin(a) * 0.14);
    arm.rotation.y = -a;
    arm.rotation.z = 0.16;
    g.add(arm);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 10), materials.rubber);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(Math.cos(a) * 0.28, 0.035, Math.sin(a) * 0.28);
    g.add(wheel);
  }
  const shadow = contactShadow(0.75, 0.75, 0.4);
  g.add(shadow);
  return g;
}

function buildRack(seed, materials, rackLeds, glowTex) {
  const g = new THREE.Group();
  const W = 0.78;
  const H = 1.9;
  const D = 0.8;
  const body = new THREE.Mesh(new RoundedBoxGeometry(W, H, D, 3, 0.02), materials.rackMetal);
  body.position.y = H / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // 前面板（机柜门）
  const rackTex = makeRackTexture(seed);
  const frontMat = new THREE.MeshStandardMaterial({ map: rackTex, roughness: 0.5, metalness: 0.45 });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.1, H - 0.12), frontMat);
  front.position.set(0, H / 2, D / 2 + 0.004);
  g.add(front);

  // 机柜门边框
  const frameMat = materials.metalDark;
  for (const [x, y, w, h] of [
    [0, H - 0.03, W, 0.05],
    [0, 0.03, W, 0.05],
    [-W / 2 + 0.02, H / 2, 0.045, H],
    [W / 2 - 0.02, H / 2, 0.045, H],
  ]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), frameMat);
    bar.position.set(x, y, D / 2 + 0.02);
    g.add(bar);
  }
  // 把手
  const handle = new THREE.Mesh(new RoundedBoxGeometry(0.025, 0.22, 0.04, 2, 0.01), materials.silver);
  handle.position.set(W / 2 - 0.075, 1.0, D / 2 + 0.055);
  g.add(handle);

  // 会闪烁的 LED 小灯
  const ledPositions = [
    [-0.26, 1.7], [-0.22, 1.66], [-0.2, 1.5], [-0.28, 1.32], [-0.18, 1.18], [-0.24, 1.04],
    [-0.2, 0.86], [-0.26, 0.72], [-0.22, 0.52], [-0.18, 0.4], [-0.28, 0.9], [-0.16, 1.45],
  ];
  for (const [x, y] of ledPositions) {
    const color = Math.random() > 0.5 ? 0x39f07f : Math.random() > 0.5 ? 0x38bdf8 : 0xffb648;
    const mat = new THREE.MeshStandardMaterial({ color: 0x0c0f12, emissive: color, emissiveIntensity: 2.0, roughness: 0.4 });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.01, 0.006), mat);
    led.position.set(x, y, D / 2 + 0.012);
    g.add(led);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    glow.scale.set(0.09, 0.09, 1);
    glow.position.set(x, y, D / 2 + 0.03);
    g.add(glow);
    rackLeds.push({ led, glow, mat, base: 1.7 + Math.random() * 1.2 });
  }

  const shadow = contactShadow(W + 0.4, D + 0.4, 0.55);
  shadow.position.z = 0.02;
  g.add(shadow);
  return g;
}

function buildWindow(skyMat, materials) {
  const g = new THREE.Group();
  const W = 1.7;
  const H = 1.5;
  // 天空
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.1, H - 0.1), skyMat);
  sky.rotation.y = Math.PI / 2;
  g.add(sky);
  // 白色窗框
  const frameMat = materials.whiteFrame;
  const addBar = (y, h, w = W, x = 0) => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, h, w), frameMat);
    bar.position.set(x, y, 0);
    g.add(bar);
  };
  addBar(H / 2 + 0.04, 0.1);
  addBar(-H / 2 - 0.04, 0.1);
  for (const z of [-W / 2 - 0.02, W / 2 + 0.02, 0]) {
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.05, H + 0.12, 0.07), frameMat);
    v.position.set(0, 0, z);
    g.add(v);
  }
  // 百叶（只放下半部分，露出天空）
  const blindMat = materials.blind;
  for (let i = 0; i < 9; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.02, W - 0.12), blindMat);
    slat.position.set(0.045, H / 2 - 0.14 - i * 0.065, 0);
    slat.rotation.z = -0.5;
    g.add(slat);
  }
  // 窗台
  const sill = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, W + 0.2), materials.whiteFrame);
  sill.position.set(0.04, -H / 2 - 0.1, 0);
  g.add(sill);
  return g;
}

function buildPlant(materials) {
  const g = new THREE.Group();
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.34, 20), materials.pot);
  pot.position.y = 0.17;
  pot.castShadow = true;
  pot.receiveShadow = true;
  g.add(pot);
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 20), materials.soil);
  soil.position.y = 0.34;
  g.add(soil);
  const leafMat = materials.leaf;
  const leafGeo = new THREE.IcosahedronGeometry(0.2, 1);
  const positions = [
    [0, 0.62, 0, 1.0],
    [0.16, 0.56, 0.06, 0.7],
    [-0.16, 0.58, -0.04, 0.72],
    [0.05, 0.86, -0.04, 0.78],
    [-0.08, 0.8, 0.1, 0.62],
    [0.1, 0.74, -0.14, 0.6],
  ];
  for (const [x, y, z, s] of positions) {
    const leaf = new THREE.Mesh(leafGeo, leafMat);
    leaf.position.set(x, y, z);
    leaf.scale.set(s, s * 1.2, s);
    leaf.rotation.set(Math.random(), Math.random(), Math.random());
    leaf.castShadow = true;
    g.add(leaf);
  }
  const shadow = contactShadow(0.7, 0.7, 0.45);
  g.add(shadow);
  return g;
}

/**
 * 构建房间装饰。
 * @param {object} renderer
 */
export function buildRoom(renderer) {
  const group = new THREE.Group();
  const ceilingGroup = new THREE.Group();
  const rackLeds = [];

  const floorTex = makeFloorTexture();
  const woodTex = makeWoodTexture();
  const wallTex = makeWallTexture();
  const backWallTex = makeBackWallTexture();
  const ceilingTex = makeCeilingTexture();
  const skyTex = makeSkyTexture();
  const glowTex = makeGlowTextureSafe();

  const materials = {
    floor: new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.52, metalness: 0.02, envMapIntensity: 0.55 }),
    wood: new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.48, metalness: 0.02, envMapIntensity: 0.45 }),
    wall: new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.92, metalness: 0.0 }),
    backWall: new THREE.MeshStandardMaterial({ map: backWallTex, roughness: 0.88, metalness: 0.02 }),
    ceiling: new THREE.MeshStandardMaterial({ map: ceilingTex, roughness: 0.9, metalness: 0.0 }),
    metalDark: new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.42, metalness: 0.75 }),
    rackMetal: new THREE.MeshStandardMaterial({ color: 0x1b1f25, roughness: 0.45, metalness: 0.7 }),
    silver: new THREE.MeshStandardMaterial({ color: 0xb3bac4, roughness: 0.3, metalness: 0.88 }),
    fabric: new THREE.MeshStandardMaterial({ color: 0x2b3442, roughness: 0.92, metalness: 0.0 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x0d0f11, roughness: 0.95, metalness: 0.0 }),
    whiteFrame: new THREE.MeshStandardMaterial({ color: 0xeef1f5, roughness: 0.55, metalness: 0.05 }),
    blind: new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.75, metalness: 0.05 }),
    pot: new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.7, metalness: 0.1 }),
    soil: new THREE.MeshStandardMaterial({ color: 0x2a2118, roughness: 0.95 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x2f7d4f, roughness: 0.8, metalness: 0.0 }),
    baseboard: new THREE.MeshStandardMaterial({ color: 0x3d444d, roughness: 0.6, metalness: 0.2 }),
  };

  /* ---------- 地板 / 墙 / 天花 ---------- */
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.width, ROOM.depth), materials.floor);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.width, ROOM.height), materials.backWall);
  backWall.position.set(0, ROOM.height / 2, ROOM.backZ);
  backWall.receiveShadow = true;
  group.add(backWall);

  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.depth, ROOM.height), materials.wall);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-ROOM.width / 2, ROOM.height / 2, 0);
  leftWall.receiveShadow = true;
  group.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.depth, ROOM.height), materials.wall);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.position.set(ROOM.width / 2, ROOM.height / 2, 0);
  rightWall.receiveShadow = true;
  group.add(rightWall);

  // 踢脚线
  const bb1 = new THREE.Mesh(new THREE.BoxGeometry(ROOM.width, 0.1, 0.03), materials.baseboard);
  bb1.position.set(0, 0.05, ROOM.backZ + 0.015);
  group.add(bb1);
  const bb2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, ROOM.depth), materials.baseboard);
  bb2.position.set(-ROOM.width / 2 + 0.015, 0.05, 0);
  group.add(bb2);
  const bb3 = bb2.clone();
  bb3.position.x = ROOM.width / 2 - 0.015;
  group.add(bb3);

  /* ---------- 天花板 + 灯盘（相机升到天花板上方时自动隐藏） ---------- */
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.width, ROOM.depth), materials.ceiling);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = ROOM.height;
  ceilingGroup.add(ceiling);

  const panelMat = new THREE.MeshStandardMaterial({
    color: 0xfffaf0,
    emissive: 0xfff4e2,
    emissiveIntensity: 2.4,
    roughness: 0.6,
  });
  for (const x of [-4.2, 0, 4.2]) {
    for (const z of [-1.5, 1.3]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.02, 0.38), materials.silver);
      frame.position.set(x, ROOM.height - 0.012, z);
      ceilingGroup.add(frame);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.02, 0.28), panelMat);
      panel.position.set(x, ROOM.height - 0.03, z);
      ceilingGroup.add(panel);
    }
  }
  // 空调出风口
  for (const x of [-2.4, 2.4]) {
    const ventFrame = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.02, 0.6), materials.metalDark);
    ventFrame.position.set(x, ROOM.height - 0.015, 2.8);
    ceilingGroup.add(ventFrame);
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.022, 0.5), materials.rubber);
    vent.position.set(x, ROOM.height - 0.02, 2.8);
    ceilingGroup.add(vent);
  }
  group.add(ceilingGroup);

  /* ---------- 背墙装饰 ---------- */
  const bannerTex = makeBannerTexture();
  const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex, transparent: true, depthWrite: false, toneMapped: false });
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.4), bannerMat);
  banner.position.set(0, 2.32, ROOM.backZ + 0.012);
  group.add(banner);

  const posterTex = makePosterTexture();
  const posterMat = new THREE.MeshStandardMaterial({ map: posterTex, roughness: 0.7, metalness: 0.0, emissive: 0xffffff, emissiveMap: posterTex, emissiveIntensity: 0.25 });
  const poster = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.82), posterMat);
  poster.position.set(5.55, 2.12, ROOM.backZ + 0.012);
  group.add(poster);
  const posterFrame = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.88, 0.02), materials.metalDark);
  posterFrame.position.set(5.55, 2.12, ROOM.backZ + 0.004);
  group.add(posterFrame);

  // 挂钟
  const clockTex = makeClockTexture();
  const clock = new THREE.Mesh(new THREE.CircleGeometry(0.18, 40), new THREE.MeshStandardMaterial({ map: clockTex, roughness: 0.6 }));
  clock.position.set(4.62, 2.62, ROOM.backZ + 0.014);
  group.add(clock);
  const clockRing = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.012, 10, 40), materials.metalDark);
  clockRing.position.set(4.62, 2.62, ROOM.backZ + 0.02);
  group.add(clockRing);

  // 壁挂空调（背墙左上）
  const ac = new THREE.Group();
  const acBody = new THREE.Mesh(new RoundedBoxGeometry(0.95, 0.3, 0.22, 3, 0.03), materials.whiteFrame);
  acBody.castShadow = true;
  ac.add(acBody);
  const acVent = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.035, 0.02), materials.rubber);
  acVent.position.set(0, -0.11, 0.108);
  ac.add(acVent);
  const acLed = new THREE.Mesh(new THREE.CircleGeometry(0.01, 12), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x38d6ff, emissiveIntensity: 2 }));
  acLed.position.set(0.38, 0.08, 0.111);
  ac.add(acLed);
  ac.position.set(-5.3, 2.76, ROOM.backZ + 0.12);
  group.add(ac);

  /* ---------- 左墙窗户 ---------- */
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, toneMapped: false });
  for (const z of [0.5, 2.45]) {
    const win = buildWindow(skyMat, materials);
    win.rotation.y = 0;
    win.position.set(-ROOM.width / 2 + 0.02, 1.82, z);
    group.add(win);
  }

  /* ---------- 右墙：白板 + 门 ---------- */
  const wbTex = makeWhiteboardTexture();
  const wbMat = new THREE.MeshStandardMaterial({ map: wbTex, roughness: 0.25, metalness: 0.05, envMapIntensity: 0.7 });
  const whiteboard = new THREE.Group();
  const wbFrame = new THREE.Mesh(new RoundedBoxGeometry(2.52, 1.36, 0.035, 3, 0.012), materials.silver);
  whiteboard.add(wbFrame);
  const wbFace = new THREE.Mesh(new THREE.PlaneGeometry(2.42, 1.26), wbMat);
  wbFace.position.z = 0.019;
  whiteboard.add(wbFace);
  // 笔槽与白板笔
  const tray = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.035, 0.09), materials.silver);
  tray.position.set(0, -0.7, 0.06);
  whiteboard.add(tray);
  const mkColors = [0xd8443f, 0x1f6fd0, 0x1f8a4c];
  mkColors.forEach((c, i) => {
    const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 10), new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }));
    pen.rotation.z = Math.PI / 2;
    pen.position.set(-0.25 + i * 0.2, -0.675, 0.085);
    whiteboard.add(pen);
  });
  whiteboard.rotation.y = -Math.PI / 2;
  whiteboard.position.set(ROOM.width / 2 - 0.055, 1.78, 1.15);
  group.add(whiteboard);

  // 门（右墙靠前）
  const door = new THREE.Group();
  const doorPanel = new THREE.Mesh(new RoundedBoxGeometry(1.0, 2.06, 0.05, 2, 0.01), new THREE.MeshStandardMaterial({ color: 0x40536b, roughness: 0.55, metalness: 0.15 }));
  doorPanel.position.y = 1.03;
  door.add(doorPanel);
  const doorInset = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.62, 0.01), new THREE.MeshStandardMaterial({ color: 0x374a60, roughness: 0.5, metalness: 0.2 }));
  doorInset.position.set(0, 1.5, 0.03);
  door.add(doorInset);
  const doorInset2 = doorInset.clone();
  doorInset2.position.y = 0.62;
  door.add(doorInset2);
  const handle = new THREE.Mesh(new RoundedBoxGeometry(0.04, 0.16, 0.06, 2, 0.012), materials.silver);
  handle.position.set(-0.36, 1.02, 0.05);
  door.add(handle);
  // 门框
  const doorFrameMat = materials.whiteFrame;
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.08, 0.08), doorFrameMat);
  frameTop.position.y = 2.1;
  door.add(frameTop);
  for (const x of [-0.55, 0.55]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.12, 0.08), doorFrameMat);
    jamb.position.set(x, 1.06, 0);
    door.add(jamb);
  }
  door.rotation.y = -Math.PI / 2;
  door.position.set(ROOM.width / 2 - 0.04, 0, 3.15);
  group.add(door);

  /* ---------- 工作台、椅子 ---------- */
  for (const t of TABLES) group.add(buildTable(t, materials));

  for (const [x, z, rot] of [
    [-2.32, -1.85, 0.25],
    [2.32, -1.85, -0.25],
  ]) {
    const chair = buildChair(materials);
    chair.position.set(x, 0, z);
    chair.rotation.y = rot;
    group.add(chair);
  }

  /* ---------- 服务器机柜装饰（位于工作台之间的墙角） ---------- */
  for (const [x, seed] of [
    [-2.27, 3],
    [2.27, 9],
  ]) {
    const rack = buildRack(seed, materials, rackLeds, glowTex);
    rack.position.set(x, 0, -3.78);
    group.add(rack);
  }

  /* ---------- 绿植 ---------- */
  const plant = buildPlant(materials);
  plant.position.set(-6.05, 0, 3.55);
  group.add(plant);

  // 门边灭火器（红）
  const ext = new THREE.Group();
  const extBody = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 16), new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.45, metalness: 0.35 }));
  extBody.position.y = 0.21;
  extBody.castShadow = true;
  ext.add(extBody);
  const extTop = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.08, 12), materials.metalDark);
  extTop.position.y = 0.46;
  ext.add(extTop);
  const extHose = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 8, 20, Math.PI), materials.rubber);
  extHose.position.set(0.02, 0.42, 0);
  extHose.rotation.y = Math.PI / 2;
  ext.add(extHose);
  ext.position.set(5.9, 0, 3.65);
  group.add(ext);

  /* ---------- 装饰阴影（地面） ---------- */
  // 大范围环境遮挡感：沿墙根压暗
  const aoMat = new THREE.MeshBasicMaterial({ map: contactShadow.tex, transparent: true, opacity: 0.35, depthWrite: false });
  const aoBack = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.width, 0.9), aoMat);
  aoBack.rotation.x = -Math.PI / 2;
  aoBack.position.set(0, 0.006, ROOM.backZ + 0.45);
  group.add(aoBack);

  const update = (t, cameraY) => {
    // 天花在相机升到其上方时隐藏，便于俯视
    ceilingGroup.visible = cameraY < ROOM.height - 0.02;
    // 机柜 LED 呼吸闪烁
    for (let i = 0; i < rackLeds.length; i++) {
      const item = rackLeds[i];
      const phase = i * 1.7 + seedTime;
      const k = 0.55 + 0.45 * Math.abs(Math.sin(t * (1.3 + (i % 5) * 0.35) + phase));
      item.mat.emissiveIntensity = item.base * k;
      item.glow.material.opacity = 0.22 + 0.35 * k;
    }
  };
  const seedTime = 0.4;

  return {
    group,
    ceilingGroup,
    update,
    materials,
    disposables: [floorTex, woodTex, wallTex, backWallTex, ceilingTex, skyTex, bannerTex, posterTex, clockTex, glowTex, ...Object.values(materials)],
  };
}

function makeGlowTextureSafe() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
