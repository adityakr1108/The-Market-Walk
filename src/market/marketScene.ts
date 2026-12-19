import * as THREE from 'three';
import type { MarketProduct, MarketStore } from './marketTypes';
import { makeTill } from './marketTill';
import { directoryKiosk, featureIslands } from './floorFeatures';
import { money } from './marketTypes';
import { createMarketGuideController, type ProductStop } from './marketGuideController';
import type { GuideStatus } from './marketGuide';

type Target = { kind: 'counter' } | { kind: 'directory' } | { kind: 'product'; id: string };
type Events = {
  zone: (value: string) => void;
  target: (value: Target | null) => void;
  select: (value: Target) => void;
  hover: (value: { id: string; x: number; y: number } | null) => void;
  guide: (value: GuideStatus | null) => void;
};

export function openMarketFloor(canvas: HTMLCanvasElement, store: MarketStore, events: Events) {
  const { rooms, products, billingPoint: checkoutPoint } = store;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e4e7de');
  scene.fog = new THREE.Fog('#e4e7de', 18, 43);
  const camera = new THREE.PerspectiveCamera(64, 1, .06, 60);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 1.69, 13.15);
  let yaw = 0;
  let pitch = -.035;
  scene.add(new THREE.HemisphereLight('#fff2d9', '#648078', 2.05));
  const keyLight = new THREE.DirectionalLight('#fff1d8', 1.80);
  keyLight.position.set(1, 8, 5);
  scene.add(keyLight);

  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const plane = new THREE.PlaneGeometry(1, 1);
  const signFaces = new THREE.BufferGeometry();
  // Each outward-facing panel has the same left-to-right UVs in its own view.
  signFaces.setAttribute('position', new THREE.Float32BufferAttribute([
    -.5,-.5,.009, .5,-.5,.009, -.5,.5,.009, .5,.5,.009,
    .5,-.5,-.009, -.5,-.5,-.009, .5,.5,-.009, -.5,.5,-.009,
  ],3));
  signFaces.setAttribute('uv', new THREE.Float32BufferAttribute([
    0,0, 1,0, 0,1, 1,1, 0,0, 1,0, 0,1, 1,1,
  ],2));
  signFaces.setIndex([0,1,2,2,1,3,4,5,6,6,5,7]);
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 16);
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const objects: THREE.Object3D[] = [];
  const obstacle: { x: number; z: number; w: number; d: number }[] = [];
  const textures = new Set<THREE.Texture>();
  const signs = new Set<THREE.Material>();
  const shapes = new Set<THREE.BufferGeometry>();
  const guideStops = new Map<string, ProductStop[]>();
  function addGuideStop(id: string, x: number, z: number, object: THREE.Object3D, height: number) {
    const stops = guideStops.get(id) ?? [];
    stops.push({ point: new THREE.Vector2(x,z), object, height });
    guideStops.set(id,stops);
  }

  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, luminous = false, group: THREE.Object3D = scene): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
    const cacheKey = color + String(luminous);
    let material = materials.get(cacheKey);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness: .84, emissive: luminous ? color : '#000000', emissiveIntensity: luminous ? .44 : 0 });
      materials.set(cacheKey, material);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  }

  function board(label: string, sub: string, color: string, w: number, h: number) {
    const surface = document.createElement('canvas');
    surface.width = 512;
    surface.height = 256;
    const ctx = surface.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#16252f';
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 13, 256);
      ctx.font = 'bold 58px sans-serif';
      ctx.fillText(label, 34, 119, 451);
      ctx.fillStyle = '#dce5e8';
      ctx.font = '26px sans-serif';
      ctx.fillText(sub, 37, 177, 445);
    }
    const texture = new THREE.CanvasTexture(surface);
    texture.colorSpace = THREE.SRGBColorSpace;
    textures.add(texture);
    const material = new THREE.MeshBasicMaterial({ map: texture });
    signs.add(material);
    const sign = new THREE.Mesh(signFaces, material);
    sign.scale.set(w,h,1);
    scene.add(sign);
    return sign;
  }

  box(0, -.16, 0, 24, .28, 32, '#c3c7be');
  box(0, 6.7, 0, 24, .23, 32, '#ebe6d8');
  box(0, 3.3, -16, 24, 6.6, .3, '#e4e0d4');
  box(0, 3.3, 16, 24, 6.6, .3, '#e4e0d4');
  for (const side of [-1, 1]) {
    box(side * 11.65, 3.3, 0, .22, 6.6, 32, '#d9dedb');
    box(side * 11.5, .22, 0, .11, .12, 31, '#9c896e');
    box(side * 11.48, 4.14, 0, .08, .09, 31, '#ecd4ac', true);
    for (const z of [-13, -7, -1, 5, 11]) {
      box(side * 10.8, 3.18, z, .34, 6.4, .33, '#aebbb6');
      box(side * 11.49, 2.52, z, .08, 2.52, 4.58, '#b4c6c1');
      for (const offset of [-2.24, 0, 2.24]) {
        box(side * 11.41, 2.52, z + offset, .11, 2.58, .043, '#e6ddd0');
      }
      box(side * 5.5, 6.13, z, 7.45, .15, .33, '#fff3dc', true);
    }
  }
  for (let z = -14; z <= 14; z += 2) box(0, -.012, z, 23, .015, .023, '#a8aaa1');
  for (let x = -10; x <= 10; x += 2) box(x, -.012, 0, .023, .015, 31, '#a8aaa1');
  for (const x of [-1.3, 1.3]) box(x, .008, .9, .037, .019, 24.9, '#567468');
  const banner = board('THE MARKET WALK', 'DEPARTMENTS  /  BILLING COUNTER', '#ffe0a2', 4.7, 1);
  banner.position.set(0, 4.03, 5.7);
  const billingSign = board('BILLING COUNTER', 'REVIEW BASKET  /  GET RECEIPT', '#ffe0a2', 5.2, 1.2);
  billingSign.position.set(0, 3.87, -13.5);

  const loader = new THREE.TextureLoader();
  const imageMaterials = new Map<string, THREE.MeshBasicMaterial>();
  const rotating: THREE.Group[] = [];
  const preferStill = matchMedia('(prefers-reduced-motion: reduce)');
  // A separate silhouette instead of a rectangular garment card.
  const clothShape = new THREE.Shape();
  clothShape.moveTo(-.13,.58); clothShape.lineTo(-.24,.52); clothShape.lineTo(-.51,.30);
  clothShape.lineTo(-.40,.05); clothShape.lineTo(-.29,.14); clothShape.lineTo(-.31,-.60);
  clothShape.lineTo(.31,-.60); clothShape.lineTo(.29,.14); clothShape.lineTo(.40,.05);
  clothShape.lineTo(.51,.30); clothShape.lineTo(.24,.52); clothShape.lineTo(.13,.58);
  clothShape.quadraticCurveTo(0,.43,-.13,.58);
  const clothGeometry = new THREE.ShapeGeometry(clothShape);
  const drapeShape = new THREE.Shape();
  drapeShape.moveTo(-.28, .56);
  drapeShape.quadraticCurveTo(0, .72, .28, .56);
  drapeShape.lineTo(.36, -.56);
  drapeShape.quadraticCurveTo(.2, -.64, .10, -.57);
  drapeShape.quadraticCurveTo(-.1, -.69, -.33, -.57);
  drapeShape.lineTo(-.28, .56);
  const drapeGeometry = new THREE.ShapeGeometry(drapeShape);
  for (const [garment, width] of [[clothGeometry, 1.02], [drapeGeometry, .72]] as const) {
    const { position, uv } = garment.attributes;
    for (let index = 0; index < uv.count; index++) {
      uv.setXY(index, position.getX(index) / width + .5, position.getY(index) / 1.32 + .48);
      if (garment === drapeGeometry) position.setZ(index, .037 * Math.cos(position.getX(index) * 21));
    }
  }

  function photo(product: MarketProduct, color: string, surface: THREE.BufferGeometry = plane) {
    const key = product.image || color;
    let material = imageMaterials.get(key);
    if (!material) {
      material = new THREE.MeshBasicMaterial({ color: product.image ? '#fff' : color, side: THREE.DoubleSide });
      if (product.image) {
        const imageMaterial = material;
        const texture = loader.load(product.image, () => { dirty = true; }, undefined, () => {
          imageMaterial.map = null;
          imageMaterial.color.set(color);
          imageMaterial.needsUpdate = true;
          dirty = true;
        });
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        textures.add(texture);
        material.map = texture;
      }
      imageMaterials.set(key, material);
    }
    return new THREE.Mesh(surface, material);
  }

  const tubular = (parent: THREE.Object3D, x: number, y: number, z: number, width: number, height: number, color: string) => {
    const support = box(x, y, z, width, height, width, color, false, parent);
    support.geometry = cylinder;
    support.scale.set(width / 2, height, width / 2);
    return support;
  };

  for (const section of rooms) {
    const side = Math.sign(section.x);
    const { x, z } = section;
    const assortment = products.filter(product => product.roomId === section.id);
    const rugColor = new THREE.Color(section.color).lerp(new THREE.Color('#f3f0e5'), .58);
    box(x, .003, z, 5.65, .025, 5.7, '#' + rugColor.getHexString());
    const sign = board(section.label.toUpperCase(), section.subtitle.toUpperCase(), section.color, 2.64, .7);
    sign.position.set(x - side * 1.14, 3.63, z + 1.85);
    sign.rotation.y = -side * .48;
    if (section.visual === 'shirt') {
      const rack = new THREE.Group();
      rack.position.set(x, 0, z);
      scene.add(rack);
      tubular(rack, 0, .06, 0, 2.75, .13, '#afaa93');
      tubular(rack, 0, 1.28, 0, .11, 2.56, '#586967');
      const turningRack = new THREE.Group();
      rack.add(turningRack);
      rotating.push(turningRack);
      const ringGeometry = new THREE.TorusGeometry(1.31, .042, 8, 34);
      const ringMaterial = new THREE.MeshStandardMaterial({ color: '#7c867e', metalness: .4, roughness: .27 });
      shapes.add(ringGeometry); signs.add(ringMaterial);
      const rail = new THREE.Mesh(ringGeometry, ringMaterial);
      rail.rotation.x = Math.PI / 2;
      rail.position.y = 2.31;
      turningRack.add(rail);
      for (const [index, product] of assortment.entries()) {
        const angle = index / assortment.length * Math.PI * 2;
        const hanger = new THREE.Group();
        hanger.position.set(Math.cos(angle) * 1.18, 0, Math.sin(angle) * 1.18);
        hanger.rotation.y = -angle + Math.PI / 2;
        hanger.userData.target = { kind: 'product', id: product.id } satisfies Target;
        turningRack.add(hanger);
        const fabric = /saree|dupatta|stole/i.test(product.name) ? drapeGeometry : clothGeometry;
        const cloth = photo(product, section.color, fabric);
        cloth.scale.setScalar(.98);
        cloth.position.y = 1.56;
        hanger.add(cloth);
        const leftBar = box(-.12, 2.14, 0, .26, .025, .035, '#827156', false, hanger);
        leftBar.rotation.z = .36;
        const rightBar = box(.12, 2.14, 0, .26, .025, .035, '#827156', false, hanger);
        rightBar.rotation.z = -.36;
        box(0, 2.24, 0, .026, .13, .039, '#827156', false, hanger);
        objects.push(hanger);
        addGuideStop(product.id,x - side * 1.98,z,hanger,2.34);
      }
      obstacle.push({ x, z, w: 2.65, d: 2.65 });
      continue;
    }
    for (let shelf = 0; shelf < Math.ceil(assortment.length / 6); shelf++) {
      const tableX = x + side * (shelf % 2) * 2.7;
      const rise = Math.floor(shelf / 2) * 1.18;
      box(tableX, .82 + rise, z, 1.37, .12, 5.05, '#b5966d');
      for (const end of [-1, 1]) box(tableX, rise + .41, z + end * 2.2, 1.21, .79, .18, '#626c67');
      if (!rise) obstacle.push({ x: tableX, z, w: 1.42, d: 5.1 });
    }
    for (const [index, product] of assortment.entries()) {
      const display = new THREE.Group();
      const row = Math.floor(index / 6);
      const rowSize = Math.min(6, assortment.length - row * 6);
      const offset = z + (index % 6 - (rowSize - 1) / 2) * .82;
      display.position.set(x + side * ((row % 2) * 2.7 - .04), 1.54 + Math.floor(row / 2) * 1.18, offset);
      display.rotation.y = -side * 1.02;
      display.userData.target = { kind: 'product', id: product.id } satisfies Target;
      scene.add(display);
      const image = photo(product, section.color);
      image.scale.set(.82, .79, 1);
      image.rotation.x = -.13;
      display.add(image);
      box(0, -.62, .01, .63, .06, .52, '#e9e5d8', false, display);
      const priceTag = board(product.name, product.brand, section.color, .89, .25);
      priceTag.position.set(0, -.49, .48);
      display.add(priceTag);
      objects.push(display);
      addGuideStop(product.id,display.position.x - side * 1.42,offset,display,.61);
    }
  }

  // Keep the center aisle open between the facing display islands.
  for (const feature of featureIslands) {
    const island = new THREE.Group();
    island.position.set(feature.x, 0, feature.z);
    scene.add(island);
    box(0, .41, 0, 1.96, .82, 1.03, '#475b51', false, island);
    box(0, .86, 0, 2.25, .14, 1.15, '#c7a47c', false, island);
    box(0, .58, .53, 1.85, .07, .04, feature.color, true, island);
    box(0, 1.7, -.48, .07, 1.55, .07, '#536560', false, island);
    const sign = board(feature.label.toUpperCase(), 'SELECT A PRODUCT TO INSPECT', feature.color, 2.05, .53);
    sign.position.set(0, 2.40, -.46);
    island.add(sign);
    obstacle.push({ x: feature.x, z: feature.z, w: 2.25, d: 1.15 });
    feature.products.forEach((id,index) => {
      const product = products.find(value => value.id === id);
      if (!product) return;
      const display = new THREE.Group();
      display.position.x = index === 0 ? -.55 : .55;
      display.userData.target = { kind: 'product', id } satisfies Target;
      island.add(display);
      const card = photo(product, feature.color);
      card.position.set(0, 1.42, .09);
      card.scale.set(.69,.71,1);
      card.rotation.x = -.12;
      display.add(card);
      const label = board(product.name, money(product.price,store.currency,store.locale),feature.color,.93,.23);
      label.position.set(0,1.04,.47);
      display.add(label);
      objects.push(display);
      addGuideStop(id,feature.x + display.position.x,feature.z + 1.18,display,1.93);
    });
  }

  const directory = new THREE.Group();
  directory.position.set(directoryKiosk.x, 0, directoryKiosk.z);
  directory.rotation.y = -.30;
  directory.userData.target = { kind: 'directory' } satisfies Target;
  box(0,.07,0,1.12,.14,.67,'#52645e',false,directory);
  box(0,.72,0,.26,1.24,.26,'#496b65',false,directory);
  box(0,1.52,0,1.18,.69,.17,'#30413c',false,directory);
  const directoryScreen = board('FLOOR DIRECTORY','OPEN TO FIND A DEPARTMENT','#99dfbb',1.08,.60);
  directoryScreen.position.set(0,1.52,.09);
  directory.add(directoryScreen);
  scene.add(directory);
  obstacle.push({ ...directoryKiosk, w: 1.18, d: .67 });
  objects.push(directory);

  const planter = new THREE.Group();
  scene.add(planter);
  for (const x of [-3.72,3.72]) {
    tubular(planter,x,.24,-9.57,.73,.48,'#a66c53');
    for (const [index, color] of ['#587c50','#6c925a','#89a872','#416749','#729166'].entries()) {
      const angle = index * 2.4;
      const leaf = box(x+Math.cos(angle)*.17,.61+index*.08,-9.57+Math.sin(angle)*.16,.13,.48,.06,color,false,planter);
      leaf.rotation.set(.7*Math.cos(angle),angle,.75*Math.sin(angle));
    }
    obstacle.push({ x, z:-9.57, w:.73, d:.73 });
  }

  const counter = new THREE.Group();
  counter.position.set(0, 0, -12.25);
  counter.userData.target = { kind: 'counter' } satisfies Target;
  scene.add(counter);
  box(0, .49, 0, 4.8, .98, 1.25, '#988066', false, counter);
  box(0, 1.02, 0, 4.9, .14, 1.43, '#d8c9a9', false, counter);
  box(0, .25, .64, 4.7, .05, .04, '#ffdb9d', true, counter);
  const till = makeTill(counter, () => { dirty = true; });
  obstacle.push({ x: 0, z: -12.25, w: 4.96, d: 1.45 });
  objects.push(counter);


  const held = new Set<string>();
  const controls = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE']);
  const ray = new THREE.Raycaster();
  const center = new THREE.Vector2();
  let current: Target | null = null;
  let activeZone = '';
  let dirty = true;
  let stopped = false;
  let frame = 0;
  let previous = performance.now();
  let renderedAt = 0;
  let pointer: { id: number; x: number; y: number; moved: boolean } | null = null;
  let selectOnClick = false;
  const hoverPoint = new THREE.Vector2();
  let hoverActive = false;
  let hoverId: string | null = null;

  function clearHover() {
    hoverActive = false;
    if (hoverId !== null) events.hover(null);
    hoverId = null;
  }

  function updateLook() {
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
  }

  function hit(point: THREE.Vector2) {
    ray.setFromCamera(point, camera);
    for (const line of ray.intersectObjects(objects, true)) {
      if (line.distance > 4.2) break;
      let object: THREE.Object3D | null = line.object;
      while (object && !object.userData.target) object = object.parent;
      if (object?.userData.target) return object.userData.target as Target;
    }
    return null;
  }

  function zoneNow() {
    if (Math.hypot(camera.position.x - checkoutPoint.x, camera.position.z - checkoutPoint.z) < 3) return 'billing';
    const feature = featureIslands.find(item => Math.hypot(camera.position.x - item.x, camera.position.z - item.z) < 2.45);
    if (feature) return feature.id;
    const zone = rooms.find(item => Math.hypot(camera.position.x - item.x, camera.position.z - item.z) < 3.65);
    return zone?.id || 'floor';
  }

  function allowed(x: number, z: number) {
    return Math.abs(x) < 10.75 && Math.abs(z) < 15.3 &&
      !obstacle.some(block => Math.abs(x - block.x) < block.w / 2 + .34 && Math.abs(z - block.z) < block.d / 2 + .34);
  }

  const guide = createMarketGuideController(scene,camera,guideStops,allowed,events.guide,() => { dirty = true; });
  let paused = false;
  function tick(time: number) {
    if (stopped || paused) return;
    frame = requestAnimationFrame(tick);
    const dt = Math.min((time - previous) / 1000, .04);
    previous = time;
    const forward = Number(held.has('KeyW') || held.has('ArrowUp')) - Number(held.has('KeyS') || held.has('ArrowDown'));
    const side = Number(held.has('KeyD')) - Number(held.has('KeyA'));
    const turning = Number(held.has('ArrowLeft')) - Number(held.has('ArrowRight'));
    if (turning || forward || side) {
      yaw += turning * dt * 1.8;
      const speed = 3.4 * dt / (forward && side ? Math.SQRT2 : 1);
      const dx = (-Math.sin(yaw) * forward + Math.cos(yaw) * side) * speed;
      const dz = (-Math.cos(yaw) * forward - Math.sin(yaw) * side) * speed;
      if (allowed(camera.position.x + dx, camera.position.z)) camera.position.x += dx;
      if (allowed(camera.position.x, camera.position.z + dz)) camera.position.z += dz;
      dirty = true;
    }
    if (!dirty && (preferStill.matches || document.hidden || time - renderedAt < 33)) return;
    const guideStep = Math.min((time - (renderedAt || time)) / 1000,.05);
    renderedAt = time;
    if (!preferStill.matches) for (const rack of rotating) rack.rotation.y = time * .00023;
    const counterDistance = Math.hypot(camera.position.x - counter.position.x, camera.position.z - counter.position.z);
    till.animate(time, guideStep, preferStill.matches, counterDistance);
    scene.updateMatrixWorld(true);
    guide.update(time,guideStep,yaw,preferStill.matches);
    dirty = false;
    updateLook();
    const zone = zoneNow();
    const target = hit(center);
    if (hoverActive) {
      const hovered = hit(hoverPoint);
      const id = hovered?.kind === 'product' ? hovered.id : null;
      if (id !== hoverId) {
        hoverId = id;
        events.hover(id ? { id, x: (hoverPoint.x + 1) * 50, y: (1 - hoverPoint.y) * 50 } : null);
      }
    }
    if (activeZone !== zone) { activeZone = zone; events.zone(zone); }
    if (current !== target) { current = target; events.target(target); }
    renderer.render(scene, camera);
  }

  function keydown(event: KeyboardEvent) {
    if (!controls.has(event.code) || document.activeElement !== canvas) return;
    event.preventDefault();
    if (event.code === 'KeyE' && current && !event.repeat) events.select(current);
    else held.add(event.code);
  }
  const keyup = (event: KeyboardEvent) => held.delete(event.code);
  const blur = () => { held.clear(); pointer = null; selectOnClick = false; };
  function pointerDown(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return;
    clearHover();
    selectOnClick = false;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  }
  function pointerMove(event: PointerEvent) {
    if (!pointer || pointer.id !== event.pointerId) {
      if (event.pointerType !== 'mouse' || event.buttons) return;
      const rect = canvas.getBoundingClientRect();
      hoverPoint.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
      hoverActive = true;
      dirty = true;
      return;
    }
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (!pointer.moved && Math.abs(dx) + Math.abs(dy) < 2) return;
    pointer.moved = true;
    yaw -= dx * .006;
    pitch = THREE.MathUtils.clamp(pitch - dy * .005, -1.2, 1.1);
    dirty = true;
  }
  function pointerUp(event: PointerEvent) {
    if (!pointer || pointer.id !== event.pointerId) return;
    selectOnClick = event.type !== 'pointercancel' && !pointer.moved;
    pointer = null;
  }
  function clickCanvas(event: MouseEvent) {
    if (!selectOnClick) return;
    selectOnClick = false;
    const rect = canvas.getBoundingClientRect();
    const point = new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    const selected = hit(point);
    if (selected) events.select(selected);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    dirty = true;
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  canvas.addEventListener('blur', blur);
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', pointerMove);
  canvas.addEventListener('pointerleave', clearHover);
  canvas.addEventListener('pointerup', pointerUp);
  canvas.addEventListener('pointercancel', pointerUp);
  canvas.addEventListener('click', clickCanvas);
  resize();
  frame = requestAnimationFrame(tick);

  return {
    showGuide(visible: boolean) {
      guide.setVisible(visible);
      dirty = true;
    },
    guideTo(productId?: string) {
      const heading = guide.setProduct(productId);
      if (heading !== undefined) {
        yaw = heading;
        pitch = -.24;
      }
      dirty = true;
    },
    setPaused(value: boolean) {
      if (value === paused) return;
      paused = value;
      if (paused) {
        cancelAnimationFrame(frame);
        held.clear();
      } else {
        previous = performance.now();
        dirty = true;
        frame = requestAnimationFrame(tick);
      }
    },
    updateTill(state?: Parameters<typeof till.update>[0]) { till.update(state); dirty = true; },
    press(key: string, down: boolean) { if (down) held.add(key); else held.delete(key); },
    travel(id: string) {
      const area = rooms.find(value => value.id === id);
      const island = featureIslands.find(value => value.id === id);
      if (id === 'directory' || island) {
        const location = island ?? directoryKiosk;
        camera.position.set(location.x,1.69,location.z + (island ? 2.15 : 1.85));
        yaw = 0;
      } else if (area) {
        camera.position.set(area.x - Math.sign(area.x) * (area.visual === 'shirt' ? 3.4 : 3.25), 1.69, area.z);
        yaw = -Math.sign(area.x) * Math.PI / 2;
      } else {
        camera.position.set(id === 'billing' ? checkoutPoint.x : 0, 1.69, id === 'billing' ? checkoutPoint.z : 13.15);
        yaw = 0;
      }
      pitch = -.05;
      guide.reset();
      dirty = true;
    },
    dispose() {
      stopped = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', blur);
      canvas.removeEventListener('blur', blur);
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointermove', pointerMove);
      canvas.removeEventListener('pointerleave', clearHover);
      canvas.removeEventListener('pointerup', pointerUp);
      canvas.removeEventListener('pointercancel', pointerUp);
      canvas.removeEventListener('click', clickCanvas);
      geometry.dispose();
      plane.dispose();
      signFaces.dispose();
      cylinder.dispose();
      clothGeometry.dispose();
      drapeGeometry.dispose();
      till.dispose();
      guide.dispose();
      shapes.forEach(shape => shape.dispose());
      imageMaterials.forEach(material => material.dispose());
      materials.forEach(material => material.dispose());
      signs.forEach(material => material.dispose());
      textures.forEach(texture => texture.dispose());
      renderer.dispose();
    },
  };
}
