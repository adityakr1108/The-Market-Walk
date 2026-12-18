import { Vector2 } from 'three';

const step = .5;
const left = -10.5;
const top = -15;
const width = 43;
const depth = 61;

export function createFloorNavigation(allowed: (x: number, z: number) => boolean) {
  const cells = Array.from({ length: width * depth }, (_, index) =>
    new Vector2(left + (index % width) * step, top + Math.floor(index / width) * step));
  const open = cells.map(point => allowed(point.x, point.y));

  function clear(from: Vector2, to: Vector2) {
    const count = Math.max(1, Math.ceil(from.distanceTo(to) / .15));
    for (let index = 0; index <= count; index++) {
      const t = index / count;
      if (!allowed(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t)) return false;
    }
    return true;
  }

  function closest(point: Vector2) {
    const col = Math.round((point.x - left) / step);
    const row = Math.round((point.y - top) / step);
    let best = -1;
    let distance = Infinity;
    for (let y = Math.max(0, row - 3); y <= Math.min(depth - 1, row + 3); y++) {
      for (let x = Math.max(0, col - 3); x <= Math.min(width - 1, col + 3); x++) {
        const index = y * width + x;
        if (!open[index]) continue;
        const gap = cells[index].distanceToSquared(point);
        if (gap < distance && clear(point, cells[index])) {
          best = index;
          distance = gap;
        }
      }
    }
    return best;
  }

  function route(from: Vector2, to: Vector2): Vector2[] | undefined {
    if (clear(from, to)) return [to.clone()];
    const start = closest(from), end = closest(to);
    if (start === -1 || end === -1) return;
    const parent = new Int32Array(cells.length).fill(-1);
    const queue = [start];
    parent[start] = start;
    for (let next = 0; next < queue.length && parent[end] === -1; next++) {
      const index = queue[next], col = index % width, row = Math.floor(index / width);
      const neighbors = [
        col > 0 ? index - 1 : -1, col < width - 1 ? index + 1 : -1,
        row > 0 ? index - width : -1, row < depth - 1 ? index + width : -1,
      ];
      for (const neighbor of neighbors) {
        if (open[neighbor] && parent[neighbor] === -1 && clear(cells[index], cells[neighbor])) {
          parent[neighbor] = index;
          queue.push(neighbor);
        }
      }
    }
    if (parent[end] === -1) return;
    const waypoints = [to];
    for (let index = end; index !== start; index = parent[index]) waypoints.push(cells[index]);
    waypoints.push(cells[start]);
    waypoints.reverse();

    const simplified: Vector2[] = [];
    let fromPoint = from;
    for (let index = 0; index < waypoints.length;) {
      let last = waypoints.length - 1;
      while (last > index && !clear(fromPoint, waypoints[last])) last--;
      fromPoint = waypoints[last];
      simplified.push(fromPoint.clone());
      index = last + 1;
    }
    return simplified;
  }
  return { clear, route };
}
