// Small helpers shared by App Router route handlers.
import { NextResponse } from 'next/server';

export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: { 'cache-control': 'no-store' } });
}

export function fail(message: string, status = 400): NextResponse {
  return NextResponse.json({ error: message }, { status, headers: { 'cache-control': 'no-store' } });
}

export async function body<T>(req: Request): Promise<Partial<T>> {
  try {
    const parsed = (await req.json()) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Partial<T>) : {};
  } catch {
    return {};
  }
}

/** Wraps a handler so thrown validation errors become 400s and unexpected errors become 500s. */
export async function handle(fn: () => Promise<NextResponse> | NextResponse): Promise<NextResponse> {
  try {
    return await fn();
  } catch (e) {
    const err = e as Error;
    const expected = /not found|required|must|only|already|unknown|invalid|cannot|not valid|only http|Add at least|Name is|applies to/i.test(err.message);
    return fail(err.message, expected ? 400 : 500);
  }
}

/** Actor name recorded in the audit trail (single-operator console). */
export const ACTOR = 'operator';
