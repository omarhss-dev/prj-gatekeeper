import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/common/http/configure-app.js';
import { RATE_LIMITS } from '../../src/common/http/rate-limits.js';
import { loadConfig } from '../../src/config/load-config.js';

describe('Limitation de débit et en-têtes HTTP (AppModule, vrai Postgres)', () => {
  let app;
  let server;

  // Une application neuve par test : le stockage du limiteur est en mémoire,
  // les compteurs d'un test ne doivent pas déborder sur le suivant.
  beforeEach(async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'fatal',
      DATABASE_URL: process.env.DATABASE_URL,
      JWT_SECRET: 'x'.repeat(32),
    });
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(config)],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app); // comme main.js : trust proxy et helmet
    await app.init();
    server = app.getHttpServer();
  });

  afterEach(async () => {
    await app.close();
  });

  // Identifiants inconnus : chaque tentative répond 401, sans dépendre des données.
  const login = (ip) =>
    request(server)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email: 'inconnu@example.com', password: 'mauvais' });

  it('répond 429 en problem+json, avec Retry-After, au-delà du seuil de login', async () => {
    for (let i = 0; i < RATE_LIMITS.login.limit; i += 1) {
      expect((await login('203.0.113.10')).status).toBe(401);
    }

    const blocked = await login('203.0.113.10');

    expect(blocked.status).toBe(429);
    expect(blocked.headers['content-type']).toMatch(
      /application\/problem\+json/,
    );
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.body).toMatchObject({
      type: 'about:blank',
      title: 'Too Many Requests',
      status: 429,
    });
    expect(blocked.body.correlationId).toBe(
      blocked.headers['x-correlation-id'],
    );
  });

  it("compte chaque client séparément, d'après l'IP ajoutée par le proxy", async () => {
    for (let i = 0; i < RATE_LIMITS.login.limit; i += 1) {
      await login('203.0.113.10');
    }

    expect((await login('203.0.113.10')).status).toBe(429);
    expect((await login('198.51.100.20')).status).toBe(401);
  });

  it('ignore une IP inventée par le client en tête de X-Forwarded-For', async () => {
    // Le proxy ajoute la vraie IP en dernier : seule celle-ci compte.
    for (let i = 0; i < RATE_LIMITS.login.limit; i += 1) {
      await login(`10.0.0.${i}, 203.0.113.10`);
    }

    expect((await login('10.0.0.99, 203.0.113.10')).status).toBe(429);
  });

  it('ne limite jamais les sondes de santé', async () => {
    for (let i = 0; i <= RATE_LIMITS.global.limit; i += 1) {
      expect((await request(server).get('/health/live')).status).toBe(200);
    }
  });

  it('pose les en-têtes de sécurité de helmet', async () => {
    const res = await request(server).get('/health/live');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
