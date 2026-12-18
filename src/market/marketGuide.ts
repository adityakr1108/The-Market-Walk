import * as THREE from 'three';
import { createStoreAssistant } from './storeAssistant';

export type GuideStatus = 'leading' | 'waiting' | 'arrived' | 'unavailable';

export function makeMarketGuide(scene: THREE.Scene, onReady: () => void) {
  const assistant = createStoreAssistant(onReady);
  const { root } = assistant;
  scene.add(root);

  const cone = new THREE.ConeGeometry(.1, .25, 14);
  const circle = new THREE.CircleGeometry(1, 20);
  const amber = new THREE.MeshBasicMaterial({ color: '#ffe198' });
  const trailPaint = new THREE.MeshBasicMaterial({ color: '#157b69', side: THREE.DoubleSide });
  const shadowPaint = new THREE.MeshBasicMaterial({ color: '#153b32', transparent: true, opacity: .20, depthWrite: false });

  const shadow = new THREE.Mesh(circle,shadowPaint);
  shadow.rotation.x = -Math.PI/2;
  shadow.position.y = .025;
  shadow.scale.set(.28,.21,1);
  root.add(shadow);
  root.visible = false;

  const marker = new THREE.Mesh(cone, amber);
  marker.rotation.z = Math.PI;
  marker.visible = false;
  scene.add(marker);
  const dots = new THREE.InstancedMesh(circle,trailPaint,72);
  dots.frustumCulled = false;
  dots.count = 0;
  scene.add(dots);
  const dot = new THREE.Object3D();
  dot.rotation.x = -Math.PI / 2;
  dot.scale.set(.063,.063,.063);

  function markPath(start: THREE.Vector2, path: THREE.Vector2[]) {
    let count = 0;
    let current = start;
    let next = .48;
    for (const target of path) {
      const distance = current.distanceTo(target);
      while (next < distance && count < dots.instanceMatrix.count) {
        const fraction = next / distance;
        dot.position.set(THREE.MathUtils.lerp(current.x,target.x,fraction),.07,THREE.MathUtils.lerp(current.y,target.y,fraction));
        dot.updateMatrix();
        dots.setMatrixAt(count++,dot.matrix);
        next += .48;
      }
      next -= distance;
      current = target;
      if (count >= dots.instanceMatrix.count) break;
    }
    dots.count = count;
    dots.instanceMatrix.needsUpdate = true;
  }

  const markPosition = new THREE.Vector3();
  function showProduct(time: number, reduced: boolean, highlighted?: { object: THREE.Object3D; height: number }) {
    marker.visible = Boolean(highlighted);
    if (highlighted) {
      highlighted.object.getWorldPosition(markPosition);
      marker.position.copy(markPosition);
      marker.position.y += highlighted.height + (reduced ? 0 : Math.sin(time * .005) * .075);
    }
  }

  return {
    root, dots, marker, markPath, showProduct, animate: assistant.animate,
    dispose() {
      assistant.dispose();
      for (const geometry of [cone,circle]) geometry.dispose();
      for (const material of [amber,trailPaint,shadowPaint]) material.dispose();
      dots.dispose();
    },
  };
}
