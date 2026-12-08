import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { CUSTOMER_TABS, CUSTOMER_TYPES } from './customers.service';

const int = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v));

/** Back-office customer list: tab (purchase status / account age), customer type, text search. */
export class CustomersQueryDto {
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
  @ApiPropertyOptional({ enum: CUSTOMER_TABS })
  @IsOptional()
  @IsIn(CUSTOMER_TABS as unknown as string[])
  tab?: string;
  @ApiPropertyOptional({ enum: CUSTOMER_TYPES })
  @IsOptional()
  @IsIn(CUSTOMER_TYPES as unknown as string[])
  type?: string;
  @ApiPropertyOptional({ description: 'Name or (with pii:read) email / phone' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
  @ApiPropertyOptional({ enum: ['newest', 'oldest'] })
  @IsOptional()
  @IsIn(['newest', 'oldest'])
  sort?: string;
}

export class WholesaleToggleDto {
  @ApiProperty({ description: 'true = mark as wholesale customer, false = back to retail' })
  @IsBoolean()
  enabled!: boolean;
  @ApiPropertyOptional({ description: 'Why (recorded in the audit trail)' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
