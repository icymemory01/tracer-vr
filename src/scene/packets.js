/**
 * 报文动画：ping 的 ICMP 请求 / 回复沿真实路径（线缆曲线 + 交换机内部跳转）飞行。
 * 请求为青色、回复为绿色；失败时在丢包/失效位置显示红色 ✕。
 */

import * as THREE from 'three';
import { getLinkAt } from '../core/topology.js';
import { makeGlowTexture, makeXTexture, makePacketLabelTexture } from './textures.js';

const REQUEST_COLOR = 0x39d5ff;
const REPLY_COLOR = 0x5cf59a;

export class PacketPlayer {
  /**
   * @param {THREE.Scene} scene
   * @param {object} hooks
   * @param {(deviceId:string, portId:string)=>{position:THREE.Vector3, normal:THREE.Vector3}} hooks.getPortWorld
   * @param {(linkId:string)=>THREE.Curve|null} hooks.getCableCurve
   * @param {(deviceId:string, portId:string, colorHex:number)=>void} hooks.onPortPulse 端口灯闪烁
   * @param {(linkId:string, colorHex:number)=>void} hooks.onCablePulse 线缆发光
   * @param {(linkId:string)=>void} hooks.onCablePulseClear 线缆恢复
   */
  constructor(scene, hooks) {
    this.scene = scene;
    this.hooks = hooks;
    this.root = new THREE.Group();
    this.root.name = 'packets';
    scene.add(this.root);
    this.glowTex = makeGlowTexture();
    this.xTex = makeXTexture();
    this.active = null;
  }

  /**
   * 播放一次 ping 的动画。
   * @param {object} topo
   * @param {object} result ping() 返回值
   */
  play(topo, result) {
    this.cancel();
    if (!result) return;
    if (result.self) return; // 本机回环无需动画

    const run = {
      topo,
      routes: [],
      routeIndex: 0,
      wait: 0.18,
      waitingForRoute: true,
      finishedRoutes: false,
      x: null,
      done: false,
      pulsedLinks: new Set(),
      pulseColor: null,
    };

    const addRoute = (waypoints, color, label, labelColor) => {
      if (!waypoints || waypoints.length < 1) return;
      const route = this.buildRoute(topo, waypoints, color, label, labelColor);
      if (route && route.legs.length) run.routes.push(route);
    };

    if (result.ok) {
      addRoute(result.forward?.waypoints, REQUEST_COLOR, 'ICMP 请求', '#8be9ff');
      addRoute(result.reply?.waypoints, REPLY_COLOR, 'ICMP 回复', '#9df5b8');
    } else {
      const fw = result.forward || { waypoints: [] };
      if (fw.waypoints && fw.waypoints.length >= 2) {
        addRoute(fw.waypoints, REQUEST_COLOR, 'ICMP 请求', '#8be9ff');
      }
      let failWp = null;
      let failLabel = '丢包';
      if (result.phase === 'return' && result.forward?.waypoints?.length) {
        failWp = result.forward.waypoints[result.forward.waypoints.length - 1];
        failLabel = '回程失败';
      } else if (fw.waypoints && fw.waypoints.length) {
        failWp = fw.waypoints[fw.waypoints.length - 1];
        failLabel = '转发失败';
      } else {
        // 没有可动画的路径：在源 PC 网口显示失败标记
        failWp = { deviceId: result.from, portId: 'eth0' };
        failLabel = '未发出';
      }
      run.fail = { waypoint: failWp, label: failLabel };
    }

    if (run.routes.length === 0 && !run.fail) {
      return; // 无动画
    }
    this.active = run;
  }

  buildRoute(topo, waypoints, color, label, labelColor) {
    const wps = waypoints.map((w) => ({ ...w, world: this.hooks.getPortWorld(w.deviceId, w.portId) }));
    const legs = [];
    for (let i = 0; i < wps.length - 1; i++) {
      const a = wps[i];
      const b = wps[i + 1];
      if (!a.world || !b.world) continue;
      if (a.deviceId === b.deviceId) {
        legs.push({ kind: 'internal', from: a, to: b, duration: 0.13 });
      } else {
        const link = getLinkAt(topo, a.deviceId, a.portId);
        const curve = link ? this.hooks.getCableCurve(link.id) : null;
        if (!curve) continue;
        const len = curve.getLength();
        legs.push({
          kind: 'cable',
          linkId: link.id,
          curve,
          from: a,
          to: b,
          duration: Math.max(0.4, Math.min(2.6, len / 2.3)),
        });
      }
    }
    return {
      waypoints: wps,
      legs,
      color,
      label,
      labelColor,
      legIndex: -1,
      legT: 0,
      started: false,
      finished: false,
      packet: null,
      pause: 0,
    };
  }

