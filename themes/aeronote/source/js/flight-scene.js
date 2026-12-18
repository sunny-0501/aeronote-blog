import * as THREE from './vendor/three.module.min.js';
import { GLTFLoader } from '../models/GLTFLoader.js';

const TAU = Math.PI * 2;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (t) => (t = clamp(t, 0, 1)) * t * (3 - 2 * t);
const easeOutCubic = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;
const easeInOutCubic = (t) => {
  t = clamp(t, 0, 1);
  return t < 0.5 ? 4 * t ** 3 : 1 - ((-2 * t + 2) ** 3) / 2;
};
const BASE_BANK = -0.022;
const BASE_PITCH = -0.022;
export const TAKEOFF_DURATION = 8;
export const TAKEOFF_PHASES = { rotation: 3.45, liftoff: 4.12, gearUp: 4.9, handoff: 7.05 };
const RUNWAY_HEIGHT = -1.62;
const METRE = 0.197;
const GEAR_CONTACT_HEIGHT = -1.68;
const MAIN_GEAR_X = 0.77;
const DEPARTURE_FOG = new THREE.Fog(0x8a9082, 70, 211);
const DEPARTURE_SUN = new THREE.Vector3(-0.56, 0.38, 0.72).normalize();
const DEPARTURE_VIEW = new THREE.Vector3(-23, 0.65, 7.3);
const VIEW_DIRECTION = new THREE.Vector3(-8, 1.7, 9).normalize();
const VIEW_TARGET = new THREE.Vector3(0.2, 0.18, 0.1);

// All scroll shots use the same aircraft, world direction and lighting.
// Positions are deliberately restrained: the source model is a medium-detail web asset.
export const FLIGHT_SHOTS = [
  { at: 0, direction: [-0.64, 0.21, 0.74], distance: 1, target: [0.2, 0.18, 0.1], shift: 0.34, bank: -0.022, pitch: -0.022 },
  { at: 0.2, direction: [-0.62, 0.20, 0.76], distance: 0.97, target: [0.1, 0.18, 0.3], shift: 0.32, bank: -0.025, pitch: -0.022 },
  { at: 0.55, direction: [-0.35, 0.19, 0.92], distance: 0.76, target: [-0.8, -0.1, 1.7], shift: 0.17, bank: -0.045, pitch: -0.025 },
  { at: 0.8, direction: [-0.28, 0.47, 0.84], distance: 0.9, target: [0.1, 0.1, 0.5], shift: 0.27, bank: -0.065, pitch: -0.035 },
  { at: 1, direction: [-0.62, 0.24, 0.74], distance: 1.12, target: [0.2, 0.18, 0.1], shift: 0.34, bank: -0.022, pitch: -0.022 },
];

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Monotone cubic interpolation keeps the nose and tail smooth without overshoot.
function profileSampler(rows) {
  const slopes = rows.map((row, i) => row.map((value, channel) => {
    if (!channel) return 0;
    if (i === 0) return (rows[1][channel] - value) / (rows[1][0] - row[0]);
    if (i === rows.length - 1) {
      return (value - rows[i - 1][channel]) / (row[0] - rows[i - 1][0]);
    }
    const before = (value - rows[i - 1][channel]) / (row[0] - rows[i - 1][0]);
    const after = (rows[i + 1][channel] - value) / (rows[i + 1][0] - row[0]);
    if (before * after <= 0) return 0;
    const h0 = row[0] - rows[i - 1][0];
    const h1 = rows[i + 1][0] - row[0];
    const w0 = 2 * h1 + h0;
    const w1 = h1 + 2 * h0;
    return (w0 + w1) / (w0 / before + w1 / after);
  }));
  return (x) => {
    x = clamp(x, rows[0][0], rows[rows.length - 1][0]);
    let index = 0;
    while (index < rows.length - 2 && rows[index + 1][0] < x) index += 1;
    const a = rows[index];
    const b = rows[index + 1];
    const h = b[0] - a[0];
    const t = (x - a[0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const values = [x];
    for (let channel = 1; channel < a.length; channel += 1) {
      values.push((2 * t3 - 3 * t2 + 1) * a[channel]
        + (t3 - 2 * t2 + t) * h * slopes[index][channel]
        + (-2 * t3 + 3 * t2) * b[channel]
        + (t3 - t2) * h * slopes[index + 1][channel]);
    }
    return values;
  };
}

function geometryFrom(positions, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (indices) geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function mergeGeometry(geometries) {
  const positions = [];
  const indices = [];
  let offset = 0;
  for (const geometry of geometries) {
    const attribute = geometry.getAttribute('position');
    positions.push(...attribute.array);
    if (geometry.index) {
      for (const index of geometry.index.array) indices.push(index + offset);
    } else {
      for (let index = 0; index < attribute.count; index += 1) indices.push(index + offset);
    }
    offset += attribute.count;
    geometry.dispose();
  }
  return geometryFrom(positions, indices);
}

function surfacePoint(sample, x, angle, offset = 0) {
  const row = sample(x);
  return [x, row[3] + (row[1] + offset) * Math.cos(angle),
    (row[2] + offset) * Math.sin(angle)];
}

function smoothRingSeam(geometry, rows, columns) {
  const normals = geometry.getAttribute('normal');
  const normal = new THREE.Vector3();
  const other = new THREE.Vector3();
  for (let row = 0; row <= rows; row += 1) {
    const first = row * (columns + 1);
    const last = first + columns;
    normal.fromBufferAttribute(normals, first).add(other.fromBufferAttribute(normals, last)).normalize();
    normals.setXYZ(first, normal.x, normal.y, normal.z);
    normals.setXYZ(last, normal.x, normal.y, normal.z);
  }
}

function makeFuselage(rows, colored = true, lengthSegments = colored ? 152 : 40, radialSegments = colored ? 64 : 24) {
  const sample = profileSampler(rows);
  const positions = [];
  const indices = [];
  const colors = [];
  const upper = new THREE.Color(0xffffff);
  const lower = new THREE.Color(0xb8c7d1);
  const shade = new THREE.Color();
  for (let i = 0; i <= lengthSegments; i += 1) {
    const x = lerp(rows[0][0], rows[rows.length - 1][0], i / lengthSegments);
    for (let j = 0; j <= radialSegments; j += 1) {
      const angle = j / radialSegments * TAU;
      positions.push(...surfacePoint(sample, x, angle));
      if (colored) {
        shade.copy(lower).lerp(upper, smoothstep((Math.cos(angle) + 1) / 1.65));
        colors.push(shade.r, shade.g, shade.b);
      }
      if (i < lengthSegments && j < radialSegments) {
        const a = i * (radialSegments + 1) + j;
        const b = a + 1;
        const c = a + radialSegments + 1;
        indices.push(a, b, c, b, c + 1, c);
      }
    }
  }
  const geometry = geometryFrom(positions, indices);
  if (colored) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  smoothRingSeam(geometry, lengthSegments, radialSegments);
  return { geometry, sample };
}

function orientSurface(positions, indices, sample) {
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const outward = new THREE.Vector3();
  for (let triangle = 0; triangle < indices.length; triangle += 3) {
    a.fromArray(positions, indices[triangle] * 3);
    b.fromArray(positions, indices[triangle + 1] * 3);
    c.fromArray(positions, indices[triangle + 2] * 3);
    const normal = b.sub(a).cross(c.sub(a));
    if (normal.lengthSq() < 1e-16) continue;
    outward.set(0, a.y - sample(a.x)[3], a.z);
    if (normal.dot(outward) < 0) {
      for (let i = 0; i < indices.length; i += 3) {
        [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
      }
    }
    break;
  }
  return geometryFrom(positions, indices);
}

function paintStrip(sample, start, end, top, bottom, side, offset = 0.008) {
  const positions = [];
  const indices = [];
  const segments = 104;
  const across = 8;
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const x = lerp(start, end, t);
    for (let j = 0; j <= across; j += 1) {
      positions.push(...surfacePoint(sample, x, side * lerp(top(x, t), bottom(x, t), j / across), offset));
      if (i < segments && j < across) {
        const a = i * (across + 1) + j;
        indices.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
      }
    }
  }
  return orientSurface(positions, indices, sample);
}

function cockpitPatch(sample, corners, side, offset, expansion = 1) {
  const positions = [];
  const indices = [];
  const center = corners.reduce((sum, p) => [sum[0] + p[0] / 4, sum[1] + p[1] / 4], [0, 0]);
  const points = corners.map((p) => [lerp(center[0], p[0], expansion), lerp(center[1], p[1], expansion)]);
  for (let i = 0; i <= 10; i += 1) {
    for (let j = 0; j <= 6; j += 1) {
      const u = i / 10;
      const v = j / 6;
      const x = lerp(lerp(points[0][0], points[1][0], u), lerp(points[3][0], points[2][0], u), v);
      const angle = lerp(lerp(points[0][1], points[1][1], u), lerp(points[3][1], points[2][1], u), v);
      positions.push(...surfacePoint(sample, x, side * angle, offset));
      if (i < 10 && j < 6) {
        const a = i * 7 + j;
        indices.push(a, a + 1, a + 7, a + 1, a + 8, a + 7);
      }
    }
  }
  return orientSurface(positions, indices, sample);
}

function roundedRectangle(width, height, radius, steps = 5) {
  const points = [];
  for (let corner = 0; corner < 4; corner += 1) {
    const angle = corner * Math.PI / 2;
    const cx = (corner === 0 || corner === 3 ? 1 : -1) * (width / 2 - radius);
    const cy = (corner < 2 ? 1 : -1) * (height / 2 - radius);
    for (let j = 0; j <= steps; j += 1) {
      const a = angle + j / steps * Math.PI / 2;
      points.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
    }
  }
  return points;
}

function cabinDetails(sample, config, materials) {
  const group = new THREE.Group();
  const windowParts = [];
  const frameParts = [];
  const doorLines = [];
  const doors = [-4.02, -0.9, 2.0, 3.63].map((x) => x * config.stretch);
  const mapPoint = (x, y, side, offset) => {
    const row = sample(x);
    const angle = Math.acos(clamp((y - row[3]) / row[1], -0.98, 0.98));
    return surfacePoint(sample, x, side * angle, offset);
  };
  for (const side of [-1, 1]) {
    for (let i = 0; i < config.windows; i += 1) {
      const x = lerp(-4.15, 3.9, i / (config.windows - 1)) * config.stretch;
      if (doors.some((door) => Math.abs(door - x) < 0.13)) continue;
      for (const frame of [true, false]) {
        const points = roundedRectangle(frame ? 0.106 : 0.082, frame ? 0.156 : 0.133, 0.026);
        const positions = mapPoint(x, 0.19, side, frame ? 0.009 : 0.015);
        const indices = [];
        for (const point of points) positions.push(...mapPoint(x + point[0], 0.19 + point[1], side, frame ? 0.009 : 0.015));
        for (let p = 0; p < points.length; p += 1) indices.push(0, p + 1, (p + 1) % points.length + 1);
        (frame ? frameParts : windowParts).push(orientSurface(positions, indices, sample));
      }
    }
    for (const x of doors) {
      const points = roundedRectangle(0.19, 0.51, 0.048, 6);
      for (let i = 0; i < points.length; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        doorLines.push(...mapPoint(x + a[0], 0.10 + a[1], side, 0.013),
          ...mapPoint(x + b[0], 0.10 + b[1], side, 0.013));
      }
      // Small recessed handle, kept geometric rather than a texture or label.
      doorLines.push(...mapPoint(x - 0.035, 0.065, side, 0.015),
        ...mapPoint(x + 0.035, 0.065, side, 0.015));
    }
  }
  group.add(new THREE.Mesh(mergeGeometry(frameParts), materials.frame));
  group.add(new THREE.Mesh(mergeGeometry(windowParts), materials.glass));
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(doorLines, 3));
  group.add(new THREE.LineSegments(lines, materials.doorLine));
  return group;
}

// A closed NACA-style airfoil loft, including camber, taper, sweep and wing flex.
// Rows: span, leading-edge X, chord, rise, thickness/chord.
function airfoilGeometry(rows, { vertical = false, segments = 64, materialAt = () => 0 } = {}) {
  const sample = profileSampler(rows);
  const around = 48;
  const positions = [];
  const indices = [];
  const groups = [];
  let groupMaterial = -1;
  let groupStart = 0;
  for (let i = 0; i <= segments; i += 1) {
    const span = lerp(rows[0][0], rows[rows.length - 1][0], i / segments);
    const row = sample(span);
    for (let j = 0; j <= around; j += 1) {
      const angle = j / around * TAU;
      const u = (1 - Math.cos(angle)) / 2;
      const thickness = 5 * row[4] * row[2] * (0.2969 * Math.sqrt(u) - 0.126 * u
        - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
      const camber = vertical ? 0 : Math.sin(Math.PI * u) * row[2] * 0.018;
      const offset = Math.sign(Math.sin(angle)) * thickness;
      const x = row[1] + row[2] * u;
      positions.push(x, vertical ? span : row[3] + camber + offset,
        vertical ? row[3] + offset : span);
      if (i < segments && j < around) {
        const material = materialAt(span, u);
        if (material !== groupMaterial) {
          if (groupMaterial !== -1) groups.push([groupStart, indices.length - groupStart, groupMaterial]);
          groupStart = indices.length;
          groupMaterial = material;
        }
        const a = i * (around + 1) + j;
        const b = a + 1;
        const c = a + around + 1;
        if (vertical) indices.push(a, b, c, b, c + 1, c);
        else indices.push(a, c, b, b, c, c + 1);
      }
    }
  }
  groups.push([groupStart, indices.length - groupStart, groupMaterial]);
  // Close both ends; the root is hidden inside the fuselage.
  for (const end of [0, segments]) {
    const row = sample(end ? rows[rows.length - 1][0] : rows[0][0]);
    const center = positions.length / 3;
    positions.push(row[1] + row[2] / 2, vertical ? row[0] : row[3], vertical ? row[3] : row[0]);
    const start = indices.length;
    for (let j = 0; j < around; j += 1) {
      const a = end * (around + 1) + j;
      if ((end === 0) !== vertical) indices.push(center, a + 1, a);
      else indices.push(center, a, a + 1);
    }
    groups.push([start, indices.length - start, materialAt(row[0], 0.5)]);
  }
  const geometry = geometryFrom(positions, indices);
  smoothRingSeam(geometry, segments, around);
  for (const group of groups) geometry.addGroup(...group);
  return geometry;
}

function revolvedGeometry(points, { chevrons = false, materials = false, along = 64, around = 64 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, radius]) => new THREE.Vector3(x, radius, 0)), false, 'centripetal');
  const positions = [];
  const indices = [];
  const geometryGroups = [];
  let previousMaterial = -1;
  let start = 0;
  for (let i = 0; i <= along; i += 1) {
    const t = i / along;
    const p = curve.getPoint(t);
    for (let j = 0; j <= around; j += 1) {
      const angle = j / around * TAU;
      const tooth = chevrons ? Math.cos(angle * 12) * 0.045 * (Math.exp(-t * 70) + Math.exp(-(1 - t) * 70)) : 0;
      positions.push(p.x + tooth, p.y * Math.cos(angle), p.y * Math.sin(angle));
      if (i < along && j < around) {
        const material = materials ? (t < 0.35 ? 0 : t < 0.64 ? 1 : 2) : 0;
        if (material !== previousMaterial) {
          if (previousMaterial !== -1) geometryGroups.push([start, indices.length - start, previousMaterial]);
          start = indices.length;
          previousMaterial = material;
        }
        const a = i * (around + 1) + j;
        const b = a + 1;
        const c = a + around + 1;
        indices.push(a, c, b, b, c, c + 1);
      }
    }
  }
  geometryGroups.push([start, indices.length - start, previousMaterial]);
  const geometry = geometryFrom(positions, indices);
  smoothRingSeam(geometry, along, around);
  for (const group of geometryGroups) geometry.addGroup(...group);
  return geometry;
}

