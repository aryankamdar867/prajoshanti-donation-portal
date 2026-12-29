import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';

if (typeof window !== 'undefined') {
  afterEach(async () => {
    const { cleanup } = await import('@testing-library/react');
    cleanup();
  });

  // jsdom lacks these browser APIs.
  let counter = 0;
  URL.createObjectURL = vi.fn(() => `blob:test/${(counter += 1)}`);
  URL.revokeObjectURL = vi.fn();
  window.scrollTo = vi.fn();
}
