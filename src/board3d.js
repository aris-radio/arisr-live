import { AmbientLight, Box3, CanvasTexture, Color, DirectionalLight, DoubleSide, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/** top and bottom are drawings for the faces of the bare board. Without them the model keeps its own. */
export async function show3d(box, url, top, bottom, wanted) {
  const { scene: model } = await new GLTFLoader().loadAsync(url);
  if (!wanted()) return () => {};
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new Scene(); scene.background = new Color('#dfe3da');
  scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.7;
  scene.add(new AmbientLight('#fff', 0.4)); const sun = new DirectionalLight('#fff', 1.6); sun.position.set(-1, 3, 2); scene.add(sun);
  scene.add(model);

  // The largest flat body is the bare board: its faces get the drawing of the real layers
  const boxes = []; model.updateMatrixWorld(true);
  model.traverse((o) => { if (o.isMesh) { const b = new Box3().setFromObject(o), s = b.getSize(new Vector3()); boxes.push([s.x * s.z, b]); } });
  const area = Math.max(...boxes.map(([a]) => a)), pcb = new Box3();
  for (const [a, b] of boxes) if (a > area * 0.98) pcb.union(b);
  const size = pcb.getSize(new Vector3()), mid = pcb.getCenter(new Vector3());
  for (const [canvas, y, dir] of [[top, pcb.max.y, 1], [bottom, pcb.min.y, -1]].filter(([c]) => c)) {
    const map = new CanvasTexture(canvas); map.colorSpace = SRGBColorSpace; map.anisotropy = 8;
    const m = new Mesh(new PlaneGeometry(size.x, size.z), new MeshStandardMaterial({ map, roughness: 0.55, metalness: 0.1, side: DoubleSide, alphaTest: 0.5 }));
    m.rotation.x = -Math.PI / 2; m.position.set(mid.x, y + dir * size.x * 0.0004, mid.z); scene.add(m);
  }

  const camera = new PerspectiveCamera(32, 1, size.x / 100, size.x * 20), controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(mid); controls.enableDamping = true; controls.minDistance = size.x * 0.25; controls.maxDistance = size.x * 4;
  const fit = () => {
    const w = box.clientWidth, h = box.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  fit();
  camera.position.copy(mid).add(new Vector3(-0.22, 0.95, 0.95).multiplyScalar(Math.max(size.x * Math.max(1, 1.6 / camera.aspect), size.z * 1.5)));
  controls.update();
  box.replaceChildren(renderer.domElement);
  const watch = new ResizeObserver(fit); watch.observe(box);
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
  return () => { watch.disconnect(); renderer.setAnimationLoop(null); controls.dispose(); renderer.dispose(); };
}
