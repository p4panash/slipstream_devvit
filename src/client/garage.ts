// Dev page: every car model from a few angles (`/garage.html`, `?angle=back|side|front|three|top|all`).
// `?decal=twin` (any decal id) paints that decal on every car, in `?dc=` (a decal colour id, white
// by default), to check it fits each model.
import * as THREE from 'three';
import type { CarGeos, CarModelId } from './cars';
import { CAR_MODELS, loadCar } from './cars';
import { readPalette } from './frame';
import { loadProps } from './packs';
import { setDecal, withDecals } from './decals';
import { DECALS, DECAL_COLOURS } from '../shared/looks';

const colours = [
  '#e8452c',
  '#2c6fd8',
  '#f2c230',
  '#3a9a5b',
  '#8e44c9',
  '#20a7b8',
  '#d6b23a',
  '#b4508f',
  '#6b7a8f',
  '#5d8f3a',
];

const canvas = document.getElementById('c');
if (canvas instanceof HTMLCanvasElement) {
  const pal = readPalette(document.documentElement);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(pal.snowA);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-4, 8, 6);
  scene.add(sun);
  const q = new URLSearchParams(window.location.search);
  const angle = q.get('angle') ?? 'three';
  // `?paint=0` shows the pack's own colours, to check which swatches are the paint.
  const recolour = q.get('paint') !== '0';
  const turns: Record<string, number> = {
    back: 0,
    side: Math.PI / 2,
    front: Math.PI,
    three: Math.PI * 0.8,
    top: Math.PI * 0.85,
  };
  /** Tipped toward the camera, to see the top (as the race camera does, from behind and above). */
  const tilts: Record<string, number> = { top: 0.75 };
  const rows = angle === 'all' ? ['back', 'side', 'three', 'top'] : [angle];
  const decal = DECALS.find((d) => d.id === q.get('decal'))?.id ?? 'none';
  const decalHex =
    DECAL_COLOURS.find((c) => c.id === (q.get('dc') ?? 'white'))?.hex ?? '#fff';
  const cols = angle === 'all' ? CAR_MODELS.length : 5;

  const add = (id: CarModelId, i: number, geos: CarGeos): void => {
    const paint = new THREE.MeshPhongMaterial({
      color: recolour ? (colours[i] ?? '#888') : '#ffffff',
      specular: 0x3a3a3a,
      shininess: 48,
    });
    setDecal(withDecals(paint), geos, decal, new THREE.Color(decalHex));
    const detail = new THREE.MeshLambertMaterial({ vertexColors: true });
    const parts: [THREE.BufferGeometry, THREE.Material][] = [
      [
        geos.paint,
        recolour ? paint : new THREE.MeshLambertMaterial({ color: '#ff00ff' }),
      ],
      [geos.detail, detail],
      [geos.glass, new THREE.MeshBasicMaterial({ color: pal.glass })],
      [geos.tail, new THREE.MeshBasicMaterial({ color: pal.brake })],
      [geos.head, new THREE.MeshBasicMaterial({ color: pal.headlight })],
    ];
    rows.forEach((row, r) => {
      const car = new THREE.Group();
      for (const [geo, mat] of parts) car.add(new THREE.Mesh(geo, mat));
      for (const { geometry, pivot } of geos.wheels) {
        const wheel = new THREE.Mesh(geometry, detail);
        wheel.position.copy(pivot);
        car.add(wheel);
      }
      car.rotation.set(tilts[row] ?? 0, turns[row] ?? 0, 0, 'XYZ');
      if (angle === 'all')
        car.position.set((i - (cols - 1) / 2) * 5.2, (1.5 - r) * 3, 0);
      else
        car.position.set(
          ((i % cols) - (cols - 1) / 2) * 5.4,
          i < cols ? 2.2 : -1.2,
          0
        );
      car.name = id;
      scene.add(car);
    });
  };

  const camera = new THREE.PerspectiveCamera(
    32,
    window.innerWidth / window.innerHeight,
    0.1,
    300
  );
  camera.position.set(0, angle === 'all' ? 12 : 6, angle === 'all' ? 62 : 30);
  camera.lookAt(0, angle === 'all' ? 0.6 : 0.8, 0);
  // `?props=1`: the roadside props from the packs instead, in a row, +x (toward the road) right.
  if (q.get('props') === '1') {
    camera.position.set(0, 9, 34);
    camera.lookAt(0, 3, 0);
    void loadProps().then((geos) => {
      const mat = new THREE.MeshLambertMaterial({
        vertexColors: true,
        flatShading: true,
      });
      Object.values(geos).forEach((g, i, all) => {
        const m = new THREE.Mesh(g, mat);
        m.position.x = (i - (all.length - 1) / 2) * 7;
        scene.add(m);
      });
      const axis = new THREE.ArrowHelper(
        new THREE.Vector3(1, 0, 0),
        new THREE.Vector3(-20, 0.1, 6),
        4,
        0xff0000
      );
      scene.add(axis);
      renderer.render(scene, camera);
    });
  } else
    void Promise.all(CAR_MODELS.map((id) => loadCar(id))).then((all) => {
      all.forEach((geos, i) => {
        const id = CAR_MODELS[i];
        if (geos && id) add(id, i, geos);
      });
      renderer.render(scene, camera);
      document.body.dataset.ready = '1';
    });
}
