import { createBrowserRouter, RouterProvider, useParams } from "react-router";
import { Layout } from "./components/Layout";
import { Accounts } from "./pages/Accounts";
import { Home, Login } from "./pages/Home";
import { LimitsPage, PrimaryLimitsPage } from "./pages/Limits";
import { FindingsPage, PrimaryRecommendationsPage } from "./pages/Recommendations";
import { Settings } from "./pages/Settings";
import { AccountOverview } from "./pages/account/AccountOverview";
import { AccountApplicationDetailPage, ApplicationDetailPage } from "./pages/applications/ApplicationDetail";
import { ApplicationsPage, PrimaryApplicationsPage } from "./pages/applications/Applications";
import { AccountD1DetailPage, D1DetailPage } from "./pages/applications/D1Detail";
import { AccountProductDetailPage, ProductDetailPage } from "./pages/applications/ProductDetail";
import { AuditDetail, PrimaryAuditDetail } from "./pages/audits/AuditDetail";
import { AuditsForAccount, PrimaryAuditsPage } from "./pages/audits/Audits";
import { NewAudit, PrimaryNewAudit } from "./pages/audits/NewAudit";

const router = createBrowserRouter([
  {
    path: "/",
    element: <Layout />,
    children: [
      { index: true, element: <Home /> },
      { path: "applications", element: <PrimaryApplicationsPage /> },
      { path: "applications/:applicationId", element: <ApplicationDetailPage /> },
      { path: "applications/:applicationId/d1/:databaseId", element: <D1DetailPage /> },
      { path: "applications/:applicationId/kv/:resourceId", element: <ProductDetailPage product="kv" /> },
      { path: "applications/:applicationId/ai/:resourceId", element: <ProductDetailPage product="ai" /> },
      { path: "applications/:applicationId/vectorize/:resourceId", element: <ProductDetailPage product="vectorize" /> },
      { path: "applications/:applicationId/durable-objects/:resourceId", element: <ProductDetailPage product="durable-objects" /> },
      { path: "limits", element: <PrimaryLimitsPage /> },
      { path: "recommendations", element: <PrimaryRecommendationsPage /> },
      { path: "audits", element: <PrimaryAuditsPage /> },
      { path: "audits/new", element: <PrimaryNewAudit /> },
      { path: "audits/:runId", element: <PrimaryAuditDetail /> },
      { path: "login", element: <Login /> },
      { path: "accounts", element: <Accounts /> },
      { path: "accounts/:accountId", element: <AccountOverview /> },
      { path: "accounts/:accountId/applications", element: <ApplicationsPage /> },
      { path: "accounts/:accountId/applications/:applicationId", element: <AccountApplicationDetailPage /> },
      { path: "accounts/:accountId/applications/:applicationId/d1/:databaseId", element: <AccountD1DetailPage /> },
      { path: "accounts/:accountId/applications/:applicationId/kv/:resourceId", element: <AccountProductDetailPage product="kv" /> },
      { path: "accounts/:accountId/applications/:applicationId/ai/:resourceId", element: <AccountProductDetailPage product="ai" /> },
      { path: "accounts/:accountId/applications/:applicationId/vectorize/:resourceId", element: <AccountProductDetailPage product="vectorize" /> },
      { path: "accounts/:accountId/applications/:applicationId/durable-objects/:resourceId", element: <AccountProductDetailPage product="durable-objects" /> },
      { path: "accounts/:accountId/limits", element: <LimitsPage /> },
      { path: "accounts/:accountId/audits", element: <AccountAuditsRoute /> },
      { path: "accounts/:accountId/audits/new", element: <NewAudit /> },
      { path: "accounts/:accountId/audits/:runId", element: <AuditDetail /> },
      { path: "accounts/:accountId/findings", element: <FindingsPage /> },
      { path: "settings", element: <Settings /> },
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
