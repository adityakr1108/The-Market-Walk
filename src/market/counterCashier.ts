import * as THREE from 'three';
import cashierUrl from './assets/counter-cashier.glb?url';
import { disposeMarketModel, loadMarketModel } from './marketModel';

const motionNames = ['idle', 'talk', 'wave', 'look-around'] as const;
type Motion = (typeof motionNames)[number];
type Phase = 'scan' | 'review' | 'receipt';

export function createCounterCashier(onReady: () => void) {
  const root = new THREE.Group();
  root.name = 'Counter cashier';
  const abort = new AbortController();
  const actions = new Map<Motion, THREE.AnimationAction>();
  let character: THREE.Group | undefined;
  let mixer: THREE.AnimationMixer | undefined;
  let requested = false;
  let motion: Motion = 'idle';
  let elapsed = 0;
  let wavedFor: string | undefined;
  let reached = false;
  const armPose = new THREE.Quaternion(), forearmPose = new THREE.Quaternion();
  let arm: { upper: THREE.Object3D; forearm: THREE.Object3D; hand: THREE.Object3D } | undefined;
  const shoulder = new THREE.Vector3(), elbow = new THREE.Vector3(), wrist = new THREE.Vector3();
  const aim = new THREE.Vector3(), bend = new THREE.Vector3(), elbowTarget = new THREE.Vector3();
  const from = new THREE.Vector3(), to = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), parentRotation = new THREE.Quaternion();
  let previousPhase: Phase | undefined;

  async function load() {
    const { scene, animations } = await loadMarketModel(cashierUrl, abort.signal);
    if (abort.signal.aborted) {
      disposeMarketModel(scene);
      return;
    }
    const clips = motionNames.map(name => animations.find(clip => clip.name === name));
    scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(scene, true);
    const size = bounds.getSize(new THREE.Vector3());
    if (clips.some(clip => !clip?.tracks.length) || !Number.isFinite(size.y) || size.y <= 0) {
      disposeMarketModel(scene);
      throw new Error('The cashier model or one of its animations is incomplete.');
    }

    const center = bounds.getCenter(new THREE.Vector3());
    const scale = 2.08 / size.y;
    const body = new THREE.Group();
    body.scale.setScalar(scale);
    body.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    body.add(scene);
    root.add(body);

    const upper = scene.getObjectByName('Bip01_R_UpperArm');
    const forearm = scene.getObjectByName('Bip01_R_Forearm');
    const hand = scene.getObjectByName('Bip01_R_Hand');
    if (upper && forearm && hand) arm = { upper, forearm, hand };

    character = scene;
    mixer = new THREE.AnimationMixer(scene);
    motionNames.forEach((name, index) => {
      const action = mixer.clipAction(clips[index]);
      if (name !== 'idle') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      actions.set(name, action);
    });
    actions.get('idle').play();
    mixer.update(0);
    onReady();
  }

  function play(next: Motion, blend = true) {
    if (next === motion) return;
    const active = actions.get(motion);
    const action = actions.get(next).reset().setEffectiveWeight(1).play();
    if (blend) action.crossFadeFrom(active, .24, false);
    else active.stop();
    motion = next;
    elapsed = 0;
  }

  function rotateJoint(joint: THREE.Object3D, pivot: THREE.Vector3, before: THREE.Vector3, after: THREE.Vector3) {
    joint.parent.getWorldQuaternion(parentRotation).invert();
    from.subVectors(before, pivot).normalize().applyQuaternion(parentRotation);
    to.subVectors(after, pivot).normalize().applyQuaternion(parentRotation);
    joint.quaternion.premultiply(rotation.setFromUnitVectors(from, to));
    joint.updateWorldMatrix(false, true);
  }

  function reach(target: THREE.Vector3, grip: THREE.Vector3, weight: number) {
    if (!arm || !root.parent) return false;
    armPose.copy(arm.upper.quaternion);
    forearmPose.copy(arm.forearm.quaternion);
    reached = true;
    root.updateWorldMatrix(true, true);
    arm.upper.getWorldPosition(shoulder);
    arm.forearm.getWorldPosition(elbow);
    arm.hand.getWorldPosition(wrist);
    const upperLength = shoulder.distanceTo(elbow);
    const lowerLength = elbow.distanceTo(wrist);
    root.parent.localToWorld(aim.copy(target));
    aim.lerp(wrist, 1 - weight).sub(shoulder);
    const distance = THREE.MathUtils.clamp(aim.length(), Math.abs(upperLength - lowerLength) + .005, upperLength + lowerLength - .005);
    const along = (upperLength ** 2 + distance ** 2 - lowerLength ** 2) / (2 * distance);
    aim.normalize();
    bend.set(-.7, -1, 0).addScaledVector(aim, -bend.dot(aim)).normalize();
    elbowTarget.copy(shoulder).addScaledVector(aim, along).addScaledVector(bend, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)));
    rotateJoint(arm.upper, shoulder, elbow, elbowTarget);
    arm.forearm.getWorldPosition(elbow);
    arm.hand.getWorldPosition(wrist);
    rotateJoint(arm.forearm, elbow, wrist, aim.multiplyScalar(distance).add(shoulder));
    arm.hand.getWorldPosition(grip);
    root.parent.worldToLocal(grip);
    return true;
  }

  return {
    root, reach,
    animate(dt: number, reduced: boolean, distance: number, phase?: Phase, receiptId?: string) {
      if (distance > 13) return;

      if (!requested) {
        requested = true;
        void load().catch(error => {
          if (!abort.signal.aborted) console.warn('The counter cashier could not load.', error);
        });
      }
      if (!mixer) return;
      if (reached) {
        arm.upper.quaternion.copy(armPose);
        arm.forearm.quaternion.copy(forearmPose);
        reached = false;
      }
      if (reduced) {
        if (phase === 'receipt') wavedFor = receiptId ?? wavedFor;
        play('idle', false);
        previousPhase = phase;
        mixer.update(0);
        return;
      }

      const phaseChanged = phase !== previousPhase;
      previousPhase = phase;
      elapsed += dt;
      if (phase === 'receipt' && receiptId && receiptId !== wavedFor) {
        wavedFor = receiptId;
        play('wave');
      } else if (phase === 'scan') {
        play('idle', false);
      } else if (phase === 'review' && phaseChanged) {
        play('talk');
      } else if (motion !== 'idle' && elapsed >= (motion === 'talk' ? 3.4 : actions.get(motion).getClip().duration - .25)) {
        play('idle');
      } else if (motion === 'idle' && elapsed >= 8 && !phase) {
        play('look-around');
      }
      mixer.update(dt);
    },
    dispose() {
      abort.abort();
      if (!character) return;
      mixer.stopAllAction();
      mixer.uncacheRoot(character);
      disposeMarketModel(character);
      root.removeFromParent();
    },
  };
}
