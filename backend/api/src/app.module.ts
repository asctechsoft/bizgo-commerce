import {
  DynamicModule,
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AdminController } from './admin/admin.controller';
import { AdminService } from './admin/admin.service';
import { CustomersService } from './admin/customers.service';
import { StaffService } from './admin/staff.service';
import { StoreProfileService } from './admin/store-profile.service';
import { ShippingSettingsService } from './admin/shipping-settings.service';
import { AuthModule } from './auth/auth.module';
import { CartService } from './commerce/cart.service';
import {
  AdminCommerceController,
  CartController,
  CheckoutController,
  GuestCartController,
  MeOrdersController,
  MeSupportController,
} from './commerce/commerce.controllers';
import { InventoryService } from './commerce/inventory.service';
import { OrderEventsService } from './commerce/order-events.service';
import { DashboardService } from './commerce/dashboard.service';
import { RevenueService } from './commerce/revenue.service';
import { OrdersService } from './commerce/orders.service';
import { SupportService } from './commerce/support.service';
import { QuoteService } from './commerce/quote.service';
import { DistanceService } from './commerce/distance.service';
import { SettingsService } from './commerce/settings.service';
import { CategoriesAdminService } from './catalog/categories-admin.service';
import { CarriersService } from './commerce/carriers.service';
import { VariantsAdminService } from './commerce/variants-admin.service';
import { PromotionsService } from './commerce/promotions.service';
import { WholesalePricesService } from './commerce/wholesale-prices.service';
import { CatalogController, MediaController } from './catalog/catalog.controller';
import { MediaStorage } from './catalog/media.storage';
import { ProductAdminService } from './catalog/product-admin.service';
import { AdminContentController, PublicContentController } from './content/content.controller';
import { ContentService } from './content/content.service';
import { CatalogService } from './catalog/catalog.service';
import { AllExceptionsFilter, EnvelopeInterceptor, RequestIdMiddleware } from './common/http';
import { APP_CONFIG, type AppConfig } from './config/env';
import {
  AdminFulfillmentController,
  FactoryController,
} from './fulfillment/fulfillment.controllers';
import { FulfillmentService } from './fulfillment/fulfillment.service';
import { HealthController } from './health/health.controller';
import { InfraModule } from './infra/infra.module';
import { MeController } from './me/me.controller';
import { MeService } from './me/me.service';

@Module({})
export class AppModule implements NestModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [InfraModule, AuthModule],
      controllers: [
        HealthController,
        CatalogController,
        MediaController,
        MeController,
        AdminController,
        CartController,
        GuestCartController,
        CheckoutController,
        MeOrdersController,
        MeSupportController,
        AdminCommerceController,
        AdminFulfillmentController,
        FactoryController,
        PublicContentController,
        AdminContentController,
      ],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        CatalogService,
        MediaStorage,
        ProductAdminService,
        MeService,
        AdminService,
        StaffService,
        StoreProfileService,
        ShippingSettingsService,
        CustomersService,
        SettingsService,
        InventoryService,
        QuoteService,
        DistanceService,
        CartService,
        OrdersService,
        FulfillmentService,
        DashboardService,
        RevenueService,
        OrderEventsService,
        SupportService,
        VariantsAdminService,
        WholesalePricesService,
        PromotionsService,
        CarriersService,
        CategoriesAdminService,
        ContentService,
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
        { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
      ],
      exports: [APP_CONFIG],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes({ path: '{*splat}', method: RequestMethod.ALL });
  }
}
