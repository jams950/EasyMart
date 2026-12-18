export type Role = "admin" | "owner" | "employee" | "customer";

export interface User {
  id: number;
  email: string;
  full_name: string;
  phone: string | null;
  role: Role;
  status: string;
  created_at: string;
  last_login_at?: string | null;
  avatar_url?: string | null;
}

export interface Me {
  user: User;
  business_id: number | null;
  business_name: string | null;
  business_status: "pending" | "approved" | "rejected" | "suspended" | null;
  store_ids: number[];
  plan: "basic" | "growth" | "pro" | null;
  customer: { id: number; default_address: string | null; city: string | null } | null;
}

export interface Category { id: number; name: string; slug: string; icon: string | null; description: string | null }

export type StockStatus = "in_stock" | "low_stock" | "out_of_stock" | "unavailable";
export type ReviewStatus = "pending" | "approved" | "rejected" | "changes_requested";

/** Discount, real sales and verified-rating fields carried by every product card. */
export interface Commerce {
  compare_at_price?: number | null;
  discount_pct?: number | null;
  sold_count?: number;
  rating_avg?: number | null;
  rating_count?: number;
  video_url?: string | null;
}

export interface SearchHit extends Commerce {
  listing_id: number;
  product_id: number;
  store_id: number;
  business_id: number;
  name: string;
  brand: string | null;
  unit: string | null;
  category_id: number;
  category: string;
  description: string | null;
  price: number;
  sku: string;
  image_url: string | null;
  store_name: string;
  city: string;
  address: string;
  available_quantity: number;
  stock_status: StockStatus;
  inventory_updated_at: string | null;
  updated_at: string;
  score: number;
  offer_count: number;
  lowest_price: number;
}

export interface SearchMeta {
  mode: "sequential" | "parallel";
  workers: number;
  stores_searched: number;
  listings_scanned: number;
  elapsed_ms: number;
  db_ms_total: number;
  cpu_ms_total: number;
  worker_pids: number[];
}

export interface SearchResponse { items: SearchHit[]; total: number; page: number; page_size: number; search: SearchMeta }

export interface Listing extends Commerce {
  listing_id: number;
  product_id: number;
  store_id: number;
  business_id: number;
  name: string;
  brand: string | null;
  unit: string | null;
  barcode: string | null;
  category_id: number;
  category: string;
  description: string | null;
  price: number;
  sku: string;
  image_url: string | null;
  status: "active" | "archived" | "unavailable";
  store_name: string;
  city: string;
  address: string;
  available_quantity: number;
  low_stock_threshold: number;
  stock_status: StockStatus;
  inventory_updated_at: string | null;
  updated_at: string;
  created_at: string;
  images?: { id: number; url: string }[];
  variant?: string | null;
  review_status?: ReviewStatus;
  review_note?: string | null;
  reviewed_at?: string | null;
  photo_source?: "seller" | "library" | "none";
  store_photo_url?: string | null;
  barangay?: string | null;
}

export interface Store {
  id: number;
  business_id: number;
  name: string;
  address: string;
  city: string;
  phone: string | null;
  opening_hours: string | null;
  offers_delivery: boolean;
  offers_pickup: boolean;
  status: string;
  created_at: string;
  business_name?: string;
  business_category?: string;
  business_description?: string | null;
  logo_url?: string | null;
  cover_url?: string | null;
  barangay?: string | null;
  street?: string | null;
  review_status?: "pending" | "approved" | "rejected";
  review_note?: string | null;
  photo_url?: string | null;
  photos?: StorePhoto[];
  owner_name?: string | null;
}

export interface StorePhoto {
  id: number;
  store_id: number;
  kind: "profile" | "cover" | "interior" | "other";
  url: string;
  status: "pending" | "approved" | "rejected";
  review_note: string | null;
  created_at: string;
}

