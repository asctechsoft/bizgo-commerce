import { Controller, Get, NotFoundException, Param, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public, Realm } from '../auth/decorators';
import { PublicProductsQueryDto } from './catalog.dto';
import type { Response } from 'express';
import { RawResponse } from '../common/http';
import { CatalogService } from './catalog.service';
import { MediaStorage } from './media.storage';

/** Public catalog: ACTIVE products only. Never exposes cost, DRAFT items or source provenance. */
@ApiTags('Catalog')
@Public()
@Realm('CUSTOMER')
@Controller('v1')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('categories')
  @ApiOperation({ summary: 'List ACTIVE categories with ACTIVE product counts' })
  categories() {
    return this.catalog.listCategories();
  }

  @Get('products')
  @ApiOperation({
    summary: 'List/search ACTIVE products (query: category, search, sort, page, limit)',
  })
  products(@Query() q: PublicProductsQueryDto) {
    return this.catalog.listProducts(q);
  }

  @Get('products/:slug')
  @ApiOperation({ summary: 'Product detail (404 for DRAFT/unknown)' })
  product(@Param('slug') slug: string) {
    return this.catalog.getProduct(slug);
  }
}

/** Uploaded product images. Public by design (catalogue imagery), content-addressed and immutable. */
@ApiTags('Catalog')
@Public()
@Realm('CUSTOMER')
@RawResponse()
@Controller('v1/media')
export class MediaController {
  constructor(private readonly storage: MediaStorage) {}

  @Get(':file')
  @ApiOperation({ summary: 'Serve an uploaded product image by content hash' })
  async file(@Param('file') file: string, @Res() res: Response): Promise<void> {
    const f = await this.storage.open(file);
    if (!f) throw new NotFoundException();
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Length', String(f.size));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    f.stream.pipe(res);
  }
}