function fanGeometry() {
  const positions = [];
  const indices = [];
  for (let blade = 0; blade < 22; blade += 1) {
    const base = positions.length / 3;
    for (let i = 0; i <= 7; i += 1) {
      const t = i / 7;
      const radius = lerp(0.095, 0.354, t);
      for (let j = 0; j <= 3; j += 1) {
        const v = j / 3;
        const angle = blade / 22 * TAU + 0.34 * t * t + (v - 0.5) * lerp(0.33, 0.20, t);
        positions.push(-0.59 + 0.065 * (v - 0.5) + 0.065 * t, radius * Math.cos(angle), radius * Math.sin(angle));
        if (i < 7 && j < 3) {
          const a = base + i * 4 + j;
          indices.push(a, a + 4, a + 1, a + 1, a + 4, a + 5);
        }
      }
    }
  }
  return geometryFrom(positions, indices);
}

function makeEngine(config, materials) {
  const group = new THREE.Group();
  const shell = revolvedGeometry([
    [0.72, 0.36], [0.50, 0.415], [0.04, 0.495], [-0.46, 0.515],
    [-0.78, 0.493], [-0.89, 0.468], [-0.925, 0.44], [-0.90, 0.414],
    [-0.83, 0.389], [-0.58, 0.365], [-0.23, 0.35], [0.15, 0.337], [0.72, 0.315],
  ], { chevrons: !config.airbus, materials: true });
  group.add(new THREE.Mesh(shell, [materials.wing, materials.lip, materials.intake]));
  const fan = new THREE.Group();
  fan.name = 'fan';
  fan.add(new THREE.Mesh(fanGeometry(), materials.fan));
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.36, 64), materials.intake);
  disc.rotation.y = -Math.PI / 2;
  const thrust = new THREE.Mesh(new THREE.ConeGeometry(0.19, 1.45, 24, 2, true), materials.thrust);
  thrust.name = 'thrust-plume';
  thrust.rotation.z = -Math.PI / 2;
  thrust.position.x = 1.16;
  thrust.scale.set(0.18, 1, 0.18);
  thrust.visible = false;
  group.add(thrust);
  disc.position.x = -0.39;
  group.add(disc);
  const spinner = revolvedGeometry([[-0.40, 0.112], [-0.52, 0.105], [-0.65, 0.075], [-0.73, 0.032], [-0.75, 0.001]], { along: 32, around: 40 });
  fan.add(new THREE.Mesh(spinner, materials.spinner));
  group.add(fan);
  group.add(new THREE.Mesh(revolvedGeometry([[1.03, 0.015], [0.91, 0.11], [0.64, 0.205], [0.35, 0.225]], { along: 32, around: 40 }), materials.exhaust));
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.497, 0.494, 0.021, 64, 1, true), materials.orange);
  band.rotation.z = Math.PI / 2;
  band.position.x = 0.055;
  group.add(band);
  if (config.airbus) group.scale.set(1.03, 1.06, 1.06);
  return group;
}

