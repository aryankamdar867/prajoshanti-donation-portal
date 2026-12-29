import { NavLink, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import BrandMark from '../common/BrandMark';
import { NAV_ITEMS, isNavItemActive } from './navigation';

function NavItems({ onNavigate }) {
  const { pathname } = useLocation();
  return (
    <nav aria-label="Main navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
      {NAV_ITEMS.map((item) => {
        const { to, label, icon: Icon } = item;
        const isActive = isNavItemActive(item, pathname);
        return (
        <NavLink
          key={to}
          to={to}
          end
          onClick={onNavigate}
          aria-current={isActive ? 'page' : undefined}
          className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
              isActive
                ? 'bg-white/10 text-white'
                : 'text-brand-100/80 hover:bg-white/5 hover:text-white'
            }`}
        >
          {(
            <>
              <Icon
                className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-brand-200' : 'text-brand-300/70 group-hover:text-brand-200'}`}
                aria-hidden="true"
              />
              <span className="truncate">{label}</span>
            </>
          )}
        </NavLink>
        );
      })}
    </nav>
  );
}

function SidebarFooter() {
  return (
    <div className="border-t border-white/10 px-5 py-4 text-xs text-brand-200/70">
      Administrator access only
    </div>
  );
}

export default function Sidebar({ mobileOpen, onClose }) {
  return (
    <>
      {/* Desktop */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-brand-900 lg:flex">
        <div className="flex h-16 items-center border-b border-white/10 px-5">
          <BrandMark inverted />
        </div>
        <NavItems />
        <SidebarFooter />
      </aside>

      {/* Mobile / tablet drawer */}
      <div className={`fixed inset-0 z-40 lg:hidden ${mobileOpen ? '' : 'pointer-events-none'}`} aria-hidden={!mobileOpen}>
        <div
          className={`absolute inset-0 bg-slate-900/40 transition-opacity ${mobileOpen ? 'opacity-100' : 'opacity-0'}`}
          onClick={onClose}
        />
        <aside
          className={`absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-brand-900 shadow-xl transition-transform ${
            mobileOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
        >
          <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
            <BrandMark inverted />
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-brand-100 hover:bg-white/10"
              aria-label="Close navigation"
              tabIndex={mobileOpen ? 0 : -1}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          {mobileOpen && <NavItems onNavigate={onClose} />}
          <SidebarFooter />
        </aside>
      </div>
    </>
  );
}