  createPacket(color, label, labelColor) {
    const group = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 18, 14),
      new THREE.MeshBasicMaterial({ color, toneMapped: false }),
    );
    group.add(core);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    glow.scale.set(0.26, 0.26, 1);
    group.add(glow);
    const labelTex = makePacketLabelTexture(label, labelColor);
    const labelSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthWrite: false }));
    labelSprite.scale.set(0.34, 0.089, 1);
    labelSprite.position.y = 0.14;
    labelSprite.renderOrder = 8;
    group.add(labelSprite);
    group.userData.dispose = () => {
      core.geometry.dispose();
      core.material.dispose();
      glow.material.dispose();
      labelSprite.material.dispose();
      labelTex.dispose();
    };
    this.root.add(group);
    return { group, core, glow, labelSprite };
  }

  showFailMarker(waypoint, label) {
    const w = this.hooks.getPortWorld(waypoint.deviceId, waypoint.portId);
    if (!w) return null;
    const group = new THREE.Group();
    group.position.copy(w.position).addScaledVector(w.normal, 0.06);
    group.position.y += 0.09;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.xTex, transparent: true, depthWrite: false, depthTest: false }));
    sprite.scale.set(0.3, 0.3, 1);
    sprite.renderOrder = 20;
    group.add(sprite);
    const labelTex = makePacketLabelTexture(`✕ ${label}`, '#ff9b9b');
    const labelSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthWrite: false, depthTest: false }));
    labelSprite.scale.set(0.4, 0.105, 1);
    labelSprite.position.y = 0.24;
    labelSprite.renderOrder = 21;
    group.add(labelSprite);
    this.root.add(group);
    return { group, sprite, labelSprite, labelTex, t: 0, life: 1.35 };
  }

  cancel() {
    const run = this.active;
    if (!run) return;
    for (const rid of run.pulsedLinks) this.hooks.onCablePulseClear?.(rid);
    for (const route of run.routes) this.removePacket(route);
    if (run.x) this.removeFailMarker(run.x);
    this.active = null;
  }

  removePacket(route) {
    if (route.packet) {
      route.packet.group.traverse((o) => {
        if (o.isMesh) o.geometry.dispose?.();
      });
      route.packet.group.userData.dispose?.();
      this.root.remove(route.packet.group);
      route.packet = null;
    }
  }

  removeFailMarker(x) {
    x.labelTex.dispose();
    x.sprite.material.dispose();
    x.labelSprite.material.dispose();
    this.root.remove(x.group);
  }

  finish() {
    const run = this.active;
    if (!run || run.done) return;
    run.done = true;
    if (run.x) this.removeFailMarker(run.x);
    for (const route of run.routes) this.removePacket(route);
    this.active = null;
  }

  /**
   * 每帧更新。
   * @param {number} dt 秒
   */
  update(dt) {
    const run = this.active;
    if (!run) return;

    if (run.wait > 0) {
      run.wait -= dt;
      return;
    }

    if (run.finishedRoutes) {
      // 失败标记
      if (run.x) {
        run.x.t += dt;
        const k = Math.min(1, run.x.t / 0.18);
        const s = 0.3 * (0.4 + 0.6 * k) * (1 + 0.15 * Math.sin(run.x.t * 22) * Math.exp(-run.x.t * 3));
        run.x.sprite.scale.set(s, s, 1);
        const fade = Math.max(0, 1 - Math.max(0, run.x.t - (run.x.life - 0.35)) / 0.35);
        run.x.sprite.material.opacity = fade;
        run.x.labelSprite.material.opacity = fade;
        if (run.x.t >= run.x.life) {
          this.finish();
        }
      } else {
        this.finish();
      }
      return;
    }

    const route = run.routes[run.routeIndex];
    if (!route) {
      run.finishedRoutes = true;
      return;
    }

    if (!route.started) {
      route.started = true;
      route.packet = this.createPacket(route.color, route.label, route.labelColor);
      const first = route.waypoints[0];
      route.packet.group.position.copy(first.world.position).addScaledVector(first.world.normal, 0.018);
      route.legIndex = 0;
      route.legT = 0;
      this.startLeg(run, route, 0);
      return;
    }

    if (route.legIndex >= route.legs.length) {
      // 本段路线结束
      this.removePacket(route);
      run.routeIndex++;
      if (run.routeIndex >= run.routes.length) {
        run.finishedRoutes = true;
        if (run.fail) {
          run.x = this.showFailMarker(run.fail.waypoint, run.fail.label);
          if (!run.x) this.finish();
        }
      } else {
        run.wait = 0.24;
      }
      return;
    }

    const leg = route.legs[route.legIndex];
    route.legT += dt;
    const t = Math.min(1, route.legT / leg.duration);
    const pos = new THREE.Vector3();
    if (leg.kind === 'cable') {
      leg.curve.getPointAt(Math.min(1, Math.max(0, t)), pos);
    } else {
      const p0 = leg.from.world.position.clone().addScaledVector(leg.from.world.normal, 0.02);
      const p1 = leg.to.world.position.clone().addScaledVector(leg.to.world.normal, 0.02);
      pos.lerpVectors(p0, p1, t);
      pos.y += Math.sin(t * Math.PI) * 0.08;
    }
    // 包体略微悬浮在曲线之上，避免与线缆重合
    pos.y += 0.025;
    route.packet.group.position.copy(pos);

    if (t >= 1) {
      if (leg.kind === 'cable') {
        run.pulsedLinks.delete(leg.linkId);
        this.hooks.onCablePulseClear?.(leg.linkId);
      }
      this.hooks.onPortPulse?.(leg.to.deviceId, leg.to.portId, route.color);
      route.legIndex++;
      route.legT = 0;
      if (route.legIndex < route.legs.length) {
        this.startLeg(run, route, route.legIndex);
      }
    }
  }

  startLeg(run, route, index) {
    const leg = route.legs[index];
    this.hooks.onPortPulse?.(leg.from.deviceId, leg.from.portId, route.color);
    if (leg.kind === 'cable') {
      run.pulsedLinks.add(leg.linkId);
      run.pulseColor = route.color;
      this.hooks.onCablePulse?.(leg.linkId, route.color);
    }
  }
}
