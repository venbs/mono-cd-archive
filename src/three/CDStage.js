import * as THREE from 'three';
import {
  createInkMicroTextures,
  createRadialGrooveNormalMap,
  createStudioEnvironment,
} from './proceduralTextures.js';
import { createSharedDiscResources, createAlbumDisc } from './createDiscMesh.js';

function mod(n, m) {
  return ((n % m) + m) % m;
}

/**
 * Signed shortest wrapped distance on a circular ring of length N.
 * Returns value in [-N/2, N/2).
 */
function wrappedDelta(index, scrollPos, count) {
  let d = mod(index - scrollPos, count);
  if (d >= count * 0.5) d -= count;
  return d;
}

export class CDStage {
  constructor(canvas, albums, callbacks = {}, initialIndex = 1) {
    this.canvas = canvas;
    this.albums = albums;
    this.count = albums.length;
    this.callbacks = callbacks;

    // Physics state
    this.scrollPos = initialIndex;
    this.scrollVel = 0;
    this.snapTarget = initialIndex;
    this.isSnapping = true;
    this.lastInputTime = 0;
    this.activeIndex = mod(initialIndex, this.count);
    this.settledIndex = this.activeIndex;

    // Pointer & Drag state
    this.pointer = new THREE.Vector2(0, 0);
    this.smoothPointer = new THREE.Vector2(0, 0);
    this.raycaster = new THREE.Raycaster();
    this.hoveredDiscIndex = -1;
    this.isDragging = false;
    this.dragMoved = false;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.lastDragX = 0;
    this.lastDragY = 0;

    // Inspect mode state (360° orbit + iridescent underside flip)
    this.inspectMode = false;
    this.inspectMix = 0;
    this.inspectRotX = 0;
    this.inspectRotY = 0;
    this.inspectVelX = 0;
    this.inspectVelY = 0;
    this.inspectTargetY = null;

    // Intro gentle entrance
    this.introProgress = 0;
    this.clock = new THREE.Clock();
    this.elapsed = 0;

    this._initRenderer();
    this._initScene();
    this._initLights();
    this._initDiscs();
    this._bindEvents();
    this._onResize();

    this._raf = requestAnimationFrame(this._animate);
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
  }

  _initScene() {
    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 40);
    this.camera.position.set(0, 0, 5.75);
    this.camera.lookAt(0, 0, 0);

