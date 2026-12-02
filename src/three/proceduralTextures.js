import * as THREE from 'three';

/**
 * Deterministic hash for seamless tileable 2D value noise.
 */
function hash2(x, y, period) {
  const px = ((x % period) + period) % period;
  const py = ((y % period) + period) % period;
  let n = px * 374761393 + py * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function tileableValueNoise(u, v, period) {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const n00 = hash2(x0, y0, period);
  const n10 = hash2(x0 + 1, y0, period);
  const n01 = hash2(x0, y0 + 1, period);
  const n11 = hash2(x0 + 1, y0 + 1, period);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/**
 * Generates seamless tileable normal + roughness maps that mimic
 * tactile UV-cured silkscreen / orange-peel ink printed on a real CD.
 */
export function createInkMicroTextures(maxAnisotropy = 8) {
  const size = 512;
  const height = new Float32Array(size * size);

  // Multi-octave seamless orange-peel + fine ink stipple
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = tileableValueNoise(u, v, 24) * 0.18;
      const n2 = tileableValueNoise(u, v, 56) * 0.30;
      const n3 = tileableValueNoise(u, v, 112) * 0.34;
      const n4 = tileableValueNoise(u, v, 224) * 0.18;
      height[y * size + x] = n1 + n2 + n3 + n4;
    }
  }

  const normalData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const strength = 2.6;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const hL = height[y * size + xm];
      const hR = height[y * size + xp];
      const hD = height[yp * size + x];
      const hU = height[ym * size + x];

      const dx = (hR - hL) * strength;
      const dy = (hD - hU) * strength;
      const nz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + nz * nz);

      const idx = (y * size + x) * 4;
      normalData[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;

      // Micro-roughness variation: peaks slightly glossier, valleys slightly more matte
      const h = height[y * size + x];
      const rVal = Math.round((0.80 + (1.0 - h) * 0.24) * 255);
      const clamped = Math.max(0, Math.min(255, rVal));
      roughData[idx] = clamped;
      roughData[idx + 1] = clamped;
      roughData[idx + 2] = clamped;
      roughData[idx + 3] = 255;
    }
  }

  const normalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(5.4, 5.4);
  normalMap.anisotropy = maxAnisotropy;
  normalMap.generateMipmaps = true;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(5.4, 5.4);
  roughnessMap.anisotropy = maxAnisotropy;
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

/**
 * Generates a fine concentric radial normal map for the mirror ring & polycarbonate hub.
 */
export function createRadialGrooveNormalMap(maxAnisotropy = 8) {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  const half = size * 0.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.sqrt(dx * dx + dy * dy);
      const angle = Math.atan2(dy, dx);
      // Fine concentric tracks + subtle radial brushing
      const groove = Math.cos(r * 420.0) * 0.12 + Math.sin(r * 165.0) * 0.05;
      const nx = Math.cos(angle) * groove;
      const ny = Math.sin(angle) * groove;
      const nz = Math.sqrt(Math.max(0.01, 1.0 - nx * nx - ny * ny));

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a tailored virtual Photography Studio Softbox HDRI environment
 * via PMREMGenerator so every CD reflects soft gallery planes + a crisp
 * warm lower-right specular key card + cool silver rim strip.
 */
export function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xdadcdc);

  // Soft studio cyclorama dome
  const domeGeo = new THREE.SphereGeometry(28, 32, 24);
  const domeMat = new THREE.MeshBasicMaterial({
    color: 0xdce0e2,
    side: THREE.BackSide,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const addSoftbox = (color, intensity, w, h, pos, lookAt = [0, 0, 0]) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...pos);
    mesh.lookAt(...lookAt);
    envScene.add(mesh);
  };

  // Large neutral overhead gallery skylight softbox
  addSoftbox(0xffffff, 2.0, 16, 12, [0, 12, 4]);
  // Signature warm lower-right key bounce panel (creates tactile specular sweep across ink)
  addSoftbox(0xfff6ea, 3.2, 9, 7, [9.5, -4.5, 8.5]);
  // Crisp vertical right rim strip light (makes outer beveled polycarbonate rim gleam)
  addSoftbox(0xf4f8ff, 3.4, 3.2, 14, [13, 1.5, 4.5]);
  // Subtle cool-neutral fill card upper-left
  addSoftbox(0xeef3f8, 1.4, 12, 10, [-10, 6, 7]);
  // Darker studio negative-fill flag on far left to give contrast on glossy metals & polycarbonate
  addSoftbox(0x282b2e, 1.0, 10, 14, [-14, -1, 2]);
  // Subtle floor bounce
  addSoftbox(0xc8ccce, 1.0, 22, 22, [0, -13, 0]);

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  domeGeo.dispose();
  domeMat.dispose();

  return rt.texture;
}

/**
 * Draws curved circular perimeter micro-typography around the CD rim.
 */
