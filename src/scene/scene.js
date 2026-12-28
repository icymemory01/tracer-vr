/**
 * 3D 场景管理器：渲染器 / 相机 / 灯光 / 房间 / 设备 / 线缆 / 报文动画 / 拾取交互。
 * UI 通过回调与它解耦：
 *   onSelectDevice(deviceId|null)、onSelectLink(linkId|null)、
 *   onPortClick(deviceId, portId)、onCableDeviceTap(deviceId)（触屏连线：点设备弹端口选择器）、
 *   onHover(info|null, clientX, clientY)
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  getDevice,
  hasCable,
  getLinkAt,
  otherEnd,
  portLabel,
} from '../core/topology.js';
import { parseMask } from '../core/ip.js';
import { buildRoom, ROOM, TABLES } from './room.js';
import { buildDeviceModel, makeLabelSprite } from './models.js';
import { CableManager } from './cables.js';
import { PacketPlayer } from './packets.js';
import { drawPcScreen } from './screens.js';
import { makeGlowTexture, makeMarkerTexture } from './textures.js';

const DESK_Y = ROOM.deskY;
const VIEW_OVERVIEW = { pos: new THREE.Vector3(0.35, 2.55, 4.05), target: new THREE.Vector3(0, 0.95, -2.45) };
const VIEW_TOP = { pos: new THREE.Vector3(0.0, 5.6, 0.9), target: new THREE.Vector3(0, 0.75, -2.9) };

const RING_SCALE = {
  pc: [0.92, 0.82],
  switch: [0.64, 0.52],
  router: [0.62, 0.54],
};

export class Scene3D {
  constructor() {
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.controls = null;
    this.callbacks = {};
    this.models = new Map(); // deviceId -> model
    this.labels = new Map();
    this.markers = new Map(); // `${deviceId}|${portId}` -> {sprite, material, baseColor}
    this.topo = null;
    this.mode = 'select';
    this.cableFrom = null;
    this.selectedDeviceId = null;
    this.selectedLinkId = null;
    this.tween = null;
    this.ledFlash = new Map();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.down = null;
    this.hoverInfo = null;
    this.time = 0;
    this.raf = 0;
    this.clock = new THREE.Clock();
    this.glowTex = null;
    this.room = null;
    this.initialized = false;
  }

  init(container, callbacks = {}) {
    if (this.initialized) return;
    this.initialized = true;
    this.container = container;
    this.callbacks = callbacks;
    // 触屏 / 窄屏设备：降低渲染负载，并启用触屏专用交互（端口选择器、大点击热区）
    this.coarse = isCoarsePointer();

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.coarse ? 1.6 : 2));
    renderer.setSize(container.clientWidth || 960, container.clientHeight || 600);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // 移动端/触屏屏幕亮度普遍偏高，降低曝光避免过曝与“烧白”
    renderer.toneMappingExposure = this.coarse ? 0.88 : 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.style.outline = 'none';
    container.appendChild(canvas);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080c12);
    this.scene = scene;

    // 环境反射（PMREM）：让金属与桌面呈现真实的高光
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.42;
    pmrem.dispose();

    // 相机与控制器
    const initAspect = (container.clientWidth || 960) / (container.clientHeight || 600);
    const camera = new THREE.PerspectiveCamera(this.fovForAspect(initAspect), initAspect, 0.05, 80);
    camera.position.copy(VIEW_OVERVIEW.pos);
    this.camera = camera;
    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(VIEW_OVERVIEW.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.8;
    controls.panSpeed = 0.7;
    controls.minDistance = 0.55;
    controls.maxDistance = this.coarse ? 12.5 : 10.5;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.minAzimuthAngle = -0.98;
    controls.maxAzimuthAngle = 0.98;
    controls.target.set(VIEW_OVERVIEW.target.x, VIEW_OVERVIEW.target.y, VIEW_OVERVIEW.target.z);
    controls.update();
    this.controls = controls;

    // 灯光
    const hemi = new THREE.HemisphereLight(0xdcebff, 0x3c3a35, 0.48);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff0da, 2.05);
    key.position.set(-5.5, 6.6, 4.6);
    key.target.position.set(0, 0.6, -2.0);
    key.castShadow = true;
    key.shadow.mapSize.set(this.coarse ? 1024 : 2048, this.coarse ? 1024 : 2048);
    key.shadow.camera.left = -7.6;
    key.shadow.camera.right = 7.6;
    key.shadow.camera.top = 6.6;
    key.shadow.camera.bottom = -6.6;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 24;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.025;
    scene.add(key);
    scene.add(key.target);
    this.keyLight = key;

    // 窗侧冷色补光
    const fill = new THREE.DirectionalLight(0xbcd8ff, 0.5);
    fill.position.set(-7.5, 3.4, 1.2);
    scene.add(fill);

    // 背光轮廓光
    const rim = new THREE.DirectionalLight(0x9cc6ff, 0.3);
    rim.position.set(4.5, 3.2, -4.2);
    scene.add(rim);

    // 顶部灯盘补光（无阴影）
    for (const x of [-3.4, 3.4]) {
      const pl = new THREE.PointLight(0xfff1dc, 7.5, 9, 2);
      pl.position.set(x, 2.82, -1.4);
      scene.add(pl);
    }

    // 房间
    this.room = buildRoom(renderer);
    scene.add(this.room.group);

    // 设备层 / 线缆 / 报文 / 标记
    this.deviceLayer = new THREE.Group();
    this.deviceLayer.name = 'devices';
    scene.add(this.deviceLayer);

    this.glowTex = makeGlowTexture();
    this.markerTex = makeMarkerTexture();
    this.cables = new CableManager(scene, (deviceId, portId) => this.getPortWorld(deviceId, portId));
    this.packets = new PacketPlayer(scene, {
      getPortWorld: (deviceId, portId) => this.getPortWorld(deviceId, portId),
      getCableCurve: (linkId) => this.cables.getCurve(linkId),
      onPortPulse: (deviceId, portId, colorHex) => this.flashPort(deviceId, portId, colorHex),
      onCablePulse: (linkId, colorHex) => this.cables.pulse(linkId, colorHex),
      onCablePulseClear: (linkId) => this.cables.clearPulse(linkId),
    });

    // 选中环
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x2ea8ff,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.44, 0.49, 56), ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = DESK_Y + 0.004;
    this.ring.visible = false;
    this.ring.renderOrder = 2;
    scene.add(this.ring);

    this.markerGroup = new THREE.Group();
    this.markerGroup.name = 'port-markers';
    this.markerGroup.visible = false;
    scene.add(this.markerGroup);

    // 事件
    canvas.addEventListener('pointerdown', (e) => this.handlePointerDown(e));
    canvas.addEventListener('pointerup', (e) => this.handlePointerUp(e));
    canvas.addEventListener('pointermove', (e) => this.handlePointerMove(e));
    canvas.addEventListener('pointerleave', () => {
      this.hoverInfo = null;
      this.callbacks.onHover?.(null, 0, 0);
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  /* ------------------------- 拓扑加载与刷新 ------------------------- */

  /**
   * 加载一个新场景的拓扑（重建全部设备模型与线缆）。
   * @param {object} topo
   */
  loadTopology(topo) {
    this.cancelTween();
    this.packets.cancel();
    this.topo = topo;
    this.ledFlash.clear();

    // 清理旧模型
    for (const model of this.models.values()) {
      this.deviceLayer.remove(model.group);
      disposeObject(model.group);
      if (model.screen) model.screen.texture.dispose();
      for (const mat of model.disposables?.materials || []) mat.dispose();
      for (const tex of model.disposables?.textures || []) tex.dispose();
    }
    this.models.clear();
    this.labels.clear();
    this.deviceLayer.clear();

    // 构建设备
    for (const dev of topo.devices) {
      const model = buildDeviceModel(dev);
      model.group.position.set(dev.pos.x, DESK_Y, dev.pos.z);
      model.group.rotation.y = dev.pos.rotY || 0;
      this.deviceLayer.add(model.group);
      this.models.set(dev.id, model);

      // 浮动标签
      const label = makeLabelSprite(model.labelAnchor.y);
      label.sprite.position.copy(model.labelAnchor);
      model.group.add(label.sprite);
      this.labels.set(dev.id, label);
    }
    this.scene.updateMatrixWorld(true);

    // 线缆
    this.cables.rebuild(topo);

    // 端口标记
    this.rebuildMarkers(topo);

    // 初始画面
    this.refresh(topo);
    this.applySelection();

    // 复位到全景
    this.setView('overview', true);
  }

  /** 连线变化后重建线缆并刷新（不重建设备模型） */
  updateLinks(topo) {
    this.topo = topo;
    this.cables.rebuild(topo);
    this.refresh(topo, null);
  }

  /**
   * 刷新设备视觉（标签、指示灯、PC 屏幕、选中环），不重建模型。
   * @param {object} topo
   * @param {object|null} [lastPing]
   */
  refresh(topo, lastPing = null) {
    if (!topo) return;
    this.topo = topo;
    for (const dev of topo.devices) {
      const model = this.models.get(dev.id);
      if (!model) continue;

      // 标签
      const label = this.labels.get(dev.id);
      if (label) {
        const { title, subtitle } = deviceLabel(dev);
        const accent = dev.type === 'pc' ? '#38bdf8' : dev.type === 'switch' ? '#34d399' : '#a78bfa';
        label.update(title, subtitle, accent);
      }

      // 端口 LED
      for (const port of dev.ports) {
        const info = model.ports[port.id];
        if (!info) continue;
        const key = `${dev.id}|${port.id}`;
        if (!this.ledFlash.has(key)) {
          setLed(info.led, hasCable(topo, dev.id, port.id), 0x39f07f);
        }
      }

      // PC 屏幕
      if (dev.type === 'pc' && model.screen) {
        const ping = lastPing && lastPing.from === dev.id ? lastPing.res : null;
        drawPcScreen(model.screen.canvas, {
          name: dev.name,
          ip: dev.ip,
          mask: dev.mask,
          gateway: dev.gateway,
          linkText: peerText(topo, dev, 'eth0'),
          ping,
        });
        model.screen.texture.needsUpdate = true;
      }
    }
    this.applySelection();
  }

  rebuildMarkers(topo) {
    for (const m of this.markers.values()) {
      this.markerGroup.remove(m.sprite);
      m.material.dispose();
    }
    this.markers.clear();
    for (const dev of topo.devices) {
      for (const port of dev.ports) {
        const w = this.getPortWorld(dev.id, port.id);
        if (!w) continue;
        const material = new THREE.SpriteMaterial({
          map: this.markerTex,
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
          depthTest: false,
        });
        const sprite = new THREE.Sprite(material);
        const s0 = this.coarse ? 0.16 : 0.13;
        sprite.scale.set(s0, s0, 1);
        sprite.position.copy(w.position).addScaledVector(w.normal, 0.055);
        sprite.renderOrder = 30;
        this.markerGroup.add(sprite);
        this.markers.set(`${dev.id}|${port.id}`, { sprite, material, deviceId: dev.id, portId: port.id });
      }
    }
    this.applyMarkerHighlight();
  }

  applyMarkerHighlight() {
    const fromKey = this.cableFrom ? `${this.cableFrom.deviceId}|${this.cableFrom.portId}` : null;
    const base = this.coarse ? 0.16 : 0.13;
    const hi = this.coarse ? 0.24 : 0.2;
    for (const [key, m] of this.markers) {
      if (key === fromKey) {
        m.material.color.set(0xffb648);
        m.material.opacity = 1;
        m.sprite.scale.set(hi, hi, 1);
      } else {
        m.material.color.set(0x38bdf8);
        m.material.opacity = 0.92;
        m.sprite.scale.set(base, base, 1);
      }
    }
  }

  setMode(mode) {
    this.mode = mode;
    this.markerGroup.visible = mode === 'cable';
    if (mode !== 'cable') {
      this.cableFrom = null;
      this.applyMarkerHighlight();
    }
    if (this.renderer) {
      this.renderer.domElement.style.cursor = mode === 'cable' ? 'crosshair' : 'default';
    }
  }

  setCableFrom(port) {
    this.cableFrom = port;
    this.applyMarkerHighlight();
  }

  setSelection(deviceId, linkId) {
    this.selectedDeviceId = deviceId;
    this.selectedLinkId = linkId;
    this.applySelection();
  }

  applySelection() {
    const dev = this.selectedDeviceId && this.topo ? getDevice(this.topo, this.selectedDeviceId) : null;
    if (dev && this.ring) {
      const sc = RING_SCALE[dev.type] || [1, 1];
      this.ring.position.set(dev.pos.x, DESK_Y + 0.004, dev.pos.z);
      this.ring.scale.set(sc[0], 1, sc[1]);
      this.ring.visible = true;
    } else if (this.ring) {
      this.ring.visible = false;
    }
    this.cables?.setSelected(this.selectedLinkId);
  }

  /* ------------------------- 坐标与拾取 ------------------------- */

  getPortWorld(deviceId, portId) {
    const model = this.models.get(deviceId);
    if (!model) return null;
    const p = model.ports[portId];
    if (!p) return null;
    model.group.updateWorldMatrix(true, false);
    const position = model.group.localToWorld(p.local.clone());
    const normal = p.normal.clone().transformDirection(model.group.matrixWorld).normalize();
    return { position, normal };
  }

  setRayFromEvent(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  pickDevice() {
    if (!this.topo) return null;
    const hits = this.raycaster.intersectObjects(this.deviceLayer.children, true);
    for (const hit of hits) {
      if (!hit.object.isMesh) continue;
      // 找到带 deviceId 的祖先（模型 group）
      let o = hit.object;
      while (o && o.userData.deviceId === undefined) o = o.parent;
      if (!o) continue;
      const portHit = hit.object.userData.portHit || null;
      return {
        deviceId: o.userData.deviceId,
        portHit,
        point: hit.point,
      };
    }
    return null;
  }

  pickCable() {
    if (!this.topo) return null;
    const hits = this.raycaster.intersectObjects([this.cables.parent], true);
    for (const hit of hits) {
      if (!hit.object.isMesh) continue;
      let linkId = hit.object.userData.linkId;
      let o = hit.object;
      while (!linkId && o) {
        linkId = o.userData.linkId;
        o = o.parent;
      }
      if (linkId) return { linkId, point: hit.point };
    }
    return null;
  }

  handlePointerMove(e) {
    if (!this.renderer) return;
    // 触屏没有悬停：拖动/点按时不要弹出悬停提示
    if (e.pointerType === 'touch') {
      if (this.hoverInfo) {
        this.hoverInfo = null;
        this.callbacks.onHover?.(null, 0, 0);
      }
      return;
    }
    this.setRayFromEvent(e);
    const devHit = this.pickDevice();
    let info = null;
    if (this.mode === 'cable') {
      if (devHit) {
        if (devHit.portHit) {
          info = { type: 'port', deviceId: devHit.portHit.deviceId, portId: devHit.portHit.portId };
        } else {
          info = { type: 'device', deviceId: devHit.deviceId };
        }
      }
    } else {
      if (devHit) {
        if (devHit.portHit) {
          info = { type: 'port', deviceId: devHit.portHit.deviceId, portId: devHit.portHit.portId, passive: true };
        } else {
          info = { type: 'device', deviceId: devHit.deviceId };
        }
      } else {
        const cable = this.pickCable();
        if (cable) info = { type: 'link', linkId: cable.linkId };
      }
    }
    this.hoverInfo = info;
    const canvas = this.renderer.domElement;
    if (this.mode === 'cable') {
      canvas.style.cursor = info?.type === 'port' ? 'crosshair' : 'default';
    } else {
      canvas.style.cursor = info ? 'pointer' : 'default';
    }
    this.callbacks.onHover?.(info, e.clientX, e.clientY);
  }

  handlePointerDown(e) {
    if (e.pointerType !== 'touch' && e.button !== 0) return;
    this.down = { x: e.clientX, y: e.clientY, pointerType: e.pointerType || 'mouse' };
  }

  /** 触屏：按屏幕空间距离找最近的设备（方便手指点选较小的设备） */
  pickDeviceNear(clientX, clientY, maxPx = 56) {
    if (!this.topo || !this.renderer) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    let best = null;
    let bestD = maxPx * maxPx;
    for (const dev of this.topo.devices) {
      const centerY = DESK_Y + (dev.type === 'pc' ? 0.42 : dev.type === 'switch' ? 0.06 : 0.12);
      const p = new THREE.Vector3(dev.pos.x, centerY, dev.pos.z).project(this.camera);
      if (p.z > 1 || p.z < -1) continue;
      const sx = rect.left + (p.x * 0.5 + 0.5) * rect.width;
      const sy = rect.top + (-p.y * 0.5 + 0.5) * rect.height;
      const d = (sx - clientX) ** 2 + (sy - clientY) ** 2;
      if (d < bestD) {
        bestD = d;
        best = { deviceId: dev.id };
      }
    }
    return best;
  }

  handlePointerUp(e) {
    if (!this.down) return;
    if (e.pointerType !== 'touch' && e.button !== 0) return;
    const dx = e.clientX - this.down.x;
    const dy = e.clientY - this.down.y;
    const pt = this.down.pointerType;
    this.down = null;
    const threshold = pt === 'touch' ? 144 : 36; // 触屏允许 12px 抖动，鼠标 6px
    if (dx * dx + dy * dy > threshold) return; // 拖动旋转，不算点击
    if (!this.topo) return;
    this.setRayFromEvent(e);
    const devHit = this.pickDevice();
    const isTouch = pt === 'touch' || e.pointerType === 'touch';

    if (this.mode === 'cable') {
      if (isTouch) {
        // 触屏连线：直接点中 3D 端口热区则用该端口；否则点设备打开端口选择器（避免手指点不中小端口）
        if (devHit?.portHit) {
          this.callbacks.onPortClick?.(devHit.portHit.deviceId, devHit.portHit.portId);
          return;
        }
        const devId = devHit?.deviceId || this.pickDeviceNear(e.clientX, e.clientY, 68)?.deviceId;
        if (devId) this.callbacks.onCableDeviceTap?.(devId);
        return;
      }
      if (devHit?.portHit) {
        this.callbacks.onPortClick?.(devHit.portHit.deviceId, devHit.portHit.portId);
        return;
      }
      if (devHit) {
        this.callbacks.onSelectDevice?.(devHit.deviceId);
        return;
      }
      return;
    }

    if (isTouch && !devHit) {
      const near = this.pickDeviceNear(e.clientX, e.clientY, 60);
      if (near) {
        this.callbacks.onSelectDevice?.(near.deviceId);
        return;
      }
    } else if (devHit) {
      this.callbacks.onSelectDevice?.(devHit.deviceId);
      return;
    }
    const cable = this.pickCable();
    if (cable) {
      this.callbacks.onSelectLink?.(cable.linkId);
      return;
    }
    this.callbacks.onSelectDevice?.(null);
  }

  /* ------------------------- 相机 ------------------------- */

  /** 竖屏/窄屏时增大视角，保证在窄画面里也能看到整个机房 */
  fovForAspect(aspect) {
    if (aspect < 0.9) return 64;
    return this.coarse ? 52 : 44;
  }

  /** 根据当前拓扑与视口宽高比计算“全景”机位，保证本场景所有设备都在画面内 */
  computeOverview() {
    if (!this.topo) return { pos: VIEW_OVERVIEW.pos.clone(), target: VIEW_OVERVIEW.target.clone() };
    const xs = this.topo.devices.map((d) => d.pos.x);
    const zs = this.topo.devices.map((d) => d.pos.z);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    const spanX = maxX - minX;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const aspect = (this.container?.clientWidth || 960) / (this.container?.clientHeight || 600) || 1.6;
    const narrow = aspect < 0.9;
    const fov = THREE.MathUtils.degToRad(this.camera?.fov || 44);
    const needW = spanX + (narrow ? 2.8 : 3.9);
    let dist = needW / (2 * Math.tan(fov / 2) * aspect);
    dist = THREE.MathUtils.clamp(dist, this.coarse ? 4.5 : 6.0, this.coarse ? 12.2 : 10.2);
    const dir = (narrow ? new THREE.Vector3(0.03, 0.24, 0.97) : new THREE.Vector3(0.035, 0.25, 0.968)).normalize();
    const target = new THREE.Vector3(cx, 1.0, cz - 0.1);
    const pos = target.clone().addScaledVector(dir, dist);
    return { pos, target };
  }

  setView(name = 'overview', instant = false) {
    const v = name === 'top' ? VIEW_TOP : this.computeOverview();
    if (instant) {
      this.cancelTween();
      this.camera.position.copy(v.pos);
      this.controls.target.copy(v.target);
      this.controls.update();
      return;
    }
    this.moveCamera(v.pos, v.target, 0.7);
  }

  focusDevice(deviceId) {
    if (!this.topo) return;
    const dev = getDevice(this.topo, deviceId);
    if (!dev) return;
    const aspect = (this.container?.clientWidth || 960) / (this.container?.clientHeight || 600) || 1.6;
    const narrowFactor = aspect < 0.9 ? 1.2 : 1;
    const times = (dev.type === 'pc' ? 2.25 : 1.35) * narrowFactor;
    const target = new THREE.Vector3(dev.pos.x, DESK_Y + (dev.type === 'pc' ? 0.28 : 0.22), dev.pos.z);
    const pos = new THREE.Vector3(
      dev.pos.x + (dev.type === 'pc' ? -0.1 : 0.22),
      DESK_Y + (dev.type === 'pc' ? 0.82 : 0.62),
      dev.pos.z + times,
    );
    this.moveCamera(pos, target, 0.65);
  }

  moveCamera(toPos, toTarget, duration = 0.7) {
    this.cancelTween();
    this.controls.enabled = false;
    this.tween = {
      fromPos: this.camera.position.clone(),
      toPos: toPos.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: toTarget.clone(),
      t: 0,
      dur: duration,
    };
  }

  cancelTween() {
    if (this.tween) {
      this.tween = null;
      if (this.controls) this.controls.enabled = true;
    }
  }

  /* ------------------------- 报文动画 ------------------------- */

  playPing(topo, result) {
    this.packets.play(topo, result);
  }

  flashPort(deviceId, portId, colorHex) {
    const model = this.models.get(deviceId);
    const info = model?.ports?.[portId];
    if (!info) return;
    info.led.mat.emissive.set(colorHex);
    info.led.mat.emissiveIntensity = 1.8;
    this.ledFlash.set(`${deviceId}|${portId}`, this.time + 0.42);
  }

  updateLedFlash() {
    if (!this.ledFlash.size) return;
    for (const [key, until] of [...this.ledFlash]) {
      if (this.time >= until) {
        this.ledFlash.delete(key);
        const [deviceId, portId] = key.split('|');
        const model = this.models.get(deviceId);
        const info = model?.ports?.[portId];
        if (info && this.topo) {
          setLed(info.led, hasCable(this.topo, deviceId, portId), 0x39f07f);
        }
      }
    }
  }

  /* ------------------------- 渲染循环 ------------------------- */

  animate() {
    this.raf = requestAnimationFrame(() => this.animate());
    if (!this.renderer) return;
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time += dt;

    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const e = tw.t < 0.5 ? 4 * tw.t * tw.t * tw.t : 1 - Math.pow(-2 * tw.t + 2, 3) / 2;
      this.camera.position.lerpVectors(tw.fromPos, tw.toPos, e);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, e);
      this.camera.lookAt(this.controls.target);
      if (tw.t >= 1) {
        this.tween = null;
        this.controls.enabled = true;
        this.controls.update();
      }
    } else {
      this.controls.update();
    }

    // 限制观察目标不离开房间主体
    const t = this.controls.target;
    t.x = THREE.MathUtils.clamp(t.x, -5.7, 5.7);
    t.y = THREE.MathUtils.clamp(t.y, 0.3, 2.6);
    t.z = THREE.MathUtils.clamp(t.z, -3.95, 3.4);

    // 选中环呼吸
    if (this.ring.visible) {
      this.ring.material.opacity = 0.42 + 0.16 * Math.sin(this.time * 4.2);
    }
    this.room.update(this.time, this.camera.position.y);
    this.packets.update(dt);
    this.updateLedFlash();

    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    if (!this.renderer || !this.container) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = this.fovForAspect(aspect);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver?.disconnect();
    this.renderer?.dispose();
    this.renderer?.domElement?.remove();
  }
}

