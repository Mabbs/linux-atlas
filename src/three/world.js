import * as THREE from 'three';
import { buildRoom } from './objects/room.js';
import { buildMonitor } from './objects/monitor.js';
import { buildTower } from './objects/tower.js';
import { buildNotebook } from './objects/notebook.js';
import { buildLamp } from './objects/lamp.js';
import { buildMug } from './objects/mug.js';
import { buildGateway } from './objects/gateway.js';
import { buildHostfs } from './objects/hostfs.js';
import { buildWalkies } from './objects/walkies.js';
import { buildPortal } from './objects/portal.js';
import { buildStatusPod } from './objects/statuspod.js';
import { buildFlows } from './objects/flows.js';

/*
 * Assemble the whole night-shift workstation and expose a small world API
 * to the UI layer: anchors for pins, per-frame updates, state switches.
 */
export function buildWorld(scene) {
  scene.background = new THREE.Color(0x05070d);
  scene.fog = new THREE.FogExp2(0x05070d, 0.026);

  const root = new THREE.Group();
  root.name = 'world';
  scene.add(root);

  const env = {
    state: { vlessMode: false, hostfsMounted: true, flowsVisible: true },
    objects: {},
  };

  /* ---------------- ambient / stage lighting ---------------- */
  const hemi = new THREE.HemisphereLight(0x8098ff, 0x21140c, 0.44);
  scene.add(hemi);

  // cool fill from camera-right so the right-side hardware reads clearly
  const coolFill = new THREE.DirectionalLight(0x86c4ff, 0.82);
  coolFill.position.set(5, 5.5, 5);
  coolFill.target.position.set(0.6, 0.9, 0);
  scene.add(coolFill);
  scene.add(coolFill.target);

  // violet/blue rim from behind for silhouette separation
  const backRim = new THREE.DirectionalLight(0x8a87ff, 0.95);
  backRim.position.set(-2.5, 4.5, -5.5);
  backRim.target.position.set(0.3, 1.0, 0);
  scene.add(backRim);
  scene.add(backRim.target);


  /* ---------------- build all set pieces ---------------- */
  const room = buildRoom(root, env);
  const monitor = buildMonitor(root);
  const tower = buildTower(root);
  const notebook = buildNotebook(root);
  const lamp = buildLamp(root);
  const mug = buildMug(root);
  const gateway = buildGateway(root);
  const drive = buildHostfs(root);
  const walkies = buildWalkies(root);
  const portal = buildPortal(root, env);
  const statuspod = buildStatusPod(root);

  root.updateMatrixWorld(true);

  // convert each object's local anchor to world space
  const worldAnchors = {};
  const setAnchor = (id, obj, localAnchor) => {
    const v = (localAnchor || obj.anchor || new THREE.Vector3()).clone();
    obj.group.localToWorld(v);
    worldAnchors[id] = v;
  };
  setAnchor('terminal', monitor, monitor.anchor);
  setAnchor('kernel', tower, tower.anchor);
  setAnchor('gateway', gateway, gateway.anchor);
  setAnchor('blog', notebook, notebook.anchor);
  setAnchor('hostfs', drive, drive.anchor);
  setAnchor('p2p', walkies, walkies.anchor);
  setAnchor('vless', portal, portal.anchor);
  setAnchor('status', statuspod, statuspod.anchor);
  setAnchor('isolation', lamp, lamp.anchor);
  setAnchor('entropy', mug, mug.anchor);

  // world-space hookup points for animated flows
  const routerTips = gateway.tips.map((tip) => gateway.group.localToWorld(tip.clone()));
  const radioTips = walkies.tips;
  const flows = buildFlows(root, env, { routerTips, radioTips });

  const objects = { room, monitor, tower, notebook, lamp, mug, gateway, drive, walkies, portal, statuspod, flows };
  env.objects = objects;

  let time = 0;

  return {
    root,
    env,
    objects,
    anchors: worldAnchors,
    update(dt, elapsed) {
      time = elapsed;
      room.update(time, dt);
      monitor.update(time, dt);
      tower.update(time, dt);
      if (notebook.update) notebook.update(time, dt);
      lamp.update(time, dt);
      mug.update(time, dt);
      gateway.update(time, dt);
      drive.update(time, dt);
      walkies.update(time, dt);
      portal.update(time, dt);
      statuspod.update(time, dt);
      flows.update(time, dt);
    },
    setVlessMode(v) {
      env.state.vlessMode = !!v;
    },
    setHostfsMounted(v) {
      env.state.hostfsMounted = !!v;
      drive.setMounted(v);
    },
    setFlowsVisible(v) {
      env.state.flowsVisible = !!v;
    },
  };
}
