import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const PUBLIC_SORTS = ['name', '-name', 'newest'] as const;
export const ADMIN_SORTS = [
  'name',
  '-name',
  'newest',
  'updated',
  'source_index',
  'status',
] as const;
export const PRODUCT_STATUS_VALUES = [
  'DRAFT',
  'UNDER_REVIEW',
  'ACTIVE',
  'PAUSED',
  'ARCHIVED',
] as const;

class PageQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;

  @ApiPropertyOptional({ default: 24, maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class PublicProductsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Category slug' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  category?: string;

  @ApiPropertyOptional({ description: 'Diacritic-insensitive text search' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: PUBLIC_SORTS, default: 'name' })
  @IsOptional()
  @IsIn(PUBLIC_SORTS as unknown as string[])
  sort?: (typeof PUBLIC_SORTS)[number];
}

export class AdminProductsQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) category?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) search?: string;
  @ApiPropertyOptional({ enum: PRODUCT_STATUS_VALUES })
  @IsOptional()
  @IsIn(PRODUCT_STATUS_VALUES as unknown as string[])
  status?: (typeof PRODUCT_STATUS_VALUES)[number];
  @ApiPropertyOptional({ enum: ADMIN_SORTS, default: 'source_index' })
  @IsOptional()
  @IsIn(ADMIN_SORTS as unknown as string[])
  sort?: (typeof ADMIN_SORTS)[number];
}

/** Public DTOs: no cost, no internal status detail, no source provenance. */
export interface PublicCategoryDto {
  id: string;
  slug: string;
  name: string;
  activeProductCount: number;
}

/** Price summary for a catalogue card. Present only for a sellable product with at least one live retail price. */
export interface PublicProductPricingDto {
  /** Lowest live retail unit price among the product's ACTIVE variants (charged price, integer VND). */
  fromVnd: number;
  /** Another variant is priced differently from the cheapest one: show "Từ …". */
  hasPriceRange: boolean;
  /** Staff-entered original price of the cheapest variant, shown struck through; null when none/not higher. */
  compareAtVnd: number | null;
  /** Whole percent off (rounded down) derived from compareAtVnd; null when under 1% or no original price. */
  discountPercent: number | null;
  /** Pack label of the cheapest variant, e.g. "Gói 1 kg". */
  unitLabel: string;
}

export interface PublicProductDto {
  id: string;
  slug: string;
  name: string;
  /** false while the source item is DRAFT: browsable, but no SKU/price/stock is verified so it cannot be bought. */
  sellable: boolean;
  category: { slug: string; name: string };
  image: { url: string; isIllustrative: boolean } | null;
  pricing: PublicProductPricingDto | null;
  /** Some priced variant has at least its minimum order quantity available. false for DRAFT/unpriced items. */
  inStock: boolean;
  /**
   * The variant the card advertises (cheapest priced one, same as pricing.unitLabel), when it is in stock, so the
   * card can add it in one tap. null = not buyable from the card. The API still re-validates on add.
   */
  quickAdd: { variantId: string; quantity: number; packLabel: string } | null;
}

export interface PublicVariantDto {
  id: string;
  sku: string;
  packLabel: string;
  netWeightG: number | null;
  storageClass: string | null;
  minQty: number;
  maxQty: number | null;
  quantityStep: number;
  /** Retail unit price at the minimum quantity; null when no live price rule exists. Never a cost. */
  unitPriceVnd: number | null;
  /** Display-only original price (struck through) and derived whole-percent discount; null when none. */
  compareAtVnd: number | null;
  discountPercent: number | null;
  /** TEST/demo SKU: its price is illustrative, not a commercial price. */
  isTest: boolean;
  inStock: boolean;
}

export interface PublicProductDetailDto extends PublicProductDto {
  /** Catalogue reference code, e.g. BIZ-031 (not a SKU). */
  referenceCode: string;
  note: string | null;
  /** Only ACTIVE variants that passed the SKU readiness gate. */
  variants: PublicVariantDto[];
}

export interface AdminCategoryDto {
  id: string;
  slug: string;
  sourceName: string;
  displayName: string;
  sortOrder: number;
  status: string;
  productCount: number;
}

