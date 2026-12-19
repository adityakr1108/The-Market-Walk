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
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 18);
  const plane = new THREE.PlaneGeometry();
  for (const geometry of [sphere, cube, cylinder, plane]) geometries.add(geometry);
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

  const cashier = new THREE.Group();
  cashier.position.set(-.56, 0, -.84);
  podium.add(cashier);
  const rig = createCounterCashier(() => {
    cashier.removeFromParent();
    onReady();
  });
  rig.root.position.set(-.56, 0, -.94);
  podium.add(rig.root);
  const uniform = '#176664', skin = '#bd815b', hair = '#29202a', collar = '#e4f2e9';
  model(sphere, uniform, 0, 1.25, 0, .27, .35, .15, cashier);
  model(sphere, uniform, 0, 1.40, 0, .36, .15, .154, cashier);
  model(cylinder, '#25383a', 0, .85, 0, .23, .48, .125, cashier);
  model(cylinder, skin, 0, 1.59, 0, .074, .19, .07, cashier);
  const leftCollar = model(cube, collar, -.057, 1.494, .135, .047, .15, .037, cashier);
  leftCollar.rotation.z = .44;
  const rightCollar = model(cube, collar, .057, 1.494, .135, .047, .15, .037, cashier);
  rightCollar.rotation.z = -.44;
  model(cube, '#efcf87', -.16, 1.37, .148, .105, .052, .019, cashier);

  const head = new THREE.Group();
  head.position.set(0, 1.79, 0);
  cashier.add(head);
  model(sphere, hair, 0, .022, -.039, .167, .215, .147, head);
  model(sphere, skin, 0, -.012, .032, .141, .168, .134, head);
  const fringe = model(sphere, hair, -.05, .102, .085, .117, .058, .092, head);
  fringe.rotation.z = -.32;
  model(sphere, hair, .114, .048, .018, .045, .128, .095, head);
  const ponytail = model(sphere, hair, .116, -.122, -.104, .072, .20, .08, head);
  ponytail.rotation.z = .34;
  for (const side of [-1, 1]) {
    model(sphere, skin, side*.138, -.018, .054, .027, .043, .025, head);
    model(sphere, '#e0bd70', side*.147, -.055, .067, .014, .018, .012, head);
    model(sphere, '#291f25', side*.055, .006, .151, .012, .015, .009, head);
    const brow = model(sphere, hair, side*.057, .037, .151, .028, .006, .006, head);
    brow.rotation.z = -side*.12;
  }
  model(sphere, skin, 0, -.022, .16, .026, .028, .023, head);
  model(sphere, '#764446', 0, -.078, .142, .032, .008, .012, head);

  const shoulders = [-.29,.29].map(x => new THREE.Vector3(x,1.43,.015));
  const arms = shoulders.map(() => ({
    sleeve: model(cylinder, uniform, 0,0,0,.079, .26,.079,cashier),
    forearm: model(cylinder, skin, 0,0,0,.052,.24,.052,cashier),
    hand: model(sphere, skin, 0,0,0,.063,.041,.075,cashier),
  }));
  const axis = new THREE.Vector3(0,1,0);
  const direction = new THREE.Vector3();
  function positionSegment(mesh: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3) {
    direction.subVectors(to,from);
    mesh.scale.y = direction.length();
    mesh.position.copy(from).lerp(to,.5);
    mesh.quaternion.setFromUnitVectors(axis,direction.normalize());
  }
  const elbow = new THREE.Vector3(), hand = new THREE.Vector3();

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
    if (cashier.parent) arms.forEach((arm,i) => {
      const side = i === 0 ? -1 : 1;
      elbow.set(side*.32,1.21,.25);
      hand.set(side*.23,1.16,.51);
      if (i === 0 && scanning && !reducedMotion) {
        hand.copy(scanTarget).sub(cashier.position);
      }
      positionSegment(arm.sleeve,shoulders[i],elbow);
      positionSegment(arm.forearm,elbow,hand);
      arm.hand.position.copy(hand);
    });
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
