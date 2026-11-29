import * as THREE from 'three';
import { box, rod, line, ball, mat, packCubes } from './models.ts';
import { SPECS, type BlockType } from './core.ts';
import { paletteGlow, paletteMaterial, tintDetails } from './palette.ts';
import { TORCH_LIGHT_ANCHOR } from './local-lighting.ts';

function torchFlame(parent: THREE.Group, x: number, y: number, z: number) {
  const flame = new THREE.Group(); flame.name = TORCH_LIGHT_ANCHOR; flame.position.set(x, y, z); parent.add(flame);
  for (let i = 0; i < 3; i++) {
    const spark = new THREE.Mesh(new THREE.OctahedronGeometry(.16), paletteMaterial('lantern', 1.9, 1.7));
    spark.position.set((i - 1) * .096, i === 1 ? .04 : -.075, 0);
    spark.scale.set(.72, i === 1 ? 1.9 : 1.25, .78); spark.rotation.z = (i - 1) * -.27;
    flame.add(spark);
  }
  flame.add(paletteGlow('lantern', 1.8));
}

export function equipment(type: BlockType) {
  const g = new THREE.Group();
  if (type === 'helm') {
    box(g, 0, .4, 0, .25, .8, .3, 0x8a673c); box(g, 0, .05, 0, .8, .12, .8, 0x665c3b);
    const wheel = new THREE.Group(); wheel.name = 'wheel'; wheel.position.set(0, .94, .15); wheel.rotation.x = -.12;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(.4, .055, 5, 16), mat(0xc4a66c)); wheel.add(ring);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; rod(wheel, new THREE.Vector3(), new THREE.Vector3(Math.cos(a) * .53, Math.sin(a) * .53, 0), .025, 0xae8a52); }
    ball(wheel, 0, 0, 0, .11, 0xbca46b); g.add(wheel);
    box(g, -.33, .28, .26, .17, .13, .2, 0xc3b98a);
  } else if (type === 'workbench') {
    for (const x of [-.33, .33]) for (const z of [-.32, .32]) box(g, x, .32, z, .11, .64, .11, 0x765834);
    box(g, 0, .67, 0, 1, .17, .92, 0xb39561); box(g, 0, .19, 0, .8, .08, .75, 0x8a6b42);
    box(g, -.24, .79, -.16, .32, .07, .34, 0x7e748d); box(g, .15, .8, .16, .4, .06, .08, 0x4f5363, .5);
    box(g, .3, .83, -.1, .12, .14, .28, 0x918d97); box(g, .3, .91, -.14, .32, .08, .1, 0xa8a3af);
    for (let i = 0; i < 3; i++) box(g, -.2 + i * .17, .29, .15, .12, .16, .5, 0xa5824b);
  } else if (type === 'cargo') {
    box(g, 0, .37, 0, .86, .74, .86, 0x937046);
    for (const x of [-.31, .31]) { box(g, x, .37, -.44, .1, .76, .035, 0x585063); box(g, x, .77, 0, .1, .035, .87, 0x585063); }
    for (let i = 0; i < 4; i++) box(g, 0, .12 + i * .18, -.445, .8, .018, .02, 0x604c31);
    box(g, 0, .48, -.47, .14, .18, .055, 0xc5b47c); box(g, 0, .8, 0, .87, .08, .87, 0xac8a54);
  } else if (type === 'sail') {
    const top = new THREE.Vector3(0, 3.25, 0);
    rod(g, new THREE.Vector3(), top, .065, 0x80613b);
    rod(g, new THREE.Vector3(-1.52, 2.9, 0), new THREE.Vector3(1.52, 2.9, 0), .055, 0xa28452);
    const geo = new THREE.PlaneGeometry(2.85, 2.0, 12, 10), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) / 2.85 + .5) * Math.PI) * Math.sin((p.getY(i) / 2 + .5) * Math.PI) * .32);
    geo.computeVertexNormals();
    const sail = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xd6c8b5, roughness: 1, side: THREE.DoubleSide, transparent: true }));
    sail.name = 'sail-cloth'; sail.position.set(0, 1.88, .02); sail.castShadow = true; g.add(sail);
    sail.raycast = () => {};
    for (const x of [-1.3, 1.3]) rod(g, top, new THREE.Vector3(x, .16, 0), .013, 0xc2bc91);
    box(g, .32, 3.09, 0, .64, .24, .03, 0x5b6087);
  } else if (type === 'stairs') {
    const plank = box(g, 0, .48, 0, .94, .075, 1.38, 0x9d7451);
    plank.rotation.x = Math.PI / 4;
    for (let i = 0; i < 5; i++) {
      const z = .39 - i * .19;
      box(g, 0, .55 - z, z, .91, .06, .075, 0xc19161);
    }
  } else if (type === 'propeller') {
    box(g, 0, .28, 0, .66, .56, .7, 0x565c71); box(g, 0, .58, 0, .5, .1, .5, 0xa59eb0);
    rod(g, new THREE.Vector3(0, .2, .3), new THREE.Vector3(0, -.7, .6), .09, 0x898194);
    const rotor = new THREE.Group(); rotor.name = 'rotor'; rotor.position.set(0, -.65, .68); rotor.userData.dynamic = true;
    for (let i = 0; i < 3; i++) { const blade = box(rotor, 0, .22, 0, .2, .55, .06, 0xb5b68b); blade.rotation.z = i * Math.PI * 2 / 3; blade.position.set(Math.sin(-blade.rotation.z) * .2, Math.cos(blade.rotation.z) * .2, 0); } ball(rotor, 0, 0, 0, .13, 0xc8c7a0); g.add(rotor);
  } else if (type === 'furnace') {
    box(g, 0, .35, 0, .88, .7, .84, 0x7a7385); box(g, 0, .77, .13, .5, .15, .55, 0x655d6f); box(g, 0, 1, .23, .25, .38, .28, 0x6e6778);
    box(g, 0, .36, -.43, .46, .37, .025, 0x36313e);
    const fire = new THREE.Mesh(new THREE.PlaneGeometry(.3, .23), new THREE.MeshStandardMaterial({ color: 0xf2b36b, emissive: 0xdd762c, emissiveIntensity: 1.6 })); fire.position.set(0, .32, -.45); g.add(fire);
    for (const x of [-.15, 0, .15]) box(g, x, .35, -.47, .035, .35, .04, 0x585161);
  } else if (type === 'torch') {
    box(g, 0, .075, 0, .55, .15, .55, 0x5b536c);
    box(g, 0, .57, 0, .12, 1.04, .12, 0x805331);
    box(g, 0, 1.06, 0, .28, .14, .28, 0xa56a42);
    for (const x of [-.15, .15]) for (const z of [-.15, .15]) box(g, x, 1.2, z, .045, .26, .045, 0x746783);
    torchFlame(g, 0, 1.46, 0);
  } else if (type === 'float') {
    box(g, 0, .35, 0, .92, .7, .92, 0xbba773);
    for (const z of [-.3, .3]) box(g, 0, .35, z, .95, .73, .09, 0x60586b);
  } else {
    box(g, 0, .32, 0, .8, .64, .8, SPECS[type].color); box(g, 0, .7, 0, .88, .13, .88, 0x6d6578);
    if (type === 'amplifier') for (let i = 0; i < 3; i++) box(g, 0, .22 + i * .17, -.41, .52, .07, .035, 0xd0c1e4);
    if (type === 'repair') { box(g, 0, .8, 0, .48, .08, .15, 0xd4c8e5); box(g, 0, .8, 0, .15, .08, .48, 0xd4c8e5); }
  }
  tintDetails(g, material => {
    const color = material.color.getHex();
    if (type === 'repair' && color === 0xd4c8e5) return 'healing';
    if ([0x8a673c, 0x765834, 0xb39561, 0x8a6b42, 0xa5824b, 0x937046, 0x604c31, 0xac8a54, 0x80613b, 0xa28452].includes(color)) return 'wood';
    if ([0x585063, 0x918d97, 0xa8a3af, 0x565c71, 0xa59eb0, 0x898194, 0x585161].includes(color)) return 'metal';
  });
  packCubes(g); return g;
}

