import { dispositivoLegible } from './user-agent.util';

describe('dispositivoLegible', () => {
  it('detecta Chrome en Windows', () => {
    expect(dispositivoLegible('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36')).toBe('Chrome · Windows');
  });
  it('detecta Edge antes que Chrome', () => {
    expect(dispositivoLegible('Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36 Edg/120.0')).toBe('Edge · Windows');
  });
  it('detecta Safari en iOS', () => {
    expect(dispositivoLegible('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605 Version/17.0 Mobile Safari/604.1')).toBe('Safari · iOS');
  });
  it('vacío → guion', () => {
    expect(dispositivoLegible(null)).toBe('—');
  });
});
