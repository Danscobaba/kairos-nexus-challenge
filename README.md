# Kairos Nexus — Job Application State Machine

> NestJS challenge project for managing job application state transitions with Prisma audit logs, role-based access control, Resend email notifications, Jest coverage, and GitHub Actions CI/CD.

---

## Task Coverage

This project covers the core challenge requirements:

- Prisma schema with `Application.status` enum and `StatusHistory` audit log
- Status transition flow: `APPLIED -> INTERVIEWING -> CONTRACTED -> COMPLETED`, plus `CLOSED`
- Atomic writes with Prisma transactions for application changes and audit entries
- Required endpoints:
  - `PATCH /api/applications/:id/status`
  - `GET /api/applications/:id/history`
- Role guard restricting `INTERVIEWING` and `CONTRACTED` transitions to `COMPANY` or `ADMIN`
- Validation that blocks `CONTRACTED` without a valid `contractUrl`
- Contract email notification through Resend with retry logic and error handling
- Jest test suite with 70%+ global coverage
- GitHub Actions workflow that runs `npm install`, `npm run lint`, `npm run test`, and `npm run build`

---

## Architecture

```
src/
├── app.module.ts                       # Root — registers JwtAuthGuard globally
├── main.ts                             # Bootstrap + Swagger (Bearer auth)
│
├── auth/                               # ── JWT Authentication ──────────────
│   ├── auth.module.ts                  # PassportModule + JwtModule
│   ├── auth.service.ts                 # register/login/refresh/logout/profile
│   ├── auth.controller.ts              # /api/auth/* endpoints
│   ├── dto/auth.dto.ts                 # RegisterDto, LoginDto, RefreshTokenDto
│   ├── strategies/
│   │   ├── jwt.strategy.ts             # Validates Bearer token, loads user from DB
│   │   └── local.strategy.ts           # Validates email+password for /login
│   ├── guards/
│   │   ├── jwt-auth.guard.ts           # Global guard — @Public() bypasses it
│   │   └── local-auth.guard.ts         # Used on POST /auth/login
│   └── decorators/
│       ├── public.decorator.ts         # @Public() — opts route out of JWT
│       ├── roles.decorator.ts          # @Roles(...UserRole[])
│       └── current-user.decorator.ts   # @CurrentUser() param decorator
│
├── applications/                       # ── State Machine ───────────────────
│   ├── applications.module.ts
│   ├── applications.controller.ts      # POST, GET /:id, PATCH /:id/status, GET /:id/history
│   ├── applications.service.ts         # Business logic + Prisma transactions
│   ├── dto/update-status.dto.ts        # UpdateStatusDto, CreateApplicationDto
│   ├── guards/transition-role.guard.ts # Blocks INTERVIEWING/CONTRACTED for non-COMPANY/ADMIN
│   └── state-machine/transitions.ts    # VALID_TRANSITIONS + assertValidTransition()
│
├── email/                              # ── Email ───────────────────────────
│   ├── email.module.ts
│   └── email.service.ts                # Resend + exponential back-off retry
│
├── database/                           # ── Auto-Seeder ─────────────────────
│   ├── database.module.ts
│   └── database-seeder.service.ts      # OnModuleInit idempotent seed (6 users, 6 apps)
│
├── prisma/
│   ├── prisma.module.ts                # Global module
│   └── prisma.service.ts              # PrismaClient wrapper
│
└── common/
    ├── filters/http-exception.filter.ts
    └── middleware/user-injection.middleware.ts  # (legacy — replaced by JWT)
```

---

## State Machine

```
APPLIED ──────────► INTERVIEWING ──────────► CONTRACTED ──────────► COMPLETED ✓
   │                     │                       │
   └─────────────────────┴───────────────────────┴──────────────────► CLOSED ✓
```

| Transition | Required Role | Extra Validation |
|------------|--------------|------------------|
| APPLIED → INTERVIEWING | COMPANY or ADMIN | — |
| APPLIED → CLOSED | any | — |
| INTERVIEWING → CONTRACTED | COMPANY or ADMIN | `contractUrl` required |
| INTERVIEWING → CLOSED | any | — |
| CONTRACTED → COMPLETED | any | — |
| CONTRACTED → CLOSED | any | — |

---

## Prerequisites

