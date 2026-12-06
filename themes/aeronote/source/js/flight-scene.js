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
export const TAKEOFF_DURATION = 8.25;
const VIEW_DIRECTION = new THREE.Vector3(-8, 4.5, 9).normalize();
const VIEW_TARGET = new THREE.Vector3(0.2, 0.02, 0.1);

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
  return { group, fans, gearParts, airflow, wingMeshes, thrustParts, controlSurfaces: [], fanParts: [] };
}
const REAL_AIRCRAFT_LENGTH = { b787: 12.4, a350: 13.2 };

function makeRealAircraft(gltf, model, materials) {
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
  const controlSurfaces = [];
  const fanParts = [];
  asset.traverse((object) => {
    object.userData.sharedAsset = true;
    if (!object.isMesh) return;
    const nodeName = (object.name || '').toLowerCase();
    if (/(flap|slat|aileron|elevator|rudder)/.test(nodeName)) controlSurfaces.push({ node: object, base: object.rotation.clone(), kind: nodeName });
    if (/(fan|turbine)/.test(nodeName)) fanParts.push(object);
    object.frustumCulled = false;
    const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
    const materialsCopy = sourceMaterials.map((material) => {
      const copy = material.clone();
      if ('roughness' in copy) copy.roughness = Math.min(copy.roughness, 0.34);
      if ('metalness' in copy) copy.metalness = Math.min(copy.metalness, 0.24);
      if ('envMapIntensity' in copy) copy.envMapIntensity = 0.95;
      return copy;
    });
    object.material = materialsCopy.length === 1 ? materialsCopy[0] : materialsCopy;
  });
  group.add(asset);

  const thrustParts = [];
  const airflow = new THREE.Group();
  airflow.name = 'airflow';
  const sidePositions = [-1, 1];
  for (const side of sidePositions) {
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.19, 1.35, 24, 2, true), materials.thrust);
    plume.name = 'thrust-plume';
    plume.rotation.z = -Math.PI / 2;
    plume.position.set(0.62, -0.62, side * 2.08);
    plume.scale.set(0.18, 0.2, 0.18);
    plume.visible = false;
    group.add(plume);
    thrustParts.push(plume);

    const wake = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.38, -0.55, side * 2.08),
      new THREE.Vector3(1.7, -0.52, side * 2.16),
      new THREE.Vector3(3.9, -0.42, side * 2.36),
      new THREE.Vector3(6.3, -0.26, side * 2.62),
    ]);
    airflow.add(new THREE.Mesh(new THREE.TubeGeometry(wake, 34, 0.018, 6, false), materials.airflow));
  }
  airflow.visible = false;
  group.add(airflow);
  return { group, fans: [], gearParts: [], airflow, wingMeshes: [], thrustParts, controlSurfaces, fanParts };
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
    runwayWet: new THREE.MeshPhysicalMaterial({ color: 0x6d8795, roughness: 0.22, metalness: 0.34, transparent: true, opacity: 0.18, depthWrite: false }),
    runwayLight: new THREE.MeshBasicMaterial({ color: 0xf5efd0, transparent: true, opacity: 0.9, toneMapped: false }),
    runwayRed: new THREE.MeshBasicMaterial({ color: 0xff5f4f, transparent: true, opacity: 0.9, toneMapped: false }),
    cloudVolume: new THREE.MeshStandardMaterial({ color: 0xeaf5fb, roughness: 1, transparent: true, opacity: 0.11, depthWrite: false }),
    ground: new THREE.MeshStandardMaterial({ color: 0x293b46, roughness: 0.96, metalness: 0.02 }),
    groundShadow: new THREE.MeshBasicMaterial({ color: 0x071d2b, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }),
    gear: new THREE.MeshStandardMaterial({ color: 0x8797a2, metalness: 0.58, roughness: 0.36 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x202a32, roughness: 0.82 }),
    airflow: new THREE.MeshBasicMaterial({ color: 0xd9efff, transparent: true, opacity: 0.28, depthWrite: false }),
    runway: new THREE.MeshStandardMaterial({ color: 0x536b79, roughness: 0.9 }),
    runwayShoulder: new THREE.MeshStandardMaterial({ color: 0x6b7d87, roughness: 0.86 }),
    runwayMark: new THREE.MeshBasicMaterial({ color: 0xe9f2f4 }),
    doorLine: new THREE.LineBasicMaterial({ color: 0x435c70, transparent: true, opacity: 0.3, depthWrite: false }),
    red: new THREE.MeshStandardMaterial({ color: 0xe46253, emissive: 0xf04c39, emissiveIntensity: 0.6, roughness: 0.25 }),
    green: new THREE.MeshStandardMaterial({ color: 0x84c6ac, emissive: 0x52c7a0, emissiveIntensity: 0.6, roughness: 0.25 }),
  };
}

