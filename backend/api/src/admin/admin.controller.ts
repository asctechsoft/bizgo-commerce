import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import type { AuthContext } from '../auth/auth.types';
import {
  CurrentAuth,
  Realm,
  RequestMeta,
  RequireFreshMfa,
  RequirePermissions,
} from '../auth/decorators';
import {
  AdminProductsQueryDto,
  CategoryCreateDto,
  CategoryUpdateDto,
  MediaOrderDto,
  MediaUpdateDto,
  ProductCreateDto,
  ProductDaysQueryDto,
  ProductStatusDto,
  ProductUpdateDto,
} from '../catalog/catalog.dto';
import { CatalogService } from '../catalog/catalog.service';
import { CategoriesAdminService } from '../catalog/categories-admin.service';
import { MEDIA_MAX_BYTES } from '../catalog/media.storage';
import { ProductAdminService } from '../catalog/product-admin.service';
import { AdminService } from './admin.service';
import { CustomersQueryDto, WholesaleToggleDto } from './customers.dto';
import { CustomersService } from './customers.service';
import { StaffCreateDto, StaffUpdateDto } from './staff.dto';
import { StaffService } from './staff.service';
import { StoreProfileDto } from './store-profile.dto';
import { StoreProfileService } from './store-profile.service';
import { ShippingSettingsService } from './shipping-settings.service';
import { GeocodeDto, ShippingSettingsDto } from './shipping-settings.dto';

type Meta = { ip: string | null; ua: string | null; requestId: string };
interface UploadedImage {
  buffer: Buffer;
  size: number;
}

class AuditQueryDto {
  @ApiPropertyOptional({ description: 'Return rows with id < before (cursor)' })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  before?: number;

  @ApiPropertyOptional({ default: 50, maximum: 200 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @ApiPropertyOptional({ example: 'user', description: 'Only rows about this kind of entity' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z_]{1,40}$/)
  entityType?: string;
}

/** Back-office (realm ADMIN). Every handler declares the permission it needs. */
@ApiTags('Admin Catalog')
@ApiBearerAuth()
@Realm('ADMIN')
@Controller('v1/admin')
export class AdminController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly admin: AdminService,
    private readonly productAdmin: ProductAdminService,
    private readonly categoriesAdmin: CategoriesAdminService,
    private readonly staff: StaffService,
    private readonly customers: CustomersService,
    private readonly storeProfile: StoreProfileService,
    private readonly shippingSettings: ShippingSettingsService,
  ) {}

  @Get('categories')
  @RequirePermissions('catalog:read:all')
  @ApiOperation({ summary: 'All categories incl. non-public' })
  categories() {
    return this.catalog.adminCategories();
  }

  @Post('categories')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Add a product category' })
  createCategory(
    @CurrentAuth() a: AuthContext,
    @Body() dto: CategoryCreateDto,
    @RequestMeta() m: Meta,
  ) {
    return this.categoriesAdmin.create(a.userId, dto, m.requestId);
  }

  @Patch('categories/:id')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Rename, reorder, show or hide a category (never deleted)' })
  updateCategory(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CategoryUpdateDto,
    @RequestMeta() m: Meta,
  ) {
    return this.categoriesAdmin.update(a.userId, id, dto, m.requestId);
  }

  @Post('products')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Add a product (starts DRAFT; add packaging variants and prices next)' })
  async createProduct(
    @CurrentAuth() a: AuthContext,
    @Body() dto: ProductCreateDto,
    @RequestMeta() m: Meta,
  ) {
    const id = await this.productAdmin.create(a.userId, dto, m.requestId);
    return this.catalog.adminProduct(id);
  }

  @Get('products')
  @RequirePermissions('catalog:read:all')
  @ApiOperation({ summary: 'All products in every status (82 DRAFT at start)' })
  products(@Query() q: AdminProductsQueryDto) {
    return this.catalog.adminProducts(q);
  }

  @Get('products/summary')
  @RequirePermissions('catalog:read:all')
  @ApiOperation({ summary: 'Counters for the product list header' })
  productsSummary() {
    return this.catalog.adminSummary();
  }

  @Get('products/:id')
  @RequirePermissions('catalog:read:all')
  product(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.catalog.adminProduct(id);
  }

  @Patch('products/:id')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Edit customer-facing name, note and category' })
  async updateProduct(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ProductUpdateDto,
    @RequestMeta() m: Meta,
  ) {
    await this.productAdmin.update(a.userId, id, dto, m.requestId);
    return this.catalog.adminProduct(id);
  }

