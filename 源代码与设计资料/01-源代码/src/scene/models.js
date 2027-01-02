/**
 * 3D 设备模型（PC / 交换机 / 路由器）。
 * 模型原点位于桌面（y = 0 为桌面），由 scene.js 摆放到 0.75m 高的工作台上。
 * 每个模型都带：
 *  - group：整个设备
 *  - ports[portId]：端口的本地坐标与朝向、指示灯、点击热区
 *  - labelAnchor：浮动标签锚点
 *  - screen：PC 屏幕的动态画布（用于实时重绘桌面/终端）
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  makeCanvas,
  makePanelTexture,
  makeKeyboardTexture,
  makeLabelTexture,
  canvasTexture,
} from './textures.js';

const S = {
  blackPlastic: new THREE.MeshStandardMaterial({ color: 0x13161b, roughness: 0.55, metalness: 0.35 }),
  softPlastic: new THREE.MeshStandardMaterial({ color: 0x1d2128, roughness: 0.7, metalness: 0.15 }),
  metalDark: new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.36, metalness: 0.82 }),
  silver: new THREE.MeshStandardMaterial({ color: 0xaab2bc, roughness: 0.34, metalness: 0.86 }),
  bezel: new THREE.MeshStandardMaterial({ color: 0x0d0f12, roughness: 0.4, metalness: 0.4 }),
  portDark: new THREE.MeshStandardMaterial({ color: 0x0a0c0e, roughness: 0.65, metalness: 0.25 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.95, metalness: 0.0 }),
};

let sharedHitMaterial = null;
function hitMaterial() {
  if (!sharedHitMaterial) {
    sharedHitMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });
  }
  return sharedHitMaterial;
}

function makeLed(onColor = 0x39f07f) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1a1f26,
    emissive: onColor,
    emissiveIntensity: 0.18,
    roughness: 0.4,
    metalness: 0.1,
  });
  return { mat, onColor };
}

function addFeet(group, xs, zs, radius = 0.012, height = 0.008) {
  const geo = new THREE.CylinderGeometry(radius, radius, height, 12);
  for (const x of xs) {
    for (const z of zs) {
      const m = new THREE.Mesh(geo, S.rubber);
      m.position.set(x, height / 2, z);
      m.castShadow = true;
      group.add(m);
    }
  }
}

function makeHitBox(group, deviceId, portId, position, size = [0.06, 0.05, 0.06]) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), hitMaterial());
  mesh.position.copy(position);
  mesh.userData.portHit = { deviceId, portId };
  group.add(mesh);
  return mesh;
}

function makeKeyboard() {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.40, 0.012, 0.14, 3, 0.005), S.softPlastic);
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);
  const keysTex = makeKeyboardTexture();
  const keysMat = new THREE.MeshStandardMaterial({ map: keysTex, roughness: 0.72, metalness: 0.05 });
  const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.385, 0.128), keysMat);
  keys.rotation.x = -Math.PI / 2;
  keys.position.y = 0.0072;
  group.add(keys);
  return { group, textures: [keysTex], materials: [keysMat] };
}

function makeMouse() {
  const m = new THREE.Mesh(new RoundedBoxGeometry(0.055, 0.026, 0.09, 4, 0.011), S.softPlastic);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/* ------------------------------------------------------------------ */
/* PC                                                                   */
/* ------------------------------------------------------------------ */

