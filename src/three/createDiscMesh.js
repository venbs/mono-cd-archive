import * as THREE from 'three';
import { createAlbumLabelTexture } from './proceduralTextures.js';
import { createSketchRing } from './createSketchRing.js';

/**
 * Helper to create a planar UV-mapped disc ring facing +Z (or -Z).
 */
function createPlanarRing(innerR, outerR, segments = 128, flipNormal = false) {
  const geo = new THREE.RingGeometry(innerR, outerR, segments, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // Exact planar circular UV normalized to outer disc radius 1.0
    uv.setXY(i, x * 0.5 + 0.5, y * 0.5 + 0.5);
  }
  uv.needsUpdate = true;

  if (flipNormal) {
    geo.rotateY(Math.PI);
  }
  return geo;
}

/**
 * Creates a LatheGeometry rotated so its axis of revolution is the Z-axis.
 */
function createZLathe(points2D, segments = 128) {
  const vec2s = points2D.map(([r, z]) => new THREE.Vector2(r, z));
  const geo = new THREE.LatheGeometry(vec2s, segments);
  geo.rotateX(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Custom GLSL rainbow diffraction shader for the reflective optical data underside of a CD.
 * Computes basis axes in vertex shader so fragment shader compiles cleanly in strict WebGL2.
 */
function createOpticalUndersideMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLightDir: { value: new THREE.Vector3(0.55, -0.35, 0.76).normalize() },
      uLightDir2: { value: new THREE.Vector3(-0.62, 0.58, 0.52).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldAxisX;
      varying vec3 vWorldAxisY;
      varying vec2 vLocalXY;

      void main() {
        vLocalXY = position.xy;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        mat3 m3 = mat3(modelMatrix);
        vWorldNormal = normalize(m3 * normal);
        vWorldAxisX = normalize(m3 * vec3(1.0, 0.0, 0.0));
        vWorldAxisY = normalize(m3 * vec3(0.0, 1.0, 0.0));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLightDir;
      uniform vec3 uLightDir2;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldAxisX;
      varying vec3 vWorldAxisY;
      varying vec2 vLocalXY;

      // Smooth physical spectral rainbow dispersion curve
      vec3 spectrum(float t) {
        vec3 c = 0.5 + 0.5 * cos(6.2831853 * (t + vec3(0.0, 0.33, 0.67)));
        return pow(clamp(c, 0.0, 1.0), vec3(1.25));
      }

      void main() {
        float r = length(vLocalXY);
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Radial & concentric-track tangent vectors in world space (passed cleanly from vertex shader)
        vec2 rad2 = normalize(vLocalXY + vec2(1e-5));
        vec3 worldRadial = normalize(rad2.x * vWorldAxisX + rad2.y * vWorldAxisY);
        vec3 worldTangent = normalize(cross(N, worldRadial));

        // Dual diffraction grating spectral butterfly fans
        vec3 H1 = normalize(uLightDir + V);
        vec3 H2 = normalize(uLightDir2 + V);

        float aniso1 = abs(dot(H1, worldTangent));
        float fan1 = pow(clamp(1.0 - aniso1, 0.0, 1.0), 3.2);
        float phase1 = dot(H1, worldRadial) * 2.25 + r * 0.65;

        float aniso2 = abs(dot(H2, worldTangent));
        float fan2 = pow(clamp(1.0 - aniso2, 0.0, 1.0), 3.6);
        float phase2 = dot(H2, worldRadial) * 2.0 - r * 0.40;

        vec3 rain1 = spectrum(phase1) * fan1 * 0.92;
        vec3 rain2 = spectrum(phase2 + 0.28) * fan2 * 0.58;

        // Mirror aluminum reflective substrate + studio skylight reflection
        vec3 R = reflect(-V, N);
        float skyMix = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 baseMetal = mix(vec3(0.60, 0.63, 0.67), vec3(0.93, 0.94, 0.96), skyMix);

        // Sharp anisotropic specular sheen perpendicular to spiral data pits
        float spec = pow(clamp(1.0 - aniso1, 0.0, 1.0), 18.0) * 0.38;

        // Concentric fine optical data rings & lead-in/lead-out boundary bands
        float tracks = 0.965 + 0.035 * sin(r * 540.0) * sin(r * 175.0);
        float dataZone = smoothstep(0.33, 0.35, r) * (1.0 - smoothstep(0.935, 0.96, r));
        float leadRing = smoothstep(0.325, 0.333, r) * (1.0 - smoothstep(0.333, 0.342, r));

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

        vec3 color = baseMetal * tracks;
        color += (rain1 + rain2) * (0.28 + 0.72 * dataZone);
        color += vec3(spec);
        color -= vec3(0.08) * leadRing;
        color += vec3(0.14, 0.15, 0.17) * fresnel;

        // Clean darkened bevel right at outer & inner polycarbonate transitions
        color *= mix(0.80, 1.0, 1.0 - smoothstep(0.952, 0.970, r));
        color *= mix(0.84, 1.0, smoothstep(0.295, 0.312, r));

        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
}

/**
 * Shared reusable geometries & materials across all 10 discs for peak WebGL performance.
 */
export function createSharedDiscResources(inkTextures, radialNormalMap) {
  const T = 0.0125; // Half-thickness (total 0.025 = authentic visible beveled rim)

  // 1. Printed label front face (r: 0.295 -> 0.968)
  const labelGeo = createPlanarRing(0.295, 0.968, 128, false);
  labelGeo.translate(0, 0, T + 0.0004);

  // 2. Optical diffraction underside face (r: 0.295 -> 0.968)
  const undersideGeo = createPlanarRing(0.295, 0.968, 128, true);
  undersideGeo.translate(0, 0, -(T + 0.0004));
  const undersideMat = createOpticalUndersideMaterial();

  // 3. Outer chamfered silver-clear polycarbonate rim (r: 0.964 -> 1.000)
  // Ordered bottom -> outer edge -> top so LatheGeometry normals face strictly outward
  const outerRimGeo = createZLathe(
    [
      [0.964, -(T + 0.0002)],
      [0.988, -T],
      [0.998, -T * 0.68],
      [1.0, 0.0],
      [0.998, T * 0.68],
      [0.988, T],
      [0.964, T + 0.0002],
    ],
    128
  );
  const outerRimMat = new THREE.MeshPhysicalMaterial({
    color: 0xb1b6bc,
    roughness: 0.14,
    metalness: 0.42,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.32,
  });

  // 4. Inner translucent frosted polycarbonate spindle hub (r: 0.132 -> 0.222)
  // Includes real inner hole wall + subtle bevel so you look straight through the center hole!
  const innerHubGeo = createZLathe(
    [
      [0.222, T * 0.86],
      [0.140, T * 0.86],
      [0.133, T * 0.58],
      [0.132, 0.0],
      [0.133, -T * 0.58],
      [0.140, -T * 0.86],
      [0.222, -T * 0.86],
    ],
    96
  );
  const innerHubMat = new THREE.MeshPhysicalMaterial({
    color: 0xa4aab2,
    roughness: 0.24,
    metalness: 0.14,
    clearcoat: 0.92,
    clearcoatRoughness: 0.12,
    transparent: true,
    opacity: 0.74,
    envMapIntensity: 1.18,
  });

  // 5. Raised molded polycarbonate stacking / clamping ring ridge (r: 0.218 -> 0.256)
  // Closed CCW profile in (r, z) for watertight outward normals on top, bottom & bevels
  const clampRingGeo = createZLathe(
    [
      [0.218, -T * 0.86],
      [0.226, -T * 1.24],
      [0.246, -T * 1.24],
      [0.256, -T * 0.92],
      [0.256, T * 0.92],
      [0.246, T * 1.28],
      [0.226, T * 1.28],
      [0.218, T * 0.86],
      [0.218, -T * 0.86],
    ],
    96
  );
  const clampRingMat = new THREE.MeshPhysicalMaterial({
    color: 0x7e848c,
    roughness: 0.30,
    metalness: 0.22,
    clearcoat: 0.82,
    clearcoatRoughness: 0.16,
    transparent: true,
    opacity: 0.88,
    envMapIntensity: 1.15,
  });

  // 6. Inner reflective metallic mirror band (r: 0.254 -> 0.298) right inside the printed ink
  const mirrorFrontGeo = createPlanarRing(0.254, 0.298, 96, false);
  mirrorFrontGeo.translate(0, 0, T * 0.96);
  const mirrorBackGeo = createPlanarRing(0.254, 0.298, 96, true);
  mirrorBackGeo.translate(0, 0, -T * 0.96);

  const mirrorBandMat = new THREE.MeshPhysicalMaterial({
    color: 0xbcc1c8,
    roughness: 0.14,
    metalness: 0.88,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    normalMap: radialNormalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    envMapIntensity: 1.35,
  });

  // 7. Invisible full-disc hit target for crisp raycasting (including hub area)
  const hitGeo = new THREE.CircleGeometry(1.02, 48);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });

  return {
    labelGeo,
    undersideGeo,
    undersideMat,
    outerRimGeo,
    outerRimMat,
    innerHubGeo,
    innerHubMat,
    clampRingGeo,
    clampRingMat,
    mirrorFrontGeo,
    mirrorBackGeo,
    mirrorBandMat,
    hitGeo,
    hitMat,
    inkTextures,
  };
}

/**
 * Assembles one complete physical 3D album CD mesh group + sketch hover ring.
 */
export function createAlbumDisc(album, index, shared, maxAnisotropy = 16) {
  const root = new THREE.Group();
  root.userData = { albumIndex: index, albumId: album.id };

  // Pivot group allows local spin / inspect rotation without disturbing rail orientation
  const body = new THREE.Group();
  root.add(body);

  const labelTexture = createAlbumLabelTexture(album, maxAnisotropy);
  const f = album.finish || { roughness: 0.42, metalness: 0.06, clearcoat: 0.34, bumpScale: 0.30 };

  const labelMat = new THREE.MeshPhysicalMaterial({
    map: labelTexture,
    normalMap: shared.inkTextures.normalMap,
    normalScale: new THREE.Vector2(f.bumpScale, f.bumpScale),
    roughnessMap: shared.inkTextures.roughnessMap,
    roughness: f.roughness,
    metalness: f.metalness,
    clearcoat: f.clearcoat,
    clearcoatRoughness: 0.22,
    clearcoatNormalMap: shared.inkTextures.normalMap,
    clearcoatNormalScale: new THREE.Vector2(f.bumpScale * 0.45, f.bumpScale * 0.45),
    envMapIntensity: 0.84,
  });

  const labelMesh = new THREE.Mesh(shared.labelGeo, labelMat);
  const undersideMesh = new THREE.Mesh(shared.undersideGeo, shared.undersideMat);
  const outerRimMesh = new THREE.Mesh(shared.outerRimGeo, shared.outerRimMat);
  const innerHubMesh = new THREE.Mesh(shared.innerHubGeo, shared.innerHubMat);
  const clampRingMesh = new THREE.Mesh(shared.clampRingGeo, shared.clampRingMat);
  const mirrorFrontMesh = new THREE.Mesh(shared.mirrorFrontGeo, shared.mirrorBandMat);
  const mirrorBackMesh = new THREE.Mesh(shared.mirrorBackGeo, shared.mirrorBandMat);
  const hitMesh = new THREE.Mesh(shared.hitGeo, shared.hitMat);
  hitMesh.userData = { albumIndex: index, isDiscHit: true };

  body.add(
    labelMesh,
    undersideMesh,
    outerRimMesh,
    innerHubMesh,
    clampRingMesh,
    mirrorFrontMesh,
    mirrorBackMesh,
    hitMesh
  );

  // Expressive hand-drawn boiling ink ring attached to the disc plane
  const sketchRing = createSketchRing();
  root.add(sketchRing.group);

  return {
    index,
    album,
    root,
    body,
    hitMesh,
    labelMat,
    sketchRing,
  };
}
