'use client';
// 3D character for the Kit Builder: class (human) or race model, wearing the equipped armor.
// three.js and the model data load only when this component mounts.
import React, { useEffect, useRef, useState } from 'react';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Props {
  classKey: string;                 // e.g. "barbarian" or "id.class.barbarian"
  skinId?: string;                  // e.g. "id.character_skin.dwarf_man" ('' = class human)
  gear: Record<string, string>;     // kit slot -> item id ("id.item.crusader_helm_5001")
  height?: number;
  onFail?: () => void;
}

export default function CharacterViewer({ classKey, skinId = '', gear, height = 340, onFail }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ show: (cls: string, skin: string, gear: Record<string, string>) => Promise<void>; dispose: () => void } | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [ready, setReady] = useState(false);
  const failRef = useRef(onFail);
  failRef.current = onFail;

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const [T, { GLTFLoader }, SU, { RoomEnvironment }, Rig] = await Promise.all([
          import('three'),
          import('three/examples/jsm/loaders/GLTFLoader.js'),
          import('three/examples/jsm/utils/SkeletonUtils.js'),
          import('three/examples/jsm/environments/RoomEnvironment.js'),
          import('../lib/characterRig'),
        ]);
        const man = await Rig.loadManifests();
        if (dead || !host.current) return;
        const el = host.current;
        const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.outputColorSpace = T.SRGBColorSpace;
        el.appendChild(renderer.domElement);
        renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab';
        const scene = new T.Scene();
        renderer.toneMapping = T.NeutralToneMapping; renderer.toneMappingExposure = 1.3;
        const pm = new T.PMREMGenerator(renderer); const room = new RoomEnvironment();
        const envTex = pm.fromScene(room, 0.04); scene.environment = envTex.texture; room.dispose(); pm.dispose();
        const cam = new T.PerspectiveCamera(27, 1, 0.01, 100);
        let frame = { cy: 1, h: 2 };
        const pivot = new T.Group(); scene.add(pivot);
        const fit = () => {
          const w = el.clientWidth || 200, h = el.clientHeight || height;
          renderer.setSize(w, h, false); cam.aspect = w / h;
          // same framing rule as DarkerDB: fit the model's box, never below the standard 0..2.0 human frame
          const dist = (Math.max(frame.h, 1.0 / cam.aspect) / (2 * Math.tan((13.5 * Math.PI) / 180))) * 1.06;
          cam.position.set(0, frame.cy, dist); cam.lookAt(0, frame.cy, 0); cam.updateProjectionMatrix();
        };
        fit();
        const ro = new ResizeObserver(fit); ro.observe(el);

        const gl = new GLTFLoader();
        const cache = Rig.partCache;
        const loader = {
          load: async (id: string) => {
            if (!cache.has(id)) {
              const f = man.files[id + '.glb'];
              if (!f) throw new Error('missing part ' + id);
              cache.set(id, gl.loadAsync(Rig.CDN + f.sha256).then(g => { Rig.prepScene(g.scene); return g.scene; }).catch(e => { cache.delete(id); throw e; }));
            }
            return SU.clone(await cache.get(id));
          },
        };

        let token = 0, auto = true, dragging = false, lastX = 0;
        const dom = renderer.domElement;
        const down = (e: PointerEvent) => { dragging = true; auto = false; lastX = e.clientX; dom.setPointerCapture(e.pointerId); dom.style.cursor = 'grabbing'; };
        const move = (e: PointerEvent) => { if (!dragging) return; pivot.rotation.y += (e.clientX - lastX) * 0.012; lastX = e.clientX; };
        const up = () => { dragging = false; dom.style.cursor = 'grab'; };
        dom.addEventListener('pointerdown', down); dom.addEventListener('pointermove', move);
        dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up);

        let raf = 0;
        const loop = () => {
          raf = requestAnimationFrame(loop);
          if (document.hidden) return;
          if (auto) pivot.rotation.y += 0.004;
          renderer.render(scene, cam);
        };
        loop();

        api.current = {
          show: async (cls, skin, g) => {
            const my = ++token;
            const key = skin ? (skin.startsWith('id.') ? skin : 'id.character_skin.' + skin) : '';
            const plan = Rig.planCharacter(man, cls.replace(/^id\.class\./, '').toLowerCase(), man.skins[key] ? key : '', g);
            const grp = await Rig.buildCharacter(T, loader, plan);
            if (my !== token || dead) return;
            grp.scale.setScalar(Rig.RACE_SCALE[key] || 1);
            for (const c of [...pivot.children]) pivot.remove(c);
            pivot.add(grp);
            // true scale: small races stay small. Frame = model box widened to the standard human frame
            pivot.updateMatrixWorld(true);
            const box = new T.Box3().setFromObject(grp);
            const fr = man.cls.framing || { minY: 0, maxY: 2.009 };
            const minY = Math.min(box.min.y, fr.minY), maxY = Math.max(box.max.y, fr.maxY);
            frame = { cy: (minY + maxY) / 2 + 0.0, h: maxY - minY }; fit();
          },
          dispose: () => {
            cancelAnimationFrame(raf); ro.disconnect();
            dom.removeEventListener('pointerdown', down); dom.removeEventListener('pointermove', move);
            dom.removeEventListener('pointerup', up); dom.removeEventListener('pointercancel', up);
            renderer.dispose(); dom.remove();
          },
        };
        setReady(true);
      } catch (e) {
        console.warn('3D viewer unavailable', e);
        if (!dead) { setStatus('error'); failRef.current?.(); }
      }
    })();
    return () => { dead = true; api.current?.dispose(); api.current = null; setReady(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const gearKey = JSON.stringify(gear);
  useEffect(() => {
    if (!ready || !api.current) return;
    setStatus('loading');
    api.current.show(classKey, skinId, gear).then(() => setStatus('ready')).catch(e => { console.warn('3D build failed', e); setStatus('error'); failRef.current?.(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, classKey, skinId, gearKey]);

  return (
    <div className="relative w-full" style={{ height }}>
      <div ref={host} className="absolute inset-0" />
      {status === 'loading' && <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-[#d4b45f]/70 text-xs">Loading model…</div>}
    </div>
  );
}
