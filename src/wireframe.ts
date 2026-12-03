import { Box3, ShapeUtils, Vector2, Vector3 } from 'three';

export interface Segment {
  component: string;
  start: Vector3;
  end: Vector3;
  occluded: boolean;
}

export interface Junction {
  component: string;
  position: Vector3;
}

const header = 'component_id,x1,y1,z1,x2,y2,z2';

export function parseSegments(csv: string): Segment[] {
  const rows = csv.trim().split(/\r?\n/);
  const columns = (rows.shift() ?? '').split(',').map(cell => cell.trim());
  const occlusionColumn = columns[7];
  const hasOcclusion = columns.length === 8 &&
    ['occluded', 'oculded', 'occulded'].includes(occlusionColumn);
  if (columns.slice(0, 7).join(',') !== header || (columns.length !== 7 && !hasOcclusion)) {
    throw new Error(`Expected CSV header: ${header},occluded (occluded is optional)`);
  }

  const segments = rows.flatMap((row, index) => {
    if (!row.trim()) return [];
    const fields = row.split(',').map(cell => cell.trim());
    const component = fields[0];
    const cells = fields.slice(1, 7);
    const coordinates = cells.map(Number);
    if (!component || fields.length !== columns.length ||
        cells.some((cell, i) => !cell || !Number.isFinite(coordinates[i]))) {
      throw new Error(`Invalid segment on CSV line ${index + 2}.`);
    }
    const occlusion = hasOcclusion ? fields[7].toLowerCase() : 'false';
    if (occlusion !== 'true' && occlusion !== 'false') {
      throw new Error(`Expected true or false for ${occlusionColumn} on CSV line ${index + 2}.`);
    }
    const start = new Vector3(...coordinates.slice(0, 3));
    const end = new Vector3(...coordinates.slice(3));
    if (start.equals(end)) {
      throw new Error(`Segment on CSV line ${index + 2} has identical endpoints.`);
    }
    return [{ component, start, end, occluded: occlusion === 'true' }];
  });
  if (segments.length === 0) throw new Error('The CSV contains no segments.');
  return segments;
}

function componentGroups(segments: Segment[]) {
  const groups = new Map<string, Segment[]>();
  for (const segment of segments) {
    const group = groups.get(segment.component) ?? [];
    group.push(segment);
    groups.set(segment.component, group);
  }

  return groups;
}

function componentTolerance(group: Segment[]) {
  const bounds = new Box3().setFromPoints(group.flatMap(({ start, end }) => [start, end]));
  return bounds.getSize(new Vector3()).length() * 1e-6;
}

function segmentLine({ start, end }: Segment) {
  const direction = end.clone().sub(start);
  const length = direction.length();
  return { start, end, direction: direction.divideScalar(length), length };
}

function contains(line: ReturnType<typeof segmentLine>, point: Vector3, tolerance: number) {
  const offset = point.clone().sub(line.start);
  const distance = Math.max(0, Math.min(line.length, offset.dot(line.direction)));
  return offset.addScaledVector(line.direction, -distance).length() <= tolerance;
}

export function findJunctions(segments: Segment[]): Junction[] {
  const groups = componentGroups(segments);
  const junctions: Junction[] = [];
  for (const [component, group] of groups) {
    const tolerance = componentTolerance(group);
    const positions: Vector3[] = [];
    const add = (point: Vector3) => {
      if (!positions.some(existing => existing.distanceTo(point) <= tolerance)) {
        positions.push(point);
      }
    };

    const lines = group.map(segmentLine);

    for (const [index, a] of lines.entries()) {
      for (let j = index + 1; j < lines.length; j++) {
        const b = lines[j];
        for (const point of [a.start, a.end]) if (contains(b, point, tolerance)) add(point);
        for (const point of [b.start, b.end]) if (contains(a, point, tolerance)) add(point);

        // Use the closest points on the supporting lines for interior crossings.
        const normal = a.direction.clone().cross(b.direction);
        const denominator = normal.lengthSq();
        if (denominator === 0) continue;
        const offset = b.start.clone().sub(a.start);
        const alongA = offset.clone().cross(b.direction).dot(normal) / denominator;
        const alongB = offset.cross(a.direction).dot(normal) / denominator;
        if (alongA <= 0 || alongA >= a.length || alongB <= 0 || alongB >= b.length) continue;
        const pointA = a.start.clone().addScaledVector(a.direction, alongA);
        const pointB = b.start.clone().addScaledVector(b.direction, alongB);
        if (pointA.distanceTo(pointB) <= tolerance) add(pointA.lerp(pointB, 0.5));
      }
    }
    junctions.push(...positions.map(position => ({ component, position })));
  }
  return junctions;
}

interface Face {
  axis: number;
  triangles: Vector3[];
}

