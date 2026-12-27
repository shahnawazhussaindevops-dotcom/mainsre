'use client';

// Infrastructure 3D topology: services are arranged in tiers (edge → apps → workers → data).
// Each node is orbited by its pods (green running, amber pending, red crash-looping).
// The real machine running this console is shown as its own node with live CPU.
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Html, Line, Stars } from '@react-three/drei';
import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { HostMetrics, Pod, Service } from '@/lib/types';
import { SceneBoundary } from './SceneBoundary';

const HEALTH: Record<Service['health'], string> = { healthy: '#37e39b', degraded: '#ffc857', down: '#ff5c7c' };
const POD: Record<Pod['status'], string> = { Running: '#37e39b', Pending: '#ffc857', CrashLoopBackOff: '#ff5c7c', Terminating: '#8a7cff' };

/** Stable 0–1 offset per edge so particles do not jump on re-render. */
function hashOffset(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000;
}

interface Placed { svc: Service; pos: THREE.Vector3 }

function place(services: Service[]): Placed[] {
  const byLayer = new Map<number, Service[]>();
  for (const s of services) byLayer.set(s.layer, [...(byLayer.get(s.layer) ?? []), s]);
  const out: Placed[] = [];
  for (const [layer, list] of byLayer) {
    list.forEach((svc, i) => {
      const x = (i - (list.length - 1) / 2) * 2.4;
      const y = (layer - 1.5) * 1.9;
      const z = ((i % 2) - 0.5) * 0.8;
      out.push({ svc, pos: new THREE.Vector3(x, y, z) });
    });
  }
  return out;
}

function PodDots({ pods, radius, selected }: { pods: Pod[]; radius: number; selected: boolean }) {
  const group = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (group.current) group.current.rotation.y += dt * (selected ? 0.9 : 0.45);
  });
  return (
    <group ref={group}>
      {pods.map((p, i) => {
        const a = (i / Math.max(1, pods.length)) * Math.PI * 2;
        return (
          <mesh key={p.id} position={[Math.cos(a) * radius, 0, Math.sin(a) * radius]}>
            <sphereGeometry args={[0.085, 14, 14]} />
            <meshStandardMaterial color={POD[p.status]} emissive={POD[p.status]} emissiveIntensity={0.9} />
          </mesh>
        );
      })}
    </group>
  );
}

function ServiceNode({ svc, pos, pods, selected, onSelect }: { svc: Service; pos: THREE.Vector3; pods: Pod[]; selected: boolean; onSelect: (id: string) => void }) {
  const mesh = useRef<THREE.Mesh>(null);
  const [hover, setHover] = useState(false);
  const color = HEALTH[svc.health];
  const isData = svc.kind === 'db' || svc.kind === 'cache' || svc.kind === 'queue';
  const size = 0.42 + Math.min(0.18, Math.log10(Math.max(10, svc.rps)) / 16);

  useFrame(({ clock }) => {
    if (!mesh.current) return;
    const t = clock.elapsedTime;
    const s = (hover || selected ? 1.18 : 1) * (1 + Math.sin(t * 2 + pos.x) * 0.03);
    mesh.current.scale.setScalar(s);
    mesh.current.rotation.y = t * 0.3;
  });

  return (
    <group position={pos}>
      <mesh
        ref={mesh}
        onClick={(e) => { e.stopPropagation(); onSelect(svc.id); }}
        onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { setHover(false); document.body.style.cursor = 'auto'; }}
      >
        {isData ? <boxGeometry args={[size * 1.6, size * 1.6, size * 1.6]} /> : <icosahedronGeometry args={[size, 1]} />}
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={selected ? 0.9 : 0.4} roughness={0.3} metalness={0.3} wireframe={!selected && !isData} />
      </mesh>
      {selected && (
        <mesh>
          <ringGeometry args={[size * 2.1, size * 2.2, 48]} />
          <meshBasicMaterial color="#35e5ff" transparent opacity={0.6} side={THREE.DoubleSide} />
        </mesh>
      )}
      <PodDots pods={pods} radius={size * 1.9} selected={selected} />
      <Html center position={[0, -size - 0.45, 0]} distanceFactor={11} style={{ pointerEvents: 'none' }}>
        <div className={`whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] ${selected ? 'border-neon-cyan/50 bg-ink-900/95 text-mist-100' : 'border-white/10 bg-ink-900/80 text-mist-300'}`}>
          {svc.name} <span className="font-mono text-mist-400">{svc.version}</span>
        </div>
      </Html>
    </group>
  );
}

