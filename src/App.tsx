import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { AdminShell } from './components/AdminShell'
import { AppShell } from './components/AppShell'
import { RequireAdmin, RequireAuth, RequireStaff } from './components/Guards'
import { ManagerShell } from './components/ManagerShell'

const Home = lazy(() => import('./pages/Home').then((m) => ({ default: m.Home })))
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })))
const SignupPage = lazy(() => import('./pages/SignupPage').then((m) => ({ default: m.SignupPage })))
const VerifyPage = lazy(() => import('./pages/VerifyPage').then((m) => ({ default: m.VerifyPage })))
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })))
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })))
const LegalPage = lazy(() => import('./pages/LegalPage').then((m) => ({ default: m.LegalPage })))
const DashboardPage = lazy(() => import('./pages/user/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const ShopPage = lazy(() => import('./pages/user/ShopPage').then((m) => ({ default: m.ShopPage })))
const CartPage = lazy(() => import('./pages/user/CartPage').then((m) => ({ default: m.CartPage })))
const OrdersPage = lazy(() => import('./pages/user/OrdersPage').then((m) => ({ default: m.OrdersPage })))
const ProfilePage = lazy(() => import('./pages/user/ProfilePage').then((m) => ({ default: m.ProfilePage })))
const AdminLoginPage = lazy(() => import('./pages/admin/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })))
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })))
const AdminOrdersPage = lazy(() => import('./pages/admin/AdminOrdersPage').then((m) => ({ default: m.AdminOrdersPage })))
const AdminProductsPage = lazy(() => import('./pages/admin/AdminProductsPage').then((m) => ({ default: m.AdminProductsPage })))
const AdminInventoryPage = lazy(() => import('./pages/admin/AdminInventoryPage').then((m) => ({ default: m.AdminInventoryPage })))
const AdminCustomersPage = lazy(() => import('./pages/admin/AdminCustomersPage').then((m) => ({ default: m.AdminCustomersPage })))
const AdminWebsitePage = lazy(() => import('./pages/admin/AdminWebsitePage').then((m) => ({ default: m.AdminWebsitePage })))
const AdminAuditPage = lazy(() => import('./pages/admin/AdminAuditPage').then((m) => ({ default: m.AdminAuditPage })))
const ManagerDashboardPage = lazy(() => import('./pages/manager/ManagerDashboardPage').then((m) => ({ default: m.ManagerDashboardPage })))
const ManagerOrdersPage = lazy(() => import('./pages/manager/ManagerOrdersPage').then((m) => ({ default: m.ManagerOrdersPage })))
const ManagerCustomersPage = lazy(() => import('./pages/manager/ManagerCustomersPage').then((m) => ({ default: m.ManagerCustomersPage })))

function PageFallback() {
  return (
    <div className="app-loading" aria-live="polite">
      <span className="app-loading__spinner" aria-hidden="true" />
      <p>Loading…</p>
    </div>
  )
}

export function App() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/verify" element={<VerifyPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route path="/account" element={<Navigate to="/app/account" replace />} />

        <Route path="/app" element={<RequireAuth><AppShell /></RequireAuth>}>
          <Route index element={<DashboardPage />} />
          <Route path="shop" element={<ShopPage />} />
          <Route path="cart" element={<CartPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="account" element={<ProfilePage />} />
        </Route>

        <Route path="/admin" element={<RequireAdmin><AdminShell /></RequireAdmin>}>
          <Route index element={<AdminDashboardPage />} />
          <Route path="orders" element={<AdminOrdersPage />} />
          <Route path="products" element={<AdminProductsPage />} />
          <Route path="inventory" element={<AdminInventoryPage />} />
          <Route path="customers" element={<AdminCustomersPage />} />
          <Route path="website" element={<AdminWebsitePage />} />
          <Route path="audit" element={<AdminAuditPage />} />
        </Route>

        <Route path="/manager" element={<RequireStaff><ManagerShell /></RequireStaff>}>
          <Route index element={<ManagerDashboardPage />} />
          <Route path="orders" element={<ManagerOrdersPage />} />
          <Route path="customers" element={<ManagerCustomersPage />} />
        </Route>

        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/privacy" element={<LegalPage />} />
          <Route path="/data-safety" element={<LegalPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