function makeContrailGeometry() {
  const positions = [];
  const indices = [];
  const uvs = [];
  for (let i = 0; i <= 40; i += 1) {
    const t = i / 40;
    const x = lerp(0.65, 17, t);
    const width = lerp(0.012, 0.12, t);
    const y = -0.85 - 0.12 * t + Math.sin(t * Math.PI) * 0.045;
    for (const side of [-1, 1]) {
      positions.push(x, y + side * width * 0.85, side * width * 0.53);
      uvs.push(t, (side + 1) / 2);
    }
    if (i < 40) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = geometryFrom(positions, indices);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geometry;
}

function aircraftConfig(model) {
  const airbus = model === 'a350';
  return {
    airbus,
    stretch: airbus ? 1.035 : 1,
    mainWheelAxles: airbus ? [-0.25, 0, 0.25] : [-0.18, 0.18],
    windows: airbus ? 52 : 49,
    rows: airbus ? [
      [-6.12, 0.001, 0.001, -0.015], [-6.00, 0.13, 0.12, -0.005],
      [-5.78, 0.28, 0.27, 0.02], [-5.43, 0.43, 0.43, 0.04],
      [-4.88, 0.575, 0.58, 0.05], [-4.05, 0.65, 0.645, 0.05],
      [-2.2, 0.66, 0.65, 0.05], [1.75, 0.65, 0.64, 0.05],
      [3.0, 0.60, 0.585, 0.075], [3.92, 0.48, 0.465, 0.13],
      [4.7, 0.30, 0.285, 0.20], [5.45, 0.125, 0.12, 0.26],
      [5.98, 0.035, 0.035, 0.29], [6.15, 0.001, 0.001, 0.30],
    ] : [
      [-5.90, 0.001, 0.001, -0.04], [-5.78, 0.14, 0.13, -0.025],
      [-5.52, 0.30, 0.29, 0.01], [-5.10, 0.46, 0.455, 0.035],
      [-4.55, 0.57, 0.565, 0.045], [-3.75, 0.62, 0.61, 0.045],
      [-2.3, 0.63, 0.62, 0.045], [1.65, 0.62, 0.61, 0.045],
      [2.9, 0.58, 0.57, 0.06], [3.75, 0.48, 0.46, 0.10],
      [4.55, 0.32, 0.30, 0.16], [5.25, 0.15, 0.145, 0.22],
      [5.75, 0.05, 0.05, 0.25], [5.93, 0.001, 0.001, 0.26],
    ],
  };
}

function makeAircraft(model, materials) {
  const config = aircraftConfig(model);
  const group = new THREE.Group();
  group.name = model;
  const gearParts = [];
  const wingMeshes = [];
  const airflow = new THREE.Group();
  airflow.name = 'airflow';
  const { geometry, sample } = makeFuselage(config.rows);
  group.add(new THREE.Mesh(geometry, materials.body));
  const sweep = (x) => lerp(Math.PI, 2.13 - 1.36 * smoothstep((x + 2.5) / 8.2),
    smoothstep((x + 5.15 * config.stretch) / 0.85));
  const thrustParts = [];
  const navy = [];
  const accents = [];
  for (const side of [-1, 1]) {
    navy.push(paintStrip(sample, -5.15 * config.stretch, 5.65 * config.stretch, sweep, () => Math.PI, side));
    accents.push(paintStrip(sample, -2.9, 5.35 * config.stretch,
      (x, t) => sweep(x) - 0.012 - 0.034 * Math.sin(Math.PI * t),
      (x) => sweep(x) - 0.012, side, 0.011));
  }
  group.add(new THREE.Mesh(mergeGeometry(navy), materials.navy));
  group.add(new THREE.Mesh(mergeGeometry(accents), materials.orange));
  group.add(cabinDetails(sample, config, materials));

  const cockpit = [];
  const frames = [];
  const masks = [];
  const noseOffset = config.airbus ? -0.19 : 0;
  const panels = [
    [[-5.32, 0.15], [-4.94, 0.20], [-4.86, 0.87], [-5.24, 0.82]],
    [[-4.90, 0.23], [-4.53, 0.40], [-4.47, 1.13], [-4.82, 1.01]],
    [[-4.49, 0.43], [-4.20, 0.57], [-4.15, 1.20], [-4.43, 1.16]],
  ];
  for (const side of [-1, 1]) {
    if (config.airbus) {
      masks.push(cockpitPatch(sample,
        [[-5.58, 0.07], [-4.26, 0.40], [-4.23, 1.32], [-5.48, 1.0]], side, 0.012));
    }
    for (const panel of panels) {
      const corners = panel.map(([x, angle]) => [x + noseOffset, angle]);
      frames.push(cockpitPatch(sample, corners, side, 0.017, 1.055));
      cockpit.push(cockpitPatch(sample, corners, side, 0.024));
    }
  }
  if (masks.length) group.add(new THREE.Mesh(mergeGeometry(masks), materials.mask));
  group.add(new THREE.Mesh(mergeGeometry(frames), config.airbus ? materials.mask : materials.frame));
  group.add(new THREE.Mesh(mergeGeometry(cockpit), materials.cockpit));

  const wingRows = config.airbus ? [
    [0.43, -1.16, 3.38, -0.16, 0.115], [1.2, -0.83, 2.94, -0.08, 0.105],
    [2.5, -0.02, 2.12, 0.05, 0.095], [4.1, 1.14, 1.14, 0.30, 0.085],
    [5.25, 2.02, 0.55, 0.63, 0.075], [5.67, 2.37, 0.34, 0.89, 0.07],
    [5.83, 2.57, 0.25, 1.22, 0.065], [5.88, 2.71, 0.10, 1.53, 0.055],
  ] : [
    [0.43, -1.19, 3.49, -0.16, 0.115], [1.2, -0.87, 3.03, -0.08, 0.105],
    [2.5, -0.01, 2.10, 0.06, 0.093], [4.15, 1.15, 1.19, 0.31, 0.082],
    [5.16, 2.04, 0.61, 0.61, 0.07], [5.69, 2.66, 0.27, 0.82, 0.06],
    [5.95, 3.00, 0.045, 0.91, 0.055],
  ];
  const wingSample = profileSampler(wingRows);
  const wing = airfoilGeometry(wingRows, {
    segments: config.airbus ? 96 : 64, materialAt: (span) => span > 5.7 ? 1 : 0,
  });
  const tailRows = [
    [0.28, 3.44 * config.stretch, 1.93, 0.28, 0.10],
    [0.9, 3.86 * config.stretch, 1.48, 0.34, 0.09],
    [1.8, 4.52 * config.stretch, 0.87, 0.49, 0.075],
    [2.52, 5.10 * config.stretch, 0.26, 0.68, 0.065],
    [2.61, 5.25 * config.stretch, 0.055, 0.71, 0.06],
  ];
  const stabilizer = airfoilGeometry(tailRows, { segments: 36 });
  const seamPositions = [];
  const fans = [];
  const engine = makeEngine(config, materials);
  const pylonRows = [
    [-1.57, 0.001, 0.001, -0.27], [-1.25, 0.15, 0.065, -0.22],
    [-0.75, 0.29, 0.078, -0.20], [-0.04, 0.16, 0.065, -0.18], [0.42, 0.001, 0.001, -0.16],
  ];
  const pylon = makeFuselage(pylonRows, false).geometry;
  const fairing = makeFuselage([
    [-0.56, 0.001, 0.001, 0], [-0.36, 0.06, 0.075, 0],
    [0.06, 0.065, 0.078, 0], [0.43, 0.032, 0.035, 0.02], [0.68, 0.001, 0.001, 0.04],
  ], false).geometry;
  const navGeometry = new THREE.SphereGeometry(0.027, 10, 8);
  for (const side of [-1, 1]) {
    const wingMesh = new THREE.Mesh(wing, [materials.wing, materials.orange]);
    wingMesh.scale.z = side;
    wingMeshes.push({ mesh: wingMesh, side });
    group.add(wingMesh);
    const tail = new THREE.Mesh(stabilizer, materials.wing);
    tail.scale.z = side;
    group.add(tail);
    const nacelle = side === -1 ? engine : engine.clone(true);
    nacelle.position.set(-1.25, -0.80, side * 2.08);
    group.add(nacelle);
    fans.push(nacelle.getObjectByName('fan'));
    thrustParts.push(nacelle.getObjectByName('thrust-plume'));
    const enginePylon = new THREE.Mesh(pylon, materials.wing);
    enginePylon.position.z = side * 2.08;
    group.add(enginePylon);
    const mainGear = new THREE.Group();
    mainGear.name = 'main-gear';
    mainGear.position.set(0.72, -0.15, side * 0.62);
    const mainStrut = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.87, 0.085), materials.gear);
    mainStrut.position.y = -0.42;
    mainGear.add(mainStrut);
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.55, 0.052), materials.gear);
    brace.position.set(-0.17, -0.36, side * 0.08);
    brace.rotation.z = -0.3;
    mainGear.add(brace);
    const truck = new THREE.Mesh(new THREE.BoxGeometry(config.airbus ? 0.66 : 0.50, 0.075, 0.09), materials.gear);
    truck.position.set(0, -0.79, 0);
    mainGear.add(truck);
    const mainWheels = [];
    for (const axle of config.mainWheelAxles) {
      for (const offset of [-0.12, 0.12]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.14, 24), materials.tire);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(axle, -0.98, offset);
        mainGear.add(wheel);
        mainWheels.push(wheel);
      }
    }
    group.add(mainGear);
    gearParts.push({ pivot: mainGear, wheels: mainWheels, retract: -1.15, radius: 0.225 });
    for (const span of [1.48, 2.8, 3.9]) {
      const row = wingSample(span);
      const pod = new THREE.Mesh(fairing, materials.wing);
      pod.position.set(row[1] + row[2] * 0.85, row[3] - 0.10, side * span);
      group.add(pod);
    }
    for (const fraction of [0.19, 0.73]) {
      for (let i = 0; i < 34; i += 1) {
        for (const t of [i / 34, (i + 1) / 34]) {
          const span = lerp(0.95, 5.18, t);
          const row = wingSample(span);
          const u = fraction;
          const thickness = 5 * row[4] * row[2] * (0.2969 * Math.sqrt(u) - 0.126 * u
            - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
          seamPositions.push(row[1] + row[2] * u,
            row[3] + Math.sin(Math.PI * u) * row[2] * 0.018 + thickness + 0.006, side * span);
        }
      }
    }
    const last = wingRows[wingRows.length - 1];
    const light = new THREE.Mesh(navGeometry, side === 1 ? materials.red : materials.green);
    light.position.set(last[1] + last[2] * 0.5, last[3] + 0.015, side * last[0]);
    group.add(light);
  }
  const noseGear = new THREE.Group();
  noseGear.name = 'nose-gear';
  noseGear.position.set(-4.55, -0.13, 0);
  const noseStrut = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.96, 0.07), materials.gear);
  noseStrut.position.y = -0.49;
  noseGear.add(noseStrut);
  const noseFork = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.05), materials.gear);
  noseFork.position.set(0.03, -0.8, 0);
  noseGear.add(noseFork);
  const noseWheels = [];
  for (const offset of [-0.13, 0.13]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 20), materials.tire);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(0, -1.0, offset);
    noseGear.add(wheel);
    noseWheels.push(wheel);
  }
  group.add(noseGear);
  gearParts.push({ pivot: noseGear, wheels: noseWheels, retract: -1.32, radius: 0.16 });
  for (const side of [-1, 1]) {
    const tipWake = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.72, 0.39, side * 5.5), new THREE.Vector3(2.4, 0.34, side * 5.92),
      new THREE.Vector3(4.7, 0.2, side * 6.35), new THREE.Vector3(8.1, 0.03, side * 6.75),
    ]);
    const engineWake = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.66, -0.27, side * 2.08), new THREE.Vector3(1.4, -0.24, side * 2.12),
      new THREE.Vector3(3.8, -0.19, side * 2.24), new THREE.Vector3(6.4, -0.12, side * 2.4),
    ]);
    airflow.add(new THREE.Mesh(new THREE.TubeGeometry(tipWake, 34, 0.013, 6, false), materials.airflow));
    airflow.add(new THREE.Mesh(new THREE.TubeGeometry(engineWake, 34, 0.017, 6, false), materials.airflow));
  }
  airflow.visible = false;
  group.add(airflow);
  const seams = new THREE.BufferGeometry();
  seams.setAttribute('position', new THREE.Float32BufferAttribute(seamPositions, 3));
  group.add(new THREE.LineSegments(seams, materials.seam));
  const fin = airfoilGeometry([
    [0.28, 3.23 * config.stretch, 2.35, 0, 0.12],
    [0.80, 3.56 * config.stretch, 1.96, 0, 0.105],
    [1.62, 4.16 * config.stretch, 1.28, 0, 0.085],
    [2.36, 4.69 * config.stretch, 0.78, 0, 0.07],
    [config.airbus ? 2.93 : 2.82, 4.98 * config.stretch, 0.52, 0, 0.065],
  ], { vertical: true, segments: 52, materialAt: (span) => span > 2.12 ? 1 : 0 });
  group.add(new THREE.Mesh(fin, [materials.navy, materials.orange]));
  group.rotation.set(BASE_BANK, 0, BASE_PITCH);
  group.position.y = 0.08;
  return { group, fans, gearParts, airflow, wingMeshes, thrustParts, fanParts: [] };
}
const REAL_AIRCRAFT_LENGTH = { b787: 12.4, a350: 13.2 };

