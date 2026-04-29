import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const port = process.env.PORT || 4000;
  await app.listen(port);
  console.log(`SEO Generator running on http://localhost:${port}`);
  console.log(`POST http://localhost:${port}/api/generate-seo`);
}

bootstrap();
