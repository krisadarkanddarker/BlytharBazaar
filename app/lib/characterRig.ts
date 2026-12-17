// Builds a DarkerDB character (class or race + equipped armor) out of their public GLB parts.
// Mirrors how darkerdb.com/builds assembles the paper doll. THREE is injected so the same code can be tested in a page.
/* eslint-disable @typescript-eslint/no-explicit-any */

export const CDN = 'https://cdn.darkerdb.com/codex/';
// Content-addressed manifests; pinned to the build we inspected.
export const MANIFESTS = {
  files: 'a4b48d419ba567c7e3c30d7f4f166f30aaf0bd7d29f10de278d5b926076ce3e6',
  classes: 'c2cde1483a6b959f86a97a30aa1352738a081766d89aad49c733f773a4c10543',
  skins: 'e56a2da684efd8329a777a49620c423f51fd2dbcbe518d1020916c07b181b53a',
};

export const partCache = new Map<string, Promise<any>>();

export interface Manifests { files: Record<string, { sha256: string }>; cls: any; skins: Record<string, any> }

let manP: Promise<Manifests> | null = null;
export function loadManifests(): Promise<Manifests> {
  if (!manP) {
    const j = (h: string) => fetch(CDN + h).then(r => { if (!r.ok) throw new Error('manifest ' + r.status); return r.json(); });
    manP = Promise.all([j(MANIFESTS.files), j(MANIFESTS.classes), j(MANIFESTS.skins)])
      .then(([files, cls, sk]) => ({ files, cls, skins: sk.skins }))
      .catch(e => { manP = null; throw e; });
  }
  return manP;
}

// kit slot key -> manifest slot
const SLOT_MAP: Record<string, string> = { head: 'head', chest: 'chest', hands: 'gloves', legs: 'legs', feet: 'boots', back: 'cloak' };
const PART_FOR_SLOT: Record<string, string> = { chest: 'Chest', gloves: 'Hands', legs: 'Legs', boots: 'Foot' };

// Height relative to a normal man (5.5 ft). DarkerDB's model data carries no race height, so these come from the site owner.
const H = (ft: number) => ft / 5.5;
export const RACE_SCALE: Record<string, number> = {
  'id.character_skin.dwarf_man': H(5), 'id.character_skin.dwarf_woman': H(5),
  'id.character_skin.firedeep_dwarf_man': H(5), 'id.character_skin.firedeep_dwarf_woman': H(5),
  'id.character_skin.goblin': H(4.5), 'id.character_skin.goblin_gold': H(4.5),
  'id.character_skin.necrotic_imp': H(4.5),
  'id.character_skin.demon_man': H(6),
};

export interface Plan { meshes: string[]; morphs: Record<string, number>; bones: any; missing: string[]; attachments: { mesh: string; socket: string }[] }

export function planCharacter(m: Manifests, classKey: string, skinKey: string, gear: Record<string, string>): Plan {
  const skin = skinKey ? m.skins[skinKey] : null;
  const base: Record<string, string> = { ...(skin?.base || m.cls.classes?.[classKey] || m.cls.base) };
  const sockets: Record<string, string> = skin ? { Tail: 'pelvis', Tongue: 'head', Wing: 'spine_03', ...skin.attachments } : {};
  const morphs: Record<string, number> = { ...(skin?.morphs || {}) };
  const extra: string[] = [];
  const missing: string[] = [];
  for (const [kitSlot, id] of Object.entries(gear)) {
    const slot = SLOT_MAP[kitSlot];
    if (!slot) continue;
    const it = m.cls.items?.[id];
    if (!it || it.slot !== slot) { missing.push(id); continue; }
    if (PART_FOR_SLOT[slot]) delete base[PART_FOR_SLOT[slot]];
    extra.push(it.mesh);
    for (const [k, v] of Object.entries<number>(it.morphs || {})) morphs[k] = Math.max(morphs[k] || 0, v);
  }
  const attachments: { mesh: string; socket: string }[] = [];
  for (const [part, socket] of Object.entries(sockets)) if (base[part]) { attachments.push({ mesh: base[part], socket }); delete base[part]; }
  return { meshes: [...new Set([...Object.values(base), ...extra])], morphs, bones: skin?.bones, missing, attachments };
}

