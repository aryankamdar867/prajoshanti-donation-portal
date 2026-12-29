import {
  CalendarClock,
  ClipboardList,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  Settings,
  Ticket,
  UserPlus,
  Users,
} from 'lucide-react';

export const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/beneficiaries/register', label: 'Beneficiary Registration', icon: UserPlus },
  // Also highlighted on profile (/beneficiaries/:id) and edit pages.
  { to: '/beneficiaries', label: 'All Beneficiaries', icon: Users, activePattern: /^\/beneficiaries\/(?!register$)[^/]+(\/edit)?$/ },
  { to: '/lottery', label: 'Lottery Management', icon: Ticket },
  // Also highlighted on a single lottery's results page.
  { to: '/lottery/history', label: 'Lottery History', icon: CalendarClock, activePattern: /^\/lottery\/draws\/[^/]+$/ },
  { to: '/distribution', label: 'Ration Distribution', icon: ClipboardList },
  { to: '/distribution/history', label: 'Distribution History', icon: History },
  { to: '/reports', label: 'Reports & Exports', icon: FileSpreadsheet },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export const ROUTE_TITLES = Object.fromEntries(NAV_ITEMS.map((item) => [item.to, item.label]));

export function isNavItemActive(item, pathname) {
  return pathname === item.to || Boolean(item.activePattern?.test(pathname));
}

export function getRouteTitle(pathname) {
  if (ROUTE_TITLES[pathname]) return ROUTE_TITLES[pathname];
  if (/^\/beneficiaries\/[^/]+\/edit$/.test(pathname)) return 'Edit Beneficiary';
  if (/^\/beneficiaries\/[^/]+$/.test(pathname)) return 'Beneficiary Profile';
  if (/^\/lottery\/draws\/[^/]+$/.test(pathname)) return 'Lottery Results';
  return 'Prajoshanti';
}
