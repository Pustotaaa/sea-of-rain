import * as THREE from 'three';
import type { BlockType } from './core.ts';
import { blockMaterial, isAtlasMaterial } from './atlas.ts';
import { isPaletteMaterial, paletteMaterial, tintDetails, useDetailPalette } from './palette.ts';

export const cubeGeo=new THREE.BoxGeometry(1,1,1);export const sphereGeo=new THREE.IcosahedronGeometry(1,2);
export const rockGeo=new THREE.DodecahedronGeometry(1,0);
export const rodGeo=new THREE.CylinderGeometry(1,1,1,6);
const mats=new Map<number,THREE.MeshStandardMaterial>();
const detailMaterial = new THREE.MeshStandardMaterial({ roughness: .9 });
const coloredDetailMaterial = new THREE.MeshStandardMaterial({ roughness: .9 });
useDetailPalette(coloredDetailMaterial);
export function sharedMaterial(material: THREE.Material) {
  return material === detailMaterial || material === coloredDetailMaterial || isAtlasMaterial(material) || isPaletteMaterial(material) || mats.get((material as THREE.MeshStandardMaterial).color?.getHex()) === material;
}
export function mat(color:number){if(!mats.has(color))mats.set(color,new THREE.MeshStandardMaterial({color,roughness:.9,metalness:.05}));return mats.get(color)!;}
export function box(g:THREE.Group,x:number,y:number,z:number,w:number,h:number,d:number,color:number,rot=0){const m=new THREE.Mesh(cubeGeo,mat(color));m.position.set(x,y,z);m.scale.set(w,h,d);m.rotation.y=rot;m.castShadow=true;m.receiveShadow=true;g.add(m);return m;}
export function ball(g:THREE.Group,x:number,y:number,z:number,r:number,color:number){const m=new THREE.Mesh(sphereGeo,mat(color));m.position.set(x,y,z);m.scale.setScalar(r);m.castShadow=true;g.add(m);return m;}
export function rod(g:THREE.Group,a:THREE.Vector3,b:THREE.Vector3,r:number,color:number,sides=6){const geo=sides===6?rodGeo:new THREE.CylinderGeometry(1,1,1,sides);const mesh=new THREE.Mesh(geo,mat(color));mesh.scale.set(r,b.distanceTo(a),r);mesh.position.copy(a).add(b).multiplyScalar(.5);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),b.clone().sub(a).normalize());mesh.castShadow=true;g.add(mesh);return mesh;}
export function line(g:THREE.Group,points:THREE.Vector3[],color:number,opacity=1){const mesh=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color,transparent:opacity<1,opacity}));g.add(mesh);return mesh;}
export function rng(seed:number){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
export type Voxel={x:number;y:number;z:number;sx?:number;sy?:number;sz?:number;color:number;atlasTile?:number};
const dummy=new THREE.Object3D();
export function batch(g:THREE.Group,voxels:Voxel[]){const geometry=cubeGeo.clone();geometry.setAttribute('instanceTile',new THREE.InstancedBufferAttribute(new Float32Array(voxels.map(v=>v.atlasTile??0)),1));const mesh=new THREE.InstancedMesh(geometry,blockMaterial,voxels.length);voxels.forEach((v,i)=>{dummy.position.set(v.x,v.y,v.z);dummy.scale.set(v.sx??1,v.sy??1,v.sz??1);dummy.rotation.set(0,0,0);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);mesh.setColorAt(i,new THREE.Color(v.color));});mesh.castShadow=true;mesh.receiveShadow=true;mesh.computeBoundingSphere();g.add(mesh);return mesh;}

export function packCubes(root: THREE.Group) {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert(), batches = new Map<THREE.BufferGeometry, THREE.Mesh[]>();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh || ![cubeGeo, sphereGeo, rockGeo, rodGeo].includes(object.geometry) || !(object.material instanceof THREE.MeshStandardMaterial) || object.material.emissiveIntensity > 1 || isPaletteMaterial(object.material)) return;
    for (let parent = object.parent; parent && parent !== root; parent = parent.parent) if (parent.userData.dynamic) return;
    const parts = batches.get(object.geometry) ?? [];
    parts.push(object); batches.set(object.geometry, parts);
  });
  for (const [geometry, parts] of batches) {
    const tinted = parts.some(part => part.userData.paletteRole);
    const batchGeometry = tinted ? geometry.clone() : geometry;
    if (tinted) {
      batchGeometry.setAttribute('instancePaletteRole', new THREE.InstancedBufferAttribute(new Float32Array(parts.map(part => part.userData.paletteRole ?? 0)), 1));
      batchGeometry.setAttribute('instancePaletteShade', new THREE.InstancedBufferAttribute(new Float32Array(parts.map(part => part.userData.paletteShade ?? 1)), 1));
    }
    const instanced = new THREE.InstancedMesh(batchGeometry, tinted ? coloredDetailMaterial : detailMaterial, parts.length);
    parts.forEach((part, index) => {
      instanced.setMatrixAt(index, new THREE.Matrix4().multiplyMatrices(inverse, part.matrixWorld));
      instanced.setColorAt(index, (part.material as THREE.MeshStandardMaterial).color);
      part.removeFromParent();
    });
    instanced.castShadow = true; instanced.receiveShadow = true; instanced.computeBoundingSphere(); root.add(instanced);
  }
}

