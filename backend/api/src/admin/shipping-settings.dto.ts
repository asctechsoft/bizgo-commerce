import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Owner's distance tariff (ADR-0033). Every figure is typed by the owner: nothing here has a default. */
export class ShippingSettingsDto {
  @ApiProperty({ description: 'Automatic fee on. Needs every figure below to take effect.' })
  @IsBoolean()
  enabled!: boolean;

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  originAddress?: string;

  @ApiPropertyOptional({ description: 'Latitude of the dispatch point (Vietnam only)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(8)
  @Max(24)
  originLat?: number | null;

  @ApiPropertyOptional({ description: 'Longitude of the dispatch point (Vietnam only)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(102)
  @Max(118)
  originLng?: number | null;

  @ApiPropertyOptional({ description: 'Fee charged for every delivery, VND' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  baseFeeVnd?: number | null;

  @ApiPropertyOptional({ description: 'Fee per started kilometre, VND' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  perKmVnd?: number | null;

  @ApiPropertyOptional({ description: 'Longest distance priced automatically, km' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3000)
  maxKm?: number | null;

  @ApiPropertyOptional({
    description:
      'Goods value (after discount) from which shipping is free, VND. Empty = never free',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  freeOverVnd?: number | null;

  @ApiPropertyOptional({
    description: 'Goods value (after discount) from which the first freeKm km are free, VND',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  freeKmOverVnd?: number | null;

  @ApiPropertyOptional({ description: 'Free kilometres for orders reaching freeKmOverVnd' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3000)
  freeKm?: number | null;
}

export class GeocodeDto {
  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MaxLength(200)
  address!: string;
}