  @Post('products/:id/status')
  @HttpCode(200)
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Pause, resume, archive or restore a product' })
  async productStatus(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ProductStatusDto,
    @RequestMeta() m: Meta,
  ) {
    await this.productAdmin.setStatus(a.userId, id, dto.status, m.requestId);
    return this.catalog.adminProduct(id);
  }

  @Get('products/:id/stats')
  @RequirePermissions('catalog:read:all', 'order:read:all')
  @ApiOperation({
    summary: 'Revenue and units sold for one product (excludes test/cancelled orders)',
  })
  productStats(@Param('id', new ParseUUIDPipe()) id: string, @Query() q: ProductDaysQueryDto) {
    return this.productAdmin.salesStats(id, q.days ?? 7);
  }

  @Get('products/:id/costs')
  @RequirePermissions('catalog:read:all', 'cost:read')
  @ApiOperation({ summary: 'Current supplier cost per SKU (cost:read only)' })
  productCosts(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.productAdmin.costs(id);
  }

  @Get('products/:id/history')
  @RequirePermissions('catalog:read:all')
  @ApiOperation({ summary: 'Change history of the product and its SKUs (whitelisted fields)' })
  productHistory(@Param('id', new ParseUUIDPipe()) id: string, @Query() q: AuditQueryDto) {
    return this.productAdmin.history(id, q.limit ?? 30);
  }

  @Post('products/:id/media')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Upload a product image (JPEG/PNG/WebP, max 5 MB, max 8 per product)' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MEDIA_MAX_BYTES, files: 1 } }))
  addMedia(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @UploadedFile() file: UploadedImage | undefined,
    @RequestMeta() m: Meta,
  ) {
    if (!file) throw new BadRequestException({ message: 'Thiếu tệp ảnh (trường "file").' });
    return this.productAdmin.addMedia(a.userId, id, file.buffer, m.requestId);
  }

  @Put('products/:id/media/order')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Set image order; the first image is the primary one' })
  reorderMedia(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: MediaOrderDto,
    @RequestMeta() m: Meta,
  ) {
    return this.productAdmin.reorderMedia(a.userId, id, dto.ids, m.requestId);
  }

  @Patch('products/:id/media/:mediaId')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Mark an image illustrative / verified real photo' })
  updateMedia(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
    @Body() dto: MediaUpdateDto,
    @RequestMeta() m: Meta,
  ) {
    return this.productAdmin.updateMedia(a.userId, id, mediaId, dto, m.requestId);
  }

  @Delete('products/:id/media/:mediaId')
  @HttpCode(200)
  @RequirePermissions('catalog:write')
  async removeMedia(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
    @RequestMeta() m: Meta,
  ) {
    await this.productAdmin.removeMedia(a.userId, id, mediaId, m.requestId);
    return { removed: true };
  }

  @ApiTags('Admin Customers')
  @Get('customers')
  @RequirePermissions('order:read:all')
  @ApiOperation({
    summary:
      'Registered customers with purchase status and account age (contacts masked without pii:read)',
  })
  listCustomers(@CurrentAuth() a: AuthContext, @Query() q: CustomersQueryDto) {
    return this.customers.list(
      { ...q, page: q.page ?? 1, limit: q.limit ?? 20 },
      { pii: a.permissions.has('pii:read') },
    );
  }

  @ApiTags('Admin Customers')
  @Get('customers/summary')
  @RequirePermissions('order:read:all')
  @ApiOperation({ summary: 'Customer counters: purchased / not purchased / new / established' })
  customersSummary() {
    return this.customers.summary();
  }

  @ApiTags('Admin Customers')
  @Get('customers/:id')
  @RequirePermissions('order:read:all')
  @ApiOperation({ summary: 'One customer with latest orders' })
  getCustomer(@CurrentAuth() a: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.customers.get(id, { pii: a.permissions.has('pii:read') });
  }

  @ApiTags('Admin Customers')
  @Post('customers/:id/wholesale')
  @RequirePermissions('wholesale:review')
  @ApiOperation({
    summary: 'Mark a customer as wholesale (or back to retail); audited, revokes sessions',
  })
  setCustomerWholesale(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: WholesaleToggleDto,
    @RequestMeta() m: Meta,
  ) {
    return this.customers.setWholesale(a.userId, id, dto.enabled, dto.reason, m.requestId);
  }

