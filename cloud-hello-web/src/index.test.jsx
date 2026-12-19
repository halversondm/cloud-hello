import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const unregister = vi.fn();
vi.mock('./serviceWorker', () => ({ unregister }));

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '<div id="root"></div>';
});

afterEach(() => {
  document.body.innerHTML = '';
});

test('renders App into #root and unregisters the service worker', async () => {
  await import('./index');

  await vi.waitFor(() => {
    expect(document.getElementById('root').textContent).toMatch(/learn react/i);
  });
  expect(unregister).toHaveBeenCalledTimes(1);
});