export function palm(g:THREE.Group,x:number,y:number,z:number,r:()=>number,scale=1){const palmG=new THREE.Group();palmG.position.set(x,y,z);palmG.scale.setScalar(scale);palmG.rotation.y=r()*6.28;g.add(palmG);for(let i=0;i<8;i++){const m=box(palmG,i*i*.014,i*.43+.1,0,.34-i*.016,.46,.33-i*.014,i%2?0x927044:0x80603b);m.rotation.z=-i*.025;}const top=new THREE.Vector3(.7,3.6,0);for(let f=0;f<7;f++){const a=f/7*Math.PI*2;for(let j=0;j<5;j++){const t=j/4,dist=t*2.8;const leaf=box(palmG,top.x+Math.cos(a)*dist,top.y+Math.sin(t*Math.PI)*.5-t*t*.8,Math.sin(a)*dist,.75*(1-t*.55),.16,.95*(1-t*.55),[0x55456c,0x614d7d,0x695289][f%3],a);leaf.rotation.z=Math.cos(a)*(t*.4-.1);}}for(let i=0;i<3;i++)ball(palmG,.6+r()*.35,3.4+r()*.25,(r()-.5)*.5,.18,0x6c5936);tintDetails(palmG, material => [0x55456c, 0x614d7d, 0x695289].includes(material.color.getHex()) ? 'grass' : 'wood');}
export function ruin(g:THREE.Group,x:number,y:number,z:number){for(let side=-1;side<=1;side+=2){box(g,x+side*1.4,y+1.1,z,.7,2.2,.8,0x8a8394);box(g,x+side*1.4,y+2.3,z,.95,.24,1,0xa8a3b0);for(let i=0;i<3;i++)box(g,x+side*1.4,y+.4+i*.6,z+.42,.78,.08,.06,0x665e71);}box(g,x,y+2.65,z,3.8,.55,1,0x9f99a7);box(g,x-.6,y+2.98,z,.8,.16,.85,0x6d5d83);box(g,x,y+.12,z,3.5,.24,1.8,0x918b9a);const glow=new THREE.Mesh(new THREE.OctahedronGeometry(.35),paletteMaterial('crystal', .75, .65));glow.position.set(x,y+1.25,z);g.add(glow);}
export function createWeapon(type:BlockType,dir:number){const g=new THREE.Group();g.rotation.y=-dir*Math.PI/2;box(g,0,.08,0,.86,.18,.86,0x5a5363);box(g,0,.2,0,.63,.16,.65,0x8d839c);const head=new THREE.Group();head.name='weapon-head';head.userData.dynamic=true;g.add(head);const metal=0x4e5262;
 if(type==='turret'){box(head,0,.42,0,.55,.4,.62,0x797183);for(const x of[-.16,.16]){box(head,x,.46,-.49,.18,.18,.73,metal);box(head,x,.46,-.86,.22,.22,.08,0x9890a4);box(head,x,.46,-.91,.12,.12,.03,0x1f2334);}box(head,0,.68,.07,.45,.12,.4,0xa69eb2);box(head,0,.76,.08,.15,.08,.15,0xb499da);}
 if(type==='ballista'){box(head,0,.35,0,.22,.24,1.5,0x8e683f);box(head,0,.48,-.5,1.35,.12,.17,0xb29662);for(const side of[-1,1]){box(head,side*.6,.45,-.37,.2,.12,.55,0x9f8250,side*.35);rod(head,new THREE.Vector3(side*.66,.48,-.2),new THREE.Vector3(0,.49,.5),.018,0xd5c69b);}box(head,0,.5,-.45,.055,.055,1.65,0xced2b2);}
 if(type==='tesla'){box(head,0,.4,0,.34,.6,.34,metal);for(let i=0;i<3;i++){const ring=new THREE.Mesh(new THREE.TorusGeometry(.31,.055,5,12),mat(0xb0a6bd));ring.rotation.x=Math.PI/2;ring.position.y=.35+i*.2;head.add(ring);}const orb=new THREE.Mesh(new THREE.IcosahedronGeometry(.22),paletteMaterial('tower', .2, .55));orb.position.y=1;head.add(orb);box(head,0,.64,-.34,.12,.16,.23,0xb29662);}
 if(type==='flame'){box(head,0,.4,0,.6,.45,.6,0x6f6977);box(head,0,.46,-.55,.32,.27,.8,metal);box(head,0,.45,-.96,.36,.31,.08,0xd48d56);for(const x of[-.36,.36])box(head,x,.4,.1,.2,.56,.4,0xb69252);}
 if(type==='catapult'){for(const x of[-.35,.35]){box(head,x,.35,0,.17,.6,.85,0x977347);box(head,x,.25,.5,.22,.5,.18,metal);}const arm=box(head,0,.8,-.06,.17,1.2,.18,0xb08c54);arm.rotation.x=-.65;box(head,0,1.23,.25,.5,.14,.48,0x64573d);ball(head,0,1.38,.25,.2,0x6b6672);}
 tintDetails(g, material => { const color = material.color.getHex(); if ([0x8d839c, 0xa69eb2, 0xb499da, 0xb29662, 0xd48d56, 0xb69252, 0xb08c54].includes(color)) return 'tower'; if ([0x5a5363, 0x797183, 0x4e5262, 0x9890a4, 0x6f6977].includes(color)) return 'metal'; });
 packCubes(head);packCubes(g);g.userData.dynamic=true;return g;}