// The legacy aircraft use packed UV atlases. Mask livery rectangles in their
// 1600-unit reference coordinates while retaining the panel and window details.
function neutralLivery(doc, original, model) {
  const image = original.image;
  const texture = canvasTexture(doc, image.width, image.height, (ctx, width, height) => {
    ctx.scale(width / 1600, height / 1600);
    ctx.drawImage(image, 0, 0, 1600, 1600);
    const fill = (x, y, w, h, paint = '#e0e0dc') => {
      ctx.fillStyle = paint;
      ctx.fillRect(x, y, w, h);
    };
    if (model === 'a350') {
      for (const rect of [[140, 96, 171, 380], [970, 118, 346, 53], [946, 150, 171, 68],
        [605, 271, 363, 180], [65, 471, 267, 485], [714, 595, 337, 46], [928, 630, 177, 63],
        [372, 729, 106, 149], [1054, 785, 375, 187], [853, 1056, 610, 107], [10, 1237, 903, 334]]) fill(...rect, '#f5f5f2');
      return;
    }
    const pixels = ctx.getImageData(0, 0, width, height);
    for (let y = 0; y < Math.ceil(height * 0.74); y += 1) {
      const v = y / height * 1600;
      for (let x = 0; x < width; x += 1) {
        const i = (x + y * width) * 4;
        const r = pixels.data[i];
        const g = pixels.data[i + 1];
        const b = pixels.data[i + 2];
        const blue = b - r > 16 && b - g > 7;
        if (!blue) continue;
        const u = x / width * 1600;
        const cabin = (v >= 287 && v < 301 && u > 300 && u < 1215)
          || (v >= 702 && v < 716 && u > 381 && u < 1292);
        if (cabin && r > 39 && g < 138 && b - r < 61) continue;
        pixels.data[i] = 219;
        pixels.data[i + 1] = 220;
        pixels.data[i + 2] = 218;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    fill(0, 0, 304, 230);
    fill(1294, 415, 306, 234);
    fill(133, 317, 1243, 77);
    fill(216, 742, 1349, 65);
    fill(365, 681, 231, 17);
    fill(375, 725, 214, 21);
    fill(1349, 402, 61, 36);
    fill(186, 810, 56, 34);
  });
  texture.flipY = original.flipY;
  texture.channel = original.channel;
  texture.wrapS = original.wrapS;
  texture.wrapT = original.wrapT;
  texture.anisotropy = 8;
  return texture;
}

function makeRealAircraft(gltf, model, materials, doc, textures) {
  const group = new THREE.Group();
  group.name = `${model}-realistic`;
  group.userData.sharedAsset = true;
  const asset = gltf.scene.clone(true);
  asset.userData.sharedAsset = true;
  const bounds = new THREE.Box3().setFromObject(asset);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = REAL_AIRCRAFT_LENGTH[model] / Math.max(size.z, 0.001);
  asset.scale.setScalar(scale);
  asset.rotation.y = Math.PI / 2;
  asset.position.set(-center.z * scale, -center.y * scale, center.x * scale);
  const fanParts = [];
  let livery;
  asset.traverse((object) => {
    object.userData.sharedAsset = true;
    if (!object.isMesh) return;
    const nodeName = (object.name || '').toLowerCase();
    if (/^wing_text$/.test(nodeName) || (model === 'b787' && /^cube(?:_\d+)?$/.test(nodeName))) {
      object.visible = false;
      return;
    }
    if (/^(fan|fan2)_eng[12]$/.test(nodeName)) {
      object.geometry.computeBoundingBox();
      const center = object.geometry.boundingBox.getCenter(new THREE.Vector3()).multiply(object.scale);
      const anchor = center.clone().applyQuaternion(object.quaternion).add(object.position);
      fanParts.push({ mesh: object, center, anchor, base: object.quaternion.clone(), angle: 0 });
    }
    object.frustumCulled = false;
    object.castShadow = true;
    object.receiveShadow = true;
    const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
    const materialsCopy = sourceMaterials.map((material) => {
      const copy = material.clone();
      const materialName = (material.name || '').toLowerCase();
      if ('roughness' in copy) copy.roughness = Math.max(0.42, Math.min(copy.roughness, 0.62));
      if ('metalness' in copy) copy.metalness = Math.min(copy.metalness, 0.18);
      if ('envMapIntensity' in copy) copy.envMapIntensity = 0.62;
      if (copy.map && /^(?:texture_)?(?:boe|a350xwb)_png/.test(copy.map.name.toLowerCase())) {
        if (!livery) {
          livery = neutralLivery(doc, copy.map, model);
          textures.add(livery);
          group.userData.ownedLivery = livery;
        }
        copy.map = livery;
      }
      if (model === 'b787' && materialName === 'ac3dmat1_004') {
        copy.color.set(0x27343a);
        copy.roughness = 0.34;
      }
      return copy;
    });
    object.userData.ownedAircraftMaterials = materialsCopy;
    object.material = materialsCopy.length === 1 ? materialsCopy[0] : materialsCopy;
  });
  group.add(asset);

  const gearParts = makeDepartureGear(group, model, materials);
  return { group, fans: [], gearParts, airflow: null, wingMeshes: [], thrustParts: [], fanParts };
}

// The source meshes have closed/retracted undercarriages and no gear animation.
function makeDepartureGear(group, model, materials) {
  const parts = [];
  for (const [x, z, radius, axles] of [
    [MAIN_GEAR_X, -0.78, 0.14, [-0.145, 0.145]],
    [MAIN_GEAR_X, 0.78, 0.14, [-0.145, 0.145]],
    [model === 'b787' ? -4.48 : -4.8, 0, 0.096, [0]],
  ]) {
    const nose = z === 0;
    const pivot = new THREE.Group();
    const attachY = nose ? -0.96 : -0.80;
    pivot.position.set(x, attachY, z);
    const axleY = GEAR_CONTACT_HEIGHT + radius - attachY;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.041, -axleY, 12), materials.gear);
    strut.position.y = axleY / 2;
    pivot.add(strut);
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(nose ? 0.12 : 0.34, 0.045, 0.13), materials.gear);
    bogie.position.y = axleY;
    pivot.add(bogie);
    const wheels = [];
    for (const axle of axles) {
      for (const offset of [-0.078, 0.078]) {
        const wheel = new THREE.Group();
        wheel.position.set(axle, axleY, offset);
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.07, 24), materials.tire);
        tire.rotation.x = Math.PI / 2;
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.53, radius * 0.53, 0.074, 12), materials.gear);
        hub.rotation.x = Math.PI / 2;
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.12, radius * 0.12, 0.076, 8), materials.tire);
        cap.rotation.x = Math.PI / 2;
        cap.position.x = radius * 0.34;
        wheel.add(tire, hub, cap);
        pivot.add(wheel);
        wheels.push(wheel);
      }
    }
    pivot.traverse((part) => { if (part.isMesh) part.castShadow = true; });
    group.add(pivot);
    parts.push({ pivot, wheels, radius, retract: nose ? 1.47 : -1.47 });
  }
  return parts;
}


function canvasTexture(doc, width, height, draw) {
  const canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('A 2D canvas is required to paint the flight scene.');
  draw(context, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 1;
  return texture;
}

function cloudTexture(doc) {
  return canvasTexture(doc, 768, 384, (ctx) => {
    const random = seededRandom(787350);
    for (let i = 0; i < 58; i += 1) {
      const x = 55 + random() * 658;
      const y = 176 + Math.sin(x / 115) * 19 + (random() - 0.5) * 108;
      const radiusX = 26 + random() * 53;
      const radiusY = radiusX * (0.46 + random() * 0.48);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((random() - 0.5) * 0.28);
      ctx.scale(1, radiusY / radiusX);
      const gradient = ctx.createRadialGradient(-radiusX * 0.12, -radiusX * 0.19, radiusX * 0.05, 0, 0, radiusX);
      gradient.addColorStop(0, 'rgba(255,255,255,0.82)');
      gradient.addColorStop(0.48, 'rgba(251,253,255,0.61)');
      gradient.addColorStop(1, 'rgba(224,237,246,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(-radiusX, -radiusX, radiusX * 2, radiusX * 2);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-atop';
    const shade = ctx.createLinearGradient(0, 46, 0, 342);
    shade.addColorStop(0, 'rgba(255,255,255,0.95)');
    shade.addColorStop(0.42, 'rgba(246,250,253,0.88)');
    shade.addColorStop(1, 'rgba(142,171,192,0.8)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 768, 384);
  });
}

function contrailTexture(doc) {
  return canvasTexture(doc, 256, 32, (ctx, width, height) => {
    const length = ctx.createLinearGradient(0, 0, width, 0);
    length.addColorStop(0, 'rgba(255,255,255,0)');
    length.addColorStop(0.07, 'rgba(255,255,255,0.6)');
    length.addColorStop(0.26, 'rgba(255,255,255,0.5)');
    length.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = length;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'destination-in';
    const edge = ctx.createLinearGradient(0, 0, 0, height);
    edge.addColorStop(0, 'rgba(255,255,255,0)');
    edge.addColorStop(0.5, '#ffffff');
    edge.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, width, height);
  });
}

function makeAirport(doc, runway, materials) {
  const random = seededRandom(521041);
  const textures = [];
  const airportMaterials = [];
  const metres = (value) => value * METRE;
  const useMaterial = (material) => { airportMaterials.push(material); return material; };
  const pending = [];
  const loader = new THREE.TextureLoader();
  const loadTexture = (name, colorSpace) => {
    let texture;
    pending.push(new Promise((resolve, reject) => {
      texture = loader.load(new URL('../images/departure/' + name + '.jpg', import.meta.url).href, resolve, undefined, reject);
    }));
    texture.colorSpace = colorSpace;
    textures.push(texture);
    return texture;
  };
  const panorama = loadTexture('airport-panorama', THREE.SRGBColorSpace);
  const asphalt = loadTexture('asphalt-color', THREE.SRGBColorSpace);
  const asphaltNormal = loadTexture('asphalt-normal', THREE.NoColorSpace);
  const grass = loadTexture('grass-color', THREE.SRGBColorSpace);
  for (const texture of [asphalt, asphaltNormal, grass]) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 12;
  }
  const skyMaterial = useMaterial(new THREE.MeshBasicMaterial({
    color: 0xf4ede8, map: panorama, side: THREE.BackSide,
    fog: false, toneMapped: false, depthWrite: false,
  }));
  const dome = new THREE.SphereGeometry(238, 96, 64);
  const domeUV = dome.getAttribute('uv');
  // Compress the photographed tree line toward the horizon while keeping the cloud shapes above it.
  for (let i = 0; i < domeUV.count; i += 1) {
    const v = domeUV.getY(i);
    const adjustment = v < 0.5 ? 0 : 0.026 * smoothstep((v - 0.5) / 0.04) * (1 - smoothstep((v - 0.55) / 0.15));
    domeUV.setY(i, v + adjustment);
  }
  const sky = new THREE.Mesh(dome, skyMaterial);
  sky.scale.x = -1;
  sky.frustumCulled = false;
  runway.add(sky);

  const surface = (width, depth, x, z, material, offset = 0, tileSize = 1) => {
    const geometry = new THREE.PlaneGeometry(width, depth);
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i += 1) {
      uv.setXY(i, ((uv.getX(i) - 0.5) * width + x) / tileSize, ((uv.getY(i) - 0.5) * depth - z) / tileSize);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, RUNWAY_HEIGHT + offset, z);
    runway.add(mesh);
    return mesh;
  };
  const rough = (color, map = null) => useMaterial(new THREE.MeshStandardMaterial({ color, map, roughness: 0.98, envMapIntensity: 0.12 }));
  const white = rough(0xd6d1c0);
  const yellow = rough(0xdab745);
  for (const paint of [white, yellow]) {
    paint.polygonOffset = true;
    paint.polygonOffsetFactor = -1;
    paint.polygonOffsetUnits = -2;
    paint.roughness = 0.88;
  }
  const edge = useMaterial(new THREE.MeshStandardMaterial({
    color: 0xcabf9f, emissive: 0xe5d0a3, emissiveIntensity: 0.8, roughness: 0.66,
  }));
  const asphaltMaterial = rough(0x878a8e, asphalt);
  asphaltMaterial.normalMap = asphaltNormal;
  asphaltMaterial.normalScale.set(0.22, 0.22);
  asphaltMaterial.roughness = 0.84;
  const taxiMaterial = rough(0xa6a4a0, asphalt);
  const tyreTraces = useMaterial(new THREE.MeshBasicMaterial({ color: 0x242628, transparent: true, opacity: 0.42, depthWrite: false }));
  const runwayLength = metres(1500);
  const halfWidth = metres(45) / 2;
  surface(470, 360, 0, 0, rough(0xc1c7b8, grass), -0.036, 3.3);
  surface(runwayLength, metres(56), 10, 0, rough(0x777b7d, asphalt), -0.016, 4.2);
  surface(runwayLength, halfWidth * 2, 10, 0, asphaltMaterial, 0, 4.2);
  surface(runwayLength, metres(24), 10, -24, taxiMaterial, -0.006, 4.2);
  surface(runwayLength - 1, metres(0.20), 10, -24, yellow, 0.006);
  const lampBaseGeometry = new THREE.CylinderGeometry(0.027, 0.035, 0.04, 9);
  const lampHeadGeometry = new THREE.CylinderGeometry(0.017, 0.021, 0.024, 9);
  const lampBase = rough(0x62686a);
  const addEdgeLight = (x, z) => {
    const base = new THREE.Mesh(lampBaseGeometry, lampBase);
    const lens = new THREE.Mesh(lampHeadGeometry, edge);
    base.position.set(x, RUNWAY_HEIGHT + 0.011, z);
    lens.position.set(x, RUNWAY_HEIGHT + 0.043, z);
    runway.add(base, lens);
  };
  for (const side of [-1, 1]) {
    surface(runwayLength - 1, metres(0.28), 10, side * (halfWidth - 0.25), white, 0.006);
    for (let x = -129; x < 145; x += metres(50)) addEdgeLight(x, side * (halfWidth + 0.19));
  }
  for (let x = -129; x < 148; x += metres(53)) surface(metres(23), metres(0.75), x, 0, white, 0.007);
  for (let i = 0; i < 23; i += 1) {
    const length = 6 + random() * 22;
    const z = (i % 2 ? 1 : -1) * (0.52 + random() * 0.66);
    surface(length, 0.016 + random() * 0.078, -48 + random() * 117, z, tyreTraces, 0.004);
  }

  const box = (length, height, depth, x, y, z, material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, height, depth), material);
    mesh.position.set(x, RUNWAY_HEIGHT + y + height / 2, z);
    runway.add(mesh);
  };
  // The horizon, tree line and hangar come from the photographed airfield.
  // Small ground vehicles add a local scale cue without obscuring it.
  const airportVan = rough(0xd9d8cf);
  const vehicleGlass = rough(0x333f49);
  const vehicleTire = rough(0x2a2a29);
  for (const [x, z] of [[-32, -25], [21, -26], [35, -26.9]]) {
    box(0.92, 0.25, 0.35, x, 0.09, z, airportVan);
    box(0.42, 0.20, 0.343, x + 0.08, 0.30, z, airportVan);
    box(0.21, 0.11, 0.351, x - 0.01, 0.34, z, vehicleGlass);
    for (const offset of [-0.27, 0.28]) {
      for (const side of [-0.14, 0.14]) box(0.13, 0.13, 0.11, x + offset, 0, z + side, vehicleTire);
    }
  }

  const shadowMap = groundShadowTexture(doc);
  textures.push(shadowMap);
  materials.groundShadow.map = shadowMap;
  const shadow = surface(14, 5.8, 0, 0, materials.groundShadow, 0.008);
  shadow.visible = false;
  return { shadow, sky, panorama, textures, ready: Promise.allSettled(pending), materials: airportMaterials };
}

