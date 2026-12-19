import * as THREE from 'three';
import modelUrl from './assets/mira.glb?url';
import { disposeMarketModel, loadMarketModel } from './marketModel';

export function createStoreAssistant(onReady: () => void) {
  const root = new THREE.Group();
  const abort = new AbortController();
  let character: THREE.Group | undefined;
  let mixer: THREE.AnimationMixer | undefined;
  let idle: THREE.AnimationAction | undefined;
  let walk: THREE.AnimationAction | undefined;
  let run: THREE.AnimationAction | undefined;

  async function load() {
    const { scene, animations } = await loadMarketModel(modelUrl, abort.signal);
    if (abort.signal.aborted) {
      disposeMarketModel(scene);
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
        disposeMarketModel(character);
      }
    },
  };
}
