import * as THREE from 'three';
import { box, packCubes, rod } from './models.ts';

export function skiff(captain: boolean) {
  const hull = new THREE.Group();
  hull.name = 'skiff';
  const wood = captain ? 0x615065 : 0x634632, trim = captain ? 0xa39871 : 0x967353;
  box(hull, 0, .13, .04, 1.55, .36, 2.35, wood);
  box(hull, 0, .34, 0, 1.38, .09, 2.22, trim);
  for (const side of [-1, 1]) {
    box(hull, side * .74, .39, .03, .16, .38, 2.26, wood);
    box(hull, side * .77, .59, .03, .18, .1, 2.36, trim);
    const bow = box(hull, side * .42, .4, -1.34, .16, .34, .86, wood);
    bow.rotation.y = side * .72;
    const rail = box(hull, side * .42, .61, -1.34, .18, .1, .87, trim);
    rail.rotation.y = side * .72;
  }
  box(hull, 0, .28, -1.38, .76, .28, .68, wood);
  box(hull, 0, .46, 1.13, 1.48, .32, .16, wood);
  box(hull, 0, .44, .56, 1.4, .1, .31, trim);
  packCubes(hull);

  const oars = [-1, 1].map(side => {
    const oar = new THREE.Group();
    oar.position.set(side * .79, .5, .24);
    const tip = new THREE.Vector3(side * .81, -.39, .08);
    rod(oar, new THREE.Vector3(side * -.34, .19, 0), tip, .045, 0xab865e);
    const blade = box(oar, tip.x, tip.y, tip.z, .42, .09, .25, trim);
    blade.rotation.z = -side * .44;
    packCubes(oar);
    hull.add(oar);
    return oar;
  });
  return { hull, oars };
}