export function buildPcModel(dev) {
  const group = new THREE.Group();
  group.userData.deviceId = dev.id;
  group.userData.deviceType = 'pc';
  const disposables = { textures: [], materials: [], geometries: [] };

  // ---------- 显示器 ----------
  const monitor = new THREE.Group();
  monitor.position.set(-0.18, 0, -0.02);
  monitor.rotation.x = -0.05;
  group.add(monitor);

  const bezel = new THREE.Mesh(new RoundedBoxGeometry(0.58, 0.37, 0.032, 4, 0.012), S.bezel);
  bezel.position.y = 0.42;
  bezel.castShadow = true;
  monitor.add(bezel);

  const screenCanvas = makeCanvas(640, 360);
  const screenTexture = canvasTexture(screenCanvas, { repeatX: 1, repeatY: 1, anisotropy: 8 });
  // 注意：CanvasTexture 默认 repeat 锁定由材质决定；屏幕不重复
  screenTexture.wrapS = THREE.ClampToEdgeWrapping;
  screenTexture.wrapT = THREE.ClampToEdgeWrapping;
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.545, 0.318), screenMat);
  screen.position.set(0, 0.42, 0.0175);
  monitor.add(screen);
  disposables.textures.push(screenTexture);
  disposables.materials.push(screenMat);

  const neck = new THREE.Mesh(new RoundedBoxGeometry(0.055, 0.21, 0.05, 3, 0.012), S.blackPlastic);
  neck.position.set(0, 0.125, -0.035);
  neck.castShadow = true;
  monitor.add(neck);

  const base = new THREE.Mesh(new RoundedBoxGeometry(0.30, 0.018, 0.20, 3, 0.008), S.blackPlastic);
  base.position.set(0, 0.009, -0.01);
  base.castShadow = true;
  base.receiveShadow = true;
  monitor.add(base);

  const monitorLed = makeLed(0x38bdf8);
  monitorLed.mat.emissiveIntensity = 1.1;
  const mLed = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.004, 0.004), monitorLed.mat);
  mLed.position.set(0, 0.244, 0.0175);
  monitor.add(mLed);

  // ---------- 主机 ----------
  const tower = new THREE.Group();
  tower.position.set(0.27, 0, -0.04);
  group.add(tower);

  const towerBody = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.44, 0.42, 4, 0.014), S.blackPlastic);
  towerBody.position.y = 0.22;
  towerBody.castShadow = true;
  towerBody.receiveShadow = true;
  tower.add(towerBody);

  // 前面板丝印（标题 + eth0 位置）
  const panelTex = makePanelTexture({
    title: dev.name,
    subtitle: 'NETLAB WS-1',
    portLabels: [{ text: 'eth0', xFrac: 0.5 }],
    height: 192,
  });
  disposables.textures.push(panelTex);
  const panelMat = new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.5, metalness: 0.35 });
  disposables.materials.push(panelMat);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.168, 0.40), panelMat);
  panel.position.set(0, 0.22, 0.2112);
  tower.add(panel);

  // 电源灯 / 指示灯
  const powerLed = makeLed(0x38d6ff);
  powerLed.mat.emissiveIntensity = 1.6;
  const pLed = new THREE.Mesh(new THREE.CircleGeometry(0.009, 16), powerLed.mat);
  pLed.position.set(-0.045, 0.36, 0.212);
  tower.add(pLed);

  // eth0 网口（模型局部坐标：主机中心 x=0.27, y=0.07, z 前面）
  const portLocal = new THREE.Vector3(0.27, 0.07, 0.2145);
  const portJack = new THREE.Mesh(new RoundedBoxGeometry(0.032, 0.024, 0.012, 2, 0.003), S.silver);
  portJack.position.set(portLocal.x, portLocal.y, portLocal.z);
  tower.parent.add(portJack);
  const portHole = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.014, 0.014), S.portDark);
  portHole.position.set(portLocal.x, portLocal.y - 0.001, portLocal.z + 0.002);
  group.add(portHole);

  const ethLed = makeLed(0x39f07f);
  const ledMesh = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.005, 0.004), ethLed.mat);
  ledMesh.position.set(portLocal.x - 0.026, portLocal.y + 0.016, portLocal.z + 0.003);
  group.add(ledMesh);

  const hit = makeHitBox(group, dev.id, 'eth0', new THREE.Vector3(portLocal.x, portLocal.y, portLocal.z + 0.02), [0.065, 0.06, 0.06]);

  // ---------- 键盘 / 鼠标 ----------
  const kb = makeKeyboard();
  kb.group.position.set(-0.13, 0.007, 0.27);
  group.add(kb.group);
  disposables.textures.push(...kb.textures);
  disposables.materials.push(...kb.materials);
  const mouse = makeMouse();
  mouse.position.set(0.13, 0.014, 0.27);
  group.add(mouse);

  return {
    group,
    deviceId: dev.id,
    type: 'pc',
    labelAnchor: new THREE.Vector3(0, 0.84, 0),
    ports: {
      eth0: {
        local: portLocal.clone(),
        normal: new THREE.Vector3(0, 0, 1),
        led: ethLed,
        ledMesh,
        hit,
      },
    },
    screen: { canvas: screenCanvas, texture: screenTexture },
    powerLed: { ...powerLed, mesh: pLed },
    disposables,
  };
}

/* ------------------------------------------------------------------ */
/* 交换机                                                               */
/* ------------------------------------------------------------------ */

