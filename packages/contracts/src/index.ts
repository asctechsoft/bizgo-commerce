/**
 * API contract types and a small fetch client shared by storefront, backoffice (and later mobile).
 * Shapes mirror backend/api DTOs (the OpenAPI document in docs/api/openapi.json is generated from the same
 * controllers). Response-schema generation from OpenAPI is planned once DTO responses are annotated (P2).
 */

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'OTP_DELIVERY_NOT_CONFIGURED'
  | 'OTP_INVALID'
  | 'OTP_EXPIRED'
  | 'OTP_LOCKED'
  | 'MFA_REQUIRED'
  | 'STEP_UP_REQUIRED'
  | 'CREDENTIALS_INVALID'
  | 'ACCOUNT_NOT_VERIFIED'
  | 'EMAIL_OR_PHONE_TAKEN'
  | 'INVALID_STATE_TRANSITION'
  | 'INTERNAL_ERROR'
  | (string & {});

export interface ApiErrorBody {
  code: ErrorCode;
  message: string;
  details: Array<Record<string, unknown>>;
  requestId: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
    this.name = 'ApiError';
  }
  get code(): ErrorCode {
    return this.body.code;
  }
}

/** Network failure / non-JSON response (distinct from a structured ApiError). */
export class NetworkError extends Error {
  constructor(message = 'Không thể kết nối tới máy chủ.') {
    super(message);
    this.name = 'NetworkError';
  }
}

export interface Envelope<T> {
  data: T;
  meta: { requestId: string; page?: number; limit?: number; total?: number };
}

export interface PublicCategory {
  id: string;
  slug: string;
  name: string;
  activeProductCount: number;
}

/** Card price summary; present only for a sellable item with a live retail price. */
export interface PublicProductPricing {
  /** Lowest live retail unit price (the charged price), integer VND. */
  fromVnd: number;
  /** Another variant is priced differently from the cheapest one: show "Từ …". */
  hasPriceRange: boolean;
  /** Staff-entered original price, struck through; null when none. Display only. */
  compareAtVnd: number | null;
  /** Whole percent off derived by the server (rounded down); null when none. */
  discountPercent: number | null;
  /** Pack label of the cheapest variant. */
  unitLabel: string;
}

export interface PublicProduct {
  id: string;
  slug: string;
  name: string;
  sellable: boolean;
  category: { slug: string; name: string };
  image: { url: string; isIllustrative: boolean } | null;
  pricing: PublicProductPricing | null;
  inStock: boolean;
  /** One-tap add of the advertised (cheapest priced) variant when it is in stock; null = not buyable from the card. */
  quickAdd: { variantId: string; quantity: number; packLabel: string } | null;
}

export interface PublicVariant {
  id: string;
  sku: string;
  packLabel: string;
  netWeightG: number | null;
  storageClass: string | null;
  minQty: number;
  maxQty: number | null;
  quantityStep: number;
  unitPriceVnd: number | null;
  compareAtVnd: number | null;
  discountPercent: number | null;
  isTest: boolean;
  inStock: boolean;
}

export interface PublicProductDetail extends PublicProduct {
  referenceCode: string;
  note: string | null;
  variants: PublicVariant[];
}

export type Realm = 'CUSTOMER' | 'ADMIN' | 'FACTORY';

export interface SessionSummary {
  user: {
    id: string;
    displayName: string;
    roles: string[];
    realm: Realm;
    /** Temporary password in use: send the person to the change-password screen before anything else. */
    mustChangePassword: boolean;
  };
  mfa: { required: boolean; enrolled: boolean; verified: boolean };
}

/** What `GET /v1/auth/session` returns: adds the permission codes the person's roles grant (UX only). */
/** State of a self-service second-factor recovery request (ADR-0031). */
export interface MfaRecoveryStatus {
  state: 'WAITING' | 'READY' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED' | 'INVALID';
  readyAt: string | null;
  expiresAt: string | null;
}

export interface SessionView extends SessionSummary {
  permissions: string[];
}

/** One audit row (who did what to which entity). Needs audit:read. */
export interface AuditEntry {
  id: number;
  occurredAt: string;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string;
  requestId: string | null;
  reason: string | null;
}

export interface AuditPage {
  items: AuditEntry[];
  nextBefore: number | null;
}

/** Back-office staff roles an OWNER can hand out (ADR-0019). */
export type StaffRoleCode =
  | 'OWNER'
  | 'SALES_CS'
  | 'ACCOUNTANT'
  | 'WAREHOUSE'
  | 'FACTORY_MANAGER'
  | 'FACTORY_STAFF';

export interface StoreProfile {
  name: string;
  shortName: string;
  description: string;
  phone: string;
  email: string;
  address: string;
  website: string;
}

/** Owner's distance shipping tariff (ADR-0033). Nothing is preset: every figure is typed by the owner. */
export interface ShippingSettings {
  enabled: boolean;
  originAddress: string;
  originLat: number | null;
  originLng: number | null;
  baseFeeVnd: number | null;
  perKmVnd: number | null;
  maxKm: number | null;
  freeOverVnd: number | null;
  freeKmOverVnd: number | null;
  freeKm: number | null;
  /** Switched on AND complete: only then are fees computed. */
  active: boolean;
  /** Map service for distance lookups; `none` = straight line from pinned addresses only. */
  geoProvider: 'none' | 'osm' | 'goong';
}

export type ShippingSettingsInput = Omit<ShippingSettings, 'active' | 'geoProvider'>;

export interface StaffUser {
  id: string;
  email: string | null;
  displayName: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION' | string;
  role: StaffRoleCode | null;
  roles: string[];
  realms: string[];
  lastLoginAt: string | null;
  createdAt: string;
  mustChangePassword: boolean;
  mfaEnrolled: boolean;
}

export interface StaffRoleInfo {
  code: StaffRoleCode;
  realm: Realm;
  mfaRequired: boolean;
  permissions: string[];
}

export interface StaffCreateInput {
  email: string;
  displayName: string;
  roleCode: StaffRoleCode;
}

export interface LoginResponse extends SessionSummary {
  csrfToken: string;
  expiresAt: string;
}

