import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/common/ProtectedRoute';
import AppLayout from './components/layout/AppLayout';
import LoginPage from './pages/auth/LoginPage';
import DashboardPage from './pages/dashboard/DashboardPage';
import RegisterBeneficiaryPage from './pages/beneficiaries/RegisterBeneficiaryPage';
import BeneficiariesListPage from './pages/beneficiaries/BeneficiariesListPage';
import BeneficiaryProfilePage from './pages/beneficiaries/BeneficiaryProfilePage';
import EditBeneficiaryPage from './pages/beneficiaries/EditBeneficiaryPage';
import LotteryPage from './pages/lottery/LotteryPage';
import LotteryHistoryPage from './pages/lottery/LotteryHistoryPage';
import LotteryDrawPage from './pages/lottery/LotteryDrawPage';
import DistributionPage from './pages/distribution/DistributionPage';
import DistributionHistoryPage from './pages/distribution/DistributionHistoryPage';
import ReportsPage from './pages/reports/ReportsPage';
import SettingsPage from './pages/settings/SettingsPage';
import NotFoundPage from './pages/NotFoundPage';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/beneficiaries/register" element={<RegisterBeneficiaryPage />} />
          <Route path="/beneficiaries" element={<BeneficiariesListPage />} />
          <Route path="/beneficiaries/:id" element={<BeneficiaryProfilePage />} />
          <Route path="/beneficiaries/:id/edit" element={<EditBeneficiaryPage />} />
          <Route path="/lottery" element={<LotteryPage />} />
          <Route path="/lottery/history" element={<LotteryHistoryPage />} />
          <Route path="/lottery/draws/:id" element={<LotteryDrawPage />} />
          <Route path="/distribution" element={<DistributionPage />} />
          <Route path="/distribution/history" element={<DistributionHistoryPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