export function hullDetails(deep = false) {
  const g = new THREE.Group();
  if (deep) {
    for (const side of [-1, 1]) {
      const x = -.5 + side * 3.91;
      box(g, x, .42, 0, .09, .14, 7.9, 0xae7950);
      box(g, x, 1.48, -2.8, .11, .48, 2.2, 0x76533d);
      box(g, x, 2.2, -2.85, .13, .14, 2.2, 0xa37c53);
      box(g, x, 2.03, -3.8, .13, .4, .13, 0x73513c);
      box(g, x, 2.03, -1.92, .13, .4, .13, 0x73513c);
    }
    box(g, -1.8, 2.12, 5.42, 1.35, .22, .11, 0x916545);
    box(g, .8, 2.12, 5.42, 1.35, .22, .11, 0x916545);
    box(g, -.5, .66, -4.62, 2.6, .45, .3, 0x8a5c3e);
    box(g, -.5, .73, -4.86, 1.35, .38, .26, 0xa77b55);
    box(g, -.5, .79, -5.1, .58, .33, .25, 0xc19567);
    packCubes(g);
    return g;
  }
  box(g, 0, -.45, 0, 3.3, .5, 7.8, 0x433b4e); box(g, 0, -.8, 0, .8, .25, 6.7, 0x3e3747);
  for (const side of [-1, 1]) {
    for (let z = -3; z <= 4; z++) { box(g, side * 2.48, .35, z, .11, .6, .9, 0x745a38); if (z % 2 === 0) { box(g, side * 2.48, 1.05, z, .1, .85, .1, 0x827047); box(g, side * 2.48, 1.45, z + .2, .14, .14, 1.75, 0xad9765); } }
    box(g, side * 2.51, .32, .1, .025, .055, 8.8, 0xe1cf91); box(g, side * 2.51, -.02, .1, .025, .11, 8.8, 0x373e5a);
  }
  for (let z = -3.5; z < 4.5; z += .33) box(g, 0, 1.005, z, 4.85, .014, .016, 0x675336);
  box(g, 0, .28, -4.7, 2.5, .65, .4, 0x95774c); box(g, 0, .32, -5.1, 1.2, .54, .4, 0xa38855); box(g, 0, .35, -5.4, .45, .45, .3, 0xac925d);
  box(g, 0, 1.15, 4.48, 4.9, .5, .17, 0x95794b); box(g, 0, 1.45, 4.5, 4.95, .16, .3, 0xb39a68);
  rod(g, new THREE.Vector3(-2.6, 1.1, 3.2), new THREE.Vector3(-2.6, -.5, 3.2), .04, 0x877d94); box(g, -2.6, -.45, 3.2, .65, .09, .1, 0x7b7287);
  tintDetails(g, material => {
    const color = material.color.getHex();
    if ([0x877d94, 0x7b7287].includes(color)) return 'metal';
    if (color !== 0xe1cf91 && color !== 0x373e5a) return 'wood';
  });
  packCubes(g); return g;
}
