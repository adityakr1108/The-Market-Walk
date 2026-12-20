import * as THREE from 'three';
import { createCounterCashier } from './counterCashier';

export const counterScanTiming = { soundAt: 520, nextAt: 960 };

export type TillDisplay = {
  phase: 'scan' | 'review' | 'receipt';
  label: string;
  amount: string;
  detail: string;
  image?: string;
  scanStep?: number;
  read?: boolean;
  receiptId?: string;
  qr?: { size: number; data: Uint8Array };
};

export function makeTill(podium: THREE.Group, onReady: () => void) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const sphere = new THREE.SphereGeometry(1, 18, 12);
  const cube = new THREE.BoxGeometry();
  const plane = new THREE.PlaneGeometry();
  for (const geometry of [sphere, cube, plane]) geometries.add(geometry);
  const palette = new Map<string, THREE.MeshStandardMaterial>();
  function model(geometry: THREE.BufferGeometry, color: string, x: number, y: number, z: number, w: number, h: number, d: number, group: THREE.Group = podium) {
    let material = palette.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness: .72 });
      materials.add(material);
      palette.set(color, material);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x,y,z);
    mesh.scale.set(w,h,d);
    group.add(mesh);
    return mesh;
  }

  const rig = createCounterCashier(onReady);
  rig.root.position.set(-.56, 0, -.94);
  podium.add(rig.root);

  const monitor = new THREE.Group();
  monitor.position.set(.85,1.58,.16);
  monitor.rotation.y = -.08;
  podium.add(monitor);
  model(cube, '#17282e', 0,0,0,1.13,.77,.10,monitor);
  model(cube, '#17282e', 0,-.43,-.01,.11,.23,.11,monitor);
  model(cube, '#17282e', 0,-.53,.04,.48,.045,.28,monitor);
  model(sphere,'#73dbab', .50,-.34,.056,.013,.013,.009,monitor);
  model(cube, '#213836', -.66,1.103,-.20,.7,.033,.42);
  const light = model(cube, '#5ae4b1', -.66,1.125,-.20,.52,.007,.022);
  light.visible = false;
  const itemMaterial = new THREE.MeshBasicMaterial({ color:'#f1e8ce', side:THREE.DoubleSide });
  materials.add(itemMaterial);
  const item = new THREE.Mesh(plane,itemMaterial);
  item.position.set(-.69,1.30,.28);
  item.scale.set(.29,.30,1);
  item.rotation.x = -.38;
  item.visible = false;
  podium.add(item);
  const loader = new THREE.TextureLoader();
  const itemTextures = new Map<string, THREE.Texture>();
  let disposed = false;

  const display = document.createElement('canvas');
  display.width = 832;
  display.height = 548;
  const ctx = display.getContext('2d');
  const texture = new THREE.CanvasTexture(display);
  texture.colorSpace = THREE.SRGBColorSpace;
  const screenMaterial = new THREE.MeshBasicMaterial({ map:texture });
  materials.add(screenMaterial);
  const screen = new THREE.Mesh(plane, screenMaterial);
  screen.scale.set(1.052,.688,1);
  screen.position.z = .054;
  monitor.add(screen);

  const scanTarget = new THREE.Vector3(), grip = new THREE.Vector3();
  let receiptId: string | undefined;
  let phase: TillDisplay['phase'] | undefined;
  let started: number | undefined;
  let step: number | undefined;
  function update(state?: TillDisplay) {
    if (phase !== state?.phase || step !== state?.scanStep) started = undefined;
    phase = state?.phase;
    step = state?.scanStep;
    receiptId = state?.receiptId;
    item.visible = phase === 'scan';
    itemMaterial.map = null;
    if (item.visible && state?.image) {
      const url = state.image;
      let photo = itemTextures.get(url);
      if (!photo) {
        photo = loader.load(url, undefined, undefined, () => {
          if (!disposed && itemMaterial.map === itemTextures.get(url)) {
            itemMaterial.map = null;
            itemMaterial.needsUpdate = true;
          }
        });
        photo.colorSpace = THREE.SRGBColorSpace;
        itemTextures.set(url,photo);
      }
      itemMaterial.map = photo;
    }
    itemMaterial.needsUpdate = true;
    light.visible = phase === 'scan' && Boolean(state?.read);
    if (!ctx) return;
    ctx.fillStyle = '#102622';
    ctx.fillRect(0,0,832,548);
    ctx.fillStyle = '#a5f1cb';
    ctx.fillRect(0,0,832,13);
    ctx.font = '600 41px sans-serif';
    ctx.fillText('THE MARKET WALK',48,82,735);
    ctx.fillStyle = '#ceddd4';
    ctx.font = '38px sans-serif';
    ctx.fillText(state?.label ?? 'Checkout counter',48,166,735);
    const hasQR = Boolean(state?.qr);
    if (state?.amount) {
      ctx.fillStyle = '#f8ffde';
      ctx.font = 'bold 102px sans-serif';
      ctx.fillText(state.amount,48,306,hasQR ? 434 : 735);
    }
    ctx.fillStyle = '#d6ebe1';
    ctx.font = '34px sans-serif';
    ctx.fillText(state?.detail ?? 'Place your basket to begin',48,hasQR ? 381 : 396,hasQR ? 429 : 735);
    if (state?.qr) {
      const { data, size } = state.qr;
      const scale = Math.floor(286/(size+8));
      const extent = scale*(size+8);
      const x = 515, y = 204;
      ctx.fillStyle = '#fff';
      ctx.fillRect(x,y,extent,extent);
      ctx.fillStyle = '#000';
      for (let row=0; row<size; row++) for (let col=0; col<size; col++) {
        if (data[row*size+col]) ctx.fillRect(x+(col+4)*scale,y+(row+4)*scale,scale,scale);
      }
      ctx.fillStyle = '#f5ddaa';
      ctx.font = 'bold 31px sans-serif';
      ctx.fillText('PAY AT THE COUNTER',48,498,450);
    }
    texture.needsUpdate = true;
  }

  function animate(now: number, dt: number, reducedMotion: boolean, distance: number) {
    rig.animate(dt, reducedMotion, distance, phase, receiptId);
    if (started === undefined) started = now;
    const scanning = phase === 'scan';
    const progress = THREE.MathUtils.clamp((now - started) / counterScanTiming.nextAt, 0, 1);
    const travel = THREE.MathUtils.smoothstep(progress, .08, .91);
    const lift = .16 * Math.sin(Math.PI * progress);
    scanTarget.set(-1.06 + travel * .77, 1.18 + lift, -.33 + .13 * Math.sin(Math.PI * progress));
    const reachWeight = THREE.MathUtils.smoothstep(progress, 0, .12) * (1 - THREE.MathUtils.smoothstep(progress, .87, 1));
    const holding = scanning && !reducedMotion && rig.reach(scanTarget, grip, reachWeight);
    if (!scanning) return;
    if (reducedMotion) item.position.set(-.66, 1.27, -.20);
    else {
      item.position.copy(scanTarget);
      if (holding) item.position.lerp(grip, reachWeight);
      item.position.y += .10;
    }
    item.rotation.x = reducedMotion ? -.25 : -.42 + travel * .2;
  }
  update();
  animate(0, 0, true, Infinity);
  return {
    update, animate,
    dispose() {
      disposed = true;
      rig.dispose();
      texture.dispose();
      itemTextures.forEach(photo => photo.dispose());
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
    },
  };
}
