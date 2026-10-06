import { describe, expect, it } from 'vitest';
import { theme } from './theme';

describe('theme', () => {
  it('uses cyan as the primary color', () => {
    expect(theme.primaryColor).toBe('cyan');
  });
});