export interface AdminProduct {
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
  media: AdminMedia[];
  aliases: string[];
  variantCount: number;
  priceFromVnd: number | null;
  priceToVnd: number | null;
  availableQty: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminMedia {
  id: string;
  url: string;
  isIllustrative: boolean;
  verified: boolean;
  sortOrder: number;
}

export interface AdminProductSummary {
  total: number;
  active: number;
  draft: number;
  other: number;
  outOfStock: number;
  withoutImage: number;
}

export interface ProductSalesStats {
  days: number;
  revenueVnd: number;
  previousRevenueVnd: number;
  quantity: number;
  previousQuantity: number;
}

export interface ProductHistoryEntry {
  id: string;
  at: string;
  actor: string | null;
  action: string;
  target: { type: 'product' | 'variant'; label: string };
  changes: { field: string; before: unknown; after: unknown }[];
}

export interface ProductUpdateInput {
  displayName?: string;
  displayNote?: string;
}

export type ProductTransition = 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ARCHIVED';

export interface AdminCategory {
  id: string;
  slug: string;
  sourceName: string;
  displayName: string;
  sortOrder: number;
  status: string;
  productCount: number;
}

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

export interface Address {
  id: string;
  receiverName: string;
  phone: string;
  province: string;
  district: string;
  ward: string;
  detail: string;
  /** Name the customer gave the place ("Nhà", "Cửa hàng"). */
  label: string | null;
  /** Building / apartment / extra locating text. */
  building: string | null;
  /** Instructions for the carrier. */
  deliveryNote: string | null;
  allowCall: boolean;
  /** Pin chosen on the map; both set or both null. */
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
}

export type AddressInput = Pick<
  Address,
  'receiverName' | 'phone' | 'province' | 'district' | 'ward' | 'detail'
> &
  Partial<
    Pick<
      Address,
      'label' | 'building' | 'deliveryNote' | 'allowCall' | 'latitude' | 'longitude' | 'isDefault'
    >
  >;

export interface CartItem {
  id: string;
  variantId: string;
  sku: string;
  name: string;
  packLabel: string;
  imageUrl: string | null;
  quantity: number;
  unitPriceVnd: number | null;
  available: boolean;
}

export interface Cart {
  items: CartItem[];
  note: 'ESTIMATE_ONLY';
}

/** One browser-held guest cart line (the server prices it; see ADR-0032). */
export interface CartLine {
  variantId: string;
  quantity: number;
}

/** Priced view of a guest cart; `missingVariantIds` are lines the catalogue no longer sells. */
export interface CartPreview extends Cart {
  missingVariantIds: string[];
}

export interface CartMergeResult {
  cart: Cart;
  merged: number;
  skipped: { variantId: string; message: string }[];
}

export interface QuoteBlocker {
  code: ErrorCode;
  variantId?: string;
  message: string;
}

export interface CheckoutQuote {
  quoteId: string;
  version: number;
  expiresAt: string;
  currency: 'VND';
  lines: {
    variantId: string;
    sku: string;
    name: string;
    packLabel: string;
    quantity: number;
    unitPriceVnd: number | null;
    lineTotalVnd: number | null;
  }[];
  subtotalVnd: number | null;
  /** Promotion discount the server applied (0 when none). */
  discountVnd: number;
  promoCode: string | null;
  shippingFeeVnd: number | null;
  shippingNote: 'MANUAL_QUOTE' | null;
  /** Distance behind an automatic fee (ADR-0033); null for a manual quote. */
  shippingDistanceM: number | null;
  /** Whole kilometres billed (distance rounded up, minimum 1). */
  shippingBilledKm: number | null;
  /** ROAD = measured on the road network; STRAIGHT_LINE = fallback, shorter than the real road. */
  shippingDistanceSource: 'ROAD' | 'STRAIGHT_LINE' | null;
  /** true = delivery point was looked up from the typed address (no pin): an estimate. */
  shippingEstimated: boolean | null;
  /** Why the fee stayed a manual quote although automatic fees are on. */
  shippingReason: 'NO_LOCATION' | 'TOO_FAR' | null;
  totalVnd: number | null;
  canPlaceOrder: boolean;
  blockers: QuoteBlocker[];
}

export type OrderStatus =
  | 'PENDING_CONFIRMATION'
  | 'CONFIRMED'
  | 'PACKING'
  | 'READY_TO_SHIP'
  | 'PARTIALLY_SHIPPED'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'ON_HOLD'
  | 'CANCEL_REQUESTED'
  | 'CANCELLED'
  | 'RETURN_REQUESTED'
  | 'RETURNED'
  | 'FAILED'
  | 'DRAFT';

export type OrderGroup =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'shipping'
  | 'delivered'
  | 'cancelled'
  | 'other';

export interface OrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: string;
  paymentMethod: 'COD' | 'BANK_TRANSFER';
  totalVnd: number;
  shippingFeeVnd: number | null;
  shippingNote: 'MANUAL_QUOTE' | null;
  /** Distance behind an automatic fee (ADR-0033); null for a manual quote. */
  shippingDistanceM: number | null;
  /** Whole kilometres billed (distance rounded up, minimum 1). */
  shippingBilledKm: number | null;
  /** ROAD = measured on the road network; STRAIGHT_LINE = fallback, shorter than the real road. */
  shippingDistanceSource: 'ROAD' | 'STRAIGHT_LINE' | null;
  /** true = delivery point was looked up from the typed address (no pin): an estimate. */
  shippingEstimated: boolean | null;
  isTest: boolean;
  createdAt: string;
}

export interface OrderListItem extends OrderSummary {
  group: OrderGroup;
  itemCount: number;
  preview: { name: string; packLabel: string; quantity: number; imageUrl: string | null }[];
  moreItems: number;
}

export type OrderSummaryCounts = Record<OrderGroup | 'all', number>;

export interface OrderTimelineEvent {
  from: OrderStatus | null;
  to: OrderStatus;
  at: string;
  by: 'CUSTOMER' | 'STAFF' | 'SYSTEM';
  reasonCode: string | null;
}

export interface OrderDetail extends OrderSummary {
  group: OrderGroup;
  subtotalVnd: number;
  discountVnd: number;
  shipAddress: {
    receiverName?: string;
    phone?: string;
    province?: string;
    district?: string;
    ward?: string;
    detail?: string;
  };
  items: {
    id: string;
    sku: string;
    name: string;
    packLabel: string;
    quantity: number;
    unitPriceVnd: number;
    lineTotalVnd: number;
    imageUrl: string | null;
  }[];
  payment: { method: string; status: string; updatedAt: string };
  shipment: {
    carrier: string;
    trackingCode: string;
    shippedAt: string;
    deliveredAt: string | null;
  } | null;
  cancel: {
    status: 'CANCELLED' | 'CANCEL_REQUESTED';
    by: 'CUSTOMER' | 'STAFF' | 'SYSTEM';
    reasonCode: string | null;
    at: string;
  } | null;
  timeline: OrderTimelineEvent[];
  actions: { cancel: 'CANCEL' | 'REQUEST_CANCEL' | null; reorder: boolean; support: boolean };
}

export type SupportType = 'WRONG_ITEM' | 'MISSING_ITEM' | 'DAMAGED' | 'RETURN_EXCHANGE' | 'OTHER';
export type SupportStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';

export interface SupportRequest {
  id: string;
  orderId: string;
  orderNumber: string;
  type: SupportType;
  status: SupportStatus;
  description: string;
  orderItems: { id: string; name: string; packLabel: string; quantity: number }[];
  createdAt: string;
  updatedAt: string;
  messages: { id: string; from: 'CUSTOMER' | 'STAFF'; body: string; at: string }[];
  customerName?: string;
}

export type LiveEvent = {
  type: 'order' | 'support' | 'ping';
  data: { orderId?: string; status?: OrderStatus; supportId?: string; at: string };
};

export interface AdminVariant {
  id: string;
  productId: string;
  sku: string;
  packLabel: string;
  sellableUnit: string;
  netWeightG: number | null;
  storageClass: string | null;
  minQty: number;
  maxQty: number | null;
  quantityStep: number;
  status: string;
  isTest: boolean;
  priceVnd: number | null;
  /** Original price shown struck through on the storefront; null when none. */
  compareAtVnd: number | null;
  discountPercent: number | null;
  availableQty: number;
}

