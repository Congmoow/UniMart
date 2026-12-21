import { buildCorsOptions, configureTrustProxy } from '../app';

function createFakeApp() {
  const settings: Record<string, unknown> = {};
  return {
    set: jest.fn((key: string, value: unknown) => {
      settings[key] = value;
    }),
    get: jest.fn((key: string) => settings[key]),
  };
}

describe('configureTrustProxy', () => {
  it('leaves trust proxy disabled when TRUST_PROXY is not configured', () => {
    const app = createFakeApp();
    configureTrustProxy(app as any, {} as NodeJS.ProcessEnv);
    expect(app.set).not.toHaveBeenCalled();
  });

  it('parses numeric hop counts such as 1 behind nginx', () => {
    const app = createFakeApp();
    configureTrustProxy(app as any, { TRUST_PROXY: '1' } as NodeJS.ProcessEnv);
    expect(app.set).toHaveBeenCalledWith('trust proxy', 1);
  });

  it('maps true to a single hop and forwards named presets', () => {
    const booleanApp = createFakeApp();
    configureTrustProxy(booleanApp as any, { TRUST_PROXY: 'true' } as NodeJS.ProcessEnv);
    expect(booleanApp.set).toHaveBeenCalledWith('trust proxy', 1);

    const presetApp = createFakeApp();
    configureTrustProxy(presetApp as any, { TRUST_PROXY: 'loopback' } as NodeJS.ProcessEnv);
    expect(presetApp.set).toHaveBeenCalledWith('trust proxy', 'loopback');

    const disabledApp = createFakeApp();
    configureTrustProxy(disabledApp as any, { TRUST_PROXY: 'false' } as NodeJS.ProcessEnv);
    expect(disabledApp.set).toHaveBeenCalledWith('trust proxy', false);
  });
});


describe('buildCorsOptions', () => {
  it('allows requests from configured frontend origin', (done) => {
    const options = buildCorsOptions({
      FRONTEND_URL: 'http://localhost:5173',
    } as NodeJS.ProcessEnv);
    const origin = options.origin as (
      requestOrigin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void
    ) => void;

    expect(typeof options.origin).toBe('function');

    origin(
      'http://localhost:5173',
      (error: Error | null, allowed?: boolean) => {
        expect(error).toBeNull();
        expect(allowed).toBe(true);
        done();
      }
    );
  });

  it('rejects requests from unknown origins', (done) => {
    const options = buildCorsOptions({
      FRONTEND_URL: 'http://localhost:5173',
    } as NodeJS.ProcessEnv);
    const origin = options.origin as (
      requestOrigin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void
    ) => void;

    origin(
      'http://evil.example.com',
      (error: Error | null, allowed?: boolean) => {
        expect(error).toBeInstanceOf(Error);
        expect(allowed).toBeUndefined();
        done();
      }
    );
  });

  it('allows requests without an origin header', (done) => {
    const options = buildCorsOptions({
      FRONTEND_URL: 'http://localhost:5173',
    } as NodeJS.ProcessEnv);
    const origin = options.origin as (
      requestOrigin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void
    ) => void;

    origin(
      undefined,
      (error: Error | null, allowed?: boolean) => {
        expect(error).toBeNull();
        expect(allowed).toBe(true);
        done();
      }
    );
  });
});
