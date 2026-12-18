import * as THREE from 'three';
import modelUrl from './assets/mira.glb?url';

function disposeModel(model: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const skeletons = new Set<THREE.Skeleton>();
  model.traverse(node => {
    if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton);
    if (!(node instanceof THREE.Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
  });
  geometries.forEach(geometry => geometry.dispose());
  const textures = new Set<THREE.Texture>();
  materials.forEach(material => {
    for (const value of Object.values(material)) {
      if (value instanceof THREE.Texture) textures.add(value);
    }
    material.dispose();
  });
  textures.forEach(texture => texture.dispose());
  skeletons.forEach(skeleton => skeleton.dispose());
}

export function createStoreAssistant(onReady: () => void) {
  const root = new THREE.Group();
  const abort = new AbortController();
  let character: THREE.Group | undefined;
  let mixer: THREE.AnimationMixer | undefined;
  let idle: THREE.AnimationAction | undefined;
  let walk: THREE.AnimationAction | undefined;
  let run: THREE.AnimationAction | undefined;

  async function load() {
    const [response, { GLTFLoader }] = await Promise.all([
      fetch(modelUrl, { signal: abort.signal }),
      import('three/addons/loaders/GLTFLoader.js'),
    ]);
    if (!response.ok) throw new Error(`Model request failed (${response.status})`);
    const loader = new GLTFLoader().register(parser => {
      // Embedded images use blob URLs. The mall allows those for images, while fetch is restricted to same-origin URLs.
      parser.textureLoader = new THREE.TextureLoader(loader.manager);
      return { name: 'market-assistant-embedded-images' };
    });
    const { scene, animations } = await loader.parseAsync(await response.arrayBuffer(), '');
    if (abort.signal.aborted) {
      disposeModel(scene);
      return;
    }
    character = scene;
    mixer = new THREE.AnimationMixer(character);
    function clipAction(name: string) {
      const clip = animations.find(animation => animation.name.endsWith('_' + name));
      return clip ? mixer?.clipAction(clip).play() : undefined;
    }
    idle = clipAction('Idle');
    walk = clipAction('Walk')?.setEffectiveWeight(0);
    run = clipAction('Run')?.setEffectiveWeight(0);
    mixer.update(0);

    // Normalize the imported rig to the mall's meter-based coordinate system.
    const bounds = new THREE.Box3().setFromObject(character, true);
    const scale = 1.68 / (bounds.max.y - bounds.min.y);
    character.scale.setScalar(scale);
    character.position.y = -bounds.min.y * scale;
    root.add(character);
    onReady();
  }

  void load().catch(error => {
    if (!abort.signal.aborted) console.warn('The store assistant model could not load.', error);
  });

  return {
    root,
    animate(dt: number, reduced: boolean, heading: number, speed: number, repositioned: boolean) {
      const turn = Math.atan2(Math.sin(heading - root.rotation.y), Math.cos(heading - root.rotation.y));
      root.rotation.y += turn * (reduced || repositioned ? 1 : 1 - Math.exp(-10 * dt));
      if (!mixer || !idle || !walk || !run) return;

      // Blend locomotion clips using the distance the character actually covered.
      const locomotion = reduced ? 0 : THREE.MathUtils.smoothstep(speed, .12, .75);
      const jogging = THREE.MathUtils.smoothstep(speed, 2.05, 3.25);
      const blend = (action: THREE.AnimationAction, weight: number) =>
        action.setEffectiveWeight(reduced ? weight : THREE.MathUtils.damp(action.getEffectiveWeight(), weight, 7, dt));
      blend(idle, 1 - locomotion);
      blend(walk, locomotion * (1 - jogging)).setEffectiveTimeScale(THREE.MathUtils.clamp(speed / 1.5, .62, 1.4));
      blend(run, locomotion * jogging).setEffectiveTimeScale(THREE.MathUtils.clamp(speed / 3.2, .72, 1.25));
      mixer.update(reduced ? 0 : dt);
    },
    dispose() {
      abort.abort();
      if (character) {
        mixer?.stopAllAction();
        mixer?.uncacheRoot(character);
        disposeModel(character);
      }
    },
  };
}
