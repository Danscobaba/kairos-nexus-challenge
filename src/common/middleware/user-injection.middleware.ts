/**
 * UserInjectionMiddleware — DEPRECATED.
 *
 * This middleware has been replaced by the JWT authentication system.
 * User context is now populated via JwtStrategy (passport-jwt) which validates
 * the Bearer token in the Authorization header and attaches the full user object
 * to request.user automatically.
 *
 * See: src/auth/strategies/jwt.strategy.ts
 * See: src/auth/guards/jwt-auth.guard.ts
 */
export {};
