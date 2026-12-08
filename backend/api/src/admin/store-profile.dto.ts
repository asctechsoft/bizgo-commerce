import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

/** An empty string means "not set": the validators below only run when something was typed. */
const filled = (_: unknown, v: unknown) => typeof v === 'string' && v.trim() !== '';

export class StoreProfileDto {
  @ApiProperty({ minLength: 2, maxLength: 100 })
  @IsString()
  @Length(2, 100)
  name!: string;

  @ApiPropertyOptional({ maxLength: 20 })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  shortName?: string;

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;

  @ApiPropertyOptional({ description: 'Digits, spaces and + ( ) - .' })
  @IsOptional()
  @ValidateIf(filled)
  @Matches(/^[0-9+().\-\s]{6,20}$/, { message: 'phone is not valid' })
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf(filled)
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string;

  @ApiPropertyOptional({ description: 'http(s) address' })
  @IsOptional()
  @ValidateIf(filled)
  @Matches(/^https?:\/\/[^\s/$.?#][^\s]*$/i, {
    message: 'website must start with http:// or https://',
  })
  @MaxLength(200)
  website?: string;
}
