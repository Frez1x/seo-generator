export class GenerateSeoDto {
  product_name: string;
  category: string;
  keywords: string;
}

export interface SeoOutput {
  title: string;
  meta_description: string;
  h1: string;
  description: string;
  bullets: string[];
}