function disposeGeometry(root) {
  const geometries = new Set();
  if (root) root.traverse((object) => {
    if (object.userData.sharedAsset) return;
    if (object.geometry && !object.isSprite) geometries.add(object.geometry);
  });
  geometries.forEach((geometry) => geometry.dispose());
}

/**
 * Procedural, asset-free widebody hero. X is longitudinal (nose = -X), Y is up,
 * and Z is span. All animation is owned by a single, visibility-aware RAF.
 */
export function createFlightScene({
  canvas, theme = 'day', model = 'b787', motion = true,
  onReady = () => {}, onError = () => {},
} = {}) {
  let currentTheme = theme === 'night' ? 'night' : 'day';
  let currentModel = model === 'a350' ? 'a350' : 'b787';
  let motionEnabled = Boolean(motion);
  let renderer = null;
  let controlSurfaces = [];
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
  let groundShadowMap = null;
  const assetCache = new Map();
  const assetLoader = new GLTFLoader();
  let assetReady = false;
  let realAircraft = false;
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
  const textures = new Set();
  const ownedMaterials = new Set();
  const environmentStrength = new Map();
  const pointer = { x: 0, y: 0, clientX: 0, clientY: 0, active: false, dirty: false };
  const drag = { active: false, id: null, x: 0, y: 0, yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0 };
  const pose = { bank: BASE_BANK, yaw: 0, pitch: BASE_PITCH };
  const cameraSpherical = new THREE.Spherical().setFromVector3(VIEW_DIRECTION);
  const basePhi = cameraSpherical.phi;
  const baseTheta = cameraSpherical.theta;
  const scratch = new THREE.Vector3();
  const cameraDirection = new THREE.Vector3();
  const cameraRight = new THREE.Vector3();

  function notify(callback, value) {
    if (typeof callback !== 'function') return;
    try { callback(value); } catch { /* Consumer callbacks do not own the render loop. */ }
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
    cameraSpherical.radius = cameraRadius;
    cameraSpherical.phi = clamp(basePhi + drag.pitch, 0.85, 1.42);
    cameraSpherical.theta = baseTheta + drag.yaw;
    camera.position.setFromSpherical(cameraSpherical).add(VIEW_TARGET);
    camera.lookAt(VIEW_TARGET);
    camera.updateMatrixWorld();
  }

  function measureAircraft() {
    fitSamples = [];
    aircraft.updateMatrixWorld(true);
    const right = new THREE.Vector3().crossVectors(camera.up, VIEW_DIRECTION).normalize();
    const up = new THREE.Vector3().crossVectors(VIEW_DIRECTION, right).normalize();
    aircraft.traverse((object) => {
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
    const tanVertical = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanHorizontal = tanVertical * camera.aspect;
    // Fit actual mesh vertices, not the much larger empty corners of a wing/body box.
    // The margin also accommodates pointer banking and the limited drag orbit.
    cameraRadius = realAircraft ? 44 : 14.5;
    for (let i = 0; i < fitSamples.length; i += 3) {
      cameraRadius = Math.max(cameraRadius,
        fitSamples[i + 2] + Math.abs(fitSamples[i]) / (tanHorizontal * 0.86),
        fitSamples[i + 2] + Math.abs(fitSamples[i + 1]) / (tanVertical * 0.86));
    }
    camera.far = Math.max(150, cameraRadius + 90);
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
    if (stars) stars.visible = night;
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
    controlSurfaces = next.controlSurfaces || [];
    fanParts = next.fanParts || [];
    fans = next.fans;
    wingMeshes = next.wingMeshes;
    gearParts = next.gearParts;
    airflowGroup = next.airflow;
    controlSurfaces.forEach(({ node, base }) => { node.rotation.copy(base); });
    fanParts.forEach((fan) => { fan.rotation.x = 0; });
    thrustParts = next.thrustParts;
    gearParts.forEach((part) => { part.pivot.rotation.z = takeoff ? 0 : part.retract; part.pivot.visible = Boolean(takeoff); });
    if (airflowGroup) airflowGroup.visible = Boolean(takeoff);
    thrustParts.forEach((part) => { part.visible = false; });
    scene.add(aircraft);
    measureAircraft();
    const trailGeometry = makeContrailGeometry();
    for (const side of [-1, 1]) {
      const trail = new THREE.Mesh(trailGeometry, materials.contrail);
      trail.position.z = side * 2.08;
      aircraft.add(trail);
    }
    if (previous) {
      scene.remove(previous);
      disposeGeometry(previous);
      previous.clear();
    }
    flyby = null;
    pose.bank = BASE_BANK;
    pose.pitch = BASE_PITCH;
    pose.yaw = 0;
    fitCamera();
  }
  async function installRealModel() {
    try {
      const gltf = await loadRealAircraft(currentModel);
      assetReady = true;
      realAircraft = true;
      installAircraft(makeRealAircraft(gltf, currentModel, materials));
    } catch (error) {
      assetReady = true;
      realAircraft = false;
      installAircraft(makeAircraft(currentModel, materials));
      notify(onError, new Error(`真实飞机模型加载失败，已使用回退模型：${error.message}`));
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
    installAircraft(makeAircraft(currentModel, materials));
    realAircraft = false;
    return installRealModel();
  }
  function updateRealControls({ rotation = 0, bank = 0, yaw = 0, climb = 0, thrust = 0 } = {}) {
    if (!realAircraft) return;
    for (const { node, base, kind } of controlSurfaces) {
      const isFlap = /flap|slat/.test(kind);
      const isPitch = /elevator/.test(kind);
      const isRoll = /aileron/.test(kind);
      const isYaw = /rudder/.test(kind);
      const deflection = isFlap ? 0.16 * (1 - climb * 0.78)
        : isPitch ? -0.16 * rotation
          : isRoll ? bank * 0.42
            : isYaw ? yaw * 0.3 : 0;
      node.rotation.set(base.x, base.y, base.z + deflection);
    }
    const fanSpin = (18 + thrust * 64) * 0.016;
    for (const fan of fanParts) fan.rotation.x += fanSpin;
  }

  function updateTakeoff(dt) {
    if (!takeoff) return;
    takeoff.time = Math.min(TAKEOFF_DURATION, takeoff.time + dt);

    const t = takeoff.time;
    const groundEnd = 3.58;
    const liftoff = 3.72;
    const groundProgress = easeInOutCubic(t / groundEnd);
    const runwayDistance = 10.2 * (0.18 * groundProgress + 0.82 * groundProgress ** 1.55);
    const runwaySpeed = 0.6 + 3.1 * easeOutCubic(t / groundEnd);
    const rotation = smoothstep((t - 3.02) / 0.62);
    const climbProgress = clamp((t - liftoff) / 3.25, 0, 1);
    const climbCurve = easeOutCubic(climbProgress);
    const climbHeight = 3.15 * climbCurve;
    const climbDistance = 5.35 * climbCurve;
    const returnToHero = easeInOutCubic((t - 7.02) / 1.23);
    const retract = smoothstep((t - 4.45) / 1.45);
    const approach = smoothstep((t - 4.95) / 1.55) * (1 - returnToHero);
    const x = 7.7 - runwayDistance - climbDistance;
    const groundVibration = Math.sin(t * 31) * 0.0042
      * smoothstep(t / 0.32) * (1 - smoothstep((t - 3.12) / 0.38));
    const y = (0.08 + groundVibration + climbHeight) * (1 - returnToHero) + 0.08 * returnToHero;
    aircraft.position.set(lerp(x, 0, returnToHero), y, Math.sin(t * 0.9) * 0.08 * (1 - returnToHero));
    cameraDirection.copy(camera.position).sub(VIEW_TARGET).normalize();
    aircraft.position.addScaledVector(cameraDirection, approach * 5.1);

    const turnIntoView = smoothstep((t - 4.65) / 1.8) * (1 - returnToHero);
    const pitch = lerp(BASE_PITCH - 0.24 * rotation - 0.045 * approach, BASE_PITCH, returnToHero);
    const bank = lerp(BASE_BANK - 0.075 * turnIntoView, BASE_BANK, returnToHero);
    const yaw = lerp(0.2 * turnIntoView + 0.045 * approach, 0, returnToHero);
    aircraft.rotation.set(bank, yaw, pitch);

    const tracking = smoothstep((t - 0.72) / 2.15) * (1 - returnToHero);
    scratch.set(x * 0.34 * tracking, climbHeight * 0.16 * tracking, 0);
    camera.position.add(scratch);
    camera.lookAt(scratch.add(VIEW_TARGET));
    camera.fov = (takeoff.baseFov || 35)
      + (2.8 * groundProgress + 3.5 * approach + 1.4 * climbProgress) * (1 - returnToHero);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const wingLoad = smoothstep((t - 3.18) / 0.55)
      * (1 - smoothstep((t - 6.65) / 1.2)) * (1 - returnToHero);
    const wingFlex = (0.006 + climbProgress * 0.0025 + Math.sin(t * 2.2) * 0.0012) * wingLoad;
    wingMeshes.forEach(({ mesh, side }) => { mesh.rotation.x = -side * wingFlex; });

    const wheelDistance = runwayDistance + Math.max(0, t - groundEnd) * runwaySpeed * 0.22;
    gearParts.forEach((part) => {
      part.pivot.rotation.z = lerp(0, part.retract, retract);
      part.pivot.visible = retract < 0.999;
      const wheelAngle = wheelDistance / part.radius;
      part.wheels.forEach((wheel) => { wheel.rotation.z = wheelAngle; });
    });

    const thrustLevel = clamp(0.08 + 0.92 * smoothstep(t / 1.15), 0, 1)
      * (1 - smoothstep((t - 6.65) / 1.05)) * (1 - returnToHero);
    materials.thrust.opacity = 0.24 * thrustLevel;
    updateRealControls({ rotation, bank, yaw, climb: climbProgress, thrust: thrustLevel });
    const thrustPulse = 1 + Math.sin(t * 12) * 0.035;
    thrustParts.forEach((part) => {
      part.visible = thrustLevel > 0.005;
      part.scale.set(0.2 + thrustLevel * 0.1, (0.2 + thrustLevel * 1.35) * thrustPulse, 0.2 + thrustLevel * 0.1);
    });

    const wake = smoothstep((t - 3.82) / 0.42)
      * (1 - smoothstep((t - 6.85) / 0.7)) * (1 - returnToHero);
    if (airflowGroup) airflowGroup.visible = wake > 0.001;
    materials.airflow.opacity = 0.34 * wake;
    materials.contrail.opacity = 0.16 + 0.2 * climbProgress;

    const runwayOffset = runwayDistance * 1.58 * (1 - returnToHero);
    if (runway) {
      runway.position.x = runwayOffset;
      runway.visible = t < 5.35 && returnToHero < 0.6;
    }
    if (groundShadow) {
      const shadowHeight = clamp(aircraft.position.y, 0, 3.1);
      groundShadow.position.set(aircraft.position.x - runwayOffset, -1.255, aircraft.position.z);
      groundShadow.scale.set(1 + shadowHeight * 0.18, 1 + shadowHeight * 0.11, 1);
      materials.groundShadow.opacity = 0.38 * (1 - shadowHeight / 3.2) * (1 - returnToHero);
      groundShadow.visible = materials.groundShadow.opacity > 0.01;
    }

    const cloudTravel = (8.5 * smoothstep((t - 3.92) / 1.45)
      + 5.2 * smoothstep((t - 5.35) / 1.35)) * (1 - returnToHero);
    for (const cloud of clouds) {
      const parallax = cloud.z > 0 ? 1.3 : 0.55;
      cloud.sprite.position.set(cloud.x + cloudTravel * parallax,
        cloud.y + Math.sin(t * 0.8 + cloud.phase) * 0.045, cloud.z);
    }
    notify(takeoff.onProgress, t);
    if (t < TAKEOFF_DURATION) return;
    const finish = takeoff.onComplete;
    const baseFov = takeoff.baseFov || 35;
    takeoff = null;
    if (runway) { runway.visible = false; runway.position.x = 0; }
    if (groundShadow) { groundShadow.visible = false; groundShadow.position.set(0, -1.255, 0); }
    materials.groundShadow.opacity = 0;
    materials.thrust.opacity = 0;
    thrustParts.forEach((part) => { part.visible = false; });
    if (airflowGroup) airflowGroup.visible = false;
    materials.airflow.opacity = 0.28;
    materials.contrail.opacity = 0.29;
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
    aircraft.position.set(0, 0.08, 0);
    aircraft.rotation.set(BASE_BANK, 0, BASE_PITCH);
    aircraft.scale.setScalar(1);
    wingMeshes.forEach(({ mesh }) => { mesh.rotation.x = 0; });
    gearParts.forEach((part) => { part.pivot.rotation.z = part.retract; part.pivot.visible = false; });
    clouds.forEach((cloud) => cloud.sprite.position.set(cloud.x, cloud.y, cloud.z));
    notify(finish);
  }
  function updateMotion(dt, flightDt) {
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
    pose.bank = lerp(pose.bank, BASE_BANK + pointer.x * 0.052 + scrollBank + Math.sin(elapsed * 0.39) * 0.012, follow);
    pose.yaw = lerp(pose.yaw, pointer.x * 0.028, follow);
    pose.pitch = lerp(pose.pitch, BASE_PITCH + pointer.y * 0.017 + Math.sin(elapsed * 0.31) * 0.006, follow);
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
      flyby = null;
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
      if (!ready && assetReady) {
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
    if (!motionEnabled || disposed || event.pointerType === 'touch') return;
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
    // Touch is intentionally left to the page, including all vertical scrolling.
    if (!motionEnabled || flyby || takeoff || event.pointerType === 'touch' || event.button !== 0) return;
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
    drag.targetYaw = drag.targetPitch = 0;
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
      resize();
    } catch (error) { failed = true; reportError(error); destroy(); }
  }

  function destroy() {
    if (disposed) return;
    disposed = true;
    cancelFrame();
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
    ownedMaterials.forEach((material) => material.dispose());
    textures.forEach((texture) => texture.dispose());
    if (environment) environment.dispose();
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
    flyby = null;
    aircraft = scene = renderer = camera = materials = environment = studioMap = stars = lights = null;
    resizeObserver = intersectionObserver = null;
  }

  const api = {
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
      flyby = null;
      if (!motionEnabled && takeoff) {
        takeoff = null;
        if (runway) { runway.visible = false; runway.position.x = 0; }
        if (airflowGroup) airflowGroup.visible = false;
        if (groundShadow) { groundShadow.visible = false; groundShadow.position.set(0, -1.255, 0); }
        materials.groundShadow.opacity = 0;
        materials.thrust.opacity = 0;
        thrustParts.forEach((part) => { part.visible = false; });
        camera.fov = 35;
        camera.updateProjectionMatrix();
        aircraft.position.set(0, 0.08, 0);
        aircraft.rotation.set(BASE_BANK, 0, BASE_PITCH);
        gearParts.forEach((part) => { part.pivot.rotation.z = part.retract; part.pivot.visible = false; });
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
    playFlyby() {
      if (!motionEnabled || flyby || takeoff || !canRender()) return false;
      pointerUp();
      cameraDirection.copy(camera.position).sub(VIEW_TARGET).normalize();
      cameraRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      flyby = {
        time: 0, direction: cameraDirection.clone(), right: cameraRight.clone(), distance: cameraRadius,
        exit: Math.max(19, (cameraRadius + 5) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect + 8),
      };
      requestFrame();
      return true;
    },
    playTakeoff(onComplete = () => {}, onProgress = () => {}) {
      if (!motionEnabled || !runway || takeoff || !canRender()) return false;
      flyby = null;
      pointerUp();
      takeoff = { time: 0, onComplete, onProgress };
      lastTime = 0;
      runway.position.x = 0;
      runway.visible = true;
      gearParts.forEach((part) => { part.pivot.rotation.z = 0; part.pivot.visible = true; part.wheels.forEach((wheel) => { wheel.rotation.z = 0; }); });
      if (airflowGroup) airflowGroup.visible = false;
      requestFrame();
      return true;
    },
    skipTakeoff() {
      if (!takeoff) return;
      takeoff = null;
      if (runway) { runway.visible = false; runway.position.x = 0; }
      if (airflowGroup) airflowGroup.visible = false;
      if (groundShadow) { groundShadow.visible = false; groundShadow.position.set(0, -1.255, 0); }
      materials.groundShadow.opacity = 0;
      materials.thrust.opacity = 0;
      thrustParts.forEach((part) => { part.visible = false; });
      camera.fov = 35;
      camera.updateProjectionMatrix();
      aircraft.position.set(0, 0.08, 0);
      aircraft.rotation.set(BASE_BANK, 0, BASE_PITCH);
      gearParts.forEach((part) => { part.pivot.rotation.z = part.retract; part.pivot.visible = false; });
      clouds.forEach((cloud) => cloud.sprite.position.set(cloud.x, cloud.y, cloud.z));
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
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(35, 1, 0.1, 150);
    materials = createMaterials();
    Object.values(materials).forEach((material) => {
      ownedMaterials.add(material);
      if ('envMapIntensity' in material) environmentStrength.set(material, material.envMapIntensity);
    });
    runway = new THREE.Group();
    runway.name = 'takeoff-runway';
    const runwaySurface = (width, depth, x, z, material, y = -1.28) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, y, z);
      runway.add(mesh);
      return mesh;
    };
    runwaySurface(76, 23, 0, 0, materials.ground, -1.34);
    runwaySurface(64, 15, 0, 0, materials.runwayShoulder, -1.29);
    runwaySurface(57, 12.4, 0, 0, materials.runway, -1.28);
    runwaySurface(57, 11.9, 0, 0, materials.runwayWet, -1.275);
    runwaySurface(54, 0.11, 0, -5.45, materials.runwayMark, -1.265);
    runwaySurface(54, 0.11, 0, 5.45, materials.runwayMark, -1.265);
    for (let x = -25; x <= 25; x += 5) runwaySurface(1.25, 0.18, x, 0, materials.runwayMark, -1.262);
    for (const x of [-22, 22]) {
      for (let lane = -2; lane <= 2; lane += 1) runwaySurface(0.65, 0.42, x, lane * 0.86, materials.runwayMark, -1.261);
    }
    for (let x = -28; x <= 28; x += 4) {
      for (const z of [-6.4, 6.4]) runwaySurface(0.18, 0.12, x, z, materials.runwayLight, -1.258);
    }
    for (const x of [-29, 29]) {
      for (let z = -4.8; z <= 4.8; z += 1.2) runwaySurface(0.22, 0.16, x, z, materials.runwayRed, -1.258);
    }
    groundShadowMap = groundShadowTexture(doc);
    textures.add(groundShadowMap);
    groundShadow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.7), materials.groundShadow);
    groundShadow.rotation.x = -Math.PI / 2;
    groundShadow.position.set(0, -1.255, 0);
    groundShadow.visible = false;
    runway.add(groundShadow);
    runway.visible = false;
    materials.groundShadow.map = groundShadowMap;
    materials.groundShadow.needsUpdate = true;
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
