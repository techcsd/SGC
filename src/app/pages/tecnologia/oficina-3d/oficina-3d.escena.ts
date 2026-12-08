// EB-F8 — Escena three.js de la Oficina de Agentes. Todo procedural (sin modelos ni texturas externas).
// three y sus addons se cargan con import() perezoso dentro de crearEscena(): NUNCA entran al bundle principal.
// El aspecto (colores, posiciones, luces) vive en oficina-3d.theme.ts; aquí solo la construcción y el bucle.
// Reescritura del mock aprobado (oficina3d-mock.main.js): mismo look y comportamiento, con datos reales.

import { desplazarEtiquetas } from './oficina-3d.etiquetas';
import type * as THREE_NS from 'three';
import { Disposer, liberarArbol } from './oficina-3d.disposer';
import type { DatosTablero, EscritorioVista, EstadoEscritorio } from './oficina-3d.reductor';
import { COLOR_ESTADO, DefEscritorio, ESCRITORIOS, MESA, NivelCalidad, SALA, TEMA, hexCss } from './oficina-3d.theme';

type T = typeof THREE_NS;

export interface TextosEscena {
  tableroTitulo: string;
  reportes: string;
  dev: string;
  prod: string;
  sinEventos: string;
  tuMesa: string;
  mesaN: (n: number) => string;
  estados: Record<EstadoEscritorio, string>;
  nombres: Record<string, string>; // por id de escritorio
  pantalla: Record<EstadoEscritorio, string>;
  pausaTotal: string;
}

export interface DatosEscena {
  escritorios: EscritorioVista[];
  tablero: DatosTablero;
  mesaN: number;
  ticker: string | null;
}

export interface OpcionesEscena {
  host: HTMLElement;
  textos: TextosEscena;
  noche: boolean;
  sombras: boolean;
  particulas: boolean;
  calidad: NivelCalidad;
  /** Calidad automática (baja sola si los fps no alcanzan). */
  auto: boolean;
  menosMovimiento: boolean;
  /** ED F9 — escritorios de la oficina (por ámbito). Por defecto, los 8 de Tecnología. */
  escritorios?: readonly DefEscritorio[];
  onSeleccion: (id: string | null) => void;
  onCalidad: (q: NivelCalidad) => void;
  /** EG10 — fps medios medidos tras 20 s de escena (una sola vez), para la telemetría. */
  onFps?: (fps: number, calidad: NivelCalidad) => void;
  onContextoPerdido: () => void;
}

export interface EscenaHandle {
  actualizar(d: DatosEscena): void;
  textos(t: TextosEscena): void;
  seleccionar(id: string | null): void;
  pulso(id: string): void;
  setNoche(v: boolean): void;
  setSombras(v: boolean): void;
  setParticulas(v: boolean): void;
  setCalidad(q: NivelCalidad): void;
  dispose(): void;
}

interface Persona {
  root: THREE_NS.Group;
  body: THREE_NS.Group;
  head: THREE_NS.Group;
  armL: { sh: THREE_NS.Group; el: THREE_NS.Group };
  armR: { sh: THREE_NS.Group; el: THREE_NS.Group };
  legL: { hip: THREE_NS.Group; kn: THREE_NS.Group };
  legR: { hip: THREE_NS.Group; kn: THREE_NS.Group };
  t: number;
  asiento: THREE_NS.Vector3;
}

interface Nodo {
  id: string;
  vista: EscritorioVista | null;
  p: Persona;
  halo: THREE_NS.Mesh;
  luz: THREE_NS.PointLight;
  div: HTMLDivElement;
  dot: HTMLSpanElement;
  nombre: HTMLElement;
  sub: HTMLSpanElement;
  texPantalla: THREE_NS.CanvasTexture;
  modo: 'sit' | 'toBoard' | 'atBoard' | 'back';
  timer: number;
  pulso: number;
  ultimaEtiqueta: string;
}

const wrapA = (a: number): number => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

