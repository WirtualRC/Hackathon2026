import { Environment, Lightformer, Stats } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, N8AO } from '@react-three/postprocessing';
import { type ComponentRef, useRef } from 'react';
import * as THREE from 'three';
import { AnchorUpdater } from './anchors';
import { clamp01, lerp } from './random';
import { Buildings } from './site/Buildings';
import { Ground } from './site/Ground';
import { applyDispatch, groundColor } from './site/materials';
import { Pins } from './site/Pins';
import { PlanLines } from './site/PlanLines';
import { Rail } from './site/Rail';
import { StoryFx } from './site/StoryFx';
import { Trees } from './site/Trees';
import { Vehicles } from './site/Vehicles';
import { Yard } from './site/Yard';
import { clock, fx, intro, pointer, sceneFlags, story } from './state';
import { introPose, poseAt, storyFx } from './storyTimeline';

/** Advances the model clock once vehicles are released; frozen for reduced motion. */
function SimClock() {
  useFrame((_, delta) => {
    if (intro.life > 0 && !sceneFlags.reduced) clock.t += Math.min(delta, 0.1);
  });
  return null;
}

const bg = new THREE.Color();

/** Maps scroll progress to story effects and blends day ↔ dispatch palette, lights and bloom. */
type BloomRef = ComponentRef<typeof Bloom>;

/** The bloom pass, kept outside React so the director can fade it per frame. */
const bloom: { current: BloomRef | null } = { current: null };

function Director() {
  const hemi = useRef<THREE.HemisphereLight>(null);
  const sun = useRef<THREE.DirectionalLight>(null);

  useFrame(({ scene }) => {
    const s = storyFx(story.p);
    fx.dispatch = s.dispatch;
    fx.routes = s.routes;
    fx.officeSplit = s.officeSplit;
    fx.alert = s.alert;
    fx.rewind = s.rewind;
    fx.tracks = s.tracks;
    fx.bars = s.bars;
    fx.lpr = s.lpr;

    const k = fx.dispatch;
    applyDispatch(k);
    bg.lerpColors(groundColor.day, groundColor.night, k);
    if (scene.background instanceof THREE.Color) scene.background.copy(bg);
    if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(bg);
    scene.environmentIntensity = lerp(0.3, 0.1, k);
    if (hemi.current) hemi.current.intensity = lerp(0.95, 0.35, k);
    if (sun.current) sun.current.intensity = lerp(1.95, 0.45, k);
    if (bloom.current) bloom.current.intensity = lerp(0, 1.4, k);
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={['#ffffff', '#c3ccd6', 0.95]} />
      <directionalLight
        ref={sun}
        position={[-170, 300, 210]}
        intensity={1.95}
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.5}
        shadow-camera-left={-290}
        shadow-camera-right={290}
        shadow-camera-top={240}
        shadow-camera-bottom={-240}
        shadow-camera-near={50}
        shadow-camera-far={900}
      />
    </>
  );
}

const target = new THREE.Vector3();
const smoothPointer = { x: 0, y: 0 };

function CameraRig() {
  useFrame(({ camera, size, clock: frameClock }, delta) => {
    const base = story.p > 0.0005 ? poseAt(story.p) : introPose(intro.camera);
    target.set(base.tx, base.ty, base.tz);

    const aspect = size.width / size.height;
    const fit = aspect < 1.3 ? Math.min(2.3, 1.3 / aspect) : 1;
    const r = base.r * fit;
    const shift = aspect < 1.1 ? 0 : base.shift * (size.width >= 960 ? 1 : 0.5);

    const calm = sceneFlags.reduced ? 0 : 1;
    const idle = sceneFlags.introDone
      ? Math.sin(frameClock.elapsedTime * 0.07) * 0.07 * (1 - fx.dispatch) * calm
      : 0;
    const ease = Math.min(1, delta * 2.2);
    smoothPointer.x += (pointer.x - smoothPointer.x) * ease;
    smoothPointer.y += (pointer.y - smoothPointer.y) * ease;
    const az = base.az + idle + smoothPointer.x * 0.06 * calm * clamp01(intro.camera);
    const polar = Math.max(
      0.0001,
      base.polar + smoothPointer.y * 0.035 * calm * clamp01(intro.camera),
    );

    const rx = Math.cos(az);
    const rz = -Math.sin(az);
    target.x -= rx * shift;
    target.z -= rz * shift;
    camera.position.set(
      target.x + r * Math.sin(polar) * Math.sin(az),
      target.y + r * Math.cos(polar),
      target.z + r * Math.sin(polar) * Math.cos(az),
    );
    camera.lookAt(target);
  });
  return null;
}

/** Reports readiness after a few rendered frames, i.e. once shaders are compiled. */
function ReadySignal({ onReady }: { onReady: () => void }) {
  const frames = useRef(0);
  useFrame(() => {
    frames.current += 1;
    if (frames.current === 3) onReady();
  });
  return null;
}

export function HeroCanvas({
  active,
  showStats,
  onReady,
}: {
  active: boolean;
  showStats: boolean;
  onReady: () => void;
}) {
  return (
    <Canvas
      flat
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={[1, 1.75]}
      frameloop={active ? 'always' : 'never'}
      camera={{ fov: 30, near: 10, far: 5000, position: [0, 600, 0.06] }}
      gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }}
      onCreated={({ scene }) => {
        scene.background = groundColor.day.clone();
        scene.fog = new THREE.Fog(groundColor.day.clone(), 1100, 2600);
      }}
    >
      <Environment resolution={64} frames={1}>
        <Lightformer
          intensity={2.2}
          position={[0, 6, 0]}
          rotation-x={Math.PI / 2}
          scale={[12, 12, 1]}
        />
        <Lightformer
          intensity={1.2}
          position={[-6, 2, 4]}
          rotation-y={Math.PI / 3}
          scale={[8, 4, 1]}
        />
        <Lightformer
          intensity={0.8}
          color="#cfe0ff"
          position={[6, 2, -4]}
          rotation-y={-Math.PI / 3}
          scale={[8, 4, 1]}
        />
      </Environment>
      <ReadySignal onReady={onReady} />
      <SimClock />
      <Director />
      <CameraRig />
      <Ground />
      <PlanLines />
      <Rail />
      <Buildings />
      <Yard />
      <Trees />
      <Vehicles />
      <Pins />
      <StoryFx />
      <AnchorUpdater />
      <EffectComposer multisampling={4}>
        <N8AO aoRadius={7} distanceFalloff={1.2} intensity={2.4} halfRes color="#13203b" />
        <Bloom
          ref={(b: BloomRef | null) => {
            bloom.current = b;
          }}
          mipmapBlur
          intensity={0}
          luminanceThreshold={1}
          luminanceSmoothing={0.2}
        />
      </EffectComposer>
      {showStats && <Stats />}
    </Canvas>
  );
}