export interface VariantCreateInput {
  productId: string;
  sku: string;
  packLabel: string;
  sellableUnit: string;
  netWeightG?: number;
  storageClass?: 'DRY' | 'AMBIENT' | 'CHILLED' | 'FROZEN' | 'FRAGILE';
  minQty?: number;
  maxQty?: number;
  quantityStep?: number;
  manufacturer?: string;
  responsibleEntity?: string;
  shelfLifeDays?: number;
}

export interface GateItem {
  item: string;
  ok: boolean;
  message: string;
}

export interface InventoryRow {
  warehouseId: string;
  warehouseCode: string;
  variantId: string;
  sku: string;
  onHand: number;
  reserved: number;
  quarantined: number;
  available: number;
}

export interface AdminOrderSummary extends OrderSummary {
  userId: string;
}

export type AdminOrderTab =
  | 'pending'
  | 'processing'
  | 'shipping'
  | 'delivered'
  | 'cancelled'
  | 'other';

/** Row of the back-office order list. Phone is masked unless the caller holds pii:read. */
/** A shipping partner the owner configured. Rows are deactivated, never deleted. */
export interface Carrier {
  id: string;
  name: string;
  phone: string | null;
  note: string | null;
  isActive: boolean;
  /** Shipments already handed to this carrier. */
  shipmentCount: number;
}

export interface CarrierInput {
  name?: string;
  phone?: string | null;
  note?: string | null;
  isActive?: boolean;
}

export interface AdminOrderListItem extends OrderListItem {
  userId: string;
  contact: { name: string | null; phone: string | null };
}

export type AdminOrdersSummary = Record<AdminOrderTab | 'all', number> & {
  created: { days: number; current: number; previous: number };
};

export interface AdminOrdersQuery {
  tab?: AdminOrderTab;
  status?: string;
  payment?: 'COD' | 'BANK_TRANSFER' | 'PAID' | 'UNPAID';
  /** YYYY-MM-DD, Vietnam time, inclusive */
  from?: string;
  to?: string;
  search?: string;
  sort?: 'newest' | 'oldest';
  page?: number;
  limit?: number;
}

export interface AdminOrderDetail extends OrderDetail {
  contact?: { name?: string; phone?: string | null };
  /** Present only when the caller holds margin:read. */
  financial?: {
    revenueNetVnd: number;
    costSnapshotVnd: number | null;
    expectedMarginVnd: number | null;
  };
}

// ───────────────────────────── Back-office customers ─────────────────────────────

export type CustomerTab = 'all' | 'purchased' | 'not_purchased' | 'new' | 'established';
export type CustomerType = 'RETAIL' | 'WHOLESALE';

/** Registered customer. Email/phone are masked unless the caller holds pii:read. */
export interface CustomerListItem {
  id: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  customerType: CustomerType;
  status: 'ACTIVE' | 'SUSPENDED';
  registeredAt: string;
  lastLoginAt: string | null;
  /** Orders that count as sales (not draft/cancelled/failed/returned, not test). */
  orderCount: number;
  totalSpentVnd: number;
  lastOrderAt: string | null;
  purchased: boolean;
  /** Registered within the last `CustomerSummary.newDays` days. */
  isNew: boolean;
}

export interface CustomerOrder {
  id: string;
  orderNumber: string;
  status: string;
  totalVnd: number;
  createdAt: string;
  isTest: boolean;
}

export interface CustomerDetail extends CustomerListItem {
  recentOrders: CustomerOrder[];
}

export interface CustomerSummary {
  total: number;
  purchased: number;
  notPurchased: number;
  newCustomers: number;
  newCustomersPrevious: number;
  established: number;
  wholesale: number;
  newDays: number;
}

export interface CustomersQuery {
  tab?: CustomerTab;
  type?: CustomerType;
  search?: string;
  sort?: 'newest' | 'oldest';
  page?: number;
  limit?: number;
}

// ───────────────────────────── Back-office overview (read-only aggregates) ─────────────────────────────

export interface DashboardSalesDay {
  /** Vietnamese calendar day, YYYY-MM-DD. */
  date: string;
  orders: number;
  totalVnd: number;
}

/** Placed order totals, excluding test, draft, cancelled, failed and returned orders. */
export interface DashboardSales {
  days: DashboardSalesDay[];
  orderCount: number;
  totalVnd: number;
  /** Same-length window right before `days`. */
  previousTotalVnd: number;
}

export interface DashboardTopProduct {
  productId: string;
  name: string;
  quantity: number;
  revenueVnd: number;
}

// ───────────────────────────── Revenue & profit report (read-only) ─────────────────────────────

export type RevenueChannel = 'RETAIL' | 'WHOLESALE';

export interface RevenueSummary {
  /** Net revenue: subtotal minus discount (shipping fee is pass-through). */
  revenueVnd: number;
  orders: number;
  avgOrderVnd: number;
  /** null = no cost known, or the caller lacks margin:read. */
  grossProfitVnd: number | null;
  marginPct: number | null;
  /** Orders that have a cost snapshot; profit covers only these. */
  costedOrders: number;
}

export interface RevenueDay {
  /** Vietnamese calendar day, YYYY-MM-DD. */
  date: string;
  orders: number;
  revenueVnd: number;
  costVnd: number | null;
  profitVnd: number | null;
  marginPct: number | null;
}

export interface RevenueCategory {
  categoryId: string;
  name: string;
  revenueVnd: number;
}

export interface RevenueTopProduct {
  productId: string;
  name: string;
  revenueVnd: number;
  profitVnd: number | null;
  marginPct: number | null;
}

export interface RevenueReport {
  from: string;
  to: string;
  days: number;
  channel: RevenueChannel | null;
  /** false = caller lacks margin:read, every cost/profit/margin field is null. */
  profitVisible: boolean;
  current: RevenueSummary;
  /** Window of the same length right before `from`. */
  previous: RevenueSummary;
  series: RevenueDay[];
  byCategory: RevenueCategory[];
  topProducts: RevenueTopProduct[];
  deductions: {
    costOfGoodsVnd: number | null;
    discountVnd: number;
    returnsVnd: number;
    returnedOrders: number;
  };
}

export interface RevenueReportQuery {
  from?: string;
  to?: string;
  channel?: RevenueChannel;
}

export type WholesaleRuleState = 'LIVE' | 'SCHEDULED' | 'ENDED';

export interface WholesalePrice {
  id: string;
  variantId: string;
  sku: string;
  productName: string;
  packLabel: string;
  minQty: number;
  unitPriceVnd: number;
  /** Retail price in force at this quantity; null = no retail price. */
  retailPriceVnd: number | null;
  validFrom: string;
  validTo: string | null;
  state: WholesaleRuleState;
}

export interface WholesalePricesQuery {
  q?: string;
  state?: WholesaleRuleState;
  limit?: number;
}

export type PromotionState = 'LIVE' | 'SCHEDULED' | 'ENDED' | 'PAUSED' | 'EXHAUSTED';

