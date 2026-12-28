/**
 * 线缆可视化：Cat5e 跳线的曲线建模（自然下垂 + 两端水晶头）。
 * 端口世界坐标由 scene 提供；报文动画会复用同一条曲线。
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CABLE_COLORS } from '../core/topology.js';

const PLUG_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0xd9dfe6,
  roughness: 0.3,
  metalness: 0.1,
  transparent: true,
  opacity: 0.88,
});

// 不可见但可拾取的粗管，方便点选细线缆
const CABLE_HIT_MATERIAL = new THREE.MeshBasicMaterial({
  transparent: true,
  opacity: 0,
  depthWrite: false,
  colorWrite: false,
});

export class CableManager {
  /**
   * @param {THREE.Scene} scene
   * @param {(deviceId:string, portId:string)=>{position:THREE.Vector3, normal:THREE.Vector3}} getPortWorld
   */
  constructor(scene, getPortWorld) {
    this.scene = scene;
    this.getPortWorld = getPortWorld;
    this.parent = new THREE.Group();
    this.parent.name = 'cables';
    scene.add(this.parent);
    this.cables = new Map(); // linkId -> { group, curve, tube, material, baseColor }
    this.selectedId = null;
    this.colorIndex = 0;
  }

  /**
   * 重建全部线缆（拓扑连线变化后调用）。
   * @param {object} topo
   */
  rebuild(topo) {
    this.dispose();
    topo.links.forEach((link, index) => {
      const a = this.getPortWorld(link.a.deviceId, link.a.portId);
      const b = this.getPortWorld(link.b.deviceId, link.b.portId);
      if (!a || !b) return;
      const curve = makeCableCurve(a.position, a.normal, b.position, b.normal);
      const color = link.color || CABLE_COLORS[index % CABLE_COLORS.length];
      const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(color),
        roughness: 0.4,
        metalness: 0.05,
        envMapIntensity: 0.6,
      });
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.0085, 8, false), material);
      tube.castShadow = true;
      tube.receiveShadow = true;
      tube.userData.linkId = link.id;

      const group = new THREE.Group();
      group.add(tube);
      // 加粗的透明拾取管（方便点选线缆）
      const hitTube = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.032, 6, false), CABLE_HIT_MATERIAL);
      hitTube.userData.linkId = link.id;
      group.add(hitTube);
      // 两端水晶头
      for (const [p, n] of [
        [a.position, a.normal],
        [b.position, b.normal],
      ]) {
        const plug = new THREE.Mesh(new RoundedBoxGeometry(0.034, 0.026, 0.046, 2, 0.006), PLUG_MATERIAL);
        plug.position.copy(p).addScaledVector(n, 0.016);
        plug.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
        plug.castShadow = true;
        plug.userData.linkId = link.id;
        group.add(plug);
        // 网线护套
        const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.05, 8), material);
        boot.position.copy(p).addScaledVector(n, 0.05);
        boot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
        boot.userData.linkId = link.id;
        group.add(boot);
      }
      this.parent.add(group);
      this.cables.set(link.id, { group, curve, tube, material, baseColor: color, link });
    });
    if (this.selectedId) this.setSelected(this.selectedId);
  }

  getCurve(linkId) {
    return this.cables.get(linkId)?.curve || null;
  }

  getTube(linkId) {
    return this.cables.get(linkId)?.tube || null;
  }

  setSelected(linkId) {
    this.selectedId = linkId;
    for (const [id, c] of this.cables) {
      if (id === linkId) {
        c.material.emissive.set(0x2ea8ff);
        c.material.emissiveIntensity = 0.55;
      } else if (c.material.emissive.getHex() === 0x2ea8ff) {
        c.material.emissive.set(0x000000);
        c.material.emissiveIntensity = 0;
      }
    }
  }

  /** 报文动画期间让线缆发光 */
  pulse(linkId, colorHex) {
    const c = this.cables.get(linkId);
    if (!c) return;
    c.material.emissive.set(colorHex);
    c.material.emissiveIntensity = 0.38;
  }

  clearPulse(linkId) {
    if (linkId === this.selectedId) return;
    const c = this.cables.get(linkId);
    if (!c) return;
    c.material.emissive.set(0x000000);
    c.material.emissiveIntensity = 0;
  }

  dispose() {
    for (const c of this.cables.values()) {
      c.group.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          if (o.material !== PLUG_MATERIAL && o.material !== CABLE_HIT_MATERIAL) o.material.dispose();
        }
      });
      this.parent.remove(c.group);
    }
    this.cables.clear();
    this.selectedId = null;
  }
}

/**
 * 生成跳线曲线：两端先沿端口法线（+z）伸出，再自然下垂；
 * 长线在下垂时不低于桌面，避免穿过桌子。
 */
export function makeCableCurve(p0, n0, p1, n1) {
  const dist = p0.distanceTo(p1);
  const out = 0.14 + Math.min(0.16, dist * 0.05);
  const start = p0.clone().addScaledVector(n0, 0.012);
  const end = p1.clone().addScaledVector(n1, 0.012);
  const a = start.clone().addScaledVector(n0, out);
  const b = end.clone().addScaledVector(n1, out);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const sag = Math.min(0.34, 0.09 + dist * 0.075);
  mid.y = Math.max(0.795, mid.y - sag);
  // 同端较长时稍微向 +z 鼓出，更接近真实跳线
  mid.z += Math.min(0.1, dist * 0.02);
  const points = [start, a, mid, b, end];
  return new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);
}
