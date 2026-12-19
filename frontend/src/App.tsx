import { Navigate, Route, Routes } from "react-router-dom";
import { Home, BadgeCheck, Map as MapIcon, MapPinned, BarChart3, Bell, Boxes, Building2, ClipboardList, CreditCard, Eye, FileBarChart, FileText, Gauge, Heart, History, Image, LayoutDashboard, MapPin, MessageSquareText, Package, PlayCircle, Settings, ShieldCheck, ShoppingBag, ShoppingCart, Star, Store, Tags, User, Users, Wallet } from "lucide-react";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { PublicLayout } from "@/layouts/PublicLayout";
import { DashboardLayout, type NavSection } from "@/layouts/DashboardLayout";
import Landing from "@/pages/public/Landing";
import Pricing from "@/pages/public/Pricing";
import PhotoCredits from "@/pages/public/PhotoCredits";
import { About, Contact, HowItWorks, PublicProductDetail, PublicProducts, PublicStoreDetail, PublicStores } from "@/pages/public/InfoPages";
import { Login, RegisterBusiness, RegisterChoice, RegisterCustomer } from "@/pages/public/Auth";
import { AccessibilityPage, AccountSettingsPage, AvatarCard, NotificationsPage, ProfileForm } from "@/pages/shared";
import * as C from "@/pages/customer/CustomerPages";
import * as S from "@/pages/customer/ShopPages";
import { AdminVerification } from "@/pages/admin/AdminVerification";
import { AdminPayments } from "@/pages/admin/AdminPayments";
import { AdminDirectory } from "@/pages/admin/AdminDirectory";
import { StoreMapPage } from "@/pages/public/StoreMap";
import { OrderReceipt } from "@/pages/Receipt";
import * as SX from "@/pages/business/SellerExtras";
import * as B from "@/pages/business/BusinessCore";
import * as BM from "@/pages/business/BusinessManage";
import * as A from "@/pages/admin/AdminPages";
import * as AM from "@/pages/admin/AdminMarketplace";
import { PageHeader } from "@/components/ui/misc";
import { useAuth } from "@/contexts/AuthContext";
import { useLiveUpdates } from "@/hooks/useLiveUpdates";

