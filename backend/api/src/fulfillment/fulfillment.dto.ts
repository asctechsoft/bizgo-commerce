import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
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
} from 'class-validator';
import { JOB_STATUSES, type JobStatus } from '@bizgo/shared';

export class FactoryCreateDto {
  @ApiProperty({ description: 'Short unique code, e.g. the factory abbreviation the owner uses' })
  @IsString()
  @Length(2, 40)
  @Matches(/^[A-Za-z0-9_-]+$/)
  code!: string;

  @ApiProperty() @IsString() @Length(2, 120) name!: string;

  @ApiProperty({ description: 'The warehouse whose stock this factory packs from' })
  @IsUUID()
  warehouseId!: string;
}

export class FactoryUpdateDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 120) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class AssignOrderDto {
  @ApiProperty() @IsUUID() factoryId!: string;
}

/** Reject / block / withdraw: a whitelisted code (checked per action in the service) plus a short note. */
export class JobReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) reasonCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class FactoryJobsQueryDto {
  @ApiPropertyOptional({ enum: JOB_STATUSES })
  @IsOptional()
  @IsIn(JOB_STATUSES as unknown as string[])
  status?: JobStatus;

  @ApiPropertyOptional({ description: 'true = only jobs that still need work (not finished)' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  open?: boolean;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class AdminJobsQueryDto extends FactoryJobsQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() factoryId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() orderId?: string;
}