export function applyBones(T: any, parts: any[], s: any) {
  if (!s?.bIsModifyBone) return;
  const map = new Map<string, any>((s.ModifyBonesData || []).map(({ Key, Value }: any) => [Key, Value]));
  for (const o of parts) {
    o.traverse((e: any) => {
      const r = e.isBone && map.get(e.name);
      if (!r) return;
      if (r.ScaleMode?.endsWith('BMM_Additive')) { const { X, Y, Z } = r.BoneScale; e.scale.x *= X; e.scale.y *= Z; e.scale.z *= Y; }
      if (r.TranslationMode?.endsWith('BMM_Additive')) { const { X, Y, Z } = r.BoneTranslation; e.position.x += X * 0.01; e.position.y += Z * 0.01; e.position.z += Y * 0.01; }
      if (r.RotationMode?.endsWith('BMM_Additive')) {
        const { Pitch, Yaw, Roll } = r.BoneRotation; const u = Math.PI / 360;
        const m = Math.sin(Pitch * u), p = Math.cos(Pitch * u), y = Math.sin(Yaw * u), h = Math.cos(Yaw * u), d = Math.sin(Roll * u), M = Math.cos(Roll * u);
        const q = e.quaternion.clone().set(-(M * m * y - d * p * h), -(M * p * y - d * m * h), -(-M * m * h - d * p * y), M * p * h + d * m * y);
        e.quaternion.premultiply(q);
      }
    });
    o.traverse((e: any) => {
      const r = e.parent?.isBone && map.get(e.parent.name);
      if (!e.isBone || !r?.ScaleMode?.endsWith('BMM_Additive')) return;
      const { X, Y, Z } = r.BoneScale;
      e.updateMatrix();
      e.matrix.premultiply(e.matrix.clone().makeScale(1 / X, 1 / Z, 1 / Y));
      e.matrixAutoUpdate = false;
    });
    o.updateMatrixWorld(true);
    o.traverse((e: any) => { if (e.isSkinnedMesh) { e.skeleton.update(); e.computeBoundingBox(); e.computeBoundingSphere(); } });
  }
}

export function applyMorphs(root: any, morphs: Record<string, number>) {
  root.traverse((t: any) => {
    if (!t.morphTargetDictionary || !t.morphTargetInfluences) return;
    for (const [k, i] of Object.entries<number>(t.morphTargetDictionary)) t.morphTargetInfluences[i] = morphs[k] || 0;
  });
}

// glTF rest pose fix-up DarkerDB applies once per loaded part: flip the bone rotations, remember them as the rest pose
// and rebind. Bone scale/translation edits for races are authored against these axes.
export function prepScene(scene: any) {
  scene.traverse((t: any) => {
    if (t.isBone) {
      t.quaternion.conjugate();
      t.userData.restPose = { position: t.position.toArray(), rotation: t.quaternion.toArray(), scale: t.scale.toArray() };
    }
  });
  // Material fixes: the exported hair is metallic with a white emissive (renders as a silver cap), and the
  // eye-occlusion shell is a flat translucent white film that blanks out the eyes.
  scene.traverse((t: any) => {
    if (!t.isMesh || !t.material) return;
    const name = String(t.material.name || '');
    if (/hair/i.test(name)) { t.material.metalness = 0; t.material.emissive?.set(0x000000); }
    if (/eyeocclusion/i.test(name)) t.visible = false;
  });
  scene.updateMatrixWorld(true);
  const sk = new Set<any>();
  scene.traverse((t: any) => { if (t.isSkinnedMesh) sk.add(t.skeleton); });
  for (const k of sk) k.calculateInverses();
}

export function resetPose(root: any) {
  root.traverse((e: any) => {
    if (e.isBone && e.userData.restPose) {
      const r = e.userData.restPose;
      e.position.fromArray(r.position); e.quaternion.fromArray(r.rotation); e.scale.fromArray(r.scale);
      e.matrixAutoUpdate = true;
    }
  });
  root.updateMatrixWorld(true);
  root.traverse((e: any) => { if (e.isSkinnedMesh) { e.skeleton.update(); e.computeBoundingBox(); e.computeBoundingSphere(); } });
}

export interface Loader { load(id: string): Promise<any> } // resolves to a fresh clone of the part's (prepared) scene

export async function buildCharacter(T: any, loader: Loader, plan: Plan) {
  const group = new T.Group();
  const parts = await Promise.all(plan.meshes.map(id => loader.load(id)));
  const atts = await Promise.all(plan.attachments.map(a => loader.load(a.mesh)));
  for (const p of parts) { applyMorphs(p, plan.morphs); group.add(p); }
  for (const p of parts) resetPose(p);
  applyBones(T, parts, plan.bones);
  group.updateMatrixWorld(true);
  // Tails, wings etc. ride on a named bone of the body
  atts.forEach((node, i) => {
    const bone = parts[0]?.getObjectByName(plan.attachments[i].socket);
    if (!bone) { group.add(node); return; }
    const w = new T.Group();
    w.matrix.copy(group.matrixWorld).invert().multiply(bone.matrixWorld);
    w.matrixAutoUpdate = false;
    w.add(node); group.add(w);
  });
  group.updateMatrixWorld(true);
  return group;
}
