// REAL telemetry for the machine that runs this server (Windows, macOS, Linux).
// CPU is a delta of os.cpus() counters; memory uses MemAvailable on Linux;
// disk uses fs.statfs (Node >= 18.15).
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import type { HostMetrics } from '@/lib/types';
import { getStore } from '@/lib/sim/store';

type CpuTimes = { idle: number; total: number };
let prevCpu: CpuTimes | null = null;
let cached: { at: number; data: HostMetrics } | null = null;

function cpuTimes(): CpuTimes {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    for (const v of Object.values(c.times)) total += v;
    idle += c.times.idle;
  }
  return { idle, total };
}

function cpuPctSince(prev: CpuTimes, cur: CpuTimes): number | null {
  const dt = cur.total - prev.total;
  if (dt <= 0) return null;
  return Math.max(0, Math.min(100, 100 * (1 - (cur.idle - prev.idle) / dt)));
}

async function memory(): Promise<{ usedGb: number; totalGb: number; pct: number }> {
  const total = os.totalmem();
  let available = os.freemem();
  if (process.platform === 'linux') {
    try {
      const raw = await fs.readFile('/proc/meminfo', 'utf8');
      const m = raw.match(/MemAvailable:\s+(\d+)\s+kB/);
      if (m) available = Number(m[1]) * 1024;
    } catch {
      /* fall back to os.freemem() */
    }
  }
  const used = Math.max(0, total - available);
  return { usedGb: used / 1024 ** 3, totalGb: total / 1024 ** 3, pct: total ? (used / total) * 100 : 0 };
}

async function disk(): Promise<{ pct: number | null; usedGb: number | null; totalGb: number | null }> {
  try {
    const root = process.platform === 'win32' ? path.parse(process.cwd()).root : '/';
    const s = await fs.statfs(root);
    const total = s.blocks * s.bsize;
    const free = s.bavail * s.bsize;
    const used = total - s.bfree * s.bsize;
    return { pct: total ? (used / (used + free)) * 100 : null, usedGb: used / 1024 ** 3, totalGb: total / 1024 ** 3 };
  } catch {
    return { pct: null, usedGb: null, totalGb: null };
  }
}

/** Real host snapshot. Cached for 2 s so frequent UI polling stays cheap. */
export async function collectHost(): Promise<HostMetrics> {
  if (cached && Date.now() - cached.at < 2000) return cached.data;

  let cur = cpuTimes();
  if (!prevCpu) {
    // First call: take a short sample so the CPU figure is a real delta.
    await new Promise((r) => setTimeout(r, 200));
    cur = cpuTimes();
  }
  const cpuPct = prevCpu ? cpuPctSince(prevCpu, cur) : null;
  prevCpu = cur;

  const mem = await memory();
  const dsk = await disk();
  const data: HostMetrics = {
    hostname: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    cores: os.cpus().length,
    cpuPct: Math.round((cpuPct ?? 0) * 10) / 10,
    memPct: Math.round(mem.pct * 10) / 10,
    memUsedGb: Math.round(mem.usedGb * 100) / 100,
    memTotalGb: Math.round(mem.totalGb * 100) / 100,
    diskPct: dsk.pct === null ? null : Math.round(dsk.pct * 10) / 10,
    diskUsedGb: dsk.usedGb === null ? null : Math.round(dsk.usedGb * 100) / 100,
    diskTotalGb: dsk.totalGb === null ? null : Math.round(dsk.totalGb * 100) / 100,
    load: os.loadavg().map((v) => Math.round(v * 100) / 100),
    uptimeSec: Math.round(os.uptime()),
    nodeVersion: process.version,
    ts: Date.now(),
  };

  const s = getStore();
  s.hostHistory.push({ t: data.ts, mem: data.memPct, disk: data.diskPct });
  if (s.hostHistory.length > 400) s.hostHistory.splice(0, s.hostHistory.length - 400);
  cached = { at: Date.now(), data };
  return data;
}

/** Read-only host facts used by runbook "localCommand" steps. Never spawns a shell. */
export function readLocalFact(command: string): string | null {
  switch (command) {
    case 'hostname':
      return os.hostname();
    case 'uptime': {
      const sec = Math.round(os.uptime());
      const d = Math.floor(sec / 86400);
      const h = Math.floor((sec % 86400) / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const load = os.loadavg().map((v) => v.toFixed(2)).join(', ');
      return `up ${d}d ${h}h ${m}m, load average: ${process.platform === 'win32' ? 'n/a (Windows)' : load}`;
    }
    case 'date':
      return new Date().toISOString();
    default:
      return null;
  }
}
