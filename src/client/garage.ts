// Dev page: every car model from a few angles (`/garage.html`, `?angle=back|side|front|three`).
import * as THREE from 'three';
import { CAR_MODELS, buildCarGeos } from './cars';
import { readPalette } from './frame';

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
  const colours = [
    '#e8452c',
    '#2c6fd8',
    '#f2c230',
    '#3a9a5b',
    '#8e44c9',
    '#20a7b8',
  ];
  const angle =
    new URLSearchParams(window.location.search).get('angle') ?? 'three';
  const rows = ['back', 'side', 'three'];
  CAR_MODELS.forEach((id, i) => {
    const g = buildCarGeos(id);
    const body = new THREE.MeshLambertMaterial({
      color: colours[i] ?? '#888',
      flatShading: false,
    });
    const roof = new THREE.MeshLambertMaterial({
      color: g.contrastRoof
        ? pal.roofContrast
        : new THREE.Color(colours[i] ?? '#888').multiplyScalar(0.82),
      flatShading: false,
    });
    const parts: [THREE.BufferGeometry | null, THREE.Material][] = [
      [g.body, body],
      [g.roof, roof],
      [g.glass, new THREE.MeshBasicMaterial({ color: pal.glass })],
      [g.tail, new THREE.MeshBasicMaterial({ color: pal.tail })],
      [g.head, new THREE.MeshBasicMaterial({ color: pal.headlight })],
      [g.tyres, new THREE.MeshLambertMaterial({ color: pal.tyre })],
      [
        g.rims,
        new THREE.MeshLambertMaterial({ color: pal.rim, flatShading: true }),
      ],
      [g.trim, new THREE.MeshLambertMaterial({ color: pal.tyre })],
    ];
    rows.forEach((row, r) => {
      if (
        angle !== 'all' &&
        row !== angle &&
        !(angle === 'three' && row === 'three')
      )
        return;
      const car = new THREE.Group();
      for (const [geo, mat] of parts)
        if (geo) car.add(new THREE.Mesh(geo, mat));
      car.rotation.y =
        row === 'back' ? 0 : row === 'side' ? Math.PI / 2 : Math.PI * 0.8;
      if (angle === 'all')
        car.position.set(
          (i - (CAR_MODELS.length - 1) / 2) * 5.2,
          (1 - r) * 3,
          0
        );
      else car.position.set(((i % 3) - 1) * 5.4, i < 3 ? 2.6 : -0.6, 0);
      scene.add(car);
    });
  });
  const camera = new THREE.PerspectiveCamera(
    32,
    window.innerWidth / window.innerHeight,
    0.1,
    200
  );
  camera.position.set(0, angle === 'all' ? 9 : 4.5, angle === 'all' ? 34 : 17);
  camera.lookAt(0, angle === 'all' ? 0.6 : 1.2, 0);
  renderer.render(scene, camera);
}