export function buildSwitchModel(dev) {
  const group = new THREE.Group();
  group.userData.deviceId = dev.id;
  group.userData.deviceType = 'switch';
  const disposables = { textures: [], materials: [], geometries: [] };
  trackGeom(group, disposables);

  addFeet(group, [-0.21, 0.21], [-0.1, 0.1], 0.013, 0.008);

  const body = new THREE.Mesh(new RoundedBoxGeometry(0.50, 0.05, 0.28, 4, 0.012), S.metalDark);
  body.position.y = 0.033;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // 顶部散热格栅（细节）
  const ventMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.7, metalness: 0.3 });
  disposables.materials.push(ventMat);
  for (let i = 0; i < 10; i++) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.002, 0.2), ventMat);
    vent.position.set(-0.2 + i * 0.045, 0.0585, 0.0);
    group.add(vent);
  }

  const portCount = 8;
  const portX = Array.from({ length: portCount }, (_, i) => -0.168 + i * 0.048);
  const panelLabels = portX.map((x, i) => ({
    text: String(i + 1),
    xFrac: (x + 0.2425) / 0.485,
  }));
  const panelTex = makePanelTexture({
    title: dev.name,
    subtitle: 'NETLAB SW-8T',
    portLabels: panelLabels,
    height: 160,
  });
  disposables.textures.push(panelTex);
  const panelMat = new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.42, metalness: 0.5 });
  disposables.materials.push(panelMat);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.485, 0.042), panelMat);
  panel.position.set(0, 0.033, 0.1408);
  group.add(panel);

  const ports = {};
  portX.forEach((x, i) => {
    const portId = `fa0/${i + 1}`;
    const jack = new THREE.Mesh(new RoundedBoxGeometry(0.030, 0.020, 0.008, 2, 0.002), S.metalDark);
    jack.position.set(x, 0.028, 0.143);
    jack.castShadow = true;
    group.add(jack);
    const hole = new THREE.Mesh(new THREE.BoxGeometry(0.021, 0.013, 0.010), S.portDark);
    hole.position.set(x, 0.027, 0.1452);
    group.add(hole);

    const led = makeLed(0x39f07f);
    const ledMesh = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.005, 0.004), led.mat);
    ledMesh.position.set(x, 0.0445, 0.1435);
    group.add(ledMesh);

    const hit = makeHitBox(group, dev.id, portId, new THREE.Vector3(x, 0.03, 0.165), [0.044, 0.05, 0.075]);
    ports[portId] = {
      local: new THREE.Vector3(x, 0.028, 0.146),
      normal: new THREE.Vector3(0, 0, 1),
      led,
      ledMesh,
      hit,
    };
  });

  // 系统指示灯
  const sysLed = makeLed(0x38bdf8);
  sysLed.mat.emissiveIntensity = 1.3;
  const sysLedMesh = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.006, 0.004), sysLed.mat);
  sysLedMesh.position.set(0.208, 0.026, 0.1412);
  group.add(sysLedMesh);

  return {
    group,
    deviceId: dev.id,
    type: 'switch',
    labelAnchor: new THREE.Vector3(0, 0.41, 0),
    ports,
    powerLed: { ...sysLed, mesh: sysLedMesh },
    disposables,
  };
}

/* ------------------------------------------------------------------ */
/* 路由器                                                               */
/* ------------------------------------------------------------------ */