/* ------------------------------------------------------------------ */
/* 辅助函数                                                             */
/* ------------------------------------------------------------------ */

function isCoarsePointer() {
  try {
    if (window.matchMedia?.('(pointer: coarse)').matches) return true;
  } catch {
    /* ignore */
  }
  return (window.innerWidth || 1000) <= 900;
}

function setLed(led, on, colorHex) {
  if (!led) return;
  led.mat.emissive.set(colorHex);
  led.mat.emissiveIntensity = on ? 1.15 : 0.12;
}

function peerText(topo, dev, portId) {
  const link = getLinkAt(topo, dev.id, portId);
  if (!link) return '未连接';
  const peer = otherEnd(link, dev.id, portId);
  const pd = getDevice(topo, peer.deviceId);
  return pd ? `已连接 → ${pd.name} ${portLabel(pd, peer.portId)}` : '未连接';
}

function deviceLabel(dev) {
  if (dev.type === 'pc') {
    const m = parseMask(dev.mask);
    return { title: dev.name, subtitle: dev.ip ? `${dev.ip}${m ? `/${m.prefix}` : ''}` : '未配置 IP' };
  }
  if (dev.type === 'switch') {
    const vlans = [...new Set(dev.ports.map((p) => p.vlan))].sort((a, b) => a - b);
    return { title: dev.name, subtitle: `VLAN ${vlans.join('/')}` };
  }
  if (dev.type === 'router') {
    const ips = dev.ports.filter((p) => p.ip).map((p) => `${p.label} ${p.ip}`);
    return { title: dev.name, subtitle: ips.length ? ips.slice(0, 2).join(' · ') + (ips.length > 2 ? ' …' : '') : '未配置接口' };
  }
  return { title: dev.name, subtitle: '' };
}

function disposeObject(root) {
  root.traverse((o) => {
    if (o.isMesh) {
      o.geometry?.dispose?.();
    }
    if (o.isSprite) {
      o.material?.dispose?.();
      if (o.material?.map && o.material.map !== undefined && o.userData.ownTexture) {
        o.material.map.dispose();
      }
    }
  });
}

export { ROOM, TABLES, DESK_Y };
