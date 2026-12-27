export async function isReady(gateway: string, request = fetch): Promise<boolean> {
  try {
    const upstream = await request(new URL("/ready", gateway), {
      signal: AbortSignal.timeout(6500),
    });
    if (!upstream.ok) return false;
    const data = (await upstream.json()) as { status?: unknown } | null;
    return data?.status === "ok";
  } catch {
    return false;
  }
}