    // Custom photographic studio softbox environment map
    this.envMap = createStudioEnvironment(this.renderer);
    this.scene.environment = this.envMap;
  }

  _initLights() {
    // Controlled studio ambient fill so deep obsidian blacks stay rich & velvety
    const hemi = new THREE.HemisphereLight(0xf6f7f7, 0xb8bcc0, 0.56);
    this.scene.add(hemi);

    // Primary warm-neutral lower-right specular key light (recreates tactile pebbled ink sheen!)
    this.keyLight = new THREE.DirectionalLight(0xfff5e9, 2.55);
    this.keyLight.position.set(5.2, -2.1, 5.4);
    this.scene.add(this.keyLight);

    // Crisp cool rim light from top-right to sculpt the chamfered polycarbonate edge & clamping hub
    this.rimLight = new THREE.DirectionalLight(0xf0f6ff, 1.45);
    this.rimLight.position.set(6.5, 4.2, 2.2);
    this.scene.add(this.rimLight);

    // Gentle soft top-left studio fill
    this.fillLight = new THREE.DirectionalLight(0xf3f5f8, 0.65);
    this.fillLight.position.set(-5.5, 3.8, 4.5);
    this.scene.add(this.fillLight);
  }

  _initDiscs() {
    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    const inkTextures = createInkMicroTextures(maxAniso);
    const radialNormalMap = createRadialGrooveNormalMap(maxAniso);
    this.shared = createSharedDiscResources(inkTextures, radialNormalMap);

    this.carouselGroup = new THREE.Group();
    this.scene.add(this.carouselGroup);

    this.discs = this.albums.map((album, idx) => {
      const disc = createAlbumDisc(album, idx, this.shared, maxAniso);
      this.carouselGroup.add(disc.root);
      return disc;
    });
    this.hitMeshes = this.discs.map((d) => d.hitMesh);
  }

  _bindEvents() {
    window.addEventListener('resize', this._onResize);
    window.addEventListener('keydown', this._onKeyDown);

    const el = this.canvas;
    el.addEventListener('wheel', this._onWheel, { passive: false });
    el.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    el.addEventListener('pointerleave', this._onPointerLeave);
  }

  _onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspect = w / Math.max(h, 1);

    this.camera.aspect = aspect;
    // Gracefully adapt camera distance for narrower viewports while preserving cinema framing on widescreen
    const baseZ = aspect < 1.48 ? 5.75 * (1.48 / Math.max(aspect, 0.88)) : 5.75;
    this.camera.position.z = baseZ;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(w, h, false);
  };

  _onWheel = (e) => {
    if (this.callbacks.isModalOpen?.()) return;
    e.preventDefault();

    if (this.inspectMode) {
      // In inspect mode, wheel smoothly spins the disc around Y
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      this.inspectTargetY = null;
      this.inspectVelY += delta * 0.0045;
      return;
    }

    // Normalize mouse wheel vs trackpad continuous scroll
    let delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (e.deltaMode === 1) delta *= 32;
    else if (e.deltaMode === 2) delta *= 420;

    // Responsive yet velvety impulse: single mouse notch smoothly glides to next album,
    // while trackpad micro-swipes coast continuously with fluid inertia
    const clamped = Math.max(-220, Math.min(220, delta));
    this.scrollVel += clamped * 0.0118;
    this.scrollVel = Math.max(-10.5, Math.min(10.5, this.scrollVel));
    this.isSnapping = false;
    this.lastInputTime = this.elapsed;
  };

  _onPointerDown = (e) => {
    if (e.button !== 0 || this.callbacks.isModalOpen?.()) return;
    this.isDragging = true;
    this.dragMoved = false;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.canvas.classList.add('is-grabbing');

    if (!this.inspectMode) {
      this.isSnapping = false;
    } else {
      this.inspectTargetY = null;
    }
  };

  _onPointerMove = (e) => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.pointer.x = (e.clientX / w) * 2 - 1;
    this.pointer.y = -(e.clientY / h) * 2 + 1;

    if (this.isDragging) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;

      if (Math.hypot(e.clientX - this.dragStartX, e.clientY - this.dragStartY) > 5) {
        this.dragMoved = true;
      }

      if (this.inspectMode) {
        this.inspectRotY += dx * 0.0095;
        this.inspectRotX = Math.max(-0.9, Math.min(0.9, this.inspectRotX + dy * 0.0075));
        this.inspectVelY = dx * 0.14;
        this.inspectVelX = dy * 0.10;
      } else {
        // Drag right -> move previous disc toward center; drag left -> advance next disc
        const sensitivity = 1.0 / Math.max(260, w * 0.24);
        const shift = -(dx * 0.88 - dy * 0.32) * sensitivity;
        this.scrollPos += shift;
        this.scrollVel = shift * 34;
        this.scrollVel = Math.max(-10, Math.min(10, this.scrollVel));
        this.lastInputTime = this.elapsed;
      }
      return;
    }

    // Raycast hover check when not dragging
    this._updateHover();
  };

  _onPointerUp = () => {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.canvas.classList.remove('is-grabbing');

    if (!this.dragMoved) {
      this._handleClick();
    } else if (!this.inspectMode) {
      // Gentle inertial landing onto the predicted disc
      this.lastInputTime = this.elapsed;
      if (Math.abs(this.scrollVel) < 0.8) {
        this.snapTo(Math.round(this.scrollPos));
      }
    }
  };

  _onPointerLeave = () => {
    if (!this.isDragging) {
      this.hoveredDiscIndex = -1;
      this.canvas.style.cursor = 'grab';
    }
  };

  _onKeyDown = (e) => {
    if (this.callbacks.isModalOpen?.()) return;
    if (e.key === 'Escape' && this.inspectMode) {
      this.setInspectMode(false);
      return;
    }
    if (this.inspectMode) {
      if (e.key === 'f' || e.key === 'F' || e.key === ' ') {
        e.preventDefault();
        this.flipInspectDisc();
      }
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      this.stepBy(1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      this.stepBy(-1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.setInspectMode(true);
    }
  };

  _updateHover() {
    if (this.callbacks.isModalOpen?.()) {
      this.hoveredDiscIndex = -1;
      return;
    }
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.hitMeshes, false);

    if (hits.length > 0) {
      const idx = hits[0].object.userData.albumIndex;
      this.hoveredDiscIndex = idx;
      if (this.inspectMode) {
        this.canvas.style.cursor = 'grab';
      } else {
        this.canvas.style.cursor = 'pointer';
      }
    } else {
      this.hoveredDiscIndex = -1;
      this.canvas.style.cursor = this.inspectMode ? 'default' : 'grab';
    }
  }

  _handleClick() {
    this._updateHover();
    if (this.inspectMode) {
      // Clicking empty studio space exits inspect mode smoothly
      if (this.hoveredDiscIndex === -1) {
        this.setInspectMode(false);
      }
      return;
    }

    if (this.hoveredDiscIndex === -1) return;

    const d = wrappedDelta(this.hoveredDiscIndex, this.scrollPos, this.count);
    if (Math.abs(d) < 0.35) {
      // Clicking the centered hero disc enters 3D Inspect Mode
      this.setInspectMode(true);
    } else {
      // Clicking any side disc glides it smoothly into hero center
      this.snapTo(Math.round(this.scrollPos + d));
    }
  }

  stepBy(delta) {
    const base = this.isSnapping ? this.snapTarget : Math.round(this.scrollPos);
    this.snapTo(base + delta);
  }

  jumpToAlbum(targetIdx) {
    if (this.inspectMode) {
      this.setInspectMode(false);
    }
    const d = wrappedDelta(targetIdx, this.scrollPos, this.count);
    this.snapTo(Math.round(this.scrollPos + d));
  }

  snapTo(targetPos) {
    this.snapTarget = targetPos;
    this.isSnapping = true;
  }

  setInspectMode(enabled) {
    if (this.inspectMode === enabled) return;
    this.inspectMode = enabled;
    if (enabled) {
      this.snapTo(Math.round(this.scrollPos));
      this.inspectRotX = 0.04;
      this.inspectRotY = -0.18;
      this.inspectVelX = 0;
      this.inspectVelY = 0;
      this.inspectTargetY = null;
    }
    this.callbacks.onInspectChange?.(enabled, this.albums[this.activeIndex]);
  }

  flipInspectDisc() {
    if (!this.inspectMode) {
      this.setInspectMode(true);
    }
    const base = this.inspectTargetY ?? this.inspectRotY;
    // Flip cleanly to the opposite face (0 <-> PI)
    const normalized = mod(base, Math.PI * 2);
    const showingBack = normalized > Math.PI * 0.5 && normalized < Math.PI * 1.5;
    const nextSide = showingBack ? Math.round(base / (Math.PI * 2)) * Math.PI * 2 : Math.floor(base / (Math.PI * 2)) * Math.PI * 2 + Math.PI;
    this.inspectTargetY = Math.abs(nextSide - base) < 0.5 ? base + Math.PI : nextSide;
    this.inspectVelY = 0;
  }

  /**
   * Computes true 3D diagonal perspective track position & oblique disc orientation.
   * Bottom-left (-d) recedes into depth; top-right (+d) looms large in foreground.
   */
  _getTrackTransform(d) {
    // Subtle organic curve along the diagonal rail so transitions feel fluid & architectural
    const x = d * 1.98 + 0.04;
    const y = d * 0.68 - 0.01 - Math.abs(d) * 0.025;
    const z = d * 1.38 - Math.abs(d) * 0.08;

    // Signature A24-style oblique tilt: normal points slightly left & up so
    // ellipse major axis runs ~1:30-7:30 and beveled silver rim gleams along bottom-right
    const rotY = -0.49 + d * 0.025;
    const rotX = -0.20 - d * 0.015;
    const rotZ = 0.25;

    return { x, y, z, rotX, rotY, rotZ };
  }

  _animate = () => {
    this._raf = requestAnimationFrame(this._animate);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    // Smooth opening reveal
    this.introProgress = Math.min(1, this.introProgress + dt * 1.15);
    const introEase = 1 - Math.pow(1 - this.introProgress, 3);

    // Smooth pointer for subtle light-sweeping parallax
    const pRate = 1 - Math.exp(-5.0 * dt);
    this.smoothPointer.lerp(this.pointer, pRate);

    // --- 1. Carousel Damped Spring / Inertia Physics ---
    if (!this.inspectMode && !this.isDragging) {
      if (!this.isSnapping) {
        // Viscous air-bearing coast
        this.scrollPos += this.scrollVel * dt;
        const friction = Math.exp(-3.8 * dt);
        this.scrollVel *= friction;

        // Engage smooth magnetic detent spring once velocity eases
        if (Math.abs(this.scrollVel) < 1.15 && this.elapsed - this.lastInputTime > 0.11) {
          this.snapTarget = Math.round(this.scrollPos + this.scrollVel * 0.36);
          this.isSnapping = true;
        }
      } else {
        // Critically-damped harmonic spring: weighty, serene, zero jarring bounce
        const stiffness = 36.0;
        const damping = 11.8; // zeta ~ 0.98
        const disp = this.snapTarget - this.scrollPos;
        const accel = disp * stiffness - this.scrollVel * damping;
        this.scrollVel += accel * dt;
        this.scrollPos += this.scrollVel * dt;

        if (Math.abs(disp) < 0.0005 && Math.abs(this.scrollVel) < 0.0008) {
          this.scrollPos = this.snapTarget;
          this.scrollVel = 0;
        }
      }
    } else if (this.inspectMode) {
      // Keep rail neatly locked to active index behind inspect view
      const disp = this.snapTarget - this.scrollPos;
      this.scrollPos += disp * Math.min(1, dt * 8);
      this.scrollVel *= Math.exp(-10 * dt);
    }

    // Track active index changes cleanly for editorial typography reveals
    const nearestIdx = mod(Math.round(this.scrollPos), this.count);
    if (nearestIdx !== this.activeIndex) {
      this.activeIndex = nearestIdx;
      this.callbacks.onActiveChange?.(nearestIdx, this.albums[nearestIdx]);
    }

    // Also notify motion speed so UI can subtly coordinate reveals
    const speed = Math.abs(this.scrollVel);
    this.callbacks.onMotionUpdate?.(speed, this.scrollPos);

    // --- 2. Inspect Mode Smooth Transition & Orbit Physics ---
    const targetMix = this.inspectMode ? 1.0 : 0.0;
    this.inspectMix += (targetMix - this.inspectMix) * (1 - Math.exp(-6.2 * dt));
    if (Math.abs(targetMix - this.inspectMix) < 0.0008) this.inspectMix = targetMix;

    if (this.inspectMode) {
      if (this.inspectTargetY !== null) {
        const diff = this.inspectTargetY - this.inspectRotY;
        this.inspectRotY += diff * (1 - Math.exp(-6.8 * dt));
        if (Math.abs(diff) < 0.002) {
          this.inspectRotY = this.inspectTargetY;
          this.inspectTargetY = null;
        }
      } else if (!this.isDragging) {
        this.inspectRotY += this.inspectVelY * dt;
        this.inspectRotX = Math.max(-0.9, Math.min(0.9, this.inspectRotX + this.inspectVelX * dt));
        const damp = Math.exp(-4.2 * dt);
        this.inspectVelY *= damp;
        this.inspectVelX *= damp;
      }
    }

    // --- 3. Position & Orient Every 3D CD Along the Perspective Rail ---
    const velocityLean = Math.max(-0.22, Math.min(0.22, -this.scrollVel * 0.032));
    const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    const inspectOffsetX = aspect > 1.05 ? -0.78 : 0.0;
    const inspectScale = aspect > 1.05 ? 1.06 : 0.88;

    for (let i = 0; i < this.count; i++) {
      const disc = this.discs[i];
      const d = wrappedDelta(i, this.scrollPos, this.count);
      const absD = Math.abs(d);

      // Cull far-off discs on the invisible half of the ring for silky performance
      const visible = absD < 3.45;
      disc.root.visible = visible;
      if (!visible) continue;

      const t = this._getTrackTransform(d);

      // Subtle living micro-float & hero light-sweeping cursor parallax
      const heroFactor = Math.max(0, 1 - absD * 1.45);
      const floatY = Math.sin(this.elapsed * 1.15 + i * 1.7) * 0.016 * (1 - this.inspectMix);

      const parallaxY = this.smoothPointer.x * 0.13 * heroFactor * (1 - this.inspectMix);
      const parallaxX = -this.smoothPointer.y * 0.10 * heroFactor * (1 - this.inspectMix);

      // Intro subtle diagonal slide-in settle
      const introOffset = (1 - introEase) * 0.85;

      let posX = t.x + introOffset * 1.2;
      let posY = t.y + floatY + introOffset * 0.42;
      let posZ = t.z + introOffset * 0.65;
      let rotX = t.rotX + parallaxX;
      let rotY = t.rotY + parallaxY + velocityLean;
      let rotZ = t.rotZ - velocityLean * 0.35;
      let scale = 1.0;

      // Blend cleanly into Inspect Mode
      if (this.inspectMix > 0.001) {
        if (i === this.activeIndex) {
          const m = this.inspectMix;
          posX = THREE.MathUtils.lerp(posX, inspectOffsetX, m);
          posY = THREE.MathUtils.lerp(posY, 0.02, m);
          posZ = THREE.MathUtils.lerp(posZ, 1.02, m);
          rotX = THREE.MathUtils.lerp(rotX, this.inspectRotX, m);
          rotY = THREE.MathUtils.lerp(rotY, this.inspectRotY, m);
          rotZ = THREE.MathUtils.lerp(rotZ, 0.0, m);
          scale = THREE.MathUtils.lerp(1.0, inspectScale, m);
        } else {
          // Non-focused discs glide completely off-stage into clean gallery space
          const pushSign = d >= 0 ? 1 : -1;
          const m = this.inspectMix;
          posX += pushSign * 7.2 * m;
          posY += pushSign * 2.2 * m;
          posZ -= 7.8 * m;
          scale = THREE.MathUtils.lerp(1.0, 0.35, m);
          if (m > 0.86) disc.root.visible = false;
        }
      }

      disc.root.position.set(posX, posY, posZ);
      disc.root.rotation.set(rotX, rotY, rotZ, 'YXZ');
      disc.root.scale.setScalar(scale);

      // Gentle subtle tactile micro-rotation as disc travels along track (like physical handling)
      disc.body.rotation.z = -d * 0.06 * (1 - this.inspectMix);

      // Hand-drawn boiling ink sketch loop around focused disc when hovered (matching reference video!)
      const isHeroHovered =
        !this.inspectMode &&
        !this.isDragging &&
        i === this.activeIndex &&
        absD < 0.22 &&
        speed < 1.2 &&
        this.hoveredDiscIndex === i;

      disc.sketchRing.setActive(isHeroHovered);
      disc.sketchRing.update(dt);
    }

    // Subtle cursor-linked directional key light drift for hyper-real specular grazing on pebbled ink
    this.keyLight.position.x = 5.2 + this.smoothPointer.x * 1.25;
    this.keyLight.position.y = -2.1 + this.smoothPointer.y * 0.95;

    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    cancelAnimationFrame(this._raf);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    this.renderer.dispose();
  }
}