  @ApiTags('Admin System')
  @Get('audit')
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'Audit log (cursor pagination, newest first)' })
  audit(@Query() q: AuditQueryDto) {
    return this.admin.audit(q.before, q.limit ?? 50, q.entityType);
  }

  @ApiTags('Admin Users')
  @Get('users')
  @RequirePermissions('user:manage')
  @ApiOperation({ summary: 'Staff directory (e-mail, role, status, MFA and password state)' })
  users() {
    return this.staff.list();
  }

  @ApiTags('Admin Users')
  @Get('roles')
  @RequirePermissions('user:manage')
  @ApiOperation({ summary: 'Staff roles with the permissions the database grants them' })
  roles() {
    return this.staff.roles();
  }

  @ApiTags('Admin Users')
  @Post('users')
  @RequirePermissions('user:manage')
  @RequireFreshMfa(300)
  @ApiOperation({
    summary:
      'Create a staff account with a one-time temporary password (returned once, must be changed on first login)',
  })
  createUser(@CurrentAuth() a: AuthContext, @Body() dto: StaffCreateDto, @RequestMeta() m: Meta) {
    return this.staff.create(a, dto, m);
  }

  @ApiTags('Admin Users')
  @Patch('users/:id')
  @RequirePermissions('user:manage')
  @RequireFreshMfa(300)
  @ApiOperation({ summary: 'Rename a staff member or change their role (role needs role:manage)' })
  updateUser(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: StaffUpdateDto,
    @RequestMeta() m: Meta,
  ) {
    return this.staff.update(a, id, dto, m);
  }

  @ApiTags('Admin Users')
  @Post('users/:id/lock')
  @HttpCode(200)
  @RequirePermissions('user:manage')
  @RequireFreshMfa(300)
  @ApiOperation({ summary: 'Lock a staff account and sign it out everywhere' })
  lockUser(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @RequestMeta() m: Meta,
  ) {
    return this.staff.setStatus(a, id, 'SUSPENDED', m);
  }

  @ApiTags('Admin Users')
  @Post('users/:id/unlock')
  @HttpCode(200)
  @RequirePermissions('user:manage')
  @RequireFreshMfa(300)
  @ApiOperation({ summary: 'Unlock a locked staff account' })
  unlockUser(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @RequestMeta() m: Meta,
  ) {
    return this.staff.setStatus(a, id, 'ACTIVE', m);
  }

  @ApiTags('Admin Users')
  @Post('users/:id/reset-password')
  @HttpCode(200)
  @RequirePermissions('user:manage')
  @RequireFreshMfa(300)
  @ApiOperation({
    summary:
      'New one-time temporary password (returned once); signs the person out and forces a change',
  })
  resetUserPassword(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @RequestMeta() m: Meta,
  ) {
    return this.staff.resetPassword(a, id, m);
  }

  @ApiTags('Admin Settings')
  @Get('settings/store')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Shop profile as the owner entered it (empty until filled in)' })
  storeProfileGet() {
    return this.storeProfile.get();
  }

  @ApiTags('Admin Settings')
  @Put('settings/store')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Replace the shop profile; audited with the changed field names only' })
  storeProfileUpdate(
    @CurrentAuth() a: AuthContext,
    @Body() dto: StoreProfileDto,
    @RequestMeta() m: Meta,
  ) {
    return this.storeProfile.update(a, dto, m);
  }

  @ApiTags('Admin Settings')
  @Get('settings/shipping')
  @RequirePermissions('settings:write')
  @ApiOperation({
    summary: 'Distance shipping tariff as the owner entered it (empty until filled in)',
  })
  shippingSettingsGet() {
    return this.shippingSettings.get();
  }

  @ApiTags('Admin Settings')
  @Put('settings/shipping')
  @RequirePermissions('settings:write')
  @ApiOperation({
    summary: 'Replace the distance shipping tariff; audited with before/after of changed fields',
  })
  shippingSettingsUpdate(
    @CurrentAuth() a: AuthContext,
    @Body() dto: ShippingSettingsDto,
    @RequestMeta() m: Meta,
  ) {
    return this.shippingSettings.update(a, dto, m);
  }

  @ApiTags('Admin Settings')
  @Post('settings/shipping/locate')
  @HttpCode(200)
  @RequirePermissions('settings:write')
  @ApiOperation({
    summary:
      'Find a typed address on the map (point is null when unknown or no map service is set)',
  })
  shippingLocate(@Body() dto: GeocodeDto) {
    return this.shippingSettings.locate(dto.address);
  }

  @ApiTags('Admin Users')
  @Post('users/:id/reset-mfa')
  @HttpCode(200)
  @RequirePermissions('user:manage')
  @RequireFreshMfa(300)
  @ApiOperation({
    summary:
      'Remove a staff member authenticator and recovery codes; they sign out and enrol again at next login',
  })
  resetUserMfa(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @RequestMeta() m: Meta,
  ) {
    return this.staff.resetMfa(a, id, m);
  }
}