function groundShadowTexture(doc) {
  return canvasTexture(doc, 256, 128, (ctx, width, height) => {
    const gradient = ctx.createRadialGradient(width * 0.5, height * 0.5, 2, width * 0.5, height * 0.5, width * 0.5);
    gradient.addColorStop(0, 'rgba(5,24,37,0.48)');
    gradient.addColorStop(0.36, 'rgba(8,32,47,0.24)');
    gradient.addColorStop(1, 'rgba(8,32,47,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  });
}

function createMaterials() {
  const paint = (color, extra = {}) => new THREE.MeshPhysicalMaterial({
    color, metalness: 0.18, roughness: 0.3, clearcoat: 0.55,
    clearcoatRoughness: 0.24, envMapIntensity: 0.75, ...extra,
  });
  return {
    body: paint(0xf7fafc, { vertexColors: true }),
    wing: paint(0xe6eef3, { metalness: 0.27, roughness: 0.34 }),
    navy: paint(0x122e47, { metalness: 0.28 }),
    orange: paint(0xbd6039, { metalness: 0.15, roughness: 0.36 }),
    glass: paint(0x112d40, { roughness: 0.16, metalness: 0.45, clearcoat: 1, envMapIntensity: 1.2 }),
    cockpit: paint(0x203c50, { roughness: 0.14, metalness: 0.48, clearcoat: 1, envMapIntensity: 1.3 }),
    frame: paint(0xbacbd5, { metalness: 0.5, roughness: 0.32 }),
    mask: paint(0x0b1b28, { roughness: 0.34 }),
    lip: paint(0xc8d6de, { metalness: 0.82, roughness: 0.22, envMapIntensity: 1.2 }),
    intake: new THREE.MeshStandardMaterial({ color: 0x101b25, metalness: 0.32, roughness: 0.53 }),
    fan: new THREE.MeshStandardMaterial({ color: 0x465967, metalness: 0.78, roughness: 0.31, side: THREE.DoubleSide }),
    spinner: paint(0x8ba0ad, { metalness: 0.85, roughness: 0.24 }),
    exhaust: new THREE.MeshStandardMaterial({ color: 0x465462, metalness: 0.8, roughness: 0.4, side: THREE.DoubleSide }),
    seam: new THREE.LineBasicMaterial({ color: 0x526a79, transparent: true, opacity: 0.23, depthWrite: false }),
    thrust: new THREE.MeshBasicMaterial({ color: 0xb9e9ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    cloudVolume: new THREE.MeshStandardMaterial({ color: 0xeaf5fb, roughness: 1, transparent: true, opacity: 0.11, depthWrite: false }),
    groundShadow: new THREE.MeshBasicMaterial({ color: 0x071d2b, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }),
    gear: new THREE.MeshStandardMaterial({ color: 0x8797a2, metalness: 0.58, roughness: 0.36 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x202a32, roughness: 0.82 }),
    airflow: new THREE.MeshBasicMaterial({ color: 0xd9efff, transparent: true, opacity: 0.28, depthWrite: false }),
    doorLine: new THREE.LineBasicMaterial({ color: 0x435c70, transparent: true, opacity: 0.3, depthWrite: false }),
    red: new THREE.MeshStandardMaterial({ color: 0xe46253, emissive: 0xf04c39, emissiveIntensity: 0.6, roughness: 0.25 }),
    green: new THREE.MeshStandardMaterial({ color: 0x84c6ac, emissive: 0x52c7a0, emissiveIntensity: 0.6, roughness: 0.25 }),
  };
}

function disposeGeometry(root) {
  const geometries = new Set();
  if (root) root.traverse((object) => {
    for (const material of object.userData.ownedAircraftMaterials || []) material.dispose();
    if (object.userData.sharedAsset) return;
    if (object.geometry && !object.isSprite) geometries.add(object.geometry);
  });
  geometries.forEach((geometry) => geometry.dispose());
}

function disposeLoadedAsset(gltf) {
  const geometries = new Set();
  const materials = new Set();
  const maps = new Set();
  gltf.scene?.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) maps.add(value);
    }
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
  maps.forEach(texture => texture.dispose());
}

/**
 * Widebody hero and photographed-airfield composite. X is longitudinal (nose = -X), Y is up,
 * and Z is span. All animation is owned by a single, visibility-aware RAF.
 */
export function createFlightScene({
  canvas, theme = 'day', model = 'b787', motion = true,
  onReady = () => {}, onError = () => {}, onModelState = () => {},
} = {}) {
  let currentTheme = theme === 'night' ? 'night' : 'day';
  let currentModel = model === 'a350' ? 'a350' : 'b787';
  let motionEnabled = Boolean(motion);
  let renderer = null;
  let fanParts = [];
  let scene = null;
  let camera = null;
  let materials = null;
  let aircraft = null;
  let fans = [];
  let wingMeshes = [];
  let fanAngle = 0;
  let fanRate = 18;
  let gearParts = [];
  let airflowGroup = null;
  let thrustParts = [];
  let groundShadow = null;
  let airportSky;
  let sunlight;
  let departureEnvironment;
  let departureAssetsReady = false;
  let departureAssetsSettled = false;
  let departurePanorama;
  const assetCache = new Map();
  const assetLoader = new GLTFLoader();
  let assetReady = false;
  const canPlayTakeoff = () => realAircraft && departureAssetsReady;
  let realAircraft = false;
  let modelRequest = 0;
  let runway = null;
  let takeoff = null;
  let clouds = [];
  let stars = null;
  let lights = null;
  let environment = null;
  let studioMap = null;
  let resizeObserver = null;
  let intersectionObserver = null;
  let doc = null;
  let win = null;
  let parent = null;
  let disposed = false;
  let failed = false;
  let contextLost = false;
  let errorReported = false;
  let ready = false;
  let inViewport = true;
  let hasSize = false;
  let raf = 0;
  let lastTime = 0;
  let elapsed = 0;
  let width = 1;
  let height = 1;
  let cameraRadius = 20;
  let fitSamples = [];
  let flyby = null;
  let scrollDirty = true;
  let resetScroll = true;
  let lastScroll = 0;
  let scrollBank = 0;
  let shotProgress = 0;
  let observationEnabled = false;
  let introTime = 1.5;
  const textures = new Set();
  const ownedMaterials = new Set();
  const environmentStrength = new Map();
  const pointer = { x: 0, y: 0, clientX: 0, clientY: 0, active: false, dirty: false };
  const drag = { active: false, id: null, x: 0, y: 0, yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0 };
  const pose = { bank: BASE_BANK, yaw: 0, pitch: BASE_PITCH };
  const cameraSpherical = new THREE.Spherical().setFromVector3(VIEW_DIRECTION);
  const shotDirection = new THREE.Vector3();
  const shotTarget = new THREE.Vector3();
  const shotEnd = new THREE.Vector3();
  let shotBank = BASE_BANK;
  let shotPitch = BASE_PITCH;
  const scratch = new THREE.Vector3();
  const fanAxis = new THREE.Vector3(1, 0, 0);
  const fanRotation = new THREE.Quaternion();
  const cameraDirection = new THREE.Vector3();
  const cameraRight = new THREE.Vector3();

  function notify(callback, value) {
    if (typeof callback !== 'function') return;
    try { callback(value); } catch { /* Consumer callbacks do not own the render loop. */ }
  }

  // The scene clock pauses when hidden; report completion from that same clock.
  function finishFlyby(reason = 'complete') {
    if (!flyby) return;
    const onComplete = flyby.onComplete;
    flyby = null;
    notify(onComplete, { completed: reason === 'complete', reason });
  }

  function reportError(error) {
    if (errorReported || disposed) return;
    errorReported = true;
    notify(onError, error instanceof Error ? error : new Error(String(error)));
  }

  function cancelFrame() {
    if (raf && win) win.cancelAnimationFrame(raf);
    raf = 0;
    lastTime = 0;
  }

  function canRender() {
    return !disposed && !failed && !contextLost && hasSize && inViewport && doc && !doc.hidden;
  }

  function requestFrame() {
    if (canRender() && !raf) raf = win.requestAnimationFrame(frame);
  }

  function updateCamera() {
    const progress = motionEnabled ? shotProgress : 0;
    const index = Math.max(0, FLIGHT_SHOTS.findIndex((shot, i) => i < FLIGHT_SHOTS.length - 1 && progress <= FLIGHT_SHOTS[i + 1].at));
    const a = FLIGHT_SHOTS[index];
    const b = FLIGHT_SHOTS[index + 1];
    const t = smoothstep((progress - a.at) / (b.at - a.at));
    shotDirection.set(...a.direction).lerp(shotEnd.set(...b.direction), t).normalize();
    cameraSpherical.setFromVector3(shotDirection);
    const intro = motionEnabled ? 1 + (1 - smoothstep(introTime / 1.5)) * 0.025 : 1;
    cameraSpherical.radius = cameraRadius * (width < 700 ? 1.11 : 1) * Math.max(width < 700 ? 0.94 : 0.76, lerp(a.distance, b.distance, t)) * intro;
    cameraSpherical.phi = clamp(cameraSpherical.phi + drag.pitch, 0.85, 1.42);
    cameraSpherical.theta += drag.yaw;
    shotTarget.set(...a.target).lerp(shotEnd.set(...b.target), t);
    shotBank = lerp(a.bank, b.bank, t);
    shotPitch = lerp(a.pitch, b.pitch, t);
    camera.position.setFromSpherical(cameraSpherical).add(shotTarget);
    camera.lookAt(shotTarget);
    camera.updateMatrixWorld();
  }

  function measureAircraft() {
    fitSamples = [];
    aircraft.updateMatrixWorld(true);
    const right = new THREE.Vector3().crossVectors(camera.up, VIEW_DIRECTION).normalize();
    const up = new THREE.Vector3().crossVectors(VIEW_DIRECTION, right).normalize();
    aircraft.traverseVisible((object) => {
      if (!object.geometry) return;
      const position = object.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i += 3) {
        scratch.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld).sub(VIEW_TARGET);
        fitSamples.push(scratch.dot(right), scratch.dot(up), scratch.dot(VIEW_DIRECTION));
      }
    });
  }

  function fitCamera() {
    if (!camera) return;
    camera.aspect = width / height;
    const tanVertical = Math.tan(THREE.MathUtils.degToRad(35 / 2));
    const tanHorizontal = tanVertical * camera.aspect;
    // Fit actual mesh vertices, not the much larger empty corners of a wing/body box.
    // The margin also accommodates pointer banking and the limited drag orbit.
    cameraRadius = realAircraft ? 24 : 14.5;
    for (let i = 0; i < fitSamples.length; i += 3) {
      cameraRadius = Math.max(cameraRadius,
        fitSamples[i + 2] + Math.abs(fitSamples[i]) / (tanHorizontal * 0.86),
        fitSamples[i + 2] + Math.abs(fitSamples[i + 1]) / (tanVertical * 0.86));
    }
    camera.far = Math.max(260, cameraRadius + 90);
    camera.updateProjectionMatrix();
    updateCamera();
  }

  function resize() {
    if (disposed || !renderer || !parent) return;
    const bounds = parent.getBoundingClientRect();
    const nextWidth = Math.round(bounds.width);
    const nextHeight = Math.round(bounds.height);
    hasSize = nextWidth > 0 && nextHeight > 0;
    if (!hasSize) { cancelFrame(); return; }
    width = Math.max(1, nextWidth);
    height = Math.max(1, nextHeight);
    renderer.setPixelRatio(clamp(win.devicePixelRatio || 1, 1, 1.6));
    renderer.setSize(width, height, false);
    fitCamera();
    pointer.dirty = pointer.active;
    requestFrame();
  }

  function applyTheme() {
    if (!renderer || !materials || !lights) return;
    const night = currentTheme === 'night';
    renderer.toneMappingExposure = night ? 0.87 : 1.15;
    lights.sky.color.set(night ? 0x91b3e0 : 0xdcefff);
    lights.sky.groundColor.set(night ? 0x192a49 : 0x9baab6);
    lights.sky.intensity = night ? 0.85 : 2.0;
    lights.key.color.set(night ? 0xb1d0ff : 0xfff5e8);
    lights.key.intensity = night ? 2.35 : 3.3;
    lights.fill.color.set(night ? 0x6c99d5 : 0xcce7ff);

    lights.fill.intensity = night ? 0.55 : 1.45;
    lights.rim.color.set(night ? 0x8aaff2 : 0xf3f9ff);
    lights.rim.intensity = night ? 1.6 : 2.1;
    for (const [material, strength] of environmentStrength) material.envMapIntensity = strength * (night ? 0.35 : 1);
    for (const cloud of clouds) {
      for (const sprite of cloud.sprites) {
        sprite.material.color.set(night ? 0x7293c0 : 0xffffff);
        sprite.material.opacity = sprite.userData.opacity * (night ? 0.6 : 1);
      }
    }
    if (stars) stars.visible = night && !takeoff;
    materials.cloudVolume.color.set(night ? 0x6686ad : 0xeaf5fb);
    materials.cloudVolume.opacity = night ? 0.08 : 0.12;
    materials.thrust.color.set(night ? 0x72b7e8 : 0xb9e9ff);
    materials.contrail.color.set(night ? 0x7c9fc7 : 0xd9e7f2);
    materials.contrail.opacity = night ? 0.19 : 0.29;
    materials.red.emissiveIntensity = materials.green.emissiveIntensity = night ? 2.0 : 0.6;
  }
  function loadRealAircraft(model) {
    const key = model === 'a350' ? 'a350' : 'b787';
    if (!assetCache.has(key)) {
      const url = new URL(`../models/${key === 'a350' ? 'a359-realistic' : 'b789-realistic'}.glb`, import.meta.url).href;
      assetCache.set(key, new Promise((resolve, reject) => assetLoader.load(url, resolve, undefined, reject)));
    }
    return assetCache.get(key);
  }

  function installAircraft(next) {
    const previous = aircraft;
    aircraft = next.group;
    fanParts = next.fanParts || [];
    fans = next.fans;
    wingMeshes = next.wingMeshes;
    gearParts = next.gearParts;
    airflowGroup = next.airflow;
    thrustParts = next.thrustParts;
    gearParts.forEach((part) => { part.pivot.rotation.z = takeoff ? 0 : part.retract; part.pivot.visible = Boolean(takeoff); });
    if (airflowGroup) airflowGroup.visible = false;
    thrustParts.forEach((part) => { part.visible = false; });
    scene.add(aircraft);
    measureAircraft();
    if (previous) {
      scene.remove(previous);
      disposeGeometry(previous);
      const livery = previous.userData.ownedLivery;
      if (livery) { livery.dispose(); textures.delete(livery); }
      previous.clear();
    }
    finishFlyby('model-change');
    pose.bank = BASE_BANK;
    pose.pitch = BASE_PITCH;
    pose.yaw = 0;
    fitCamera();
  }
  async function installRealModel(model = currentModel) {
    const request = ++modelRequest;
    assetReady = false;
    notify(onModelState, { model, state: 'loading' });
    try {
      const gltf = await loadRealAircraft(model);
      if (disposed || request !== modelRequest) return;
      assetReady = true;
      realAircraft = true;
      installAircraft(makeRealAircraft(gltf, model, materials, doc, textures));
      notify(onModelState, { model, state: 'ready' });
      requestFrame();
    } catch {
      if (disposed || request !== modelRequest) return;
      assetReady = true;
      realAircraft = false;
      assetCache.delete(model);
      installAircraft(makeAircraft(model, materials));
      notify(onModelState, { model, state: 'fallback' });
      requestFrame();
    }
  }

  function rebuildEnvironment() {
    if (environment) environment.dispose();
    environment = null;
    const pmrem = new THREE.PMREMGenerator(renderer);
    try { environment = pmrem.fromEquirectangular(studioMap); } finally { pmrem.dispose(); }
    scene.environment = environment.texture;
  }

  function installModel() {
    const model = currentModel;
    realAircraft = false;
    installAircraft(makeAircraft(model, materials));
    return installRealModel(model);
  }
  function resetTakeoffPose() {
    runway.visible = false;
    sunlight.visible = false;
    scene.fog = null;
    scene.environment = environment.texture;
    groundShadow.visible = false;
    camera.fov = 35;
    camera.updateProjectionMatrix();
    updateCamera();
    aircraft.position.set(0, 0.08, 0);
    aircraft.rotation.set(BASE_BANK, 0, BASE_PITCH);
    gearParts.forEach((part) => {
      part.pivot.rotation.z = part.retract;
      part.pivot.visible = false;
    });
    clouds.forEach((cloud) => { cloud.sprite.visible = true; });
    applyTheme();
  }

  function updateTakeoff(dt) {
    if (!takeoff) return;
    const t = takeoff.time = Math.min(TAKEOFF_DURATION, takeoff.time + dt);
    const { rotation, liftoff, gearUp } = TAKEOFF_PHASES;
    const groundTime = Math.min(t, liftoff);
    const airTime = Math.max(0, t - liftoff);
    // One continuous dolly and one continuous aircraft path. The centerline stays in world space.
    const distance = groundTime * (0.52 + groundTime * 0.82) + airTime * (0.52 + liftoff * 1.64);
    // Vertical speed builds smoothly after rotation, then settles into the initial climb.
    const height = 3.25 * (airTime - 0.83 * (1 - Math.exp(-airTime / 0.83)));
    const flightX = 14 - distance;
    const pitch = -0.206 * smoothstep((t - rotation) / 0.9);
    const retract = smoothstep((t - gearUp) / 1.28);
    // Keep the main wheels on the runway as the aircraft rotates about the main truck.
    const contact = RUNWAY_HEIGHT - (MAIN_GEAR_X * Math.sin(pitch) + GEAR_CONTACT_HEIGHT * Math.cos(pitch));
    const climbPitch = pitch + 0.043 * smoothstep((airTime - 1.3) / 1.7);
    aircraft.position.set(flightX, contact + height, 0);
    aircraft.rotation.set(0, 0, climbPitch);

    const cruise = smoothstep(t / liftoff);
    const narrowOffset = Math.max(0, 1.35 / camera.aspect - 1);
    scratch.set(flightX + DEPARTURE_VIEW.x + cruise * 9.5 - narrowOffset * 7,
      RUNWAY_HEIGHT + DEPARTURE_VIEW.y + height * 0.55, DEPARTURE_VIEW.z + narrowOffset * 2.5);
    camera.position.copy(scratch);
    scratch.set(flightX + lerp(2.7, 3.7, cruise), 1.08 + height * 0.71, -0.4);
    camera.lookAt(scratch);
    camera.fov = 53.1;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const wheelDistance = distance - (0.52 + liftoff * 1.64) * (airTime - (1 - Math.exp(-5 * airTime)) / 5);
    gearParts.forEach((part) => {
      part.pivot.rotation.z = part.retract * retract;
      part.pivot.visible = retract < 0.999;
      part.wheels.forEach((wheel) => { wheel.rotation.z = wheelDistance / part.radius; });
    });
    const fanSpin = (18 + smoothstep(t / 2.4) * 64) * dt;
    for (const part of fanParts) {
      part.angle = (part.angle + fanSpin) % TAU;
      part.mesh.quaternion.copy(part.base).multiply(fanRotation.setFromAxisAngle(fanAxis, part.angle));
      part.mesh.position.copy(part.anchor).sub(scratch.copy(part.center).applyQuaternion(part.mesh.quaternion));
    }

    airportSky.position.copy(camera.position);
    airportSky.rotation.y = 1.9 + t * 0.001;
    // Follow the airplane with a tight shadow frustum without moving the sun direction.
    sunlight.target.position.set(flightX, RUNWAY_HEIGHT + height * 0.36, 0);
    sunlight.position.copy(sunlight.target.position).addScaledVector(DEPARTURE_SUN, 29);
    groundShadow.position.set(flightX + 0.6 + height * 0.36, RUNWAY_HEIGHT + 0.008, -height * 0.35);
    groundShadow.scale.set(1 + height * 0.06, 1 + height * 0.1, 1);
    materials.groundShadow.opacity = 0.29 * Math.exp(-height * 1.65);
    groundShadow.visible = materials.groundShadow.opacity > 0.01;
    clouds.forEach((cloud) => { cloud.sprite.visible = false; });
    notify(takeoff.onProgress, t);
    if (t < TAKEOFF_DURATION) return;

    const finish = takeoff.onComplete;
    takeoff = null;
    resetTakeoffPose();
    notify(finish);
  }
  function updateMotion(dt, flightDt) {
    introTime = Math.min(1.5, introTime + dt);
    if (scrollDirty) {
      const value = win.scrollY || win.pageYOffset || 0;
      if (!resetScroll) scrollBank = clamp(scrollBank + clamp(value - lastScroll, -150, 150) * 0.00024, -0.055, 0.055);
      lastScroll = value;
      scrollDirty = false;
      resetScroll = false;
    }
    scrollBank *= Math.exp(-4 * dt);
    if (pointer.dirty) {
      if (pointer.active) {
        const bounds = canvas.getBoundingClientRect();
        pointer.x = clamp((pointer.clientX - bounds.left) / Math.max(bounds.width, 1) * 2 - 1, -1, 1);
        pointer.y = clamp((pointer.clientY - bounds.top) / Math.max(bounds.height, 1) * 2 - 1, -1, 1);
      } else {
        pointer.x = 0;
        pointer.y = 0;
      }
      pointer.dirty = false;
    }
    const follow = 1 - Math.exp(-4.2 * dt);
    drag.yaw = lerp(drag.yaw, drag.targetYaw, follow);
    drag.pitch = lerp(drag.pitch, drag.targetPitch, follow);
    updateCamera();
    pose.bank = lerp(pose.bank, shotBank + pointer.x * 0.052 + scrollBank + Math.sin(elapsed * 0.39) * 0.012, follow);
    pose.yaw = lerp(pose.yaw, pointer.x * 0.028, follow);
    pose.pitch = lerp(pose.pitch, shotPitch + pointer.y * 0.017 + Math.sin(elapsed * 0.31) * 0.006, follow);
    aircraft.position.set(0, 0.08 + Math.sin(elapsed * 0.64) * 0.045, 0);
    aircraft.rotation.set(pose.bank, pose.yaw, pose.pitch);
    aircraft.scale.setScalar(1);
    const targetFanRate = takeoff ? lerp(18, 62, smoothstep(takeoff.time / 2.4)) : 18;
    fanRate = lerp(fanRate, targetFanRate, 1 - Math.exp(-1.8 * dt));
    fanAngle += fanRate * dt;
    for (const fan of fans) fan.rotation.x = fanAngle;
    if (!takeoff) wingMeshes.forEach(({ mesh }) => { mesh.rotation.x = 0; });
    for (const cloud of clouds) {
      cloud.sprite.position.x = cloud.x + Math.sin(elapsed * 0.045 + cloud.phase) * 0.18;
      cloud.sprite.position.y = cloud.y + Math.sin(elapsed * 0.09 + cloud.phase) * 0.035;
    }
    if (stars) stars.material.opacity = 0.67 + Math.sin(elapsed * 0.33) * 0.035;
    updateTakeoff(flightDt);
    if (!flyby) return;
    flyby.time += dt;
    const t = flyby.time;
    if (t < 0.75) {
      const bank = smoothstep(t / 0.75);
      aircraft.rotation.x -= 0.34 * bank;
      aircraft.rotation.y += 0.16 * bank;
      aircraft.rotation.z -= 0.025 * bank;
    } else if (t < 2.45) {
      const phase = (t - 0.75) / 1.7;
      const acceleration = phase ** 3;
      aircraft.rotation.x -= 0.34 + 0.12 * phase;
      aircraft.rotation.y += 0.16 + 0.23 * phase;
      aircraft.rotation.z -= 0.025 + 0.035 * phase;
      aircraft.position.addScaledVector(flyby.direction, acceleration * flyby.distance * 0.52);
      aircraft.position.addScaledVector(flyby.right, -acceleration * flyby.exit);
    } else if (t < 3.6) {
      // Both ends of this reposition are beyond the frustum: return from the far
      // right after the close pass exits left, rather than visibly flying backward.
      const returnPhase = (t - 2.45) / 1.15;
      const remaining = (1 - returnPhase) ** 3;
      aircraft.position.addScaledVector(flyby.right, remaining * flyby.exit);
      aircraft.position.addScaledVector(flyby.direction, -remaining * 5);
      aircraft.rotation.x -= 0.24 * remaining;
      aircraft.rotation.y += 0.12 * remaining;
      aircraft.scale.setScalar(1 - 0.12 * remaining);
    } else {
      finishFlyby();
    }
  }

  function stillPose() {
    aircraft.position.set(0, 0.08, 0);
    aircraft.rotation.set(BASE_BANK, 0, BASE_PITCH);
    aircraft.scale.setScalar(1);
    wingMeshes.forEach(({ mesh }) => { mesh.rotation.x = 0; });
    drag.yaw = drag.pitch = 0;
    updateCamera();
    for (const cloud of clouds) cloud.sprite.position.set(cloud.x, cloud.y, cloud.z);
  }

  function frame(time) {
    raf = 0;
    if (!canRender()) { lastTime = 0; return; }
    const elapsedDt = lastTime ? Math.max(0, (time - lastTime) / 1000) : 0;
    const dt = Math.min(elapsedDt, 0.05);
    // Keep ordinary low frame rates at real speed without consuming a long stall.
    const flightDt = Math.min(elapsedDt, 0.1);
    lastTime = time;
    try {
      if (motionEnabled) {
        elapsed += dt;
        updateMotion(dt, flightDt);
      } else {
        stillPose();
      }
      renderer.render(scene, camera);
      if (!ready && assetReady && (departureAssetsSettled || !motionEnabled)) {
        ready = true;
        notify(onReady, api);
      }
    } catch (error) {
      failed = true;
      reportError(error);
      destroy();
      return;
    }
    if (motionEnabled) requestFrame();
    else lastTime = 0;
  }

  function pointerMove(event) {
    if (!motionEnabled || disposed || (event.pointerType === 'touch' && !drag.active)) return;
    pointer.clientX = event.clientX;
    pointer.clientY = event.clientY;
    pointer.active = true;
    pointer.dirty = true;
    if (drag.active && event.pointerId === drag.id) {
      drag.targetYaw = clamp(drag.targetYaw - (event.clientX - drag.x) * 0.0023, -0.18, 0.18);
      drag.targetPitch = clamp(drag.targetPitch - (event.clientY - drag.y) * 0.0017, -0.075, 0.075);
      drag.x = event.clientX;
      drag.y = event.clientY;
    }
    requestFrame();
  }

  function pointerLeave() {
    pointer.active = false;
    pointer.dirty = true;
  }

  function pointerDown(event) {
    // The simulation is in a modal. Only the primary pointer orbits the aircraft.
    if (!observationEnabled || !motionEnabled || flyby || takeoff || !event.isPrimary || event.button !== 0) return;
    drag.active = true;
    drag.id = event.pointerId;
    drag.x = event.clientX;
    drag.y = event.clientY;
    try { canvas.setPointerCapture(event.pointerId); } catch { /* Capture may be unavailable. */ }
  }

  function pointerUp(event) {
    if (drag.id !== null && event && event.pointerId !== drag.id) return;
    const id = drag.id;
    drag.active = false;
    drag.id = null;
    if (!observationEnabled) drag.targetYaw = drag.targetPitch = 0;
    if (id !== null) {
      try { if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id); } catch { /* Already released. */ }
    }
  }

  function onScroll() {
    if (motionEnabled) scrollDirty = true;
  }

  function onVisibility() {
    if (doc.hidden) cancelFrame();
    else { resetScroll = true; scrollDirty = true; requestFrame(); }
  }

  function onContextLost(event) {
    event.preventDefault();
    contextLost = true;
    cancelFrame();
    finishFlyby('context-lost');
    reportError(new Error('The flight scene WebGL context was lost.'));
  }

  function onContextRestored() {
    if (disposed || failed) return;
    contextLost = false;
    ready = false;
    errorReported = false;
    resetScroll = true;
    scrollDirty = true;
    try {
      textures.forEach((texture) => { texture.needsUpdate = true; });
      rebuildEnvironment();
      applyTheme();
      departureEnvironment?.dispose();
      departureEnvironment = null;
      resize();
    } catch (error) { failed = true; reportError(error); destroy(); }
  }

  function destroy() {
    if (disposed) return;
    disposed = true;
    cancelFrame();
    finishFlyby('destroy');
    if (resizeObserver) resizeObserver.disconnect();
    if (intersectionObserver) intersectionObserver.disconnect();
    if (doc) doc.removeEventListener('visibilitychange', onVisibility);
    if (win) {
      win.removeEventListener('scroll', onScroll);
      win.removeEventListener('resize', resize);
    }
    if (canvas && typeof canvas.removeEventListener === 'function') {
      canvas.removeEventListener('pointermove', pointerMove);
      canvas.removeEventListener('pointerleave', pointerLeave);
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointerup', pointerUp);
      canvas.removeEventListener('pointercancel', pointerUp);
      canvas.removeEventListener('lostpointercapture', pointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      pointerUp();
    }
    if (scene) {
      disposeGeometry(scene);
      scene.environment = null;
      scene.clear();
    }
    // Clones share the cached GLTF geometry and maps. Free those once at teardown,
    // including assets whose requests finish after the page has been left.
    assetCache.forEach(promise => promise.then(disposeLoadedAsset, () => {}));
    assetCache.clear();
    ownedMaterials.forEach((material) => material.dispose());
    textures.forEach((texture) => texture.dispose());
    if (environment) environment.dispose();
    if (departureEnvironment) departureEnvironment.dispose();
    sunlight?.shadow.dispose();
    if (renderer) {
      renderer.renderLists.dispose();
      renderer.dispose();
    }
    ownedMaterials.clear();
    textures.clear();
    environmentStrength.clear();
    clouds = [];
    fans = [];
    fitSamples = [];
    aircraft = scene = renderer = camera = materials = environment = studioMap = stars = lights = null;
    resizeObserver = intersectionObserver = null;
  }

  const api = {
    canPlayTakeoff,
    playIntro() {
      if (!motionEnabled || disposed || shotProgress > 0.01) return;
      introTime = 0;
      requestFrame();
    },
    setProgress(value) {
      const next = clamp(Number(value) || 0, 0, 1);
      if (shotProgress !== next) introTime = 1.5;
      shotProgress = next;
      requestFrame();
    },
    setObservation(value) {
      observationEnabled = Boolean(value) && motionEnabled;
      pointerUp();
      if (!observationEnabled) api.resetView();
      requestFrame();
    },
    rotateView(yaw, pitch) {
      if (!observationEnabled || !motionEnabled || disposed) return;
      drag.targetYaw = clamp(drag.targetYaw + (Number(yaw) || 0), -0.18, 0.18);
      drag.targetPitch = clamp(drag.targetPitch + (Number(pitch) || 0), -0.075, 0.075);
      requestFrame();
    },
    resetView() {
      drag.yaw = drag.pitch = drag.targetYaw = drag.targetPitch = 0;
      pointer.x = pointer.y = 0;
      pointer.active = false;
      pointer.dirty = false;
      requestFrame();
    },
    retryModel() {
      if (!disposed && !contextLost) installRealModel(currentModel);
    },
    setTheme(value) {
      if (disposed) return;
      currentTheme = value === 'night' ? 'night' : 'day';
      applyTheme();
      requestFrame();
    },
    setModel(value) {
      if (disposed || !scene) return;
      const next = value === 'a350' ? 'a350' : 'b787';
      if (next === currentModel) return;
      currentModel = next;
      try { installModel(); requestFrame(); } catch (error) { failed = true; reportError(error); destroy(); }
    },
    setMotion(value) {
      if (disposed) return;
      motionEnabled = Boolean(value);
      if (!motionEnabled) observationEnabled = false;
      finishFlyby('motion-change');
      if (!motionEnabled && takeoff) {
        takeoff = null;
        resetTakeoffPose();
      }
      pointer.active = false;
      pointer.x = pointer.y = 0;
      pointer.dirty = false;
      scrollBank = 0;
      resetScroll = true;
      scrollDirty = true;
      pointerUp();
      cancelFrame();
      requestFrame();
    },
    playFlyby(onComplete) {
      if (!motionEnabled || flyby || takeoff || !canRender()) return false;
      pointerUp();
      cameraDirection.copy(camera.position).sub(VIEW_TARGET).normalize();
      cameraRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      flyby = {
        onComplete,
        time: 0, direction: cameraDirection.clone(), right: cameraRight.clone(), distance: cameraRadius,
        exit: Math.max(19, (cameraRadius + 5) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect + 8),
      };
      requestFrame();
      return true;
    },
    playTakeoff(onComplete = () => {}, onProgress = () => {}) {
      if (!motionEnabled || !canPlayTakeoff() || !runway || takeoff || !canRender()) return false;
      if (!departureEnvironment) {
        const map = canvasTexture(doc, 1024, 512, (ctx, width, height) => {
          ctx.drawImage(departurePanorama.image, 0, 0, width, height);
          // Use neutral runway bounce below the horizon. The photographed grass
          // otherwise colors the entire underside, including the parts over asphalt.
          const bounce = ctx.createLinearGradient(0, height / 2, 0, height * 0.76);
          bounce.addColorStop(0, 'rgba(110, 111, 110, 0)');
          bounce.addColorStop(1, 'rgb(104, 108, 114)');
          ctx.fillStyle = bounce;
          ctx.fillRect(0, height / 2, width, height / 2);
        });
        const generator = new THREE.PMREMGenerator(renderer);
        try { departureEnvironment = generator.fromEquirectangular(map); }
        catch { return false; }
        finally { generator.dispose(); map.dispose(); }
      }
      finishFlyby('takeoff');
      pointerUp();
      takeoff = { time: 0, onComplete, onProgress };
      lastTime = 0;
      runway.visible = true;
      scene.fog = DEPARTURE_FOG;
      sunlight.visible = true;
      scene.environment = departureEnvironment.texture;
      lights.sky.color.set(0xd8e8fb);
      lights.sky.groundColor.set(0x77786e);
      lights.sky.intensity = 1.13;
      lights.key.intensity = 0;
      lights.fill.intensity = 0.33;
      lights.rim.intensity = 0.19;
      renderer.toneMappingExposure = 1;
      if (stars) stars.visible = false;
      gearParts.forEach((part) => { part.pivot.rotation.z = 0; part.pivot.visible = true; part.wheels.forEach((wheel) => { wheel.rotation.z = 0; }); });
      if (airflowGroup) airflowGroup.visible = false;
      requestFrame();
      return true;
    },
    skipTakeoff() {
      if (!takeoff) return;
      takeoff = null;
      resetTakeoffPose();
      requestFrame();
    },
    destroy,
  };

  try {
    if (!canvas || typeof canvas.getContext !== 'function' || !canvas.parentElement) {
      throw new Error('createFlightScene requires a canvas inside a sized parent element.');
    }
    doc = canvas.ownerDocument;
    win = doc.defaultView;
    parent = canvas.parentElement;
    if (!win) throw new Error('The flight scene requires a browser window.');
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(35, 1, 0.1, 260);
    materials = createMaterials();
    Object.values(materials).forEach((material) => {
      ownedMaterials.add(material);
      if ('envMapIntensity' in material) environmentStrength.set(material, material.envMapIntensity);
    });
    runway = new THREE.Group();
    runway.name = 'takeoff-runway';
    const airport = makeAirport(doc, runway, materials);
    groundShadow = airport.shadow;
    airportSky = airport.sky;
    departurePanorama = airport.panorama;
    airport.ready.then((results) => {
      if (disposed) return;
      departureAssetsReady = results.every((result) => result.status === 'fulfilled');
      // Release the homepage's ready signal even if an optional departure asset failed to load.
      departureAssetsSettled = true;
      requestFrame();
    });
    airport.textures.forEach((texture) => textures.add(texture));
    for (const material of airport.materials) {
      ownedMaterials.add(material);
    }
    runway.visible = false;
    scene.add(runway);
    const trailMap = contrailTexture(doc);
    textures.add(trailMap);
    materials.contrail = new THREE.MeshBasicMaterial({
      map: trailMap, color: 0xd9e7f2, transparent: true, opacity: 0.29,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    ownedMaterials.add(materials.contrail);
    lights = {
      sky: new THREE.HemisphereLight(0xdcefff, 0x9baab6, 2),
      key: new THREE.DirectionalLight(0xfff5e8, 3.3),
      fill: new THREE.DirectionalLight(0xcce7ff, 1.45),
      rim: new THREE.DirectionalLight(0xf3f9ff, 2.1),
    };
    lights.key.position.set(-6, 9, 7);
    lights.fill.position.set(-4, 3, -7);
    lights.rim.position.set(5, 6, -3);
    scene.add(...Object.values(lights));
    sunlight = new THREE.DirectionalLight(0xffdbaf, 2.28);
    sunlight.castShadow = true;
    sunlight.visible = false;
    sunlight.shadow.mapSize.set(1536, 1536);
    sunlight.shadow.camera.left = sunlight.shadow.camera.bottom = -13;
    sunlight.shadow.camera.right = sunlight.shadow.camera.top = 13;
    sunlight.shadow.camera.near = 0.5;
    sunlight.shadow.camera.far = 65;
    sunlight.shadow.camera.updateProjectionMatrix();
    sunlight.shadow.bias = -0.00024;
    sunlight.shadow.normalBias = 0.018;
    scene.add(sunlight, sunlight.target);

    // A small, locally painted studio reflection, prefiltered once, gives smooth
    // curved surfaces readable highlights without shadows or postprocessing.
    studioMap = canvasTexture(doc, 512, 256, (ctx, w, h) => {
      const gradient = ctx.createLinearGradient(0, 0, 0, h);
      gradient.addColorStop(0, '#eff8ff');
      gradient.addColorStop(0.38, '#d5e5f0');
      gradient.addColorStop(0.5, '#b1c4d4');
      gradient.addColorStop(0.65, '#657d91');
      gradient.addColorStop(1, '#263c50');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
      const softbox = ctx.createLinearGradient(35, 0, 190, 0);
      softbox.addColorStop(0, 'rgba(255,255,255,0)');
      softbox.addColorStop(0.3, 'rgba(255,255,255,0.95)');
      softbox.addColorStop(0.65, 'rgba(255,255,255,0.95)');
      softbox.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = softbox;
      ctx.fillRect(35, 15, 155, 115);
      ctx.fillStyle = 'rgba(238,249,255,0.7)';
      ctx.fillRect(330, 30, 74, 67);
    });
    textures.add(studioMap);
    studioMap.mapping = THREE.EquirectangularReflectionMapping;
    rebuildEnvironment();

    const cloudMap = cloudTexture(doc);
    textures.add(cloudMap);
    const layers = [
      [-5.1, -2.60, -4.6, 5.4, 2.5, 0.42], [1.8, -2.90, -5.8, 7.0, 3.1, 0.50],
      [6.1, -2.85, -1.5, 5.2, 2.4, 0.33], [-1.9, -3.45, 2.5, 5.0, 2.2, 0.25],
      [5.0, -2.05, -7.5, 4.2, 1.9, 0.30], [-7.0, -3.00, -0.8, 3.8, 1.8, 0.29],
      [4.5, -3.80, 4.0, 4.0, 1.8, 0.17], [9.0, -2.30, -8.0, 5.5, 2.5, 0.25],
      [-11, -2.8, -11, 6.0, 2.8, 0.18], [11, -3.1, -3.8, 6.2, 2.4, 0.20],
      [-9, -3.8, 3.8, 6.1, 2.6, 0.19], [0, -2.3, 8.0, 7.4, 3.3, 0.22],
      [11, -4.0, 6.1, 4.0, 2.0, 0.14], [-13, -2.0, 0, 4.6, 2.1, 0.16],
    ];
    const compactClouds = win.matchMedia('(max-width: 700px)').matches;
    for (let i = 0; i < layers.length; i += 1) {
      if (compactClouds && i % 2 !== 0) continue;
      const [x, y, z, scaleX, scaleY, opacity] = layers[i];
      const cluster = new THREE.Group();
      const sprites = [];
      const volumeCount = compactClouds ? 2 : 3;
      const puffCount = compactClouds ? 3 : 5;
      for (let puff = 0; puff < puffCount; puff += 1) {
        const mainPuff = puff === 0;
        const puffOpacity = opacity * (mainPuff ? 1 : 0.22 + (puff % 2) * 0.06);
        const material = new THREE.SpriteMaterial({
          map: cloudMap, color: 0xffffff, transparent: true, opacity: puffOpacity,
          depthWrite: false, depthTest: true, rotation: (i % 3 - 1) * 0.045, toneMapped: false,
        });
        ownedMaterials.add(material);
        const sprite = new THREE.Sprite(material);
        const angle = puff * 2.399 + i * 1.73;
        const spread = mainPuff ? 0 : 0.20 + ((puff + i) % 3) * 0.12;
        const puffScale = mainPuff ? 1 : 0.26 + ((puff + i) % 3) * 0.045;
        sprite.userData.opacity = puffOpacity;
        sprite.position.set(Math.cos(angle) * spread, Math.sin(angle) * spread * 0.38,
          mainPuff ? 0 : (puff % 2 ? 0.42 : -0.42));
        sprite.scale.set(scaleX * puffScale, scaleY * puffScale, 1);
        cluster.add(sprite);
        sprites.push(sprite);
      }
      for (let volume = 0; volume < volumeCount; volume += 1) {
        const angle = volume * 2.19 + i * 0.8;
        const puffScale = 0.17 + ((volume + i) % 2) * 0.06;
        const cloudMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), materials.cloudVolume);
        cloudMesh.position.set(Math.cos(angle) * scaleX * 0.12, -0.05 + Math.sin(angle) * scaleY * 0.06,
          (volume - 1) * 0.16);
        cloudMesh.scale.set(scaleX * puffScale, scaleY * puffScale, scaleX * puffScale * 0.72);
        cloudMesh.rotation.set(0.22 * volume, angle, 0.1 * i);
        cluster.add(cloudMesh);
      }
      cluster.position.set(x, y, z);
      scene.add(cluster);
      clouds.push({ sprite: cluster, sprites, x, y, z, opacity, phase: i * 1.91 });
    }
    const starMap = canvasTexture(doc, 32, 32, (ctx) => {
      const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
      gradient.addColorStop(0, '#ffffff');
      gradient.addColorStop(0.2, 'rgba(255,255,255,0.85)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 32, 32);
    });
    textures.add(starMap);
    const starPositions = [];
    const random = seededRandom(350787);
    for (let i = 0; i < 76; i += 1) starPositions.push((random() - 0.5) * 36, 2 + random() * 12, -9 - random() * 12);
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    const starMaterial = new THREE.PointsMaterial({
      map: starMap, color: 0xc8ddff, size: 0.085, sizeAttenuation: true, transparent: true,
      opacity: 0.7, depthWrite: false, toneMapped: false,
    });
    ownedMaterials.add(starMaterial);
    stars = new THREE.Points(starGeometry, starMaterial);
    scene.add(stars);
    installModel();
    applyTheme();

    canvas.addEventListener('pointermove', pointerMove, { passive: true });
    canvas.addEventListener('pointerleave', pointerLeave, { passive: true });
    canvas.addEventListener('pointerdown', pointerDown, { passive: true });
    canvas.addEventListener('pointerup', pointerUp, { passive: true });
    canvas.addEventListener('pointercancel', pointerUp, { passive: true });
    canvas.addEventListener('lostpointercapture', pointerUp, { passive: true });
    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);
    win.addEventListener('scroll', onScroll, { passive: true });
    win.addEventListener('resize', resize, { passive: true });
    doc.addEventListener('visibilitychange', onVisibility);
    if (typeof win.ResizeObserver === 'function') {
      resizeObserver = new win.ResizeObserver(resize);
      resizeObserver.observe(parent);
    }
    if (typeof win.IntersectionObserver === 'function') {
      intersectionObserver = new win.IntersectionObserver((entries) => {
        if (disposed) return;
        const entry = entries[entries.length - 1];
        inViewport = entry.isIntersecting && entry.intersectionRatio > 0;
        if (inViewport) { resetScroll = true; scrollDirty = true; requestFrame(); }
        else cancelFrame();
      }, { threshold: 0 });
      intersectionObserver.observe(parent);
    }
    resize();
  } catch (error) {
    failed = true;
    reportError(error);
    destroy();
  }
  return api;
}