export function skeleton(kind:string){const g=new THREE.Group(),bone=0xd5d3ae,dark=0x252a3d;const scale=kind==='captain'?1.4:kind==='diver'?1.15:1;
 // Open rib cage: separated ribs surround the spine instead of a solid torso.
 box(g,0,.95,.06,.13,.85,.16,0xa49fab);for(let i=0;i<4;i++)for(const side of[-1,1]){box(g,side*.2,.76+i*.16,0,.32,.065,.13,bone);box(g,side*.34,.76+i*.16,-.1,.08,.06,.23,0xb2a8bf);}
 box(g,0,.56,0,.55,.15,.25,bone);box(g,0,1.43,0,.16,.2,.15,bone);
 const head=box(g,0,1.72,0,.56,.55,.48,bone);head.name='skull';box(g,0,1.45,-.08,.4,.12,.34,0xada5b9);
 for(const side of[-1,1]){box(g,side*.14,1.75,-.249,.16,.15,.022,dark);const eye=new THREE.Mesh(cubeGeo,paletteMaterial('eyes', 1.1, 1.05));eye.position.set(side*.14,1.75,-.264);eye.scale.set(.065,.065,.02);g.add(eye);box(g,side*.17,1.5,-.26,.055,.1,.03,bone);}box(g,0,1.59,-.255,.08,.09,.025,0x564f5f);
 for(const side of[-1,1]){const leg=new THREE.Group();leg.name=side<0?'legL':'legR';leg.userData.dynamic=true;leg.position.set(side*.18,.56,0);rod(leg,new THREE.Vector3(0,0,0),new THREE.Vector3(side*.02,-.27,.03),.065,bone);ball(leg,side*.02,-.28,.03,.08,0xb2a8bf);rod(leg,new THREE.Vector3(side*.02,-.29,.03),new THREE.Vector3(side*.06,-.52,-.03),.055,bone);box(leg,side*.06,-.53,-.1,.16,.1,.29,bone);g.add(leg);
 const arm=new THREE.Group();arm.name=side<0?'armL':'armR';arm.userData.dynamic=true;arm.position.set(side*.4,1.24,0);ball(arm,0,0,0,.1,bone);rod(arm,new THREE.Vector3(0,0,0),new THREE.Vector3(side*.17,-.27,.06),.06,bone);rod(arm,new THREE.Vector3(side*.17,-.27,.06),new THREE.Vector3(side*.13,-.5,-.07),.05,bone);box(arm,side*.13,-.51,-.07,.14,.13,.12,bone);g.add(arm);
 if(side===1){box(arm,.13,-.42,-.15,.07,.4,.07,0x8e744f);const sword=box(arm,.13,-.1,-.15,.13,.7,.035,0xb3abbf);sword.rotation.z=-.1;box(arm,.13,-.36,-.15,.35,.055,.07,0x776a89);}}
 // Salt-stained pirate details.
 box(g,0,1.96,0,.6,.12,.51,0x3f486a);box(g,.34,1.83,.02,.17,.25,.16,0x3f486a);box(g,0,.63,0,.59,.12,.31,0x5f5270);box(g,.06,.63,-.18,.12,.12,.035,0xc4b57e);box(g,-.22,.42,.02,.18,.28,.3,0x464f74);
 if(kind==='captain'){box(g,0,2.1,0,.95,.13,.65,0x272b3c);box(g,0,2.22,0,.54,.28,.48,0x3d334a);box(g,0,2.23,-.25,.15,.14,.03,0xd3cfad);box(g,0,1.08,.17,.8,.8,.13,0x353c58);for(let i=0;i<3;i++)box(g,.26,.85+i*.15,-.14,.055,.055,.04,0xc8b66e);}
 if(kind==='diver'){const ring=new THREE.Mesh(new THREE.TorusGeometry(.37,.07,5,8),mat(0x8a7d9b));ring.position.y=1.7;g.add(ring);box(g,0,1,.27,.5,.7,.2,0x6d637a);}
 tintDetails(g, material => [bone, 0xa49fab, 0xb2a8bf, 0xada5b9, 0xd3cfad].includes(material.color.getHex()) ? 'enemy' : undefined);
 const shadow=new THREE.Mesh(new THREE.CircleGeometry(.5,16),new THREE.MeshBasicMaterial({color:0xa4aed8,transparent:true,opacity:.13,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.03;g.add(shadow);for(const child of g.children)if(child instanceof THREE.Group)packCubes(child);packCubes(g);g.scale.setScalar(scale);return g;}