export interface Promotion {
  id: string;
  code: string;
  name: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  minSubtotalVnd: number | null;
  maxDiscountVnd: number | null;
  usageLimit: number | null;
  usedCount: number;
  perUserLimit: number;
  validFrom: string;
  validTo: string | null;
  state: PromotionState;
  /** Sum of the discounts given through this code. */
  discountedVnd: number;
}

export interface PromotionInput {
  code: string;
  name: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  minSubtotalVnd?: number;
  maxDiscountVnd?: number;
  usageLimit?: number;
  perUserLimit?: number;
  validFrom?: string;
  validTo?: string;
}

// ───────────────────────────── Partner factory jobs (M013, ADR-0034) ─────────────────────────────

export type FactoryJobStatus =
  | 'QUEUED'
  | 'ACCEPTED'
  | 'STOCK_CONFIRMED'
  | 'PACKING'
  | 'READY_FOR_HANDOVER'
  | 'HANDED_OVER'
  | 'BLOCKED'
  | 'REJECTED'
  | 'CANCELLED';

export type FactoryJobAction =
  | 'ACCEPT'
  | 'REJECT'
  | 'CONFIRM_STOCK'
  | 'BLOCK'
  | 'START_PACKING'
  | 'MARK_READY';

/** Path segment of each factory action (POST /v1/factory/jobs/:id/<segment>). */
export const FACTORY_ACTION_PATH: Record<FactoryJobAction, string> = {
  ACCEPT: 'accept',
  REJECT: 'reject',
  CONFIRM_STOCK: 'stock-confirm',
  BLOCK: 'block',
  START_PACKING: 'start-packing',
  MARK_READY: 'ready',
};

export const FACTORY_REJECT_REASONS = [
  'CAPACITY',
  'OUT_OF_STOCK',
  'OUT_OF_SCOPE',
  'OTHER',
] as const;
export const FACTORY_BLOCK_REASONS = ['SHORTAGE', 'QUALITY_HOLD', 'OTHER'] as const;

/** What a factory user sees: no price, discount, total, payment, cost, margin or customer e-mail. */
export interface FactoryJob {
  id: string;
  jobCode: string;
  orderRef: string;
  status: FactoryJobStatus;
  slaDueAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: {
    sku: string;
    name: string;
    packLabel: string;
    quantity: number;
    storageClass: string | null;
  }[];
  reason: { code: string; note: string | null } | null;
  shipLabel: { receiverName: string; phone: string; addressLines: string[] } | null;
  actions: (FactoryJobAction | 'HAND_OVER' | 'CANCEL' | 'RESUME')[];
  frozen: boolean;
  timeline: { from: FactoryJobStatus | null; to: FactoryJobStatus; at: string }[];
}

export interface FactoryJobListItem {
  id: string;
  jobCode: string;
  orderRef: string;
  status: FactoryJobStatus;
  itemCount: number;
  units: number;
  createdAt: string;
  updatedAt: string;
}

export interface FactoryJobsQuery {
  status?: FactoryJobStatus;
  open?: boolean;
  page?: number;
  limit?: number;
}

export interface AdminFactory {
  id: string;
  code: string;
  name: string;
  warehouseId: string;
  warehouseName: string;
  isActive: boolean;
  users: { userId: string; displayName: string; roles: string[] }[];
}

export interface AdminFulfillmentJob {
  id: string;
  jobCode: string;
  orderId: string;
  orderNumber: string;
  factoryId: string;
  factoryName: string;
  status: FactoryJobStatus;
  reasonCode: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  timeline: {
    from: FactoryJobStatus | null;
    to: FactoryJobStatus;
    at: string;
    reasonCode: string | null;
    note: string | null;
  }[];
}

export type AdminOrderAction =
  | 'confirm'
  | 'hold'
  | 'resume'
  | 'cancel'
  | 'reject-cancel'
  | 'pack'
  | 'ready'
  | 'ship'
  | 'deliver'
  | 'complete';

// ───────────────────────────── Content & inquiries (M004) ─────────────────────────────

export type ArticleCategory = 'RECIPE' | 'INGREDIENT' | 'BUSINESS' | 'STORAGE' | 'WHOLESALE';
export type ArticleStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface ArticleSummary {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  category: ArticleCategory;
  coverImage: string | null;
  featured: boolean;
  readMinutes: number;
  publishedAt: string | null;
}
export interface ArticleDetail extends ArticleSummary {
  body: string;
  related: ArticleSummary[];
}
export interface AdminArticle extends ArticleSummary {
  status: ArticleStatus;
  body: string;
  createdAt: string;
  updatedAt: string;
}
export interface ArticleInput {
  title: string;
  slug?: string;
  excerpt: string;
  body: string;
  category: ArticleCategory;
  coverImage?: string | null;
  featured?: boolean;
}

export interface SiteInfo {
  contact: {
    hotline: string | null;
    email: string | null;
    hours: string | null;
    address: string | null;
    addressNote: string | null;
    social: {
      facebook: string | null;
      zalo: string | null;
      youtube: string | null;
      tiktok: string | null;
    };
  };
  wholesaleTiers: {
    key: string;
    name: string;
    audience: string;
    discountPercent: number;
    minMonthlyVnd: number;
    perks: string[];
    popular: boolean;
  }[];
  guideTips: string[];
}

export type InquiryKind = 'QUOTE' | 'CONTACT' | 'NEWSLETTER';
export type InquiryStatus = 'NEW' | 'IN_PROGRESS' | 'DONE' | 'SPAM';
export interface InquiryInput {
  kind: InquiryKind;
  fullName?: string;
  phone?: string;
  email?: string;
  businessType?: string;
  province?: string;
  topic?: string;
  message?: string;
  consent: boolean;
  /** Honeypot: must stay empty. */
  website?: string;
}
export interface AdminInquiry {
  id: string;
  kind: InquiryKind;
  status: InquiryStatus;
  fullName: string | null;
  phone: string | null;
  email: string | null;
  businessType: string | null;
  province: string | null;
  topic: string | null;
  message: string | null;
  createdAt: string;
  updatedAt: string;
  /** Last staff member who changed the status; null = untouched. */
  handledByName: string | null;
}

export interface InquiriesQuery {
  kind?: InquiryKind;
  status?: InquiryStatus;
  search?: string;
  /** YYYY-MM-DD, Vietnam time */
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface InquiriesSummary {
  NEW: number;
  IN_PROGRESS: number;
  DONE: number;
  SPAM: number;
  total: number;
}

export interface ClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  /** Called to attach headers (e.g. CSRF token) for browser requests. */
  getCsrfToken?: () => string | null;
  /** Browser clients send cookies; server components usually do not. */
  credentials?: RequestCredentials;
  /** Extra headers (e.g. forward cookies during SSR). */
  headers?: Record<string, string>;
  cache?: RequestCache;
  /** Realm hint (X-Realm) for multi-realm endpoints such as /auth/session. */
  realm?: Realm;
  next?: { revalidate?: number | false; tags?: string[] };
  /**
   * Browser clients: when a call answers 401 UNAUTHENTICATED (the 15-minute access cookie expired), rotate the
   * refresh cookie once (shared by all concurrent calls) and retry. Needs `realm`. A refresh that fails leaves
   * the original 401 for the caller, which sends the user to the login page.
   */
  autoRefresh?: boolean;
}

