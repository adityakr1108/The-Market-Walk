import { Camera, Scene, Vector2, type Object3D } from 'three';
import { createFloorNavigation } from './floorNavigation';
import { makeMarketGuide, type GuideStatus } from './marketGuide';

export interface ProductStop {
  point: Vector2;
  object: Object3D;
  height: number;
}

const followOffsets = [[1.65,.3],[1.35,.75],[.85,1.45],[.45,1.65],[0,1.45]];

function routeLength(start: Vector2, points: Vector2[]) {
  let distance = 0;
  for (const point of points) {
    distance += start.distanceTo(point);
    start = point;
  }
  return distance;
}

export function createMarketGuideController(
  scene: Scene, camera: Camera, stops: Map<string, ProductStop[]>,
  allowed: (x: number,z: number) => boolean,
  onStatus: (status: GuideStatus | null) => void,
  onReady: () => void,
) {
  const navigator = createFloorNavigation(allowed);
  const companion = makeMarketGuide(scene,onReady);
  const shopper = new Vector2();
  const previousShopper = new Vector2();
  const followOrigin = new Vector2(Infinity, Infinity);
  const actor = new Vector2();
  const previousActor = new Vector2();
  const candidate = new Vector2();
  const plannedFrom = new Vector2(Infinity, Infinity);
  const target = new Vector2();
  const previousTarget = new Vector2(Infinity, Infinity);
  let task: { id: string; stop?: ProductStop; path: Vector2[] } | undefined;
  let status: GuideStatus | null = null;
  let lastPlan = -Infinity;
  let actorPath: Vector2[] = [];
  let lastActorPlan = -Infinity;
  let resetPosition = true;
  let followPointReady = false;
  let enabled = true;
  let guidedStop: ProductStop | undefined;

  function report(next: GuideStatus | null) {
    if (status === next) return;
    status = next;
    onStatus(next);
  }

  function plan(time: number) {
    if (!task) return;
    const choices = stops.get(task.id) ?? [];
    let bestLength = Infinity;
    let best: { stop: ProductStop; path: Vector2[] } | undefined;
    const assigned = task.stop;
    for (const stop of assigned ? [assigned, ...choices.filter(choice => choice !== assigned)] : choices) {
      const path = navigator.route(shopper,stop.point);
      if (!path) continue;
      const length = routeLength(shopper,path);
      if (length < bestLength) {
        best = { stop,path };
        bestLength = length;
      }
      // Once assigned a shelf, stay with that shelf unless it cannot be reached.
      if (stop === assigned) break;
    }
    task.stop = best?.stop;
    task.path = best?.path ?? [];
    plannedFrom.copy(shopper);
    lastPlan = time;
    companion.markPath(shopper,task.path);
  }

  function chooseDisplayPosition(stop: ProductStop) {
    const path = task?.path ?? [];
    // Leave the shopper's approach to the shelf open.
    const approach = path.length > 1 ? path[path.length - 2] : shopper;
    const dx = stop.point.x - approach.x, dz = stop.point.y - approach.y;
    const length = Math.hypot(dx,dz);
    if (length > .1) for (const side of [.82,-.82]) {
      candidate.set(stop.point.x - dz / length * side,stop.point.y + dx / length * side);
      if (navigator.clear(stop.point,candidate)) {
        target.copy(candidate);
        return;
      }
    }
    target.copy(stop.point);
  }

  function chooseFollowPoint(yaw: number) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    for (const [side, behind] of followOffsets) {
      candidate.set(
        shopper.x + sin * behind + cos * side,
        shopper.y + cos * behind - sin * side,
      );
      if (navigator.clear(shopper,candidate)) {
        target.copy(candidate);
        return true;
      }
    }
    return false;
  }

  function walk(time: number, dt: number) {
    if (actor.distanceToSquared(target) < .018) return;
    let next = target;
    if (!navigator.clear(actor,target)) {
      if (time - lastActorPlan > 250 && (actorPath.length === 0 || previousTarget.distanceToSquared(target) > .23)) {
        actorPath = navigator.route(actor,target) ?? [];
        previousTarget.copy(target);
        lastActorPlan = time;
      }
      while (actorPath[0] && actor.distanceToSquared(actorPath[0]) < .01) actorPath.shift();
      if (!actorPath[0]) return;
      next = actorPath[0];
    } else {
      actorPath = [];
    }
    const distance = actor.distanceTo(next);
    const speed = Math.min(guidedStop ? 1.7 : 3.8,2.5 * actor.distanceTo(target));
    if (distance > 0) actor.lerp(next, Math.min(1,dt * speed / distance));
  }

  function clearRoute() {
    task = undefined;
    followOrigin.set(Infinity,Infinity);
    companion.dots.count = 0;
    report(null);
  }

  return {
    setVisible(visible: boolean) {
      enabled = visible;
      if (!visible) {
        clearRoute();
        companion.root.visible = false;
        companion.marker.visible = false;
      }
      resetPosition = true;
    },
    setProduct(id?: string) {
      if (!id) {
        clearRoute();
        return undefined;
      }
      shopper.set(camera.position.x,camera.position.z);
      task = { id, path: [] };
      plan(performance.now());
      report(task.stop ? 'leading' : 'unavailable');
      const ahead = task.path[0];
      if (ahead && shopper.distanceTo(ahead) > .95) return Math.atan2(shopper.x - ahead.x, shopper.y - ahead.y);
      return undefined;
    },
    reset() {
      resetPosition = true;
      lastPlan = -Infinity;
    },
    update(time: number, dt: number, yaw: number, reducedMotion: boolean) {
      if (!enabled) return;
      shopper.set(camera.position.x,camera.position.z);
      const shopperMoving = shopper.distanceToSquared(previousShopper) > .00001;
      if (task && time - lastPlan > 380 && (lastPlan === -Infinity || shopper.distanceToSquared(plannedFrom) > .42)) plan(time);
      // Keep the last spot when the shopper is standing and looking around.
      const stop = task?.stop;
      const hadFollowPoint = followPointReady && !resetPosition;
      const newFollowPoint = resetPosition || (!stop && (guidedStop || shopper.distanceToSquared(followOrigin) > .035));
      if (newFollowPoint) {
        const found = chooseFollowPoint(yaw);
        followOrigin.copy(shopper);
        if (resetPosition) followPointReady = false;
        if (found) followPointReady = true;
        else target.copy(actor);
      }
      if (stop && (guidedStop !== stop || resetPosition)) {
        // Place the assistant on the floor before starting a trip after a department jump.
        if (!hadFollowPoint) actor.copy(followPointReady ? target : shopper);
        chooseDisplayPosition(stop);
        followPointReady = true;
        actorPath = [];
        lastActorPlan = -Infinity;
      }
      guidedStop = stop;
      if (followPointReady) {
        previousActor.copy(actor);
        const repositioned = reducedMotion || (!stop && (!hadFollowPoint ||
          (shopperMoving && actor.distanceToSquared(shopper) < .72 && target.distanceToSquared(shopper) >= 1)));
        if (repositioned) {
          actor.copy(target);
          actorPath = [];
          lastActorPlan = -Infinity;
        } else {
          walk(time,dt);
        }

        const distanceCovered = actor.distanceTo(previousActor);
        const walking = !repositioned && distanceCovered > .001;
        const heading = walking
          ? Math.atan2(actor.x - previousActor.x,actor.y - previousActor.y)
          : Math.atan2(shopper.x - actor.x,shopper.y - actor.y);
        const gap = actor.distanceTo(shopper);
        const inFront = (shopper.x - actor.x) * Math.sin(yaw) + (shopper.y - actor.y) * Math.cos(yaw) > gap * .5;
        companion.root.visible = gap > .85 && !(!stop && shopperMoving && inFront);
        companion.root.position.set(actor.x,0,actor.y);
        companion.animate(dt,reducedMotion,heading,walking ? distanceCovered / dt : 0,repositioned);
      } else {
        companion.root.visible = false;
      }
      if (stop) {
        const atDisplay = actor.distanceToSquared(target) < .055;
        const arrived = shopper.distanceTo(stop.point) < 1.05;
        if (arrived) companion.dots.count = 0;
        report(arrived ? 'arrived' : atDisplay ? 'waiting' : 'leading');
      } else if (task) {
        report('unavailable');
      }
      resetPosition = false;
      previousShopper.copy(shopper);
      companion.showProduct(time,reducedMotion,task?.stop);
    },
    dispose: companion.dispose,
  };
}