export async function crearEscena(op: OpcionesEscena): Promise<EscenaHandle> {
  const ESC: readonly DefEscritorio[] = op.escritorios ?? ESCRITORIOS;
  const [THREE, ctrl, comp, rp, bloomM, outM, envM, rbM, c2dM] = await Promise.all([
    import('three'),
    import('three/addons/controls/OrbitControls.js'),
    import('three/addons/postprocessing/EffectComposer.js'),
    import('three/addons/postprocessing/RenderPass.js'),
    import('three/addons/postprocessing/UnrealBloomPass.js'),
    import('three/addons/postprocessing/OutputPass.js'),
    import('three/addons/environments/RoomEnvironment.js'),
    import('three/addons/geometries/RoundedBoxGeometry.js'),
    import('three/addons/renderers/CSS2DRenderer.js'),
  ]);
  const { OrbitControls } = ctrl;
  const { EffectComposer } = comp;
  const { RenderPass } = rp;
  const { UnrealBloomPass } = bloomM;
  const { OutputPass } = outM;
  const { RoomEnvironment } = envM;
  const { RoundedBoxGeometry } = rbM;
  const { CSS2DRenderer, CSS2DObject } = c2dM;

  const disposer = new Disposer();
  const host = op.host;
  const estado = {
    noche: op.noche,
    calidad: op.calidad,
    textos: op.textos,
    seleccionado: null as string | null,
    hover: null as string | null,
    datos: null as DatosEscena | null,
  };
  const tamano = () => ({ w: Math.max(host.clientWidth, 2), h: Math.max(host.clientHeight, 2) });

  // ---------- renderer ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const q0 = TEMA.calidad[estado.calidad];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, q0.escala));
  renderer.setSize(tamano().w, tamano().h);
  renderer.shadowMap.enabled = op.sombras && q0.sombras;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.domElement.classList.add('of3d__canvas');
  host.appendChild(renderer.domElement);
  disposer.alLiberar(() => {
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  });
  disposer.escuchar(renderer.domElement, 'webglcontextlost', (e) => {
    e.preventDefault();
    op.onContextoPerdido();
  });

  const labelR = new CSS2DRenderer();
  labelR.setSize(tamano().w, tamano().h);
  labelR.domElement.classList.add('of3d__etiquetas');
  host.appendChild(labelR.domElement);
  disposer.alLiberar(() => labelR.domElement.remove());

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const entorno = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = entorno.texture;
  scene.environmentIntensity = TEMA.luces.dia.entorno;
  scene.background = new THREE.Color(TEMA.fondo.dia);
  scene.fog = new THREE.Fog(TEMA.fondo.dia, TEMA.niebla.cerca, TEMA.niebla.lejos);
  disposer.alLiberar(() => {
    entorno.dispose();
    pmrem.dispose();
  });

  const cam = TEMA.camara;
  const camera = new THREE.PerspectiveCamera(cam.fov, tamano().w / tamano().h, 0.1, 120);
  camera.position.set(...cam.pos);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...cam.objetivo);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = cam.minDist;
  controls.maxDistance = cam.maxDist;
  controls.maxPolarAngle = cam.polarMax;
  controls.minPolarAngle = cam.polarMin;
  controls.maxAzimuthAngle = cam.azimut;
  controls.minAzimuthAngle = -cam.azimut;
  controls.screenSpacePanning = false;
  disposer.alLiberar(() => controls.dispose());

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(tamano().w, tamano().h, { samples: 4, type: THREE.HalfFloatType }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(tamano().w, tamano().h), 0.5, 0.55, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  disposer.alLiberar(() => composer.dispose());

  // ---------- utilidades ----------
  const M = (c: number, r = 0.6, m = 0, extra: THREE_NS.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...extra });
  const RB = (w: number, h: number, d: number, rad = 0.04) => new RoundedBoxGeometry(w, h, d, 3, rad);
  const shade = <O extends THREE_NS.Object3D>(o: O, cast = true, recv = true): O => {
    o.traverse((m) => {
      const mesh = m as THREE_NS.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = cast;
        mesh.receiveShadow = recv;
      }
    });
    return o;
  };
  const box = (w: number, h: number, d: number, mat: THREE_NS.Material, x = 0, y = 0, z = 0, rad = 0.03) => {
    const m = new THREE.Mesh(RB(w, h, d, Math.min(rad, w / 2.2, h / 2.2, d / 2.2)), mat);
    m.position.set(x, y, z);
    return m;
  };
  const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: [number, number]) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    draw(g, w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    if (repeat) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(...repeat);
    }
    t.userData = { g };
    return t;
  };
  const ctxDe = (t: THREE_NS.CanvasTexture) => (t.userData as { g: CanvasRenderingContext2D }).g;

  const mu = TEMA.mueble;
  const woodM = M(mu.madera, 0.55);
  const darkM = M(mu.oscuro, 0.5, 0.4);
  const whiteM = M(mu.blanco, 0.5);

  // ---------- sala ----------
  const R = SALA;
  const floorTex = canvasTex(
    1024,
    1024,
    (g, w, h) => {
      const cols = TEMA.piso.tablones;
      g.fillStyle = TEMA.piso.base;
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 16; i++) {
        const off = (i % 2) * 128 + ((i * 53) % 90);
        for (let j = -1; j < 5; j++) {
          const x = j * 256 + off;
          g.fillStyle = cols[(i * 3 + (j + 1) * 7) % cols.length];
          g.fillRect(((x % w) + w) % w, i * 64, 254, 62);
          if (((x % w) + w) % w > w - 254) g.fillRect(((x % w) + w) % w - w, i * 64, 254, 62);
          g.fillStyle = 'rgba(0,0,0,.05)';
          for (let k = 0; k < 12; k++) g.fillRect((((x % w) + w) % w) + ((k * 97 + i * 31) % 240), i * 64 + ((k * 53 + j * 17 + 60) % 60), 30 + ((k * 41) % 80), 1);
        }
      }
    },
    [3, 2],
  );
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(R.w, R.d), M(0xffffff, 0.5, 0, { map: floorTex }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const slab = box(R.w + 0.6, 0.4, R.d + 0.6, M(TEMA.losa, 0.8), 0, -0.21, 0, 0.05);
  slab.receiveShadow = true;
  scene.add(slab);
  const wallMat = M(TEMA.pared, 0.9);
  scene.add(shade(box(R.w, R.h, 0.3, wallMat, 0, R.h / 2, -R.d / 2, 0.02)));
  scene.add(shade(box(0.3, R.h, R.d, wallMat, -R.w / 2, R.h / 2, 0, 0.02)));
  scene.add(box(R.w - 0.2, 1.1, 0.06, M(TEMA.friso, 0.8), 0, 0.55, -R.d / 2 + 0.2, 0.01));
  scene.add(box(R.w - 0.2, 0.14, 0.08, M(TEMA.zocalo, 0.6), 0, 0.07, -R.d / 2 + 0.22, 0.01));

  // ventanas con cielo (pared izquierda)
  const cieloTex = () =>
    canvasTex(256, 256, (g, w, h) => {
      const par = estado.noche ? TEMA.cielo.noche : TEMA.cielo.dia;
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, par[0]);
      gr.addColorStop(1, par[1]);
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      if (estado.noche) {
        for (let i = 0; i < 40; i++) {
          g.fillStyle = `rgba(255,255,255,${0.3 + ((i * 37) % 70) / 100})`;
          g.fillRect((i * 83) % w, (i * 47) % (h * 0.7), 2, 2);
        }
      } else {
        g.fillStyle = 'rgba(255,255,255,.8)';
        [[40, 70, 60], [150, 110, 45], [200, 50, 38]].forEach(([x, y, r]) => {
          g.beginPath();
          g.arc(x, y, r * 0.45, 0, 7);
          g.arc(x + r * 0.4, y + 6, r * 0.35, 0, 7);
          g.arc(x - r * 0.4, y + 8, r * 0.3, 0, 7);
          g.fill();
        });
      }
    });
  const cielos: THREE_NS.Mesh[] = [];
  const fm = M(TEMA.marcoVentana, 0.5);
  TEMA.ventanas.forEach((z) => {
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.8), new THREE.MeshBasicMaterial({ map: cieloTex(), toneMapped: false }));
    sky.rotation.y = Math.PI / 2;
    sky.position.set(-R.w / 2 + 0.17, 2.7, z);
    scene.add(sky);
    cielos.push(sky);
    const fr = new THREE.Group();
    fr.position.set(-R.w / 2 + 0.2, 2.7, z);
    fr.add(box(0.12, 0.12, 3.4, fm, 0, 1.45, 0), box(0.12, 0.12, 3.4, fm, 0, -1.45, 0), box(0.12, 3.0, 0.12, fm, 0, 0, 1.65), box(0.12, 3.0, 0.12, fm, 0, 0, -1.65), box(0.08, 3.0, 0.07, fm, 0, 0, 0), box(0.08, 0.07, 3.3, fm, 0, 0, 0));
    shade(fr, true, false);
    scene.add(fr);
  });
  const rug = new THREE.Mesh(new THREE.CircleGeometry(3.6, 64), M(TEMA.alfombra.base, 1));
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(1.5, 0.012, 0.5);
  rug.scale.set(1.5, 1, 0.55);
  rug.receiveShadow = true;
  scene.add(rug);
  const rug2 = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.38, 64), M(TEMA.alfombra.borde, 0.9));
  rug2.rotation.x = -Math.PI / 2;
  rug2.position.copy(rug.position);
  rug2.position.y = 0.014;
  rug2.scale.copy(rug.scale);
  scene.add(rug2);

  // ---------- pizarra de pared (embudo) ----------
  const PZ = TEMA.pizarra;
  const boardTex = canvasTex(2048, 640, () => undefined);
  const dibujarPizarra = () => {
    const g = ctxDe(boardTex);
    const w = 2048;
    const h = 640;
    const d = estado.datos;
    const tx = estado.textos;
    g.fillStyle = PZ.fondo;
    g.fillRect(0, 0, w, h);
    g.fillStyle = PZ.barra;
    g.fillRect(0, 0, w, 96);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillStyle = PZ.tinta;
    g.font = 'bold 54px system-ui';
    g.fillText(tx.tableroTitulo, 48, 50);
    g.fillStyle = PZ.tenue;
    g.font = '34px system-ui';
    g.textAlign = 'right';
    g.fillText(new Date().toTimeString().slice(0, 5), w - 48, 50);
    g.textAlign = 'left';
    const cards: [string, number, string][] = [
      [tx.reportes, d?.tablero.reportes ?? 0, PZ.colReportes],
      [tx.dev, d?.tablero.dev ?? 0, PZ.colDev],
      [tx.prod, d?.tablero.prod ?? 0, PZ.colProd],
    ];
    cards.forEach((c, i) => {
      const x = 48 + i * 660;
      const y = 130;
      const cw = 600;
      const ch = 330;
      g.fillStyle = PZ.tarjeta;
      g.beginPath();
      g.roundRect(x, y, cw, ch, 28);
      g.fill();
      g.fillStyle = c[2];
      g.beginPath();
      g.roundRect(x, y, 14, ch, 7);
      g.fill();
      g.fillStyle = PZ.tinta2;
      g.font = '40px system-ui';
      g.fillText(c[0], x + 50, y + 62, cw - 80);
      g.fillStyle = c[2];
      g.font = 'bold 190px system-ui';
      g.fillText(String(c[1]), x + 50, y + 210);
      if (i < 2) {
        g.fillStyle = '#3a4f66';
        g.font = 'bold 90px system-ui';
        g.fillText('›', x + cw + 20, y + 170);
      }
    });
    g.fillStyle = PZ.barra;
    g.fillRect(0, 520, w, 120);
    g.fillStyle = PZ.acento;
    g.beginPath();
    g.arc(70, 580, 12, 0, 7);
    g.fill();
    g.fillStyle = PZ.ticker;
    g.font = '42px system-ui';
    g.fillText(d?.ticker ?? tx.sinEventos, 100, 582, w - 160);
    boardTex.needsUpdate = true;
  };
  const screenMat = new THREE.MeshStandardMaterial({ map: boardTex, emissiveMap: boardTex, emissive: 0xffffff, emissiveIntensity: 0.7, roughness: 0.4 });
  const bigBoard = new THREE.Group();
  bigBoard.position.set(0, PZ.y, -R.d / 2 + 0.25);
  bigBoard.add(box(9.3, 3.0, 0.14, M(PZ.marco, 0.4, 0.6), 0, 0, 0, 0.05));
  const bs = new THREE.Mesh(new THREE.PlaneGeometry(PZ.ancho, PZ.alto), screenMat);
  bs.position.z = 0.08;
  bigBoard.add(bs);
  shade(bigBoard, true, false);
  scene.add(bigBoard);

  // ---------- mobiliario ----------
  const plant = (x: number, z: number, s = 1) => {
    const g = new THREE.Group();
    g.add(box(0.5 * s, 0.5 * s, 0.5 * s, whiteM, 0, 0.25 * s, 0, 0.12));
    const lm = M(0x2f7d46, 0.8);
    const lm2 = M(0x3c9a58, 0.8);
    for (let i = 0; i < 9; i++) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.22 * s, 10, 8), i % 2 ? lm : lm2);
      const a = i * 2.4;
      l.scale.set(1, 1.5, 1);
      l.position.set(Math.cos(a) * 0.16 * s, 0.75 * s + (i % 4) * 0.14 * s, Math.sin(a) * 0.16 * s);
      g.add(l);
    }
    g.position.set(x, 0, z);
    shade(g);
    scene.add(g);
  };
  TEMA.plantas.forEach(([x, z, s]) => plant(x, z, s));
  const shelf = new THREE.Group();
  shelf.position.set(-9.4, 0, -6.7);
  shelf.add(box(3.0, 2.6, 0.5, M(0xe9ebef, 0.6), 0, 1.3, 0, 0.03));
  [0.6, 1.25, 1.9].forEach((y, i) => {
    shelf.add(box(2.8, 0.05, 0.46, woodM, 0, y, 0.02));
    for (let b = 0; b < 12; b++) {
      const bh = 0.3 + ((b * 7 + i * 3) % 5) * 0.04;
      shelf.add(box(0.14, bh, 0.3, M(TEMA.libros[(b + i) % 5], 0.7), -1.25 + b * 0.22, y + 0.03 + bh / 2, 0.03, 0.01));
    }
  });
  shade(shelf);
  scene.add(shelf);
  const cafe = new THREE.Group();
  cafe.position.set(-10.2, 0, 3.3);
  cafe.rotation.y = Math.PI / 2;
  cafe.add(box(2.4, 0.95, 0.7, M(0xe9ebef, 0.5), 0, 0.475, 0), box(2.5, 0.06, 0.8, M(0x2b2b2b, 0.3, 0.2), 0, 0.97, 0), box(0.5, 0.55, 0.45, darkM, -0.6, 1.27, 0));
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), new THREE.MeshBasicMaterial({ color: 0x4ade80, toneMapped: false }));
  led.position.set(-0.6, 1.4, 0.24);
  cafe.add(led);
  shade(cafe);
  scene.add(cafe);
  const rack = new THREE.Group();
  rack.position.set(10.3, 0, -3.0);
  rack.rotation.y = -Math.PI / 2;
  rack.add(box(1.0, 2.5, 0.9, M(0x161b22, 0.4, 0.7), 0, 1.25, 0));
  const leds: THREE_NS.Mesh<THREE_NS.BoxGeometry, THREE_NS.MeshBasicMaterial>[] = [];
  const ledGeo = new THREE.BoxGeometry(0.04, 0.025, 0.02);
  for (let i = 0; i < 9; i++) {
    rack.add(box(0.86, 0.14, 0.04, M(0x252d38, 0.4, 0.6), 0, 0.3 + i * 0.25, 0.46, 0.01));
    for (let j = 0; j < 4; j++) {
      const l = new THREE.Mesh(ledGeo, new THREE.MeshBasicMaterial({ color: 0x4ade80, toneMapped: false }));
      l.position.set(-0.3 + j * 0.09, 0.3 + i * 0.25, 0.49);
      rack.add(l);
      leds.push(l);
    }
  }
  shade(rack);
  scene.add(rack);
  const clock = new THREE.Group();
  clock.position.set(-7.6, 3.9, -R.d / 2 + 0.2);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.42, 32), M(0xffffff, 0.4));
  face.position.z = 0.04;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.04, 8, 32), darkM);
  rim.position.z = 0.04;
  clock.add(face, rim);
  const aguja = (l: number, w: number) => {
    const h = box(w, l, 0.015, darkM, 0, l / 2, 0.07, 0.005);
    const p = new THREE.Group();
    p.add(h);
    clock.add(p);
    return p;
  };
  const hH = aguja(0.22, 0.03);
  const mH = aguja(0.32, 0.02);
  scene.add(clock);

  // ---------- personas ----------
  const limb = (len: number, rad: number, mat: THREE_NS.Material) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(rad, len, 4, 10), mat);
    m.position.y = -len / 2 - rad * 0.4;
    return m;
  };
  const hacerPersona = (def: (typeof ESCRITORIOS)[number]): Persona => {
    const root = new THREE.Group();
    const shirt = M(def.color, 0.65);
    const skin = M(def.piel, 0.55);
    const pants = M(0x2b3442, 0.8);
    const hairM = M(def.pelo, 0.85);
    const shoe = M(0x16181c, 0.6);
    const body = new THREE.Group();
    root.add(body);
    const torso = new THREE.Mesh(RB(0.5, 0.62, 0.28, 0.12), shirt);
    torso.position.y = 1.13;
    const hips = new THREE.Mesh(RB(0.46, 0.2, 0.27, 0.08), pants);
    hips.position.y = 0.78;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), skin);
    neck.position.y = 1.47;
    body.add(torso, hips, neck);
    const head = new THREE.Group();
    head.position.y = 1.65;
    body.add(head);
    const hd = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 20), skin);
    hd.scale.set(0.95, 1.08, 1);
    const hr = new THREE.Mesh(new THREE.SphereGeometry(0.18, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM);
    hr.position.set(0, 0.03, -0.015);
    hr.rotation.x = -0.15;
    head.add(hd, hr);
    [-0.06, 0.06].forEach((x) => {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), M(0x111111, 0.3));
      e.position.set(x, 0.02, 0.155);
      head.add(e);
    });
    const brazo = (x: number, y: number) => {
      const sh = new THREE.Group();
      sh.position.set(x, y, 0);
      sh.add(limb(0.26, 0.055, shirt));
      const el = new THREE.Group();
      el.position.y = -0.34;
      sh.add(el);
      el.add(limb(0.24, 0.05, skin));
      body.add(sh);
      return { sh, el };
    };
    const pierna = (x: number) => {
      const hip = new THREE.Group();
      hip.position.set(x, 0.74, 0);
      hip.add(limb(0.32, 0.085, pants));
      const kn = new THREE.Group();
      kn.position.y = -0.44;
      hip.add(kn);
      kn.add(limb(0.34, 0.07, pants), box(0.14, 0.08, 0.26, shoe, 0, -0.5, 0.05, 0.03));
      body.add(hip);
      return { hip, kn };
    };
    const p: Persona = { root, body, head, armL: brazo(-0.31, 1.36), armR: brazo(0.31, 1.36), legL: pierna(-0.12), legR: pierna(0.12), t: Math.random() * 6, asiento: new THREE.Vector3() };
    shade(root);
    return p;
  };
  const sentar = (p: Persona, time: number, modo: EstadoEscritorio) => {
    p.body.position.y = -0.28;
    [p.legL, p.legR].forEach((l) => {
      l.hip.rotation.x = -1.5;
      l.kn.rotation.x = 1.5;
    });
    const teclea = modo === 'trabajando' && !reducido;
    const bob = teclea ? Math.sin(time * 14 + p.t) * 0.06 : modo === 'pausado' || reducido ? 0 : Math.sin(time * 1.2 + p.t) * 0.01;
    p.armL.sh.rotation.x = -0.95;
    p.armR.sh.rotation.x = -0.95;
    p.armL.sh.rotation.z = 0.12;
    p.armR.sh.rotation.z = -0.12;
    p.armL.el.rotation.x = -0.85 + bob;
    p.armR.el.rotation.x = -0.85 - bob;
    p.head.rotation.x = modo === 'trabajando' ? 0.12 + (reducido ? 0 : Math.sin(time * 0.7 + p.t) * 0.03) : modo === 'pausado' ? 0.35 : 0;
    p.head.rotation.y = modo === 'trabajando' ? -0.35 : modo === 'pausado' || reducido ? 0 : Math.sin(time * (modo === 'esperando' ? 0.9 : 0.5) + p.t) * (modo === 'esperando' ? 0.5 : 0.2);
    if (modo === 'bloqueado') {
      // pide ayuda: levanta la mano
      p.armR.sh.rotation.x = -2.5 + (reducido ? 0 : Math.sin(time * 6) * 0.15);
      p.armR.el.rotation.x = -0.3;
    }
  };
  const pararse = (p: Persona, time: number, moviendo: boolean, levanta: boolean) => {
    p.body.position.y = 0;
    const s = moving(moviendo, time);
    p.legL.hip.rotation.x = s;
    p.legR.hip.rotation.x = -s;
    p.legL.kn.rotation.x = Math.max(0, -s) * 0.8;
    p.legR.kn.rotation.x = Math.max(0, s) * 0.8;
    p.armL.sh.rotation.x = -s * 0.7;
    p.armR.sh.rotation.x = s * 0.7;
    p.armL.sh.rotation.z = 0.08;
    p.armR.sh.rotation.z = -0.08;
    p.armL.el.rotation.x = -0.15;
    p.armR.el.rotation.x = -0.15;
    if (levanta) {
      p.armR.sh.rotation.x = -2.5 + Math.sin(time * 6) * 0.15;
      p.armR.el.rotation.x = -0.3;
    }
    p.head.rotation.x = 0;
    p.head.rotation.y = 0;
  };
  const moving = (m: boolean, time: number) => (m ? Math.sin(time * 9) * 0.6 : 0);
  const silla = () => {
    const g = new THREE.Group();
    const m = M(mu.silla, 0.6);
    g.add(box(0.62, 0.1, 0.6, m, 0, 0.48, 0, 0.05), box(0.58, 0.62, 0.1, m, 0, 0.88, -0.28, 0.05));
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.4, 8), darkM);
    pole.position.y = 0.26;
    g.add(pole);
    const rueda = new THREE.SphereGeometry(0.04, 8, 8);
    const rm = M(0x111111);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const arm = box(0.36, 0.04, 0.05, darkM, Math.cos(a) * 0.18, 0.06, Math.sin(a) * 0.18, 0.01);
      arm.rotation.y = -a;
      const w = new THREE.Mesh(rueda, rm);
      w.position.set(Math.cos(a) * 0.36, 0.04, Math.sin(a) * 0.36);
      g.add(arm, w);
    }
    shade(g);
    return g;
  };

  // ---------- escritorios + agentes ----------
  const reducido = op.menosMovimiento;
  const nodos = new Map<string, Nodo>();
  const pickables: THREE_NS.Object3D[] = [];
  const claveDe = new Map<THREE_NS.Object3D, string>();
  const marcar = (g: THREE_NS.Object3D, id: string) =>
    g.traverse((o) => {
      if ((o as THREE_NS.Mesh).isMesh) {
        claveDe.set(o, id);
        pickables.push(o);
      }
    });
  const haloGeo = new THREE.RingGeometry(1.15, 1.3, 48);
  const lampGeo = new THREE.ConeGeometry(0.4, 0.28, 24, 1, true);
  const bulbGeo = new THREE.SphereGeometry(0.07, 12, 12);

  ESC.forEach((def) => {
    const g = new THREE.Group();
    g.position.set(def.x, 0, def.z);
    g.add(box(2.3, 0.07, 1.0, woodM, 0, 0.76, 0, 0.03));
    [[-1.1, -0.4], [1.1, -0.4], [-1.1, 0.4], [1.1, 0.4]].forEach(([x, z]) => g.add(box(0.06, 0.74, 0.06, darkM, x, 0.37, z, 0.01)));
    g.add(box(2.1, 0.3, 0.03, M(0xa07a50, 0.6), 0, 0.6, -0.45, 0.01));
    const mon = new THREE.Group();
    mon.position.set(-0.55, 0.8, 0.05);
    mon.rotation.y = 0.55;
    const monM = M(0x0c0f14, 0.4, 0.5);
    mon.add(box(0.8, 0.5, 0.04, monM, 0, 0.42, 0, 0.015));
    const tex = canvasTex(512, 320, () => undefined);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.44), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.3 }));
    scr.position.set(0, 0.42, 0.025);
    mon.add(scr, box(0.05, 0.2, 0.04, monM, 0, 0.12, -0.02, 0.01), box(0.28, 0.02, 0.18, monM, 0, 0.01, 0, 0.01));
    g.add(mon);
    g.add(box(0.5, 0.02, 0.17, M(0x1b2027, 0.5), 0.25, 0.8, 0.22, 0.01), box(0.08, 0.025, 0.12, M(0x1b2027, 0.5), 0.7, 0.8, 0.24, 0.01));
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.1, 14), M(def.color, 0.4));
    mug.position.set(0.95, 0.84, 0.1);
    g.add(mug);
    const lamp = new THREE.Group();
    lamp.position.set(0.95, 0.8, -0.3);
    const lh = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.12, 14, 1, true), M(0xf1f3f6, 0.4));
    lh.position.set(-0.06, 0.42, 0);
    lh.rotation.z = 0.5;
    lamp.add(box(0.12, 0.02, 0.12, darkM, 0, 0, 0), box(0.02, 0.4, 0.02, darkM, 0, 0.2, 0), lh);
    g.add(lamp);
    shade(g);
    const ch = silla();
    ch.position.set(def.x, 0, def.z - 0.85);
    ch.rotation.y = Math.PI;
    scene.add(ch);
    const p = hacerPersona(def);
    p.root.position.set(def.x, 0, def.z - 0.78);
    p.asiento.copy(p.root.position);
    scene.add(p.root);
    const pend = new THREE.Group();
    pend.position.set(def.x, 3.5, def.z);
    const shadeM = new THREE.Mesh(lampGeo, new THREE.MeshStandardMaterial({ color: 0x2b3442, side: THREE.DoubleSide, roughness: 0.5 }));
    const bulb = new THREE.Mesh(bulbGeo, new THREE.MeshBasicMaterial({ color: 0xfff1c9, toneMapped: false }));
    bulb.position.y = -0.04;
    pend.add(box(0.015, 1.7, 0.015, darkM, 0, 0.85, 0, 0.005), shadeM, bulb);
    scene.add(pend);
    const luz = new THREE.PointLight(TEMA.luces.puntualColor, TEMA.luces.dia.puntual, 7, 2);
    luz.position.set(def.x, 3.2, def.z + 0.2);
    scene.add(luz);
    const halo = new THREE.Mesh(haloGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, toneMapped: false, side: THREE.DoubleSide }));
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(def.x, 0.03, def.z - 0.2);
    halo.scale.set(1.25, 1.05, 1);
    scene.add(halo);

    // etiqueta flotante (solo textContent: el texto de agentes es DATO, nunca HTML)
    const div = document.createElement('div');
    div.className = 'of3d__tag';
    const dot = document.createElement('span');
    dot.className = 'of3d__tag-dot';
    const nombre = document.createElement('b');
    const sub = document.createElement('span');
    sub.className = 'of3d__tag-sub';
    div.append(dot, nombre, sub);
    const tag = new CSS2DObject(div);
    tag.position.set(0, 2.05, 0);
    p.root.add(tag);

    const nodo: Nodo = { id: def.id, vista: null, p, halo, luz, div, dot, nombre, sub, texPantalla: tex, modo: 'sit', timer: 0, pulso: 0, ultimaEtiqueta: '' };
    nodos.set(def.id, nodo);
    marcar(g, def.id);
    marcar(p.root, def.id);
    scene.add(g);
  });

  // «Tu mesa» (zona roja)
  const mesa = new THREE.Group();
  mesa.position.set(MESA.x, 0, MESA.z);
  mesa.rotation.y = MESA.giro;
  mesa.add(box(2.8, 0.09, 1.3, M(MESA.madera, 0.45), 0, 0.77, 0, 0.04));
  [[-1.3, -0.5], [1.3, -0.5], [-1.3, 0.5], [1.3, 0.5]].forEach(([x, z]) => mesa.add(box(0.08, 0.75, 0.08, darkM, x, 0.37, z, 0.01)));
  for (let i = 0; i < 3; i++) {
    const sheet = box(0.5, 0.012 + i * 0.01, 0.7, whiteM, -0.5 + i * 0.5, 0.84 + i * 0.012, 0, 0.004);
    sheet.rotation.y = 0.15 * i - 0.1;
    mesa.add(sheet);
  }
  const balizaMat = new THREE.MeshBasicMaterial({ color: MESA.baliza, toneMapped: false });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.2, 16), balizaMat);
  beacon.position.set(1.0, 0.95, -0.2);
  mesa.add(beacon);
  const mpl = new THREE.PointLight(MESA.luz, 4, 5, 2);
  mpl.position.set(1.0, 1.4, -0.2);
  mesa.add(mpl);
  const mdiv = document.createElement('div');
  mdiv.className = 'of3d__tag of3d__tag--roja';
  const mTit = document.createElement('b');
  const mSub = document.createElement('span');
  mSub.className = 'of3d__tag-sub of3d__tag-sub--vis';
  mdiv.append(mTit, mSub);
  const mtag = new CSS2DObject(mdiv);
  mtag.position.set(0, 1.9, 0);
  mesa.add(mtag);
  shade(mesa);
  marcar(mesa, 'mesa');
  scene.add(mesa);
  marcar(bigBoard, 'pizarra');
  const sillaMesa = silla();
  sillaMesa.position.set(MESA.x + 0.3, 0, MESA.z + 1.3);
  sillaMesa.rotation.y = MESA.giro;
  scene.add(sillaMesa);

  // ---------- luces ----------
  const hemi = new THREE.HemisphereLight(TEMA.luces.hemiCielo, TEMA.luces.hemiSuelo, 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(TEMA.luces.dia.solColor, TEMA.luces.dia.sol);
  sun.position.set(...TEMA.luces.solPos);
  sun.target.position.set(2, 0, 0);
  sun.castShadow = renderer.shadowMap.enabled;
  sun.shadow.mapSize.set(q0.mapa, q0.mapa);
  const sc = sun.shadow.camera;
  sc.left = -16;
  sc.right = 16;
  sc.top = 12;
  sc.bottom = -12;
  sc.near = 1;
  sc.far = 45;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 4;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(TEMA.luces.rellenoColor, TEMA.luces.dia.relleno);
  fill.position.set(8, 8, 14);
  scene.add(fill);

  // ---------- partículas (polvo en el aire; desactivables) ----------
  const nPart = TEMA.particulas.cantidad;
  const posPart = new Float32Array(nPart * 3);
  const velPart = new Float32Array(nPart);
  for (let i = 0; i < nPart; i++) {
    posPart[i * 3] = ((i * 53) % 220) / 10 - 11;
    posPart[i * 3 + 1] = ((i * 37) % 45) / 10 + 0.3;
    posPart[i * 3 + 2] = ((i * 71) % 130) / 10 - 6.5;
    velPart[i] = 0.05 + ((i * 13) % 10) / 100;
  }
  const geoPart = new THREE.BufferGeometry();
  geoPart.setAttribute('position', new THREE.BufferAttribute(posPart, 3));
  const polvo = new THREE.Points(geoPart, new THREE.PointsMaterial({ color: TEMA.particulas.color, size: TEMA.particulas.tamano, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
  polvo.visible = op.particulas && !reducido;
  scene.add(polvo);

  // ---------- día / noche ----------
  const aplicarDia = () => {
    const l = estado.noche ? TEMA.luces.noche : TEMA.luces.dia;
    sun.intensity = l.sol;
    sun.color.set(l.solColor);
    hemi.intensity = l.hemi;
    fill.intensity = l.relleno;
    scene.environmentIntensity = l.entorno;
    renderer.toneMappingExposure = l.exposicion;
    nodos.forEach((n) => (n.luz.intensity = l.puntual));
    cielos.forEach((s) => {
      const mat = s.material as THREE_NS.MeshBasicMaterial;
      mat.map?.dispose();
      mat.map = cieloTex();
      mat.needsUpdate = true;
    });
    const fondo = estado.noche ? TEMA.fondo.noche : TEMA.fondo.dia;
    (scene.background as THREE_NS.Color).set(fondo);
    (scene.fog as THREE_NS.Fog).color.set(fondo);
    bloom.strength = l.bloom;
  };

  // ---------- calidad ----------
  let sombrasOn = op.sombras;
  const aplicarCalidad = (q: NivelCalidad) => {
    estado.calidad = q;
    const c = TEMA.calidad[q];
    const conSombras = sombrasOn && c.sombras;
    renderer.shadowMap.enabled = conSombras;
    sun.castShadow = conSombras;
    sun.shadow.mapSize.set(c.mapa, c.mapa);
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
    bloom.enabled = c.bloom;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, c.escala));
    scene.traverse((o) => {
      const mm = (o as THREE_NS.Mesh).material;
      if (mm) (Array.isArray(mm) ? mm : [mm]).forEach((m) => (m.needsUpdate = true));
    });
    ajustar();
  };

  // ---------- tamaño ----------
  function ajustar() {
    const { w, h } = tamano();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    labelR.setSize(w, h);
  }
  const ro = new ResizeObserver(() => ajustar());
  ro.observe(host);
  disposer.alLiberar(() => ro.disconnect());

  // ---------- interacción (clic o toque) ----------
  const ray = new THREE.Raycaster();
  const mv = new THREE.Vector2();
  let down: [number, number] | null = null;
  const pickAt = (e: PointerEvent): string | null => {
    const r = renderer.domElement.getBoundingClientRect();
    mv.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mv, camera);
    const h = ray.intersectObjects(pickables, false)[0];
    return h ? (claveDe.get(h.object) ?? null) : null;
  };
  disposer.escuchar(renderer.domElement, 'pointerdown', (e) => {
    const pe = e as PointerEvent;
    down = [pe.clientX, pe.clientY];
  });
  disposer.escuchar(renderer.domElement, 'pointerup', (e) => {
    const pe = e as PointerEvent;
    if (down && Math.hypot(pe.clientX - down[0], pe.clientY - down[1]) < 6) {
      const k = pickAt(pe);
      op.onSeleccion(k && k !== 'pizarra' ? k : null);
    }
    down = null;
  });
  disposer.escuchar(renderer.domElement, 'pointermove', (e) => {
    const pe = e as PointerEvent;
    if (pe.buttons) return;
    const k = pickAt(pe);
    estado.hover = k;
    renderer.domElement.style.cursor = k && k !== 'pizarra' ? 'pointer' : 'grab';
  });

  // ---------- cámara que se acerca ----------
  let destino: THREE_NS.Vector3 | null = null;
  let distDestino: number | null = null;
  const distInicial = camera.position.distanceTo(controls.target);
  const seleccionar = (id: string | null) => {
    estado.seleccionado = id;
    if (!id) {
      destino = new THREE.Vector3(...cam.objetivo);
      distDestino = distInicial;
    } else if (id === 'mesa') {
      destino = new THREE.Vector3(MESA.x, 1, MESA.z);
      distDestino = 9;
    } else {
      const d = ESC.find((x) => x.id === id);
      if (d) {
        destino = new THREE.Vector3(d.x, 1.2, d.z);
        distDestino = 9;
      }
    }
  };

  // ---------- actualización de datos ----------
  const nombreDe = (id: string) => estado.textos.nombres[id] ?? id;
  const refrescarEtiqueta = (n: Nodo) => {
    const v = n.vista;
    const est: EstadoEscritorio = v?.estado ?? 'reposo';
    const sub = est === 'pausado' && v?.pausaTotal && !v?.pausado ? estado.textos.pausaTotal : v?.tarea && est !== 'reposo' ? v.tarea : estado.textos.estados[est];
    const clave = `${est}|${sub}|${nombreDe(n.id)}`;
    if (clave === n.ultimaEtiqueta) return;
    n.ultimaEtiqueta = clave;
    n.dot.style.background = hexCss(COLOR_ESTADO[est]);
    n.dot.style.color = hexCss(COLOR_ESTADO[est]);
    n.nombre.textContent = nombreDe(n.id);
    n.sub.textContent = sub;
  };
  const refrescarMesa = () => {
    const n = estado.datos?.mesaN ?? 0;
    mTit.textContent = estado.textos.tuMesa;
    mSub.textContent = estado.textos.mesaN(n);
  };
  const actualizar = (d: DatosEscena) => {
    estado.datos = d;
    d.escritorios.forEach((v) => {
      const n = nodos.get(v.id);
      if (n) {
        n.vista = v;
        refrescarEtiqueta(n);
      }
    });
    refrescarMesa();
    dibujarPizarra();
  };
  const pulso = (id: string) => {
    const n = nodos.get(id);
    if (!n) return;
    n.pulso = 1;
    if (!reducido && n.modo === 'sit' && n.vista?.estado !== 'pausado') {
      n.modo = 'toBoard';
      n.timer = 0;
    }
  };

  // ---------- pantallas de código ----------
  const dibujarPantalla = (n: Nodo, time: number) => {
    const g = ctxDe(n.texPantalla);
    const w = 512;
    const h = 320;
    const def = ESC.find((e) => e.id === n.id);
    const est: EstadoEscritorio = n.vista?.estado ?? 'reposo';
    g.fillStyle = '#0d1117';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#161b22';
    g.fillRect(0, 0, w, 26);
    g.fillStyle = hexCss(def?.color ?? 0xffffff);
    g.fillRect(8, 8, 10, 10);
    g.fillStyle = '#8b949e';
    g.font = '14px monospace';
    g.fillText(n.id + '.ts', 26, 18);
    if (est === 'trabajando') {
      const off = reducido ? 0 : Math.floor(time * 6) % 40;
      for (let i = 0; i < 16; i++) {
        const ln = i + off;
        const len = 4 + ((ln * 37) % 22);
        const ind = (ln * 11) % 3;
        g.fillStyle = ['#7ee787', '#79c0ff', '#d2a8ff', '#ffa657', '#8b949e'][(ln * 5) % 5];
        g.fillRect(14 + ind * 18, 40 + i * 17, len * 9, 8);
        g.fillStyle = '#484f58';
        g.font = '11px monospace';
        g.fillText(String(ln % 99).padStart(2, '0'), 0, 48 + i * 17);
      }
    } else {
      g.fillStyle = '#30363d';
      g.font = '28px system-ui';
      g.textAlign = 'center';
      g.fillText(estado.textos.pantalla[est], w / 2, 170, w - 40);
      g.textAlign = 'left';
    }
    n.texPantalla.needsUpdate = true;
  };

  // ---------- bucle ----------
  const reloj = new THREE.Clock();
  let acc = 0;
  let frames = 0;
  let auto = op.auto;
  let ultimaPantalla = -1;
  let raf = 0;
  const color = new THREE.Color();
  let oculto = document.hidden;
  disposer.escuchar(document, 'visibilitychange', () => {
    oculto = document.hidden;
    if (!oculto) reloj.getDelta();
  });

  // EG10 — etiquetas sin choques: cada pocos cuadros se miden en pantalla y las que se encima bajan.
  let cuentaEtiq = 0;
  // EG10 — medición de fps (una vez, a los 20 s de escena visible)
  let fpsInicio = -1;
  let fpsFrames = 0;
  let fpsEnviado = false;
  const ajustarEtiquetas = () => {
    const divs: [string, HTMLElement][] = [...nodos.values()].map((n) => [n.id, n.div] as [string, HTMLElement]);
    divs.push(['mesa', mdiv]);
    for (const [, d] of divs) d.style.marginTop = '0px';
    const cajas = divs
      .map(([id, d]) => {
        const r = d.getBoundingClientRect();
        return { id, x: r.left, y: r.top, w: r.width, h: r.height };
      })
      .filter((c) => c.w > 0 && c.h > 0);
    const dy = desplazarEtiquetas(cajas);
    for (const [id, d] of divs) {
      const v = dy.get(id) ?? 0;
      if (v) d.style.marginTop = `${v}px`;
    }
  };

  const bucle = () => {
    raf = requestAnimationFrame(bucle);
    if (oculto) return;
    const dt = Math.min(reloj.getDelta(), 0.1);
    const t = reloj.elapsedTime;
    if (!fpsEnviado) {
      if (fpsInicio < 0) fpsInicio = t;
      fpsFrames++;
      if (t - fpsInicio >= 20) {
        fpsEnviado = true;
        op.onFps?.(fpsFrames / (t - fpsInicio), estado.calidad);
      }
    }
    if (auto) {
      acc += dt;
      frames++;
      if (frames === 90) {
        const avg = acc / frames;
        if (avg > 0.045 && estado.calidad === 'alta') {
          aplicarCalidad('media');
          op.onCalidad('media');
        } else if (avg > 0.06 && estado.calidad === 'media') {
          aplicarCalidad('baja');
          op.onCalidad('baja');
        }
        if (avg <= 0.045) auto = false;
        acc = 0;
        frames = 0;
      }
    }
    nodos.forEach((n) => {
      const est: EstadoEscritorio = n.vista?.estado ?? 'reposo';
      const p = n.p;
      if (n.modo === 'sit') {
        p.root.position.copy(p.asiento);
        p.root.rotation.y = 0;
        sentar(p, t, est);
      } else if (n.modo === 'toBoard' || n.modo === 'back') {
        const idx = ESC.findIndex((e) => e.id === n.id) % TEMA.puestoPizarra.length;
        const [px, pz] = TEMA.puestoPizarra[idx];
        const meta = n.modo === 'toBoard' ? new THREE.Vector3(px, 0, pz) : p.asiento.clone();
        const dv = meta.clone().sub(p.root.position);
        dv.y = 0;
        const dist = dv.length();
        if (dist < 0.08) {
          if (n.modo === 'toBoard') {
            n.modo = 'atBoard';
            n.timer = 0;
          } else n.modo = 'sit';
        } else {
          dv.normalize();
          p.root.position.addScaledVector(dv, dt * 2.1);
          p.root.position.y = 0;
          p.root.rotation.y += wrapA(Math.atan2(dv.x, dv.z) - p.root.rotation.y) * Math.min(1, dt * 8);
          pararse(p, t, true, false);
        }
      } else {
        n.timer += dt;
        p.root.rotation.y = Math.PI;
        pararse(p, t, false, true);
        if (n.timer > 2.4) n.modo = 'back';
      }
      if (n.pulso > 0) n.pulso = Math.max(0, n.pulso - dt * 0.8);
      const mat = n.halo.material as THREE_NS.MeshBasicMaterial;
      color.setHex(COLOR_ESTADO[est]);
      mat.color.copy(color);
      mat.opacity = 0.55 + (est === 'trabajando' && !reducido ? Math.sin(t * 4) * 0.25 : 0) + n.pulso * 0.4;
      const k = 1 + n.pulso * 0.15;
      n.halo.scale.set(1.25 * k, 0.84 * k, 1);
      n.div.classList.toggle('of3d__tag--hot', estado.hover === n.id || estado.seleccionado === n.id);
    });
    const intervalo = reducido ? 1 : 0.16;
    if (t - ultimaPantalla > intervalo) {
      ultimaPantalla = t;
      nodos.forEach((n) => dibujarPantalla(n, t));
    }
    leds.forEach((l, i) => l.material.color.setHex(Math.sin(t * 3 + i * 1.7) > 0.4 ? 0x4ade80 : i % 7 === 0 ? 0xfbbf24 : 0x1a4d2e));
    const hayMesa = (estado.datos?.mesaN ?? 0) > 0;
    balizaMat.color.setHex(hayMesa && Math.sin(t * 3) > 0 ? MESA.baliza : MESA.balizaApagada);
    mpl.intensity = hayMesa ? 2.5 + Math.sin(t * 3) * 1.5 : 0.4;
    mdiv.classList.toggle('of3d__tag--hot', estado.hover === 'mesa' || estado.seleccionado === 'mesa');
    if (polvo.visible) {
      for (let i = 0; i < nPart; i++) {
        posPart[i * 3 + 1] += velPart[i] * dt;
        if (posPart[i * 3 + 1] > 5) posPart[i * 3 + 1] = 0.3;
        posPart[i * 3] += Math.sin(t * 0.5 + i) * dt * 0.05;
      }
      geoPart.attributes['position'].needsUpdate = true;
    }
    const d = new Date();
    hH.rotation.z = (-((d.getHours() % 12) + d.getMinutes() / 60) / 12) * Math.PI * 2;
    mH.rotation.z = (-d.getMinutes() / 60) * Math.PI * 2;
    if (destino) {
      controls.target.lerp(destino, Math.min(1, dt * 3));
      if (distDestino !== null) {
        const off = camera.position.clone().sub(controls.target);
        const nl = off.length() + (distDestino - off.length()) * Math.min(1, dt * 3);
        camera.position.copy(controls.target).add(off.setLength(nl));
      }
      if (controls.target.distanceTo(destino) < 0.02) {
        destino = null;
        distDestino = null;
      }
    }
    controls.update();
    if (bloom.enabled) composer.render();
    else renderer.render(scene, camera);
    labelR.render(scene, camera);
    if (++cuentaEtiq % 8 === 0) ajustarEtiquetas();
  };

  // arranque
  aplicarDia();
  aplicarCalidad(estado.calidad);
  dibujarPizarra();
  refrescarMesa();
  nodos.forEach((n) => refrescarEtiqueta(n));
  raf = requestAnimationFrame(bucle);
  disposer.alLiberar(() => cancelAnimationFrame(raf));

  // la liberación de recursos de la escena va al final del orden inverso: primero se detiene el bucle
  disposer.alLiberar(() => {
    nodos.forEach((n) => n.div.remove());
    mdiv.remove();
    liberarArbol(scene as unknown as Parameters<typeof liberarArbol>[0]);
    scene.clear();
  });

  return {
    actualizar,
    textos: (tx) => {
      estado.textos = tx;
      nodos.forEach((n) => {
        n.ultimaEtiqueta = '';
        refrescarEtiqueta(n);
      });
      refrescarMesa();
      dibujarPizarra();
    },
    seleccionar,
    pulso,
    setNoche: (v) => {
      estado.noche = v;
      aplicarDia();
    },
    setSombras: (v) => {
      sombrasOn = v;
      aplicarCalidad(estado.calidad);
    },
    setParticulas: (v) => {
      polvo.visible = v && !reducido;
    },
    setCalidad: (q) => {
      auto = false;
      aplicarCalidad(q);
    },
    dispose: () => disposer.dispose(),
  };
}
