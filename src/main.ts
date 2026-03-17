import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  app.useGlobalFilters(new HttpExceptionFilter());

  // Expose docs locally without changing the API routes from the challenge spec.
  const config = new DocumentBuilder()
    .setTitle('Kairos Nexus — Job Application State Machine')
    .setDescription(
      'REST API for managing job application lifecycle with JWT auth, audit logging, and email notifications.',
    )
    .setVersion('1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', name: 'Authorization', in: 'header' },
      'access-token',
    )
    .addTag('Auth', 'Register, login, refresh, logout, profile')
    .addTag('Applications', 'State machine transitions & audit history')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api-docs', app, document, {
    swaggerOptions: { persistAuthorization: true },
  });

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  logger.log(`🚀 API ready:     http://localhost:${port}/api`);
  logger.log(`📚 Swagger docs:  http://localhost:${port}/api-docs`);
  logger.log(`🔐 Auth:          POST /api/auth/login  (password: Password123!)`);
}

bootstrap();