const customerNav: NavSection[] = [
  // Cart, notifications, profile and settings also live in the top bar.
  { title: "Shop", items: [{ to: "/app", label: "Home", icon: Home }, { to: "/app/marketplace", label: "Marketplace", icon: ShoppingBag }, { to: "/app/discover", label: "Discover", icon: PlayCircle }, { to: "/app/stores", label: "Store Directory", icon: Store }, { to: "/app/map", label: "Store Map", icon: MapIcon }] },
  { title: "Orders", items: [{ to: "/app/orders", label: "My Orders", icon: ClipboardList }, { to: "/app/reviews", label: "My Reviews", icon: Star }] },
  { title: "Account", items: [{ to: "/app/wishlist", label: "My Wishlist", icon: Heart }, { to: "/app/following", label: "Followed Stores", icon: Users }, { to: "/app/recent", label: "Recently Viewed", icon: Eye }, { to: "/app/addresses", label: "My Addresses", icon: MapPin }, { to: "/app/notifications", label: "Notifications", icon: Bell }] },
];
const customerTabs = [
  { to: "/app", label: "Home", icon: Home, end: true }, { to: "/app/marketplace", label: "Shop", icon: ShoppingBag },
  { to: "/app/cart", label: "Cart", icon: ShoppingCart, badge: "cart" as const }, { to: "/app/orders", label: "Orders", icon: ClipboardList },
  { to: "/app/settings", label: "Account", icon: User },
];
const staffTabs = [
  { to: "/staff", label: "Store", icon: LayoutDashboard, end: true }, { to: "/staff/orders", label: "Orders", icon: ClipboardList },
  { to: "/staff/inventory", label: "Stock", icon: Boxes }, { to: "/staff/products", label: "Products", icon: Package },
  { to: "/staff/notifications", label: "Alerts", icon: Bell },
];
const businessNav: NavSection[] = [
  { items: [{ to: "/business", label: "Overview", icon: LayoutDashboard }, { to: "/business/store", label: "Store Profile", icon: Store }] },
  { title: "Catalog & stock", items: [{ to: "/business/products", label: "Products", icon: Package }, { to: "/business/inventory", label: "Inventory", icon: Boxes }, { to: "/business/movements", label: "Stock Movements", icon: History }] },
  { title: "Sales", items: [{ to: "/business/orders", label: "Orders", icon: ClipboardList }, { to: "/business/reviews", label: "Reviews", icon: MessageSquareText }, { to: "/business/sales-reports", label: "Sales Reports", icon: FileText }, { to: "/business/analytics", label: "Sales Analytics", icon: BarChart3 }, { to: "/business/reports", label: "Inventory Reports", icon: FileBarChart }] },
  { title: "Manage", items: [{ to: "/business/employees", label: "Employees", icon: Users }, { to: "/business/notifications", label: "Notifications", icon: Bell }, { to: "/business/subscription", label: "Subscription & Billing", icon: CreditCard }, { to: "/business/settings", label: "Business Settings", icon: Settings }] },
];
const staffNav: NavSection[] = [
  { items: [{ to: "/staff", label: "My Store", icon: LayoutDashboard }] },
  { title: "Work", items: [{ to: "/staff/orders", label: "Orders", icon: ClipboardList }, { to: "/staff/inventory", label: "Inventory", icon: Boxes }, { to: "/staff/products", label: "Products", icon: Package }, { to: "/staff/notifications", label: "Notifications", icon: Bell }] },
  { title: "Account", items: [{ to: "/staff/settings", label: "Settings", icon: Settings }] },
];
const adminNav: NavSection[] = [
  { items: [{ to: "/admin", label: "Admin Dashboard", icon: LayoutDashboard }] },
  { title: "Marketplace", items: [{ to: "/admin/stores", label: "Manage Stores", icon: Store }, { to: "/admin/products", label: "Manage Products", icon: Package }, { to: "/admin/categories", label: "Manage Categories", icon: Tags }, { to: "/admin/orders", label: "Manage Orders", icon: ClipboardList }, { to: "/admin/payments", label: "Payments", icon: CreditCard }, { to: "/admin/inventory", label: "Inventory Management", icon: Boxes }] },
  { title: "People", items: [{ to: "/admin/customers", label: "Manage Customers", icon: Users }, { to: "/admin/accounts", label: "All Accounts", icon: User }] },
  { title: "Businesses", items: [{ to: "/admin/verification", label: "Verification", icon: BadgeCheck }, { to: "/admin/applications", label: "Applications", icon: ShieldCheck }, { to: "/admin/businesses", label: "Businesses", icon: Building2 }, { to: "/admin/directory", label: "Business Directory", icon: MapPinned }, { to: "/admin/subscriptions", label: "Subscriptions", icon: CreditCard }] },
  { title: "Promotions", items: [{ to: "/admin/banners", label: "Promo Banners", icon: Image }] },
  { title: "Insights", items: [{ to: "/admin/reports", label: "Reports & Exports", icon: FileBarChart }, { to: "/admin/analytics", label: "Platform Analytics", icon: Gauge }, { to: "/admin/revenue", label: "Revenue Reports", icon: Wallet }, { to: "/admin/activity", label: "Activity Logs", icon: FileText }] },
  { title: "System", items: [{ to: "/admin/settings", label: "System Settings", icon: Settings }] },
];

const Profile = () => <div className="space-y-6"><PageHeader title="My Profile" description="Your personal details and default delivery address." /><AvatarCard /><ProfileForm showAddress /></div>;