export interface CartItem {
  id: number;
  store_product_id: number;
  name: string;
  sku: string;
  image_url: string | null;
  unit_price: number;
  quantity: number;
  line_total: number;
  available_quantity: number;
  purchasable: boolean;
}
export interface CartGroup { store_id: number; store_name: string; offers_delivery: boolean; offers_pickup: boolean; items: CartItem[]; subtotal: number }
export interface Cart { groups: CartGroup[]; item_count: number; note: string }

export type OrderStatus = "pending" | "confirmed" | "preparing" | "ready_for_pickup" | "out_for_delivery" | "completed" | "cancelled" | "rejected";

export interface Order {
  id: number;
  order_number: string;
  status: OrderStatus;
  status_label: string;
  reservation_status: string;
  store_id: number;
  store_name: string;
  business_id: number;
  customer_name: string;
  customer_phone: string | null;
  fulfillment_type: "pickup" | "delivery";
  subtotal: number;
  delivery_fee: number;
  total: number;
  item_count: number;
  status_reason: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  payment: { method: string; status: string; reference?: string | null; amount?: number; verified?: boolean; updated_at?: string } | null;
  /** Every payment status change, oldest first (order detail only). */
  payment_history?: PaymentEvent[];
  can_cancel?: boolean;
  can_confirm_received?: boolean;
  delivery_address?: string | null;
  notes?: string | null;
  items?: { id: number; store_product_id: number; product_name: string; sku: string; unit_price: number; quantity: number; line_total: number; image_url?: string | null }[];
  history?: { status: OrderStatus; label: string; note: string | null; created_at: string }[];
  allowed_transitions?: OrderStatus[];
}

export interface PaymentEvent {
  from_status: string | null;
  to_status: string;
  reference: string | null;
  amount: number;
  note: string | null;
  actor_role: "customer" | "owner" | "employee" | "system";
  created_at: string;
}

export interface InventoryItem {
  id: number;
  store_product_id: number;
  store_id: number;
  product_name: string;
  sku: string;
  available_quantity: number;
  reserved_quantity: number;
  on_hand: number;
  low_stock_threshold: number;
  is_low_stock: boolean;
  updated_at: string;
}

export interface Notification { id: number; kind: string; title: string; body: string; link: string | null; is_read: boolean; created_at: string }

export interface Plan {
  id: number;
  code: string;
  name: string;
  monthly_price: string;
  description: string | null;
  features: string[];
  max_stores: number;
  max_employees: number;
  is_active: boolean;
  sort_order: number;
}

export interface Paged<T> { items: T[]; total: number; page: number; page_size: number }

export interface Review {
  id: number;
  order_item_id: number;
  store_product_id: number;
  store_id: number;
  rating: number;
  comment: string | null;
  seller_reply: string | null;
  customer_name: string;
  created_at: string;
  updated_at: string;
  product_name?: string;
  store_name?: string;
  order_id?: number;
}
export interface ReviewSummary { count: number; average: number | null; distribution: Record<string, number> }

export interface StoreCardData {
  store_id: number;
  name: string;
  business_name: string;
  category: string;
  city: string;
  address: string;
  logo_url: string | null;
  cover_url?: string | null;
  photo_url?: string | null;
  barangay?: string | null;
  listing_count: number;
  sold_count?: number;
  followers?: number;
  offers_delivery: boolean;
  offers_pickup: boolean;
}

export interface HomeSections {
  flash_deals: Listing[];
  best_sellers: Listing[];
  new_arrivals: Listing[];
  top_rated: Listing[];
  popular: Listing[];
  videos: Listing[];
  featured_stores: StoreCardData[];
}

export interface Banner {
  id: number;
  title: string;
  subtitle: string | null;
  image_url: string | null;
  link_url: string | null;
  cta_label: string | null;
  tone: "navy" | "cyan" | "amber" | "green" | "coral";
  position: number;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
}

export interface Address {
  id: number;
  label: string;
  recipient_name: string;
  phone: string;
  municipality: string;
  barangay: string;
  street: string;
  landmark: string | null;
  is_default: boolean;
}
