import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { PrismaService } from '../prisma/prisma.service';
import { RegisterDto, LoginDto } from './dto/auth.dto';
import { JwtPayload } from './strategies/jwt.strategy';

const SALT_ROUNDS = 12;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) {
      throw new ConflictException(`Email '${dto.email}' is already registered.`);
    }

    const hashed = await bcrypt.hash(dto.password, SALT_ROUNDS);

    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        name: dto.name,
        password: hashed,
        role: dto.role ?? UserRole.APPLICANT,
      },
      select: { id: true, email: true, name: true, role: true, createdAt: true },
    });

    this.logger.log(`New user registered: ${user.email} (${user.role})`);
    return this.issueTokenPair(user);
  }

  async login(dto: LoginDto) {
    const user = await this.validateCredentials(dto.email, dto.password);
    if (!user) throw new UnauthorizedException('Invalid email or password.');
    this.logger.log(`User logged in: ${user.email}`);
    return this.issueTokenPair(user);
  }

  async validateCredentials(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) return null;

    const match = await bcrypt.compare(password, user.password);
    if (!match) return null;

    const { password: passwordHash, ...safe } = user;
    void passwordHash;
    return safe;
  }

  async refresh(rawToken: string) {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { token: rawToken },
      include: {
        user: { select: { id: true, email: true, name: true, role: true, createdAt: true } },
      },
    });

    if (!stored || stored.revoked || stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token is invalid or expired.');
    }

    // Revoke the current refresh token before issuing the next one.
    await this.prisma.refreshToken.update({ where: { id: stored.id }, data: { revoked: true } });

    this.logger.log(`Token refreshed for user: ${stored.user.email}`);
    return this.issueTokenPair(stored.user);
  }

  async revokeAll(userId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revoked: false },
      data: { revoked: true },
    });
    this.logger.log(`All tokens revoked for user: ${userId}`);
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        createdAt: true,
        _count: { select: { applications: true } },
      },
    });
    if (!user) throw new NotFoundException('User not found.');
    return user;
  }

  private async issueTokenPair(user: { id: string; email: string; role: UserRole | string }) {
    const payload: JwtPayload = { sub: user.id, email: user.email, role: user.role as string };

    const accessToken = this.jwt.sign(payload);
    const expiresIn = this.config.get<number>('JWT_EXPIRES_IN_SECONDS', 900); // 15 min default

    // Refresh tokens stay opaque; the database only sees the generated UUID.
    const rawRefresh = uuidv4();
    const refreshDays = this.config.get<number>('JWT_REFRESH_DAYS', 7);
    const expiresAt = new Date(Date.now() + refreshDays * 86_400_000);

    await this.prisma.refreshToken.create({
      data: { token: rawRefresh, userId: user.id, expiresAt },
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresIn,
      user,
    };
  }
}
