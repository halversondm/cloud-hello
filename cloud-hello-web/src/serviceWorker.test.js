import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const SW_URL = '/service-worker.js';

function setLocation(overrides = {}) {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      hostname: 'example.com',
      href: 'https://example.com/',
      origin: 'https://example.com',
      reload: vi.fn(),
      ...overrides,
    },
  });
}

function setServiceWorker(value) {
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value });
}

async function load() {
  vi.resetModules();
  return import('./serviceWorker');
}

async function register(config) {
  const sw = await load();
  sw.register(config);
  window.dispatchEvent(new Event('load'));
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const originalLocation = window.location;
const loadListeners = [];

beforeEach(() => {
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
    if (type === 'load') loadListeners.push(listener);
    add(type, listener, options);
  });
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('PUBLIC_URL', '');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  loadListeners.splice(0).forEach((l) => window.removeEventListener('load', l));
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete navigator.serviceWorker;
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
});

describe('unregister', () => {
  test('unregisters the ready registration', async () => {
    const registration = { unregister: vi.fn() };
    setServiceWorker({ ready: Promise.resolve(registration) });

    (await load()).unregister();
    await flush();

    expect(registration.unregister).toHaveBeenCalledTimes(1);
  });

  test('does nothing when service workers are unsupported', async () => {
    const { unregister } = await load();

    expect('serviceWorker' in navigator).toBe(false);
    expect(() => unregister()).not.toThrow();
  });
});

describe('register', () => {
  test('is a no-op outside production', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const add = window.addEventListener;
    setServiceWorker({ register: vi.fn() });

    (await load()).register();

    expect(add).not.toHaveBeenCalledWith('load', expect.any(Function));
  });

  test('is a no-op when service workers are unsupported', async () => {
    const add = window.addEventListener;

    (await load()).register();

    expect(add).not.toHaveBeenCalledWith('load', expect.any(Function));
  });

  test('is a no-op when PUBLIC_URL is on another origin', async () => {
    vi.stubEnv('PUBLIC_URL', 'https://cdn.example.org');
    setLocation();
    const add = window.addEventListener;
    setServiceWorker({ register: vi.fn() });

    (await load()).register();

    expect(add).not.toHaveBeenCalledWith('load', expect.any(Function));
  });

  describe('on a non-localhost host', () => {
    let registration;
    let installing;
    let swRegister;

    beforeEach(() => {
      setLocation();
      installing = { state: 'installing' };
      registration = { installing };
      swRegister = vi.fn(() => Promise.resolve(registration));
      setServiceWorker({ register: swRegister, controller: null });
    });

    test('registers the service worker on load', async () => {
      await register();
      await flush();

      expect(swRegister).toHaveBeenCalledWith(SW_URL);
    });

    test('calls onSuccess when content is first cached', async () => {
      const config = { onSuccess: vi.fn(), onUpdate: vi.fn() };
      await register(config);
      await flush();

      registration.onupdatefound();
      installing.state = 'installed';
      installing.onstatechange();

      expect(config.onSuccess).toHaveBeenCalledWith(registration);
      expect(config.onUpdate).not.toHaveBeenCalled();
    });

    test('calls onUpdate when a controller already exists', async () => {
      navigator.serviceWorker.controller = {};
      const config = { onSuccess: vi.fn(), onUpdate: vi.fn() };
      await register(config);
      await flush();

      registration.onupdatefound();
      installing.state = 'installed';
      installing.onstatechange();

      expect(config.onUpdate).toHaveBeenCalledWith(registration);
      expect(config.onSuccess).not.toHaveBeenCalled();
    });

    test('works without a config object', async () => {
      await register();
      await flush();

      registration.onupdatefound();
      installing.state = 'installed';
      expect(() => installing.onstatechange()).not.toThrow();
    });

    test('ignores state changes before installation completes', async () => {
      const config = { onSuccess: vi.fn(), onUpdate: vi.fn() };
      await register(config);
      await flush();

      registration.onupdatefound();
      installing.onstatechange();

      expect(config.onSuccess).not.toHaveBeenCalled();
      expect(config.onUpdate).not.toHaveBeenCalled();
    });

    test('ignores updatefound when there is no installing worker', async () => {
      registration.installing = null;
      await register();
      await flush();

      expect(() => registration.onupdatefound()).not.toThrow();
      expect(installing.onstatechange).toBeUndefined();
    });

    test('logs registration errors', async () => {
      const error = new Error('boom');
      swRegister.mockReturnValue(Promise.reject(error));
      await register();
      await flush();

      expect(console.error).toHaveBeenCalledWith(
        'Error during service worker registration:',
        error,
      );
    });
  });

  describe('on localhost', () => {
    let swRegister;
    let registration;

    beforeEach(() => {
      setLocation({ hostname: 'localhost', href: 'http://localhost/', origin: 'http://localhost' });
      registration = { installing: null, unregister: vi.fn(() => Promise.resolve()) };
      swRegister = vi.fn(() => Promise.resolve(registration));
      setServiceWorker({ register: swRegister, ready: Promise.resolve(registration) });
    });

    const respond = (status, contentType) =>
      vi.stubGlobal(
        'fetch',
        vi.fn(() =>
          Promise.resolve({ status, headers: { get: () => contentType } }),
        ),
      );

    test('registers when a valid service worker is found', async () => {
      respond(200, 'application/javascript');
      await register();
      await flush();

      expect(fetch).toHaveBeenCalledWith(SW_URL, {
        headers: { 'Service-Worker': 'script' },
      });
      expect(swRegister).toHaveBeenCalledWith(SW_URL);
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('served cache-first by a service worker'),
      );
    });

    test('unregisters and reloads on a 404', async () => {
      respond(404, 'text/html');
      await register();
      await flush();

      expect(swRegister).not.toHaveBeenCalled();
      expect(registration.unregister).toHaveBeenCalled();
      await flush();
      expect(window.location.reload).toHaveBeenCalled();
    });

    test('unregisters and reloads when the response is not JavaScript', async () => {
      respond(200, 'text/html');
      await register();
      await flush();

      expect(swRegister).not.toHaveBeenCalled();
      expect(registration.unregister).toHaveBeenCalled();
    });

    test('logs offline mode when the fetch fails', async () => {
      vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
      await register();
      await flush();

      expect(console.log).toHaveBeenCalledWith(
        'No internet connection found. App is running in offline mode.',
      );
    });
  });
});
