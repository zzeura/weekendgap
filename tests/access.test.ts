// 관리 화면 잠금(fail closed): 설정이 비었거나 JWT가 없거나 형식이 틀리면 항상 거부
import { describe, it, expect } from 'vitest';
import { accessOk } from '../functions/_access';

const req = (jwt?: string) => new Request('https://weekendgap.com/admin/live', { headers: jwt ? { 'cf-access-jwt-assertion': jwt } : {} });
const fake = (h: object, p: object) => [h, p].map((o) => btoa(JSON.stringify(o)).replace(/=+$/, '')).join('.') + '.c2ln';

describe('accessOk', () => {
  it('환경변수가 비면 무조건 거부', async () => {
    expect(await accessOk(req(fake({ alg: 'RS256', kid: 'k' }, { aud: 'x' })), {})).toBe(false);
    expect(await accessOk(req(fake({ alg: 'RS256', kid: 'k' }, { aud: 'x' })), { CF_ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', CF_ACCESS_AUD: '' })).toBe(false);
  });
  it('JWT가 없거나 형식이 틀리면 거부', async () => {
    const env = { CF_ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', CF_ACCESS_AUD: 'aud1' };
    expect(await accessOk(req(), env)).toBe(false);
    expect(await accessOk(req('abc'), env)).toBe(false);
    // 서명 알고리즘이 RS256이 아니거나, aud·iss가 다르거나, 만료되면 공개키를 받기 전에 거부
    const exp = Math.floor(Date.now() / 1000) + 600;
    expect(await accessOk(req(fake({ alg: 'none', kid: 'k' }, { aud: 'aud1', iss: 'https://team.cloudflareaccess.com', exp })), env)).toBe(false);
    expect(await accessOk(req(fake({ alg: 'RS256', kid: 'k' }, { aud: 'other', iss: 'https://team.cloudflareaccess.com', exp })), env)).toBe(false);
    expect(await accessOk(req(fake({ alg: 'RS256', kid: 'k' }, { aud: 'aud1', iss: 'https://evil.example', exp })), env)).toBe(false);
    expect(await accessOk(req(fake({ alg: 'RS256', kid: 'k' }, { aud: 'aud1', iss: 'https://team.cloudflareaccess.com', exp: 1 })), env)).toBe(false);
  });
});