function HostNode({ host }: { host: HostMetrics | null }) {
  const mesh = useRef<THREE.Mesh>(null);
  const cpu = host?.cpuPct ?? 0;
  const color = cpu >= 85 ? '#ff5c7c' : cpu >= 65 ? '#ffc857' : '#35e5ff';
  useFrame(({ clock }) => {
    if (mesh.current) mesh.current.rotation.y = clock.elapsedTime * (0.2 + cpu / 60);
  });
  return (
    <group position={[0, -3.9, 0]}>
      <mesh ref={mesh}>
        <torusKnotGeometry args={[0.36, 0.1, 96, 12]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.7} roughness={0.2} metalness={0.5} />
      </mesh>
      <Html center position={[0, -0.8, 0]} distanceFactor={11} style={{ pointerEvents: 'none' }}>
        <div className="whitespace-nowrap rounded-md border border-neon-cyan/30 bg-ink-900/90 px-2 py-0.5 text-[10px] text-mist-200">
          this host <span className="text-neon-green">(real)</span> · CPU {host ? host.cpuPct.toFixed(0) : '—'}%
        </div>
      </Html>
    </group>
  );
}

function Flow({ from, to, speed, offset, color }: { from: THREE.Vector3; to: THREE.Vector3; speed: number; offset: number; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.position.lerpVectors(from, to, (clock.elapsedTime * speed + offset) % 1);
  });
  return (
    <mesh ref={ref}>
      <sphereGeometry args={[0.045, 8, 8]} />
      <meshBasicMaterial color={color} />
    </mesh>
  );
}

function Topology({ services, pods, host, selectedId, onSelect }: { services: Service[]; pods: Pod[]; host: HostMetrics | null; selectedId: string | null; onSelect: (id: string) => void }) {
  const placed = useMemo(() => place(services), [services]);
  const posOf = useMemo(() => new Map(placed.map((p) => [p.svc.id, p.pos])), [placed]);
  const edges = useMemo(() => {
    const out: { a: THREE.Vector3; b: THREE.Vector3; key: string; rps: number }[] = [];
    for (const { svc } of placed) {
      for (const dep of svc.deps) {
        const a = posOf.get(svc.id);
        const b = posOf.get(dep);
        if (a && b) out.push({ a, b, key: `${svc.id}>${dep}`, rps: svc.rps });
      }
    }
    return out;
  }, [placed, posOf]);

  return (
    <>
      <ambientLight intensity={0.5} />
      <pointLight position={[5, 5, 6]} intensity={1.1} color="#35e5ff" />
      <pointLight position={[-5, -4, 4]} intensity={0.8} color="#8a7cff" />
      <Stars radius={70} depth={30} count={700} factor={3} fade speed={0.3} />
      {edges.map((e) => (
        <group key={e.key}>
          <Line points={[e.a, e.b]} color="#35e5ff" lineWidth={1} transparent opacity={0.18} />
          <Flow from={e.a} to={e.b} speed={0.1 + Math.min(0.4, e.rps / 4000)} offset={hashOffset(e.key)} color="#35e5ff" />
        </group>
      ))}
      {placed.map(({ svc, pos }) => (
        <ServiceNode
          key={svc.id}
          svc={svc}
          pos={pos}
          pods={pods.filter((p) => p.serviceId === svc.id)}
          selected={svc.id === selectedId}
          onSelect={onSelect}
        />
      ))}
      <HostNode host={host} />
      <OrbitControls enablePan={false} minDistance={6} maxDistance={18} autoRotate autoRotateSpeed={0.35} minPolarAngle={0.7} maxPolarAngle={2.1} />
    </>
  );
}

export default function TopologyScene(props: { services: Service[]; pods: Pod[]; host: HostMetrics | null; selectedId: string | null; onSelect: (id: string) => void; height?: number }) {
  const { height = 480, ...rest } = props;
  return (
    <SceneBoundary height={height}>
      <div style={{ height }} className="relative w-full">
        <Canvas camera={{ position: [0, 1.4, 11.5], fov: 40 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
          <Topology {...rest} />
        </Canvas>
      </div>
    </SceneBoundary>
  );
}