export default function App() {
  const { me, loading } = useAuth();
  useLiveUpdates(loading ? "loading" : me ? `user-${me.user.id}` : "guest");
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Landing />} />
        <Route path="shop" element={<S.ShopHome productBase="/products" storeBase="/stores" listBase="/products" storesHref="/stores" categoriesHref="/products" />} />
        <Route path="about" element={<About />} />
        <Route path="how-it-works" element={<HowItWorks />} />
        <Route path="stores" element={<PublicStores />} />
        <Route path="stores/:id" element={<PublicStoreDetail />} />
        <Route path="map" element={<StoreMapPage storeBase="/stores" />} />
        <Route path="products" element={<PublicProducts />} />
        <Route path="products/:id" element={<PublicProductDetail />} />
        <Route path="pricing" element={<Pricing />} />
        <Route path="contact" element={<Contact />} />
        <Route path="accessibility" element={<AccessibilityPage standalone />} />
        <Route path="photo-credits" element={<PhotoCredits />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<RegisterChoice />} />
        <Route path="register/customer" element={<RegisterCustomer />} />
        <Route path="register/business" element={<RegisterBusiness />} />
      </Route>

      <Route element={<ProtectedRoute roles={["customer"]} />}>
        <Route path="app" element={<DashboardLayout sections={customerNav} base="/app" settingsHref="/app/settings" profileHref="/app/profile" mobileTabs={customerTabs} />}>
          <Route index element={<S.ShopHome productBase="/app/products" storeBase="/app/stores" listBase="/app/marketplace" storesHref="/app/stores" categoriesHref="/app/categories" />} />
          <Route path="discover" element={<S.DiscoverPage />} />
          <Route path="wishlist" element={<S.WishlistPage />} />
          <Route path="following" element={<S.FollowingPage />} />
          <Route path="recent" element={<S.RecentlyViewedPage />} />
          <Route path="reviews" element={<S.MyReviewsPage />} />
          <Route path="addresses" element={<S.AddressesPage />} />
          <Route path="orders/:id/receipt" element={<OrderReceipt back="/app/orders" />} />
          <Route path="marketplace" element={<C.CustomerMarketplace />} />
          <Route path="search" element={<C.CustomerSearch />} />
          <Route path="products/:id" element={<C.CustomerProduct />} />
          <Route path="categories" element={<C.CustomerCategories />} />
          <Route path="stores" element={<C.CustomerStores />} />
          <Route path="stores/:id" element={<C.CustomerStore />} />
          <Route path="map" element={<StoreMapPage storeBase="/app/stores" />} />
          <Route path="cart" element={<S.CartPage />} />
          <Route path="checkout" element={<S.CheckoutPage />} />
          <Route path="orders" element={<C.MyOrders />} />
          <Route path="orders/:id" element={<C.OrderTracking />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="profile" element={<Profile />} />
          <Route path="settings" element={<AccountSettingsPage showAddress />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute roles={["owner"]} />}>
        <Route path="business" element={<DashboardLayout sections={businessNav} base="/business" settingsHref="/business/settings" banner={<B.PendingBanner />} topRight={<B.StoreSwitcher />} />}>
          <Route index element={<B.BusinessOverview />} />
          <Route path="store" element={<BM.StoreProfilePage />} />
          <Route path="products" element={<B.ProductsPage />} />
          <Route path="products/new" element={<B.ProductFormPage />} />
          <Route path="products/import" element={<B.ImportPage />} />
          <Route path="products/:id/edit" element={<B.ProductFormPage />} />
          <Route path="inventory" element={<B.InventoryPage />} />
          <Route path="movements" element={<B.MovementsPage />} />
          <Route path="orders" element={<B.OrdersPage />} />
          <Route path="orders/:id" element={<B.StaffOrderDetail />} />
          <Route path="orders/:id/receipt" element={<OrderReceipt back="/business/orders" />} />
          <Route path="reviews" element={<SX.SellerReviews />} />
          <Route path="sales-reports" element={<SX.SellerSalesReports />} />
          <Route path="employees" element={<BM.EmployeesPage />} />
          <Route path="analytics" element={<BM.AnalyticsPage />} />
          <Route path="reports" element={<BM.InventoryReportsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="subscription" element={<BM.SubscriptionPage />} />
          <Route path="settings" element={<BM.BusinessSettingsPage />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute roles={["employee"]} />}>
        <Route path="staff" element={<DashboardLayout sections={staffNav} base="/staff" settingsHref="/staff/settings" topRight={<B.StoreSwitcher />} mobileTabs={staffTabs} />}>
          <Route index element={<BM.EmployeeOverview />} />
          <Route path="orders" element={<B.OrdersPage />} />
          <Route path="orders/:id" element={<B.StaffOrderDetail />} />
          <Route path="orders/:id/receipt" element={<OrderReceipt back="/staff/orders" />} />
          <Route path="inventory" element={<B.InventoryPage />} />
          <Route path="products" element={<B.ProductsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="settings" element={<AccountSettingsPage />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute roles={["admin"]} />}>
        <Route path="admin" element={<DashboardLayout sections={adminNav} base="/admin" settingsHref="/admin/settings" />}>
          <Route index element={<A.AdminOverview />} />
          <Route path="applications" element={<A.AdminApplications />} />
          <Route path="verification" element={<AdminVerification />} />
          <Route path="businesses" element={<A.AdminBusinesses />} />
          <Route path="directory" element={<AdminDirectory />} />
          <Route path="stores" element={<A.AdminStores />} />
          <Route path="customers" element={<A.AdminCustomers />} />
          <Route path="accounts" element={<A.AdminAccounts />} />
          <Route path="subscriptions" element={<A.AdminSubscriptions />} />
          <Route path="analytics" element={<A.AdminAnalytics />} />
          <Route path="revenue" element={<A.AdminRevenue />} />
          <Route path="activity" element={<A.AdminActivity />} />
          <Route path="products" element={<AM.AdminProducts />} />
          <Route path="categories" element={<AM.AdminCategories />} />
          <Route path="orders" element={<AM.AdminOrders />} />
          <Route path="orders/:id" element={<B.StaffOrderDetail />} />
          <Route path="orders/:id/receipt" element={<OrderReceipt back="/admin/orders" />} />
          <Route path="payments" element={<AdminPayments />} />
          <Route path="banners" element={<SX.AdminBanners />} />
          <Route path="reports" element={<SX.AdminReports />} />
          <Route path="inventory" element={<AM.AdminInventory />} />
          <Route path="settings" element={<A.AdminSettings />} />
          <Route path="notifications" element={<NotificationsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
