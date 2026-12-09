// Cloudflare Access 검증(관리 화면 /admin/*(/admin/api/* 포함) 잠금, fail closed).
// 요청 헤더 Cf-Access-Jwt-Assertion의 JWT를 우리 Access 팀 도메인의 공개키(https://<팀>/cdn-cgi/access/certs)로 RS256 검증하고
// aud(애플리케이션 AUD 태그)·iss·만료를 확인한다. 하나라도 어긋나거나 환경변수가 비어 있으면 false → 호출하는 쪽이 404.
// 팀 도메인·AUD는 Pages 비밀값(CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD)에만 둔다(저장소·로그에 넣지 않는다). 검증 실패 사유도 로그에 남기지 않는다.

export interface AccessEnv { CF_ACCESS_TEAM_DOMAIN?: string; CF_ACCESS_AUD?: string }

interface Jwk { kid: string; kty: string; n: string; e: string; alg?: string }
let certs: { team: string; at: number; keys: Map<string, CryptoKey> } | null = null;

const b64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const json = <T>(s: string): T => JSON.parse(new TextDecoder().decode(b64u(s))) as T;

async function keysFor(team: string, refresh = false): Promise<Map<string, CryptoKey>> {
  if (!refresh && certs && certs.team === team && Date.now() - certs.at < 3_600_000) return certs.keys;
  const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error('certs');
  const { keys } = (await r.json()) as { keys: Jwk[] };
  const m = new Map<string, CryptoKey>();
  for (const k of keys) {
    if (k.kty !== 'RSA') continue;
    m.set(k.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
  }
  certs = { team, at: Date.now(), keys: m };
  return m;
}

/** 팀 도메인 정리: "myteam.cloudflareaccess.com"(https://·끝 / 허용) */
const teamHost = (v: string) => v.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');

export async function accessOk(req: Request, env: AccessEnv): Promise<boolean> {
  const team = teamHost(env.CF_ACCESS_TEAM_DOMAIN ?? ''), aud = (env.CF_ACCESS_AUD ?? '').trim();
  if (!team || !aud || !/^[a-z0-9.-]+$/i.test(team)) return false; // 설정 전이면 무조건 잠금
  const tok = req.headers.get('cf-access-jwt-assertion');
  if (!tok) return false;
  const parts = tok.split('.');
  if (parts.length !== 3) return false;
  try {
    const h = json<{ alg?: string; kid?: string }>(parts[0]);
    const p = json<{ aud?: string | string[]; iss?: string; exp?: number; nbf?: number }>(parts[1]);
    if (h.alg !== 'RS256' || !h.kid) return false;
    const now = Math.floor(Date.now() / 1000);
    if (typeof p.exp !== 'number' || p.exp < now - 30) return false;
    if (typeof p.nbf === 'number' && p.nbf > now + 30) return false;
    if (p.iss !== `https://${team}`) return false;
    if (!(Array.isArray(p.aud) ? p.aud : [p.aud]).includes(aud)) return false;
    let key = (await keysFor(team)).get(h.kid);
    if (!key) key = (await keysFor(team, true)).get(h.kid); // 키 교체 직후
    if (!key) return false;
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  } catch {
    return false;
  }
}
