import { Controller, Post, Body, Res, HttpCode } from '@nestjs/common';
import { Response } from 'express';
import { SeoService } from './seo.service';
import { GenerateSeoDto } from './dto/generate-seo.dto';

@Controller('api')
export class SeoController {
  constructor(private readonly seoService: SeoService) {}

  @Post('generate-seo')
  @HttpCode(200)
  async generateSeo(
    @Body() dto: GenerateSeoDto,
    @Res() res: Response,
  ): Promise<void> {
    await this.seoService.generateSeo(dto, res);
  }
}