- Node.js ≥ 20
- PostgreSQL (local or Docker)
- A [Resend](https://resend.com) API key (free tier)

---

## Quick Start

### 1 — Install

```bash
git clone https://github.com/Danscobaba/kairos-nexus-challenge.git
cd kairos-nexus-challenge
npm install
```

### 2 — Configure

```bash
cp .env.example .env
# Edit .env and set DATABASE_URL, JWT_SECRET, RESEND_API_KEY, and EMAIL_FROM
```

Generate a strong JWT secret:
```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

### 3 — Start PostgreSQL

If you want to use Docker for the local database:

```bash
docker compose up -d db
```

### 4 — Run Prisma migration

```bash
npx prisma migrate deploy
npx prisma generate
```

### 5 — Start the API

```bash
npm run start:dev
```

The app runs at `http://localhost:3000/api` by default and Swagger is available at `http://localhost:3000/api-docs`.

The seeder runs automatically on boot after the schema exists, so the demo accounts appear on first successful startup.

---

## API Endpoints

### Auth — `POST /api/auth/register`

```json
{
  "name": "Jane Smith",
  "email": "jane@example.com",
  "password": "Password123!",
  "role": "COMPANY"
}
```

Returns `{ accessToken, refreshToken, expiresIn, user }`.

All other endpoints require `Authorization: Bearer <accessToken>`.

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/auth/register` | public | Create account |
| POST | `/api/auth/login` | public | Login and receive access + refresh tokens |
| POST | `/api/auth/refresh` | public | Rotate refresh token |
| POST | `/api/auth/logout` | bearer | Revoke all refresh tokens for the current user |
| GET | `/api/auth/me` | bearer | Get current user profile |
| POST | `/api/applications` | bearer | Create application in `APPLIED` state |
| GET | `/api/applications/:id` | bearer | Get application details |
| PATCH | `/api/applications/:id/status` | bearer | Transition status with guard + validation |
| GET | `/api/applications/:id/history` | bearer | Get audit history |

The challenge-specific endpoints are:

- `PATCH /api/applications/:id/status`
- `GET /api/applications/:id/history`

---

## Seeded Accounts

All accounts use password: **`Password123!`**

| Email | Role | Can do |
|-------|------|--------|
| `admin@kairosnexus.com` | ADMIN | Everything |
| `hr@techcorp.com` | COMPANY | Transition to INTERVIEWING / CONTRACTED |
| `recruiter@startupxyz.io` | COMPANY | Transition to INTERVIEWING / CONTRACTED |
| `alice@example.com` | APPLICANT | Create/view applications |
| `bob@example.com` | APPLICANT | Create/view applications |
| `carol@example.com` | APPLICANT | Create/view applications |

Seeded applications cover every status stage (APPLIED → COMPLETED, CONTRACTED, INTERVIEWING, CLOSED) with full history entries and realistic timestamps.

---

## Running Tests

```bash
npm run lint
npm test
npm run test:cov
npm run build
```

| Spec file | Covers |
|-----------|--------|
| `auth.service.spec.ts` | register, login, refresh, logout, token rotation, bcrypt |
| `auth/guards/jwt-auth.guard.spec.ts` | @Public bypass, handleRequest error paths |
| `applications.service.spec.ts` | state transitions, transactions, email dispatch |
| `applications.state-machine.spec.ts` | all valid/invalid transitions, terminal states |
| `applications.guard.spec.ts` | TransitionRoleGuard for all role × status combos |
| `email.service.spec.ts` | Resend mock, retry logic, exhaustion, non-throw |

---

## Lint & Build

```bash
npm run lint      # ESLint
npm run build     # NestJS compile → dist/
```

---

## CI/CD

`.github/workflows/test.yml` runs on every push and pull request.

It includes the challenge-required steps:

- `npm install`
- `npm run lint`
- `npm run test`
- `npm run build`

The workflow also generates the Prisma client, runs coverage in the unit-test job, runs e2e tests with PostgreSQL, and uploads build and coverage artifacts.

---

## Submission Files

This repository includes the expected submission artifacts:

- `README.md`
- `.env.example`
- `postman-collection.json`
- `.github/workflows/test.yml`

---

## Postman Collection

Import `postman-collection.json`. The Login requests automatically save
`accessToken` and `refreshToken` as collection variables — all subsequent
requests use `Bearer {{accessToken}}` automatically.

---

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | ✅ | PostgreSQL connection string |
| `JWT_SECRET` | ✅ | Min 32-char random string |
| `JWT_EXPIRES_IN_SECONDS` | ❌ | Access token TTL (default: 900s) |
| `JWT_REFRESH_DAYS` | ❌ | Refresh token TTL (default: 7d) |
| `RESEND_API_KEY` | ✅ | Resend.com API key |
| `EMAIL_FROM` | ✅ | Verified sender address |
| `EMAIL_MAX_RETRIES` | ❌ | default: 3 |
| `EMAIL_RETRY_DELAY_MS` | ❌ | default: 1000 |
| `PORT` | ❌ | default: 3000 |

---

## Design Notes

- **Global JWT guard** keeps the API private by default, with `@Public()` used only where needed.
- **Refresh token rotation** reduces replay risk by revoking the old token before issuing a new one.
- **Idempotent seeding** lets the demo dataset load once without duplicating records on every restart.
- **Prisma transactions** keep the application update and status history write in the same atomic unit.
- **Non-fatal email delivery** means a failed Resend call is logged, but it does not roll back the status transition.