export function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

export function createApiClient(opts: ClientOptions) {
  const f = opts.fetchImpl ?? fetch;

  let refreshing: Promise<boolean> | null = null;
  /** One refresh at a time: the refresh token rotates, so two parallel calls would trip reuse detection. */
  function refreshSession(): Promise<boolean> {
    refreshing ??= (async () => {
      try {
        const res = await f(`${opts.baseUrl}/v1/auth/refresh`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            ...(opts.realm ? { 'X-Realm': opts.realm } : {}),
          },
          credentials: opts.credentials ?? 'omit',
          body: JSON.stringify(opts.realm ? { realm: opts.realm } : {}),
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        // let calls that were already waiting share this outcome, then allow a later refresh
        setTimeout(() => {
          refreshing = null;
        }, 0);
      }
    })();
    return refreshing;
  }

  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
    retried = false,
  ): Promise<Envelope<T>> {
    const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
    if (opts.realm) headers['X-Realm'] = opts.realm;
    if (extraHeaders) Object.assign(headers, extraHeaders);
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    // multipart: the runtime must set the boundary itself, so no Content-Type here
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') {
      const csrf = opts.getCsrfToken?.();
      if (csrf) headers['X-CSRF-Token'] = csrf;
    }
    let res: Response;
    try {
      res = await f(`${opts.baseUrl}${path}`, {
        method,
        headers,
        credentials: opts.credentials ?? 'omit',
        cache: opts.cache,
        ...(opts.next ? { next: opts.next } : {}),
        ...(body !== undefined ? { body: isForm ? (body as FormData) : JSON.stringify(body) } : {}),
      } as RequestInit);
    } catch {
      throw new NetworkError();
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new NetworkError('Máy chủ trả về dữ liệu không hợp lệ.');
    }
    if (!res.ok) {
      const b = json as Partial<ApiErrorBody>;
      if (
        res.status === 401 &&
        b.code === 'UNAUTHENTICATED' &&
        opts.autoRefresh &&
        opts.realm &&
        !retried &&
        !path.startsWith('/v1/auth/login') &&
        !path.startsWith('/v1/auth/refresh') &&
        !path.startsWith('/v1/auth/logout')
      ) {
        if (await refreshSession()) return request<T>(method, path, body, extraHeaders, true);
      }
      throw new ApiError(res.status, {
        code: b.code ?? 'INTERNAL_ERROR',
        message: b.message ?? 'Đã có lỗi xảy ra.',
        details: b.details ?? [],
        requestId: b.requestId ?? '',
      });
    }
    return json as Envelope<T>;
  }

  const page = <T>(env: Envelope<T[]>): Page<T> => ({
    items: env.data,
    page: env.meta.page ?? 1,
    limit: env.meta.limit ?? env.data.length,
    total: env.meta.total ?? env.data.length,
  });

  return {
    request,
    catalog: {
      categories: async () => (await request<PublicCategory[]>('GET', '/v1/categories')).data,
      products: async (q: {
        category?: string;
        search?: string;
        sort?: string;
        page?: number;
        limit?: number;
      }) => page(await request<PublicProduct[]>('GET', `/v1/products${buildQuery(q)}`)),
      product: async (slug: string) =>
        (await request<PublicProductDetail>('GET', `/v1/products/${encodeURIComponent(slug)}`))
          .data,
    },
    content: {
      articles: async (
        q: { category?: ArticleCategory; featured?: boolean; page?: number; limit?: number } = {},
      ) =>
        page(
          await request<ArticleSummary[]>(
            'GET',
            `/v1/articles${buildQuery({ ...q, featured: q.featured ? 'true' : undefined })}`,
          ),
        ),
      article: async (slug: string) =>
        (await request<ArticleDetail>('GET', `/v1/articles/${encodeURIComponent(slug)}`)).data,
      siteInfo: async () => (await request<SiteInfo>('GET', '/v1/site/info')).data,
      inquire: async (b: InquiryInput) =>
        (await request<{ accepted: true }>('POST', '/v1/inquiries', b)).data,
    },
    auth: {
      register: async (b: {
        identity: string;
        password: string;
        displayName: string;
        acceptTerms: boolean;
      }) =>
        (
          await request<{ requiresVerification: true; target: string; resendAfterSec: number }>(
            'POST',
            '/v1/auth/register',
            b,
          )
        ).data,
      verifyOtp: async (b: { identity: string; code: string }) =>
        (
          await request<{ verified: true }>('POST', '/v1/auth/otp/verify', {
            ...b,
            purpose: 'REGISTER_VERIFY',
          })
        ).data,
      resendOtp: async (b: { identity: string }) =>
        (
          await request<{ sent: true; resendAfterSec: number }>('POST', '/v1/auth/otp/resend', {
            ...b,
            purpose: 'REGISTER_VERIFY',
          })
        ).data,
      login: async (b: { identity: string; password: string; realm?: Realm }) =>
        (await request<LoginResponse>('POST', '/v1/auth/login', b)).data,
      /** Customer sign-in/sign-up with a Firebase (Google) ID token; the API verifies it server-side. */
      firebase: async (b: { idToken: string; acceptTerms?: boolean }) =>
        (await request<LoginResponse>('POST', '/v1/auth/firebase', b)).data,
      logout: async () => (await request<{ loggedOut: true }>('POST', '/v1/auth/logout')).data,
      session: async () => (await request<SessionView>('GET', '/v1/auth/session')).data,
      forgotPassword: async (b: { identity: string }) =>
        (await request<{ accepted: true }>('POST', '/v1/auth/password/forgot', b)).data,
      resetPassword: async (b: { token: string; newPassword: string; mfaCode?: string }) =>
        (await request<{ reset: true }>('POST', '/v1/auth/password/reset', b)).data,
      mfaRecoveryRequest: async (b: { identity: string; password: string }) =>
        (await request<{ accepted: true }>('POST', '/v1/auth/mfa/recovery/request', b)).data,
      mfaRecoveryStatus: async (b: { token: string }) =>
        (await request<MfaRecoveryStatus>('POST', '/v1/auth/mfa/recovery/status', b)).data,
      mfaRecoveryCancel: async (b: { token: string }) =>
        (await request<{ cancelled: true }>('POST', '/v1/auth/mfa/recovery/cancel', b)).data,
      mfaRecoveryComplete: async (b: { token: string; password: string }) =>
        (await request<{ reset: true }>('POST', '/v1/auth/mfa/recovery/complete', b)).data,
      changePassword: async (b: { currentPassword: string; newPassword: string }) =>
        (await request<{ changed: true }>('POST', '/v1/auth/password/change', b)).data,
      mfaEnroll: async () =>
        (await request<{ secret: string; otpauthUrl: string }>('POST', '/v1/auth/mfa/enroll')).data,
      mfaVerify: async (code: string) =>
        (
          await request<{ verified: true; verifiedAt: string; recoveryCodes?: string[] }>(
            'POST',
            '/v1/auth/mfa/verify',
            { code },
          )
        ).data,
    },
    addresses: {
      list: async () => (await request<Address[]>('GET', '/v1/me/addresses')).data,
      create: async (b: AddressInput) =>
        (await request<Address>('POST', '/v1/me/addresses', b)).data,
      update: async (id: string, b: Partial<AddressInput>) =>
        (await request<Address>('PATCH', `/v1/me/addresses/${id}`, b)).data,
      remove: async (id: string) =>
        (await request<{ deleted: true }>('DELETE', `/v1/me/addresses/${id}`)).data,
    },
    cart: {
      get: async () => (await request<Cart>('GET', '/v1/cart')).data,
      add: async (variantId: string, quantity: number) =>
        (await request<Cart>('POST', '/v1/cart/items', { variantId, quantity })).data,
      setQuantity: async (itemId: string, quantity: number) =>
        (await request<Cart>('PATCH', `/v1/cart/items/${itemId}`, { quantity })).data,
      remove: async (itemId: string) =>
        (await request<Cart>('DELETE', `/v1/cart/items/${itemId}`)).data,
      /** Public: price + stock-check guest lines held in the browser. Stores nothing. */
      preview: async (lines: CartLine[]) =>
        (await request<CartPreview>('POST', '/v1/guest-cart/preview', { lines })).data,
      /** Signed-in: fold guest lines into the server cart. One key per merge attempt. */
      merge: async (lines: CartLine[], idempotencyKey: string) =>
        (
          await request<CartMergeResult>(
            'POST',
            '/v1/cart/merge',
            { lines },
            {
              'Idempotency-Key': idempotencyKey,
            },
          )
        ).data,
    },
    checkout: {
      quote: async (b: {
        addressId?: string;
        items?: { variantId: string; quantity: number }[];
        promoCode?: string;
      }) => (await request<CheckoutQuote>('POST', '/v1/checkout/quote', b)).data,
      /** `idempotencyKey` must be generated ONCE per user attempt and reused on retries. */
      placeOrder: async (
        b: {
          checkoutQuoteId: string;
          acceptedQuoteVersion: number;
          paymentMethod: 'COD' | 'BANK_TRANSFER';
        },
        idempotencyKey: string,
      ) =>
        (
          await request<OrderSummary>('POST', '/v1/orders', b, {
            'Idempotency-Key': idempotencyKey,
          })
        ).data,
    },
    orders: {
      list: async (
        q: {
          status?: string;
          group?: string;
          sort?: 'newest' | 'oldest';
          page?: number;
          limit?: number;
        } = {},
      ) => page(await request<OrderListItem[]>('GET', `/v1/me/orders${buildQuery(q)}`)),
      summary: async () => (await request<OrderSummaryCounts>('GET', '/v1/me/orders/summary')).data,
      get: async (id: string) => (await request<OrderDetail>('GET', `/v1/me/orders/${id}`)).data,
      cancel: async (id: string, idempotencyKey: string, reason?: string) =>
        (
          await request<{ id: string; status: OrderStatus }>(
            'POST',
            `/v1/me/orders/${id}/cancel`,
            reason ? { reason } : {},
            { 'Idempotency-Key': idempotencyKey },
          )
        ).data,
      reorder: async (id: string, idempotencyKey: string) =>
        (
          await request<{ added: number; skipped: { name: string; message: string }[] }>(
            'POST',
            `/v1/me/orders/${id}/reorder`,
            {},
            { 'Idempotency-Key': idempotencyKey },
          )
        ).data,
      support: {
        list: async (id: string) =>
          (await request<SupportRequest[]>('GET', `/v1/me/orders/${id}/support`)).data,
        create: async (
          id: string,
          b: { type: SupportType; orderItemIds?: string[]; description: string },
        ) => (await request<SupportRequest>('POST', `/v1/me/orders/${id}/support`, b)).data,
        reply: async (supportId: string, body: string) =>
          (await request<SupportRequest>('POST', `/v1/me/support/${supportId}/messages`, { body }))
            .data,
      },
    },
    factory: {
      me: async () =>
        (await request<{ factory: { id: string; name: string } | null }>('GET', '/v1/factory/me'))
          .data,
      jobs: async (q: FactoryJobsQuery = {}) =>
        page(
          await request<FactoryJobListItem[]>(
            'GET',
            `/v1/factory/jobs${buildQuery({ ...q, open: q.open ? 'true' : undefined })}`,
          ),
        ),
      job: async (id: string) => (await request<FactoryJob>('GET', `/v1/factory/jobs/${id}`)).data,
      act: async (
        id: string,
        action: FactoryJobAction,
        idempotencyKey: string,
        opts: { reasonCode?: string; note?: string } = {},
      ) =>
        (
          await request<{ id: string; status: FactoryJobStatus }>(
            'POST',
            `/v1/factory/jobs/${id}/${FACTORY_ACTION_PATH[action]}`,
            opts,
            { 'Idempotency-Key': idempotencyKey },
          )
        ).data,
    },
    admin: {
      audit: async (q: { entityType?: string; before?: number; limit?: number } = {}) =>
        (await request<AuditPage>('GET', `/v1/admin/audit${buildQuery({ ...q })}`)).data,
      staff: {
        list: async () => (await request<StaffUser[]>('GET', '/v1/admin/users')).data,
        roles: async () => (await request<StaffRoleInfo[]>('GET', '/v1/admin/roles')).data,
        create: async (b: StaffCreateInput) =>
          (
            await request<{ user: StaffUser; temporaryPassword: string }>(
              'POST',
              '/v1/admin/users',
              b,
            )
          ).data,
        update: async (id: string, b: { displayName?: string; roleCode?: StaffRoleCode }) =>
          (await request<StaffUser>('PATCH', `/v1/admin/users/${id}`, b)).data,
        lock: async (id: string) =>
          (await request<StaffUser>('POST', `/v1/admin/users/${id}/lock`)).data,
        unlock: async (id: string) =>
          (await request<StaffUser>('POST', `/v1/admin/users/${id}/unlock`)).data,
        resetPassword: async (id: string) =>
          (
            await request<{ temporaryPassword: string }>(
              'POST',
              `/v1/admin/users/${id}/reset-password`,
            )
          ).data,
        resetMfa: async (id: string) =>
          (await request<StaffUser>('POST', `/v1/admin/users/${id}/reset-mfa`)).data,
      },
      settings: {
        store: {
          get: async () => (await request<StoreProfile>('GET', '/v1/admin/settings/store')).data,
          update: async (b: StoreProfile) =>
            (await request<StoreProfile>('PUT', '/v1/admin/settings/store', b)).data,
        },
        shipping: {
          get: async () =>
            (await request<ShippingSettings>('GET', '/v1/admin/settings/shipping')).data,
          update: async (b: ShippingSettingsInput) =>
            (await request<ShippingSettings>('PUT', '/v1/admin/settings/shipping', b)).data,
          locate: async (address: string) =>
            (
              await request<{ point: { lat: number; lng: number } | null; geoProvider: string }>(
                'POST',
                '/v1/admin/settings/shipping/locate',
                { address },
              )
            ).data,
        },
      },
      dashboard: {
        sales: async (days = 7) =>
          (await request<DashboardSales>('GET', `/v1/admin/dashboard/sales${buildQuery({ days })}`))
            .data,
        topProducts: async (days = 30, limit = 5) =>
          (
            await request<DashboardTopProduct[]>(
              'GET',
              `/v1/admin/dashboard/top-products${buildQuery({ days, limit })}`,
            )
          ).data,
      },
      revenue: {
        report: async (q: RevenueReportQuery = {}) =>
          (await request<RevenueReport>('GET', `/v1/admin/revenue/report${buildQuery({ ...q })}`))
            .data,
      },
      customers: {
        list: async (q: CustomersQuery = {}) =>
          page(
            await request<CustomerListItem[]>('GET', `/v1/admin/customers${buildQuery({ ...q })}`),
          ),
        summary: async () =>
          (await request<CustomerSummary>('GET', '/v1/admin/customers/summary')).data,
        setWholesale: async (id: string, b: { enabled: boolean; reason?: string }) =>
          (
            await request<{ id: string; customerType: CustomerType }>(
              'POST',
              `/v1/admin/customers/${id}/wholesale`,
              b,
            )
          ).data,
        get: async (id: string) =>
          (await request<CustomerDetail>('GET', `/v1/admin/customers/${id}`)).data,
      },
      orders: {
        list: async (q: AdminOrdersQuery = {}) =>
          page(
            await request<AdminOrderListItem[]>('GET', `/v1/admin/orders${buildQuery({ ...q })}`),
          ),
        summary: async () =>
          (await request<AdminOrdersSummary>('GET', '/v1/admin/orders/summary')).data,
        get: async (id: string) =>
          (await request<AdminOrderDetail>('GET', `/v1/admin/orders/${id}`)).data,
        act: async (
          id: string,
          action: AdminOrderAction,
          idempotencyKey: string,
          opts: {
            reason?: string;
            carrier?: string;
            carrierId?: string;
            trackingCode?: string;
          } = {},
        ) =>
          (
            await request<{ id: string; status: OrderStatus }>(
              'POST',
              `/v1/admin/orders/${id}/${action}`,
              opts,
              { 'Idempotency-Key': idempotencyKey },
            )
          ).data,
        setShippingFee: async (id: string, feeVnd: number) =>
          (
            await request<{ id: string; shippingFeeVnd: number; totalVnd: number }>(
              'POST',
              `/v1/admin/orders/${id}/shipping-fee`,
              { feeVnd },
            )
          ).data,
        collectCod: async (id: string) =>
          (
            await request<{ id: string; paymentStatus: 'PAID' }>(
              'POST',
              `/v1/admin/orders/${id}/collect-cod`,
            )
          ).data,
      },
      support: {
        list: async (q: { status?: string; page?: number; limit?: number } = {}) =>
          page(await request<SupportRequest[]>('GET', `/v1/admin/support${buildQuery(q)}`)),
        get: async (id: string) =>
          (await request<SupportRequest>('GET', `/v1/admin/support/${id}`)).data,
        reply: async (id: string, body: string) =>
          (await request<SupportRequest>('POST', `/v1/admin/support/${id}/messages`, { body }))
            .data,
        setStatus: async (id: string, status: SupportStatus) =>
          (await request<SupportRequest>('POST', `/v1/admin/support/${id}/status`, { status }))
            .data,
      },
      articles: {
        list: async (
          q: {
            status?: ArticleStatus;
            category?: ArticleCategory;
            page?: number;
            limit?: number;
          } = {},
        ) => page(await request<AdminArticle[]>('GET', `/v1/admin/articles${buildQuery(q)}`)),
        get: async (id: string) =>
          (await request<AdminArticle>('GET', `/v1/admin/articles/${id}`)).data,
        create: async (b: ArticleInput) =>
          (await request<AdminArticle>('POST', '/v1/admin/articles', b)).data,
        update: async (id: string, b: Partial<ArticleInput>) =>
          (await request<AdminArticle>('PATCH', `/v1/admin/articles/${id}`, b)).data,
        publish: async (id: string) =>
          (await request<AdminArticle>('POST', `/v1/admin/articles/${id}/publish`)).data,
        archive: async (id: string) =>
          (await request<AdminArticle>('POST', `/v1/admin/articles/${id}/archive`)).data,
      },
      inquiries: {
        list: async (q: InquiriesQuery = {}) =>
          page(await request<AdminInquiry[]>('GET', `/v1/admin/inquiries${buildQuery({ ...q })}`)),
        summary: async (q: Omit<InquiriesQuery, 'status' | 'page' | 'limit'> = {}) =>
          (
            await request<InquiriesSummary>(
              'GET',
              `/v1/admin/inquiries/summary${buildQuery({ ...q })}`,
            )
          ).data,
        setStatus: async (id: string, status: InquiryStatus) =>
          (
            await request<{ id: string; status: InquiryStatus }>(
              'POST',
              `/v1/admin/inquiries/${id}/status`,
              { status },
            )
          ).data,
      },
      siteInfo: {
        update: async (b: Partial<SiteInfo>) =>
          (await request<SiteInfo>('PUT', '/v1/admin/site/info', b)).data,
      },
      promotions: {
        list: async (q: { q?: string; state?: PromotionState; limit?: number } = {}) =>
          (
            await request<{
              items: Promotion[];
              total: number;
              counts: Record<PromotionState, number>;
            }>('GET', `/v1/admin/promotions${buildQuery({ ...q })}`)
          ).data,
        create: async (b: PromotionInput) =>
          (await request<Promotion>('POST', '/v1/admin/promotions', b)).data,
        act: async (id: string, action: 'pause' | 'resume' | 'end') =>
          (await request<Promotion>('POST', `/v1/admin/promotions/${id}/${action}`)).data,
      },
      wholesale: {
        list: async (q: WholesalePricesQuery = {}) =>
          (
            await request<{ items: WholesalePrice[]; total: number }>(
              'GET',
              `/v1/admin/wholesale-prices${buildQuery({ ...q })}`,
            )
          ).data,
        set: async (b: { variantId: string; minQty: number; unitPriceVnd: number }) =>
          (await request<{ id: string }>('POST', '/v1/admin/wholesale-prices', b)).data,
        end: async (id: string) =>
          (await request<{ id: string }>('POST', `/v1/admin/wholesale-prices/${id}/end`)).data,
      },
      variants: {
        list: async (productId: string) =>
          (await request<AdminVariant[]>('GET', `/v1/admin/products/${productId}/variants`)).data,
        create: async (b: VariantCreateInput) =>
          (await request<AdminVariant>('POST', '/v1/admin/variants', b)).data,
        readiness: async (id: string) =>
          (
            await request<{ ready: boolean; items: GateItem[] }>(
              'GET',
              `/v1/admin/variants/${id}/readiness`,
            )
          ).data,
        publish: async (id: string) =>
          (await request<AdminVariant>('POST', `/v1/admin/variants/${id}/publish`)).data,
        setPrice: async (b: {
          variantId: string;
          unitPriceVnd: number;
          compareAtVnd?: number;
          minQty?: number;
        }) => (await request<unknown>('POST', '/v1/admin/prices', b)).data,
        setCost: async (b: { variantId: string; costVnd: number }) =>
          (await request<unknown>('POST', '/v1/admin/costs', b)).data,
      },
      inventory: {
        list: async (variantId?: string) =>
          (await request<InventoryRow[]>('GET', `/v1/admin/inventory${buildQuery({ variantId })}`))
            .data,
        warehouses: async () =>
          (
            await request<{ id: string; code: string; name: string }[]>(
              'GET',
              '/v1/admin/warehouses',
            )
          ).data,
        createWarehouse: async (b: { code: string; name: string }) =>
          (
            await request<{ id: string; code: string; name: string }>(
              'POST',
              '/v1/admin/warehouses',
              b,
            )
          ).data,
        adjust: async (
          b: { warehouseId: string; variantId: string; delta: number; reasonCode: string },
          idempotencyKey: string,
        ) =>
          (
            await request<{ onHand: number; reserved: number; available: number }>(
              'POST',
              '/v1/admin/inventory/adjustments',
              b,
              { 'Idempotency-Key': idempotencyKey },
            )
          ).data,
      },
      categories: async () => (await request<AdminCategory[]>('GET', '/v1/admin/categories')).data,
      createCategory: async (b: { name: string; sortOrder?: number }) =>
        (await request<AdminCategory>('POST', '/v1/admin/categories', b)).data,
      updateCategory: async (
        id: string,
        b: { displayName?: string; sortOrder?: number; status?: 'ACTIVE' | 'PAUSED' },
      ) => (await request<AdminCategory>('PATCH', `/v1/admin/categories/${id}`, b)).data,
      createProduct: async (b: { categoryId: string; displayName: string; displayNote?: string }) =>
        (await request<AdminProduct>('POST', '/v1/admin/products', b)).data,
      products: async (q: {
        category?: string;
        search?: string;
        status?: string;
        sort?: string;
        page?: number;
        limit?: number;
      }) => page(await request<AdminProduct[]>('GET', `/v1/admin/products${buildQuery(q)}`)),
      product: async (id: string) =>
        (await request<AdminProduct>('GET', `/v1/admin/products/${id}`)).data,
      productSummary: async () =>
        (await request<AdminProductSummary>('GET', '/v1/admin/products/summary')).data,
      updateProduct: async (id: string, b: ProductUpdateInput) =>
        (await request<AdminProduct>('PATCH', `/v1/admin/products/${id}`, b)).data,
      setProductStatus: async (id: string, status: ProductTransition) =>
        (await request<AdminProduct>('POST', `/v1/admin/products/${id}/status`, { status })).data,
      /** Needs order:read:all; the UI hides the card on 403. */
      productStats: async (id: string, days = 7) =>
        (
          await request<ProductSalesStats>(
            'GET',
            `/v1/admin/products/${id}/stats${buildQuery({ days })}`,
          )
        ).data,
      /** Needs cost:read; the UI hides cost on 403. */
      productCosts: async (id: string) =>
        (
          await request<{ variantId: string; costVnd: number }[]>(
            'GET',
            `/v1/admin/products/${id}/costs`,
          )
        ).data,
      productHistory: async (id: string, limit = 30) =>
        (
          await request<ProductHistoryEntry[]>(
            'GET',
            `/v1/admin/products/${id}/history${buildQuery({ limit })}`,
          )
        ).data,
      carriers: {
        list: async (opts: { activeOnly?: boolean } = {}) =>
          (
            await request<Carrier[]>(
              'GET',
              `/v1/admin/carriers${buildQuery({ activeOnly: opts.activeOnly ? 'true' : undefined })}`,
            )
          ).data,
        create: async (b: CarrierInput) =>
          (await request<Carrier>('POST', '/v1/admin/carriers', b)).data,
        update: async (id: string, b: CarrierInput) =>
          (await request<Carrier>('PATCH', `/v1/admin/carriers/${id}`, b)).data,
      },
      factories: {
        list: async () => (await request<AdminFactory[]>('GET', '/v1/admin/factories')).data,
        create: async (b: { code: string; name: string; warehouseId: string }) =>
          (await request<{ id: string }>('POST', '/v1/admin/factories', b)).data,
        update: async (id: string, b: { name?: string; isActive?: boolean }) =>
          (await request<{ id: string }>('PATCH', `/v1/admin/factories/${id}`, b)).data,
        assignUser: async (id: string, userId: string) =>
          (
            await request<{ factoryId: string; userId: string }>(
              'PUT',
              `/v1/admin/factories/${id}/users/${userId}`,
            )
          ).data,
        removeUser: async (id: string, userId: string) =>
          (
            await request<{ removed: boolean }>(
              'DELETE',
              `/v1/admin/factories/${id}/users/${userId}`,
            )
          ).data,
      },
      fulfillment: {
        forOrder: async (orderId: string) =>
          (await request<AdminFulfillmentJob[]>('GET', `/v1/admin/orders/${orderId}/fulfillment`))
            .data,
        list: async (
          q: {
            factoryId?: string;
            orderId?: string;
            status?: FactoryJobStatus;
            open?: boolean;
            page?: number;
            limit?: number;
          } = {},
        ) =>
          page(
            await request<AdminFulfillmentJob[]>(
              'GET',
              `/v1/admin/fulfillment/jobs${buildQuery({ ...q, open: q.open ? 'true' : undefined })}`,
            ),
          ),
        assign: async (orderId: string, factoryId: string, idempotencyKey: string) =>
          (
            await request<{ id: string; jobCode: string; status: 'QUEUED' }>(
              'POST',
              `/v1/admin/orders/${orderId}/assign-factory`,
              { factoryId },
              { 'Idempotency-Key': idempotencyKey },
            )
          ).data,
        resume: async (jobId: string, idempotencyKey: string) =>
          (
            await request<{ id: string; status: FactoryJobStatus }>(
              'POST',
              `/v1/admin/fulfillment/jobs/${jobId}/resume`,
              {},
              { 'Idempotency-Key': idempotencyKey },
            )
          ).data,
        withdraw: async (jobId: string, idempotencyKey: string, note?: string) =>
          (
            await request<{ id: string; status: FactoryJobStatus }>(
              'POST',
              `/v1/admin/fulfillment/jobs/${jobId}/withdraw`,
              note ? { note } : {},
              { 'Idempotency-Key': idempotencyKey },
            )
          ).data,
      },
      media: {
        add: async (id: string, file: File) => {
          const f = new FormData();
          f.append('file', file);
          return (await request<AdminMedia>('POST', `/v1/admin/products/${id}/media`, f)).data;
        },
        update: async (
          id: string,
          mediaId: string,
          b: { isIllustrative?: boolean; verified?: boolean },
        ) =>
          (await request<AdminMedia>('PATCH', `/v1/admin/products/${id}/media/${mediaId}`, b)).data,
        reorder: async (id: string, ids: string[]) =>
          (await request<AdminMedia[]>('PUT', `/v1/admin/products/${id}/media/order`, { ids }))
            .data,
        remove: async (id: string, mediaId: string) =>
          (await request<{ removed: true }>('DELETE', `/v1/admin/products/${id}/media/${mediaId}`))
            .data,
      },
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** Live-update stream URLs (SSE, cookie session; open with EventSource({ withCredentials: true })). */
export const liveStreamPath = {
  customer: '/v1/me/orders/stream',
  admin: '/v1/admin/stream',
} as const;

export * from './validate';
