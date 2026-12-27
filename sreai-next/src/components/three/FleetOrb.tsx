'use client';

// Dashboard 3D view: every service is a glowing node on a wavy ring, coloured by
// health, pulsing with traffic, with particles flowing along real dependency edges
// at a speed proportional to request rate.
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Html, Line, Stars } from '@react-three/drei';
import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Service } from '@/lib/types';
import { SceneBoundary } from './SceneBoundary';

const COLOR: Record<Service['health'], string> = { healthy: '#37e39b', degraded: '#ffc857', down: '#ff5c7c' };

/** Stable 0–1 offset per edge so particles do not jump on re-render. */
function hashOffset(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000;
}

function ringPositions(n: number, radius: number): THREE.Vector3[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * radius, Math.sin(a * 2) * 0.7, Math.sin(a) * radius);
  });
}

function Core({ score }: { score: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (ref.current) {
      ref.current.rotation.y += dt * 0.15;
      ref.current.rotation.x += dt * 0.05;
    }
  });
  const color = score >= 80 ? '#37e39b' : score >= 50 ? '#ffc857' : '#ff5c7c';
  return (
    <group>
      <mesh ref={ref}>
        <icosahedronGeometry args={[0.85, 1]} />
        <meshBasicMaterial color={color} wireframe transparent opacity={0.55} />
      </mesh>
      <mesh>
        <sphereGeometry args={[0.38, 24, 24]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.9} roughness={0.2} />
      </mesh>
    </group>
  );
}

function Node({ svc, position, selected, onSelect }: { svc: Service; position: THREE.Vector3; selected: boolean; onSelect: (id: string) => void }) {
  const body = useRef<THREE.Mesh>(null);
  const halo = useRef<THREE.Mesh>(null);
  const [hover, setHover] = useState(false);
  const color = COLOR[svc.health];
  const radius = 0.24 + Math.min(0.22, Math.log10(Math.max(10, svc.rps)) / 14);
  const phase = position.x * 1.7 + position.z;

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const pulse = 1 + Math.sin(t * 2.2 + phase) * 0.05 + (svc.health === 'down' ? Math.sin(t * 14) * 0.06 : 0);
    if (body.current) body.current.scale.setScalar(pulse * (hover || selected ? 1.25 : 1));
    if (halo.current) halo.current.scale.setScalar(1.9 + Math.sin(t * 1.4 + phase) * 0.12 + Math.min(0.6, svc.errorRate * 0.05));
  });

  return (
    <group position={position}>
      <mesh ref={halo}>
        <sphereGeometry args={[radius * 1.8, 24, 24]} />
        <meshBasicMaterial color={color} transparent opacity={selected ? 0.22 : 0.09} depthWrite={false} />
      </mesh>
      <mesh
        ref={body}
        onClick={(e) => { e.stopPropagation(); onSelect(svc.id); }}
        onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { setHover(false); document.body.style.cursor = 'auto'; }}
      >
        <sphereGeometry args={[radius, 32, 32]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={selected ? 1 : 0.55} roughness={0.25} metalness={0.2} />
      </mesh>
      {(hover || selected) && (
        <Html center distanceFactor={9} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded-lg border border-white/10 bg-ink-900/90 px-2 py-1 text-[11px] text-mist-100 shadow-glow">
            <span className="font-semibold">{svc.name}</span>{' '}
            <span className="font-mono text-mist-300">{Math.round(svc.latency)}ms · {svc.errorRate.toFixed(1)}% err</span>
          </div>
        </Html>
      )}
    </group>
  );
}

function Particle({ from, to, speed, offset, color }: { from: THREE.Vector3; to: THREE.Vector3; speed: number; offset: number; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const p = (clock.elapsedTime * speed + offset) % 1;
    if (ref.current) ref.current.position.lerpVectors(from, to, p);
  });
  return (
    <mesh ref={ref}>
      <sphereGeometry args={[0.035, 8, 8]} />
      <meshBasicMaterial color={color} />
    </mesh>
  );
}

function Fleet({ services, selectedId, onSelect }: { services: Service[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const positions = useMemo(() => ringPositions(services.length, 3.4), [services.length]);
  const index = useMemo(() => new Map(services.map((s, i) => [s.id, i])), [services]);
  const edges = useMemo(() => {
    const out: { a: THREE.Vector3; b: THREE.Vector3; rps: number; key: string }[] = [];
    for (const svc of services) {
      for (const dep of svc.deps) {
        const ia = index.get(svc.id);
        const ib = index.get(dep);
        if (ia === undefined || ib === undefined) continue;
        out.push({ a: positions[ia], b: positions[ib], rps: svc.rps, key: `${svc.id}>${dep}` });
      }
    }
    return out;
  }, [services, index, positions]);
  const score = services.length ? Math.round((services.filter((s) => s.health === 'healthy').length / services.length) * 100) : 0;

  return (
    <>
      <ambientLight intensity={0.45} />
      <pointLight position={[4, 4, 4]} intensity={1.2} color="#35e5ff" />
      <pointLight position={[-4, -3, -2]} intensity={0.9} color="#8a7cff" />
      <Stars radius={60} depth={30} count={900} factor={3} fade speed={0.4} />
      <Core score={score} />
      {edges.map((e) => (
        <group key={e.key}>
          <Line points={[e.a, e.b]} color="#35e5ff" lineWidth={1} transparent opacity={0.16} />
          <Particle from={e.a} to={e.b} speed={0.08 + Math.min(0.35, e.rps / 4000)} offset={hashOffset(e.key)} color="#35e5ff" />
          <Particle from={e.a} to={e.b} speed={0.08 + Math.min(0.35, e.rps / 4000)} offset={hashOffset(e.key)} color="#8a7cff" />
        </group>
      ))}
      {services.map((svc, i) => (
        <Node key={svc.id} svc={svc} position={positions[i]} selected={svc.id === selectedId} onSelect={onSelect} />
      ))}
      <OrbitControls enablePan={false} enableZoom={false} autoRotate autoRotateSpeed={0.7} minPolarAngle={0.9} maxPolarAngle={2.2} />
    </>
  );
}

export default function FleetOrb({ services, selectedId, onSelect, height = 340 }: { services: Service[]; selectedId: string | null; onSelect: (id: string) => void; height?: number }) {
  return (
    <SceneBoundary height={height}>
      <div style={{ height }} className="relative w-full">
        <Canvas camera={{ position: [0, 2.2, 8.2], fov: 42 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
          <Fleet services={services} selectedId={selectedId} onSelect={onSelect} />
        </Canvas>
      </div>
    </SceneBoundary>
  );
}
