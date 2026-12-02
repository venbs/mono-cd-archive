import * as THREE from 'three';

/**
 * Generates an organic hand-drawn boiling black ink sketch circle around the focused disc,
 * matching the expressive felt-tip pen loop animation in the reference video.
 * Exists in the disc's local 3D plane so it stays 100% perspective-locked.
 */
export function createSketchRing() {
  const group = new THREE.Group();
  const NUM_FRAMES = 5;
  const SEGMENTS = 180;
  const TURNS = 1.18; // Slight natural overlap like a real hand-drawn circle

  const sharedUniforms = {
    uStart: { value: 0.0 },
    uEnd: { value: 0.0 },
    uOpacity: { value: 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: sharedUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uStart;
      uniform float uEnd;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        float t = vUv.x;
        // Soft tapered stroke tips at start and end of animated draw-in/out
        float headMask = 1.0 - smoothstep(uEnd - 0.025, uEnd, t);
        float tailMask = smoothstep(uStart, uStart + 0.025, t);
        float along = headMask * tailMask;

        // Slight pen-edge organic softness across stroke width
        float across = 1.0 - smoothstep(0.32, 0.5, abs(vUv.y - 0.5));
        float alpha = along * across * uOpacity;
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(0.06, 0.06, 0.065, alpha);
      }
    `,
  });

  const frameMeshes = [];

  for (let f = 0; f < NUM_FRAMES; f++) {
    const seed = f * 17.31 + 3.7;
    const positions = [];
    const uvs = [];
    const indices = [];

    const startAngle = -Math.PI * 0.28 + Math.sin(seed) * 0.22;

    for (let i = 0; i <= SEGMENTS; i++) {
      const frac = i / SEGMENTS;
      const theta = startAngle + frac * Math.PI * 2 * TURNS;

      // Multi-harmonic organic hand-wobble radius around r = 1.075
      const wobble =
        Math.sin(theta * 2.0 + seed * 1.1) * 0.026 +
        Math.cos(theta * 3.0 - seed * 0.7) * 0.019 +
        Math.sin(theta * 5.0 + seed * 2.3) * 0.0085 +
        Math.cos(theta * 7.0 + seed * 1.9) * 0.004;

      // Slight spiral separation where the loop overlaps itself
      const spiralOffset = (frac - 0.5) * 0.032;
      const r = 1.068 + wobble + spiralOffset;

      const cx = Math.cos(theta) * r;
      const cy = Math.sin(theta) * r;

      // Variable calligraphic ink thickness + tapered endpoints
      const endTaper = Math.sin(Math.min(1, frac * 8) * Math.PI * 0.5) *
        Math.sin(Math.min(1, (1 - frac) * 8) * Math.PI * 0.5);
      const pressure = 0.0095 + Math.sin(theta * 2.0 + seed) * 0.0032;
      const halfW = pressure * (0.35 + 0.65 * endTaper);

      const nx = Math.cos(theta);
      const ny = Math.sin(theta);

      // Inner & outer ribbon vertices
      positions.push(cx - nx * halfW, cy - ny * halfW, 0.018);
      positions.push(cx + nx * halfW, cy + ny * halfW, 0.018);

      uvs.push(frac, 0);
      uvs.push(frac, 1);

      if (i < SEGMENTS) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mesh = new THREE.Mesh(geo, material);
    mesh.visible = f === 0;
    mesh.renderOrder = 20;
    group.add(mesh);
    frameMeshes.push(mesh);
  }

  // Secondary subtle outer accent scratch arc (gives double-stroke sketchy charm like reference video)
  const accentFrames = [];
  for (let f = 0; f < NUM_FRAMES; f++) {
    const seed = f * 29.17 + 11.4;
    const positions = [];
    const uvs = [];
    const indices = [];
    const segs = 120;
    const startAngle = Math.PI * 0.52 + Math.cos(seed) * 0.25;
    const arcSpan = Math.PI * 1.48;

    for (let i = 0; i <= segs; i++) {
      const frac = i / segs;
      const theta = startAngle + frac * arcSpan;
      const wobble =
        Math.cos(theta * 2.0 + seed) * 0.024 +
        Math.sin(theta * 4.0 - seed * 1.3) * 0.012;
      const r = 1.094 + wobble;
      const cx = Math.cos(theta) * r;
      const cy = Math.sin(theta) * r;

      const taper = Math.sin(frac * Math.PI);
      const halfW = (0.0055 + Math.sin(theta * 3.0 + seed) * 0.0018) * taper;
      const nx = Math.cos(theta);
      const ny = Math.sin(theta);

      positions.push(cx - nx * halfW, cy - ny * halfW, 0.017);
      positions.push(cx + nx * halfW, cy + ny * halfW, 0.017);
      uvs.push(frac, 0, frac, 1);

      if (i < segs) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mesh = new THREE.Mesh(geo, material);
    mesh.visible = f === 0;
    mesh.renderOrder = 19;
    group.add(mesh);
    accentFrames.push(mesh);
  }

  let currentFrame = 0;
  let frameTimer = 0;
  let drawProgress = 0; // 0 -> hidden, 1 -> fully drawn
  let unravelProgress = 0; // 0 -> tail at start, 1 -> fully unraveled
  let state = 'idle'; // 'idle' | 'drawing' | 'unraveling'

  return {
    group,
    setActive(active) {
      if (active) {
        if (state !== 'drawing') {
          if (state === 'idle' || unravelProgress > 0.85) {
            drawProgress = 0;
            unravelProgress = 0;
          }
          state = 'drawing';
        }
      } else if (state === 'drawing') {
        state = 'unraveling';
      }
    },
    update(dt) {
      // Stop-motion hand-drawn boiling frame cycle (~7.5 fps)
      frameTimer += dt;
      if (frameTimer >= 0.13) {
        frameTimer = 0;
        currentFrame = (currentFrame + 1) % NUM_FRAMES;
        for (let i = 0; i < NUM_FRAMES; i++) {
          frameMeshes[i].visible = i === currentFrame;
          accentFrames[i].visible = i === currentFrame;
        }
      }

      if (state === 'drawing') {
        unravelProgress = Math.max(0, unravelProgress - dt * 3.0);
        drawProgress += (1.0 - drawProgress) * Math.min(1, dt * 6.8);
        if (drawProgress > 0.995) drawProgress = 1.0;
        sharedUniforms.uStart.value = unravelProgress;
        sharedUniforms.uEnd.value = drawProgress;
        sharedUniforms.uOpacity.value = Math.min(0.92, drawProgress * 1.4);
      } else if (state === 'unraveling') {
        unravelProgress += (1.05 - unravelProgress) * Math.min(1, dt * 7.5);
        sharedUniforms.uStart.value = Math.min(1.0, unravelProgress);
        sharedUniforms.uEnd.value = drawProgress;
        sharedUniforms.uOpacity.value = Math.max(0, (1.0 - unravelProgress) * 1.1);
        if (unravelProgress >= 0.995) {
          state = 'idle';
          drawProgress = 0;
          unravelProgress = 0;
          sharedUniforms.uOpacity.value = 0;
        }
      } else {
        sharedUniforms.uOpacity.value = 0;
      }

      group.visible = sharedUniforms.uOpacity.value > 0.005;
    },
  };
}