export function findFaces(segments: Segment[], junctions: Junction[]): Face[] {
  const faces: Face[] = [];
  for (const [component, group] of componentGroups(segments)) {
    const points = junctions.filter(junction => junction.component === component)
      .map(junction => junction.position);
    const tolerance = componentTolerance(group);
    const neighbors = points.map(() => new Set<number>());
    for (const segment of group) {
      const line = segmentLine(segment);
      const onSegment = points.map((point, index) => ({
        point, index, distance: point.clone().sub(line.start).dot(line.direction),
      })).filter(({ point }) => contains(line, point, tolerance))
        .sort((a, b) => a.distance - b.distance);
      for (let i = 1; i < onSegment.length; i++) {
        const a = onSegment[i - 1].index;
        const b = onSegment[i].index;
        neighbors[a].add(b);
        neighbors[b].add(a);
      }
    }

    // Each face has a corner that determines its supporting plane.
    const planes: { origin: Vector3; normal: Vector3 }[] = [];
    const emitted = new Set<string>();
    for (const [vertex, origin] of points.entries()) {
      const adjacent = [...neighbors[vertex]];
      for (const [i, a] of adjacent.entries()) {
        const u = points[a].clone().sub(origin);
        for (let j = i + 1; j < adjacent.length; j++) {
          const v = points[adjacent[j]].clone().sub(origin);
          const normal = u.clone().cross(v);
          if (normal.length() <= tolerance * Math.max(u.length(), v.length())) continue;
          normal.normalize();
          if (planes.some(plane =>
            plane.normal.clone().cross(normal).lengthSq() <= 1e-12 &&
            Math.abs(origin.clone().sub(plane.origin).dot(plane.normal)) <= tolerance
          )) continue;
          planes.push({ origin, normal });
          faces.push(...facesInPlane(points, neighbors, origin, normal, tolerance, emitted));
        }
      }
    }
  }
  return faces;
}

function facesInPlane(
  points: Vector3[], neighbors: Set<number>[], origin: Vector3,
  normal: Vector3, tolerance: number, emitted: Set<string>,
): Face[] {
  const magnitudes = normal.toArray().map(Math.abs);
  const axis = magnitudes.indexOf(Math.max(...magnitudes));
  const u = new Vector3().setComponent((axis + 1) % 3, 1).cross(normal).normalize();
  const v = normal.clone().cross(u);
  const offsets = points.map(point => point.clone().sub(origin));
  const inPlane = offsets.map(offset => Math.abs(offset.dot(normal)) <= tolerance);
  const projected = offsets.map(offset => new Vector2(offset.dot(u), offset.dot(v)));
  const ordered = neighbors.map((adjacent, i) => {
    if (!inPlane[i]) return [];
    const angle = (j: number) => Math.atan2(projected[j].y - projected[i].y, projected[j].x - projected[i].x);
    return [...adjacent].filter(j => inPlane[j]).sort((a, b) => angle(a) - angle(b));
  });

  const visited = new Set<number>();
  const faces: Face[] = [];
  for (const [start, adjacent] of ordered.entries()) {
    for (const next of adjacent) {
      let a = start;
      let b = next;
      const path: number[] = [];
      const indices = new Map<number, number>();
      while (!visited.has(a * points.length + b)) {
        visited.add(a * points.length + b);
        indices.set(a, path.length);
        path.push(a);
        const repeated = indices.get(b);
        if (repeated !== undefined) {
          // Split off closed loops as the walk returns from branches.
          const loop = path.splice(repeated);
          loop.forEach(index => indices.delete(index));
          const contour = loop.map(index => projected[index]);
          // The clockwise exterior walk and zero-area branches are discarded.
          if (loop.length >= 3 && ShapeUtils.area(contour) > tolerance ** 2) {
            const key = [...loop].sort((x, y) => x - y).join(',');
            if (!emitted.has(key)) {
              const triangles = ShapeUtils.triangulateShape(contour, [])
                .flatMap(triangle => triangle.map(index => points[loop[index]]));
              if (triangles.length > 0) {
                faces.push({ axis, triangles });
                emitted.add(key);
              }
            }
          }
        }
        const reverse = ordered[b].indexOf(a);
        [a, b] = [b, ordered[b][(reverse + ordered[b].length - 1) % ordered[b].length]];
      }
    }
  }
  return faces;
}

export const sampleSegments = parseSegments(`component_id,x1,y1,z1,x2,y2,z2
0,0,0,0,8,0,0
0,8,0,0,8,0,2
0,8,0,2,5,0,2
0,5,0,2,5,0,5
0,5,0,5,0,0,5
0,0,0,5,0,0,0
0,0,4,0,8,4,0
0,8,4,0,8,4,2
0,8,4,2,5,4,2
0,5,4,2,5,4,5
0,5,4,5,0,4,5
0,0,4,5,0,4,0
0,0,0,0,0,4,0
0,8,0,0,8,4,0
0,8,0,2,8,4,2
0,5,0,2,5,4,2
0,5,0,5,5,4,5
0,0,0,5,0,4,5`);