export interface AdminProductDto {
  id: string;
  slug: string;
  sourceIndex: number;
  sourceName: string;
  sourceUnitText: string;
  sourceNoteRaw: string;
  displayName: string;
  displayNote: string;
  originType: string;
  status: string;
  category: { id: string; slug: string; displayName: string };
  media: AdminMediaDto[];
  aliases: string[];
  /** Number of SKUs under this product (0 for untouched source items). */
  variantCount: number;
  /** Live retail price range over variants that have one; null when no variant is priced yet. */
  priceFromVnd: number | null;
  priceToVnd: number | null;
  /** Sellable stock summed over every warehouse and variant (on hand - reserved - quarantined). */
  availableQty: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminMediaDto {
  id: string;
  url: string;
  isIllustrative: boolean;
  verified: boolean;
  sortOrder: number;
}

export interface AdminProductSummaryDto {
  total: number;
  active: number;
  draft: number;
  /** UNDER_REVIEW + PAUSED + ARCHIVED */
  other: number;
  /** ACTIVE products that currently have no sellable stock. */
  outOfStock: number;
  /** Products without any image. */
  withoutImage: number;
}

export interface ProductSalesStatsDto {
  days: number;
  revenueVnd: number;
  previousRevenueVnd: number;
  quantity: number;
  previousQuantity: number;
}

export interface ProductHistoryEntryDto {
  id: string;
  at: Date;
  /** Staff display name; null for system actions. */
  actor: string | null;
  action: string;
  /** What the entry is about: the product itself or one SKU. */
  target: { type: 'product' | 'variant'; label: string };
  /** Whitelisted before/after fields only; never cost values. */
  changes: { field: string; before: unknown; after: unknown }[];
}

/** Customer-facing text only. Source/provenance columns (incl. category) are immutable. */
export class ProductUpdateDto {
  @ApiPropertyOptional({ description: 'Customer-facing name' })
  @IsOptional()
  @IsString()
  @Length(2, 200)
  displayName?: string;

  @ApiPropertyOptional({ description: 'Customer-facing note (may be empty)' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  displayNote?: string;
  // Category is deliberately not editable: it is BRD provenance, locked by a DB trigger (ADR-0009).
}

export const PRODUCT_TRANSITIONS = ['DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED'] as const;

export class ProductStatusDto {
  @ApiProperty({ enum: PRODUCT_TRANSITIONS })
  @IsIn(PRODUCT_TRANSITIONS as unknown as string[])
  status!: (typeof PRODUCT_TRANSITIONS)[number];
}

export class MediaUpdateDto {
  @ApiPropertyOptional({ description: 'true = AI/illustrative image (labelled "Ảnh minh họa")' })
  @IsOptional()
  @IsBoolean()
  isIllustrative?: boolean;

  @ApiPropertyOptional({ description: 'true = a staff member confirmed this is a real photo' })
  @IsOptional()
  @IsBoolean()
  verified?: boolean;
}

export class MediaOrderDto {
  @ApiProperty({ type: [String], description: 'Every media id of the product, in display order' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  ids!: string[];
}

export class ProductDaysQueryDto {
  @ApiPropertyOptional({ default: 7, maximum: 31 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(31)
  days?: number;
}

export class CategoryCreateDto {
  @ApiProperty({ description: 'Customer-facing category name' })
  @IsString()
  @Length(2, 120)
  name!: string;

  @ApiPropertyOptional({ description: 'Position in menus; defaults to last' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  sortOrder?: number;
}

export class CategoryUpdateDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 120) displayName?: string;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(10_000) sortOrder?: number;

  @ApiPropertyOptional({
    enum: ['ACTIVE', 'PAUSED'],
    description: 'PAUSED hides it from customers',
  })
  @IsOptional()
  @IsIn(['ACTIVE', 'PAUSED'])
  status?: 'ACTIVE' | 'PAUSED';
}

export class ProductCreateDto {
  @ApiProperty() @IsUUID() categoryId!: string;

  @ApiProperty({ description: 'Customer-facing product name' })
  @IsString()
  @Length(2, 200)
  displayName!: string;

  @ApiPropertyOptional({ description: 'Customer-facing note (may be empty)' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  displayNote?: string;
}
