import * as THREE from 'three';

export const PAINT_PRESETS = [
  { id: 'crimson', name: '法拉利绯红', hex: 0xa8101c },
  { id: 'bayside', name: '湾岸湛蓝', hex: 0x1044a8 },
  { id: 'pearl', name: '珍珠凝白', hex: 0xd8dde6 },
  { id: 'gunmetal', name: '钛金枪灰', hex: 0x353b45 },
  { id: 'gold', name: '日落鎏金', hex: 0xc28618 },
  { id: 'emerald', name: '英伦墨绿', hex: 0x0e4f3c },
];

export function createCarPaintMaterial(preset = PAINT_PRESETS[0]) {
  return new THREE.MeshPhysicalMaterial({
    name: 'CarPaint',
    color: new THREE.Color(preset.hex),
    metalness: 0.78,
    roughness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.5,
    envMapIntensity: 1.15,
  });
}
