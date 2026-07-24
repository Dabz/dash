import { createBrowserRouter, RouterProvider, useParams } from "react-router";
import { Layout } from "./components/Layout";
import { Accounts } from "./pages/Accounts";
import { ChecksPage } from "./pages/Checks";
import { Home, Login } from "./pages/Home";
import { LimitsPage, PrimaryLimitsPage } from "./pages/Limits";
import { PrimaryProductListPage, ProductListPage } from "./pages/products/ProductList";
import { FindingsPage, PrimaryRecommendationsPage } from "./pages/Recommendations";
import { RecentsPage } from "./pages/Recents";
import { PrimarySourceUploadsPage, SourceUploadsPage } from "./pages/SourceUploads";
import { AccountOverview } from "./pages/account/AccountOverview";
import { AccountSettingsPage, PrimaryAccountSettingsPage } from "./pages/account/AccountSettings";
import { AccountApplicationDetailPage, ApplicationDetailPage } from "./pages/applications/ApplicationDetail";
import { ApplicationsPage, PrimaryApplicationsPage } from "./pages/applications/Applications";
import { AccountD1DetailPage, D1DetailPage } from "./pages/applications/D1Detail";
import { AccountProductDetailPage, ProductDetailPage } from "./pages/applications/ProductDetail";
import { AccountSourceAuditPage, SourceAuditPage } from "./pages/applications/SourceAudit";
import { AuditDetail, PrimaryAuditDetail } from "./pages/audits/AuditDetail";
import { AuditsForAccount, PrimaryAuditsPage } from "./pages/audits/Audits";
import { NewAudit, PrimaryNewAudit } from "./pages/audits/NewAudit";

const router = createBrowserRouter([
  {
    path: "/",
    element: <Layout />,
    children: [
      { index: true, element: <Home /> },
      { path: "checks", element: <ChecksPage /> },
      { path: "applications", element: <PrimaryApplicationsPage /> },
      { path: "source", element: <PrimarySourceUploadsPage /> },
      { path: "applications/:applicationId", element: <ApplicationDetailPage /> },
      { path: "applications/:applicationId/source", element: <SourceAuditPage /> },
      { path: "applications/:applicationId/d1/:databaseId", element: <D1DetailPage /> },
      { path: "applications/:applicationId/kv/:resourceId", element: <ProductDetailPage product="kv" /> },
      { path: "applications/:applicationId/ai/:resourceId", element: <ProductDetailPage product="ai" /> },
      { path: "applications/:applicationId/ai-gateway/:resourceId", element: <ProductDetailPage product="ai-gateway" /> },
      { path: "applications/:applicationId/vectorize/:resourceId", element: <ProductDetailPage product="vectorize" /> },
      { path: "applications/:applicationId/durable-objects/:resourceId", element: <ProductDetailPage product="durable-objects" /> },
      { path: "d1", element: <PrimaryProductListPage product="d1" /> },
      { path: "kv", element: <PrimaryProductListPage product="kv" /> },
      { path: "ai-gateway", element: <PrimaryProductListPage product="ai-gateway" /> },
      { path: "limits", element: <PrimaryLimitsPage /> },
      { path: "recommendations", element: <PrimaryRecommendationsPage /> },
      { path: "recents", element: <RecentsPage /> },
      { path: "audits", element: <PrimaryAuditsPage /> },
      { path: "audits/new", element: <PrimaryNewAudit /> },
      { path: "audits/:runId", element: <PrimaryAuditDetail /> },
      { path: "login", element: <Login /> },
      { path: "accounts", element: <Accounts /> },
      { path: "accounts/:accountId", element: <AccountOverview /> },
      { path: "accounts/:accountId/applications", element: <ApplicationsPage /> },
      { path: "accounts/:accountId/source", element: <SourceUploadsPage /> },
      { path: "accounts/:accountId/applications/:applicationId", element: <AccountApplicationDetailPage /> },
      { path: "accounts/:accountId/applications/:applicationId/source", element: <AccountSourceAuditPage /> },
      { path: "accounts/:accountId/applications/:applicationId/d1/:databaseId", element: <AccountD1DetailPage /> },
      { path: "accounts/:accountId/applications/:applicationId/kv/:resourceId", element: <AccountProductDetailPage product="kv" /> },
      { path: "accounts/:accountId/applications/:applicationId/ai/:resourceId", element: <AccountProductDetailPage product="ai" /> },
      { path: "accounts/:accountId/applications/:applicationId/ai-gateway/:resourceId", element: <AccountProductDetailPage product="ai-gateway" /> },
      { path: "accounts/:accountId/applications/:applicationId/vectorize/:resourceId", element: <AccountProductDetailPage product="vectorize" /> },
      { path: "accounts/:accountId/applications/:applicationId/durable-objects/:resourceId", element: <AccountProductDetailPage product="durable-objects" /> },
      { path: "accounts/:accountId/d1", element: <ProductListPage product="d1" /> },
      { path: "accounts/:accountId/kv", element: <ProductListPage product="kv" /> },
      { path: "accounts/:accountId/ai-gateway", element: <ProductListPage product="ai-gateway" /> },
      { path: "accounts/:accountId/limits", element: <LimitsPage /> },
      { path: "accounts/:accountId/audits", element: <AccountAuditsRoute /> },
      { path: "accounts/:accountId/audits/new", element: <NewAudit /> },
      { path: "accounts/:accountId/audits/:runId", element: <AuditDetail /> },
      { path: "accounts/:accountId/findings", element: <FindingsPage /> },
      { path: "accounts/:accountId/settings", element: <AccountSettingsPage /> },
      { path: "settings", element: <PrimaryAccountSettingsPage /> },
    ],
  },
]);

function AccountAuditsRoute() {
  const { accountId = "" } = useParams();
  return <AuditsForAccount accountId={accountId} />;
}

export function AppRouter() {
  return <RouterProvider router={router} />;
}
