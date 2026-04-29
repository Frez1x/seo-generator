import {
  Injectable,
  BadRequestException,
  GatewayTimeoutException,
  InternalServerErrorException,
} from '@nestjs/common';
import { Response } from 'express';
import { GenerateSeoDto, SeoOutput } from './dto/generate-seo.dto';

const FLOWISE_URL = process.env.FLOWISE_URL || 'http://localhost:3000';
const FLOWISE_CHATFLOW_ID = process.env.FLOWISE_CHATFLOW_ID || '944d142d-3a67-4ba1-8bbc-48625e1395e5';
const TIMEOUT_MS = 30_000;

@Injectable()
export class SeoService {
  async generateSeo(dto: GenerateSeoDto, res: Response): Promise<void> {
    const { product_name, category, keywords } = dto;

    // --- Input validation ---
    if (!product_name?.trim() || !category?.trim() || !keywords?.trim()) {
      throw new BadRequestException(
        'Fields product_name, category, and keywords are required and must not be empty',
      );
    }

    const question = `Generate SEO content for:
Product: "${product_name}"
Category: "${category}"
Keywords: "${keywords}"`;

    // --- SSE headers for streaming ---
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const flowiseRes = await fetch(
        `${FLOWISE_URL}/api/v1/prediction/${FLOWISE_CHATFLOW_ID}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question, streaming: true }),
          signal: controller.signal,
        },
      );

      if (!flowiseRes.ok) {
        const errorText = await flowiseRes.text();
        throw new InternalServerErrorException(
          `Flowise returned ${flowiseRes.status}: ${errorText}`,
        );
      }

      if (!flowiseRes.body) {
        throw new InternalServerErrorException('Empty response body from Flowise');
      }

      // --- Stream SSE chunks to client ---
      let fullText = '';
      const reader = flowiseRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          try {
            const parsed = JSON.parse(jsonStr);
            if (parsed.event === 'token' && parsed.data) {
              fullText += parsed.data;
              res.write(`data: ${JSON.stringify({ token: parsed.data })}\n\n`);
            }
          } catch { /* skip non-JSON lines */ }
        }
      }

      // --- Parse final JSON from accumulated text ---
      const parsed = this.parseJson(fullText);

      // Send final structured result
      res.write(`data: ${JSON.stringify({ type: 'final', result: parsed })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (error) {
      clearTimeout(timeoutId);

      // Handle timeout
      if (error.name === 'AbortError') {
        res.write(
          `data: ${JSON.stringify({ type: 'error', message: 'Request timed out after 30 seconds' })}\n\n`,
        );
        res.end();
        return;
      }

      // Handle known NestJS exceptions
      if (
        error instanceof BadRequestException ||
        error instanceof InternalServerErrorException
      ) {
        res.write(
          `data: ${JSON.stringify({ type: 'error', message: error.message })}\n\n`,
        );
        res.end();
        return;
      }

      // Unexpected errors
      res.write(
        `data: ${JSON.stringify({ type: 'error', message: 'Unexpected server error' })}\n\n`,
      );
      res.end();
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private parseJson(raw: string): SeoOutput {
    // Strip markdown code fences if present
    const cleaned = raw
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .trim();

    // Find first JSON object in the string
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new InternalServerErrorException(
        `LLM returned no valid JSON. Raw response: "${raw.slice(0, 200)}"`,
      );
    }

    let parsed: SeoOutput;
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch {
      throw new InternalServerErrorException(
        `Failed to parse JSON from LLM response: "${jsonMatch[0].slice(0, 200)}"`,
      );
    }

    // Validate required fields
    const required: (keyof SeoOutput)[] = [
      'title',
      'meta_description',
      'h1',
      'description',
      'bullets',
    ];
    for (const field of required) {
      if (!parsed[field]) {
        throw new InternalServerErrorException(
          `LLM response missing required field: "${field}"`,
        );
      }
    }

    if (!Array.isArray(parsed.bullets)) {
      throw new InternalServerErrorException(
        '"bullets" must be an array in LLM response',
      );
    }

    return parsed;
  }
}