function drawCurvedRimText(ctx, text, cx, cy, radius, startAngle, color) {
  ctx.save();
  ctx.font = '500 18px "Inter", -apple-system, "Helvetica Neue", Arial, sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const chars = [...text];
  const letterSpacing = 0.0155; // radians per character
  const totalAngle = (chars.length - 1) * letterSpacing;
  let angle = startAngle - totalAngle * 0.5;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    ctx.save();
    ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    ctx.rotate(angle + Math.PI * 0.5);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    angle += letterSpacing;
  }
  ctx.restore();
}

/**
 * Loads an album cover image and composites a razor-sharp 2048x2048
 * screen-printed CD label CanvasTexture with art-directed hub framing,
 * curved rim credits, and inner/outer print boundary micro-bevels.
 */
export function createAlbumLabelTexture(album, maxAnisotropy = 16) {
  const size = 2048;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Immediate clean fallback fill while image decodes
  const art = album.artTransform || { scale: 1, offsetX: 0, offsetY: 0, bg: '#161616', rimInk: 'light' };
  ctx.fillStyle = art.bg && art.bg !== 'sample' ? art.bg : '#1a1a1a';
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    ctx.save();

    // Sample exact border color from image top-left/top-right pixels for seamless edge extension
    let bgFill = art.bg && art.bg !== 'sample' ? art.bg : '#141414';
    let bgZeroAlpha = 'rgba(20, 20, 20, 0)';
    if (art.bg === 'sample') {
      const probe = document.createElement('canvas');
      probe.width = 16;
      probe.height = 16;
      const pctx = probe.getContext('2d');
      pctx.drawImage(img, 0, 0, 16, 16);
      const px = pctx.getImageData(1, 1, 1, 1).data;
      const px2 = pctx.getImageData(14, 1, 1, 1).data;
      const r = Math.round((px[0] + px2[0]) * 0.5);
      const g = Math.round((px[1] + px2[1]) * 0.5);
      const b = Math.round((px[2] + px2[2]) * 0.5);
      bgFill = `rgb(${r}, ${g}, ${b})`;
      bgZeroAlpha = `rgba(${r}, ${g}, ${b}, 0)`;
    }

    ctx.fillStyle = bgFill;
    ctx.fillRect(0, 0, size, size);

    // Draw art-directed square album artwork framed cleanly around center hub
    const drawSize = size * (art.scale ?? 1.0);
    const dx = cx - drawSize * 0.5 + (art.offsetX ?? 0) * size;
    const dy = cy - drawSize * 0.5 + (art.offsetY ?? 0) * size;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, dx, dy, drawSize, drawSize);

    // Seamless soft fade using matching transparent RGB (avoids dark premultiplied banding)
    if (art.feather) {
      const featherPx = Math.round(size * 0.055);
      const topGrad = ctx.createLinearGradient(0, dy, 0, dy + featherPx);
      topGrad.addColorStop(0, bgFill);
      topGrad.addColorStop(1, bgZeroAlpha);
      ctx.fillStyle = topGrad;
      ctx.fillRect(dx - 2, dy - 2, drawSize + 4, featherPx + 4);

      const botGrad = ctx.createLinearGradient(0, dy + drawSize - featherPx, 0, dy + drawSize);
      botGrad.addColorStop(0, bgZeroAlpha);
      botGrad.addColorStop(1, bgFill);
      ctx.fillStyle = botGrad;
      ctx.fillRect(dx - 2, dy + drawSize - featherPx - 2, drawSize + 4, featherPx + 4);
    }

    // Subtle crisp tactile edge shadow right at outer ink stop (gives clean rim separation even on bright covers)
    const edgeGrad = ctx.createRadialGradient(cx, cy, size * 0.445, cx, cy, size * 0.494);
    edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
    edgeGrad.addColorStop(0.82, 'rgba(0,0,0,0.05)');
    edgeGrad.addColorStop(1, 'rgba(0,0,0,0.26)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle inner ink-stop shadow right where label meets exposed mirror ring (r ~ 0.295)
    const innerGrad = ctx.createRadialGradient(cx, cy, size * 0.145, cx, cy, size * 0.172);
    innerGrad.addColorStop(0, 'rgba(0,0,0,0.28)');
    innerGrad.addColorStop(0.32, 'rgba(255,255,255,0.10)');
    innerGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = innerGrad;
    ctx.fillRect(0, 0, size, size);

    // Authentic curved circular rim typography (top-left arc to top-right arc, like reference video)
    const rimColor =
      art.rimInk === 'dark' ? 'rgba(18, 18, 18, 0.56)' : 'rgba(244, 244, 240, 0.54)';
    drawCurvedRimText(ctx, album.rimText, cx, cy, size * 0.456, -Math.PI * 0.52, rimColor);

    // Tiny authentic catalog mark near bottom rim
    const catalogStr = `MONO ARCHIVE  ·  CAT. NO. ${album.catalogNo}  ·  ${album.year}`;
    drawCurvedRimText(ctx, catalogStr, cx, cy, size * 0.456, Math.PI * 0.48, rimColor);

    ctx.restore();
    texture.needsUpdate = true;
  };
  img.src = album.coverUrl;

  return texture;
}
