import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { ROLE_CODES } from '@bizgo/shared';
import type { RoleCode } from '@bizgo/shared';

/** Roles an OWNER may hand out; customers register themselves. Validated again in the service. */
const STAFF_ROLES = ROLE_CODES.filter((r) => r !== 'CUSTOMER' && r !== 'WHOLESALE_CUSTOMER');

export class StaffCreateDto {
  @ApiProperty({ description: 'Sign-in e-mail (lower-cased by the server)' })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ minLength: 2, maxLength: 100 })
  @IsString()
  @Length(2, 100)
  displayName!: string;

  @ApiProperty({ enum: STAFF_ROLES })
  @IsIn(STAFF_ROLES)
  roleCode!: RoleCode;
}

export class StaffUpdateDto {
  @ApiPropertyOptional({ minLength: 2, maxLength: 100 })
  @IsOptional()
  @IsString()
  @Length(2, 100)
  displayName?: string;

  @ApiPropertyOptional({ enum: STAFF_ROLES, description: 'Needs role:manage' })
  @IsOptional()
  @IsIn(STAFF_ROLES)
  roleCode?: RoleCode;
}
