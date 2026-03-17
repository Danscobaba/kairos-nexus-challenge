import { UnauthorizedException } from '@nestjs/common';
import { LocalStrategy } from './local.strategy';

describe('LocalStrategy', () => {
  const authService = {
    validateCredentials: jest.fn(),
  };

  let strategy: LocalStrategy;

  beforeEach(() => {
    jest.clearAllMocks();
    strategy = new LocalStrategy(authService as any);
  });

  it('returns the user when credentials are valid', async () => {
    const user = { id: 'u1', email: 'user@example.com', role: 'ADMIN' };
    authService.validateCredentials.mockResolvedValue(user);

    await expect(strategy.validate('user@example.com', 'Password123!')).resolves.toBe(user);
  });

  it('throws UnauthorizedException when credentials are invalid', async () => {
    authService.validateCredentials.mockResolvedValue(null);

    await expect(strategy.validate('user@example.com', 'bad-password')).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