export function buildRouterModel(dev) {
  const group = new THREE.Group();
  group.userData.deviceId = dev.id;
  group.userData.deviceType = 'router';
  const disposables = { textures: [], materials: [], geometries: [] };
  trackGeom(group, disposables);

  addFeet(group, [-0.18, 0.18], [-0.11, 0.11], 0.013, 0.008);

  const body = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.07, 0.30, 4, 0.014), S.blackPlastic);
  body.position.y = 0.043;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const portX = [-0.12, 0, 0.12];
  const names = ['G0/0', 'G0/1', 'G0/2'];
  const panelLabels = portX.map((x, i) => ({ text: names[i], xFrac: (x + 0.2125) / 0.425 }));
  const panelTex = makePanelTexture({
    title: dev.name,
    subtitle: 'NETLAB RT-4331',
    portLabels: panelLabels,
    height: 160,
  });
  disposables.textures.push(panelTex);
  const panelMat = new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.45, metalness: 0.45 });
  disposables.materials.push(panelMat);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.425, 0.060), panelMat);
  panel.position.set(0, 0.043, 0.1508);
  group.add(panel);

  const ports = {};
  portX.forEach((x, i) => {
    const portId = `g0/${i}`;
    const jack = new THREE.Mesh(new RoundedBoxGeometry(0.034, 0.022, 0.008, 2, 0.002), S.metalDark);
    jack.position.set(x, 0.038, 0.153);
    jack.castShadow = true;
    group.add(jack);
    const hole = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.014, 0.010), S.portDark);
    hole.position.set(x, 0.037, 0.1552);
    group.add(hole);

    const led = makeLed(0x39f07f);
    const ledMesh = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.005, 0.004), led.mat);
    ledMesh.position.set(x, 0.0575, 0.153);
    group.add(ledMesh);

    const hit = makeHitBox(group, dev.id, portId, new THREE.Vector3(x, 0.04, 0.175), [0.06, 0.055, 0.08]);
    ports[portId] = {
      local: new THREE.Vector3(x, 0.038, 0.156),
      normal: new THREE.Vector3(0, 0, 1),
      led,
      ledMesh,
      hit,
    };
  });

  // 天线
  const antennaMat = S.blackPlastic;
  [-0.17, 0.17].forEach((x, i) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.078, -0.115);
    pivot.rotation.z = i === 0 ? 0.22 : -0.22;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0075, 0.24, 10), antennaMat);
    rod.position.y = 0.12;
    rod.castShadow = true;
    pivot.add(rod);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 10), antennaMat);
    tip.position.y = 0.242;
    pivot.add(tip);
    group.add(pivot);
  });

  // 电源/状态灯
  const sysLed = makeLed(0x38bdf8);
  sysLed.mat.emissiveIntensity = 1.3;
  const sysLedMesh = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.006, 0.004), sysLed.mat);
  sysLedMesh.position.set(0.185, 0.036, 0.153);
  group.add(sysLedMesh);

  return {
    group,
    deviceId: dev.id,
    type: 'router',
    labelAnchor: new THREE.Vector3(0, 0.62, 0),
    ports,
    powerLed: { ...sysLed, mesh: sysLedMesh },
    disposables,
  };
}

function trackGeom(group, disposables) {
  group.traverse((o) => {
    if (o.isMesh && o.geometry && !o.geometry.userData.__shared) {
      // 只记录模型自建的几何体（共享的简单几何体影响很小，统一记录也无妨）
      disposables.geometries.push(o.geometry);
    }
  });
}

/**
 * 按设备类型构建模型。
 * @param {object} dev
 */
export function buildDeviceModel(dev) {
  if (dev.type === 'pc') return buildPcModel(dev);
  if (dev.type === 'switch') return buildSwitchModel(dev);
  if (dev.type === 'router') return buildRouterModel(dev);
  throw new Error(`未知设备类型：${dev.type}`);
}

/** 创建一个可复用的设备标签 Sprite；返回 sprite 与更新函数 */
export function makeLabelSprite(anchorY = 0) {
  const canvas = makeCanvas(512, 150);
  const texture = canvasTexture(canvas, { repeatX: 1, repeatY: 1, anisotropy: 8 });
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const sprite = new THREE.Sprite(material);
  const aspect = 512 / 150;
  const h = 0.19;
  sprite.scale.set(h * aspect, h, 1);
  sprite.position.y = anchorY;
  sprite.renderOrder = 5;

  /** 重绘标签内容（标题 + 副标题） */
  const update = (title, subtitle, accent = '#38bdf8') => {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(8, 14, 24, 0.80)';
    ctx.beginPath();
    ctx.roundRect(6, 6, canvas.width - 12, canvas.height - 12, 30);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120, 190, 255, 0.40)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(18, 28, 8, canvas.height - 56, 4);
    ctx.fill();
    ctx.fillStyle = '#f3f8ff';
    ctx.font = '800 56px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(title, 46, subtitle ? 58 : 76);
    if (subtitle) {
      ctx.fillStyle = '#a8bdd4';
      ctx.font = '500 32px Consolas, "Cascadia Mono", monospace';
      const clipped = subtitle.length > 26 ? subtitle.slice(0, 25) + '…' : subtitle;
      ctx.fillText(clipped, 46, 108);
    }
    texture.needsUpdate = true;
  };
  return { sprite, update, texture, material };
}

export { makeLabelTexture };
