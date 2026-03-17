import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';

/**
 * End-to-end tests for the Kairos Nexus API.
 *
 * These tests spin up the real NestJS application with a test database.
 * Requires DATABASE_URL pointing to a running PostgreSQL instance.
 *
 * Run with:
 *   DATABASE_URL=postgresql://... npm run test:e2e
 *
 * For CI the workflow provisions a Postgres service container automatically.
 */
describe('Kairos Nexus API (e2e)', () => {
  let app: INestApplication;
  let adminToken: string;
  let companyToken: string;
  let applicantToken: string;
  let applicationId: string;
  let applicantId: string;
  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  // ─── Auth ──────────────────────────────────────────────────────────────────

  describe('POST /api/auth/register', () => {
    it('registers an ADMIN user and returns tokens', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          name: 'E2E Admin',
          email: 'e2e-admin@test.com',
          password: 'Password123!',
          role: 'ADMIN',
        })
        .expect(201);

      expect(res.body.accessToken).toBeDefined();
      expect(res.body.refreshToken).toBeDefined();
      expect(res.body.user.role).toBe('ADMIN');
      expect(res.body.user.password).toBeUndefined();
      adminToken = res.body.accessToken;
    });

    it('registers a COMPANY user', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          name: 'E2E Company',
          email: 'e2e-company@test.com',
          password: 'Password123!',
          role: 'COMPANY',
        })
        .expect(201);

      companyToken = res.body.accessToken;
    });

    it('registers an APPLICANT user', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ name: 'E2E Applicant', email: 'e2e-applicant@test.com', password: 'Password123!' })
        .expect(201);

      applicantToken = res.body.accessToken;
      applicantId = res.body.user.id;
    });

    it('returns 409 for duplicate email', () =>
      request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ name: 'Dup', email: 'e2e-admin@test.com', password: 'Password123!' })
        .expect(409));

    it('returns 400 for weak password', () =>
      request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ name: 'X', email: 'x@x.com', password: 'short' })
        .expect(400));
  });

  describe('POST /api/auth/login', () => {
    it('returns tokens for valid credentials', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'e2e-admin@test.com', password: 'Password123!' })
        .expect(200);

      expect(res.body.accessToken).toBeDefined();
    });

    it('returns 401 for wrong password', () =>
      request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'e2e-admin@test.com', password: 'wrongpassword' })
        .expect(401));
  });

  describe('GET /api/auth/me', () => {
    it('returns current user profile', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.email).toBe('e2e-admin@test.com');
      expect(res.body._count.applications).toBeDefined();
    });

    it('returns 401 without token', () =>
      request(app.getHttpServer()).get('/api/auth/me').expect(401));
  });

  describe('POST /api/auth/refresh', () => {
    it('issues a new token pair and invalidates the old refresh token', async () => {
      // Login to get fresh refresh token
      const loginRes = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'e2e-company@test.com', password: 'Password123!' });

      const oldRefresh = loginRes.body.refreshToken;

      const refreshRes = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .send({ refreshToken: oldRefresh })
        .expect(200);

      expect(refreshRes.body.accessToken).toBeDefined();
      expect(refreshRes.body.refreshToken).not.toBe(oldRefresh); // rotated

      // Old token should now be invalid
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .send({ refreshToken: oldRefresh })
        .expect(401);
    });
  });

  // ─── Applications ─────────────────────────────────────────────────────────

  describe('POST /api/applications', () => {
    it('creates application (APPLIED) when authenticated', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/applications')
        .set('Authorization', `Bearer ${applicantToken}`)
        .send({ jobTitle: 'Senior Engineer', companyName: 'E2E Corp', applicantId })
        .expect(201);

      expect(res.body.status).toBe('APPLIED');
      expect(res.body.id).toBeDefined();
      applicationId = res.body.id;
    });

    it('returns 401 without token', () =>
      request(app.getHttpServer())
        .post('/api/applications')
        .send({ jobTitle: 'X', companyName: 'Y', applicantId })
        .expect(401));

    it('returns 400 for missing required fields', () =>
      request(app.getHttpServer())
        .post('/api/applications')
        .set('Authorization', `Bearer ${applicantToken}`)
        .send({ jobTitle: 'X' }) // missing companyName + applicantId
        .expect(400));
  });

  describe('GET /api/applications/:id', () => {
    it('returns the application with applicant info', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/applications/${applicationId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.status).toBe('APPLIED');
      expect(res.body.applicant).toBeDefined();
    });

    it('returns 404 for unknown id', () =>
      request(app.getHttpServer())
        .get('/api/applications/nonexistent-id')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404));
  });

  // ─── Status transitions ───────────────────────────────────────────────────

  describe('PATCH /api/applications/:id/status', () => {
    it('403: APPLICANT cannot transition to INTERVIEWING', () =>
      request(app.getHttpServer())
        .patch(`/api/applications/${applicationId}/status`)
        .set('Authorization', `Bearer ${applicantToken}`)
        .send({ status: 'INTERVIEWING' })
        .expect(403));

    it('200: COMPANY transitions APPLIED → INTERVIEWING', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/applications/${applicationId}/status`)
        .set('Authorization', `Bearer ${companyToken}`)
        .send({ status: 'INTERVIEWING', metadata: { interviewer: 'Jane' } })
        .expect(200);

      expect(res.body.status).toBe('INTERVIEWING');
    });

    it('400: CONTRACTED requires contractUrl', () =>
      request(app.getHttpServer())
        .patch(`/api/applications/${applicationId}/status`)
        .set('Authorization', `Bearer ${companyToken}`)
        .send({ status: 'CONTRACTED' }) // missing contractUrl
        .expect(400));

    it('200: COMPANY transitions INTERVIEWING → CONTRACTED with contractUrl', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/applications/${applicationId}/status`)
        .set('Authorization', `Bearer ${companyToken}`)
        .send({
          status: 'CONTRACTED',
          contractUrl: 'https://e2ecorp.example.com/offer-001.pdf',
        })
        .expect(200);

      expect(res.body.status).toBe('CONTRACTED');
      expect(res.body.contractUrl).toContain('e2ecorp.example.com');
    });

    it('200: CONTRACTED → COMPLETED', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/applications/${applicationId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'COMPLETED' })
        .expect(200);

      expect(res.body.status).toBe('COMPLETED');
    });

    it('400: COMPLETED is terminal — cannot transition further', () =>
      request(app.getHttpServer())
        .patch(`/api/applications/${applicationId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'CLOSED' })
        .expect(400));
  });

  // ─── Audit history ────────────────────────────────────────────────────────

  describe('GET /api/applications/:id/history', () => {
    it('returns ordered audit trail with all transitions', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/applications/${applicationId}/history`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.totalEntries).toBeGreaterThanOrEqual(4); // CREATE + 3 transitions
      expect(res.body.history[0].newStatus).toBe('APPLIED');
      expect(res.body.history[0].changedBy).toBeDefined();
      expect(res.body.history.at(-1).newStatus).toBe('COMPLETED');
    });

    it('audit entries contain changedByEmail in metadata', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/applications/${applicationId}/history`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const interviewEntry = res.body.history.find((h: any) => h.newStatus === 'INTERVIEWING');
      expect(interviewEntry.metadata.changedByEmail).toBeDefined();
    });

    it('returns 404 for unknown application', () =>
      request(app.getHttpServer())
        .get('/api/applications/ghost-id/history')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404));
  });

  // ─── Logout ───────────────────────────────────────────────────────────────

  describe('POST /api/auth/logout', () => {
    it('revokes all refresh tokens (204)', () =>
      request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204));
  });
});
