import { assertPasswordPolicy, generateTemporaryPassword } from '../../src/auth/password.service';

describe('generateTemporaryPassword', () => {
  it('draws 16 unambiguous characters that satisfy the password policy', () => {
    for (let i = 0; i < 200; i++) {
      const p = generateTemporaryPassword('nhanvien@example.test');
      expect(p).toMatch(/^[A-HJ-NP-Za-km-z2-9]{16}$/); // no 0 O 1 l I
      expect(() => assertPasswordPolicy(p, 'nhanvien@example.test')).not.toThrow();
    }
  });

  it('does not repeat', () => {
    const seen = new Set(Array.from({ length: 500 }, () => generateTemporaryPassword()));
    expect(seen.size).toBe(500);
  });
});
