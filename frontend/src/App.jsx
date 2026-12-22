import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { useAuth } from "./context/useAuth";
import { AppLayout } from "./components/layout/AppLayout";
import { Login } from "./pages/Login";
import { Dashboard } from "./pages/Dashboard";
import { Transactions } from "./pages/Transactions";
import { Alerts } from "./pages/Alerts";
import { Cases } from "./pages/Cases";
import { Users } from "./pages/Users";
import { Reports } from "./pages/Reports";
import { BankIntegration } from "./pages/BankIntegration";
import { RiskPolicy } from "./pages/RiskPolicy";
import { ApiCredentials } from "./pages/ApiCredentials";
import { ApiPlayground } from "./pages/ApiPlayground";
import { IntegrationLogs } from "./pages/IntegrationLogs";
import { AuditLogs } from "./pages/AuditLogs";
import { ShieldCheckIcon } from "./components/ui/Icons";

const ProtectedRoute = ({ children, requiredRole }) => {
  const { isAuthenticated, user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F5F3] flex items-center justify-center px-4">
        <div className="flex flex-col items-center gap-3 text-[#78716C]">
          <div className="w-10 h-10 rounded-xl bg-[#620902] text-white flex items-center justify-center animate-pulse">
            <ShieldCheckIcon className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium">Verifying FinGuard AI session...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (requiredRole && user?.role !== requiredRole) {
    return <Navigate to="/" replace />;
  }

  return <AppLayout>{children}</AppLayout>;
};

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Dashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/transactions"
            element={
              <ProtectedRoute>
                <Transactions />
              </ProtectedRoute>
            }
          />
          <Route
            path="/alerts"
            element={
              <ProtectedRoute>
                <Alerts />
              </ProtectedRoute>
            }
          />
          <Route
            path="/cases"
            element={
              <ProtectedRoute>
                <Cases />
              </ProtectedRoute>
            }
          />
          <Route
            path="/reports"
            element={
              <ProtectedRoute>
                <Reports />
              </ProtectedRoute>
            }
          />
          <Route
            path="/users"
            element={
              <ProtectedRoute requiredRole="ADMIN">
                <Users />
              </ProtectedRoute>
            }
          />
          <Route
            path="/integration/bank"
            element={
              <ProtectedRoute requiredRole="ADMIN">
                <BankIntegration />
              </ProtectedRoute>
            }
          />
          <Route
            path="/integration/policy"
            element={
              <ProtectedRoute requiredRole="ADMIN">
                <RiskPolicy />
              </ProtectedRoute>
            }
          />
          <Route
            path="/integration/credentials"
            element={
              <ProtectedRoute requiredRole="ADMIN">
                <ApiCredentials />
              </ProtectedRoute>
            }
          />
          <Route
            path="/integration/playground"
            element={
              <ProtectedRoute requiredRole="ADMIN">
                <ApiPlayground />
              </ProtectedRoute>
            }
          />
          <Route
            path="/integration/logs"
            element={
              <ProtectedRoute requiredRole="ADMIN">
                <IntegrationLogs />
              </ProtectedRoute>
            }
          />
          <Route
            path="/audit-logs"
            element={
              <ProtectedRoute requiredRole="ADMIN">
                <AuditLogs />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
