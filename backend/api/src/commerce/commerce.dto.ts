import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ADMIN_ORDER_TABS,
  CUSTOMER_CANCEL_REASONS,
  ORDER_GROUPS,
  SUPPORT_STATUSES,
  SUPPORT_TYPES,
} from '@bizgo/shared';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const int = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v));

export class CartAddDto {
  @ApiProperty() @IsUUID() variantId!: string;
  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1) @Max(100_000) quantity!: number;
}

export class CartPatchDto {
  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1) @Max(100_000) quantity!: number;
}

export class CartLineDto {
  @ApiProperty() @IsUUID() variantId!: string;
  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1) @Max(100_000) quantity!: number;
}

/** Guest cart lines kept in the browser (variant + quantity only; the server prices and checks stock). */
export class CartLinesDto {
  @ApiProperty({ type: [CartLineDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CartLineDto)
  lines!: CartLineDto[];
}

export class QuoteItemDto {
  @ApiProperty() @IsUUID() variantId!: string;
  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1) @Max(100_000) quantity!: number;
}

export class QuoteRequestDto {
  @ApiPropertyOptional({ type: [QuoteItemDto], description: 'Defaults to the server cart' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => QuoteItemDto)
  items?: QuoteItemDto[];

  @ApiPropertyOptional() @IsOptional() @IsUUID() addressId?: string;

  @ApiPropertyOptional({ description: 'Discount code; the server validates and applies it' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  promoCode?: string;
}

export class CreateOrderDto {
  @ApiProperty() @IsUUID() checkoutQuoteId!: string;
  @ApiProperty() @IsInt() @Min(1) acceptedQuoteVersion!: number;
  @ApiProperty({ enum: ['COD', 'BANK_TRANSFER'] }) @IsIn(['COD', 'BANK_TRANSFER']) paymentMethod!:
    | 'COD'
    | 'BANK_TRANSFER';
}

export class OrdersQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => int(value))
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => int(value))
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn([
    'PENDING_CONFIRMATION',
    'CONFIRMED',
    'ON_HOLD',
    'CANCEL_REQUESTED',
    'CANCELLED',
    'PACKING',
    'READY_TO_SHIP',
    'SHIPPED',
    'DELIVERED',
    'COMPLETED',
  ])
  status?: string;
  @ApiPropertyOptional({ enum: ORDER_GROUPS })
  @IsOptional()
  @IsIn(ORDER_GROUPS as unknown as string[])
  group?: string;
  @ApiPropertyOptional({ enum: ['newest', 'oldest'] })
  @IsOptional()
  @IsIn(['newest', 'oldest'])
  sort?: string;
}

export const ADMIN_ORDER_STATUSES = [
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'ON_HOLD',
  'CANCEL_REQUESTED',
  'CANCELLED',
  'PACKING',
  'READY_TO_SHIP',
  'PARTIALLY_SHIPPED',
  'SHIPPED',
  'DELIVERED',
  'COMPLETED',
  'RETURN_REQUESTED',
  'RETURNED',
  'FAILED',
] as const;
export const ADMIN_PAYMENT_FILTERS = ['COD', 'BANK_TRANSFER', 'PAID', 'UNPAID'] as const;

/** Back-office order list: tab (stage), fine status, payment, Vietnamese calendar-day range, text search. */
export class AdminOrdersQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => int(value))
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;
  @ApiPropertyOptional({ maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => int(value))
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
  @ApiPropertyOptional({ enum: ADMIN_ORDER_TABS })
  @IsOptional()
  @IsIn(ADMIN_ORDER_TABS as unknown as string[])
  tab?: string;
  @ApiPropertyOptional({ enum: ADMIN_ORDER_STATUSES })
  @IsOptional()
  @IsIn(ADMIN_ORDER_STATUSES as unknown as string[])
  status?: string;
  @ApiPropertyOptional({ enum: ADMIN_PAYMENT_FILTERS })
  @IsOptional()
  @IsIn(ADMIN_PAYMENT_FILTERS as unknown as string[])
  payment?: string;
  @ApiPropertyOptional({ description: 'First day (YYYY-MM-DD, Vietnam time), inclusive' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;
  @ApiPropertyOptional({ description: 'Last day (YYYY-MM-DD, Vietnam time), inclusive' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
  @ApiPropertyOptional({ description: 'Order number, customer name or (with pii:read) phone' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
  @ApiPropertyOptional({ enum: ['newest', 'oldest'] })
  @IsOptional()
  @IsIn(['newest', 'oldest'])
  sort?: string;
}

export class OrderActionDto {
  @ApiPropertyOptional({ description: 'Short reason code, recorded in the audit trail' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9_ .:-]+$/)
  reason?: string;
}

export class VariantCreateDto {
  @ApiProperty() @IsUUID() productId!: string;
  @ApiProperty() @IsString() @Length(3, 64) @Matches(/^[A-Za-z0-9._-]+$/) sku!: string;
  @ApiProperty() @IsString() @Length(1, 120) packLabel!: string;
  @ApiProperty() @IsString() @Length(1, 40) sellableUnit!: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(100_000_000) netWeightG?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(100_000) piecesPerPack?: number;
  @ApiPropertyOptional({ enum: ['DRY', 'AMBIENT', 'CHILLED', 'FROZEN', 'FRAGILE'] })
  @IsOptional()
  @IsIn(['DRY', 'AMBIENT', 'CHILLED', 'FROZEN', 'FRAGILE'])
  storageClass?: 'DRY' | 'AMBIENT' | 'CHILLED' | 'FROZEN' | 'FRAGILE';
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(100_000) minQty?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(100_000) maxQty?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(100_000) quantityStep?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) manufacturer?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) responsibleEntity?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(3650) shelfLifeDays?: number;
}

export class PriceCreateDto {
  @ApiProperty() @IsUUID() variantId!: string;
  @ApiProperty({ description: 'Integer VND (đồng)' })
  @IsInt()
  @Min(0)
  @Max(MAX_SAFE)
  unitPriceVnd!: number;
  @ApiPropertyOptional({
    description:
      'Original price shown struck through on the storefront (display only). Must be higher than unitPriceVnd.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_SAFE)
  compareAtVnd?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(100_000) minQty?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() validFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() validTo?: Date;
}

export class WholesalePriceCreateDto {
  @ApiProperty() @IsUUID() variantId!: string;
  @ApiProperty({ description: 'Quantity break; wholesale starts at 2 or more' })
  @IsInt()
  @Min(2)
  @Max(100_000)
  minQty!: number;
  @ApiProperty({ description: 'Integer VND (đồng); must be below the retail price in force' })
  @IsInt()
  @Min(1)
  @Max(MAX_SAFE)
  unitPriceVnd!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() validFrom?: Date;
}

export class WholesalePricesQueryDto {
  @ApiPropertyOptional({ description: 'SKU or product name' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
  @ApiPropertyOptional({ enum: ['LIVE', 'SCHEDULED', 'ENDED'] })
  @IsOptional()
  @IsIn(['LIVE', 'SCHEDULED', 'ENDED'])
  state?: 'LIVE' | 'SCHEDULED' | 'ENDED';
  @ApiPropertyOptional({ minimum: 1, maximum: 200, default: 100 })
  @IsOptional()
  @Transform(({ value }) => int(value))
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class PromotionCreateDto {
  @ApiProperty({ description: '3-30 chars A-Z, 0-9, - or _ (stored upper-case)' })
  @IsString()
  @Length(3, 30)
  code!: string;
  @ApiProperty() @IsString() @Length(2, 120) name!: string;
  @ApiProperty({ enum: ['PERCENT', 'FIXED'] }) @IsIn(['PERCENT', 'FIXED']) type!:
    | 'PERCENT'
    | 'FIXED';
  @ApiProperty({ description: 'PERCENT: 1-100. FIXED: VND' })
  @IsInt()
  @Min(1)
  @Max(MAX_SAFE)
  value!: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(MAX_SAFE) minSubtotalVnd?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(MAX_SAFE) maxDiscountVnd?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(10_000_000) usageLimit?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(1000) perUserLimit?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() validFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() validTo?: Date;
}

export class PromotionsQueryDto {
  @ApiPropertyOptional({ description: 'Code or name' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;
  @ApiPropertyOptional({ enum: ['LIVE', 'SCHEDULED', 'ENDED', 'PAUSED', 'EXHAUSTED'] })
  @IsOptional()
  @IsIn(['LIVE', 'SCHEDULED', 'ENDED', 'PAUSED', 'EXHAUSTED'])
  state?: 'LIVE' | 'SCHEDULED' | 'ENDED' | 'PAUSED' | 'EXHAUSTED';
  @ApiPropertyOptional({ minimum: 1, maximum: 200, default: 100 })
  @IsOptional()
  @Transform(({ value }) => int(value))
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class CostCreateDto {
  @ApiProperty() @IsUUID() variantId!: string;
  @ApiProperty({ description: 'Integer VND (đồng)' })
  @IsInt()
  @Min(0)
  @Max(MAX_SAFE)
  costVnd!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() validFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() validTo?: Date;
}

export class WarehouseCreateDto {
  @ApiProperty() @IsString() @Length(2, 40) @Matches(/^[A-Za-z0-9_-]+$/) code!: string;
  @ApiProperty() @IsString() @Length(2, 120) name!: string;
}

export class AdjustmentDto {
  @ApiProperty() @IsUUID() warehouseId!: string;
  @ApiProperty() @IsUUID() variantId!: string;
  @ApiProperty({ description: 'Signed integer; negative reduces stock' })
  @IsInt()
  @Min(-1_000_000_000)
  @Max(1_000_000_000)
  delta!: number;
  @ApiProperty() @IsString() @Length(2, 60) @Matches(/^[A-Z0-9_]+$/) reasonCode!: string;
}

export class InventoryQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() variantId?: string;
}

export class CancelOrderDto {
  @ApiPropertyOptional({ enum: CUSTOMER_CANCEL_REASONS })
  @IsOptional()
  @IsIn(CUSTOMER_CANCEL_REASONS as unknown as string[])
  reason?: string;
}

export class ShipOrderDto extends OrderActionDto {
  @ApiPropertyOptional({
    description:
      'A carrier from GET /v1/admin/carriers. Required once at least one active carrier is configured.',
  })
  @IsOptional()
  @IsUUID()
  carrierId?: string;

  @ApiPropertyOptional({
    description: 'Free-text carrier name; only accepted while no active carrier is configured.',
  })
  @IsOptional()
  @IsString()
  @Length(2, 80)
  carrier?: string;

  @ApiProperty() @IsString() @Length(3, 80) @Matches(/^[A-Za-z0-9._-]+$/) trackingCode!: string;
}

export class CarrierCreateDto {
  @ApiProperty() @IsString() @Length(2, 80) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) note?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CarrierUpdateDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 80) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) note?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CarriersQueryDto {
  @ApiPropertyOptional({ description: 'true = only carriers staff can pick for a new shipment' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  activeOnly?: boolean;
}

export class ShippingFeeDto {
  @ApiProperty({ description: 'Integer VND (đồng)' })
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  feeVnd!: number;
}

export class SupportCreateDto {
  @ApiProperty({ enum: SUPPORT_TYPES }) @IsIn(SUPPORT_TYPES as unknown as string[]) type!: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID(undefined, { each: true })
  orderItemIds?: string[];
  @ApiProperty() @IsString() @Length(5, 500) description!: string;
}

export class SupportMessageDto {
  @ApiProperty() @IsString() @Length(1, 1000) body!: string;
}

export class SupportStatusDto {
  @ApiProperty({ enum: SUPPORT_STATUSES })
  @IsIn(SUPPORT_STATUSES as unknown as string[])
  status!: string;
}

export class SupportQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(SUPPORT_STATUSES as unknown as string[])
  status?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => int(value))
  @IsInt()
  @Min(1)
  page?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => int(value))
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class RevenueReportQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01', description: 'First day (Vietnam), YYYY-MM-DD' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({
    example: '2026-12-30',
    description: 'Last day (Vietnam), YYYY-MM-DD, inclusive',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @ApiPropertyOptional({ enum: ['RETAIL', 'WHOLESALE'], description: 'Omit for all channels' })
  @IsOptional()
  @IsIn(['RETAIL', 'WHOLESALE'])
  channel?: 'RETAIL' | 'WHOLESALE';
}

export class DashboardQueryDto {
  @ApiPropertyOptional({ default: 7, minimum: 1, maximum: 31, description: 'Window in days' })
  @IsOptional()
  @Transform(({ value }) => int(value))
  @IsInt()
  @Min(1)
  @Max(31)
  days?: number;

  @ApiPropertyOptional({ default: 5, minimum: 1, maximum: 10 })
  @IsOptional()
  @Transform(({ value }) => int(value))
  @IsInt()
  @Min(1)
  @Max(10)
  limit?: number;
}
